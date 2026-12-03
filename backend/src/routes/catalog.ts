import { Router } from 'express';
import { z } from 'zod';
import { getDb, withTransaction } from '../db/client.ts';
import { authenticate, optionalAuth, type AuthedRequest } from '../middleware/auth.ts';
import { sanitizePlainText } from '../middleware/security.ts';
import { checkPincodeServiceability } from '../services/logistics.ts';

const router = Router();

const PRODUCT_CARD_SELECT = `
  SELECT
    p.id, p.name, p.slug, p.sku, p.short_description, p.mrp, p.selling_price,
    p.discount_percent, p.rating_avg, p.review_count, p.sales_count,
    p.is_featured, p.is_trending, p.is_sponsored, p.cod_eligible, p.return_eligible,
    p.created_at,
    c.id AS category_id, c.name AS category_name, c.slug AS category_slug,
    b.id AS brand_id, b.name AS brand_name, b.slug AS brand_slug,
    s.id AS seller_id, s.shop_name AS seller_name, s.slug AS seller_slug, s.rating_avg AS seller_rating,
    COALESCE((SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC, pi.sort_order ASC LIMIT 1), '/images/prod-earrings.jpg') AS primary_image,
    COALESCE((SELECT SUM(i.stock_quantity) FROM inventory i WHERE i.product_id = p.id), 0) AS total_stock
  FROM products p
  JOIN categories c ON c.id = p.category_id
  JOIN sellers s ON s.id = p.seller_id
  LEFT JOIN brands b ON b.id = p.brand_id
  WHERE p.approval_status = 'approved'
    AND p.deleted_at IS NULL
    AND s.verification_status = 'approved'
    AND s.deleted_at IS NULL
`;

router.get('/home', optionalAuth, (req: AuthedRequest, res) => {
  const db = getDb();

  const banners = db.prepare('SELECT * FROM banners WHERE is_active = 1 ORDER BY display_order ASC').all();
  const campaigns = db
    .prepare("SELECT * FROM promotional_campaigns WHERE is_active = 1 AND ends_at >= datetime('now') ORDER BY id ASC")
    .all();

  const categories = db
    .prepare(`
      SELECT c.*, COUNT(p.id) AS product_count
      FROM categories c
      LEFT JOIN products p ON p.category_id = c.id AND p.approval_status = 'approved' AND p.deleted_at IS NULL
      WHERE c.is_active = 1
      GROUP BY c.id
      ORDER BY c.display_order ASC
    `)
    .all();

  const featured = db.prepare(`${PRODUCT_CARD_SELECT} AND p.is_featured = 1 ORDER BY p.sales_count DESC LIMIT 8`).all();
  const trending = db.prepare(`${PRODUCT_CARD_SELECT} AND p.is_trending = 1 ORDER BY p.rating_avg DESC, p.sales_count DESC LIMIT 8`).all();
  const bestSellers = db.prepare(`${PRODUCT_CARD_SELECT} ORDER BY p.sales_count DESC LIMIT 8`).all();
  const newArrivals = db.prepare(`${PRODUCT_CARD_SELECT} ORDER BY p.created_at DESC, p.id DESC LIMIT 8`).all();
  const specialOffers = db.prepare(`${PRODUCT_CARD_SELECT} AND p.discount_percent >= 25 ORDER BY p.discount_percent DESC LIMIT 8`).all();

  const featuredSellers = db
    .prepare(`
      SELECT s.id, s.shop_name, s.slug, s.city, s.state, s.store_logo, s.store_description, s.rating_avg,
             COUNT(p.id) AS product_count
      FROM sellers s
      LEFT JOIN products p ON p.seller_id = s.id AND p.approval_status = 'approved' AND p.deleted_at IS NULL
      WHERE s.verification_status = 'approved' AND s.deleted_at IS NULL
      GROUP BY s.id
      ORDER BY s.rating_avg DESC
      LIMIT 6
    `)
    .all();

  const brands = db.prepare('SELECT * FROM brands WHERE is_active = 1 ORDER BY is_featured DESC, name ASC').all();

  let recentlyViewed: unknown[] = [];
  if (req.user) {
    recentlyViewed = db
      .prepare(`
        SELECT p.id, p.name, p.slug, p.mrp, p.selling_price, p.discount_percent, p.rating_avg,
               COALESCE((SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC LIMIT 1), '/images/prod-earrings.jpg') AS primary_image
        FROM recently_viewed_products rvp
        JOIN products p ON p.id = rvp.product_id
        WHERE rvp.user_id = ? AND p.approval_status = 'approved' AND p.deleted_at IS NULL
        ORDER BY rvp.viewed_at DESC
        LIMIT 6
      `)
      .all(req.user.id);
  }

  // Personalized or rating-based recommendations
  const recommended = db.prepare(`${PRODUCT_CARD_SELECT} ORDER BY p.rating_avg DESC, p.review_count DESC LIMIT 8`).all();

  res.json({
    banners,
    campaigns,
    categories,
    featured,
    trending,
    bestSellers,
    newArrivals,
    specialOffers,
    featuredSellers,
    brands,
    recentlyViewed,
    recommended,
  });
});

