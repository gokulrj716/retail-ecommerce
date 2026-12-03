import { Router, type Response } from 'express';
import { z } from 'zod';
import { getDb, withTransaction } from '../db/client.ts';
import { ENV } from '../config/env.ts';
import {
  decryptSensitive,
  encryptSensitive,
  generateNumericOtp,
  generateTotpSecret,
  hashPassword,
  randomToken,
  sha256,
  signJwt,
  verifyJwt,
  verifyPassword,
  verifyTotpCode,
} from '../utils/crypto.ts';
import { authenticate, type AuthedRequest } from '../middleware/auth.ts';
import {
  authRateLimiter,
  createFraudAlert,
  getCookies,
  otpRateLimiter,
  sanitizePlainText,
  writeAuditLog,
} from '../middleware/security.ts';

const router = Router();

const registerSchema = z.object({
  fullName: z.string().min(2).max(100),
  email: z.string().email().max(150),
  mobile: z.string().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .regex(/[A-Z]/, 'Password must contain an uppercase letter')
    .regex(/[0-9]/, 'Password must contain a number'),
  referralCode: z.string().max(32).optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  deviceName: z.string().max(100).optional(),
});

function setAuthCookies(res: Response, accessToken: string, refreshToken: string): string {
  const csrfToken = randomToken(24);
  const sameSite = 'lax' as const;
  res.cookie('access_token', accessToken, {
    httpOnly: true,
    secure: ENV.COOKIE_SECURE,
    sameSite,
    maxAge: ENV.ACCESS_TOKEN_TTL_SEC * 1000,
    path: '/',
  });
  res.cookie('refresh_token', refreshToken, {
    httpOnly: true,
    secure: ENV.COOKIE_SECURE,
    sameSite,
    maxAge: ENV.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
    path: '/',
  });
  res.cookie('csrf_token', csrfToken, {
    httpOnly: false,
    secure: ENV.COOKIE_SECURE,
    sameSite,
    maxAge: ENV.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
    path: '/',
  });
  return csrfToken;
}

function clearAuthCookies(res: Response): void {
  res.clearCookie('access_token', { path: '/' });
  res.clearCookie('refresh_token', { path: '/' });
  res.clearCookie('csrf_token', { path: '/' });
}

function getUserRoles(userId: number): string[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?')
    .all(userId) as { name: string }[];
  return rows.map((r) => r.name);
}

function issueSessionAndTokens(params: {
  userId: number;
  email: string;
  roles: string[];
  mfaVerified: boolean;
  deviceName?: string;
  userAgent?: string;
  ipAddress?: string;
}): { accessToken: string; refreshToken: string; sessionId: number } {
  const db = getDb();
  const rawRefreshSecret = randomToken(32);
  const refreshTokenHash = sha256(rawRefreshSecret);
  const expiresDays = ENV.REFRESH_TOKEN_TTL_DAYS;

  const sessionRes = db
    .prepare(`
      INSERT INTO user_sessions (user_id, refresh_token_hash, device_name, user_agent, ip_address, expires_at)
      VALUES (?, ?, ?, ?, ?, datetime('now', '+' || ? || ' days'))
    `)
    .run(
      params.userId,
      refreshTokenHash,
      params.deviceName || 'Web Browser',
      params.userAgent?.slice(0, 200) || null,
      params.ipAddress || null,
      expiresDays
    );

  const sessionId = Number(sessionRes.lastInsertRowid);
  const accessToken = signJwt(
    {
      sub: params.userId,
      email: params.email,
      roles: params.roles,
      sessionId,
      mfaVerified: params.mfaVerified,
      type: 'access',
    },
    ENV.JWT_ACCESS_SECRET,
    ENV.ACCESS_TOKEN_TTL_SEC
  );
  const refreshToken = signJwt(
    {
      sub: params.userId,
      email: params.email,
      roles: params.roles,
      sessionId,
      mfaVerified: params.mfaVerified,
      type: 'refresh',
    },
    ENV.JWT_REFRESH_SECRET,
    expiresDays * 24 * 60 * 60
  );

  // Store signed refresh token hash as well for rotation verification
  db.prepare('UPDATE user_sessions SET refresh_token_hash = ? WHERE id = ?').run(sha256(refreshToken), sessionId);

  return { accessToken, refreshToken, sessionId };
}

