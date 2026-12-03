# Zariya Marketplace — Architecture, Database Schema & API Reference

## 1. System Architecture
```
[React + Vite SPA] --(HTTPS / JSON + Cookies + CSRF)--> [Express API Gateway]
                                                            |-- Helmet, CORS, Rate Limiters
                                                            |-- Auth & RBAC Middleware (7 Roles + Admin TOTP MFA)
                                                            |-- Catalog & Search Module
                                                            |-- Customer Cart, Multi-Seller Split Checkout & Razorpay HMAC Verification
                                                            |-- Seller Portal (KYC Guard, Inventory Locking, Fulfillment, Payouts)
                                                            |-- Super Admin Console (Verification, Moderation, Refunds, Fraud/Audit Logs)
                                                            v
                                                    [Relational Database]
                                                    (SQLite WAL / PostgreSQL 18 DDL)
```

## 2. Core Database Tables (50+ Entities)
Implemented in `backend/src/db/schema.ts` and mirrored for PostgreSQL in `backend/db/schema.postgres.sql`:
- **Identity & Security**: `users`, `roles`, `permissions`, `role_permissions`, `user_roles`, `user_addresses`, `user_sessions`, `otp_verifications`, `login_history`, `password_reset_tokens`, `audit_logs`, `admin_activity_logs`, `fraud_alerts`.
- **Multi-Vendor Sellers**: `sellers`, `seller_documents`, `seller_bank_accounts`, `seller_payouts`, `seller_commissions`, `seller_settlements`.
- **Catalog & Inventory**: `categories` (18 departments), `subcategories`, `brands`, `products` (including cosmetics fields: `ingredients`, `net_quantity`, `mfg_date`, `exp_date`, `shelf_life`, `usage_instructions`, `manufacturer_info`, `country_of_origin`, `certifications`), `product_images`, `product_variants`, `product_attributes`, `inventory`, `inventory_transactions`.
- **Commerce & Fulfillment**: `carts`, `cart_items`, `wishlists`, `wishlist_items`, `orders`, `order_items`, `order_status_history`, `payments`, `payment_transactions`, `refunds`, `shipments`, `shipment_tracking`, `serviceable_pincodes`, `coupons`, `coupon_usage`.
- **Engagement & Support**: `product_reviews`, `review_images`, `review_helpful_votes`, `product_questions`, `notifications`, `notification_preferences`, `support_tickets`, `support_messages`, `returns`, `return_items`, `banners`, `promotional_campaigns`, `recently_viewed_products`, `search_history`, `loyalty_transactions`, `faqs`, `static_pages`, `platform_settings`.

## 3. REST API Endpoints Summary
- **Auth (`/api/auth`)**: `POST /register`, `POST /login`, `POST /mfa/verify`, `POST /mfa/setup`, `POST /mfa/confirm`, `POST /otp/request`, `POST /otp/verify`, `POST /refresh`, `POST /logout`, `POST /logout-all`, `GET /me`, `GET /sessions`, `DELETE /sessions/:id`, `GET /login-history`, `POST /forgot-password`, `POST /reset-password`, `POST /change-password`, `POST /account/delete-request`.
- **Catalog (`/api/catalog`)**: `GET /home`, `GET /categories`, `GET /brands`, `GET /sellers`, `GET /search/suggestions`, `GET /products`, `GET /products/:slug`, `GET /compare`, `GET /pincode/:code`, `POST /products/:id/reviews`, `POST /reviews/:reviewId/helpful`, `POST /reviews/:reviewId/report`, `POST /products/:id/questions`, `POST /questions/:qId/answer`.
- **Customer (`/api/customer`)**: `GET|PATCH /profile`, `GET|POST|DELETE /addresses`, `GET|POST|DELETE /wishlist`, `POST /wishlist/:productId/move-to-cart`, `GET /cart`, `POST|PATCH|DELETE /cart/items`, `POST /cart/coupon`, `GET /coupons`, `POST /checkout/create-order`, `POST /payments/test-authorize`, `POST /payments/verify`, `POST /payments/webhook`, `GET /orders`, `GET /orders/:orderNumber`, `GET /orders/:orderNumber/invoice`, `POST /orders/:orderNumber/cancel`, `GET|POST /returns`, `GET /refunds`, `GET /payments`, `GET /reviews`, `GET /notifications`, `POST /notifications/read-all`, `GET|POST /tickets`, `POST /tickets/:id/messages`, `GET /loyalty`.
- **Seller (`/api/seller`)**: `POST /register`, `GET /status`, `GET /dashboard`, `GET|POST|PATCH|DELETE /products`, `POST /products/bulk-import`, `GET /products/export`, `GET|PATCH /inventory`, `GET /inventory/transactions`, `GET /orders`, `PATCH /orders/:orderItemId/status`, `GET /finance`, `POST /payouts`, `GET /finance/statement`.
- **Admin (`/api/admin`)**: `GET /dashboard`, `GET /sellers`, `PATCH /sellers/:id/verify`, `GET /products`, `PATCH /products/:id/moderate`, `GET /customers`, `PATCH /customers/:id/status`, `GET /orders`, `GET /returns`, `PATCH /returns/:id`, `GET /finance`, `PATCH /payouts/:id`, `GET /cms`, `POST|DELETE /banners`, `POST /coupons`, `GET /tickets`, `POST /tickets/:id/reply`, `GET /security/logs`, `PATCH /security/fraud-alerts/:id`.
- **Public (`/api/public`)**: `GET /pages/:slug`, `GET /faqs`, `POST /contact`, `POST /uploads`.

## 4. Deployment & External Credentials Checklist
Before deploying to production:
1. Provision PostgreSQL 16/18 and apply `backend/db/schema.postgres.sql` (or switch the DB adapter to `pg`).
2. Configure live Razorpay keys (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`) and set `PAYMENT_MODE=live`.
3. Configure SMTP (`SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`) and SMS provider (`MSG91_AUTH_KEY` or `TWILIO_*`) for live email/OTP dispatch.
4. Configure Cloudinary/S3 object storage (`CLOUDINARY_*`) for persistent distributed media hosting.
5. Configure Shiprocket/Delhivery API credentials in `backend/src/services/logistics.ts` for live courier airwaybill generation.
6. Set `NODE_ENV=production`, `COOKIE_SECURE=true`, strong 64-char secrets, and HTTPS termination behind Nginx/Vercel/Cloudflare.