router.get('/categories', (_req, res) => {
  const db = getDb();
  const categories = db
    .prepare(`
      SELECT c.*, COUNT(p.id) AS product_count
      FROM categories c
      LEFT JOIN products p ON p.category_id = c.id AND p.approval_status = 'approved' AND p.deleted_at IS NULL
      WHERE c.is_active = 1
      GROUP BY c.id
      ORDER BY c.display_order ASC
    `)
    .all() as Array<Record<string, unknown>>;

  const subcategories = db.prepare('SELECT * FROM subcategories WHERE is_active = 1 ORDER BY name ASC').all() as Array<{
    id: number;
    category_id: number;
    name: string;
    slug: string;
  }>;

  const grouped = categories.map((c) => ({
    ...c,
    subcategories: subcategories.filter((sc) => sc.category_id === c.id),
  }));

  res.json({ categories: grouped });
});

router.get('/brands', (_req, res) => {
  const db = getDb();
  const brands = db.prepare('SELECT * FROM brands WHERE is_active = 1 ORDER BY name ASC').all();
  res.json({ brands });
});

router.get('/sellers', (_req, res) => {
  const db = getDb();
  const sellers = db
    .prepare(`
      SELECT s.id, s.shop_name, s.slug, s.city, s.state, s.store_logo, s.store_description, s.rating_avg,
             COUNT(p.id) AS product_count
      FROM sellers s
      LEFT JOIN products p ON p.seller_id = s.id AND p.approval_status = 'approved' AND p.deleted_at IS NULL
      WHERE s.verification_status = 'approved' AND s.deleted_at IS NULL
      GROUP BY s.id
      ORDER BY s.shop_name ASC
    `)
    .all();
  res.json({ sellers });
});

router.get('/search/suggestions', optionalAuth, (req: AuthedRequest, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const db = getDb();

  const popularSearches = [
    'Kundan Jhumkas',
    'Niacinamide Serum',
    'Matte Lipstick',
    'Pearl Claw Clip',
    'Sandalwood Perfume',
    'Meenakari Bangles',
  ];

  let recentSearches: string[] = [];
  if (req.user) {
    const rows = db
      .prepare('SELECT DISTINCT query FROM search_history WHERE user_id = ? ORDER BY id DESC LIMIT 5')
      .all(req.user.id) as { query: string }[];
    recentSearches = rows.map((r) => r.query);
  }

  if (!q) {
    res.json({ suggestions: [], categories: [], brands: [], popularSearches, recentSearches });
    return;
  }

  const pattern = `%${q}%`;
  const products = db
    .prepare(`
      SELECT p.id, p.name, p.slug, p.selling_price, c.name AS category_name,
             COALESCE((SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC LIMIT 1), '/images/prod-earrings.jpg') AS image_url
      FROM products p
      JOIN categories c ON c.id = p.category_id
      JOIN sellers s ON s.id = p.seller_id
      WHERE p.approval_status = 'approved' AND p.deleted_at IS NULL AND s.verification_status = 'approved'
        AND (p.name LIKE ? OR p.short_description LIKE ? OR c.name LIKE ?)
      ORDER BY p.sales_count DESC
      LIMIT 6
    `)
    .all(pattern, pattern, pattern);

  const categories = db
    .prepare('SELECT id, name, slug FROM categories WHERE is_active = 1 AND name LIKE ? LIMIT 4')
    .all(pattern);

  const brands = db
    .prepare('SELECT id, name, slug FROM brands WHERE is_active = 1 AND name LIKE ? LIMIT 4')
    .all(pattern);

  res.json({ suggestions: products, categories, brands, popularSearches, recentSearches });
});

