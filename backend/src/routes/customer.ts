import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getDb, withTransaction } from '../db/client.ts';
import { ENV } from '../config/env.ts';
import { authenticate, type AuthedRequest } from '../middleware/auth.ts';
import { createFraudAlert, sanitizePlainText, writeAuditLog } from '../middleware/security.ts';
import { verifyRazorpaySignature } from '../utils/crypto.ts';
import { checkPincodeServiceability, getCourierAdapter } from '../services/logistics.ts';
import { sendUserNotification } from '../services/notifications.ts';

const router = Router();

// Webhook endpoint uses HMAC signature verification (no user session required)
router.post('/payments/webhook', (req, res) => {
  const sig = req.headers['x-razorpay-signature'];
  if (typeof sig !== 'string' || !sig) {
    res.status(400).json({ error: 'Missing webhook signature' });
    return;
  }

  const rawBody = JSON.stringify(req.body || {});
  const expectedSig = crypto
    .createHmac('sha256', ENV.RAZORPAY_WEBHOOK_SECRET)
    .update(rawBody)
    .digest('hex');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    res.status(401).json({ error: 'Invalid webhook signature' });
    return;
  }

  const event = req.body?.event as string | undefined;
  const gatewayOrderId = req.body?.payload?.payment?.entity?.order_id as string | undefined;
  const gatewayPaymentId = req.body?.payload?.payment?.entity?.id as string | undefined;

  if (event === 'payment.captured' && gatewayOrderId && gatewayPaymentId) {
    const db = getDb();
    const payment = db.prepare('SELECT * FROM payments WHERE gateway_order_id = ?').get(gatewayOrderId) as
      | { id: number; order_id: number; status: string; amount: number }
      | undefined;

    if (payment && payment.status !== 'captured') {
      capturePaymentInternal(payment.id, gatewayPaymentId, sig);
    }
  }

  res.json({ received: true });
});

// All remaining customer routes require authentication
router.use(authenticate);

function getOrCreateCartId(userId: number): number {
  const db = getDb();
  const existing = db.prepare('SELECT id FROM carts WHERE user_id = ?').get(userId) as { id: number } | undefined;
  if (existing) return existing.id;
  const created = db.prepare('INSERT INTO carts (user_id) VALUES (?)').run(userId);
  return Number(created.lastInsertRowid);
}

function evaluateCouponForCart(params: {
  code: string;
  userId: number;
  subtotal: number;
  items: Array<{ category_id: number; brand_id: number | null; line_total: number }>;
}): { valid: boolean; couponId?: number; discount: number; reason?: string } {
  const db = getDb();
  const coupon = db
    .prepare("SELECT * FROM coupons WHERE UPPER(code) = UPPER(?) AND is_active = 1 AND expires_at > datetime('now')")
    .get(params.code.trim()) as
    | {
        id: number;
        code: string;
        discount_type: 'percentage' | 'fixed';
        discount_value: number;
        min_order_value: number;
        max_discount: number | null;
        category_id: number | null;
        brand_id: number | null;
        first_order_only: number;
        usage_limit: number | null;
        used_count: number;
        per_user_limit: number;
      }
    | undefined;

  if (!coupon) return { valid: false, discount: 0, reason: 'Coupon code is invalid or expired' };
  if (coupon.usage_limit && coupon.used_count >= coupon.usage_limit) {
    return { valid: false, discount: 0, reason: 'Coupon usage limit has been reached' };
  }
  const userUses = db
    .prepare('SELECT COUNT(*) AS cnt FROM coupon_usage WHERE coupon_id = ? AND user_id = ?')
    .get(coupon.id, params.userId) as { cnt: number };
  if (userUses.cnt >= coupon.per_user_limit) {
    return { valid: false, discount: 0, reason: 'You have already reached the usage limit for this coupon' };
  }
  if (coupon.first_order_only) {
    const orderCnt = db
      .prepare("SELECT COUNT(*) AS cnt FROM orders WHERE customer_id = ? AND order_status != 'cancelled'")
      .get(params.userId) as { cnt: number };
    if (orderCnt.cnt > 0) {
      return { valid: false, discount: 0, reason: 'This coupon is valid only on your first order' };
    }
  }
  if (params.subtotal < coupon.min_order_value) {
    return { valid: false, discount: 0, reason: `Minimum order value of ₹${coupon.min_order_value} required` };
  }

  let eligibleTotal = params.subtotal;
  if (coupon.category_id) {
    eligibleTotal = params.items.filter((i) => i.category_id === coupon.category_id).reduce((s, i) => s + i.line_total, 0);
  } else if (coupon.brand_id) {
    eligibleTotal = params.items.filter((i) => i.brand_id === coupon.brand_id).reduce((s, i) => s + i.line_total, 0);
  }
  if (eligibleTotal <= 0) {
    return { valid: false, discount: 0, reason: 'Coupon does not apply to items currently in your cart' };
  }

  let discount =
    coupon.discount_type === 'percentage'
      ? (eligibleTotal * coupon.discount_value) / 100
      : coupon.discount_value;
  if (coupon.max_discount && discount > coupon.max_discount) {
    discount = coupon.max_discount;
  }
  discount = Math.min(Number(discount.toFixed(2)), params.subtotal);

  return { valid: true, couponId: coupon.id, discount };
}

