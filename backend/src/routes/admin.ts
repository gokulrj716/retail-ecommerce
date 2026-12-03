import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getDb, withTransaction } from '../db/client.ts';
import { authenticate, requireRoles, type AuthedRequest } from '../middleware/auth.ts';
import { sanitizePlainText, writeAdminActivity } from '../middleware/security.ts';
import { sendUserNotification } from '../services/notifications.ts';

const router = Router();
router.use(authenticate);
router.use(requireRoles('super_admin', 'admin', 'support_agent', 'inventory_manager', 'delivery_manager'));

router.get('/dashboard', (_req, res) => {
  const db = getDb();

  const customers = (db.prepare("SELECT COUNT(*) AS cnt FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id WHERE r.name = 'customer' AND u.deleted_at IS NULL").get() as { cnt: number }).cnt;
  const totalSellers = (db.prepare('SELECT COUNT(*) AS cnt FROM sellers WHERE deleted_at IS NULL').get() as { cnt: number }).cnt;
  const pendingSellers = (db.prepare("SELECT COUNT(*) AS cnt FROM sellers WHERE verification_status = 'pending' AND deleted_at IS NULL").get() as { cnt: number }).cnt;
  const totalProducts = (db.prepare('SELECT COUNT(*) AS cnt FROM products WHERE deleted_at IS NULL').get() as { cnt: number }).cnt;
  const pendingProducts = (db.prepare("SELECT COUNT(*) AS cnt FROM products WHERE approval_status = 'pending' AND deleted_at IS NULL").get() as { cnt: number }).cnt;
  const totalOrders = (db.prepare('SELECT COUNT(*) AS cnt FROM orders').get() as { cnt: number }).cnt;
  const totalRevenue = (db.prepare("SELECT COALESCE(SUM(total_amount), 0) AS rev FROM orders WHERE order_status != 'cancelled'").get() as { rev: number }).rev;
  const platformCommission = (db.prepare("SELECT COALESCE(SUM(commission_amount), 0) AS comm FROM seller_commissions WHERE status != 'reversed'").get() as { comm: number }).comm;
  const pendingReturns = (db.prepare("SELECT COUNT(*) AS cnt FROM returns WHERE status = 'requested'").get() as { cnt: number }).cnt;
  const pendingRefunds = (db.prepare("SELECT COUNT(*) AS cnt FROM refunds WHERE status IN ('initiated', 'processing')").get() as { cnt: number }).cnt;

  const categoryPerformance = db
    .prepare(`
      SELECT c.name, COUNT(oi.id) AS units_sold, COALESCE(SUM(oi.total_price), 0) AS revenue
      FROM categories c
      LEFT JOIN products p ON p.category_id = c.id
      LEFT JOIN order_items oi ON oi.product_id = p.id AND oi.item_status != 'cancelled'
      GROUP BY c.id
      ORDER BY revenue DESC
      LIMIT 8
    `)
    .all();

  const revenueSeries = db
    .prepare(`
      SELECT date(created_at) AS day, COUNT(*) AS orders, COALESCE(SUM(total_amount), 0) AS revenue
      FROM orders
      WHERE order_status != 'cancelled'
      GROUP BY date(created_at)
      ORDER BY day DESC
      LIMIT 14
    `)
    .all();

  res.json({
    kpis: {
      totalCustomers: customers,
      totalSellers,
      pendingSellerApprovals: pendingSellers,
      totalProducts,
      pendingProductApprovals: pendingProducts,
      totalOrders,
      totalRevenue: Number(totalRevenue.toFixed(2)),
      platformCommission: Number(platformCommission.toFixed(2)),
      pendingReturns,
      pendingRefunds,
    },
    categoryPerformance,
    revenueSeries,
  });
});

// Seller Management
router.get('/sellers', requireRoles('super_admin', 'admin'), (_req, res) => {
  const db = getDb();
  const sellers = db
    .prepare(`
      SELECT s.id, s.user_id, s.shop_name, s.slug, s.owner_name, s.business_email, s.business_mobile,
             s.city, s.state, s.pincode, s.business_type, s.pan_masked, s.gstin,
             s.verification_status, s.rejection_reason, s.commission_rate, s.rating_avg,
             s.total_orders, s.total_revenue, s.available_balance, s.created_at
      FROM sellers s
      WHERE s.deleted_at IS NULL
      ORDER BY CASE WHEN s.verification_status = 'pending' THEN 0 ELSE 1 END, s.id DESC
    `)
    .all();
  res.json({ sellers });
});