router.get('/products', optionalAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
  const subcategory = typeof req.query.subcategory === 'string' ? req.query.subcategory.trim() : '';
  const brand = typeof req.query.brand === 'string' ? req.query.brand.trim() : '';
  const seller = typeof req.query.seller === 'string' ? req.query.seller.trim() : '';
  const minPrice = Number(req.query.minPrice) || 0;
  const maxPrice = Number(req.query.maxPrice) || 0;
  const minRating = Number(req.query.minRating) || 0;
  const minDiscount = Number(req.query.minDiscount) || 0;
  const inStock = req.query.inStock === 'true';
  const sort = typeof req.query.sort === 'string' ? req.query.sort : 'popularity';
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(48, Math.max(1, Number(req.query.limit) || 16));
  const offset = (page - 1) * limit;

  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (q) {
    const pat = `%${q}%`;
    conditions.push('(p.name LIKE ? OR p.short_description LIKE ? OR p.description LIKE ? OR b.name LIKE ? OR c.name LIKE ? OR s.shop_name LIKE ?)');
    params.push(pat, pat, pat, pat, pat, pat);
  }
  if (category) {
    conditions.push('c.slug = ?');
    params.push(category);
  }
  if (subcategory) {
    conditions.push('EXISTS (SELECT 1 FROM subcategories sc WHERE sc.id = p.subcategory_id AND sc.slug = ?)');
    params.push(subcategory);
  }
  if (brand) {
    conditions.push('b.slug = ?');
    params.push(brand);
  }
  if (seller) {
    conditions.push('s.slug = ?');
    params.push(seller);
  }
  if (minPrice > 0) {
    conditions.push('p.selling_price >= ?');
    params.push(minPrice);
  }
  if (maxPrice > 0) {
    conditions.push('p.selling_price <= ?');
    params.push(maxPrice);
  }
  if (minRating > 0) {
    conditions.push('p.rating_avg >= ?');
    params.push(minRating);
  }
  if (minDiscount > 0) {
    conditions.push('p.discount_percent >= ?');
    params.push(minDiscount);
  }
  if (inStock) {
    conditions.push('COALESCE((SELECT SUM(i.stock_quantity) FROM inventory i WHERE i.product_id = p.id), 0) > 0');
  }

  const whereExtra = conditions.length > 0 ? ` AND ${conditions.join(' AND ')}` : '';

  let orderBy = 'p.sales_count DESC, p.rating_avg DESC';
  switch (sort) {
    case 'price_asc':
      orderBy = 'p.selling_price ASC';
      break;
    case 'price_desc':
      orderBy = 'p.selling_price DESC';
      break;
    case 'newest':
      orderBy = 'p.created_at DESC, p.id DESC';
      break;
    case 'rating':
      orderBy = 'p.rating_avg DESC, p.review_count DESC';
      break;
    case 'discount':
      orderBy = 'p.discount_percent DESC';
      break;
    default:
      orderBy = 'p.is_sponsored DESC, p.sales_count DESC, p.rating_avg DESC';
  }

  const countRow = db
    .prepare(`
      SELECT COUNT(*) AS total
      FROM products p
      JOIN categories c ON c.id = p.category_id
      JOIN sellers s ON s.id = p.seller_id
      LEFT JOIN brands b ON b.id = p.brand_id
      WHERE p.approval_status = 'approved'
        AND p.deleted_at IS NULL
        AND s.verification_status = 'approved'
        AND s.deleted_at IS NULL
        ${whereExtra}
    `)
    .get(...params) as { total: number };

  const items = db
    .prepare(`${PRODUCT_CARD_SELECT} ${whereExtra} ORDER BY ${orderBy} LIMIT ? OFFSET ?`)
    .all(...params, limit, offset);

  if (q && req.user) {
    db.prepare('INSERT INTO search_history (user_id, query, results_count) VALUES (?, ?, ?)').run(
      req.user.id,
      q,
      countRow.total
    );
  }

  res.json({
    products: items,
    pagination: {
      page,
      limit,
      total: countRow.total,
      totalPages: Math.max(1, Math.ceil(countRow.total / limit)),
    },
  });
});

