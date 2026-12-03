import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getDb, withTransaction } from '../db/client.ts';
import { authenticate, requireRoles, requireVerifiedSeller, type AuthedRequest } from '../middleware/auth.ts';
import { sanitizePlainText, writeAuditLog } from '../middleware/security.ts';
import { encryptSensitive, maskString } from '../utils/crypto.ts';
import { getCourierAdapter } from '../services/logistics.ts';
import { sendUserNotification } from '../services/notifications.ts';

const router = Router();
router.use(authenticate);

// Seller Onboarding (accessible to authenticated customer before approval)
router.post('/register', (req: AuthedRequest, res) => {
  const schema = z.object({
    shopName: z.string().min(3).max(120),
    ownerName: z.string().min(2).max(100),
    businessEmail: z.string().email(),
    businessMobile: z.string().regex(/^[6-9]\d{9}$/),
    shopAddress: z.string().min(6).max(250),
    city: z.string().min(2).max(80),
    state: z.string().min(2).max(80),
    pincode: z.string().regex(/^\d{6}$/),
    businessType: z.enum(['Proprietorship', 'Partnership', 'Private Limited', 'LLP']).default('Proprietorship'),
    panNumber: z.string().regex(/^[A-Z]{5}\d{4}[A-Z]$/, 'Enter valid 10-character PAN (e.g. ABCDE1234F)'),
    gstin: z.string().max(20).optional(),
    storeDescription: z.string().min(15).max(800),
    storeLogo: z.string().max(300).optional(),
    bankAccountHolder: z.string().min(2).max(100),
    bankName: z.string().min(2).max(100),
    bankAccountNumber: z.string().min(8).max(24),
    ifscCode: z.string().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Enter valid 11-character IFSC code'),
    documentUrl: z.string().max(300).optional(),
  });

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid seller application' });
    return;
  }

  const db = getDb();
  const existing = db.prepare('SELECT id FROM sellers WHERE user_id = ?').get(req.user!.id);
  if (existing) {
    res.status(409).json({ error: 'You already have a seller store application on file' });
    return;
  }

  const d = parsed.data;
  const baseSlug = d.shopName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const slug = `${baseSlug}-${crypto.randomBytes(2).toString('hex')}`;

  const sellerId = withTransaction((tx) => {
    const sRes = tx
      .prepare(`
        INSERT INTO sellers (
          user_id, shop_name, slug, owner_name, business_email, business_mobile,
          shop_address, city, state, pincode, business_type, pan_encrypted, pan_masked,
          gstin, store_logo, store_description, verification_status, commission_rate
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 12.0)
      `)
      .run(
        req.user!.id,
        sanitizePlainText(d.shopName),
        slug,
        sanitizePlainText(d.ownerName),
        d.businessEmail.trim().toLowerCase(),
        d.businessMobile,
        sanitizePlainText(d.shopAddress),
        sanitizePlainText(d.city),
        sanitizePlainText(d.state),
        d.pincode,
        d.businessType,
        encryptSensitive(d.panNumber),
        maskString(d.panNumber, 4),
        d.gstin ? d.gstin.trim().toUpperCase() : null,
        d.storeLogo || '/images/prod-earrings.jpg',
        sanitizePlainText(d.storeDescription)
      );

    const sid = Number(sRes.lastInsertRowid);

    tx.prepare(`
      INSERT INTO seller_bank_accounts (seller_id, account_holder_name, bank_name, account_number_encrypted, account_number_masked, ifsc_code)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      sid,
      sanitizePlainText(d.bankAccountHolder),
      sanitizePlainText(d.bankName),
      encryptSensitive(d.bankAccountNumber),
      maskString(d.bankAccountNumber, 4),
      d.ifscCode.trim().toUpperCase()
    );

    tx.prepare(`
      INSERT INTO seller_documents (seller_id, document_type, document_number_masked, file_path, verification_status)
      VALUES (?, 'Business KYC & PAN', ?, ?, 'pending')
    `).run(sid, maskString(d.panNumber, 4), d.documentUrl || '/uploads/pending-kyc.pdf');

    const sellerRole = tx.prepare("SELECT id FROM roles WHERE name = 'seller'").get() as { id: number };
    tx.prepare('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)').run(req.user!.id, sellerRole.id);
    return sid;
  });

  writeAuditLog({ actorUserId: req.user!.id, action: 'seller_application_submitted', entityType: 'seller', entityId: sellerId, req });
  res.status(201).json({
    sellerId,
    verificationStatus: 'pending',
    message: 'Seller application submitted. Admin verification is required before publishing products.',
  });
});

router.get('/status', (req: AuthedRequest, res) => {
  const db = getDb();
  const seller = db
    .prepare(`
      SELECT id, shop_name, slug, owner_name, business_email, business_mobile, shop_address, city, state, pincode,
             business_type, pan_masked, gstin, store_logo, store_description, verification_status,
             rejection_reason, commission_rate, rating_avg, total_orders, total_revenue, available_balance, created_at
      FROM sellers
      WHERE user_id = ? AND deleted_at IS NULL
    `)
    .get(req.user!.id) as Record<string, unknown> | undefined;

  if (!seller) {
    res.json({ registered: false, seller: null });
    return;
  }

  const bank = db
    .prepare('SELECT id, account_holder_name, bank_name, account_number_masked, ifsc_code, verified FROM seller_bank_accounts WHERE seller_id = ?')
    .get(Number(seller.id));
  const documents = db
    .prepare('SELECT id, document_type, document_number_masked, verification_status, remarks, created_at FROM seller_documents WHERE seller_id = ?')
    .all(Number(seller.id));

  res.json({ registered: true, seller, bank, documents });
});

// Verified Seller Protected Routes
router.use(requireRoles('seller', 'super_admin', 'admin'));
router.use(requireVerifiedSeller);

router.get('/dashboard', (req: AuthedRequest, res) => {
  const sellerId = req.user!.sellerId!;
  const db = getDb();

  const seller = db.prepare('SELECT * FROM sellers WHERE id = ?').get(sellerId) as Record<string, unknown>;
  const orderStats = db
    .prepare(`
      SELECT
        COUNT(DISTINCT order_id) AS total_orders,
        SUM(CASE WHEN item_status IN ('pending', 'confirmed', 'processing', 'packed') THEN 1 ELSE 0 END) AS pending_items,
        SUM(CASE WHEN item_status = 'delivered' THEN 1 ELSE 0 END) AS completed_items,
        SUM(CASE WHEN item_status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled_items,
        COALESCE(SUM(CASE WHEN item_status != 'cancelled' THEN total_price ELSE 0 END), 0) AS gross_sales,
        COALESCE(SUM(CASE WHEN item_status != 'cancelled' THEN commission_amount ELSE 0 END), 0) AS total_commission,
        COALESCE(SUM(CASE WHEN item_status != 'cancelled' THEN seller_net_amount ELSE 0 END), 0) AS net_earnings
      FROM order_items
      WHERE seller_id = ?
    `)
    .get(sellerId) as Record<string, number>;

  const lowStockAlerts = db
    .prepare(`
      SELECT p.id, p.name, p.sku, pv.variant_name, i.stock_quantity, i.low_stock_threshold
      FROM inventory i
      JOIN products p ON p.id = i.product_id
      LEFT JOIN product_variants pv ON pv.id = i.variant_id
      WHERE p.seller_id = ? AND p.deleted_at IS NULL AND i.stock_quantity <= i.low_stock_threshold
      ORDER BY i.stock_quantity ASC
      LIMIT 15
    `)
    .all(sellerId);

  const topProducts = db
    .prepare(`
      SELECT id, name, slug, sku, selling_price, sales_count, rating_avg, approval_status
      FROM products
      WHERE seller_id = ? AND deleted_at IS NULL
      ORDER BY sales_count DESC
      LIMIT 6
    `)
    .all(sellerId);

  const salesByDay = db
    .prepare(`
      SELECT date(created_at) AS day, COUNT(*) AS items, COALESCE(SUM(total_price), 0) AS revenue
      FROM order_items
      WHERE seller_id = ? AND item_status != 'cancelled'
      GROUP BY date(created_at)
      ORDER BY day DESC
      LIMIT 14
    `)
    .all(sellerId);

  res.json({
    seller: {
      id: seller.id,
      shopName: seller.shop_name,
      commissionRate: seller.commission_rate,
      availableBalance: seller.available_balance,
      totalRevenue: seller.total_revenue,
      ratingAvg: seller.rating_avg,
    },
    metrics: orderStats,
    lowStockAlerts,
    topProducts,
    salesByDay,
  });
});

// Product Management
router.get('/products', (req: AuthedRequest, res) => {
  const db = getDb();
  const products = db
    .prepare(`
      SELECT p.*, c.name AS category_name, b.name AS brand_name,
             COALESCE((SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC LIMIT 1), '/images/prod-earrings.jpg') AS primary_image,
             COALESCE((SELECT SUM(i.stock_quantity) FROM inventory i WHERE i.product_id = p.id), 0) AS total_stock
      FROM products p
      JOIN categories c ON c.id = p.category_id
      LEFT JOIN brands b ON b.id = p.brand_id
      WHERE p.seller_id = ? AND p.deleted_at IS NULL
      ORDER BY p.id DESC
    `)
    .all(req.user!.sellerId!);
  res.json({ products });
});

const productCreateSchema = z.object({
  categoryId: z.number().int().positive(),
  brandId: z.number().int().positive().nullable().optional(),
  name: z.string().min(3).max(160),
  sku: z.string().min(3).max(60),
  shortDescription: z.string().min(10).max(240),
  description: z.string().min(20).max(4000),
  mrp: z.number().positive(),
  sellingPrice: z.number().positive(),
  stockQuantity: z.number().int().min(0).default(10),
  lowStockThreshold: z.number().int().min(1).default(5),
  imageUrls: z.array(z.string().min(1)).min(1).max(6),
  returnEligible: z.boolean().default(true),
  codEligible: z.boolean().default(true),
  ingredients: z.string().max(1500).optional(),
  netQuantity: z.string().max(60).optional(),
  mfgDate: z.string().max(30).optional(),
  expDate: z.string().max(30).optional(),
  shelfLife: z.string().max(80).optional(),
  usageInstructions: z.string().max(1000).optional(),
  manufacturerInfo: z.string().max(300).optional(),
  countryOfOrigin: z.string().max(80).default('India'),
  certifications: z.string().max(300).optional(),
  attributes: z.array(z.object({ name: z.string().min(1), value: z.string().min(1) })).optional(),
  variants: z
    .array(
      z.object({
        variantName: z.string().min(1),
        size: z.string().optional(),
        color: z.string().optional(),
        colorHex: z.string().optional(),
        sku: z.string().min(2),
        mrp: z.number().positive(),
        sellingPrice: z.number().positive(),
        stockQuantity: z.number().int().min(0),
      })
    )
    .optional(),
});

router.post('/products', (req: AuthedRequest, res) => {
  const parsed = productCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid product payload' });
    return;
  }

  const d = parsed.data;
  if (d.sellingPrice > d.mrp) {
    res.status(400).json({ error: 'Selling price cannot exceed MRP' });
    return;
  }

  const sellerId = req.user!.sellerId!;
  const slug = `${d.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${crypto.randomBytes(2).toString('hex')}`;
  const discount = Math.round(((d.mrp - d.sellingPrice) / d.mrp) * 100);

  try {
    const productId = withTransaction((tx) => {
      const pRes = tx
        .prepare(`
          INSERT INTO products (
            seller_id, category_id, brand_id, name, slug, sku, short_description, description,
            mrp, selling_price, discount_percent, approval_status, return_eligible, cod_eligible,
            ingredients, net_quantity, mfg_date, exp_date, shelf_life, usage_instructions,
            manufacturer_info, country_of_origin, certifications
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          sellerId,
          d.categoryId,
          d.brandId ?? null,
          sanitizePlainText(d.name),
          slug,
          d.sku.trim().toUpperCase(),
          sanitizePlainText(d.shortDescription),
          sanitizePlainText(d.description),
          d.mrp,
          d.sellingPrice,
          discount,
          d.returnEligible ? 1 : 0,
          d.codEligible ? 1 : 0,
          d.ingredients ? sanitizePlainText(d.ingredients) : null,
          d.netQuantity ? sanitizePlainText(d.netQuantity) : null,
          d.mfgDate || null,
          d.expDate || null,
          d.shelfLife ? sanitizePlainText(d.shelfLife) : null,
          d.usageInstructions ? sanitizePlainText(d.usageInstructions) : null,
          d.manufacturerInfo ? sanitizePlainText(d.manufacturerInfo) : null,
          sanitizePlainText(d.countryOfOrigin),
          d.certifications ? sanitizePlainText(d.certifications) : null
        );

      const pid = Number(pRes.lastInsertRowid);

      d.imageUrls.forEach((url, idx) => {
        tx.prepare('INSERT INTO product_images (product_id, image_url, alt_text, is_primary, sort_order) VALUES (?, ?, ?, ?, ?)').run(
          pid,
          url,
          sanitizePlainText(d.name),
          idx === 0 ? 1 : 0,
          idx
        );
      });

      if (d.attributes) {
        for (const attr of d.attributes) {
          tx.prepare('INSERT INTO product_attributes (product_id, attribute_name, attribute_value) VALUES (?, ?, ?)').run(
            pid,
            sanitizePlainText(attr.name),
            sanitizePlainText(attr.value)
          );
        }
      }

      if (d.variants && d.variants.length > 0) {
        d.variants.forEach((v, idx) => {
          const vRes = tx
            .prepare(`
              INSERT INTO product_variants (product_id, variant_name, size, color, color_hex, sku, mrp, selling_price, is_default)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            `)
            .run(pid, sanitizePlainText(v.variantName), v.size || null, v.color || null, v.colorHex || null, v.sku.trim().toUpperCase(), v.mrp, v.sellingPrice, idx === 0 ? 1 : 0);

          const vid = Number(vRes.lastInsertRowid);
          const invRes = tx
            .prepare('INSERT INTO inventory (product_id, variant_id, stock_quantity, low_stock_threshold) VALUES (?, ?, ?, ?)')
            .run(pid, vid, v.stockQuantity, d.lowStockThreshold);

          tx.prepare(`
            INSERT INTO inventory_transactions (inventory_id, product_id, change_qty, previous_qty, new_qty, reason, created_by)
            VALUES (?, ?, ?, 0, ?, 'initial_stock', ?)
          `).run(Number(invRes.lastInsertRowid), pid, v.stockQuantity, v.stockQuantity, req.user!.id);
        });
      } else {
        const invRes = tx
          .prepare('INSERT INTO inventory (product_id, variant_id, stock_quantity, low_stock_threshold) VALUES (?, NULL, ?, ?)')
          .run(pid, d.stockQuantity, d.lowStockThreshold);
        tx.prepare(`
          INSERT INTO inventory_transactions (inventory_id, product_id, change_qty, previous_qty, new_qty, reason, created_by)
          VALUES (?, ?, ?, 0, ?, 'initial_stock', ?)
        `).run(Number(invRes.lastInsertRowid), pid, d.stockQuantity, d.stockQuantity, req.user!.id);
      }

      return pid;
    });

    writeAuditLog({ actorUserId: req.user!.id, action: 'seller_product_created', entityType: 'product', entityId: productId, req });
    res.status(201).json({ id: productId, slug, approvalStatus: 'pending' });
  } catch (err) {
    res.status(409).json({ error: err instanceof Error ? err.message : 'SKU already exists for your store' });
  }
});

router.patch('/products/:id', (req: AuthedRequest, res) => {
  const schema = z.object({
    name: z.string().min(3).max(160).optional(),
    mrp: z.number().positive().optional(),
    sellingPrice: z.number().positive().optional(),
    shortDescription: z.string().max(240).optional(),
    description: z.string().max(4000).optional(),
    approvalStatus: z.enum(['archived']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid product update payload' });
    return;
  }

  const db = getDb();
  const product = db
    .prepare('SELECT id, mrp, selling_price FROM products WHERE id = ? AND seller_id = ? AND deleted_at IS NULL')
    .get(Number(req.params.id), req.user!.sellerId!) as { id: number; mrp: number; selling_price: number } | undefined;

  if (!product) {
    res.status(404).json({ error: 'Product not found in your store' });
    return;
  }

  const nextMrp = parsed.data.mrp ?? product.mrp;
  const nextPrice = parsed.data.sellingPrice ?? product.selling_price;
  if (nextPrice > nextMrp) {
    res.status(400).json({ error: 'Selling price cannot exceed MRP' });
    return;
  }
  const discount = Math.round(((nextMrp - nextPrice) / nextMrp) * 100);

  db.prepare(`
    UPDATE products
    SET name = COALESCE(?, name),
        mrp = ?,
        selling_price = ?,
        discount_percent = ?,
        short_description = COALESCE(?, short_description),
        description = COALESCE(?, description),
        approval_status = COALESCE(?, approval_status),
        updated_at = datetime('now')
    WHERE id = ? AND seller_id = ?
  `).run(
    parsed.data.name ? sanitizePlainText(parsed.data.name) : null,
    nextMrp,
    nextPrice,
    discount,
    parsed.data.shortDescription ? sanitizePlainText(parsed.data.shortDescription) : null,
    parsed.data.description ? sanitizePlainText(parsed.data.description) : null,
    parsed.data.approvalStatus ?? null,
    product.id,
    req.user!.sellerId!
  );

  res.json({ updated: true });
});

router.delete('/products/:id', (req: AuthedRequest, res) => {
  const db = getDb();
  const r = db
    .prepare("UPDATE products SET deleted_at = datetime('now'), approval_status = 'archived' WHERE id = ? AND seller_id = ?")
    .run(Number(req.params.id), req.user!.sellerId!);
  if (r.changes === 0) {
    res.status(404).json({ error: 'Product not found in your store' });
    return;
  }
  res.json({ deleted: true });
});

// CSV Bulk Product Import & Export
router.get('/products/export', (req: AuthedRequest, res) => {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT p.sku, p.name, c.slug AS category_slug, p.mrp, p.selling_price,
             COALESCE((SELECT SUM(i.stock_quantity) FROM inventory i WHERE i.product_id = p.id), 0) AS stock_quantity,
             p.approval_status
      FROM products p
      JOIN categories c ON c.id = p.category_id
      WHERE p.seller_id = ? AND p.deleted_at IS NULL
    `)
    .all(req.user!.sellerId!) as Array<Record<string, unknown>>;

  const header = 'sku,name,category_slug,mrp,selling_price,stock_quantity,approval_status';
  const lines = rows.map((r) =>
    [r.sku, `"${String(r.name).replace(/"/g, '""')}"`, r.category_slug, r.mrp, r.selling_price, r.stock_quantity, r.approval_status].join(',')
  );
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="seller-catalog.csv"');
  res.send([header, ...lines].join('\n'));
});