function buildCartSummary(userId: number, deliveryOption: 'standard' | 'express' = 'standard', pincode?: string) {
  const db = getDb();
  const cartId = getOrCreateCartId(userId);
  const cartRow = db.prepare('SELECT coupon_code FROM carts WHERE id = ?').get(cartId) as { coupon_code: string | null };

  const rawItems = db
    .prepare(`
      SELECT ci.id AS cart_item_id, ci.product_id, ci.variant_id, ci.quantity, ci.saved_for_later,
             p.name, p.slug, p.sku, p.category_id, p.brand_id, p.seller_id,
             p.mrp AS base_mrp, p.selling_price AS base_price, p.tax_rate, p.cod_eligible,
             p.approval_status, p.deleted_at,
             s.shop_name AS seller_name, s.verification_status AS seller_status, s.commission_rate,
             pv.variant_name, pv.mrp AS variant_mrp, pv.selling_price AS variant_price, pv.sku AS variant_sku,
             COALESCE((SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC LIMIT 1), '/images/prod-earrings.jpg') AS image_url,
             COALESCE(
               (SELECT i.stock_quantity FROM inventory i WHERE i.product_id = p.id AND (i.variant_id = ci.variant_id OR (ci.variant_id IS NULL AND i.variant_id IS NULL)) LIMIT 1),
               0
             ) AS available_stock
      FROM cart_items ci
      JOIN products p ON p.id = ci.product_id
      JOIN sellers s ON s.id = p.seller_id
      LEFT JOIN product_variants pv ON pv.id = ci.variant_id
      WHERE ci.cart_id = ?
      ORDER BY ci.id DESC
    `)
    .all(cartId) as Array<Record<string, unknown>>;

  const mapped = rawItems.map((row) => {
    const unitPrice = Number(row.variant_price ?? row.base_price);
    const mrp = Number(row.variant_mrp ?? row.base_mrp);
    const qty = Number(row.quantity);
    const stock = Number(row.available_stock);
    const isAvailable =
      row.approval_status === 'approved' &&
      !row.deleted_at &&
      row.seller_status === 'approved' &&
      stock > 0;
    const stockIssue = stock === 0 ? 'Out of stock' : qty > stock ? `Only ${stock} left in stock` : null;

    return {
      cartItemId: Number(row.cart_item_id),
      productId: Number(row.product_id),
      variantId: row.variant_id ? Number(row.variant_id) : null,
      variantName: row.variant_name as string | null,
      name: row.name as string,
      slug: row.slug as string,
      sku: String(row.variant_sku || row.sku),
      sellerId: Number(row.seller_id),
      sellerName: row.seller_name as string,
      commissionRate: Number(row.commission_rate),
      categoryId: Number(row.category_id),
      brandId: row.brand_id ? Number(row.brand_id) : null,
      imageUrl: row.image_url as string,
      quantity: qty,
      mrp,
      unitPrice,
      taxRate: Number(row.tax_rate || 18),
      codEligible: Boolean(row.cod_eligible),
      lineTotal: Number((unitPrice * qty).toFixed(2)),
      savedForLater: Boolean(row.saved_for_later),
      availableStock: stock,
      isAvailable,
      stockIssue,
    };
  });

  const activeItems = mapped.filter((i) => !i.savedForLater);
  const savedItems = mapped.filter((i) => i.savedForLater);
  const purchasableItems = activeItems.filter((i) => i.isAvailable && i.quantity <= i.availableStock);

  const subtotal = Number(purchasableItems.reduce((s, i) => s + i.lineTotal, 0).toFixed(2));
  const mrpTotal = Number(purchasableItems.reduce((s, i) => s + i.mrp * i.quantity, 0).toFixed(2));

  let discountAmount = 0;
  let couponError: string | null = null;
  let couponId: number | null = null;
  if (cartRow.coupon_code && subtotal > 0) {
    const evalRes = evaluateCouponForCart({
      code: cartRow.coupon_code,
      userId,
      subtotal,
      items: purchasableItems.map((i) => ({
        category_id: i.categoryId,
        brand_id: i.brandId,
        line_total: i.lineTotal,
      })),
    });
    if (evalRes.valid) {
      discountAmount = evalRes.discount;
      couponId = evalRes.couponId || null;
    } else {
      couponError = evalRes.reason || 'Coupon invalid';
    }
  }

  let shippingCharge = 0;
  if (subtotal > 0) {
    if (deliveryOption === 'express') {
      shippingCharge = 99;
    } else if (subtotal < 999) {
      shippingCharge = pincode ? checkPincodeServiceability(pincode).shippingCharge || 49 : 49;
    }
  }

  // Inclusive GST calculation disclosed transparently
  const taxableBase = Math.max(0, subtotal - discountAmount);
  const taxIncluded = Number((taxableBase - taxableBase / 1.18).toFixed(2));
  const totalAmount = Number((taxableBase + shippingCharge).toFixed(2));

  return {
    cartId,
    items: activeItems,
    savedItems,
    couponCode: cartRow.coupon_code,
    couponId,
    couponError,
    summary: {
      itemCount: activeItems.reduce((s, i) => s + i.quantity, 0),
      mrpTotal,
      subtotal,
      productSavings: Number(Math.max(0, mrpTotal - subtotal).toFixed(2)),
      discountAmount,
      shippingCharge,
      taxIncluded,
      totalAmount,
      hasUnavailableItems: activeItems.some((i) => !i.isAvailable || i.quantity > i.availableStock),
    },
  };
}

function capturePaymentInternal(paymentId: number, gatewayPaymentId: string, signature: string) {
  return withTransaction((tx) => {
    const payment = tx.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId) as
      | { id: number; order_id: number; user_id: number; amount: number; status: string }
      | undefined;
    if (!payment || payment.status === 'captured') return;

    tx.prepare(`
      UPDATE payments
      SET gateway_payment_id = ?, gateway_signature = ?, status = 'captured', verified_at = datetime('now')
      WHERE id = ?
    `).run(gatewayPaymentId, signature, payment.id);

    tx.prepare(`
      INSERT INTO payment_transactions (payment_id, event_type, gateway_event_id, amount, status)
      VALUES (?, 'payment.captured', ?, ?, 'captured')
    `).run(payment.id, gatewayPaymentId, payment.amount);

    tx.prepare("UPDATE orders SET payment_status = 'paid', order_status = 'confirmed', updated_at = datetime('now') WHERE id = ?").run(
      payment.order_id
    );
    tx.prepare("UPDATE order_items SET item_status = 'confirmed', updated_at = datetime('now') WHERE order_id = ?").run(
      payment.order_id
    );
    tx.prepare(`
      INSERT INTO order_status_history (order_id, status, remarks, changed_by)
      VALUES (?, 'confirmed', 'Payment verified and captured via server signature validation', ?)
    `).run(payment.order_id, payment.user_id);

    const items = tx
      .prepare('SELECT id, seller_id, total_price, commission_rate, commission_amount, seller_net_amount FROM order_items WHERE order_id = ?')
      .all(payment.order_id) as Array<{
      id: number;
      seller_id: number;
      total_price: number;
      commission_rate: number;
      commission_amount: number;
      seller_net_amount: number;
    }>;

    const sellerIdsSeen = new Set<number>();
    for (const item of items) {
      tx.prepare(`
        INSERT INTO seller_commissions (seller_id, order_id, order_item_id, gross_amount, commission_rate, commission_amount, net_payable, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'accrued')
      `).run(item.seller_id, payment.order_id, item.id, item.total_price, item.commission_rate, item.commission_amount, item.seller_net_amount);

      const isNewSellerOrder = !sellerIdsSeen.has(item.seller_id);
      sellerIdsSeen.add(item.seller_id);
      tx.prepare(`
        UPDATE sellers
        SET total_orders = total_orders + ?,
            total_revenue = total_revenue + ?,
            available_balance = available_balance + ?
        WHERE id = ?
      `).run(isNewSellerOrder ? 1 : 0, item.total_price, item.seller_net_amount, item.seller_id);
    }
  });
}

// Profile & Addresses
router.get('/profile', (req: AuthedRequest, res) => {
  const db = getDb();
  const profile = db
    .prepare('SELECT id, full_name, email, mobile, email_verified, mobile_verified, mfa_enabled, loyalty_points_balance, referral_code, created_at FROM users WHERE id = ?')
    .get(req.user!.id);
  const prefs = db.prepare('SELECT * FROM notification_preferences WHERE user_id = ?').get(req.user!.id);
  res.json({ profile, notificationPreferences: prefs });
});