router.get('/products/:slug', optionalAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const product = db
    .prepare(`
      SELECT p.*,
             c.name AS category_name, c.slug AS category_slug,
             b.name AS brand_name, b.slug AS brand_slug, b.description AS brand_description,
             s.id AS seller_id, s.shop_name AS seller_name, s.slug AS seller_slug,
             s.city AS seller_city, s.state AS seller_state, s.rating_avg AS seller_rating,
             s.store_logo AS seller_logo, s.store_description AS seller_description
      FROM products p
      JOIN categories c ON c.id = p.category_id
      JOIN sellers s ON s.id = p.seller_id
      LEFT JOIN brands b ON b.id = p.brand_id
      WHERE p.slug = ? AND p.approval_status = 'approved' AND p.deleted_at IS NULL AND s.verification_status = 'approved'
    `)
    .get(req.params.slug) as Record<string, unknown> | undefined;

  if (!product) {
    res.status(404).json({ error: 'Product not found' });
    return;
  }

  const productId = Number(product.id);
  db.prepare('UPDATE products SET view_count = view_count + 1 WHERE id = ?').run(productId);

  if (req.user) {
    db.prepare(`
      INSERT INTO recently_viewed_products (user_id, product_id, viewed_at)
      VALUES (?, ?, datetime('now'))
      ON CONFLICT(user_id, product_id) DO UPDATE SET viewed_at = datetime('now')
    `).run(req.user.id, productId);
  }

  const images = db
    .prepare('SELECT id, image_url, alt_text, is_primary FROM product_images WHERE product_id = ? ORDER BY is_primary DESC, sort_order ASC')
    .all(productId);

  const variants = db
    .prepare(`
      SELECT pv.*, COALESCE(i.stock_quantity, 0) AS stock_quantity
      FROM product_variants pv
      LEFT JOIN inventory i ON i.variant_id = pv.id AND i.product_id = pv.product_id
      WHERE pv.product_id = ? AND pv.is_active = 1
      ORDER BY pv.is_default DESC, pv.id ASC
    `)
    .all(productId);

  const baseInventory = db
    .prepare('SELECT stock_quantity, low_stock_threshold FROM inventory WHERE product_id = ? AND variant_id IS NULL')
    .get(productId) as { stock_quantity: number; low_stock_threshold: number } | undefined;

  const totalStock =
    variants.length > 0
      ? (variants as Array<{ stock_quantity: number }>).reduce((acc, v) => acc + Number(v.stock_quantity || 0), 0)
      : Number(baseInventory?.stock_quantity || 0);

  const attributes = db.prepare('SELECT attribute_name, attribute_value FROM product_attributes WHERE product_id = ?').all(productId);

  const reviews = db
    .prepare(`
      SELECT pr.*, u.full_name AS author_name
      FROM product_reviews pr
      JOIN users u ON u.id = pr.user_id
      WHERE pr.product_id = ? AND pr.moderation_status = 'approved'
      ORDER BY pr.verified_purchase DESC, pr.helpful_count DESC, pr.id DESC
    `)
    .all(productId);

  const questions = db
    .prepare(`
      SELECT pq.*, u.full_name AS asked_by_name, ans.full_name AS answered_by_name
      FROM product_questions pq
      JOIN users u ON u.id = pq.user_id
      LEFT JOIN users ans ON ans.id = pq.answered_by
      WHERE pq.product_id = ?
      ORDER BY pq.id DESC
    `)
    .all(productId);

  const related = db
    .prepare(`${PRODUCT_CARD_SELECT} AND p.category_id = ? AND p.id != ? ORDER BY p.sales_count DESC LIMIT 4`)
    .all(Number(product.category_id), productId);

  const frequentlyBoughtTogether = db
    .prepare(`${PRODUCT_CARD_SELECT} AND p.id != ? AND p.category_id != ? ORDER BY p.rating_avg DESC LIMIT 3`)
    .all(productId, Number(product.category_id));

  res.json({
    product: { ...product, total_stock: totalStock },
    images,
    variants,
    attributes,
    reviews,
    questions,
    related,
    frequentlyBoughtTogether,
  });
});

