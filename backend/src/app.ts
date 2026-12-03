import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import fs from 'node:fs';
import { ENV } from './config/env.ts';
import { getDb } from './db/client.ts';
import { seedDatabase } from './db/seed.ts';
import { csrfProtection, errorHandler, generalApiLimiter, parseCookies } from './middleware/security.ts';
import authRoutes from './routes/auth.ts';
import catalogRoutes from './routes/catalog.ts';
import customerRoutes from './routes/customer.ts';
import sellerRoutes from './routes/seller.ts';
import adminRoutes from './routes/admin.ts';
import publicRoutes from './routes/public.ts';

export function createApp() {
  getDb();
  seedDatabase();
  fs.mkdirSync(ENV.UPLOAD_DIR, { recursive: true });

  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        },
      },
    })
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || ENV.CORS_ORIGINS.includes(origin)) {
          callback(null, true);
        } else {
          callback(new Error('Not allowed by CORS'));
        }
      },
      credentials: true,
    })
  );

  app.use(compression());
  app.use(express.json({ limit: '8mb' }));
  app.use(parseCookies);
  app.use('/uploads', express.static(ENV.UPLOAD_DIR));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'zariya-marketplace', mode: ENV.NODE_ENV });
  });

  app.use('/api', generalApiLimiter);
  app.use('/api', csrfProtection);

  app.use('/api/auth', authRoutes);
  app.use('/api/catalog', catalogRoutes);
  app.use('/api/customer', customerRoutes);
  app.use('/api/seller', sellerRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/public', publicRoutes);

  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  app.use(errorHandler);
  return app;
}
