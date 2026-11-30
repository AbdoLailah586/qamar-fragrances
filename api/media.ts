import { createHash } from 'node:crypto';
import { database, currentUser, sameOrigin } from '../lib/session.js';
import { canAccessSection } from '../lib/access.js';
import { enforceRateLimitOr429, verifyBotIdIfActive } from '../lib/rateLimit.js';
import { handleStrictCors, verifyImageMagicBytes } from '../lib/security.js';

const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/heic',
  'image/heif',
  'image/bmp',
  'image/x-ms-bmp',
  'image/tiff',
  'image/x-icon',
  'image/vnd.microsoft.icon'
]);

const BLOCKED_ACTIVE_MIMES = new Set([
  'image/svg+xml',
  'text/html',
  'application/xhtml+xml',
  'text/javascript',
  'application/javascript'
]);

const MAX_UPLOAD_BYTES = 4_000_000;

export async function ensureMediaAssetsTable(sql: any) {
  await sql`
    CREATE TABLE IF NOT EXISTS media_assets (
      id TEXT PRIMARY KEY,
      mime_type TEXT NOT NULL,
      data_base64 TEXT NOT NULL,
      filename TEXT,
      size_bytes INT,
      created_by TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `;
}

export default async function handler(req: any, res: any, deps?: any) {
  const sql = deps?.sql || database();
  const method = String(req.method || 'GET').toUpperCase();

  if (!handleStrictCors(req, res)) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(403).json({ success: false, error: 'مصدر الطلب غير مسموح.' });
  }

  if (method === 'OPTIONS') {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).end();
  }

  if (method === 'GET' || method === 'HEAD') {
    const reqUrl = new URL(req.url || '/api/media', 'http://localhost');
    const id = String(req.query?.id || reqUrl.searchParams.get('id') || '').trim();
    if (!/^med-[a-f0-9]{8,40}$/i.test(id)) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(404).json({ error: 'الصورة غير موجودة.' });
    }
    try {
      await ensureMediaAssetsTable(sql).catch(() => {});
      const rows = await sql`SELECT mime_type, data_base64 FROM media_assets WHERE id = ${id} LIMIT 1`;
      const row = rows?.[0];
      if (!row || !row.data_base64) {
        res.setHeader('Cache-Control', 'no-store');
        return res.status(404).json({ error: 'الصورة غير موجودة.' });
      }
      const mime = ALLOWED_IMAGE_MIMES.has(String(row.mime_type).toLowerCase()) ? row.mime_type : 'image/webp';
      const buf = Buffer.from(String(row.data_base64), 'base64');
      res.setHeader('Content-Type', mime);
      res.setHeader('Content-Length', String(buf.length));
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('ETag', `"${id}"`);
      if (method === 'HEAD') return res.status(200).end();
      return res.status(200).send(buf);
    } catch {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(500).json({ error: 'تعذر تحميل الصورة.' });
    }
  }

  res.setHeader('Cache-Control', 'no-store');
  if (method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method Not Allowed' });
  }

  try {
    if (!sameOrigin(req)) {
      return res.status(403).json({ success: false, error: 'مصدر الطلب غير مسموح.' });
    }
    const user = deps && 'user' in deps ? deps.user : await currentUser(req, sql);
    if (!user || (!canAccessSection(user, 'products') && !canAccessSection(user, 'inventory') && !canAccessSection(user, 'settings'))) {
      return res.status(403).json({ success: false, error: 'رفع الصور متاح لإدارة المنتجات والإعدادات فقط.' });
    }
    if (!deps?.skipBotId && deps?.checkBotId) {
      const botCheck = await verifyBotIdIfActive(req, 'basic', deps);
      if (botCheck.blocked) return res.status(403).json({ success: false, error: 'تم حظر الطلب الآلي.' });
    }
    if (!deps?.skipRateLimit) {
      const rl = await enforceRateLimitOr429(req, res, sql, {
        bucket: 'media_upload_ip',
        maxHits: 40,
        windowSeconds: 600,
        blockSeconds: 600,
        path: '/api/media',
        message: 'تم رفع صور كثيرة مؤقتاً. انتظر لحظات ثم حاول مجدداً.'
      });
      if (rl.limited) return res.status(429).json({ success: false, error: rl.error });
    }

    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    let mimeType = String(body.mimeType || '').trim().toLowerCase();
    let rawBase64 = String(body.dataBase64 || '').trim();

    if (typeof body.dataUrl === 'string' && body.dataUrl.startsWith('data:')) {
      const m = body.dataUrl.match(/^data:([^;]*);base64,(.+)$/i);
      if (m) {
        mimeType = (m[1] || mimeType).trim().toLowerCase();
        rawBase64 = m[2].trim();
      }
    }

    if (mimeType === 'image/jpg' || mimeType === 'image/pjpeg') mimeType = 'image/jpeg';
    if (BLOCKED_ACTIVE_MIMES.has(mimeType)) {
      return res.status(400).json({ success: false, error: 'صيغة الملف غير آمنة للرفع المباشر. حوّل الصورة لصيغة عادية أو ارفعها من لوحة التحكم.' });
    }
    if (!rawBase64 || !/^[A-Za-z0-9+/=\r\n]+$/.test(rawBase64)) {
      return res.status(400).json({ success: false, error: 'بيانات الصورة غير صالحة.' });
    }

    const cleanB64 = rawBase64.replace(/[\r\n\s]+/g, '');
    const buf = Buffer.from(cleanB64, 'base64');
    if (!buf.length || buf.length > MAX_UPLOAD_BYTES) {
      return res.status(400).json({ success: false, error: 'حجم الصورة يتجاوز الحد المسموح (4 ميجابايت بعد المعالجة).' });
    }
    const magic = verifyImageMagicBytes(buf, mimeType);
    if (!magic.valid || !ALLOWED_IMAGE_MIMES.has(magic.detectedMime)) {
      return res.status(400).json({ success: false, error: 'الملف المختار ليس صورة صالحة (تأكد أنه ملف صورة مثل JPG, PNG, WebP, GIF, AVIF, HEIC, BMP).' });
    }
    const finalMime = magic.detectedMime;

    const hashId = `med-${createHash('sha256').update(buf).digest('hex').slice(0, 16)}`;
    const safeFilename = String(body.filename || 'qamar-image').replace(/[^\w.\-\u0600-\u06FF]/g, '_').slice(0, 120);

    await ensureMediaAssetsTable(sql);
    await sql`
      INSERT INTO media_assets (id, mime_type, data_base64, filename, size_bytes, created_by)
      VALUES (${hashId}, ${finalMime}, ${cleanB64}, ${safeFilename}, ${buf.length}, ${user.id || null})
      ON CONFLICT (id) DO NOTHING;
    `;

    return res.status(200).json({
      success: true,
      id: hashId,
      url: `/api/media?id=${hashId}`,
      mimeType: finalMime,
      sizeBytes: buf.length
    });
  } catch (err: any) {
    console.error('[media]', err);
    return res.status(500).json({ success: false, error: 'حدث خطأ أثناء رفع وحفظ الصورة.' });
  }
}