router.patch('/profile', (req: AuthedRequest, res) => {
  const schema = z.object({
    fullName: z.string().min(2).max(100).optional(),
    mobile: z.string().regex(/^[6-9]\d{9}$/).optional(),
    notificationPreferences: z
      .object({
        emailOrders: z.boolean().optional(),
        smsOrders: z.boolean().optional(),
        inAppOrders: z.boolean().optional(),
        emailPromo: z.boolean().optional(),
        smsPromo: z.boolean().optional(),
      })
      .optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile update' });
    return;
  }

  const db = getDb();
  if (parsed.data.fullName) {
    db.prepare("UPDATE users SET full_name = ?, updated_at = datetime('now') WHERE id = ?").run(
      sanitizePlainText(parsed.data.fullName),
      req.user!.id
    );
  }
  if (parsed.data.mobile) {
    db.prepare("UPDATE users SET mobile = ?, updated_at = datetime('now') WHERE id = ?").run(
      parsed.data.mobile,
      req.user!.id
    );
  }
  if (parsed.data.notificationPreferences) {
    const np = parsed.data.notificationPreferences;
    db.prepare(`
      UPDATE notification_preferences
      SET email_orders = COALESCE(?, email_orders),
          sms_orders = COALESCE(?, sms_orders),
          in_app_orders = COALESCE(?, in_app_orders),
          email_promo = COALESCE(?, email_promo),
          sms_promo = COALESCE(?, sms_promo),
          updated_at = datetime('now')
      WHERE user_id = ?
    `).run(
      np.emailOrders !== undefined ? Number(np.emailOrders) : null,
      np.smsOrders !== undefined ? Number(np.smsOrders) : null,
      np.inAppOrders !== undefined ? Number(np.inAppOrders) : null,
      np.emailPromo !== undefined ? Number(np.emailPromo) : null,
      np.smsPromo !== undefined ? Number(np.smsPromo) : null,
      req.user!.id
    );
  }
  res.json({ updated: true });
});

router.get('/addresses', (req: AuthedRequest, res) => {
  const db = getDb();
  const addresses = db
    .prepare('SELECT * FROM user_addresses WHERE user_id = ? AND deleted_at IS NULL ORDER BY is_default DESC, id DESC')
    .all(req.user!.id);
  res.json({ addresses });
});

const addressSchema = z.object({
  label: z.string().min(2).max(40).default('Home'),
  recipientName: z.string().min(2).max(100),
  mobile: z.string().regex(/^[6-9]\d{9}$/),
  addressLine1: z.string().min(5).max(200),
  addressLine2: z.string().max(200).optional(),
  landmark: z.string().max(120).optional(),
  city: z.string().min(2).max(80),
  state: z.string().min(2).max(80),
  pincode: z.string().regex(/^\d{6}$/, 'Enter a valid 6-digit PIN code'),
  isDefault: z.boolean().default(false),
});

router.post('/addresses', (req: AuthedRequest, res) => {
  const parsed = addressSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid address' });
    return;
  }

  const d = parsed.data;
  const id = withTransaction((tx) => {
    if (d.isDefault) {
      tx.prepare('UPDATE user_addresses SET is_default = 0 WHERE user_id = ?').run(req.user!.id);
    }
    const existingCnt = (tx.prepare('SELECT COUNT(*) AS cnt FROM user_addresses WHERE user_id = ? AND deleted_at IS NULL').get(req.user!.id) as { cnt: number }).cnt;
    const result = tx
      .prepare(`
        INSERT INTO user_addresses (user_id, label, recipient_name, mobile, address_line1, address_line2, landmark, city, state, pincode, is_default)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        req.user!.id,
        sanitizePlainText(d.label),
        sanitizePlainText(d.recipientName),
        d.mobile,
        sanitizePlainText(d.addressLine1),
        d.addressLine2 ? sanitizePlainText(d.addressLine2) : null,
        d.landmark ? sanitizePlainText(d.landmark) : null,
        sanitizePlainText(d.city),
        sanitizePlainText(d.state),
        d.pincode,
        d.isDefault || existingCnt === 0 ? 1 : 0
      );
    return Number(result.lastInsertRowid);
  });

  res.status(201).json({ id });
});

router.delete('/addresses/:id', (req: AuthedRequest, res) => {
  const db = getDb();
  const r = db
    .prepare("UPDATE user_addresses SET deleted_at = datetime('now') WHERE id = ? AND user_id = ?")
    .run(Number(req.params.id), req.user!.id);
  if (r.changes === 0) {
    res.status(404).json({ error: 'Address not found' });
    return;
  }
  res.json({ deleted: true });
});

// Wishlist
router.get('/wishlist', (req: AuthedRequest, res) => {
  const db = getDb();
  let wl = db.prepare('SELECT id FROM wishlists WHERE user_id = ?').get(req.user!.id) as { id: number } | undefined;
  if (!wl) {
    const r = db.prepare('INSERT INTO wishlists (user_id) VALUES (?)').run(req.user!.id);
    wl = { id: Number(r.lastInsertRowid) };
  }

  const items = db
    .prepare(`
      SELECT wi.id AS wishlist_item_id, p.id AS product_id, p.name, p.slug, p.mrp, p.selling_price, p.discount_percent,
             p.rating_avg, s.shop_name AS seller_name,
             COALESCE((SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC LIMIT 1), '/images/prod-earrings.jpg') AS primary_image,
             COALESCE((SELECT SUM(i.stock_quantity) FROM inventory i WHERE i.product_id = p.id), 0) AS total_stock
      FROM wishlist_items wi
      JOIN products p ON p.id = wi.product_id
      JOIN sellers s ON s.id = p.seller_id
      WHERE wi.wishlist_id = ? AND p.deleted_at IS NULL
      ORDER BY wi.id DESC
    `)
    .all(wl.id);
  res.json({ items });
});

router.post('/wishlist', (req: AuthedRequest, res) => {
  const schema = z.object({ productId: z.number().int().positive(), variantId: z.number().int().positive().nullable().optional() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid productId is required' });
    return;
  }
  const db = getDb();
  let wl = db.prepare('SELECT id FROM wishlists WHERE user_id = ?').get(req.user!.id) as { id: number } | undefined;
  if (!wl) {
    const r = db.prepare('INSERT INTO wishlists (user_id) VALUES (?)').run(req.user!.id);
    wl = { id: Number(r.lastInsertRowid) };
  }
  db.prepare('INSERT OR IGNORE INTO wishlist_items (wishlist_id, product_id, variant_id) VALUES (?, ?, ?)').run(
    wl.id,
    parsed.data.productId,
    parsed.data.variantId ?? null
  );
  res.status(201).json({ added: true });
});

router.delete('/wishlist/:productId', (req: AuthedRequest, res) => {
  const db = getDb();
  const wl = db.prepare('SELECT id FROM wishlists WHERE user_id = ?').get(req.user!.id) as { id: number } | undefined;
  if (wl) {
    db.prepare('DELETE FROM wishlist_items WHERE wishlist_id = ? AND product_id = ?').run(wl.id, Number(req.params.productId));
  }
  res.json({ removed: true });
});

router.post('/wishlist/:productId/move-to-cart', (req: AuthedRequest, res) => {
  const productId = Number(req.params.productId);
  const db = getDb();
  const stock = (db.prepare('SELECT COALESCE(SUM(stock_quantity), 0) AS qty FROM inventory WHERE product_id = ?').get(productId) as { qty: number }).qty;
  if (stock <= 0) {
    res.status(400).json({ error: 'This product is currently out of stock' });
    return;
  }

  const cartId = getOrCreateCartId(req.user!.id);
  const defaultVar = db
    .prepare('SELECT id FROM product_variants WHERE product_id = ? AND is_active = 1 ORDER BY is_default DESC LIMIT 1')
    .get(productId) as { id: number } | undefined;

  withTransaction((tx) => {
    const existing = tx
      .prepare('SELECT id, quantity FROM cart_items WHERE cart_id = ? AND product_id = ? AND variant_id IS ? AND saved_for_later = 0')
      .get(cartId, productId, defaultVar?.id ?? null) as { id: number; quantity: number } | undefined;

    if (existing) {
      tx.prepare('UPDATE cart_items SET quantity = quantity + 1 WHERE id = ?').run(existing.id);
    } else {
      tx.prepare('INSERT INTO cart_items (cart_id, product_id, variant_id, quantity, saved_for_later) VALUES (?, ?, ?, 1, 0)').run(
        cartId,
        productId,
        defaultVar?.id ?? null
      );
    }
    const wl = tx.prepare('SELECT id FROM wishlists WHERE user_id = ?').get(req.user!.id) as { id: number } | undefined;
    if (wl) {
      tx.prepare('DELETE FROM wishlist_items WHERE wishlist_id = ? AND product_id = ?').run(wl.id, productId);
    }
  });

  res.json({ moved: true });
});

// Cart
router.get('/cart', (req: AuthedRequest, res) => {
  const deliveryOption = req.query.deliveryOption === 'express' ? 'express' : 'standard';
  const pincode = typeof req.query.pincode === 'string' ? req.query.pincode : undefined;
  res.json(buildCartSummary(req.user!.id, deliveryOption, pincode));
});

router.post('/cart/items', (req: AuthedRequest, res) => {
  const schema = z.object({
    productId: z.number().int().positive(),
    variantId: z.number().int().positive().nullable().optional(),
    quantity: z.number().int().min(1).max(20).default(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid cart item payload' });
    return;
  }

  const db = getDb();
  const product = db
    .prepare(`
      SELECT p.id, s.verification_status
      FROM products p JOIN sellers s ON s.id = p.seller_id
      WHERE p.id = ? AND p.approval_status = 'approved' AND p.deleted_at IS NULL
    `)
    .get(parsed.data.productId) as { id: number; verification_status: string } | undefined;

  if (!product || product.verification_status !== 'approved') {
    res.status(404).json({ error: 'Product not available for purchase' });
    return;
  }

  let variantId = parsed.data.variantId ?? null;
  if (!variantId) {
    const defVar = db
      .prepare('SELECT id FROM product_variants WHERE product_id = ? AND is_active = 1 ORDER BY is_default DESC LIMIT 1')
      .get(product.id) as { id: number } | undefined;
    variantId = defVar?.id ?? null;
  }

  const inv = db
    .prepare('SELECT stock_quantity FROM inventory WHERE product_id = ? AND variant_id IS ?')
    .get(product.id, variantId) as { stock_quantity: number } | undefined;
  const available = inv?.stock_quantity ?? 0;

  const cartId = getOrCreateCartId(req.user!.id);
  const existing = db
    .prepare('SELECT id, quantity FROM cart_items WHERE cart_id = ? AND product_id = ? AND variant_id IS ? AND saved_for_later = 0')
    .get(cartId, product.id, variantId) as { id: number; quantity: number } | undefined;

  const desiredQty = (existing?.quantity || 0) + parsed.data.quantity;
  if (desiredQty > available) {
    res.status(400).json({ error: available === 0 ? 'Product is out of stock' : `Only ${available} units available in stock` });
    return;
  }

  if (existing) {
    db.prepare("UPDATE cart_items SET quantity = ?, updated_at = datetime('now') WHERE id = ?").run(desiredQty, existing.id);
  } else {
    db.prepare('INSERT INTO cart_items (cart_id, product_id, variant_id, quantity, saved_for_later) VALUES (?, ?, ?, ?, 0)').run(
      cartId,
      product.id,
      variantId,
      parsed.data.quantity
    );
  }

  res.status(201).json(buildCartSummary(req.user!.id));
});

router.patch('/cart/items/:id', (req: AuthedRequest, res) => {
  const schema = z.object({
    quantity: z.number().int().min(1).max(20).optional(),
    savedForLater: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid cart item update' });
    return;
  }

  const db = getDb();
  const cartId = getOrCreateCartId(req.user!.id);
  const item = db
    .prepare('SELECT * FROM cart_items WHERE id = ? AND cart_id = ?')
    .get(Number(req.params.id), cartId) as
    | { id: number; product_id: number; variant_id: number | null; quantity: number; saved_for_later: number }
    | undefined;

  if (!item) {
    res.status(404).json({ error: 'Cart item not found' });
    return;
  }

  if (parsed.data.quantity !== undefined) {
    const inv = db
      .prepare('SELECT stock_quantity FROM inventory WHERE product_id = ? AND variant_id IS ?')
      .get(item.product_id, item.variant_id) as { stock_quantity: number } | undefined;
    const stock = inv?.stock_quantity ?? 0;
    if (parsed.data.quantity > stock) {
      res.status(400).json({ error: `Cannot exceed available stock (${stock} units)` });
      return;
    }
    db.prepare("UPDATE cart_items SET quantity = ?, updated_at = datetime('now') WHERE id = ?").run(parsed.data.quantity, item.id);
  }

  if (parsed.data.savedForLater !== undefined) {
    const targetSaved = parsed.data.savedForLater ? 1 : 0;
    const conflict = db
      .prepare('SELECT id FROM cart_items WHERE cart_id = ? AND product_id = ? AND variant_id IS ? AND saved_for_later = ?')
      .get(cartId, item.product_id, item.variant_id, targetSaved) as { id: number } | undefined;
    if (conflict && conflict.id !== item.id) {
      db.prepare('DELETE FROM cart_items WHERE id = ?').run(item.id);
    } else {
      db.prepare("UPDATE cart_items SET saved_for_later = ?, updated_at = datetime('now') WHERE id = ?").run(targetSaved, item.id);
    }
  }

  res.json(buildCartSummary(req.user!.id));
});

router.delete('/cart/items/:id', (req: AuthedRequest, res) => {
  const db = getDb();
  const cartId = getOrCreateCartId(req.user!.id);
  db.prepare('DELETE FROM cart_items WHERE id = ? AND cart_id = ?').run(Number(req.params.id), cartId);
  res.json(buildCartSummary(req.user!.id));
});

router.post('/cart/coupon', (req: AuthedRequest, res) => {
  const schema = z.object({ code: z.string().max(40).nullable() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid coupon code' });
    return;
  }
  const db = getDb();
  const cartId = getOrCreateCartId(req.user!.id);
  const code = parsed.data.code?.trim().toUpperCase() || null;

  if (code) {
    const cart = buildCartSummary(req.user!.id);
    const evalRes = evaluateCouponForCart({
      code,
      userId: req.user!.id,
      subtotal: cart.summary.subtotal,
      items: cart.items.map((i) => ({ category_id: i.categoryId, brand_id: i.brandId, line_total: i.lineTotal })),
    });
    if (!evalRes.valid) {
      res.status(400).json({ error: evalRes.reason });
      return;
    }
  }

  db.prepare("UPDATE carts SET coupon_code = ?, updated_at = datetime('now') WHERE id = ?").run(code, cartId);
  res.json(buildCartSummary(req.user!.id));
});

router.get('/coupons', (_req, res) => {
  const db = getDb();
  const coupons = db
    .prepare("SELECT code, title, description, discount_type, discount_value, min_order_value, max_discount, first_order_only, expires_at FROM coupons WHERE is_active = 1 AND expires_at > datetime('now') ORDER BY id DESC")
    .all();
  res.json({ coupons });
});

// Checkout & Multi-Seller Order Splitting
router.post('/checkout/create-order', (req: AuthedRequest, res) => {
  const schema = z.object({
    addressId: z.number().int().positive(),
    deliveryOption: z.enum(['standard', 'express']).default('standard'),
    paymentMethod: z.enum(['razorpay', 'upi', 'card', 'netbanking', 'wallet', 'cod']),
    idempotencyKey: z.string().min(8).max(80),
    redeemLoyaltyPoints: z.boolean().default(false),
    notes: z.string().max(300).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid checkout request' });
    return;
  }

  const db = getDb();
  const { addressId, deliveryOption, paymentMethod, idempotencyKey, redeemLoyaltyPoints, notes } = parsed.data;

  // Idempotency guard: return existing order if already processed with same key
  const existingOrder = db
    .prepare('SELECT * FROM orders WHERE idempotency_key = ? AND customer_id = ?')
    .get(idempotencyKey, req.user!.id) as Record<string, unknown> | undefined;

  if (existingOrder) {
    const payment = db.prepare('SELECT * FROM payments WHERE order_id = ?').get(Number(existingOrder.id)) as Record<string, unknown> | undefined;
    res.json({
      idempotentReplay: true,
      order: existingOrder,
      payment: payment
        ? {
            paymentId: payment.id,
            gatewayOrderId: payment.gateway_order_id,
            amount: payment.amount,
            currency: payment.currency,
            keyId: ENV.RAZORPAY_KEY_ID,
          }
        : null,
    });
    return;
  }

  const address = db
    .prepare('SELECT * FROM user_addresses WHERE id = ? AND user_id = ? AND deleted_at IS NULL')
    .get(addressId, req.user!.id) as Record<string, unknown> | undefined;

  if (!address) {
    res.status(404).json({ error: 'Selected delivery address not found' });
    return;
  }

  const quote = checkPincodeServiceability(String(address.pincode));
  if (!quote.serviceable) {
    res.status(400).json({ error: `PIN code ${address.pincode} is currently not serviceable` });
    return;
  }
  if (paymentMethod === 'cod' && !quote.codAvailable) {
    res.status(400).json({ error: 'Cash on Delivery is unavailable for this PIN code' });
    return;
  }

  const cartSummary = buildCartSummary(req.user!.id, deliveryOption, String(address.pincode));
  if (cartSummary.items.length === 0) {
    res.status(400).json({ error: 'Your shopping cart is empty' });
    return;
  }
  if (cartSummary.summary.hasUnavailableItems) {
    res.status(400).json({ error: 'Remove or adjust out-of-stock items before checking out' });
    return;
  }
  if (paymentMethod === 'cod' && cartSummary.items.some((i) => !i.codEligible)) {
    res.status(400).json({ error: 'One or more items in your cart are prepaid-only' });
    return;
  }

  const result = withTransaction((tx) => {
    // 1. Atomically reserve/deduct stock for each cart item inside transaction
    for (const item of cartSummary.items) {
      const invRow = tx
        .prepare('SELECT id, stock_quantity FROM inventory WHERE product_id = ? AND variant_id IS ?')
        .get(item.productId, item.variantId) as { id: number; stock_quantity: number } | undefined;

      if (!invRow) {
        throw Object.assign(new Error(`Inventory record missing for ${item.name}`), { status: 400 });
      }

      const deduct = tx
        .prepare("UPDATE inventory SET stock_quantity = stock_quantity - ?, updated_at = datetime('now') WHERE id = ? AND stock_quantity >= ?")
        .run(item.quantity, invRow.id, item.quantity);

      if (deduct.changes === 0) {
        throw Object.assign(new Error(`Insufficient stock for ${item.name}`), { status: 409 });
      }

      tx.prepare(`
        INSERT INTO inventory_transactions (inventory_id, product_id, change_qty, previous_qty, new_qty, reason, reference_id, created_by)
        VALUES (?, ?, ?, ?, ?, 'order_confirmed', ?, ?)
      `).run(invRow.id, item.productId, -item.quantity, invRow.stock_quantity, invRow.stock_quantity - item.quantity, idempotencyKey, req.user!.id);

      tx.prepare('UPDATE products SET sales_count = sales_count + ? WHERE id = ?').run(item.quantity, item.productId);
    }

    // 2. Loyalty points redemption (max 10% of order, 1 point = ₹1)
    let loyaltyDiscount = 0;
    if (redeemLoyaltyPoints) {
      const uRow = tx.prepare('SELECT loyalty_points_balance FROM users WHERE id = ?').get(req.user!.id) as { loyalty_points_balance: number };
      const maxRedeem = Math.floor(cartSummary.summary.totalAmount * 0.1);
      const ptsToUse = Math.min(uRow.loyalty_points_balance, maxRedeem);
      if (ptsToUse > 0) {
        loyaltyDiscount = ptsToUse;
        tx.prepare('UPDATE users SET loyalty_points_balance = loyalty_points_balance - ? WHERE id = ?').run(ptsToUse, req.user!.id);
        tx.prepare("INSERT INTO loyalty_transactions (user_id, points, type, description, reference_id) VALUES (?, ?, 'redeemed', 'Redeemed at checkout', ?)").run(
          req.user!.id,
          -ptsToUse,
          idempotencyKey
        );
      }
    }

    const finalTotal = Number(Math.max(1, cartSummary.summary.totalAmount - loyaltyDiscount).toFixed(2));
    const orderNumber = `ZAR-${new Date().getFullYear()}-${String(Date.now()).slice(-6)}${crypto.randomInt(10, 99)}`;
    const initialOrderStatus = paymentMethod === 'cod' ? 'confirmed' : 'pending';

    // 3. Create master order
    const orderRes = tx
      .prepare(`
        INSERT INTO orders (
          order_number, customer_id, shipping_address_json, delivery_pincode, delivery_option,
          subtotal, discount_amount, shipping_charge, tax_amount, loyalty_discount, total_amount,
          coupon_id, coupon_code, payment_method, payment_status, order_status, idempotency_key, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)
      `)
      .run(
        orderNumber,
        req.user!.id,
        JSON.stringify(address),
        String(address.pincode),
        deliveryOption,
        cartSummary.summary.subtotal,
        cartSummary.summary.discountAmount,
        cartSummary.summary.shippingCharge,
        cartSummary.summary.taxIncluded,
        loyaltyDiscount,
        finalTotal,
        cartSummary.couponId,
        cartSummary.couponId ? cartSummary.couponCode : null,
        paymentMethod,
        initialOrderStatus,
        idempotencyKey,
        notes ? sanitizePlainText(notes) : null
      );

    const orderId = Number(orderRes.lastInsertRowid);

    // 4. Split order items by seller and calculate commission + net seller earnings
    const sellerGroups = new Set<number>();
    const totalSub = cartSummary.summary.subtotal || 1;

    for (const item of cartSummary.items) {
      sellerGroups.add(item.sellerId);
      const proportionalDiscount = Number(((item.lineTotal / totalSub) * cartSummary.summary.discountAmount).toFixed(2));
      const netLine = Number(Math.max(0, item.lineTotal - proportionalDiscount).toFixed(2));
      const itemTax = Number((netLine - netLine / (1 + item.taxRate / 100)).toFixed(2));
      const commissionAmount = Number(((netLine * item.commissionRate) / 100).toFixed(2));
      const sellerNetAmount = Number((netLine - commissionAmount).toFixed(2));

      const oiRes = tx
        .prepare(`
          INSERT INTO order_items (
            order_id, seller_id, product_id, variant_id, product_name, variant_name, sku,
            quantity, mrp, unit_price, discount_amount, tax_amount, total_price,
            commission_rate, commission_amount, seller_net_amount, item_status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          orderId,
          item.sellerId,
          item.productId,
          item.variantId,
          item.name,
          item.variantName,
          item.sku,
          item.quantity,
          item.mrp,
          item.unitPrice,
          proportionalDiscount,
          itemTax,
          netLine,
          item.commissionRate,
          commissionAmount,
          sellerNetAmount,
          initialOrderStatus
        );

      const orderItemId = Number(oiRes.lastInsertRowid);

      if (paymentMethod === 'cod') {
        tx.prepare(`
          INSERT INTO seller_commissions (seller_id, order_id, order_item_id, gross_amount, commission_rate, commission_amount, net_payable, status)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'accrued')
        `).run(item.sellerId, orderId, orderItemId, netLine, item.commissionRate, commissionAmount, sellerNetAmount);
      }
    }

    // 5. Create one shipment per seller group
    const courier = getCourierAdapter();
    const estDate = deliveryOption === 'express' ? quote.estimatedExpressDate : quote.estimatedStandardDate;

    for (const sellerId of sellerGroups) {
      const trackingNo = courier.generateTrackingNumber(orderNumber, sellerId);
      const shipRes = tx
        .prepare(`
          INSERT INTO shipments (order_id, seller_id, courier_provider, tracking_number, status, estimated_delivery_date)
          VALUES (?, ?, ?, ?, 'label_created', ?)
        `)
        .run(orderId, sellerId, courier.name, trackingNo, estDate);

      tx.prepare(`
        INSERT INTO shipment_tracking (shipment_id, status, location, description)
        VALUES (?, 'label_created', 'Seller Fulfillment Center', 'Order received and shipping label generated')
      `).run(Number(shipRes.lastInsertRowid));

      if (paymentMethod === 'cod') {
        const sellerTotals = tx
          .prepare('SELECT SUM(total_price) AS gross, SUM(seller_net_amount) AS net FROM order_items WHERE order_id = ? AND seller_id = ?')
          .get(orderId, sellerId) as { gross: number; net: number };
        tx.prepare('UPDATE sellers SET total_orders = total_orders + 1, total_revenue = total_revenue + ?, available_balance = available_balance + ? WHERE id = ?').run(
          sellerTotals.gross || 0,
          sellerTotals.net || 0,
          sellerId
        );
      }
    }

    tx.prepare(`
      INSERT INTO order_status_history (order_id, status, remarks, changed_by)
      VALUES (?, ?, ?, ?)
    `).run(orderId, initialOrderStatus, paymentMethod === 'cod' ? 'COD Order confirmed' : 'Awaiting online payment verification', req.user!.id);

    if (cartSummary.couponId) {
      tx.prepare('INSERT INTO coupon_usage (coupon_id, user_id, order_id, discount_applied) VALUES (?, ?, ?, ?)').run(
        cartSummary.couponId,
        req.user!.id,
        orderId,
        cartSummary.summary.discountAmount
      );
      tx.prepare('UPDATE coupons SET used_count = used_count + 1 WHERE id = ?').run(cartSummary.couponId);
    }

    // Clear active cart items
    tx.prepare('DELETE FROM cart_items WHERE cart_id = ? AND saved_for_later = 0').run(cartSummary.cartId);
    tx.prepare('UPDATE carts SET coupon_code = NULL WHERE id = ?').run(cartSummary.cartId);

    // Create Payment record for online payments
    let paymentPayload: Record<string, unknown> | null = null;
    if (paymentMethod !== 'cod') {
      const gatewayOrderId = `order_zry_${orderId}_${crypto.randomBytes(4).toString('hex')}`;
      const payRes = tx
        .prepare(`
          INSERT INTO payments (order_id, user_id, gateway, gateway_order_id, payment_method, amount, currency, status, idempotency_key)
          VALUES (?, ?, 'razorpay', ?, ?, ?, 'INR', 'created', ?)
        `)
        .run(orderId, req.user!.id, gatewayOrderId, paymentMethod, finalTotal, `pay_${idempotencyKey}`);

      paymentPayload = {
        paymentId: Number(payRes.lastInsertRowid),
        gatewayOrderId,
        amount: finalTotal,
        amountPaise: Math.round(finalTotal * 100),
        currency: 'INR',
        keyId: ENV.RAZORPAY_KEY_ID,
        mode: ENV.PAYMENT_MODE,
      };
    }

    // Loyalty earn (1 pt per ₹100 spent)
    const earnedPts = Math.floor(finalTotal / 100);
    if (earnedPts > 0) {
      tx.prepare('UPDATE users SET loyalty_points_balance = loyalty_points_balance + ? WHERE id = ?').run(earnedPts, req.user!.id);
      tx.prepare("INSERT INTO loyalty_transactions (user_id, points, type, description, reference_id) VALUES (?, ?, 'earned', 'Reward points for order', ?)").run(
        req.user!.id,
        earnedPts,
        orderNumber
      );
    }

    return { orderId, orderNumber, totalAmount: finalTotal, orderStatus: initialOrderStatus, paymentPayload };
  });

  sendUserNotification({
    userId: req.user!.id,
    category: 'order',
    title: `Order ${result.orderNumber} Placed`,
    message:
      paymentMethod === 'cod'
        ? `Your Cash on Delivery order of ₹${result.totalAmount} is confirmed.`
        : `Order created for ₹${result.totalAmount}. Complete payment verification to confirm dispatch.`,
    link: `/account/orders/${result.orderNumber}`,
  });

  writeAuditLog({
    actorUserId: req.user!.id,
    action: 'order_created',
    entityType: 'order',
    entityId: result.orderNumber,
    req,
    metadata: { totalAmount: result.totalAmount, paymentMethod },
  });

  res.status(201).json({
    order: {
      id: result.orderId,
      orderNumber: result.orderNumber,
      totalAmount: result.totalAmount,
      orderStatus: result.orderStatus,
      paymentMethod,
    },
    payment: result.paymentPayload,
  });
});

