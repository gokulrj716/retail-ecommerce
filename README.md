# Zariya — Multi-Vendor E-Commerce Marketplace

Production-oriented multi-vendor retail marketplace built for **Fancy Accessories, Jewellery, Cosmetics, Makeup, Skincare, Hair Accessories, Beauty, Personal Care, Handbags, Watches, Sunglasses, and Perfumes**.

## Architecture Overview

- **Frontend (`frontend/`)**: React 19, TypeScript, Tailwind CSS, React Router v6, Zod.
  - Editorial storefront (`HomePage`, `CatalogPage`, `ProductDetailPage`, `ComparePage`, `CartPage`, `CheckoutPage`).
  - Customer Dashboard (`AccountPage`: orders, multi-seller shipment tracking, printable invoices, returns, refunds, wishlist, addresses, coupons, loyalty/referrals, notifications, support tickets, TOTP MFA, session & login history).
  - Seller Portal (`SellerRegisterPage`, `SellerDashboardPage`: KYC onboarding, analytics, product & variant management, CSV bulk import/export, inventory management with low-stock alerts, order fulfillment, finance & payout requests).
  - Super Admin Console (`AdminDashboardPage`: KPIs, seller KYC approvals & commission rates, product moderation, customer suspension/reactivation, orders/returns/refunds, payouts, CMS banners & coupons, support tickets, fraud alerts & audit logs).
  - Legal & Support (`LegalAndSupportPages`: Terms, Privacy/DPDPA, Return/Refund, Shipping, Cancellation, Seller Agreement, Cookie Policy, About, Contact, FAQ).
- **Backend (`backend/`)**: Node.js 24, Express, TypeScript (`--experimental-strip-types`), Helmet, CORS, Compression, Express Rate Limit, Zod.
  - **Database**: Built-in relational SQLite (`node:sqlite` with WAL mode, foreign keys, indexes, transactions, and atomic stock updates) + production **PostgreSQL 16/18 DDL** (`backend/db/schema.postgres.sql`) covering 50+ normalized tables.
  - **Security**: Salted `crypto.scrypt` password hashing, SHA-256 hashed OTPs & single-use reset tokens, AES-256-GCM field-level encryption for seller PAN/bank account numbers & MFA secrets, rotating refresh tokens, CSRF protection, strict RBAC across 7 roles, IDOR ownership checks, mandatory Admin TOTP MFA, and server-side Razorpay HMAC-SHA256 payment & webhook signature verification.

## Quick Start

1. **Configure Environment**
   Copy `.env.example` to `.env` and set strong secrets in production (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `DATA_ENCRYPTION_KEY`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`).

2. **Initialize & Seed Database**
   ```bash
   npm --prefix backend run db:init
   ```

3. **Run Backend & Frontend (Development)**
   ```bash
   npm run dev:backend
   npm run dev:frontend
   ```
   - Frontend: `http://localhost:5173`
   - Backend API: `http://localhost:4000`

4. **Run Automated Tests & Production Builds**
   ```bash
   npm --prefix backend test
   npm --prefix backend run build
   npm --prefix frontend run build
   ```

## Seeded Test Accounts (Development / Local Sandbox Only)

| Role | Email | Password | Notes |
| --- | --- | --- | --- |
| Super Admin | `admin@zariya.in` | `Admin@Zariya2026!` | Mandatory TOTP MFA (secret `JBSWY3DPEHPK3PXP`) |
| Approved Seller 1 | `kavya@jaipurkundan.in` | `Seller@123456` | Jaipur Kundan House |
| Approved Seller 2 | `ananya@vedaapothecary.in` | `Seller@123456` | Veda Botanical Apothecary |
| Pending Seller | `farhan@lucknowicraft.in` | `Seller@123456` | Blocked from publishing until admin approves |
| Customer 1 | `priya@example.in` | `Customer@1234` | Has seeded delivered order `ZAR-2026-10001` |
| Customer 2 | `diya@example.in` | `Customer@1234` | Customer account |
