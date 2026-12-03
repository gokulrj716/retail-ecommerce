import { getDb, withTransaction } from './client.ts';
import { encryptSensitive, hashPassword, maskString } from '../utils/crypto.ts';

export function seedDatabase(): void {
  const db = getDb();

  const existingRoles = db.prepare('SELECT COUNT(*) as cnt FROM roles').get() as { cnt: number };
  if (existingRoles.cnt > 0) {
    return;
  }

  withTransaction((tx) => {
    // 1. Seed 7 RBAC Roles
    const roles = [
      ['super_admin', 'Super Administrator', 'Full marketplace governance, financial settlements, and security settings'],
      ['admin', 'Marketplace Admin', 'Seller verification, product moderation, order disputes, and CMS'],
      ['seller', 'Retail Seller', 'Manage own store, products, inventory, orders, and payouts'],
      ['customer', 'Customer', 'Browse, purchase, track orders, review products, and request returns'],
      ['support_agent', 'Support Agent', 'View assigned support tickets and assist customers'],
      ['inventory_manager', 'Inventory Manager', 'Monitor stock levels, low-stock alerts, and SKU audits'],
      ['delivery_manager', 'Delivery & Operations Manager', 'Manage shipments, couriers, and serviceable pincodes'],
    ] as const;

    const insertRole = tx.prepare('INSERT INTO roles (name, display_name, description) VALUES (?, ?, ?)');
    for (const [name, display, desc] of roles) {
      insertRole.run(name, display, desc);
    }

    // 2. Seed Permissions & Role-Permission Matrix
    const permissions = [
      ['users:read', 'users', 'View user profiles'],
      ['users:manage', 'users', 'Suspend or reactivate customer accounts'],
      ['sellers:approve', 'sellers', 'Approve, reject, or suspend seller shops'],
      ['sellers:commission', 'sellers', 'Update seller commission rates'],
      ['products:moderate', 'products', 'Approve, reject, or remove marketplace listings'],
      ['products:own', 'products', 'Create and manage own seller products'],
      ['inventory:manage', 'inventory', 'Adjust stock and inspect inventory history'],
      ['orders:read_all', 'orders', 'View all marketplace orders'],
      ['orders:manage_own', 'orders', 'Manage own seller order items'],
      ['finance:manage', 'finance', 'Process settlements, payouts, and refunds'],
      ['logistics:manage', 'logistics', 'Manage couriers, tracking, and serviceable pincodes'],
      ['support:manage', 'support', 'Respond to and resolve customer support tickets'],
      ['cms:manage', 'cms', 'Manage banners, campaigns, coupons, and static pages'],
      ['audit:read', 'security', 'View audit logs, admin activity logs, and fraud alerts'],
    ] as const;

    const insertPerm = tx.prepare('INSERT INTO permissions (code, module, description) VALUES (?, ?, ?)');
    for (const [code, mod, desc] of permissions) {
      insertPerm.run(code, mod, desc);
    }

    const roleRows = tx.prepare('SELECT id, name FROM roles').all() as { id: number; name: string }[];
    const permRows = tx.prepare('SELECT id, code FROM permissions').all() as { id: number; code: string }[];
    const roleMap = new Map(roleRows.map((r) => [r.name, r.id]));
    const permMap = new Map(permRows.map((p) => [p.code, p.id]));

    const assignPerms = (roleName: string, codes: string[]) => {
      const rId = roleMap.get(roleName)!;
      const stmt = tx.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)');
      for (const code of codes) {
        const pId = permMap.get(code);
        if (pId) stmt.run(rId, pId);
      }
    };

    assignPerms('super_admin', permRows.map((p) => p.code));
    assignPerms('admin', ['users:read', 'users:manage', 'sellers:approve', 'products:moderate', 'orders:read_all', 'support:manage', 'cms:manage', 'audit:read']);
    assignPerms('seller', ['products:own', 'inventory:manage', 'orders:manage_own']);
    assignPerms('support_agent', ['users:read', 'orders:read_all', 'support:manage']);
    assignPerms('inventory_manager', ['inventory:manage', 'products:moderate']);
    assignPerms('delivery_manager', ['orders:read_all', 'logistics:manage']);

    // 3. Seed Users (Admin, Support, Sellers, Customers)
    const adminMfaSecret = 'JBSWY3DPEHPK3PXP'; // Standard RFC 6238 base32 secret for local test verification
    const insertUser = tx.prepare(`
      INSERT INTO users (full_name, email, mobile, password_hash, email_verified, mobile_verified, mfa_enabled, mfa_secret, loyalty_points_balance, referral_code)
      VALUES (?, ?, ?, ?, 1, 1, ?, ?, ?, ?)
    `);

    const superAdminId = Number(
      insertUser.run('Aarav Deshmukh', 'admin@zariya.in', '9820000001', hashPassword('Admin@Zariya2026!'), 1, encryptSensitive(adminMfaSecret), 0, 'ZARYAADMIN1').lastInsertRowid
    );
    const supportId = Number(
      insertUser.run('Meera Nair', 'support@zariya.in', '9820000002', hashPassword('Support@Zariya2026!'), 0, null, 0, 'ZARYASUPP1').lastInsertRowid
    );
    const seller1UserId = Number(
      insertUser.run('Kavya Rajput', 'kavya@jaipurkundan.in', '9829011122', hashPassword('Seller@123456'), 0, null, 0, 'SELLKAVYA1').lastInsertRowid
    );
    const seller2UserId = Number(
      insertUser.run('Dr. Ananya Rao', 'ananya@vedaapothecary.in', '9845022233', hashPassword('Seller@123456'), 0, null, 0, 'SELLVEDA02').lastInsertRowid
    );
    const seller3UserId = Number(
      insertUser.run('Rohan Merchant', 'rohan@atelierlumiere.in', '9811033344', hashPassword('Seller@123456'), 0, null, 0, 'SELLATEL03').lastInsertRowid
    );
    const seller4UserId = Number(
      insertUser.run('Nandini Verma', 'nandini@tressesandco.in', '9833044455', hashPassword('Seller@123456'), 0, null, 0, 'SELLTRES04').lastInsertRowid
    );
    const pendingSellerUserId = Number(
      insertUser.run('Farhan Siddiqui', 'farhan@lucknowicraft.in', '9839055566', hashPassword('Seller@123456'), 0, null, 0, 'SELLPEND05').lastInsertRowid
    );
    const customer1Id = Number(
      insertUser.run('Priya Sharma', 'priya@example.in', '9876543210', hashPassword('Customer@1234'), 0, null, 250, 'PRIYA250').lastInsertRowid
    );
    const customer2Id = Number(
      insertUser.run('Diya Kapoor', 'diya@example.in', '9876543211', hashPassword('Customer@1234'), 0, null, 120, 'DIYA120').lastInsertRowid
    );

    const assignRole = tx.prepare('INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)');
    assignRole.run(superAdminId, roleMap.get('super_admin')!);
    assignRole.run(supportId, roleMap.get('support_agent')!);
    assignRole.run(seller1UserId, roleMap.get('seller')!);
    assignRole.run(seller2UserId, roleMap.get('seller')!);
    assignRole.run(seller3UserId, roleMap.get('seller')!);
    assignRole.run(seller4UserId, roleMap.get('seller')!);
    assignRole.run(pendingSellerUserId, roleMap.get('seller')!);
    assignRole.run(customer1Id, roleMap.get('customer')!);
    assignRole.run(customer2Id, roleMap.get('customer')!);

    // Notification preferences for users
    const insertNotifPref = tx.prepare('INSERT INTO notification_preferences (user_id) VALUES (?)');
    for (const uid of [superAdminId, supportId, seller1UserId, seller2UserId, seller3UserId, seller4UserId, pendingSellerUserId, customer1Id, customer2Id]) {
      insertNotifPref.run(uid);
    }

    // Customer Addresses
    const insertAddr = tx.prepare(`
      INSERT INTO user_addresses (user_id, label, recipient_name, mobile, address_line1, address_line2, landmark, city, state, pincode, is_default)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertAddr.run(customer1Id, 'Home', 'Priya Sharma', '9876543210', 'Flat 402, Rosewood Residency, Indiranagar 100ft Rd', 'HAL 2nd Stage', 'Near Metro Pillar 78', 'Bengaluru', 'Karnataka', '560038', 1);
    insertAddr.run(customer1Id, 'Office', 'Priya Sharma', '9876543210', 'Tower B, 6th Floor, Embassy Tech Village', 'Outer Ring Road', 'Bellandur Gate', 'Bengaluru', 'Karnataka', '560103', 0);
    insertAddr.run(customer2Id, 'Home', 'Diya Kapoor', '9876543211', '14B Pali Hill Mansions, Bandra West', null, 'Near Pali Market', 'Mumbai', 'Maharashtra', '400050', 1);

    // 4. Seed Sellers (4 approved + 1 pending verification)
    const insertSeller = tx.prepare(`
      INSERT INTO sellers (user_id, shop_name, slug, owner_name, business_email, business_mobile, shop_address, city, state, pincode, business_type, pan_encrypted, pan_masked, gstin, store_logo, store_description, verification_status, commission_rate, rating_avg, verified_by, verified_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    `);

    const seller1Id = Number(insertSeller.run(
      seller1UserId, 'Jaipur Kundan House', 'jaipur-kundan-house', 'Kavya Rajput', 'kavya@jaipurkundan.in', '9829011122',
      '42 Johari Bazaar, Old City', 'Jaipur', 'Rajasthan', '302003', 'Partnership',
      encryptSensitive('ABCPR1234K'), maskString('ABCPR1234K', 4), '08ABCPR1234K1Z5',
      '/images/prod-earrings.jpg',
      'Third-generation Jaipur artisans crafting 22k gold-plated kundan, meenakari, and freshwater pearl heritage jewellery.',
      'approved', 12.0, 4.8, superAdminId
    ).lastInsertRowid);

    const seller2Id = Number(insertSeller.run(
      seller2UserId, 'Veda Botanical Apothecary', 'veda-botanical-apothecary', 'Dr. Ananya Rao', 'ananya@vedaapothecary.in', '9845022233',
      '18 Lavelle Road, Shanthala Nagar', 'Bengaluru', 'Karnataka', '560001', 'Private Limited',
      encryptSensitive('AABCV8821R'), maskString('AABCV8821R', 4), '29AABCV8821R1Z2',
      '/images/prod-serum.jpg',
      'Dermatologist-formulated clinical botanical skincare, cold-pressed oils, and clean personal care.',
      'approved', 15.0, 4.9, superAdminId
    ).lastInsertRowid);

    const seller3Id = Number(insertSeller.run(
      seller3UserId, 'Atelier Lumiere Paris-Mumbai', 'atelier-lumiere', 'Rohan Merchant', 'rohan@atelierlumiere.in', '9811033344',
      '7 Kala Ghoda Art Precinct, Fort', 'Mumbai', 'Maharashtra', '400001', 'Private Limited',
      encryptSensitive('AAACA7712M'), maskString('AAACA7712M', 4), '27AAACA7712M1Z9',
      '/images/prod-perfume.jpg',
      'Fine mineral makeup, velvet lipsticks, artisanal extrait de parfum, and structured vegan leather accessories.',
      'approved', 14.0, 4.7, superAdminId
    ).lastInsertRowid);

    const seller4Id = Number(insertSeller.run(
      seller4UserId, 'Tresses & Silks Studio', 'tresses-and-silks', 'Nandini Verma', 'nandini@tressesandco.in', '9833044455',
      '109 Khan Market Middle Lane', 'New Delhi', 'Delhi', '110003', 'Proprietorship',
      encryptSensitive('BKHPN4421V'), maskString('BKHPN4421V', 4), '07BKHPN4421V1Z1',
      '/images/prod-hairclip.jpg',
      'Mulberry silk hair accessories, cellulose acetate claw clips, watches, sunglasses, and grooming tools.',
      'approved', 10.0, 4.6, superAdminId
    ).lastInsertRowid);

    // Pending Seller (must NOT be allowed to publish products until Admin approves)
    const pendingSellerId = Number(tx.prepare(`
      INSERT INTO sellers (user_id, shop_name, slug, owner_name, business_email, business_mobile, shop_address, city, state, pincode, business_type, pan_encrypted, pan_masked, gstin, store_description, verification_status, commission_rate)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 12.0)
    `).run(
      pendingSellerUserId, 'Lucknowi Chikankari & Jewels', 'lucknowi-craft', 'Farhan Siddiqui', 'farhan@lucknowicraft.in', '9839055566',
      '22 Hazratganj Crossing', 'Lucknow', 'Uttar Pradesh', '226001', 'Proprietorship',
      encryptSensitive('DDFPS9912L'), maskString('DDFPS9912L', 4), '09DDFPS9912L1Z4',
      'Handcrafted silver-tone filigree accessories and attar blends awaiting admin KYC approval.'
    ).lastInsertRowid);

    // Seller bank accounts & documents
    const insertBank = tx.prepare(`
      INSERT INTO seller_bank_accounts (seller_id, account_holder_name, bank_name, account_number_encrypted, account_number_masked, ifsc_code, verified)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    insertBank.run(seller1Id, 'Jaipur Kundan House', 'HDFC Bank', encryptSensitive('50200019283746'), maskString('50200019283746', 4), 'HDFC0000124', 1);
    insertBank.run(seller2Id, 'Veda Botanical Apothecary Pvt Ltd', 'ICICI Bank', encryptSensitive('000205019283'), maskString('000205019283', 4), 'ICIC0000002', 1);
    insertBank.run(seller3Id, 'Atelier Lumiere Retail Pvt Ltd', 'Axis Bank', encryptSensitive('919020048172635'), maskString('919020048172635', 4), 'UTIB0000004', 1);
    insertBank.run(seller4Id, 'Nandini Verma', 'Kotak Mahindra Bank', encryptSensitive('331209874512'), maskString('331209874512', 4), 'KKBK0000172', 1);
    insertBank.run(pendingSellerId, 'Farhan Siddiqui', 'State Bank of India', encryptSensitive('30918273645'), maskString('30918273645', 4), 'SBIN0000125', 0);

    const insertDoc = tx.prepare(`
      INSERT INTO seller_documents (seller_id, document_type, document_number_masked, file_path, verification_status)
      VALUES (?, ?, ?, ?, ?)
    `);
    insertDoc.run(seller1Id, 'GST Certificate', '08ABCPR***1Z5', '/uploads/docs/jaipur-gst.pdf', 'verified');
    insertDoc.run(seller2Id, 'CDSCO Cosmetic Manufacturing License', 'KA-COS-2024-881', '/uploads/docs/veda-cdsco.pdf', 'verified');
    insertDoc.run(pendingSellerId, 'PAN Card & Trade License', 'DDFPS***2L', '/uploads/docs/lucknowi-kyc.pdf', 'pending');

    // 5. Seed All 18 Main Categories + Subcategories
    const categoriesData = [
      ['Fancy Accessories', 'fancy-accessories', 'Curated statement brooches, hairpins, belts, and festive accents', '/images/prod-hairclip.jpg', ['Statement Brooches', 'Festive Clutches', 'Saree Pins']],
      ['Jewellery', 'jewellery', 'Fine fashion, temple, kundan, and sterling silver-plated jewellery', '/images/prod-necklace.jpg', ['Kundan Sets', 'Temple Jewellery', 'Oxidised Silver']],
      ['Earrings', 'earrings', 'Jhumkas, chandbalis, pearl drops, and everyday gold hoops', '/images/prod-earrings.jpg', ['Jhumkas', 'Chandbalis', 'Studs & Hoops']],
      ['Necklaces', 'necklaces', 'Layered pendants, bridal chokers, and pearl strands', '/images/prod-necklace.jpg', ['Chokers', 'Layered Chains', 'Pendant Sets']],
      ['Bangles', 'bangles', 'Meenakari kadas, glass-cut bangles, and stackable cuffs', '/images/prod-bangles.jpg', ['Meenakari Kadas', 'Bridal Chooda Sets', 'Minimal Cuffs']],
      ['Bracelets', 'bracelets', 'Tennis bracelets, charm links, and gemstone cuffs', '/images/prod-bangles.jpg', ['Chain Bracelets', 'Gemstone Cuffs']],
      ['Rings', 'rings', 'Solitaire-cut cocktail rings, stackable bands, and adjustable rings', '/images/prod-earrings.jpg', ['Cocktail Rings', 'Minimalist Bands']],
      ['Hair Accessories', 'hair-accessories', 'Acetate claw clips, mulberry silk scrunchies, and bridal gajras', '/images/prod-hairclip.jpg', ['Claw Clips', 'Silk Scrunchies', 'Headbands']],
      ['Handbags', 'handbags', 'Crossbody satchels, structured totes, and embroidered potlis', '/images/prod-handbag.jpg', ['Crossbody Bags', 'Evening Potlis', 'Totes']],
      ['Watches', 'watches', 'Minimalist dress watches, mother-of-pearl dials, and mesh straps', '/images/prod-watch.svg', ['Leather Strap Watches', 'Bracelet Watches']],
      ['Sunglasses', 'sunglasses', 'UV400 polarized cat-eye, aviator, and tortoiseshell frames', '/images/prod-watch.svg', ['Cat-Eye Frames', 'Oversized UV400']],
      ['Cosmetics', 'cosmetics', 'Clean-label everyday cosmetics crafted for Indian skin tones', '/images/prod-lipstick.svg', ['Clean Beauty', 'Travel Minis']],
      ['Makeup', 'makeup', 'Velvet lipsticks, mineral eyeshadow palettes, and serum foundations', '/images/prod-eyeshadow.svg', ['Lips', 'Eyes', 'Face']],
      ['Skincare', 'skincare', 'Actives, serums, barrier creams, and botanical sunscreens', '/images/prod-serum.jpg', ['Serums & Actives', 'Moisturisers', 'Cleansers']],
      ['Haircare', 'haircare', 'Cold-pressed scalp oils, bond-repair masks, and peptide serums', '/images/prod-serum.jpg', ['Scalp Serums', 'Hair Masks']],
      ['Personal Care', 'personal-care', 'Bath rituals, body butters, mineral deodorants, and hand creams', '/images/prod-serum.jpg', ['Body Care', 'Bath Rituals']],
      ['Perfumes', 'perfumes', 'Extrait de parfum, floral mists, and traditional alcohol-free attars', '/images/prod-perfume.jpg', ['Eau de Parfum', 'Artisanal Attars']],
      ['Beauty Tools', 'beauty-tools', 'Jade gua sha, rose quartz rollers, vegan brushes, and eyelash curlers', '/images/prod-eyeshadow.svg', ['Facial Rollers', 'Makeup Brushes']],
    ] as const;

    const insertCat = tx.prepare(`
      INSERT INTO categories (name, slug, description, image_url, banner_url, display_order)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const insertSubcat = tx.prepare(`
      INSERT INTO subcategories (category_id, name, slug) VALUES (?, ?, ?)
    `);

    const catMap = new Map<string, number>();
    const subcatMap = new Map<string, number>();

    categoriesData.forEach(([name, slug, desc, img, subs], idx) => {
      const catId = Number(insertCat.run(name, slug, desc, img, img, idx + 1).lastInsertRowid);
      catMap.set(slug, catId);
      for (const subName of subs) {
        const subSlug = `${slug}-${subName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
        const subId = Number(insertSubcat.run(catId, subName, subSlug).lastInsertRowid);
        subcatMap.set(subSlug, subId);
      }
    });

    // 6. Seed Brands
    const brandsData = [
      ['Kaya & Karat', 'kaya-and-karat', 'Heritage Jaipur jewellery reimagined for modern wardrobes', 'India', 1],
      ['Veda Botanica', 'veda-botanica', 'Clinical Ayurvedic skincare backed by dermatological science', 'India', 1],
      ['Lumiere Paris-IN', 'lumiere-paris-in', 'Weightless mineral pigments and clean velvet lip colours', 'India', 1],
      ['Saffron & Oud', 'saffron-and-oud', 'Small-batch perfumery distilled in Kannauj and Grasse', 'India', 1],
      ['Maison Tress', 'maison-tress', 'Cellulose acetate hairware and pure mulberry silk essentials', 'India', 1],
      ['Aurelia Time', 'aurelia-time', 'Minimalist dress timepieces with sapphire-coated crystal', 'India', 0],
      ['Kala Carry', 'kala-carry', 'PETA-approved vegan leather bags with solid brass hardware', 'India', 1],
      ['Solace Beauty', 'solace-beauty', 'Precision vegan makeup brushes and crystal facial tools', 'India', 0],
    ] as const;

    const insertBrand = tx.prepare(`
      INSERT INTO brands (name, slug, description, country_of_origin, is_featured) VALUES (?, ?, ?, ?, ?)
    `);
    const brandMap = new Map<string, number>();
    for (const [name, slug, desc, origin, featured] of brandsData) {
      brandMap.set(slug, Number(insertBrand.run(name, slug, desc, origin, featured).lastInsertRowid));
    }

    // 7. Seed Rich Catalog across all 18 Categories
    interface SeedProduct {
      sellerId: number;
      catSlug: string;
      brandSlug: string;
      name: string;
      slug: string;
      sku: string;
      shortDesc: string;
      desc: string;
      mrp: number;
      price: number;
      featured: number;
      trending: number;
      images: string[];
      stock: number;
      variants?: Array<{ name: string; size?: string; color?: string; colorHex?: string; sku: string; mrp: number; price: number; stock: number }>;
      attrs: Array<[string, string]>;
      cosmetic?: {
        ingredients: string;
        netQty: string;
        mfg: string;
        exp: string;
        shelfLife: string;
        usage: string;
        manufacturer: string;
        origin: string;
        certifications: string;
      };
    }

    const productsSeed: SeedProduct[] = [
      {
        sellerId: seller1Id, catSlug: 'earrings', brandSlug: 'kaya-and-karat',
        name: 'Maharani Pearl & Kundan Chandbali Jhumkas',
        slug: 'maharani-pearl-kundan-chandbali-jhumkas',
        sku: 'KK-EAR-001',
        shortDesc: '22k micron gold-plated brass with hand-strung freshwater pearls',
        desc: 'Handcrafted in Johari Bazaar, these balanced lightweight jhumkas pair polki-cut kundan stones with luminous freshwater seed pearls and an anti-tarnish micron gold finish suitable for all-day festive wear.',
        mrp: 2899, price: 1999, featured: 1, trending: 1,
        images: ['/images/prod-earrings.jpg', '/images/hero-jewellery.jpg'],
        stock: 34,
        variants: [
          { name: 'Antique Gold / Ivory Pearl', color: 'Antique Gold', colorHex: '#C59B43', sku: 'KK-EAR-001-GLD', mrp: 2899, price: 1999, stock: 22 },
          { name: 'Rose Gold / Blush Pearl', color: 'Rose Gold', colorHex: '#B76E79', sku: 'KK-EAR-001-RSG', mrp: 2999, price: 2099, stock: 12 },
        ],
        attrs: [['Base Metal', 'Lead-free Jewel Brass'], ['Plating', '22k Micron Gold'], ['Closure', 'Push Back with Support Chain'], ['Weight', '18g per pair']],
      },
      {
        sellerId: seller1Id, catSlug: 'necklaces', brandSlug: 'kaya-and-karat',
        name: 'Nizam Emerald-Cut Layered Choker Necklace',
        slug: 'nizam-emerald-cut-layered-choker',
        sku: 'KK-NCK-002',
        shortDesc: 'Adjustable bridal-grade kundan & simulated emerald choker with matching studs',
        desc: 'Artisanal multi-strand layered choker featuring deep emerald-toned glass hydro stones framed by meenakari reverse work and an adjustable silk dori.',
        mrp: 4999, price: 3499, featured: 1, trending: 1,
        images: ['/images/prod-necklace.jpg', '/images/hero-jewellery.jpg'],
        stock: 18,
        variants: [
          { name: 'Emerald Green & Gold', color: 'Emerald', colorHex: '#047857', sku: 'KK-NCK-002-EMR', mrp: 4999, price: 3499, stock: 12 },
          { name: 'Ruby Maroon & Gold', color: 'Ruby', colorHex: '#991B1B', sku: 'KK-NCK-002-RBY', mrp: 4999, price: 3499, stock: 6 },
        ],
        attrs: [['Plating', '22k Heritage Gold Finish'], ['Stone Type', 'Kundan & Hydro Emerald'], ['Adjustable Length', '36 cm to 48 cm'], ['Includes', '1 Choker + 1 Pair Studs']],
      },
      {
        sellerId: seller1Id, catSlug: 'bangles', brandSlug: 'kaya-and-karat',
        name: 'Aurelia Meenakari Enamel Kada Pair',
        slug: 'aurelia-meenakari-enamel-kada-pair',
        sku: 'KK-BNG-003',
        shortDesc: 'Hand-painted Jaipur meenakari kadas with screw-clasp opening',
        desc: 'Set of two intricately hand-enamelled kadas embellished with subtle polki accents and a hinged screw clasp for comfortable sizing.',
        mrp: 2499, price: 1749, featured: 0, trending: 1,
        images: ['/images/prod-bangles.jpg', '/images/hero-jewellery.jpg'],
        stock: 25,
        variants: [
          { name: 'Size 2.4 (2.25 in)', size: '2.4', color: 'Ivory & Gold', colorHex: '#D4AF37', sku: 'KK-BNG-003-24', mrp: 2499, price: 1749, stock: 10 },
          { name: 'Size 2.6 (2.37 in)', size: '2.6', color: 'Ivory & Gold', colorHex: '#D4AF37', sku: 'KK-BNG-003-26', mrp: 2499, price: 1749, stock: 15 },
        ],
        attrs: [['Finish', 'Hand-painted Meenakari'], ['Closure', 'Hinged Screw Lock'], ['Set Contents', '2 Kadas']],
      },
      {
        sellerId: seller1Id, catSlug: 'jewellery', brandSlug: 'kaya-and-karat',
        name: 'Zardozi Heritage Bridal Maang Tikka & Passa Set',
        slug: 'zardozi-heritage-bridal-maang-tikka',
        sku: 'KK-JWL-004',
        shortDesc: 'Lightweight kundan hair-jewellery crafted with hand-knotted pearls',
        desc: 'Designed for sangeet and wedding festivities, featuring ultra-fine pearl drops and anti-allergy gold-plated alloy.',
        mrp: 1999, price: 1399, featured: 0, trending: 0,
        images: ['/images/hero-jewellery.jpg', '/images/prod-earrings.jpg'],
        stock: 20,
        attrs: [['Occasion', 'Festive & Bridal'], ['Nickel Free', 'Yes']],
      },
      {
        sellerId: seller1Id, catSlug: 'bracelets', brandSlug: 'kaya-and-karat',
        name: 'Surya Freshwater Pearl Cuff Bracelet',
        slug: 'surya-freshwater-pearl-cuff-bracelet',
        sku: 'KK-BRC-005',
        shortDesc: 'Water-resistant PVD 18k gold-plated stainless steel open cuff',
        desc: 'Tarnish-resistant daily wear cuff finished in 18k PVD gold over surgical-grade 316L stainless steel, capped with twin baroque pearls.',
        mrp: 1599, price: 1099, featured: 0, trending: 1,
        images: ['/images/prod-bangles.jpg'],
        stock: 42,
        attrs: [['Material', '316L Stainless Steel'], ['Waterproof', 'Sweat & Splash Resistant']],
      },
      {
        sellerId: seller1Id, catSlug: 'rings', brandSlug: 'kaya-and-karat',
        name: 'Noor Polki Adjustable Cocktail Ring',
        slug: 'noor-polki-adjustable-cocktail-ring',
        sku: 'KK-RNG-006',
        shortDesc: 'Statement mirror-polki ring with comfort-fit adjustable band',
        desc: 'A glowing rose-cut glass polki centerpiece bezel-set in warm antique gold with a smooth interior shank.',
        mrp: 1199, price: 799, featured: 0, trending: 0,
        images: ['/images/prod-earrings.jpg'],
        stock: 30,
        attrs: [['Fit', 'Adjustable US 6-9'], ['Weight', '9g']],
      },
      {
        sellerId: seller2Id, catSlug: 'skincare', brandSlug: 'veda-botanica',
        name: 'Kumkumadi & 10% Niacinamide Radiance Serum',
        slug: 'kumkumadi-niacinamide-radiance-serum',
        sku: 'VB-SKN-101',
        shortDesc: 'Clinical brightening elixir with Kashmir saffron, 10% Niacinamide & Alpha Arbutin',
        desc: 'Combines pure Pampore saffron extract with 10% pharmaceutical-grade niacinamide and 2% alpha arbutin to visibly fade post-acne marks and boost skin barrier luminosity without clogging pores.',
        mrp: 1299, price: 949, featured: 1, trending: 1,
        images: ['/images/prod-serum.jpg', '/images/hero-skincare.jpg'],
        stock: 68,
        variants: [
          { name: '30 ml Dropper Bottle', size: '30 ml', sku: 'VB-SKN-101-30', mrp: 1299, price: 949, stock: 45 },
          { name: '50 ml Value Edition', size: '50 ml', sku: 'VB-SKN-101-50', mrp: 1899, price: 1399, stock: 23 },
        ],
        attrs: [['Skin Type', 'All Skin Types, Sensitive Safe'], ['pH Level', '5.3 - 5.8'], ['Free From', 'Parabens, Sulfates, Synthetic Fragrance']],
        cosmetic: {
          ingredients: 'Aqua, Niacinamide (10%), Crocus Sativus (Kashmir Saffron) Extract, Alpha Arbutin (2%), Sodium Hyaluronate, Panthenol, Centella Asiatica Extract, Licorice Root Extract.',
          netQty: '30 ml',
          mfg: '2026-09-15',
          exp: '2028-09-14',
          shelfLife: '24 Months from Manufacturing Date',
          usage: 'Apply 3-4 drops on damp cleansed face morning and night. Follow with moisturizer and broad-spectrum SPF 50 in the daytime.',
          manufacturer: 'Veda Botanical Apothecary Pvt Ltd, Plot 14, Peenya Industrial Area, Bengaluru 560058',
          origin: 'India',
          certifications: 'Dermatologically Tested, PETA Cruelty-Free, AYUSH Compliant, Non-Comedogenic',
        },
      },
      {
        sellerId: seller2Id, catSlug: 'haircare', brandSlug: 'veda-botanica',
        name: 'Bhringraj & Redensyl Root Density Scalp Serum',
        slug: 'bhringraj-redensyl-scalp-serum',
        sku: 'VB-HRC-102',
        shortDesc: 'Non-greasy water-based peptide scalp tonic for fuller-looking hair',
        desc: 'Formulated with 3% Redensyl, rosemary leaf extract, and fermented bhringraj to nourish follicles and reduce breakage without weighing down fine hair.',
        mrp: 1150, price: 899, featured: 0, trending: 1,
        images: ['/images/prod-scalp.jpg', '/images/hero-skincare.jpg'],
        stock: 50,
        attrs: [['Texture', 'Water-Light Leave-In'], ['Fragrance', 'Natural Rosemary']],
        cosmetic: {
          ingredients: 'Aqua, Glycerin, Redensyl (3%), Eclipta Alba (Bhringraj) Ferment, Rosmarinus Officinalis Leaf Extract, Biotinoyl Tripeptide-1, Niacinamide.',
          netQty: '50 ml',
          mfg: '2026-10-01',
          exp: '2028-09-30',
          shelfLife: '24 Months',
          usage: 'Part dry or towel-dried hair and massage 1 ml directly onto scalp nightly. Do not rinse.',
          manufacturer: 'Veda Botanical Apothecary Pvt Ltd, Bengaluru',
          origin: 'India',
          certifications: 'Silicone-Free, Mineral-Oil Free, Cruelty-Free',
        },
      },
      {
        sellerId: seller2Id, catSlug: 'personal-care', brandSlug: 'veda-botanica',
        name: 'Kokum Butter & Cardamom Whipped Body Cream',
        slug: 'kokum-butter-cardamom-body-cream',
        sku: 'VB-PRC-103',
        shortDesc: '72-hour barrier hydration with unrefined Konkan kokum butter and ceramides',
        desc: 'Rich yet fast-absorbing body soufflé crafted with cold-pressed kokum butter, sweet almond oil, and skin-identical ceramides.',
        mrp: 899, price: 699, featured: 0, trending: 0,
        images: ['/images/prod-cream.jpg', '/images/hero-skincare.jpg'],
        stock: 40,
        attrs: [['Key Actives', 'Kokum Butter, Ceramide NP'], ['Texture', 'Whipped Soufflé']],
        cosmetic: {
          ingredients: 'Aqua, Garcinia Indica (Kokum) Seed Butter, Prunus Amygdalus Dulcis Oil, Ceramide NP, Shea Butter, Elettaria Cardamomum Seed Oil, Tocopherol.',
          netQty: '200 g',
          mfg: '2026-08-20',
          exp: '2028-08-19',
          shelfLife: '24 Months',
          usage: 'Massage generously onto slightly damp skin immediately after bathing.',
          manufacturer: 'Veda Botanical Apothecary Pvt Ltd, Bengaluru',
          origin: 'India',
          certifications: 'IFRA-Compliant Botanical Aroma, Cruelty-Free',
        },
      },
      {
        sellerId: seller3Id, catSlug: 'makeup', brandSlug: 'lumiere-paris-in',
        name: 'Velour Crème Matte Lipstick — Terracotta Rose',
        slug: 'velour-creme-matte-lipstick-terracotta-rose',
        sku: 'LM-MKP-201',
        shortDesc: 'Weightless one-stroke pigment enriched with squalane and jojoba esters',
        desc: 'Housed in a weighted brushed-brass magnetic bullet, this transfer-resistant matte lipstick glides on like silk and keeps lips cushioned for 10 hours.',
        mrp: 1199, price: 899, featured: 1, trending: 1,
        images: ['/images/prod-lipstick.svg'],
        stock: 75,
        variants: [
          { name: '04 Terracotta Rose', color: 'Terracotta Rose', colorHex: '#9A4B3C', sku: 'LM-MKP-201-TR', mrp: 1199, price: 899, stock: 35 },
          { name: '07 Spiced Plum', color: 'Spiced Plum', colorHex: '#6D2E46', sku: 'LM-MKP-201-SP', mrp: 1199, price: 899, stock: 22 },
          { name: '02 Warm Chai Nude', color: 'Warm Chai', colorHex: '#A4715C', sku: 'LM-MKP-201-WC', mrp: 1199, price: 899, stock: 18 },
        ],
        attrs: [['Finish', 'Soft-Focus Velvet Matte'], ['Wear Time', 'Up to 10 Hours'], ['Undertone', 'Warm & Neutral Indian Skin Tones']],
        cosmetic: {
          ingredients: 'Dimethicone, Caprylic/Capric Triglyceride, Squalane, Simmondsia Chinensis (Jojoba) Seed Oil, Kaolin, Tocopheryl Acetate, Iron Oxides (CI 77491, CI 77492, CI 77499).',
          netQty: '4.2 g',
          mfg: '2026-09-01',
          exp: '2029-08-31',
          shelfLife: '36 Months',
          usage: 'Swipe directly from the center of the upper lip outward. Blot once for a stained matte finish.',
          manufacturer: 'Atelier Lumiere Retail Pvt Ltd, Mumbai',
          origin: 'India',
          certifications: '100% Vegan, Paraben-Free, Dermatologist Approved',
        },
      },
      {
        sellerId: seller3Id, catSlug: 'cosmetics', brandSlug: 'lumiere-paris-in',
        name: 'Sunlit Bronze 12-Pan Mineral Eyeshadow Palette',
        slug: 'sunlit-bronze-12-pan-mineral-eyeshadow-palette',
        sku: 'LM-COS-202',
        shortDesc: 'Talc-free matte, satin, and crushed-pearl shimmers for festive and daily eyes',
        desc: 'Finely milled mica pigments infused with rosehip oil for zero fallout and effortless blending across golden, olive, and deep complexions.',
        mrp: 2199, price: 1649, featured: 1, trending: 1,
        images: ['/images/prod-eyeshadow.svg'],
        stock: 36,
        attrs: [['Shades', '12 Coordinated Shades'], ['Talc-Free', 'Yes']],
        cosmetic: {
          ingredients: 'Mica, Zinc Stearate, Caprylic/Capric Triglyceride, Rosa Canina Fruit Oil, Boron Nitride, Iron Oxides, Titanium Dioxide.',
          netQty: '14.4 g',
          mfg: '2026-07-10',
          exp: '2029-07-09',
          shelfLife: '36 Months',
          usage: 'Sweep matte shades across crease with a fluffy brush; press shimmer shades onto lid with fingertip.',
          manufacturer: 'Atelier Lumiere Retail Pvt Ltd, Mumbai',
          origin: 'India',
          certifications: 'Ophthalmologist Tested, Talc-Free, Cruelty-Free',
        },
      },
      {
        sellerId: seller3Id, catSlug: 'perfumes', brandSlug: 'saffron-and-oud',
        name: 'Saffron, Amber & Mysore Sandalwood Eau de Parfum',
        slug: 'saffron-amber-sandalwood-eau-de-parfum',
        sku: 'SO-PRF-203',
        shortDesc: '22% extrait-strength long-lasting woody floral fragrance (50 ml)',
        desc: 'Opens with bright Kashmiri saffron and Calabrian bergamot, settling into warm Damask rose, aged Mysore sandalwood, and golden resinous amber.',
        mrp: 3200, price: 2499, featured: 1, trending: 1,
        images: ['/images/prod-perfume.jpg'],
        stock: 28,
        variants: [
          { name: '50 ml Glass Flacon', size: '50 ml', sku: 'SO-PRF-203-50', mrp: 3200, price: 2499, stock: 20 },
          { name: '15 ml Travel Atomiser', size: '15 ml', sku: 'SO-PRF-203-15', mrp: 1100, price: 899, stock: 8 },
        ],
        attrs: [['Concentration', '22% Eau de Parfum'], ['Longevity', '8 to 10 Hours'], ['Notes', 'Saffron, Damask Rose, Sandalwood']],
        cosmetic: {
          ingredients: 'Alcohol Denat. (Plant-Derived), Parfum (Fragrance), Aqua, Santalum Album Oil, Crocus Sativus Extract.',
          netQty: '50 ml',
          mfg: '2026-08-05',
          exp: '2030-08-04',
          shelfLife: '48 Months',
          usage: 'Spritz onto pulse points (wrists, collarbones) from 15 cm away. Do not rub.',
          manufacturer: 'Saffron & Oud Perfumery, Kannauj & Mumbai',
          origin: 'India',
          certifications: 'IFRA Certified, Phthalate-Free',
        },
      },
      {
        sellerId: seller3Id, catSlug: 'handbags', brandSlug: 'kala-carry',
        name: 'Atelier Pebbled Vegan Leather Crossbody Satchel',
        slug: 'atelier-pebbled-vegan-leather-crossbody',
        sku: 'KC-BAG-204',
        shortDesc: 'Structured cognac crossbody with solid brass turn-lock & suede-lined interior',
        desc: 'Hand-stitched in small batches from supple pebbled vegan leather with three internal compartments, zipped pocket, and detachable adjustable strap.',
        mrp: 3999, price: 2899, featured: 1, trending: 0,
        images: ['/images/prod-handbag.jpg'],
        stock: 22,
        variants: [
          { name: 'Cognac Tan', color: 'Cognac', colorHex: '#8B4513', sku: 'KC-BAG-204-COG', mrp: 3999, price: 2899, stock: 14 },
          { name: 'Espresso Noir', color: 'Espresso', colorHex: '#2C1E18', sku: 'KC-BAG-204-ESP', mrp: 3999, price: 2899, stock: 8 },
        ],
        attrs: [['Dimensions', '23 x 16 x 8 cm'], ['Hardware', 'Brushed Solid Brass'], ['Material', 'PETA-Certified Pebble Microfiber']],
      },
      {
        sellerId: seller3Id, catSlug: 'beauty-tools', brandSlug: 'solace-beauty',
        name: 'Sculpted Nephrite Jade Gua Sha & Brush Duo',
        slug: 'sculpted-jade-gua-sha-brush-duo',
        sku: 'SB-TLS-205',
        shortDesc: 'Hand-carved cooling facial stone paired with ultra-soft vegan complexion brush',
        desc: 'Designed for lymphatic facial massage to visibly de-puff morning contours, paired with a travel pouch.',
        mrp: 1499, price: 999, featured: 0, trending: 0,
        images: ['/images/prod-eyeshadow.svg'],
        stock: 35,
        attrs: [['Material', 'Natural Nephrite Stone'], ['Bristles', 'Taklon Vegan Fibers']],
      },
      {
        sellerId: seller4Id, catSlug: 'hair-accessories', brandSlug: 'maison-tress',
        name: 'Pearl-Inlay Acetate Claw Clip & Mulberry Silk Scrunchie Set',
        slug: 'pearl-acetate-claw-clip-silk-scrunchie-set',
        sku: 'MT-HAR-301',
        shortDesc: 'Plant-based Italian cellulose acetate claw + 22-momme 100% mulberry silk scrunchie',
        desc: 'Zero-snag rounded teeth grip thick or fine hair comfortably all day, accompanied by an anti-creasing pure mulberry silk scrunchie.',
        mrp: 1299, price: 899, featured: 1, trending: 1,
        images: ['/images/prod-hairclip.jpg'],
        stock: 60,
        variants: [
          { name: 'Tortoiseshell & Champagne', color: 'Tortoiseshell', colorHex: '#6F4E37', sku: 'MT-HAR-301-TRT', mrp: 1299, price: 899, stock: 40 },
          { name: 'Ivory Marble & Blush', color: 'Ivory', colorHex: '#EDE6DB', sku: 'MT-HAR-301-IVR', mrp: 1299, price: 899, stock: 20 },
        ],
        attrs: [['Clip Material', 'Plant-Derived Cellulose Acetate'], ['Scrunchie Fabric', '22-Momme Mulberry Silk'], ['Contents', '2 Claw Clips + 1 Silk Scrunchie']],
      },
      {
        sellerId: seller4Id, catSlug: 'fancy-accessories', brandSlug: 'maison-tress',
        name: 'Heirloom Pearl Saree Pin & Brooch Trio',
        slug: 'heirloom-pearl-saree-pin-brooch-trio',
        sku: 'MT-FNC-302',
        shortDesc: 'Tarnish-resistant safety clasp brooches for sarees, dupattas, and blazers',
        desc: 'Three coordinated brushed-gold and cultured-pearl pins engineered with snag-free locking backs.',
        mrp: 999, price: 699, featured: 0, trending: 0,
        images: ['/images/prod-hairclip.jpg'],
        stock: 48,
        attrs: [['Set Size', '3 Pieces'], ['Lock Type', 'Snag-Free Safety Clasp']],
      },
      {
        sellerId: seller4Id, catSlug: 'watches', brandSlug: 'aurelia-time',
        name: 'Verona Mother-of-Pearl Slim Dress Watch',
        slug: 'verona-mother-of-pearl-slim-dress-watch',
        sku: 'AT-WTC-303',
        shortDesc: '28mm rose-gold dial with Japanese Miyota quartz movement & tan calfskin-vegan strap',
        desc: 'Ultra-thin 6.5mm brushed rose-gold case housing an iridescent mother-of-pearl dial, scratch-resistant mineral glass, and 3 ATM water resistance.',
        mrp: 4499, price: 3299, featured: 1, trending: 1,
        images: ['/images/prod-watch.svg'],
        stock: 19,
        attrs: [['Case Diameter', '28 mm'], ['Movement', 'Japanese Miyota Quartz'], ['Water Resistance', '3 ATM (30m)'], ['Warranty', '2 Years Manufacturer Warranty']],
      },
      {
        sellerId: seller4Id, catSlug: 'sunglasses', brandSlug: 'aurelia-time',
        name: 'Riviera Polarized UV400 Cat-Eye Sunglasses',
        slug: 'riviera-polarized-uv400-cat-eye-sunglasses',
        sku: 'AT-SUN-304',
        shortDesc: 'Hand-polished tortoiseshell acetate frame with TAC polarized amber lenses',
        desc: 'Blocks 100% UVA/UVB glare with lightweight five-barrel spring hinges and protective hard case.',
        mrp: 2299, price: 1599, featured: 0, trending: 1,
        images: ['/images/prod-watch.svg'],
        stock: 32,
        attrs: [['UV Protection', 'UV400 Polarized'], ['Frame Width', '142 mm'], ['Includes', 'Hard Case & Microfiber Cloth']],
      },
    ];

    const insertProduct = tx.prepare(`
      INSERT INTO products (
        seller_id, category_id, brand_id, name, slug, sku, short_description, description,
        mrp, selling_price, discount_percent, approval_status, is_featured, is_trending,
        ingredients, net_quantity, mfg_date, exp_date, shelf_life, usage_instructions,
        manufacturer_info, country_of_origin, certifications, rating_avg, review_count, sales_count
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertImg = tx.prepare('INSERT INTO product_images (product_id, image_url, alt_text, is_primary, sort_order) VALUES (?, ?, ?, ?, ?)');
    const insertVar = tx.prepare('INSERT INTO product_variants (product_id, variant_name, size, color, color_hex, sku, mrp, selling_price, is_default) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const insertAttr = tx.prepare('INSERT INTO product_attributes (product_id, attribute_name, attribute_value) VALUES (?, ?, ?)');
    const insertInv = tx.prepare('INSERT INTO inventory (product_id, variant_id, stock_quantity, low_stock_threshold) VALUES (?, ?, ?, 5)');
    const insertInvTx = tx.prepare('INSERT INTO inventory_transactions (inventory_id, product_id, change_qty, previous_qty, new_qty, reason, created_by) VALUES (?, ?, ?, 0, ?, \'initial_stock\', ?)');

    const productIds: number[] = [];

    productsSeed.forEach((p, idx) => {
      const catId = catMap.get(p.catSlug)!;
      const brandId = brandMap.get(p.brandSlug)!;
      const discount = Math.round(((p.mrp - p.price) / p.mrp) * 100);
      const c = p.cosmetic;

      const productId = Number(insertProduct.run(
        p.sellerId, catId, brandId, p.name, p.slug, p.sku, p.shortDesc, p.desc,
        p.mrp, p.price, discount, p.featured, p.trending,
        c?.ingredients || null, c?.netQty || null, c?.mfg || null, c?.exp || null,
        c?.shelfLife || null, c?.usage || null, c?.manufacturer || null, c?.origin || 'India',
        c?.certifications || null,
        4.6 + (idx % 4) * 0.1, 2 + (idx % 3), 24 + idx * 7
      ).lastInsertRowid);

      productIds.push(productId);

      p.images.forEach((imgUrl, iIdx) => {
        insertImg.run(productId, imgUrl, p.name, iIdx === 0 ? 1 : 0, iIdx);
      });

      if (p.variants && p.variants.length > 0) {
        p.variants.forEach((v, vIdx) => {
          const variantId = Number(insertVar.run(
            productId, v.name, v.size || null, v.color || null, v.colorHex || null, v.sku, v.mrp, v.price, vIdx === 0 ? 1 : 0
          ).lastInsertRowid);
          const invId = Number(insertInv.run(productId, variantId, v.stock).lastInsertRowid);
          insertInvTx.run(invId, productId, v.stock, v.stock, superAdminId);
        });
      } else {
        const invId = Number(insertInv.run(productId, null, p.stock).lastInsertRowid);
        insertInvTx.run(invId, productId, p.stock, p.stock, superAdminId);
      }

      for (const [k, val] of p.attrs) {
        insertAttr.run(productId, k, val);
      }
    });

    // 8. Seed Verified Reviews & Questions
    const insertReview = tx.prepare(`
      INSERT INTO product_reviews (product_id, user_id, rating, title, comment, verified_purchase, helpful_count)
      VALUES (?, ?, ?, ?, ?, 1, ?)
    `);
    insertReview.run(productIds[0], customer1Id, 5, 'Lightweight yet richly detailed', 'Wore these jhumkas for a six-hour wedding reception and felt zero ear pull. The freshwater pearls look luminous in warm lighting.', 14);
    insertReview.run(productIds[0], customer2Id, 5, 'Exact heritage finish', 'Packaging was thoughtful and the micron gold tone looks indistinguishable from fine gold.', 8);
    insertReview.run(productIds[6], customer1Id, 5, 'Visible brightening in three weeks', 'Gentle on my combination skin. Post-blemish marks faded noticeably without stinging.', 21);
    insertReview.run(productIds[9], customer2Id, 4, 'Cushioned matte without flaking', 'Terracotta Rose flatters medium-warm skin tones beautifully. Stays put through coffee.', 9);

    const insertQA = tx.prepare(`
      INSERT INTO product_questions (product_id, user_id, question, answer, answered_by, answered_at)
      VALUES (?, ?, ?, ?, ?, datetime('now'))
    `);
    insertQA.run(productIds[0], customer2Id, 'Are these safe for sensitive ears?', 'Yes, all ear posts are nickel-free and plated with 22k micron gold.', seller1UserId);
    insertQA.run(productIds[6], customer1Id, 'Can I layer this serum with Vitamin C in the morning?', 'Yes, apply on cleansed skin before moisturizer and SPF 50 sunscreen.', seller2UserId);

    // 9. Seed Serviceable PIN Codes across major Indian cities
    const insertPin = tx.prepare(`
      INSERT INTO serviceable_pincodes (pincode, city, state, standard_days, express_available, express_days, cod_available, shipping_charge)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const pins = [
      ['560038', 'Bengaluru', 'Karnataka', 2, 1, 1, 1, 49],
      ['560001', 'Bengaluru', 'Karnataka', 2, 1, 1, 1, 49],
      ['560103', 'Bengaluru', 'Karnataka', 3, 1, 1, 1, 49],
      ['400001', 'Mumbai', 'Maharashtra', 2, 1, 1, 1, 49],
      ['400050', 'Mumbai', 'Maharashtra', 2, 1, 1, 1, 49],
      ['110001', 'New Delhi', 'Delhi', 3, 1, 1, 1, 49],
      ['110003', 'New Delhi', 'Delhi', 3, 1, 1, 1, 49],
      ['302003', 'Jaipur', 'Rajasthan', 3, 1, 2, 1, 59],
      ['500034', 'Hyderabad', 'Telangana', 3, 1, 2, 1, 49],
      ['600006', 'Chennai', 'Tamil Nadu', 3, 1, 2, 1, 49],
      ['700016', 'Kolkata', 'West Bengal', 4, 1, 2, 1, 59],
      ['411001', 'Pune', 'Maharashtra', 3, 1, 1, 1, 49],
    ] as const;
    for (const p of pins) insertPin.run(...p);

    // 10. Seed Coupons & Promotional Campaigns
    const insertCoupon = tx.prepare(`
      INSERT INTO coupons (code, title, description, discount_type, discount_value, min_order_value, max_discount, first_order_only, usage_limit, per_user_limit, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', '+180 days'))
    `);
    insertCoupon.run('WELCOME15', 'First Order Privilege', '15% off your first marketplace order above ₹999', 'percentage', 15, 999, 600, 1, 500, 1);
    insertCoupon.run('ZARIYA200', 'Festive Flat ₹200 Off', 'Flat ₹200 off orders ₹1,499 and above across all categories', 'fixed', 200, 1499, 200, 0, 1000, 3);
    insertCoupon.run('GLOW10', 'Beauty & Skincare 10%', '10% instant savings on orders above ₹799', 'percentage', 10, 799, 350, 0, 1000, 5);

    tx.prepare(`
      INSERT INTO promotional_campaigns (name, slug, campaign_type, discount_badge, description, starts_at, ends_at)
      VALUES
      ('Festive Heritage Edit', 'festive-heritage-edit', 'seasonal', 'Up to 30% Off', 'Artisanal kundan jewellery, silk accessories, and velvet cosmetics from verified Indian boutiques.', datetime('now', '-2 days'), datetime('now', '+45 days')),
      ('Clean Botanical Week', 'clean-botanical-week', 'brand_spotlight', 'Flat 15% Off', 'Dermatologist-backed serums, hair tonics, and cold-pressed personal care.', datetime('now', '-1 days'), datetime('now', '+20 days'))
    `).run();

    // 11. Seed Homepage Banners
    tx.prepare(`
      INSERT INTO banners (title, subtitle, cta_label, cta_link, image_url, placement, display_order)
      VALUES
      ('Heritage Craft, Modern Rituals', 'Discover verified boutiques for 22k gold-plated kundan jewellery, silk accessories, and clean botanical skincare.', 'Explore Jewellery', '/category/jewellery', '/images/hero-jewellery.jpg', 'hero', 1),
      ('Clinical Ayurveda Meets Clean Beauty', 'Batch-verified serums, mineral lip colours, and Kannauj perfumery curated for Indian skin and climate.', 'Shop Skincare & Makeup', '/category/skincare', '/images/hero-skincare.jpg', 'hero', 2)
    `).run();

    // 12. Seed Platform Settings, FAQs, and All 10 Legal / Policy Pages
    const insertSetting = tx.prepare('INSERT INTO platform_settings (key, value, description, updated_by) VALUES (?, ?, ?, ?)');
    insertSetting.run('default_commission_rate', '12', 'Default marketplace commission percentage for new sellers', superAdminId);
    insertSetting.run('free_shipping_threshold', '999', 'Minimum order subtotal in INR for complimentary standard delivery', superAdminId);
    insertSetting.run('express_shipping_fee', '99', 'Express shipping surcharge in INR', superAdminId);
    insertSetting.run('standard_shipping_fee', '49', 'Standard shipping fee below free threshold in INR', superAdminId);
    insertSetting.run('support_email', 'concierge@zariyamarketplace.in', 'Customer and seller support contact email', superAdminId);

    const insertFaq = tx.prepare('INSERT INTO faqs (category, question, answer, sort_order) VALUES (?, ?, ?, ?)');
    insertFaq.run('Orders & Delivery', 'How are multi-seller orders shipped?', 'When your cart includes products from multiple retail boutiques, Zariya automatically splits fulfillment per verified seller so each shop dispatches directly with its own tracking number.', 1);
    insertFaq.run('Beauty & Cosmetics', 'Are skincare and cosmetics batch-verified?', 'Every beauty and skincare listing requires manufacturing date, expiry date, shelf life, full INCI ingredients, and CDSCO/AYUSH compliance details from verified sellers.', 2);
    insertFaq.run('Returns & Refunds', 'What is the return window?', 'Most unopened cosmetics, jewellery, and accessories qualify for a 7-day return pickup from delivery. Refunds are initiated immediately upon quality check.', 3);
    insertFaq.run('Sellers', 'How long does seller verification take?', 'Admin teams verify PAN, GSTIN, bank details, and business KYC within 24 to 48 business hours. Unverified sellers cannot publish listings.', 4);

    const legalPages: Array<[string, string, string]> = [
      ['terms-and-conditions', 'Terms and Conditions', '# Terms and Conditions\n\nWelcome to Zariya Marketplace. By accessing or purchasing on Zariya, you agree to comply with these terms governed by the laws of India, including the Information Technology Act, 2000 and the Consumer Protection (E-Commerce) Rules, 2020.\n\n## Marketplace Role\nZariya operates as an online multi-vendor marketplace connecting independent, KYC-verified retail sellers with customers. Contract of sale is directly between the buyer and the respective verified seller.\n\n## Pricing & Taxes\nAll displayed prices are in Indian Rupees (INR) and inclusive of applicable GST unless stated otherwise at checkout.\n\n## Prohibited Conduct\nAutomated scraping, coupon abuse, payment fraud, or submission of counterfeit beauty or jewellery items results in immediate account termination.'],
      ['privacy-policy', 'Privacy Policy', '# Privacy Policy\n\nZariya Marketplace respects your privacy and handles personal data in accordance with India\'s Digital Personal Data Protection Act (DPDPA), 2023.\n\n## Data We Collect\nWe collect account details (name, email, mobile), delivery addresses, order history, and encrypted verification tokens strictly needed for fulfillment and security.\n\n## Data Security\nPasswords are hashed with salted scrypt, OTPs are stored strictly as cryptographic SHA-256 hashes, and sensitive seller tax/bank identifiers are encrypted at rest with AES-256-GCM.\n\n## Your Rights\nYou may inspect, update, export, or request permanent account deletion from your Account Security dashboard.'],
      ['return-and-refund-policy', 'Return and Refund Policy', '# Return and Refund Policy\n\nEligible products may be returned within 7 days of delivery provided original tags, seals, and brand boxes are intact.\n\n## Non-Returnable Hygiene Items\nFor safety and hygiene, opened lipsticks, serums, perfumes, or pierced earrings with broken hygiene seals cannot be returned unless damaged or expired upon arrival.\n\n## Refund Timeline\nApproved refunds are processed back to the original payment source (UPI, Card, NetBanking) within 3 to 5 business days.'],
      ['shipping-and-delivery-policy', 'Shipping and Delivery Policy', '# Shipping and Delivery Policy\n\nOrders above ₹999 qualify for complimentary standard delivery across serviceable Indian PIN codes.\n\n## Multi-Seller Dispatch\nItems from different sellers ship independently so faster boutiques are not delayed. Each shipment receives its own courier tracking ID.'],
      ['cancellation-policy', 'Cancellation Policy', '# Cancellation Policy\n\nCustomers may cancel an order or individual seller item any time before it enters the Packed/Shipped stage. Pre-paid cancellations automatically initiate an instant refund.'],
      ['seller-agreement', 'Seller Marketplace Agreement', '# Seller Marketplace Agreement\n\nAll independent shops must complete KYC verification (PAN, GSTIN where applicable, bank account, and business registration) before publishing products.\n\n## Commission & Settlements\nMarketplace commissions are calculated transparently per item at the seller\'s agreed rate. Net earnings settle after delivery confirmation and return-window clearance.'],
      ['cookie-policy', 'Cookie Policy', '# Cookie Policy\n\nZariya uses strictly necessary HTTP-only session cookies and CSRF protection tokens to keep your account, cart, and checkout secure. We do not sell browsing telemetry to third-party ad brokers.'],
      ['about-us', 'About Zariya Marketplace', '# About Zariya\n\nZariya is a curated multi-vendor retail marketplace uniting India\'s finest independent jewellery houses, botanical skincare apothecaries, clean beauty labels, and accessory studios under one accountable shopping platform.'],
      ['contact-us', 'Contact Us', '# Contact Zariya Concierge\n\nCustomer & Order Support: concierge@zariyamarketplace.in\nSeller Onboarding Desk: sellers@zariyamarketplace.in\nGrievance Officer (India): grievance@zariyamarketplace.in\nRegistered Office: Level 8, Residency Road, Bengaluru 560025, Karnataka, India.'],
    ];
    const insertPage = tx.prepare('INSERT INTO static_pages (slug, title, content_markdown) VALUES (?, ?, ?)');
    for (const [slug, title, md] of legalPages) {
      insertPage.run(slug, title, md);
    }

    // 13. Seed a sample historical delivered order for Customer 1 so Dashboard/Tracking/Returns can be tested immediately
    const orderId = Number(tx.prepare(`
      INSERT INTO orders (order_number, customer_id, shipping_address_json, delivery_pincode, delivery_option, subtotal, discount_amount, shipping_charge, tax_amount, total_amount, payment_method, payment_status, order_status, idempotency_key)
      VALUES ('ZAR-2026-10001', ?, ?, '560038', 'standard', 2948, 0, 0, 449.69, 2948, 'upi', 'paid', 'delivered', 'seed-order-10001')
    `).run(
      customer1Id,
      JSON.stringify({
        recipient_name: 'Priya Sharma',
        mobile: '9876543210',
        address_line1: 'Flat 402, Rosewood Residency, Indiranagar 100ft Rd',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560038',
      })
    ).lastInsertRowid);

    const oi1 = Number(tx.prepare(`
      INSERT INTO order_items (order_id, seller_id, product_id, product_name, variant_name, sku, quantity, mrp, unit_price, tax_amount, total_price, commission_rate, commission_amount, seller_net_amount, item_status)
      VALUES (?, ?, ?, 'Maharani Pearl & Kundan Chandbali Jhumkas', 'Antique Gold / Ivory Pearl', 'KK-EAR-001-GLD', 1, 2899, 1999, 304.93, 1999, 12.0, 239.88, 1759.12, 'delivered')
    `).run(orderId, seller1Id, productIds[0]).lastInsertRowid);

    const oi2 = Number(tx.prepare(`
      INSERT INTO order_items (order_id, seller_id, product_id, product_name, variant_name, sku, quantity, mrp, unit_price, tax_amount, total_price, commission_rate, commission_amount, seller_net_amount, item_status)
      VALUES (?, ?, ?, 'Kumkumadi & 10% Niacinamide Radiance Serum', '30 ml Dropper Bottle', 'VB-SKN-101-30', 1, 1299, 949, 144.76, 949, 15.0, 142.35, 806.65, 'delivered')
    `).run(orderId, seller2Id, productIds[6]).lastInsertRowid);

    tx.prepare(`INSERT INTO seller_commissions (seller_id, order_id, order_item_id, gross_amount, commission_rate, commission_amount, net_payable, status) VALUES (?, ?, ?, 1999, 12.0, 239.88, 1759.12, 'accrued')`).run(seller1Id, orderId, oi1);
    tx.prepare(`INSERT INTO seller_commissions (seller_id, order_id, order_item_id, gross_amount, commission_rate, commission_amount, net_payable, status) VALUES (?, ?, ?, 949, 15.0, 142.35, 806.65, 'accrued')`).run(seller2Id, orderId, oi2);

    tx.prepare(`UPDATE sellers SET total_orders = 1, total_revenue = 1999, available_balance = 1759.12 WHERE id = ?`).run(seller1Id);
    tx.prepare(`UPDATE sellers SET total_orders = 1, total_revenue = 949, available_balance = 806.65 WHERE id = ?`).run(seller2Id);

    const s1Ship = Number(tx.prepare(`
      INSERT INTO shipments (order_id, seller_id, courier_provider, tracking_number, status, estimated_delivery_date, shipped_at, delivered_at)
      VALUES (?, ?, 'BlueDart Surface', 'BD-902184712', 'delivered', date('now', '-1 days'), datetime('now', '-4 days'), datetime('now', '-1 days'))
    `).run(orderId, seller1Id).lastInsertRowid);
    tx.prepare(`INSERT INTO shipment_tracking (shipment_id, status, location, description) VALUES (?, 'picked_up', 'Jaipur Hub', 'Picked up from Jaipur Kundan House')`).run(s1Ship);
    tx.prepare(`INSERT INTO shipment_tracking (shipment_id, status, location, description) VALUES (?, 'delivered', 'Bengaluru Indiranagar', 'Delivered to recipient Priya Sharma')`).run(s1Ship);

    const s2Ship = Number(tx.prepare(`
      INSERT INTO shipments (order_id, seller_id, courier_provider, tracking_number, status, estimated_delivery_date, shipped_at, delivered_at)
      VALUES (?, ?, 'Delhivery Express', 'DLV-883712904', 'delivered', date('now', '-2 days'), datetime('now', '-3 days'), datetime('now', '-2 days'))
    `).run(orderId, seller2Id).lastInsertRowid);
    tx.prepare(`INSERT INTO shipment_tracking (shipment_id, status, location, description) VALUES (?, 'delivered', 'Bengaluru Indiranagar', 'Delivered to recipient Priya Sharma')`).run(s2Ship);

    tx.prepare(`
      INSERT INTO payments (order_id, user_id, gateway, gateway_order_id, gateway_payment_id, payment_method, amount, status, idempotency_key, verified_at)
      VALUES (?, ?, 'razorpay', 'order_seed_10001', 'pay_seed_10001', 'upi', 2948, 'captured', 'seed-pay-10001', datetime('now'))
    `).run(orderId, customer1Id);

    tx.prepare(`
      INSERT INTO notifications (user_id, channel, category, title, message, link)
      VALUES (?, 'in_app', 'order', 'Order ZAR-2026-10001 Delivered', 'Your items from Jaipur Kundan House and Veda Botanical Apothecary have been delivered.', '/account/orders')
    `).run(customer1Id);
  });
}