router.post('/register', authRateLimiter, (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data' });
    return;
  }

  const db = getDb();
  const email = parsed.data.email.trim().toLowerCase();
  const mobile = parsed.data.mobile.trim();
  const fullName = sanitizePlainText(parsed.data.fullName);

  const existing = db.prepare('SELECT id FROM users WHERE email = ? OR mobile = ?').get(email, mobile) as
    | { id: number }
    | undefined;
  if (existing) {
    res.status(409).json({ error: 'An account with this email or mobile number already exists' });
    return;
  }

  let referrerId: number | null = null;
  if (parsed.data.referralCode) {
    const refUser = db
      .prepare('SELECT id FROM users WHERE referral_code = ?')
      .get(parsed.data.referralCode.trim().toUpperCase()) as { id: number } | undefined;
    if (refUser) referrerId = refUser.id;
  }

  const userReferralCode = `ZAR${randomToken(3).toUpperCase()}`;

  const created = withTransaction((tx) => {
    const uRes = tx
      .prepare(`
        INSERT INTO users (full_name, email, mobile, password_hash, referral_code, referred_by_user_id, loyalty_points_balance)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .run(fullName, email, mobile, hashPassword(parsed.data.password), userReferralCode, referrerId, referrerId ? 100 : 50);

    const userId = Number(uRes.lastInsertRowid);
    const customerRole = tx.prepare("SELECT id FROM roles WHERE name = 'customer'").get() as { id: number };
    tx.prepare('INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)').run(userId, customerRole.id);
    tx.prepare('INSERT INTO notification_preferences (user_id) VALUES (?)').run(userId);
    tx.prepare('INSERT INTO wishlists (user_id) VALUES (?)').run(userId);
    tx.prepare('INSERT INTO carts (user_id) VALUES (?)').run(userId);

    if (referrerId) {
      tx.prepare('UPDATE users SET loyalty_points_balance = loyalty_points_balance + 100 WHERE id = ?').run(referrerId);
      tx.prepare(`
        INSERT INTO loyalty_transactions (user_id, points, type, description, reference_id)
        VALUES (?, 100, 'referral_bonus', 'Referral bonus for inviting a new member', ?)
      `).run(referrerId, String(userId));
    }

    const emailOtp = generateNumericOtp(6);
    tx.prepare(`
      INSERT INTO otp_verifications (user_id, identifier, channel, purpose, otp_hash, expires_at)
      VALUES (?, ?, 'email', 'email_verify', ?, datetime('now', '+15 minutes'))
    `).run(userId, email, sha256(emailOtp));

    return { userId, emailOtp };
  });

  const roles = ['customer'];
  const tokens = issueSessionAndTokens({
    userId: created.userId,
    email,
    roles,
    mfaVerified: true,
    userAgent: req.headers['user-agent'],
    ipAddress: req.ip,
  });
  const csrfToken = setAuthCookies(res, tokens.accessToken, tokens.refreshToken);

  writeAuditLog({
    actorUserId: created.userId,
    action: 'user_registered',
    entityType: 'user',
    entityId: created.userId,
    req,
  });

  res.status(201).json({
    accessToken: tokens.accessToken,
    csrfToken,
    user: {
      id: created.userId,
      fullName,
      email,
      mobile,
      roles,
      emailVerified: false,
      mobileVerified: false,
      mfaEnabled: false,
    },
    ...(ENV.NODE_ENV !== 'production' ? { devOtpPreview: created.emailOtp } : {}),
  });
});

router.post('/login', authRateLimiter, (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid email and password are required' });
    return;
  }

  const db = getDb();
  const email = parsed.data.email.trim().toLowerCase();
  const user = db
    .prepare(`
      SELECT id, full_name, email, mobile, password_hash, email_verified, mobile_verified,
             mfa_enabled, mfa_secret, failed_login_attempts, locked_until, status
      FROM users
      WHERE email = ? AND deleted_at IS NULL
    `)
    .get(email) as
    | {
        id: number;
        full_name: string;
        email: string;
        mobile: string;
        password_hash: string;
        email_verified: number;
        mobile_verified: number;
        mfa_enabled: number;
        mfa_secret: string | null;
        failed_login_attempts: number;
        locked_until: string | null;
        status: string;
      }
    | undefined;

  if (!user) {
    db.prepare('INSERT INTO login_history (email_attempted, ip_address, user_agent, success, failure_reason) VALUES (?, ?, ?, 0, ?)').run(
      email,
      req.ip || null,
      req.headers['user-agent']?.slice(0, 200) || null,
      'unknown_email'
    );
    res.status(401).json({ error: 'Invalid email or password' });
    return;
  }

  if (user.status !== 'active') {
    res.status(403).json({ error: `Account is ${user.status}. Please contact support.` });
    return;
  }

  if (user.locked_until && new Date(user.locked_until + 'Z').getTime() > Date.now()) {
    res.status(429).json({ error: 'Account temporarily locked due to repeated failed login attempts. Try again later.' });
    return;
  }

  if (!verifyPassword(parsed.data.password, user.password_hash)) {
    const nextAttempts = user.failed_login_attempts + 1;
    const shouldLock = nextAttempts >= 5;
    db.prepare(`
      UPDATE users
      SET failed_login_attempts = ?,
          locked_until = CASE WHEN ? THEN datetime('now', '+15 minutes') ELSE locked_until END
      WHERE id = ?
    `).run(nextAttempts, shouldLock ? 1 : 0, user.id);

    db.prepare('INSERT INTO login_history (user_id, email_attempted, ip_address, user_agent, success, failure_reason) VALUES (?, ?, ?, ?, 0, ?)').run(
      user.id,
      email,
      req.ip || null,
      req.headers['user-agent']?.slice(0, 200) || null,
      'invalid_password'
    );

    if (shouldLock) {
      createFraudAlert({
        userId: user.id,
        alertType: 'suspicious_login_lockout',
        severity: 'high',
        description: `Account ${email} locked after ${nextAttempts} failed login attempts from IP ${req.ip}`,
      });
    }

    res.status(401).json({ error: 'Invalid email or password' });
    return;
  }

  const roles = getUserRoles(user.id);
  const isPrivileged = roles.includes('super_admin') || roles.includes('admin');
  const requiresMfa = Boolean(user.mfa_enabled) || isPrivileged;

  db.prepare("UPDATE users SET failed_login_attempts = 0, locked_until = NULL, last_login_at = datetime('now') WHERE id = ?").run(
    user.id
  );
  db.prepare('INSERT INTO login_history (user_id, email_attempted, ip_address, user_agent, success) VALUES (?, ?, ?, ?, 1)').run(
    user.id,
    email,
    req.ip || null,
    req.headers['user-agent']?.slice(0, 200) || null
  );

  if (requiresMfa) {
    // Issue short-lived MFA challenge token (5 min)
    const mfaChallengeToken = signJwt(
      {
        sub: user.id,
        email: user.email,
        roles,
        mfaVerified: false,
        type: 'access',
      },
      ENV.JWT_ACCESS_SECRET,
      300
    );
    res.json({
      mfaRequired: true,
      mfaChallengeToken,
      message: 'Enter the 6-digit authenticator code to complete sign-in',
    });
    return;
  }

  const tokens = issueSessionAndTokens({
    userId: user.id,
    email: user.email,
    roles,
    mfaVerified: true,
    deviceName: parsed.data.deviceName,
    userAgent: req.headers['user-agent'],
    ipAddress: req.ip,
  });
  const csrfToken = setAuthCookies(res, tokens.accessToken, tokens.refreshToken);
  const seller = db.prepare('SELECT id, shop_name, verification_status FROM sellers WHERE user_id = ?').get(user.id) as
    | { id: number; shop_name: string; verification_status: string }
    | undefined;

  writeAuditLog({ actorUserId: user.id, action: 'user_login', entityType: 'user', entityId: user.id, req });

  res.json({
    accessToken: tokens.accessToken,
    csrfToken,
    user: {
      id: user.id,
      fullName: user.full_name,
      email: user.email,
      mobile: user.mobile,
      roles,
      emailVerified: Boolean(user.email_verified),
      mobileVerified: Boolean(user.mobile_verified),
      mfaEnabled: Boolean(user.mfa_enabled),
      seller: seller || null,
    },
  });
});

router.post('/mfa/verify', authRateLimiter, (req, res) => {
  const schema = z.object({
    mfaChallengeToken: z.string().min(10),
    code: z.string().regex(/^\d{6}$/, 'Enter a 6-digit code'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid MFA request' });
    return;
  }

  const decoded = verifyJwt(parsed.data.mfaChallengeToken, ENV.JWT_ACCESS_SECRET);
  if (!decoded) {
    res.status(401).json({ error: 'MFA challenge expired. Please sign in again.' });
    return;
  }

  const db = getDb();
  const user = db
    .prepare('SELECT id, full_name, email, mobile, mfa_secret, mfa_enabled, email_verified, mobile_verified FROM users WHERE id = ?')
    .get(decoded.sub) as
    | {
        id: number;
        full_name: string;
        email: string;
        mobile: string;
        mfa_secret: string | null;
        mfa_enabled: number;
        email_verified: number;
        mobile_verified: number;
      }
    | undefined;

  if (!user || !user.mfa_secret) {
    res.status(400).json({ error: 'MFA is not configured on this account' });
    return;
  }

  const secret = decryptSensitive(user.mfa_secret);
  if (!verifyTotpCode(secret, parsed.data.code)) {
    res.status(401).json({ error: 'Invalid authenticator code' });
    return;
  }

  const roles = getUserRoles(user.id);
  const tokens = issueSessionAndTokens({
    userId: user.id,
    email: user.email,
    roles,
    mfaVerified: true,
    userAgent: req.headers['user-agent'],
    ipAddress: req.ip,
  });
  const csrfToken = setAuthCookies(res, tokens.accessToken, tokens.refreshToken);

  writeAuditLog({ actorUserId: user.id, action: 'mfa_verified_login', entityType: 'user', entityId: user.id, req });

  res.json({
    accessToken: tokens.accessToken,
    csrfToken,
    user: {
      id: user.id,
      fullName: user.full_name,
      email: user.email,
      mobile: user.mobile,
      roles,
      emailVerified: Boolean(user.email_verified),
      mobileVerified: Boolean(user.mobile_verified),
      mfaEnabled: Boolean(user.mfa_enabled),
    },
  });
});

router.post('/mfa/setup', authenticate, (req: AuthedRequest, res) => {
  const db = getDb();
  const secret = generateTotpSecret();
  db.prepare('UPDATE users SET mfa_secret = ? WHERE id = ?').run(encryptSensitive(secret), req.user!.id);
  const otpauthUri = `otpauth://totp/Zariya:${encodeURIComponent(req.user!.email)}?secret=${secret}&issuer=Zariya`;
  res.json({ secret, otpauthUri });
});

router.post('/mfa/confirm', authenticate, (req: AuthedRequest, res) => {
  const schema = z.object({ code: z.string().regex(/^\d{6}$/), enable: z.boolean().default(true) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid 6-digit code required' });
    return;
  }
  const db = getDb();
  if (!parsed.data.enable) {
    if (req.user!.roles.includes('super_admin') || req.user!.roles.includes('admin')) {
      res.status(403).json({ error: 'MFA is mandatory for administrative accounts and cannot be disabled' });
      return;
    }
    db.prepare('UPDATE users SET mfa_enabled = 0 WHERE id = ?').run(req.user!.id);
    res.json({ mfaEnabled: false });
    return;
  }

  const row = db.prepare('SELECT mfa_secret FROM users WHERE id = ?').get(req.user!.id) as { mfa_secret: string | null };
  if (!row?.mfa_secret || !verifyTotpCode(decryptSensitive(row.mfa_secret), parsed.data.code)) {
    res.status(400).json({ error: 'Invalid verification code' });
    return;
  }
  db.prepare('UPDATE users SET mfa_enabled = 1 WHERE id = ?').run(req.user!.id);
  writeAuditLog({ actorUserId: req.user!.id, action: 'mfa_enabled', entityType: 'user', entityId: req.user!.id, req });
  res.json({ mfaEnabled: true });
});

router.post('/otp/request', otpRateLimiter, (req, res) => {
  const schema = z.object({
    identifier: z.string().min(4).max(150),
    channel: z.enum(['email', 'sms']),
    purpose: z.enum(['email_verify', 'mobile_verify', 'password_reset']),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid OTP request parameters' });
    return;
  }

  const db = getDb();
  const identifier = parsed.data.identifier.trim().toLowerCase();
  const user = db
    .prepare('SELECT id FROM users WHERE (email = ? OR mobile = ?) AND deleted_at IS NULL')
    .get(identifier, identifier) as { id: number } | undefined;

  const otp = generateNumericOtp(6);
  db.prepare(`
    INSERT INTO otp_verifications (user_id, identifier, channel, purpose, otp_hash, expires_at)
    VALUES (?, ?, ?, ?, ?, datetime('now', '+10 minutes'))
  `).run(user?.id ?? null, identifier, parsed.data.channel, parsed.data.purpose, sha256(otp));

  res.json({
    sent: true,
    message: `Verification code dispatched via ${parsed.data.channel}`,
    ...(ENV.NODE_ENV !== 'production' ? { devOtpPreview: otp } : {}),
  });
});

router.post('/otp/verify', otpRateLimiter, (req, res) => {
  const schema = z.object({
    identifier: z.string().min(4),
    purpose: z.enum(['email_verify', 'mobile_verify']),
    otp: z.string().regex(/^\d{6}$/),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid identifier and 6-digit OTP are required' });
    return;
  }

  const db = getDb();
  const identifier = parsed.data.identifier.trim().toLowerCase();
  const record = db
    .prepare(`
      SELECT * FROM otp_verifications
      WHERE identifier = ? AND purpose = ? AND verified_at IS NULL AND expires_at > datetime('now')
      ORDER BY id DESC LIMIT 1
    `)
    .get(identifier, parsed.data.purpose) as
    | { id: number; user_id: number | null; otp_hash: string; attempts: number; max_attempts: number }
    | undefined;

  if (!record) {
    res.status(400).json({ error: 'OTP expired or not found' });
    return;
  }
  if (record.attempts >= record.max_attempts) {
    res.status(429).json({ error: 'Maximum OTP verification attempts exceeded' });
    return;
  }
  if (sha256(parsed.data.otp) !== record.otp_hash) {
    db.prepare('UPDATE otp_verifications SET attempts = attempts + 1 WHERE id = ?').run(record.id);
    res.status(400).json({ error: 'Incorrect OTP code' });
    return;
  }

  withTransaction((tx) => {
    tx.prepare("UPDATE otp_verifications SET verified_at = datetime('now') WHERE id = ?").run(record.id);
    if (record.user_id) {
      if (parsed.data.purpose === 'email_verify') {
        tx.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(record.user_id);
      } else {
        tx.prepare('UPDATE users SET mobile_verified = 1 WHERE id = ?').run(record.user_id);
      }
    }
  });

  res.json({ verified: true });
});

router.post('/refresh', (req, res) => {
  const cookies = getCookies(req);
  const rawToken = cookies.refresh_token || (typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : null);
  if (!rawToken) {
    res.status(401).json({ error: 'Refresh token missing' });
    return;
  }

  const decoded = verifyJwt(rawToken, ENV.JWT_REFRESH_SECRET);
  if (!decoded || decoded.type !== 'refresh' || !decoded.sessionId) {
    clearAuthCookies(res);
    res.status(401).json({ error: 'Invalid refresh token' });
    return;
  }

  const db = getDb();
  const sess = db
    .prepare("SELECT * FROM user_sessions WHERE id = ? AND user_id = ? AND expires_at > datetime('now')")
    .get(decoded.sessionId, decoded.sub) as
    | { id: number; refresh_token_hash: string; revoked_at: string | null }
    | undefined;

  if (!sess || sess.revoked_at || sess.refresh_token_hash !== sha256(rawToken)) {
    // Possible refresh token reuse: revoke all sessions for safety
    if (sess) {
      db.prepare("UPDATE user_sessions SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL").run(
        decoded.sub
      );
    }
    clearAuthCookies(res);
    res.status(401).json({ error: 'Session invalidated. Please sign in again.' });
    return;
  }

  const roles = getUserRoles(decoded.sub);
  const accessToken = signJwt(
    {
      sub: decoded.sub,
      email: decoded.email,
      roles,
      sessionId: sess.id,
      mfaVerified: Boolean(decoded.mfaVerified),
      type: 'access',
    },
    ENV.JWT_ACCESS_SECRET,
    ENV.ACCESS_TOKEN_TTL_SEC
  );
  const newRefreshToken = signJwt(
    {
      sub: decoded.sub,
      email: decoded.email,
      roles,
      sessionId: sess.id,
      mfaVerified: Boolean(decoded.mfaVerified),
      type: 'refresh',
    },
    ENV.JWT_REFRESH_SECRET,
    ENV.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60
  );

  db.prepare("UPDATE user_sessions SET refresh_token_hash = ?, last_active_at = datetime('now') WHERE id = ?").run(
    sha256(newRefreshToken),
    sess.id
  );
  const csrfToken = setAuthCookies(res, accessToken, newRefreshToken);

  res.json({ accessToken, csrfToken });
});

router.post('/logout', authenticate, (req: AuthedRequest, res) => {
  const db = getDb();
  if (req.user?.sessionId) {
    db.prepare("UPDATE user_sessions SET revoked_at = datetime('now') WHERE id = ?").run(req.user.sessionId);
  }
  clearAuthCookies(res);
  res.json({ loggedOut: true });
});

router.post('/logout-all', authenticate, (req: AuthedRequest, res) => {
  const db = getDb();
  db.prepare("UPDATE user_sessions SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL").run(
    req.user!.id
  );
  clearAuthCookies(res);
  writeAuditLog({ actorUserId: req.user!.id, action: 'logout_all_devices', entityType: 'user', entityId: req.user!.id, req });
  res.json({ loggedOutAll: true });
});

router.get('/me', authenticate, (req: AuthedRequest, res) => {
  const db = getDb();
  const user = db
    .prepare(`
      SELECT id, full_name, email, mobile, email_verified, mobile_verified, mfa_enabled,
             loyalty_points_balance, referral_code, created_at
      FROM users WHERE id = ?
    `)
    .get(req.user!.id) as Record<string, unknown>;

  const seller = db
    .prepare('SELECT id, shop_name, slug, verification_status, commission_rate FROM sellers WHERE user_id = ? AND deleted_at IS NULL')
    .get(req.user!.id) as Record<string, unknown> | undefined;

  res.json({
    user: {
      id: user.id,
      fullName: user.full_name,
      email: user.email,
      mobile: user.mobile,
      emailVerified: Boolean(user.email_verified),
      mobileVerified: Boolean(user.mobile_verified),
      mfaEnabled: Boolean(user.mfa_enabled),
      loyaltyPoints: user.loyalty_points_balance,
      referralCode: user.referral_code,
      roles: req.user!.roles,
      permissions: req.user!.permissions,
      seller: seller || null,
    },
  });
});

router.get('/sessions', authenticate, (req: AuthedRequest, res) => {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT id, device_name, user_agent, ip_address, last_active_at, expires_at, created_at
      FROM user_sessions
      WHERE user_id = ? AND revoked_at IS NULL AND expires_at > datetime('now')
      ORDER BY last_active_at DESC
    `)
    .all(req.user!.id);
  res.json({ sessions: rows, currentSessionId: req.user!.sessionId });
});

router.delete('/sessions/:id', authenticate, (req: AuthedRequest, res) => {
  const db = getDb();
  const result = db
    .prepare("UPDATE user_sessions SET revoked_at = datetime('now') WHERE id = ? AND user_id = ?")
    .run(Number(req.params.id), req.user!.id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Session not found' });
    return;
  }
  res.json({ revoked: true });
});

router.get('/login-history', authenticate, (req: AuthedRequest, res) => {
  const db = getDb();
  const rows = db
    .prepare('SELECT id, ip_address, user_agent, success, failure_reason, created_at FROM login_history WHERE user_id = ? ORDER BY id DESC LIMIT 20')
    .all(req.user!.id);
  res.json({ history: rows });
});

router.post('/forgot-password', authRateLimiter, (req, res) => {
  const schema = z.object({ email: z.string().email() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid email is required' });
    return;
  }
  const db = getDb();
  const email = parsed.data.email.trim().toLowerCase();
  const user = db.prepare('SELECT id FROM users WHERE email = ? AND deleted_at IS NULL').get(email) as { id: number } | undefined;

  let devResetToken: string | undefined;
  if (user) {
    const rawToken = randomToken(24);
    db.prepare(`
      INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
      VALUES (?, ?, datetime('now', '+20 minutes'))
    `).run(user.id, sha256(rawToken));
    if (ENV.NODE_ENV !== 'production') devResetToken = rawToken;
  }

  res.json({
    message: 'If an account matches that email, a single-use password reset link has been sent.',
    ...(devResetToken ? { devResetToken } : {}),
  });
});

router.post('/reset-password', authRateLimiter, (req, res) => {
  const schema = z.object({
    token: z.string().min(16),
    newPassword: z
      .string()
      .min(8)
      .regex(/[A-Z]/)
      .regex(/[0-9]/),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid reset token and strong new password are required' });
    return;
  }

  const db = getDb();
  const row = db
    .prepare("SELECT * FROM password_reset_tokens WHERE token_hash = ? AND used_at IS NULL AND expires_at > datetime('now')")
    .get(sha256(parsed.data.token)) as { id: number; user_id: number } | undefined;

  if (!row) {
    res.status(400).json({ error: 'Reset token is invalid or expired' });
    return;
  }

  withTransaction((tx) => {
    tx.prepare('UPDATE users SET password_hash = ?, failed_login_attempts = 0, locked_until = NULL WHERE id = ?').run(
      hashPassword(parsed.data.newPassword),
      row.user_id
    );
    tx.prepare("UPDATE password_reset_tokens SET used_at = datetime('now') WHERE id = ?").run(row.id);
    tx.prepare("UPDATE user_sessions SET revoked_at = datetime('now') WHERE user_id = ?").run(row.user_id);
  });

  writeAuditLog({ actorUserId: row.user_id, action: 'password_reset_completed', entityType: 'user', entityId: row.user_id, req });
  res.json({ reset: true });
});

router.post('/change-password', authenticate, (req: AuthedRequest, res) => {
  const schema = z.object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(8).regex(/[A-Z]/).regex(/[0-9]/),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Strong new password required (min 8 chars, uppercase, number)' });
    return;
  }

  const db = getDb();
  const user = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user!.id) as { password_hash: string };
  if (!verifyPassword(parsed.data.currentPassword, user.password_hash)) {
    res.status(400).json({ error: 'Current password is incorrect' });
    return;
  }

  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(parsed.data.newPassword), req.user!.id);
  writeAuditLog({ actorUserId: req.user!.id, action: 'password_changed', entityType: 'user', entityId: req.user!.id, req });
  res.json({ changed: true });
});

router.post('/account/delete-request', authenticate, (req: AuthedRequest, res) => {
  const db = getDb();
  db.prepare("UPDATE users SET status = 'deletion_requested', updated_at = datetime('now') WHERE id = ?").run(req.user!.id);
  writeAuditLog({ actorUserId: req.user!.id, action: 'account_deletion_requested', entityType: 'user', entityId: req.user!.id, req });
  res.json({
    requested: true,
    message: 'Your account deletion request has been logged for compliance review within 72 hours.',
  });
});

export default router;