router.patch('/sellers/:id/verify', requireRoles('super_admin', 'admin'), (req: AuthedRequest, res) => {
  const schema = z.object({
    status: z.enum(['approved', 'rejected', 'suspended']),
    commissionRate: z.number().min(1).max(40).optional(),
    reason: z.string().max(300).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid seller verification payload' });
    return;
  }

  const db = getDb();
  const seller = db.prepare('SELECT id, user_id, shop_name FROM sellers WHERE id = ?').get(Number(req.params.id)) as
    | { id: number; user_id: number; shop_name: string }
    | undefined;
  if (!seller) {
    res.status(404).json({ error: 'Seller not found' });
    return;
  }

  withTransaction((tx) => {
    tx.prepare(`
      UPDATE sellers
      SET verification_status = ?,
          commission_rate = COALESCE(?, commission_rate),
          rejection_reason = ?,
          verified_by = ?,
          verified_at = datetime('now'),
          updated_at = datetime('now')
      WHERE id = ?
    `).run(
      parsed.data.status,
      parsed.data.commissionRate ?? null,
      parsed.data.reason ? sanitizePlainText(parsed.data.reason) : null,
      req.user!.id,
      seller.id
    );

    if (parsed.data.status === 'approved') {
      tx.prepare("UPDATE seller_documents SET verification_status = 'verified' WHERE seller_id = ?").run(seller.id);
      tx.prepare('UPDATE seller_bank_accounts SET verified = 1 WHERE seller_id = ?').run(seller.id);
    }
  });

  sendUserNotification({
    userId: seller.user_id,
    category: 'seller',
    title: `Store Verification: ${parsed.data.status.toUpperCase()}`,
    message:
      parsed.data.status === 'approved'
        ? `Congratulations! ${seller.shop_name} is approved. You may now publish products and receive orders.`
        : `Status updated to ${parsed.data.status}. ${parsed.data.reason || ''}`,
    link: '/seller',
  });

  writeAdminActivity({
    adminUserId: req.user!.id,
    action: `seller_${parsed.data.status}`,
    targetType: 'seller',
    targetId: seller.id,
    details: parsed.data.reason || `Commission: ${parsed.data.commissionRate ?? 'unchanged'}`,
    req,
  });

  res.json({ updated: true, status: parsed.data.status });
});

// Product Moderation
router.get('/products', requireRoles('super_admin', 'admin', 'inventory_manager'), (_req, res) => {
  const db = getDb();
  const products = db
    .prepare(`
      SELECT p.*, c.name AS category_name, s.shop_name AS seller_name,
             COALESCE((SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC LIMIT 1), '/images/prod-earrings.jpg') AS primary_image,
             COALESCE((SELECT SUM(i.stock_quantity) FROM inventory i WHERE i.product_id = p.id), 0) AS total_stock
      FROM products p
      JOIN categories c ON c.id = p.category_id
      JOIN sellers s ON s.id = p.seller_id
      WHERE p.deleted_at IS NULL
      ORDER BY CASE WHEN p.approval_status = 'pending' THEN 0 ELSE 1 END, p.id DESC
    `)
    .all();
  res.json({ products });
});

router.patch('/products/:id/moderate', requireRoles('super_admin', 'admin', 'inventory_manager'), (req: AuthedRequest, res) => {
  const schema = z.object({
    approvalStatus: z.enum(['approved', 'rejected', 'archived']).optional(),
    reason: z.string().max(300).optional(),
    isFeatured: z.boolean().optional(),
    isTrending: z.boolean().optional(),
    isSponsored: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid moderation payload' });
    return;
  }

  const db = getDb();
  const prod = db.prepare('SELECT id, seller_id, name FROM products WHERE id = ?').get(Number(req.params.id)) as
    | { id: number; seller_id: number; name: string }
    | undefined;
  if (!prod) {
    res.status(404).json({ error: 'Product not found' });
    return;
  }

  db.prepare(`
    UPDATE products
    SET approval_status = COALESCE(?, approval_status),
        rejection_reason = COALESCE(?, rejection_reason),
        is_featured = COALESCE(?, is_featured),
        is_trending = COALESCE(?, is_trending),
        is_sponsored = COALESCE(?, is_sponsored),
        updated_at = datetime('now')
    WHERE id = ?
  `).run(
    parsed.data.approvalStatus ?? null,
    parsed.data.reason ? sanitizePlainText(parsed.data.reason) : null,
    parsed.data.isFeatured !== undefined ? Number(parsed.data.isFeatured) : null,
    parsed.data.isTrending !== undefined ? Number(parsed.data.isTrending) : null,
    parsed.data.isSponsored !== undefined ? Number(parsed.data.isSponsored) : null,
    prod.id
  );

  writeAdminActivity({
    adminUserId: req.user!.id,
    action: `product_moderated_${parsed.data.approvalStatus || 'flags'}`,
    targetType: 'product',
    targetId: prod.id,
    details: parsed.data.reason,
    req,
  });

  res.json({ updated: true });
});

// Customer Management
router.get('/customers', requireRoles('super_admin', 'admin', 'support_agent'), (req, res) => {
  const q = typeof req.query.q === 'string' ? `%${req.query.q.trim()}%` : '%';
  const db = getDb();
  const customers = db
    .prepare(`
      SELECT u.id, u.full_name, u.email, u.mobile, u.status, u.email_verified, u.loyalty_points_balance, u.last_login_at, u.created_at,
             COUNT(DISTINCT o.id) AS total_orders,
             COALESCE(SUM(o.total_amount), 0) AS total_spent
      FROM users u
      JOIN user_roles ur ON ur.user_id = u.id
      JOIN roles r ON r.id = ur.role_id
      LEFT JOIN orders o ON o.customer_id = u.id
      WHERE r.name = 'customer' AND u.deleted_at IS NULL
        AND (u.full_name LIKE ? OR u.email LIKE ? OR u.mobile LIKE ?)
      GROUP BY u.id
      ORDER BY u.id DESC
    `)
    .all(q, q, q);
  res.json({ customers });
});

router.patch('/customers/:id/status', requireRoles('super_admin', 'admin'), (req: AuthedRequest, res) => {
  const schema = z.object({ status: z.enum(['active', 'suspended']) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid status' });
    return;
  }

  const db = getDb();
  const targetId = Number(req.params.id);
  db.prepare("UPDATE users SET status = ?, updated_at = datetime('now') WHERE id = ?").run(parsed.data.status, targetId);
  if (parsed.data.status === 'suspended') {
    db.prepare("UPDATE user_sessions SET revoked_at = datetime('now') WHERE user_id = ?").run(targetId);
  }
  writeAdminActivity({ adminUserId: req.user!.id, action: `customer_${parsed.data.status}`, targetType: 'user', targetId, req });
  res.json({ updated: true });
});

// Orders, Returns & Refunds
router.get('/orders', (_req, res) => {
  const db = getDb();
  const orders = db
    .prepare(`
      SELECT o.*, u.full_name AS customer_name, u.email AS customer_email
      FROM orders o
      JOIN users u ON u.id = o.customer_id
      ORDER BY o.id DESC
      LIMIT 100
    `)
    .all();
  res.json({ orders });
});

router.get('/returns', (_req, res) => {
  const db = getDb();
  const returns = db
    .prepare(`
      SELECT r.*, o.order_number, oi.product_name, oi.total_price, s.shop_name AS seller_name, u.full_name AS customer_name
      FROM returns r
      JOIN orders o ON o.id = r.order_id
      JOIN order_items oi ON oi.id = r.order_item_id
      JOIN sellers s ON s.id = r.seller_id
      JOIN users u ON u.id = r.customer_id
      ORDER BY r.id DESC
    `)
    .all();
  res.json({ returns });
});

router.patch('/returns/:id', requireRoles('super_admin', 'admin', 'delivery_manager'), (req: AuthedRequest, res) => {
  const schema = z.object({
    status: z.enum(['approved', 'rejected', 'pickup_scheduled', 'received', 'refunded']),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid return status' });
    return;
  }

  const db = getDb();
  const ret = db
    .prepare(`
      SELECT r.*, oi.product_id, oi.variant_id, oi.quantity, oi.total_price, o.payment_status, o.order_number
      FROM returns r
      JOIN order_items oi ON oi.id = r.order_item_id
      JOIN orders o ON o.id = r.order_id
      WHERE r.id = ?
    `)
    .get(Number(req.params.id)) as
    | {
        id: number;
        order_id: number;
        order_item_id: number;
        customer_id: number;
        product_id: number;
        variant_id: number | null;
        quantity: number;
        total_price: number;
        payment_status: string;
        order_number: string;
      }
    | undefined;

  if (!ret) {
    res.status(404).json({ error: 'Return request not found' });
    return;
  }

  withTransaction((tx) => {
    tx.prepare(`
      UPDATE returns
      SET status = ?,
          approved_by = ?,
          pickup_scheduled_at = CASE WHEN ? = 'pickup_scheduled' THEN datetime('now', '+1 day') ELSE pickup_scheduled_at END,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(parsed.data.status, req.user!.id, parsed.data.status, ret.id);

    if (parsed.data.status === 'received' || parsed.data.status === 'refunded') {
      const inv = tx
        .prepare('SELECT id, stock_quantity FROM inventory WHERE product_id = ? AND variant_id IS ?')
        .get(ret.product_id, ret.variant_id) as { id: number; stock_quantity: number } | undefined;
      if (inv && parsed.data.status === 'received') {
        tx.prepare('UPDATE inventory SET stock_quantity = stock_quantity + ? WHERE id = ?').run(ret.quantity, inv.id);
        tx.prepare(`
          INSERT INTO inventory_transactions (inventory_id, product_id, change_qty, previous_qty, new_qty, reason, reference_id, created_by)
          VALUES (?, ?, ?, ?, ?, 'return_restocked', ?, ?)
        `).run(inv.id, ret.product_id, ret.quantity, inv.stock_quantity, inv.stock_quantity + ret.quantity, ret.order_number, req.user!.id);
      }

      if (parsed.data.status === 'refunded') {
        const payment = tx.prepare('SELECT id FROM payments WHERE order_id = ?').get(ret.order_id) as { id: number } | undefined;
        const rfdNo = `RFD-${Date.now().toString().slice(-6)}`;
        tx.prepare(`
          INSERT INTO refunds (refund_number, order_id, order_item_id, payment_id, user_id, amount, reason, status, processed_by, processed_at)
          VALUES (?, ?, ?, ?, ?, ?, 'Approved return refund', 'completed', ?, datetime('now'))
        `).run(rfdNo, ret.order_id, ret.order_item_id, payment?.id || null, ret.customer_id, ret.total_price, req.user!.id);
        tx.prepare("UPDATE order_items SET item_status = 'refunded' WHERE id = ?").run(ret.order_item_id);
        tx.prepare("UPDATE seller_commissions SET status = 'reversed' WHERE order_item_id = ?").run(ret.order_item_id);
      }
    }
  });

  sendUserNotification({
    userId: ret.customer_id,
    category: 'return',
    title: `Return Update for ${ret.order_number}`,
    message: `Your return request status is now ${parsed.data.status.replace(/_/g, ' ')}.`,
    link: '/account',
  });

  writeAdminActivity({ adminUserId: req.user!.id, action: `return_${parsed.data.status}`, targetType: 'return', targetId: ret.id, req });
  res.json({ updated: true });
});

router.get('/finance', requireRoles('super_admin', 'admin'), (_req, res) => {
  const db = getDb();
  const payments = db
    .prepare('SELECT p.*, o.order_number FROM payments p JOIN orders o ON o.id = p.order_id ORDER BY p.id DESC LIMIT 50')
    .all();
  const refunds = db
    .prepare('SELECT r.*, o.order_number FROM refunds r JOIN orders o ON o.id = r.order_id ORDER BY r.id DESC LIMIT 50')
    .all();
  const payouts = db
    .prepare('SELECT sp.*, s.shop_name FROM seller_payouts sp JOIN sellers s ON s.id = sp.seller_id ORDER BY sp.id DESC LIMIT 50')
    .all();
  res.json({ payments, refunds, payouts });
});

router.patch('/payouts/:id', requireRoles('super_admin'), (req: AuthedRequest, res) => {
  const schema = z.object({ status: z.enum(['processing', 'completed', 'failed']), notes: z.string().max(200).optional() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid payout update' });
    return;
  }
  const db = getDb();
  db.prepare(`
    UPDATE seller_payouts
    SET status = ?, notes = COALESCE(?, notes), processed_by = ?, processed_at = datetime('now')
    WHERE id = ?
  `).run(parsed.data.status, parsed.data.notes || null, req.user!.id, Number(req.params.id));

  writeAdminActivity({ adminUserId: req.user!.id, action: `payout_${parsed.data.status}`, targetType: 'seller_payout', targetId: req.params.id, req });
  res.json({ updated: true });
});

// CMS: Banners, Coupons, Campaigns, Static Pages
router.get('/cms', requireRoles('super_admin', 'admin'), (_req, res) => {
  const db = getDb();
  res.json({
    banners: db.prepare('SELECT * FROM banners ORDER BY display_order ASC').all(),
    coupons: db.prepare('SELECT * FROM coupons ORDER BY id DESC').all(),
    campaigns: db.prepare('SELECT * FROM promotional_campaigns ORDER BY id DESC').all(),
    pages: db.prepare('SELECT slug, title, updated_at FROM static_pages ORDER BY title ASC').all(),
  });
});

router.post('/banners', requireRoles('super_admin', 'admin'), (req: AuthedRequest, res) => {
  const schema = z.object({
    title: z.string().min(3).max(120),
    subtitle: z.string().max(240).optional(),
    ctaLabel: z.string().max(50).default('Shop Now'),
    ctaLink: z.string().min(1).max(200),
    imageUrl: z.string().min(1).max(300),
    placement: z.enum(['hero', 'promo_strip', 'category_feature']).default('hero'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid banner payload' });
    return;
  }
  const db = getDb();
  const r = db
    .prepare('INSERT INTO banners (title, subtitle, cta_label, cta_link, image_url, placement) VALUES (?, ?, ?, ?, ?, ?)')
    .run(
      sanitizePlainText(parsed.data.title),
      parsed.data.subtitle ? sanitizePlainText(parsed.data.subtitle) : null,
      sanitizePlainText(parsed.data.ctaLabel),
      parsed.data.ctaLink,
      parsed.data.imageUrl,
      parsed.data.placement
    );
  writeAdminActivity({ adminUserId: req.user!.id, action: 'banner_created', targetType: 'banner', targetId: Number(r.lastInsertRowid), req });
  res.status(201).json({ id: Number(r.lastInsertRowid) });
});

router.delete('/banners/:id', requireRoles('super_admin', 'admin'), (req: AuthedRequest, res) => {
  const db = getDb();
  db.prepare('DELETE FROM banners WHERE id = ?').run(Number(req.params.id));
  writeAdminActivity({ adminUserId: req.user!.id, action: 'banner_deleted', targetType: 'banner', targetId: req.params.id, req });
  res.json({ deleted: true });
});

router.post('/coupons', requireRoles('super_admin', 'admin'), (req: AuthedRequest, res) => {
  const schema = z.object({
    code: z.string().min(3).max(30),
    title: z.string().min(3).max(100),
    description: z.string().max(240).optional(),
    discountType: z.enum(['percentage', 'fixed']),
    discountValue: z.number().positive(),
    minOrderValue: z.number().min(0).default(0),
    maxDiscount: z.number().positive().nullable().optional(),
    firstOrderOnly: z.boolean().default(false),
    expiresInDays: z.number().int().min(1).max(365).default(30),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid coupon payload' });
    return;
  }
  const d = parsed.data;
  const db = getDb();
  try {
    const r = db
      .prepare(`
        INSERT INTO coupons (code, title, description, discount_type, discount_value, min_order_value, max_discount, first_order_only, expires_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now', '+' || ? || ' days'))
      `)
      .run(
        d.code.trim().toUpperCase(),
        sanitizePlainText(d.title),
        d.description ? sanitizePlainText(d.description) : null,
        d.discountType,
        d.discountValue,
        d.minOrderValue,
        d.maxDiscount ?? null,
        d.firstOrderOnly ? 1 : 0,
        d.expiresInDays
      );
    writeAdminActivity({ adminUserId: req.user!.id, action: 'coupon_created', targetType: 'coupon', targetId: Number(r.lastInsertRowid), req });
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  } catch {
    res.status(409).json({ error: 'Coupon code already exists' });
  }
});

// Support Tickets
router.get('/tickets', requireRoles('super_admin', 'admin', 'support_agent'), (_req, res) => {
  const db = getDb();
  const tickets = db
    .prepare(`
      SELECT st.*, u.full_name AS customer_name, u.email AS customer_email
      FROM support_tickets st
      JOIN users u ON u.id = st.user_id
      ORDER BY st.id DESC
    `)
    .all() as Array<Record<string, unknown>>;

  const enriched = tickets.map((t) => ({
    ...t,
    messages: db
      .prepare('SELECT sm.*, u.full_name AS sender_name FROM support_messages sm JOIN users u ON u.id = sm.sender_id WHERE sm.ticket_id = ? ORDER BY sm.id ASC')
      .all(Number(t.id)),
  }));
  res.json({ tickets: enriched });
});

router.post('/tickets/:id/reply', requireRoles('super_admin', 'admin', 'support_agent'), (req: AuthedRequest, res) => {
  const schema = z.object({
    message: z.string().min(2).max(2000),
    status: z.enum(['in_progress', 'waiting_customer', 'resolved', 'closed']).default('waiting_customer'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid reply message required' });
    return;
  }
  const db = getDb();
  const ticketId = Number(req.params.id);
  const ticket = db.prepare('SELECT id, user_id, ticket_number FROM support_tickets WHERE id = ?').get(ticketId) as
    | { id: number; user_id: number; ticket_number: string }
    | undefined;
  if (!ticket) {
    res.status(404).json({ error: 'Ticket not found' });
    return;
  }
  db.prepare('INSERT INTO support_messages (ticket_id, sender_id, message) VALUES (?, ?, ?)').run(
    ticketId,
    req.user!.id,
    sanitizePlainText(parsed.data.message)
  );
  db.prepare("UPDATE support_tickets SET status = ?, assigned_to = ?, updated_at = datetime('now') WHERE id = ?").run(
    parsed.data.status,
    req.user!.id,
    ticketId
  );
  sendUserNotification({
    userId: ticket.user_id,
    category: 'order',
    title: `Support Reply on ${ticket.ticket_number}`,
    message: parsed.data.message.slice(0, 120),
    link: '/account',
  });
  res.json({ replied: true });
});

// Security Audit Logs & Fraud Alerts
router.get('/security/logs', requireRoles('super_admin', 'admin'), (_req, res) => {
  const db = getDb();
  const auditLogs = db
    .prepare(`
      SELECT al.*, u.email AS actor_email
      FROM audit_logs al
      LEFT JOIN users u ON u.id = al.actor_user_id
      ORDER BY al.id DESC
      LIMIT 60
    `)
    .all();
  const adminLogs = db
    .prepare(`
      SELECT aal.*, u.email AS admin_email
      FROM admin_activity_logs aal
      JOIN users u ON u.id = aal.admin_user_id
      ORDER BY aal.id DESC
      LIMIT 60
    `)
    .all();
  const fraudAlerts = db
    .prepare(`
      SELECT fa.*, u.email AS user_email, s.shop_name AS seller_name
      FROM fraud_alerts fa
      LEFT JOIN users u ON u.id = fa.user_id
      LEFT JOIN sellers s ON s.id = fa.seller_id
      ORDER BY fa.id DESC
      LIMIT 40
    `)
    .all();

  res.json({ auditLogs, adminLogs, fraudAlerts });
});

router.patch('/security/fraud-alerts/:id', requireRoles('super_admin', 'admin'), (req: AuthedRequest, res) => {
  const schema = z.object({ status: z.enum(['investigating', 'resolved', 'dismissed']) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid status' });
    return;
  }
  const db = getDb();
  db.prepare('UPDATE fraud_alerts SET status = ? WHERE id = ?').run(parsed.data.status, Number(req.params.id));
  writeAdminActivity({ adminUserId: req.user!.id, action: `fraud_alert_${parsed.data.status}`, targetType: 'fraud_alert', targetId: req.params.id, req });
  res.json({ updated: true });
});

export default router;
