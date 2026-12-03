import type { NextFunction, Request, Response } from 'express';
import { getDb } from '../db/client.ts';
import { ENV } from '../config/env.ts';
import { verifyJwt } from '../utils/crypto.ts';
import { getCookies } from './security.ts';

export interface AuthUser {
  id: number;
  email: string;
  fullName: string;
  roles: string[];
  permissions: string[];
  sessionId?: number;
  mfaVerified: boolean;
  sellerId?: number | null;
  sellerStatus?: string | null;
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
}

function extractAccessToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookies = getCookies(req);
  if (cookies.access_token) {
    return cookies.access_token;
  }
  return null;
}

function hydrateAuthUser(userId: number, sessionId: number | undefined, mfaVerified: boolean): AuthUser | null {
  const db = getDb();
  const userRow = db
    .prepare('SELECT id, full_name, email, status FROM users WHERE id = ? AND deleted_at IS NULL')
    .get(userId) as { id: number; full_name: string; email: string; status: string } | undefined;

  if (!userRow || userRow.status !== 'active') return null;

  if (sessionId) {
    const sess = db
      .prepare("SELECT id FROM user_sessions WHERE id = ? AND user_id = ? AND revoked_at IS NULL AND expires_at > datetime('now')")
      .get(sessionId, userId) as { id: number } | undefined;
    if (!sess) return null;
  }

  const roleRows = db
    .prepare(`
      SELECT r.name
      FROM user_roles ur
      JOIN roles r ON r.id = ur.role_id
      WHERE ur.user_id = ?
    `)
    .all(userId) as { name: string }[];

  const permRows = db
    .prepare(`
      SELECT DISTINCT p.code
      FROM user_roles ur
      JOIN role_permissions rp ON rp.role_id = ur.role_id
      JOIN permissions p ON p.id = rp.permission_id
      WHERE ur.user_id = ?
    `)
    .all(userId) as { code: string }[];

  const sellerRow = db
    .prepare('SELECT id, verification_status FROM sellers WHERE user_id = ? AND deleted_at IS NULL')
    .get(userId) as { id: number; verification_status: string } | undefined;

  return {
    id: userRow.id,
    email: userRow.email,
    fullName: userRow.full_name,
    roles: roleRows.map((r) => r.name),
    permissions: permRows.map((p) => p.code),
    sessionId,
    mfaVerified,
    sellerId: sellerRow?.id ?? null,
    sellerStatus: sellerRow?.verification_status ?? null,
  };
}

export function optionalAuth(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const token = extractAccessToken(req);
  if (!token) {
    next();
    return;
  }
  const payload = verifyJwt(token, ENV.JWT_ACCESS_SECRET);
  if (payload && payload.type === 'access') {
    const user = hydrateAuthUser(payload.sub, payload.sessionId, Boolean(payload.mfaVerified));
    if (user) req.user = user;
  }
  next();
}

export function authenticate(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractAccessToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const payload = verifyJwt(token, ENV.JWT_ACCESS_SECRET);
  if (!payload || payload.type !== 'access') {
    res.status(401).json({ error: 'Invalid or expired access token' });
    return;
  }
  const user = hydrateAuthUser(payload.sub, payload.sessionId, Boolean(payload.mfaVerified));
  if (!user) {
    res.status(401).json({ error: 'Session revoked or account inactive' });
    return;
  }
  req.user = user;
  next();
}

export function requireRoles(...allowedRoles: string[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const hasRole = req.user.roles.some((r) => allowedRoles.includes(r));
    if (!hasRole) {
      res.status(403).json({ error: 'Forbidden: insufficient role privileges' });
      return;
    }
    // Enforce mandatory MFA for privileged admin roles
    if (
      (req.user.roles.includes('super_admin') || req.user.roles.includes('admin')) &&
      !req.user.mfaVerified
    ) {
      res.status(403).json({ error: 'Multi-factor authentication verification required for admin access' });
      return;
    }
    next();
  };
}

export function requireVerifiedSeller(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (!req.user.sellerId) {
    res.status(403).json({ error: 'Seller account not registered' });
    return;
  }
  if (req.user.sellerStatus !== 'approved') {
    res.status(403).json({
      error: `Seller account is ${req.user.sellerStatus}. Admin verification is required before publishing products or receiving payouts.`,
    });
    return;
  }
  next();
}
