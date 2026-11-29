import { neon } from '@neondatabase/serverless';
import { currentUser, sameOrigin } from '../lib/session.js';
import { canAccessSection } from '../lib/access.js';
import { enforceRateLimitOr429, verifyBotIdIfActive } from '../lib/rateLimit.js';
import { sendEmail, buildEnterpriseOtpEmail } from '../lib/mailer.js';
import { randomInt } from 'node:crypto';

import { handleStrictCors, sanitizeText } from '../lib/security.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!handleStrictCors(req, res)) {
    return res.status(403).json({ success: false, error: 'مصدر الطلب غير مسموح.' });
  }
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ success: false, error: 'Method Not Allowed' });

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    const { email, name = 'عميلنا العزيز', customTemplate } = body || {};
    const safeName = sanitizeText(String(name || 'عميلنا العزيز'), 120) || 'عميلنا العزيز';
    if (!sameOrigin(req)) return res.status(403).json({ success: false, error: 'الطلب يجب أن يأتي من المتجر نفسه.' });
    const botCheck = await verifyBotIdIfActive(req, 'basic');
    if (botCheck.blocked) return res.status(403).json({ success: false, error: 'تم حظر الطلب الآلي بواسطة نظام الحماية.' });
    if (customTemplate && !canAccessSection(await currentUser(req), 'emails')) {
      return res.status(403).json({ success: false, error: 'تجربة القوالب تحتاج صلاحية البريد.' });
    }
    if (!email || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return res.status(400).json({ success: false, error: 'يرجى إدخال بريد إلكتروني صالح.' });
    }

    const DB_URL = process.env.DATABASE_URL || '';
    if (!DB_URL) return res.status(500).json({ success: false, error: 'إعدادات DATABASE_URL غير متوفرة.' });

    const cleanEmail = email.trim().toLowerCase();
    const otpCode = randomInt(100000, 1000000).toString();
    const sql = neon(DB_URL);

    const rl = await enforceRateLimitOr429(req, res, sql, {
      bucket: 'send_otp_ip',
      maxHits: 6,
      windowSeconds: 900,
      blockSeconds: 900,
      path: '/api/send-otp',
      message: 'تم إرسال رموز تحقق كثيرة من هذا الجهاز. انتظر 15 دقيقة ثم أعد المحاولة.'
    });
    if (rl.limited) return res.status(429).json({ success: false, error: rl.error });

    const recent = await sql`SELECT COUNT(*)::int AS count FROM email_verifications WHERE lower(email)=${cleanEmail} AND created_at>NOW()-INTERVAL '1 hour'`;
    if (recent[0]?.count >= 5) return res.status(429).json({ success: false, error: 'تم طلب أكواد كثيرة. انتظر قليلاً.' });

    await sql`INSERT INTO email_verifications (email, code, expires_at) VALUES (${cleanEmail}, ${otpCode}, NOW() + INTERVAL '10 minutes')`;

    let storeSettings = {};
    try {
      const sRows = await sql`SELECT settings FROM store_settings WHERE id = 'main' LIMIT 1`;
      if (sRows?.[0]?.settings && typeof sRows[0].settings === 'object') storeSettings = sRows[0].settings;
    } catch {}

    const proto = String(req.headers?.['x-forwarded-proto'] || 'https').split(',')[0].trim();
    const host = String(req.headers?.host || 'qamar-fragrances.com').split(',')[0].trim();
    const originUrl = `${proto === 'http' ? 'http' : 'https'}://${host}`;
    const otpMail = buildEnterpriseOtpEmail({
      code: otpCode,
      recipientEmail: cleanEmail,
      recipientName: safeName,
      purpose: 'verification',
      supportUrl: `${originUrl}/ar/contact-us`
    });

    const mailRes = await sendEmail({
      to: cleanEmail,
      subject: otpMail.subject,
      text: otpMail.text,
      html: otpMail.html,
      settings: storeSettings
    });

    if (mailRes.success) {
      return res.status(200).json({
        success: true,
        provider: String(mailRes.provider || 'SMTP').toUpperCase(),
        message: 'تم إرسال كود التأكيد إلى بريدك الإلكتروني.'
      });
    }

    if (mailRes.skipped) {
      return res.status(400).json({ success: false, error: 'يرجى ضبط SMTP_USER و SMTP_PASS أو RESEND_API_KEY أو التسجيل بكلمة مرور مباشرة.' });
    }
    throw new Error(mailRes.error || 'فشل إرسال البريد الإلكتروني');
  } catch (err) {
    console.error('[send-otp]', err);
    return res.status(500).json({ success: false, error: 'حدث خطأ أثناء إرسال كود التحقق.' });
  }
}
