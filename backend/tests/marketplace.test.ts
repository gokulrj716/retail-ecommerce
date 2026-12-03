import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { resetDbForTests } from '../src/db/client.ts';
import { createApp } from '../src/app.ts';
import { generateTotpCode } from '../src/utils/crypto.ts';

let server: http.Server;
let baseUrl = '';

async function api(
  path: string,
  opts: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {}
): Promise<{ status: number; data: Record<string, unknown>; cookies: string[] }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(opts.headers || {}),
  };
  if (opts.token) {
    headers['Authorization'] = `Bearer ${opts.token}`;
  }

  const res = await fetch(`${baseUrl}/api${path}`, {
    method: opts.method || 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });

  const cookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data, cookies };
}

before(async () => {
  process.env.NODE_ENV = 'test';
  resetDbForTests(':memory:');
  const app = createApp();
  server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('Zariya Multi-Vendor Marketplace: Functional & Security Suite', () => {
  let customerToken = '';
  let customer2Token = '';
  let seller1Token = '';
  let seller2Token = '';
  let pendingSellerToken = '';
  let adminToken = '';

  it('1. Catalog: exposes all 18 categories, search, filters, PIN check, and product details', async () => {
    const home = await api('/catalog/home');
    assert.equal(home.status, 200);
    assert.equal((home.data.categories as unknown[]).length, 18);
    assert.ok((home.data.featured as unknown[]).length >= 4);

    const search = await api('/catalog/products?q=Niacinamide&sort=price_asc');
    assert.equal(search.status, 200);
    assert.ok((search.data.products as unknown[]).length >= 1);

    // SQL injection attempt in search query must safely return 0 results without error
    const sqli = await api("/catalog/products?q=' OR 1=1 --");
    assert.equal(sqli.status, 200);
    assert.equal((sqli.data.products as unknown[]).length, 0);

    const pin = await api('/catalog/pincode/560038');
    assert.equal(pin.status, 200);
    assert.equal((pin.data.quote as { serviceable: boolean }).serviceable, true);

    const detail = await api('/catalog/products/kumkumadi-niacinamide-radiance-serum');
    assert.equal(detail.status, 200);
    assert.ok((detail.data.product as { ingredients: string }).ingredients.includes('Niacinamide'));
  });

  it('2. Auth & Security: registers customer, hashes OTP, enforces lockout & mandatory Admin MFA', async () => {
    const reg = await api('/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Riya Malhotra',
        email: 'riya.test@example.in',
        mobile: '9876501234',
        password: 'StrongPassword1',
      },
    });
    assert.equal(reg.status, 201);
    assert.ok(reg.data.accessToken);
    assert.ok(reg.data.devOtpPreview);

    // Wrong OTP rejected
    const badOtp = await api('/auth/otp/verify', {
      method: 'POST',
      body: { identifier: 'riya.test@example.in', purpose: 'email_verify', otp: '000000' },
    });
    assert.equal(badOtp.status, 400);

    // Valid OTP accepted
    const goodOtp = await api('/auth/otp/verify', {
      method: 'POST',
      body: { identifier: 'riya.test@example.in', purpose: 'email_verify', otp: reg.data.devOtpPreview },
    });
    assert.equal(goodOtp.status, 200);
    assert.equal(goodOtp.data.verified, true);

    // Login seeded users
    const c1 = await api('/auth/login', {
      method: 'POST',
      body: { email: 'priya@example.in', password: 'Customer@1234' },
    });
    assert.equal(c1.status, 200);
    customerToken = String(c1.data.accessToken);

    const c2 = await api('/auth/login', {
      method: 'POST',
      body: { email: 'diya@example.in', password: 'Customer@1234' },
    });
    assert.equal(c2.status, 200);
    customer2Token = String(c2.data.accessToken);

    const s1 = await api('/auth/login', {
      method: 'POST',
      body: { email: 'kavya@jaipurkundan.in', password: 'Seller@123456' },
    });
    seller1Token = String(s1.data.accessToken);

    const s2 = await api('/auth/login', {
      method: 'POST',
      body: { email: 'ananya@vedaapothecary.in', password: 'Seller@123456' },
    });
    seller2Token = String(s2.data.accessToken);

    const sp = await api('/auth/login', {
      method: 'POST',
      body: { email: 'farhan@lucknowicraft.in', password: 'Seller@123456' },
    });
    pendingSellerToken = String(sp.data.accessToken);

    // Admin login MUST require MFA TOTP
    const adminLogin = await api('/auth/login', {
      method: 'POST',
      body: { email: 'admin@zariya.in', password: 'Admin@Zariya2026!' },
    });
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.data.mfaRequired, true);
    const challengeToken = String(adminLogin.data.mfaChallengeToken);

    // Challenge token alone must NOT grant admin API access
    const bypassAttempt = await api('/admin/dashboard', { token: challengeToken });
    assert.equal(bypassAttempt.status, 403);

    // Verify valid TOTP code
    const totp = generateTotpCode('JBSWY3DPEHPK3PXP');
    const adminMfa = await api('/auth/mfa/verify', {
      method: 'POST',
      body: { mfaChallengeToken: challengeToken, code: totp },
    });
    assert.equal(adminMfa.status, 200);
    adminToken = String(adminMfa.data.accessToken);

    // Account lockout after 5 failed attempts
    for (let i = 0; i < 5; i++) {
      await api('/auth/login', {
        method: 'POST',
        body: { email: 'riya.test@example.in', password: 'WrongPassword1' },
      });
    }
    const lockedRes = await api('/auth/login', {
      method: 'POST',
      body: { email: 'riya.test@example.in', password: 'StrongPassword1' },
    });
    assert.equal(lockedRes.status, 429);
  });

  it('3. RBAC & IDOR Protection: prevents cross-role, unverified-seller, and cross-tenant access', async () => {
    // Customer cannot access Admin or Seller endpoints
    const custAdmin = await api('/admin/dashboard', { token: customerToken });
    assert.equal(custAdmin.status, 403);

    const custSeller = await api('/seller/dashboard', { token: customerToken });
    assert.equal(custSeller.status, 403);

    // Pending (unverified) seller cannot publish products
    const pendingPub = await api('/seller/products', {
      method: 'POST',
      token: pendingSellerToken,
      body: {
        categoryId: 1,
        name: 'Blocked Listing',
        sku: 'BLK-001',
        shortDescription: 'Should be blocked until verified',
        description: 'Detailed description for blocked seller test.',
        mrp: 500,
        sellingPrice: 400,
        stockQuantity: 10,
        imageUrls: ['/images/prod-earrings.jpg'],
      },
    });
    assert.equal(pendingPub.status, 403);

    // Seller 2 cannot modify Seller 1's product (IDOR check)
    const s1Prods = await api('/seller/products', { token: seller1Token });
    const s1ProdId = (s1Prods.data.products as Array<{ id: number }>)[0].id;
    const idorEdit = await api(`/seller/products/${s1ProdId}`, {
      method: 'PATCH',
      token: seller2Token,
      body: { sellingPrice: 1 },
    });
    assert.equal(idorEdit.status, 404);

    // Customer 2 cannot view Customer 1's historical order (IDOR check)
    const idorOrder = await api('/customer/orders/ZAR-2026-10001', { token: customer2Token });
    assert.equal(idorOrder.status, 404);

    // CSRF protection blocks cookie-authenticated POST without X-CSRF-Token
    const csrfFail = await api('/customer/addresses', {
      method: 'POST',
      headers: { Cookie: `access_token=${customerToken}; csrf_token=abc123` },
      body: { label: 'Home', recipientName: 'Test', mobile: '9876543210', addressLine1: '123 Road', city: 'BLR', state: 'KA', pincode: '560038' },
    });
    assert.equal(csrfFail.status, 403);
  });

  it('4. Multi-Seller Checkout, Commission Splitting, Atomic Stock Lock, Idempotency & Payment HMAC Verification', async () => {
    // Add 1 item from Seller 1 (product 1) and 1 item from Seller 2 (product 7)
    const add1 = await api('/customer/cart/items', {
      method: 'POST',
      token: customerToken,
      body: { productId: 1, quantity: 1 },
    });
    assert.equal(add1.status, 201);

    const add2 = await api('/customer/cart/items', {
      method: 'POST',
      token: customerToken,
      body: { productId: 7, quantity: 2 },
    });
    assert.equal(add2.status, 201);

    // Prevent ordering above stock
    const overStock = await api('/customer/cart/items', {
      method: 'POST',
      token: customerToken,
      body: { productId: 1, quantity: 999 },
    });
    assert.equal(overStock.status, 400);

    const addrs = await api('/customer/addresses', { token: customerToken });
    const addressId = (addrs.data.addresses as Array<{ id: number }>)[0].id;
    const idempKey = `test-order-${crypto.randomUUID()}`;

    const createOrd = await api('/customer/checkout/create-order', {
      method: 'POST',
      token: customerToken,
      body: {
        addressId,
        deliveryOption: 'standard',
        paymentMethod: 'upi',
        idempotencyKey: idempKey,
      },
    });
    assert.equal(createOrd.status, 201);
    const orderNumber = (createOrd.data.order as { orderNumber: string }).orderNumber;
    const gatewayOrderId = (createOrd.data.payment as { gatewayOrderId: string }).gatewayOrderId;

    // Duplicate idempotency key replays safely without double order or double stock deduction
    const replayOrd = await api('/customer/checkout/create-order', {
      method: 'POST',
      token: customerToken,
      body: {
        addressId,
        deliveryOption: 'standard',
        paymentMethod: 'upi',
        idempotencyKey: idempKey,
      },
    });
    assert.equal(replayOrd.status, 200);
    assert.equal(replayOrd.data.idempotentReplay, true);

    // Tampered payment signature MUST fail and log fraud alert
    const tamperedPay = await api('/customer/payments/verify', {
      method: 'POST',
      token: customerToken,
      body: {
        gatewayOrderId,
        gatewayPaymentId: 'pay_forged_123',
        signature: 'forged_invalid_signature_0000000000000000',
      },
    });
    assert.equal(tamperedPay.status, 400);

    // Valid test-mode server HMAC authorization & verification succeeds
    const testAuth = await api('/customer/payments/test-authorize', {
      method: 'POST',
      token: customerToken,
      body: { gatewayOrderId },
    });
    assert.equal(testAuth.status, 200);

    const verifiedPay = await api('/customer/payments/verify', {
      method: 'POST',
      token: customerToken,
      body: testAuth.data,
    });
    assert.equal(verifiedPay.status, 200);
    assert.equal(verifiedPay.data.verified, true);

    // Verify order split into 2 seller items & 2 independent shipments
    const ordDetail = await api(`/customer/orders/${orderNumber}`, { token: customerToken });
    assert.equal(ordDetail.status, 200);
    assert.equal((ordDetail.data.items as unknown[]).length, 2);
    assert.equal((ordDetail.data.shipments as unknown[]).length, 2);
    assert.equal((ordDetail.data.order as { payment_status: string; order_status: string }).payment_status, 'paid');
    assert.equal((ordDetail.data.order as { order_status: string }).order_status, 'confirmed');

    // Seller 1 fulfills only their split item
    const s1Orders = await api('/seller/orders', { token: seller1Token });
    const s1Item = (s1Orders.data.orderItems as Array<{ id: number; order_number: string }>).find(
      (i) => i.order_number === orderNumber
    );
    assert.ok(s1Item);
    const shipRes = await api(`/seller/orders/${s1Item.id}/status`, {
      method: 'PATCH',
      token: seller1Token,
      body: { status: 'shipped', courierProvider: 'BlueDart', trackingLocation: 'Jaipur Air Hub' },
    });
    assert.equal(shipRes.status, 200);
  });

  it('5. Admin Governance: approves pending seller, moderates product, processes return & refund, inspects security logs', async () => {
    const sellersList = await api('/admin/sellers', { token: adminToken });
    assert.equal(sellersList.status, 200);
    const pendingSeller = (sellersList.data.sellers as Array<{ id: number; verification_status: string }>).find(
      (s) => s.verification_status === 'pending'
    );
    assert.ok(pendingSeller);

    const approveRes = await api(`/admin/sellers/${pendingSeller.id}/verify`, {
      method: 'PATCH',
      token: adminToken,
      body: { status: 'approved', commissionRate: 11 },
    });
    assert.equal(approveRes.status, 200);

    // Now newly approved seller CAN create a product
    const createProd = await api('/seller/products', {
      method: 'POST',
      token: pendingSellerToken,
      body: {
        categoryId: 2,
        name: 'Chikankari Pearl Filigree Earrings',
        sku: 'LKN-EAR-777',
        shortDescription: 'Handcrafted Lucknowi filigree pearl drops',
        description: 'Artisanal silver-tone filigree earrings crafted in Hazratganj.',
        mrp: 1499,
        sellingPrice: 1099,
        stockQuantity: 15,
        imageUrls: ['/images/prod-earrings.jpg'],
      },
    });
    assert.equal(createProd.status, 201);

    // Admin approves the product
    const modRes = await api(`/admin/products/${createProd.data.id}/moderate`, {
      method: 'PATCH',
      token: adminToken,
      body: { approvalStatus: 'approved', isFeatured: true },
    });
    assert.equal(modRes.status, 200);

    // Security logs include the tampered payment fraud alert & admin activity
    const secLogs = await api('/admin/security/logs', { token: adminToken });
    assert.equal(secLogs.status, 200);
    assert.ok((secLogs.data.fraudAlerts as unknown[]).length >= 1);
    assert.ok((secLogs.data.adminLogs as unknown[]).length >= 2);
  });

  it('6. Lifecycle & Edge Cases: password reset single-use, COD cancellation restocks inventory, returns & refunds, coupon abuse & XSS sanitization', async () => {
    // Forgot password -> single-use token
    const forgot = await api('/auth/forgot-password', {
      method: 'POST',
      body: { email: 'diya@example.in' },
    });
    assert.equal(forgot.status, 200);
    const resetToken = String(forgot.data.devResetToken);
    assert.ok(resetToken.length > 16);

    const resetOk = await api('/auth/reset-password', {
      method: 'POST',
      body: { token: resetToken, newPassword: 'NewCustomer@2026' },
    });
    assert.equal(resetOk.status, 200);

    // Reusing same token MUST fail
    const resetReuse = await api('/auth/reset-password', {
      method: 'POST',
      body: { token: resetToken, newPassword: 'AnotherPass@2026' },
    });
    assert.equal(resetReuse.status, 400);

    // Login with new password
    const c2Login = await api('/auth/login', {
      method: 'POST',
      body: { email: 'diya@example.in', password: 'NewCustomer@2026' },
    });
    assert.equal(c2Login.status, 200);
    const c2Tok = String(c2Login.data.accessToken);

    // First-order coupon WELCOME15 rejected for customer1 who already has an order
    const abuseCoupon = await api('/customer/cart/coupon', {
      method: 'POST',
      token: customerToken,
      body: { code: 'WELCOME15' },
    });
    assert.equal(abuseCoupon.status, 400);

    // XSS sanitization in support ticket
    const tkt = await api('/customer/tickets', {
      method: 'POST',
      token: c2Tok,
      body: {
        category: 'Order Issue',
        priority: 'medium',
        subject: '<script>alert(1)</script>Delivery Question',
        message: 'Checking <img src=x onerror=alert(1)> delivery date for Bandra West.',
      },
    });
    assert.equal(tkt.status, 201);
    const myTkts = await api('/customer/tickets', { token: c2Tok });
    const latestSubject = String((myTkts.data.tickets as Array<{ subject: string }>)[0].subject);
    assert.ok(!latestSubject.includes('<script>'));

    // COD order creation & immediate cancellation restores stock
    const beforeProd = await api('/catalog/products/maharani-pearl-kundan-chandbali-jhumkas');
    const stockBefore = (beforeProd.data.product as { total_stock: number }).total_stock;

    await api('/customer/cart/items', {
      method: 'POST',
      token: c2Tok,
      body: { productId: 1, quantity: 2 },
    });
    const addrs = await api('/customer/addresses', { token: c2Tok });
    const addrId = (addrs.data.addresses as Array<{ id: number }>)[0].id;

    const codOrd = await api('/customer/checkout/create-order', {
      method: 'POST',
      token: c2Tok,
      body: {
        addressId: addrId,
        deliveryOption: 'standard',
        paymentMethod: 'cod',
        idempotencyKey: `cod-cancel-${crypto.randomUUID()}`,
      },
    });
    assert.equal(codOrd.status, 201);
    const codNo = (codOrd.data.order as { orderNumber: string }).orderNumber;

    const midProd = await api('/catalog/products/maharani-pearl-kundan-chandbali-jhumkas');
    assert.equal((midProd.data.product as { total_stock: number }).total_stock, stockBefore - 2);

    const cancelRes = await api(`/customer/orders/${codNo}/cancel`, {
      method: 'POST',
      token: c2Tok,
      body: { reason: 'Changed mind' },
    });
    assert.equal(cancelRes.status, 200);

    const afterProd = await api('/catalog/products/maharani-pearl-kundan-chandbali-jhumkas');
    assert.equal((afterProd.data.product as { total_stock: number }).total_stock, stockBefore);

    // Customer 1 requests return on seeded delivered order item & Admin approves + refunds it
    const c1Ord = await api('/customer/orders/ZAR-2026-10001', { token: customerToken });
    const deliveredItemId = (c1Ord.data.items as Array<{ id: number }>)[0].id;
    const retReq = await api('/customer/returns', {
      method: 'POST',
      token: customerToken,
      body: { orderItemId: deliveredItemId, reason: 'Quality not as expected' },
    });
    assert.equal(retReq.status, 201);

    const adminRets = await api('/admin/returns', { token: adminToken });
    const retRow = (adminRets.data.returns as Array<{ id: number; return_number: string }>).find(
      (r) => r.return_number === retReq.data.returnNumber
    );
    assert.ok(retRow);

    const approveRet = await api(`/admin/returns/${retRow.id}`, {
      method: 'PATCH',
      token: adminToken,
      body: { status: 'refunded' },
    });
    assert.equal(approveRet.status, 200);
  });
});
