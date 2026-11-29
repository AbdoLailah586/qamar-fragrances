import { neon } from '@neondatabase/serverless';
import { timingSafeEqual } from 'node:crypto';
import { issueSession, sameOrigin, passwordHash } from '../lib/session.js';
import { publicUser, OWNER_EMAIL } from '../lib/access.js';
import { enforceRateLimitOr429, verifyBotIdIfActive } from '../lib/rateLimit.js';
import { handleStrictCors, sanitizeText, validateStrongPassword } from '../lib/security.js';
import { normalizePhone } from '../src/utils/deliveryAddress.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!handleStrictCors(req, res)) {
    return res.status(403).json({ success: false, error: 'مصدر الطلب غير مسموح.' });
  }
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ success: false, error: 'Method Not Allowed' });

  try {
    if (!sameOrigin(req)) return res.status(403).json({ success: false, error: 'مصدر الطلب غير مسموح.' });
    const botCheck = await verifyBotIdIfActive(req, 'basic');
    if (botCheck.blocked) return res.status(403).json({ success: false, error: 'تم حظر الطلب الآلي بواسطة نظام الحماية.' });
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    const { email, code, name, phone, password, ageConfirmed, marketingOptIn } = body || {};
    if (!email || !code) return res.status(400).json({ success: false, error: 'البريد الإلكتروني وكود التأكيد مطلوبان.' });
    if (password) {
      const pwCheck = validateStrongPassword(password);
      if (!pwCheck.valid) return res.status(400).json({ success: false, error: pwCheck.error });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const cleanCode = String(code).trim();
    const cleanName = sanitizeText(String(name || 'عميل قمر للعطور'), 150) || 'عميل قمر للعطور';
    const cleanPhone = normalizePhone(String(phone || ''));
    const sql = neon(process.env.DATABASE_URL || '');

    const rl = await enforceRateLimitOr429(req, res, sql, {
      bucket: 'verify_otp_ip',
      maxHits: 10,
      windowSeconds: 900,
      blockSeconds: 900,
      path: '/api/verify-otp',
      message: 'تم تجاوز محاولات إدخال رمز التحقق. انتظر 15 دقيقة ثم أعد المحاولة.'
    });
    if (rl.limited) return res.status(429).json({ success: false, error: rl.error });

    const rows = await sql`
      UPDATE email_verifications SET attempts=attempts+1
      WHERE id=(SELECT id FROM email_verifications WHERE lower(email)=${cleanEmail} AND verified=false AND expires_at>NOW() ORDER BY id DESC LIMIT 1)
        AND attempts<8
      RETURNING id, code
    `;
    const expectedCode = String(rows?.[0]?.code || '');
    const match =
      expectedCode.length === cleanCode.length &&
      expectedCode.length > 0 &&
      timingSafeEqual(Buffer.from(expectedCode), Buffer.from(cleanCode));
    if (!rows?.length || !match) {
      return res.status(400).json({ success: false, error: 'كود التأكيد غير صحيح أو انتهت صلاحيته.' });
    }
    await sql`UPDATE email_verifications SET verified=true WHERE id=${rows[0].id}`;

    const defaultRole = cleanEmail === OWNER_EMAIL ? 'admin' : 'customer';
    const userRows = await sql`
      INSERT INTO users (id, name, email, phone, password_hash, role, provider, email_verified, age_confirmed, marketing_opt_in)
      VALUES (${`usr-${Date.now()}`}, ${cleanName}, ${cleanEmail}, ${cleanPhone}, ${password ? passwordHash(password) : ''}, ${defaultRole}, 'email', true, ${Boolean(ageConfirmed)}, ${Boolean(marketingOptIn)})
      ON CONFLICT (email) DO UPDATE SET
        name = COALESCE(NULLIF(EXCLUDED.name, ''), users.name),
        phone = COALESCE(NULLIF(EXCLUDED.phone, ''), users.phone),
        password_hash = COALESCE(NULLIF(EXCLUDED.password_hash, ''), users.password_hash),
        email_verified = true,
        updated_at = NOW()
      RETURNING id, name, email, phone, role, provider, email_verified, addresses, created_at, updated_at, admin_permissions, totp_enabled;
    `;
    const user = userRows[0];
    await issueSession(req, res, user.id, sql, !user.totp_enabled);
    if (user.totp_enabled) return res.status(200).json({ success: false, requiresTotp: true, code: 'TOTP_REQUIRED' });
    return res.status(200).json({ success: true, user: publicUser(user) });
  } catch (err) {
    console.error('[verify-otp]', err);
    return res.status(500).json({ success: false, error: 'حدث خطأ أثناء التحقق من الكود.' });
  }
}