router.post('/products/bulk-import', (req: AuthedRequest, res) => {
  const schema = z.object({ csvText: z.string().min(10).max(100_000) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid CSV text is required' });
    return;
  }

  const lines = parsed.data.csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    res.status(400).json({ error: 'CSV must include header row and at least one product row' });
    return;
  }

  const db = getDb();
  const cats = db.prepare('SELECT id, slug FROM categories').all() as Array<{ id: number; slug: string }>;
  const catBySlug = new Map(cats.map((c) => [c.slug, c.id]));

  let imported = 0;
  const errors: string[] = [];

  withTransaction((tx) => {
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
      const [sku, name, categorySlug, mrpRaw, priceRaw, stockRaw, shortDesc] = cols;
      const catId = catBySlug.get(categorySlug);
      const mrp = Number(mrpRaw);
      const price = Number(priceRaw);
      const stock = Number(stockRaw) || 0;

      if (!sku || !name || !catId || !mrp || !price || price > mrp) {
        errors.push(`Row ${i + 1}: Invalid SKU, category slug, or pricing`);
        continue;
      }

      const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${crypto.randomBytes(2).toString('hex')}`;
      const discount = Math.round(((mrp - price) / mrp) * 100);
      const pRes = tx
        .prepare(`
          INSERT INTO products (seller_id, category_id, name, slug, sku, short_description, description, mrp, selling_price, discount_percent, approval_status)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
        `)
        .run(
          req.user!.sellerId!,
          catId,
          sanitizePlainText(name),
          slug,
          sku.toUpperCase(),
          sanitizePlainText(shortDesc || name),
          sanitizePlainText(shortDesc || `${name} listed via bulk import.`),
          mrp,
          price,
          discount
        );

      const pid = Number(pRes.lastInsertRowid);
      tx.prepare("INSERT INTO product_images (product_id, image_url, alt_text, is_primary) VALUES (?, '/images/prod-earrings.jpg', ?, 1)").run(
        pid,
        sanitizePlainText(name)
      );
      const invRes = tx.prepare('INSERT INTO inventory (product_id, stock_quantity) VALUES (?, ?)').run(pid, stock);
      tx.prepare("INSERT INTO inventory_transactions (inventory_id, product_id, change_qty, previous_qty, new_qty, reason, created_by) VALUES (?, ?, ?, 0, ?, 'bulk_import', ?)").run(
        Number(invRes.lastInsertRowid),
        pid,
        stock,
        stock,
        req.user!.id
      );
      imported++;
    }
  });

  res.json({ imported, errors });
});

// Inventory Management
router.get('/inventory', (req: AuthedRequest, res) => {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT i.id AS inventory_id, i.product_id, i.variant_id, i.stock_quantity, i.low_stock_threshold, i.updated_at,
             p.name AS product_name, p.sku AS product_sku, p.approval_status,
             pv.variant_name, pv.sku AS variant_sku
      FROM inventory i
      JOIN products p ON p.id = i.product_id
      LEFT JOIN product_variants pv ON pv.id = i.variant_id
      WHERE p.seller_id = ? AND p.deleted_at IS NULL
      ORDER BY i.stock_quantity ASC, i.id DESC
    `)
    .all(req.user!.sellerId!);
  res.json({ inventory: rows });
});

router.patch('/inventory/:id', (req: AuthedRequest, res) => {
  const schema = z.object({
    stockQuantity: z.number().int().min(0).max(100000),
    lowStockThreshold: z.number().int().min(1).max(1000).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid non-negative stock quantity is required' });
    return;
  }

  const db = getDb();
  const row = db
    .prepare(`
      SELECT i.id, i.product_id, i.stock_quantity
      FROM inventory i
      JOIN products p ON p.id = i.product_id
      WHERE i.id = ? AND p.seller_id = ?
    `)
    .get(Number(req.params.id), req.user!.sellerId!) as { id: number; product_id: number; stock_quantity: number } | undefined;

  if (!row) {
    res.status(404).json({ error: 'Inventory record not found for your store' });
    return;
  }

  const diff = parsed.data.stockQuantity - row.stock_quantity;
  withTransaction((tx) => {
    tx.prepare(`
      UPDATE inventory
      SET stock_quantity = ?,
          low_stock_threshold = COALESCE(?, low_stock_threshold),
          updated_at = datetime('now')
      WHERE id = ?
    `).run(parsed.data.stockQuantity, parsed.data.lowStockThreshold ?? null, row.id);

    tx.prepare(`
      INSERT INTO inventory_transactions (inventory_id, product_id, change_qty, previous_qty, new_qty, reason, created_by)
      VALUES (?, ?, ?, ?, ?, 'manual_adjustment', ?)
    `).run(row.id, row.product_id, diff, row.stock_quantity, parsed.data.stockQuantity, req.user!.id);
  });

  res.json({ updated: true, stockQuantity: parsed.data.stockQuantity });
});

router.get('/inventory/transactions', (req: AuthedRequest, res) => {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT it.*, p.name AS product_name, p.sku
      FROM inventory_transactions it
      JOIN products p ON p.id = it.product_id
      WHERE p.seller_id = ?
      ORDER BY it.id DESC
      LIMIT 50
    `)
    .all(req.user!.sellerId!);
  res.json({ transactions: rows });
});

// Seller Order Fulfillment (only own split items!)
router.get('/orders', (req: AuthedRequest, res) => {
  const db = getDb();
  const items = db
    .prepare(`
      SELECT oi.*, o.order_number, o.delivery_pincode, o.delivery_option, o.payment_method, o.payment_status,
             o.shipping_address_json, o.created_at AS order_date,
             sh.id AS shipment_id, sh.courier_provider, sh.tracking_number, sh.status AS shipment_status
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      LEFT JOIN shipments sh ON sh.order_id = oi.order_id AND sh.seller_id = oi.seller_id
      WHERE oi.seller_id = ?
      ORDER BY oi.id DESC
    `)
    .all(req.user!.sellerId!);
  res.json({ orderItems: items });
});

router.patch('/orders/:orderItemId/status', (req: AuthedRequest, res) => {
  const schema = z.object({
    status: z.enum(['confirmed', 'processing', 'packed', 'shipped', 'out_for_delivery', 'delivered', 'cancelled']),
    courierProvider: z.string().max(80).optional(),
    trackingLocation: z.string().max(120).optional(),
    remarks: z.string().max(240).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid fulfillment status update' });
    return;
  }

  const db = getDb();
  const item = db
    .prepare(`
      SELECT oi.*, o.customer_id, o.order_number
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      WHERE oi.id = ? AND oi.seller_id = ?
    `)
    .get(Number(req.params.orderItemId), req.user!.sellerId!) as
    | { id: number; order_id: number; seller_id: number; customer_id: number; order_number: string; product_name: string }
    | undefined;

  if (!item) {
    res.status(404).json({ error: 'Order item not found for your store' });
    return;
  }

  const nextStatus = parsed.data.status;

  withTransaction((tx) => {
    tx.prepare("UPDATE order_items SET item_status = ?, updated_at = datetime('now') WHERE id = ?").run(nextStatus, item.id);
    tx.prepare(`
      INSERT INTO order_status_history (order_id, order_item_id, status, remarks, changed_by)
      VALUES (?, ?, ?, ?, ?)
    `).run(item.order_id, item.id, nextStatus, parsed.data.remarks || `Seller updated item to ${nextStatus}`, req.user!.id);

    // Sync shipment status for this seller
    const shipment = tx
      .prepare('SELECT id, tracking_number FROM shipments WHERE order_id = ? AND seller_id = ?')
      .get(item.order_id, item.seller_id) as { id: number; tracking_number: string } | undefined;

    if (shipment) {
      const shipStatusMap: Record<string, string> = {
        confirmed: 'label_created',
        processing: 'label_created',
        packed: 'picked_up',
        shipped: 'in_transit',
        out_for_delivery: 'out_for_delivery',
        delivered: 'delivered',
      };
      const mappedShipStatus = shipStatusMap[nextStatus];
      if (mappedShipStatus) {
        const courierName = parsed.data.courierProvider || getCourierAdapter().name;
        tx.prepare(`
          UPDATE shipments
          SET status = ?,
              courier_provider = ?,
              shipped_at = CASE WHEN ? = 'shipped' AND shipped_at IS NULL THEN datetime('now') ELSE shipped_at END,
              delivered_at = CASE WHEN ? = 'delivered' THEN datetime('now') ELSE delivered_at END,
              updated_at = datetime('now')
          WHERE id = ?
        `).run(mappedShipStatus, courierName, nextStatus, nextStatus, shipment.id);

        tx.prepare(`
          INSERT INTO shipment_tracking (shipment_id, status, location, description)
          VALUES (?, ?, ?, ?)
        `).run(
          shipment.id,
          mappedShipStatus,
          parsed.data.trackingLocation || 'Regional Transit Hub',
          parsed.data.remarks || `Package status updated to ${nextStatus.replace(/_/g, ' ')}`
        );
      }
    }

    // Update master order status if all items reached same terminal/fulfillment state
    const siblings = tx.prepare('SELECT item_status FROM order_items WHERE order_id = ?').all(item.order_id) as { item_status: string }[];
    if (siblings.every((s) => s.item_status === nextStatus)) {
      tx.prepare("UPDATE orders SET order_status = ?, updated_at = datetime('now') WHERE id = ?").run(nextStatus, item.order_id);
      if (nextStatus === 'delivered') {
        tx.prepare("UPDATE orders SET payment_status = 'paid' WHERE id = ? AND payment_method = 'cod'").run(item.order_id);
      }
    }
  });

  sendUserNotification({
    userId: item.customer_id,
    category: 'shipment',
    title: `${item.order_number}: ${nextStatus.replace(/_/g, ' ').toUpperCase()}`,
    message: `${item.product_name} is now ${nextStatus.replace(/_/g, ' ')}.`,
    link: `/account/orders/${item.order_number}`,
  });

  res.json({ updated: true, status: nextStatus });
});

// Seller Finance & Payouts
router.get('/finance', (req: AuthedRequest, res) => {
  const sellerId = req.user!.sellerId!;
  const db = getDb();
  const seller = db.prepare('SELECT commission_rate, total_revenue, available_balance FROM sellers WHERE id = ?').get(sellerId);
  const commissions = db
    .prepare(`
      SELECT sc.*, o.order_number, oi.product_name
      FROM seller_commissions sc
      JOIN orders o ON o.id = sc.order_id
      JOIN order_items oi ON oi.id = sc.order_item_id
      WHERE sc.seller_id = ?
      ORDER BY sc.id DESC
      LIMIT 50
    `)
    .all(sellerId);
  const settlements = db.prepare('SELECT * FROM seller_settlements WHERE seller_id = ? ORDER BY id DESC').all(sellerId);
  const payouts = db.prepare('SELECT * FROM seller_payouts WHERE seller_id = ? ORDER BY id DESC').all(sellerId);

  res.json({ summary: seller, commissions, settlements, payouts });
});

router.post('/payouts', (req: AuthedRequest, res) => {
  const schema = z.object({ amount: z.number().positive().max(10_000_000) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid payout amount required' });
    return;
  }

  const sellerId = req.user!.sellerId!;
  const payoutRef = `PAY-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

  const payoutId = withTransaction((tx) => {
    const deduct = tx
      .prepare('UPDATE sellers SET available_balance = available_balance - ? WHERE id = ? AND available_balance >= ?')
      .run(parsed.data.amount, sellerId, parsed.data.amount);

    if (deduct.changes === 0) {
      throw Object.assign(new Error('Insufficient available balance for requested payout'), { status: 400 });
    }

    const bank = tx.prepare('SELECT id FROM seller_bank_accounts WHERE seller_id = ? AND is_primary = 1 LIMIT 1').get(sellerId) as
      | { id: number }
      | undefined;

    const pRes = tx
      .prepare(`
        INSERT INTO seller_payouts (seller_id, payout_reference, amount, status, bank_account_id)
        VALUES (?, ?, ?, 'pending', ?)
      `)
      .run(sellerId, payoutRef, parsed.data.amount, bank?.id || null);

    return Number(pRes.lastInsertRowid);
  });

  res.status(201).json({ payoutId, payoutReference: payoutRef, status: 'pending' });
});

router.get('/finance/statement', (req: AuthedRequest, res) => {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT o.order_number, oi.product_name, sc.gross_amount, sc.commission_rate, sc.commission_amount, sc.net_payable, sc.status, sc.created_at
      FROM seller_commissions sc
      JOIN orders o ON o.id = sc.order_id
      JOIN order_items oi ON oi.id = sc.order_item_id
      WHERE sc.seller_id = ?
      ORDER BY sc.id DESC
    `)
    .all(req.user!.sellerId!) as Array<Record<string, unknown>>;

  const header = 'order_number,product_name,gross_amount,commission_rate,commission_amount,net_payable,status,created_at';
  const lines = rows.map((r) =>
    [r.order_number, `"${String(r.product_name).replace(/"/g, '""')}"`, r.gross_amount, r.commission_rate, r.commission_amount, r.net_payable, r.status, r.created_at].join(',')
  );

  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="seller-financial-statement.csv"');
  res.send([header, ...lines].join('\n'));
});

export default router;
