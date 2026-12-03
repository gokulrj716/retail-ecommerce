import type { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { getDb } from '../db/client.ts';
import { ENV } from '../config/env.ts';

export function parseCookies(req: Request, _res: Response, next: NextFunction): void {
  const header = req.headers.cookie;
  const cookies: Record<string, string> = {};
  if (header) {
    for (const part of header.split(';')) {
      const idx = part.indexOf('=');
      if (idx > 0) {
        const key = part.slice(0, idx).trim();
        const val = decodeURIComponent(part.slice(idx + 1).trim());
        cookies[key] = val;
      }
    }
  }
  (req as Request & { cookies: Record<string, string> }).cookies = cookies;
  next();
}

export function getCookies(req: Request): Record<string, string> {
  return (req as Request & { cookies?: Record<string, string> }).cookies || {};
}

export const generalApiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => ENV.NODE_ENV === 'test',
  message: { error: 'Too many requests, please try again shortly.' },
});

export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => ENV.NODE_ENV === 'test',
  message: { error: 'Too many authentication attempts. Please wait 15 minutes.' },
});

export const otpRateLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => ENV.NODE_ENV === 'test',
  message: { error: 'Too many OTP requests. Please try again later.' },
});

/**
 * CSRF protection for cookie-authenticated state-changing requests.
 * Requires either Bearer Authorization header or matching double-submit X-CSRF-Token header & csrf_token cookie.
 */
export function csrfProtection(req: Request, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }

  // Webhook routes use HMAC signature verification instead of CSRF cookies
  if (req.path.startsWith('/payments/webhook')) {
    next();
    return;
  }

  // If client uses explicit Authorization Bearer token (not cookie-ambient), CSRF doesn't apply
  if (req.headers.authorization?.startsWith('Bearer ')) {
    next();
    return;
  }

  const cookies = getCookies(req);
  if (cookies.access_token || cookies.refresh_token) {
    const cookieToken = cookies.csrf_token;
    const headerToken = req.headers['x-csrf-token'];
    if (!cookieToken || typeof headerToken !== 'string' || cookieToken !== headerToken) {
      res.status(403).json({ error: 'CSRF token missing or invalid' });
      return;
    }
  }
  next();
}

export function sanitizePlainText(input: string): string {
  return input
    .replace(/[<>]/g, '')
    .trim();
}

export function writeAuditLog(params: {
  actorUserId?: number | null;
  action: string;
  entityType: string;
  entityId?: string | number | null;
  req?: Request;
  metadata?: Record<string, unknown>;
}): void {
  try {
    const db = getDb();
    db.prepare(`
      INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, ip_address, user_agent, metadata_json)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      params.actorUserId ?? null,
      params.action,
      params.entityType,
      params.entityId != null ? String(params.entityId) : null,
      params.req?.ip || null,
      params.req?.headers['user-agent']?.slice(0, 250) || null,
      params.metadata ? JSON.stringify(params.metadata) : null
    );
  } catch {
    // Audit logging must not crash caller
  }
}

export function writeAdminActivity(params: {
  adminUserId: number;
  action: string;
  targetType: string;
  targetId?: string | number | null;
  details?: string;
  req?: Request;
}): void {
  try {
    const db = getDb();
    db.prepare(`
      INSERT INTO admin_activity_logs (admin_user_id, action, target_type, target_id, details, ip_address)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      params.adminUserId,
      params.action,
      params.targetType,
      params.targetId != null ? String(params.targetId) : null,
      params.details || null,
      params.req?.ip || null
    );
  } catch {
    // Non-fatal
  }
}

export function createFraudAlert(params: {
  userId?: number | null;
  sellerId?: number | null;
  alertType: string;
  severity?: 'low' | 'medium' | 'high' | 'critical';
  description: string;
}): void {
  try {
    const db = getDb();
    db.prepare(`
      INSERT INTO fraud_alerts (user_id, seller_id, alert_type, severity, description)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      params.userId ?? null,
      params.sellerId ?? null,
      params.alertType,
      params.severity || 'medium',
      params.description
    );
  } catch {
    // Non-fatal
  }
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  const status = (err as { status?: number })?.status || 500;
  const message = status < 500 && err instanceof Error ? err.message : 'An unexpected error occurred';
  if (ENV.NODE_ENV !== 'test' && status >= 500) {
    console.error('[API Error]', err instanceof Error ? err.message : err);
  }
  res.status(status).json({ error: message });
}