router.get('/compare', (req, res) => {
  const raw = typeof req.query.ids === 'string' ? req.query.ids : '';
  const ids = raw
    .split(',')
    .map((x) => Number(x.trim()))
    .filter((n) => Number.isInteger(n) && n > 0)
    .slice(0, 4);

  if (ids.length === 0) {
    res.json({ products: [] });
    return;
  }

  const db = getDb();
  const placeholders = ids.map(() => '?').join(',');
  const products = db
    .prepare(`
      SELECT p.id, p.name, p.slug, p.mrp, p.selling_price, p.discount_percent,
             p.rating_avg, p.review_count, p.return_eligible, p.return_window_days, p.cod_eligible,
             p.ingredients, p.net_quantity, p.shelf_life, p.country_of_origin, p.certifications,
             c.name AS category_name, b.name AS brand_name, s.shop_name AS seller_name, s.rating_avg AS seller_rating,
             COALESCE((SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC LIMIT 1), '/images/prod-earrings.jpg') AS primary_image,
             COALESCE((SELECT SUM(i.stock_quantity) FROM inventory i WHERE i.product_id = p.id), 0) AS total_stock
      FROM products p
      JOIN categories c ON c.id = p.category_id
      JOIN sellers s ON s.id = p.seller_id
      LEFT JOIN brands b ON b.id = p.brand_id
      WHERE p.id IN (${placeholders}) AND p.approval_status = 'approved' AND p.deleted_at IS NULL
    `)
    .all(...ids) as Array<Record<string, unknown>>;

  const enriched = products.map((p) => {
    const attrs = db
      .prepare('SELECT attribute_name, attribute_value FROM product_attributes WHERE product_id = ?')
      .all(Number(p.id));
    return { ...p, attributes: attrs };
  });

  res.json({ products: enriched });
});

router.get('/pincode/:code', (req, res) => {
  const code = req.params.code.trim();
  const quote = checkPincodeServiceability(code);
  res.json({ quote });
});

