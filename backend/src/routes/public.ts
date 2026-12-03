import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { z } from 'zod';
import { getDb } from '../db/client.ts';
import { ENV } from '../config/env.ts';
import { authenticate, optionalAuth, type AuthedRequest } from '../middleware/auth.ts';
import { sanitizePlainText } from '../middleware/security.ts';

const router = Router();

router.get('/pages/:slug', (req, res) => {
  const db = getDb();
  const page = db.prepare('SELECT slug, title, content_markdown, updated_at FROM static_pages WHERE slug = ?').get(req.params.slug);
  if (!page) {
    res.status(404).json({ error: 'Page not found' });
    return;
  }
  res.json({ page });
});

router.get('/faqs', (_req, res) => {
  const db = getDb();
  const faqs = db.prepare('SELECT id, category, question, answer FROM faqs ORDER BY sort_order ASC, id ASC').all();
  res.json({ faqs });
});

router.post('/contact', optionalAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    name: z.string().min(2).max(100),
    email: z.string().email(),
    subject: z.string().min(4).max(160),
    message: z.string().min(10).max(2000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid contact inquiry' });
    return;
  }

  const db = getDb();
  if (req.user) {
    const ticketNo = `TKT-${Date.now().toString().slice(-6)}`;
    const tRes = db
      .prepare("INSERT INTO support_tickets (ticket_number, user_id, category, priority, subject) VALUES (?, ?, 'general', 'medium', ?)")
      .run(ticketNo, req.user.id, sanitizePlainText(parsed.data.subject));
    db.prepare('INSERT INTO support_messages (ticket_id, sender_id, message) VALUES (?, ?, ?)').run(
      Number(tRes.lastInsertRowid),
      req.user.id,
      sanitizePlainText(parsed.data.message)
    );
    res.status(201).json({ submitted: true, ticketNumber: ticketNo });
    return;
  }

  res.status(201).json({ submitted: true, message: 'Thank you. Our concierge team will respond within 24 hours.' });
});

// Secure image/document upload via base64 JSON with strict size, extension & magic-byte validation
router.post('/uploads', authenticate, (req: AuthedRequest, res) => {
  const schema = z.object({
    filename: z.string().min(3).max(120),
    mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
    dataBase64: z.string().min(10),
    folder: z.enum(['products', 'sellers', 'reviews']).default('products'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid upload payload. Allowed: JPEG, PNG, WEBP, PDF' });
    return;
  }

  const base64Body = parsed.data.dataBase64.replace(/^data:[^;]+;base64,/, '');
  const buffer = Buffer.from(base64Body, 'base64');
  if (buffer.length === 0 || buffer.length > ENV.MAX_UPLOAD_BYTES) {
    res.status(400).json({ error: `File size must be between 1 byte and ${ENV.MAX_UPLOAD_BYTES / 1024 / 1024} MB` });
    return;
  }

  // Magic-byte signature verification
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng = buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const isWebp = buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  const isPdf = buffer.subarray(0, 4).toString('ascii') === '%PDF';

  const mime = parsed.data.mimeType;
  if (
    (mime === 'image/jpeg' && !isJpeg) ||
    (mime === 'image/png' && !isPng) ||
    (mime === 'image/webp' && !isWebp) ||
    (mime === 'application/pdf' && !isPdf)
  ) {
    res.status(400).json({ error: 'File content does not match declared MIME type' });
    return;
  }

  const extMap: Record<string, string> = {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'application/pdf': '.pdf',
  };

  const safeName = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${extMap[mime]}`;
  const targetDir = path.join(ENV.UPLOAD_DIR, parsed.data.folder);
  fs.mkdirSync(targetDir, { recursive: true });
  fs.writeFileSync(path.join(targetDir, safeName), buffer);

  res.status(201).json({ url: `/uploads/${parsed.data.folder}/${safeName}` });
});

export default router;
