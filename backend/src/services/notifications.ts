import { getDb } from '../db/client.ts';
import { ENV } from '../config/env.ts';

export function sendUserNotification(params: {
  userId: number;
  category: 'order' | 'payment' | 'shipment' | 'return' | 'seller' | 'promo' | 'security';
  title: string;
  message: string;
  link?: string;
}): void {
  const db = getDb();
  const prefs = db
    .prepare('SELECT * FROM notification_preferences WHERE user_id = ?')
    .get(params.userId) as
    | {
        email_orders: number;
        sms_orders: number;
        in_app_orders: number;
        email_promo: number;
        sms_promo: number;
      }
    | undefined;

  const allowInApp = params.category === 'promo' ? true : prefs ? Boolean(prefs.in_app_orders) : true;
  if (allowInApp) {
    db.prepare(`
      INSERT INTO notifications (user_id, channel, category, title, message, link)
      VALUES (?, 'in_app', ?, ?, ?, ?)
    `).run(params.userId, params.category, params.title, params.message, params.link || null);
  }

  // External Email/SMS providers hook in cleanly here when SMTP/MSG91/Twilio credentials are configured
  if (ENV.NODE_ENV === 'development' && process.env.EMAIL_PROVIDER === 'smtp') {
    // Future SMTP dispatch
  }
}