router.post('/products/:id/reviews', authenticate, (req: AuthedRequest, res) => {
  const schema = z.object({
    rating: z.number().int().min(1).max(5),
    title: z.string().min(3).max(120),
    comment: z.string().min(10).max(1500),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid review' });
    return;
  }

  const productId = Number(req.params.id);
  const db = getDb();
  const product = db.prepare('SELECT id FROM products WHERE id = ? AND deleted_at IS NULL').get(productId);
  if (!product) {
    res.status(404).json({ error: 'Product not found' });
    return;
  }

  const verifiedOrder = db
    .prepare(`
      SELECT o.id
      FROM orders o
      JOIN order_items oi ON oi.order_id = o.id
      WHERE o.customer_id = ? AND oi.product_id = ? AND oi.item_status = 'delivered'
      LIMIT 1
    `)
    .get(req.user!.id, productId) as { id: number } | undefined;

  try {
    withTransaction((tx) => {
      tx.prepare(`
        INSERT INTO product_reviews (product_id, user_id, order_id, rating, title, comment, verified_purchase)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        productId,
        req.user!.id,
        verifiedOrder?.id || null,
        parsed.data.rating,
        sanitizePlainText(parsed.data.title),
        sanitizePlainText(parsed.data.comment),
        verifiedOrder ? 1 : 0
      );

      const stats = tx
        .prepare("SELECT AVG(rating) AS avg_r, COUNT(*) AS cnt FROM product_reviews WHERE product_id = ? AND moderation_status = 'approved'")
        .get(productId) as { avg_r: number; cnt: number };

      tx.prepare('UPDATE products SET rating_avg = ?, review_count = ? WHERE id = ?').run(
        Number((stats.avg_r || 0).toFixed(2)),
        stats.cnt,
        productId
      );
    });
    res.status(201).json({ created: true, verifiedPurchase: Boolean(verifiedOrder) });
  } catch {
    res.status(409).json({ error: 'You have already reviewed this product' });
  }
});

router.post('/reviews/:reviewId/helpful', authenticate, (req: AuthedRequest, res) => {
  const reviewId = Number(req.params.reviewId);
  const db = getDb();
  const resInsert = db
    .prepare('INSERT OR IGNORE INTO review_helpful_votes (review_id, user_id) VALUES (?, ?)')
    .run(reviewId, req.user!.id);
  if (resInsert.changes > 0) {
    db.prepare('UPDATE product_reviews SET helpful_count = helpful_count + 1 WHERE id = ?').run(reviewId);
  }
  res.json({ voted: true });
});

router.post('/reviews/:reviewId/report', authenticate, (req: AuthedRequest, res) => {
  const reviewId = Number(req.params.reviewId);
  const db = getDb();
  db.prepare('UPDATE product_reviews SET reported_count = reported_count + 1 WHERE id = ?').run(reviewId);
  res.json({ reported: true });
});

router.post('/products/:id/questions', authenticate, (req: AuthedRequest, res) => {
  const schema = z.object({ question: z.string().min(6).max(500) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Question must be at least 6 characters' });
    return;
  }
  const db = getDb();
  db.prepare('INSERT INTO product_questions (product_id, user_id, question) VALUES (?, ?, ?)').run(
    Number(req.params.id),
    req.user!.id,
    sanitizePlainText(parsed.data.question)
  );
  res.status(201).json({ submitted: true });
});

router.post('/questions/:qId/answer', authenticate, (req: AuthedRequest, res) => {
  const schema = z.object({ answer: z.string().min(3).max(1000) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Answer cannot be empty' });
    return;
  }
  const db = getDb();
  const qRow = db
    .prepare(`
      SELECT pq.id, p.seller_id
      FROM product_questions pq
      JOIN products p ON p.id = pq.product_id
      WHERE pq.id = ?
    `)
    .get(Number(req.params.qId)) as { id: number; seller_id: number } | undefined;

  if (!qRow) {
    res.status(404).json({ error: 'Question not found' });
    return;
  }

  const isAdmin = req.user!.roles.includes('super_admin') || req.user!.roles.includes('admin');
  const isOwningSeller = req.user!.sellerId === qRow.seller_id;
  if (!isAdmin && !isOwningSeller) {
    res.status(403).json({ error: 'Only the product seller or marketplace admin can answer' });
    return;
  }

  db.prepare("UPDATE product_questions SET answer = ?, answered_by = ?, answered_at = datetime('now') WHERE id = ?").run(
    sanitizePlainText(parsed.data.answer),
    req.user!.id,
    qRow.id
  );
  res.json({ answered: true });
});

export default router;
