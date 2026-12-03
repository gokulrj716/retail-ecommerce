import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const isProd = process.env.NODE_ENV === 'production';

if (isProd && (!process.env.JWT_ACCESS_SECRET || process.env.JWT_ACCESS_SECRET.includes('replace-with'))) {
  throw new Error('FATAL: JWT_ACCESS_SECRET must be set to a strong random secret in production');
}

export const ENV = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: Number(process.env.PORT || 4000),
  FRONTEND_URL: process.env.FRONTEND_URL || 'http://localhost:5173',
  CORS_ORIGINS: (process.env.CORS_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET || 'dev-only-access-secret-change-in-production-32bytes',
  JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET || 'dev-only-refresh-secret-change-in-production-32bytes',
  ACCESS_TOKEN_TTL_SEC: Number(process.env.ACCESS_TOKEN_TTL_MINUTES || 15) * 60,
  REFRESH_TOKEN_TTL_DAYS: Number(process.env.REFRESH_TOKEN_TTL_DAYS || 14),
  COOKIE_SECURE: process.env.COOKIE_SECURE === 'true' || isProd,
  PAYMENT_MODE: process.env.PAYMENT_MODE || 'test',
  RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID || 'rzp_test_zariya_sandbox',
  RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET || 'rzp_test_secret_local_verification_only',
  RAZORPAY_WEBHOOK_SECRET: process.env.RAZORPAY_WEBHOOK_SECRET || 'rzp_webhook_secret_local_only',
  UPLOAD_DIR: path.resolve(__dirname, '../../uploads'),
  MAX_UPLOAD_BYTES: Number(process.env.MAX_UPLOAD_SIZE_MB || 5) * 1024 * 1024,
};