// Test-mode gateway authorization helper (ONLY active when PAYMENT_MODE=test; signs with server secret so real HMAC verification still executes)
router.post('/payments/test-authorize', (req: AuthedRequest, res) => {
  if (ENV.PAYMENT_MODE !== 'test') {
    res.status(403).json({ error: 'Test payment authorization is disabled outside test mode' });
    return;
  }
  const schema = z.object({ gatewayOrderId: z.string().min(5), simulateFailure: z.boolean().default(false) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid gatewayOrderId required' });
    return;
  }

  const db = getDb();
  const payment = db
    .prepare('SELECT * FROM payments WHERE gateway_order_id = ? AND user_id = ?')
    .get(parsed.data.gatewayOrderId, req.user!.id) as { id: number; order_id: number; amount: number } | undefined;

  if (!payment) {
    res.status(404).json({ error: 'Payment order not found' });
    return;
  }

  if (parsed.data.simulateFailure) {
    db.prepare("UPDATE payments SET status = 'failed' WHERE id = ?").run(payment.id);
    db.prepare("UPDATE orders SET payment_status = 'failed' WHERE id = ?").run(payment.order_id);
    const failedCount = (db.prepare("SELECT COUNT(*) AS cnt FROM payments WHERE user_id = ? AND status = 'failed'").get(req.user!.id) as { cnt: number }).cnt;
    if (failedCount >= 3) {
      createFraudAlert({
        userId: req.user!.id,
        alertType: 'repeated_failed_payments',
        severity: 'high',
        description: `User ${req.user!.email} recorded ${failedCount} failed payment attempts`,
      });
    }
    res.status(400).json({ error: 'Payment declined by test bank simulator' });
    return;
  }

  const gatewayPaymentId = `pay_test_${crypto.randomBytes(6).toString('hex')}`;
  const signature = crypto
    .createHmac('sha256', ENV.RAZORPAY_KEY_SECRET)
    .update(`${parsed.data.gatewayOrderId}|${gatewayPaymentId}`)
    .digest('hex');

  res.json({
    gatewayOrderId: parsed.data.gatewayOrderId,
    gatewayPaymentId,
    signature,
  });
});

// Server-side Payment Signature Verification
router.post('/payments/verify', (req: AuthedRequest, res) => {
  const schema = z.object({
    gatewayOrderId: z.string().min(5),
    gatewayPaymentId: z.string().min(5),
    signature: z.string().min(16),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Missing payment verification parameters' });
    return;
  }

  const db = getDb();
  const payment = db
    .prepare('SELECT * FROM payments WHERE gateway_order_id = ? AND user_id = ?')
    .get(parsed.data.gatewayOrderId, req.user!.id) as
    | { id: number; order_id: number; status: string }
    | undefined;

  if (!payment) {
    res.status(404).json({ error: 'Payment record not found' });
    return;
  }

  if (payment.status === 'captured') {
    res.json({ verified: true, alreadyCaptured: true });
    return;
  }

  const isValid = verifyRazorpaySignature(
    parsed.data.gatewayOrderId,
    parsed.data.gatewayPaymentId,
    parsed.data.signature,
    ENV.RAZORPAY_KEY_SECRET
  );

  if (!isValid) {
    db.prepare("UPDATE payments SET status = 'failed' WHERE id = ?").run(payment.id);
    createFraudAlert({
      userId: req.user!.id,
      alertType: 'payment_signature_tampering',
      severity: 'critical',
      description: `Invalid Razorpay signature supplied for order payment ${parsed.data.gatewayOrderId}`,
    });
    res.status(400).json({ error: 'Payment signature verification failed' });
    return;
  }

  capturePaymentInternal(payment.id, parsed.data.gatewayPaymentId, parsed.data.signature);

  const ord = db.prepare('SELECT order_number FROM orders WHERE id = ?').get(payment.order_id) as { order_number: string };
  sendUserNotification({
    userId: req.user!.id,
    category: 'payment',
    title: `Payment Confirmed for ${ord.order_number}`,
    message: `Your payment (${parsed.data.gatewayPaymentId}) has been verified.`,
    link: `/account/orders/${ord.order_number}`,
  });

  res.json({ verified: true, orderNumber: ord.order_number });
});

// Customer Orders, Tracking, Invoices, Cancellation
router.get('/orders', (req: AuthedRequest, res) => {
  const db = getDb();
  const orders = db
    .prepare('SELECT * FROM orders WHERE customer_id = ? ORDER BY id DESC')
    .all(req.user!.id) as Array<Record<string, unknown>>;

  const enriched = orders.map((o) => {
    const items = db
      .prepare(`
        SELECT oi.*, s.shop_name AS seller_name, p.slug AS product_slug,
               COALESCE((SELECT pi.image_url FROM product_images pi WHERE pi.product_id = oi.product_id ORDER BY pi.is_primary DESC LIMIT 1), '/images/prod-earrings.jpg') AS image_url
        FROM order_items oi
        JOIN sellers s ON s.id = oi.seller_id
        JOIN products p ON p.id = oi.product_id
        WHERE oi.order_id = ?
      `)
      .all(Number(o.id));
    const shipments = db.prepare('SELECT * FROM shipments WHERE order_id = ?').all(Number(o.id));
    return { ...o, items, shipments };
  });

  res.json({ orders: enriched });
});

router.get('/orders/:orderNumber', (req: AuthedRequest, res) => {
  const db = getDb();
  const order = db
    .prepare('SELECT * FROM orders WHERE order_number = ? AND customer_id = ?')
    .get(req.params.orderNumber, req.user!.id) as Record<string, unknown> | undefined;

  if (!order) {
    res.status(404).json({ error: 'Order not found' });
    return;
  }

  const orderId = Number(order.id);
  const items = db
    .prepare(`
      SELECT oi.*, s.shop_name AS seller_name, s.slug AS seller_slug, p.slug AS product_slug, p.return_eligible, p.return_window_days,
             COALESCE((SELECT pi.image_url FROM product_images pi WHERE pi.product_id = oi.product_id ORDER BY pi.is_primary DESC LIMIT 1), '/images/prod-earrings.jpg') AS image_url
      FROM order_items oi
      JOIN sellers s ON s.id = oi.seller_id
      JOIN products p ON p.id = oi.product_id
      WHERE oi.order_id = ?
    `)
    .all(orderId);

  const shipments = db.prepare('SELECT * FROM shipments WHERE order_id = ?').all(orderId) as Array<Record<string, unknown>>;
  const shipmentsWithTracking = shipments.map((sh) => ({
    ...sh,
    tracking: db
      .prepare('SELECT * FROM shipment_tracking WHERE shipment_id = ? ORDER BY id DESC')
      .all(Number(sh.id)),
  }));

  const history = db
    .prepare('SELECT * FROM order_status_history WHERE order_id = ? ORDER BY id DESC')
    .all(orderId);

  const payment = db
    .prepare('SELECT id, gateway, gateway_order_id, gateway_payment_id, payment_method, amount, status, verified_at, created_at FROM payments WHERE order_id = ?')
    .get(orderId);

  res.json({ order, items, shipments: shipmentsWithTracking, history, payment });
});

router.get('/orders/:orderNumber/invoice', (req: AuthedRequest, res) => {
  const db = getDb();
  const order = db
    .prepare('SELECT * FROM orders WHERE order_number = ? AND customer_id = ?')
    .get(req.params.orderNumber, req.user!.id) as Record<string, unknown> | undefined;

  if (!order) {
    res.status(404).json({ error: 'Order not found' });
    return;
  }

  const items = db
    .prepare(`
      SELECT oi.*, s.shop_name AS seller_name, s.gstin AS seller_gstin, s.shop_address AS seller_address, s.city AS seller_city, s.state AS seller_state
      FROM order_items oi
      JOIN sellers s ON s.id = oi.seller_id
      WHERE oi.order_id = ?
    `)
    .all(Number(order.id));

  res.json({
    invoice: {
      invoiceNumber: `INV-${order.order_number}`,
      issuedAt: order.created_at,
      orderNumber: order.order_number,
      customerName: req.user!.fullName,
      customerEmail: req.user!.email,
      shippingAddress: JSON.parse(String(order.shipping_address_json)),
      subtotal: order.subtotal,
      discountAmount: order.discount_amount,
      shippingCharge: order.shipping_charge,
      taxAmount: order.tax_amount,
      totalAmount: order.total_amount,
      paymentMethod: order.payment_method,
      paymentStatus: order.payment_status,
      items,
    },
  });
});

router.post('/orders/:orderNumber/cancel', (req: AuthedRequest, res) => {
  const schema = z.object({ reason: z.string().min(3).max(300).default('Customer requested cancellation') });
  const parsed = schema.safeParse(req.body);
  const reason = parsed.success ? sanitizePlainText(parsed.data.reason) : 'Customer requested cancellation';

  const db = getDb();
  const order = db
    .prepare('SELECT * FROM orders WHERE order_number = ? AND customer_id = ?')
    .get(req.params.orderNumber, req.user!.id) as
    | { id: number; order_number: string; order_status: string; payment_status: string; total_amount: number }
    | undefined;

  if (!order) {
    res.status(404).json({ error: 'Order not found' });
    return;
  }

  if (!['pending', 'confirmed', 'processing'].includes(order.order_status)) {
    res.status(400).json({ error: `Cannot cancel order once it is ${order.order_status}` });
    return;
  }

  withTransaction((tx) => {
    const items = tx
      .prepare('SELECT id, product_id, variant_id, quantity, seller_id, seller_net_amount, total_price FROM order_items WHERE order_id = ?')
      .all(order.id) as Array<{
      id: number;
      product_id: number;
      variant_id: number | null;
      quantity: number;
      seller_id: number;
      seller_net_amount: number;
      total_price: number;
    }>;

    for (const item of items) {
      const inv = tx
        .prepare('SELECT id, stock_quantity FROM inventory WHERE product_id = ? AND variant_id IS ?')
        .get(item.product_id, item.variant_id) as { id: number; stock_quantity: number } | undefined;
      if (inv) {
        tx.prepare("UPDATE inventory SET stock_quantity = stock_quantity + ?, updated_at = datetime('now') WHERE id = ?").run(
          item.quantity,
          inv.id
        );
        tx.prepare(`
          INSERT INTO inventory_transactions (inventory_id, product_id, change_qty, previous_qty, new_qty, reason, reference_id, created_by)
          VALUES (?, ?, ?, ?, ?, 'order_cancelled', ?, ?)
        `).run(inv.id, item.product_id, item.quantity, inv.stock_quantity, inv.stock_quantity + item.quantity, order.order_number, req.user!.id);
      }
      tx.prepare("UPDATE order_items SET item_status = 'cancelled', cancellation_reason = ?, updated_at = datetime('now') WHERE id = ?").run(
        reason,
        item.id
      );
      tx.prepare("UPDATE seller_commissions SET status = 'reversed' WHERE order_item_id = ?").run(item.id);
    }

    tx.prepare("UPDATE orders SET order_status = 'cancelled', updated_at = datetime('now') WHERE id = ?").run(order.id);
    tx.prepare('INSERT INTO order_status_history (order_id, status, remarks, changed_by) VALUES (?, \'cancelled\', ?, ?)').run(
      order.id,
      reason,
      req.user!.id
    );

    if (order.payment_status === 'paid') {
      const payment = tx.prepare('SELECT id FROM payments WHERE order_id = ?').get(order.id) as { id: number } | undefined;
      const refundNo = `RFD-${Date.now().toString().slice(-6)}`;
      tx.prepare(`
        INSERT INTO refunds (refund_number, order_id, payment_id, user_id, amount, reason, status)
        VALUES (?, ?, ?, ?, ?, ?, 'initiated')
      `).run(refundNo, order.id, payment?.id || null, req.user!.id, order.total_amount, `Order cancellation: ${reason}`);
      tx.prepare("UPDATE orders SET order_status = 'refund_initiated' WHERE id = ?").run(order.id);
    }
  });

  sendUserNotification({
    userId: req.user!.id,
    category: 'order',
    title: `Order ${order.order_number} Cancelled`,
    message: order.payment_status === 'paid' ? 'Your cancellation is confirmed and refund has been initiated.' : 'Your order has been cancelled.',
    link: `/account/orders/${order.order_number}`,
  });

  res.json({ cancelled: true });
});

// Returns & Refunds
router.get('/returns', (req: AuthedRequest, res) => {
  const db = getDb();
  const returns = db
    .prepare(`
      SELECT r.*, o.order_number, oi.product_name, s.shop_name AS seller_name
      FROM returns r
      JOIN orders o ON o.id = r.order_id
      JOIN order_items oi ON oi.id = r.order_item_id
      JOIN sellers s ON s.id = r.seller_id
      WHERE r.customer_id = ?
      ORDER BY r.id DESC
    `)
    .all(req.user!.id);
  res.json({ returns });
});

router.post('/returns', (req: AuthedRequest, res) => {
  const schema = z.object({
    orderItemId: z.number().int().positive(),
    reason: z.string().min(4).max(120),
    comments: z.string().max(600).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid return request' });
    return;
  }

  const db = getDb();
  const item = db
    .prepare(`
      SELECT oi.*, o.customer_id, o.order_number, p.return_eligible
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      JOIN products p ON p.id = oi.product_id
      WHERE oi.id = ? AND o.customer_id = ?
    `)
    .get(parsed.data.orderItemId, req.user!.id) as
    | { id: number; order_id: number; seller_id: number; item_status: string; return_eligible: number; quantity: number; order_number: string }
    | undefined;

  if (!item) {
    res.status(404).json({ error: 'Order item not found' });
    return;
  }
  if (!item.return_eligible) {
    res.status(400).json({ error: 'This item is not eligible for return under hygiene guidelines' });
    return;
  }
  if (item.item_status !== 'delivered') {
    res.status(400).json({ error: 'Returns can only be requested for delivered items' });
    return;
  }

  const returnNumber = `RET-${Date.now().toString().slice(-6)}`;
  withTransaction((tx) => {
    const rRes = tx
      .prepare(`
        INSERT INTO returns (return_number, order_id, order_item_id, customer_id, seller_id, reason, comments, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'requested')
      `)
      .run(
        returnNumber,
        item.order_id,
        item.id,
        req.user!.id,
        item.seller_id,
        sanitizePlainText(parsed.data.reason),
        parsed.data.comments ? sanitizePlainText(parsed.data.comments) : null
      );
    tx.prepare('INSERT INTO return_items (return_id, order_item_id, quantity) VALUES (?, ?, ?)').run(
      Number(rRes.lastInsertRowid),
      item.id,
      item.quantity
    );
    tx.prepare("UPDATE order_items SET item_status = 'return_requested', updated_at = datetime('now') WHERE id = ?").run(item.id);
    tx.prepare("UPDATE orders SET order_status = 'return_requested', updated_at = datetime('now') WHERE id = ?").run(item.order_id);
  });

  res.status(201).json({ returnNumber });
});

router.get('/refunds', (req: AuthedRequest, res) => {
  const db = getDb();
  const refunds = db
    .prepare(`
      SELECT r.*, o.order_number
      FROM refunds r
      JOIN orders o ON o.id = r.order_id
      WHERE r.user_id = ?
      ORDER BY r.id DESC
    `)
    .all(req.user!.id);
  res.json({ refunds });
});

// Payments History, Reviews, Notifications, Support Tickets, Loyalty
router.get('/payments', (req: AuthedRequest, res) => {
  const db = getDb();
  const payments = db
    .prepare(`
      SELECT p.id, p.gateway, p.gateway_order_id, p.gateway_payment_id, p.payment_method, p.amount, p.currency, p.status, p.verified_at, p.created_at,
             o.order_number
      FROM payments p
      JOIN orders o ON o.id = p.order_id
      WHERE p.user_id = ?
      ORDER BY p.id DESC
    `)
    .all(req.user!.id);
  res.json({ payments });
});

router.get('/reviews', (req: AuthedRequest, res) => {
  const db = getDb();
  const reviews = db
    .prepare(`
      SELECT pr.*, p.name AS product_name, p.slug AS product_slug
      FROM product_reviews pr
      JOIN products p ON p.id = pr.product_id
      WHERE pr.user_id = ?
      ORDER BY pr.id DESC
    `)
    .all(req.user!.id);
  res.json({ reviews });
});

router.get('/notifications', (req: AuthedRequest, res) => {
  const db = getDb();
  const notifications = db
    .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 40')
    .all(req.user!.id);
  const unreadCount = (
    db.prepare('SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = ? AND is_read = 0').get(req.user!.id) as { cnt: number }
  ).cnt;
  res.json({ notifications, unreadCount });
});

router.post('/notifications/read-all', (req: AuthedRequest, res) => {
  const db = getDb();
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user!.id);
  res.json({ markedRead: true });
});

router.get('/tickets', (req: AuthedRequest, res) => {
  const db = getDb();
  const tickets = db
    .prepare('SELECT * FROM support_tickets WHERE user_id = ? ORDER BY id DESC')
    .all(req.user!.id) as Array<Record<string, unknown>>;
  const enriched = tickets.map((t) => ({
    ...t,
    messages: db
      .prepare(`
        SELECT sm.*, u.full_name AS sender_name
        FROM support_messages sm
        JOIN users u ON u.id = sm.sender_id
        WHERE sm.ticket_id = ? AND sm.is_internal = 0
        ORDER BY sm.id ASC
      `)
      .all(Number(t.id)),
  }));
  res.json({ tickets: enriched });
});

router.post('/tickets', (req: AuthedRequest, res) => {
  const schema = z.object({
    orderId: z.number().int().positive().nullable().optional(),
    category: z.string().min(2).max(60),
    priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
    subject: z.string().min(4).max(160),
    message: z.string().min(10).max(2000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid support ticket' });
    return;
  }

  const ticketNumber = `TKT-${Date.now().toString().slice(-6)}`;
  withTransaction((tx) => {
    const tRes = tx
      .prepare(`
        INSERT INTO support_tickets (ticket_number, user_id, order_id, category, priority, subject)
        VALUES (?, ?, ?, ?, ?, ?)
      `)
      .run(
        ticketNumber,
        req.user!.id,
        parsed.data.orderId ?? null,
        sanitizePlainText(parsed.data.category),
        parsed.data.priority,
        sanitizePlainText(parsed.data.subject)
      );
    tx.prepare('INSERT INTO support_messages (ticket_id, sender_id, message) VALUES (?, ?, ?)').run(
      Number(tRes.lastInsertRowid),
      req.user!.id,
      sanitizePlainText(parsed.data.message)
    );
  });

  res.status(201).json({ ticketNumber });
});

router.post('/tickets/:id/messages', (req: AuthedRequest, res) => {
  const schema = z.object({ message: z.string().min(2).max(2000) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Message cannot be empty' });
    return;
  }
  const db = getDb();
  const ticket = db
    .prepare('SELECT id FROM support_tickets WHERE id = ? AND user_id = ?')
    .get(Number(req.params.id), req.user!.id) as { id: number } | undefined;
  if (!ticket) {
    res.status(404).json({ error: 'Support ticket not found' });
    return;
  }

  db.prepare('INSERT INTO support_messages (ticket_id, sender_id, message) VALUES (?, ?, ?)').run(
    ticket.id,
    req.user!.id,
    sanitizePlainText(parsed.data.message)
  );
  db.prepare("UPDATE support_tickets SET status = 'open', updated_at = datetime('now') WHERE id = ?").run(ticket.id);
  res.status(201).json({ sent: true });
});

router.get('/loyalty', (req: AuthedRequest, res) => {
  const db = getDb();
  const user = db.prepare('SELECT loyalty_points_balance, referral_code FROM users WHERE id = ?').get(req.user!.id);
  const transactions = db
    .prepare('SELECT * FROM loyalty_transactions WHERE user_id = ? ORDER BY id DESC LIMIT 30')
    .all(req.user!.id);
  res.json({ loyalty: user, transactions });
});

export default router;
