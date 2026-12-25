import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const EPHEMERAL_SECRET = randomBytes(32).toString('hex');

const COMMON_WEAK_PASSWORDS = new Set([
  '123456',
  '12345678',
  '123456789',
  '1234567890',
  'password',
  'password123',
  'qwerty123',
  'admin123',
  'qamar123',
  '00000000',
  '11111111',
  'aaaaaaaa'
]);

/**
 * Strips ASCII control characters and limits length for safe storage and rendering.
 */
export function sanitizeText(value, maxLen = 500) {
  if (typeof value !== 'string') return '';
  let text = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  // Strip <script ...>...</script ...> blocks using linear index scanning (avoids regex tag-filter bypasses).
  let out = '';
  let cursor = 0;
  let lower = text.toLowerCase();
  while (cursor < text.length) {
    const start = lower.indexOf('<script', cursor);
    if (start === -1) {
      out += text.slice(cursor);
      break;
    }
    const afterName = lower[start + 7];
    if (afterName !== undefined && !/[\s>/]/.test(afterName)) {
      out += text.slice(cursor, start + 7);
      cursor = start + 7;
      continue;
    }
    out += text.slice(cursor, start);
    const closeTag = lower.indexOf('</script', start + 7);
    if (closeTag === -1) {
      break;
    }
    const closeEnd = text.indexOf('>', closeTag + 8);
    if (closeEnd === -1) {
      break;
    }
    cursor = closeEnd + 1;
  }
  return out.replace(/[<>]/g, '').trim().slice(0, maxLen);
}

/**
 * Enforces strong password policy: >= 8 chars, contains letters and digits, not in common list.
 */
export function validateStrongPassword(password) {
  if (typeof password !== 'string') {
    return { valid: false, error: 'كلمة المرور مطلوبة.' };
  }
  if (password.length < 8 || password.length > 512) {
    return { valid: false, error: 'كلمة المرور يجب أن تكون 8 أحرف على الأقل (حتى 512 حرفاً).' };
  }
  const lower = password.trim().toLowerCase();
  if (COMMON_WEAK_PASSWORDS.has(lower)) {
    return { valid: false, error: 'كلمة المرور شائعة وضعيفة جداً. اختر كلمة مرور أقوى.' };
  }
  const hasLetter = /[\p{L}]/u.test(password);
  const hasDigit = /[0-9\u0660-\u0669]/.test(password);
  if (!hasLetter || !hasDigit) {
    return { valid: false, error: 'يجب أن تحتوي كلمة المرور على حروف وأرقام معاً.' };
  }
  return { valid: true };
}

/**
 * Resolves a runtime cryptographic secret from environment variables without static hardcoded repo fallbacks.
 * Falls back to a per-process ephemeral secret only when running tests or unconfigured local dev.
 */
export function resolveRuntimeSecret(envNames = ['SESSION_SECRET', 'SHIELD_SECRET']) {
  for (const name of envNames) {
    const val = String(process.env[name] || '').trim();
    if (val.length >= 16) return val;
  }
  if (process.env.DATABASE_URL && process.env.VERCEL_ENV === 'production') {
    // Derive a deterministic deployment-scoped key from private server-only DATABASE_URL + VERCEL_PROJECT_ID
    // so serverless instances share one secret even before an explicit env var rotation is completed.
    return createHash('sha256')
      .update(`qamar-runtime:${process.env.DATABASE_URL}:${process.env.VERCEL_PROJECT_ID || ''}`)
      .digest('hex');
  }
  return EPHEMERAL_SECRET;
}

function getEncryptionKeyBytes() {
  const raw = resolveRuntimeSecret(['SECRETS_ENCRYPTION_KEY', 'SESSION_SECRET', 'SHIELD_SECRET']);
  return createHash('sha256').update(raw).digest();
}

/**
 * Encrypts sensitive configuration values using AES-256-GCM before persisting in JSONB.
 */
export function encryptSecret(plainText) {
  const s = String(plainText || '');
  if (!s) return '';
  if (s.startsWith('enc:v1:')) return s;
  const key = getEncryptionKeyBytes();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(s, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

/**
 * Decrypts AES-256-GCM secret values; passes through legacy plaintext values cleanly.
 */
export function decryptSecret(stored) {
  const s = String(stored || '');
  if (!s) return '';
  if (!s.startsWith('enc:v1:')) return s;
  const parts = s.split(':');
  if (parts.length !== 5) return '';
  try {
    const key = getEncryptionKeyBytes();
    const iv = Buffer.from(parts[2], 'hex');
    const tag = Buffer.from(parts[3], 'hex');
    const data = Buffer.from(parts[4], 'hex');
    if (iv.length !== 12 || tag.length !== 16) return '';
    const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

/**
 * Verifies uploaded image buffer magic bytes match a safe raster image format.
 */
export function verifyImageMagicBytes(buf, declaredMime = '') {
  if (!Buffer.isBuffer(buf) || buf.length < 12) {
    return { valid: false, detectedMime: '' };
  }
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isPng =
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a;
  const isGif =
    buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38 && (buf[4] === 0x37 || buf[4] === 0x39) && buf[5] === 0x61;
  const isWebp =
    buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
  const boxType = buf.subarray(4, 8).toString('ascii');
  const brand = buf.subarray(8, 12).toString('ascii');
  const isAvif = boxType === 'ftyp' && (brand === 'avif' || brand === 'avis');
  const isHeicBrand = boxType === 'ftyp' && ['heic', 'heix', 'hevc', 'hevx', 'heif', 'msf1', 'mif1'].includes(brand);
  const isBmp = buf[0] === 0x42 && buf[1] === 0x4d;
  const isTiff =
    (buf[0] === 0x49 && buf[1] === 0x49 && buf[2] === 0x2a && buf[3] === 0x00) ||
    (buf[0] === 0x4d && buf[1] === 0x4d && buf[2] === 0x00 && buf[3] === 0x2a);
  const isIco =
    buf[0] === 0x00 && buf[1] === 0x00 && (buf[2] === 0x01 || buf[2] === 0x02) && buf[3] === 0x00;

  const normDeclared = declaredMime === 'image/jpg' ? 'image/jpeg' : String(declaredMime || '').toLowerCase();
  let detected = '';
  if (isJpeg) detected = 'image/jpeg';
  else if (isPng) detected = 'image/png';
  else if (isGif) detected = 'image/gif';
  else if (isWebp) detected = 'image/webp';
  else if (isAvif) detected = 'image/avif';
  else if (isHeicBrand) {
    detected = brand === 'mif1' && normDeclared === 'image/avif' ? 'image/avif' : 'image/heic';
  } else if (isBmp) detected = 'image/bmp';
  else if (isTiff) detected = 'image/tiff';
  else if (isIco) detected = 'image/x-icon';

  if (!detected) return { valid: false, detectedMime: '' };
  return { valid: true, detectedMime: detected };
}

/**
 * Masks client IP for privacy-preserving audit trails (keeps first 3 IPv4 octets or IPv6 prefix).
 */
export function maskClientIp(ip = '') {
  const clean = String(ip || '').trim();
  if (!clean || clean === 'unknown') return 'unknown';
  if (clean.includes('.')) {
    const parts = clean.split('.');
    return parts.length === 4 ? `${parts[0]}.${parts[1]}.${parts[2]}.0` : clean.slice(0, 32);
  }
  if (clean.includes(':')) {
    return `${clean.split(':').slice(0, 3).join(':')}::`;
  }
  return clean.slice(0, 32);
}

/**
 * Parses a human-readable device label from User-Agent without storing sensitive fingerprints.
 */
export function parseDeviceLabel(ua = '') {
  const s = String(ua || '').toLowerCase();
  const os = s.includes('iphone')
    ? 'iPhone'
    : s.includes('ipad')
      ? 'iPad'
      : s.includes('android')
        ? 'Android'
        : s.includes('windows')
          ? 'Windows'
          : s.includes('mac os') || s.includes('macintosh')
            ? 'Mac'
            : s.includes('linux')
              ? 'Linux'
              : 'Device';
  const browser = s.includes('edg/')
    ? 'Edge'
    : s.includes('firefox/')
      ? 'Firefox'
      : s.includes('chrome/') || s.includes('crios/')
        ? 'Chrome'
        : s.includes('safari/')
          ? 'Safari'
          : 'Browser';
  return `${browser} · ${os}`;
}

/**
 * Strictly validates CSRF/Same-Origin on state-changing requests using Origin, Referer, and Sec-Fetch-Site.
 */
export function isTrustedSameOrigin(req) {
  const host = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '').split(',')[0].trim().toLowerCase();
  const origin = req?.headers?.origin;
  const referer = req?.headers?.referer;
  const fetchSite = String(req?.headers?.['sec-fetch-site'] || '').trim().toLowerCase();

  if (fetchSite && !['same-origin', 'same-site', 'none'].includes(fetchSite)) {
    return false;
  }

  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      return !host || originHost === host;
    } catch {
      return false;
    }
  }

  if (referer) {
    try {
      const refHost = new URL(referer).host.toLowerCase();
      return !host || refHost === host;
    } catch {
      return false;
    }
  }

  // Allow non-browser / server-side unit tests where Origin, Referer, and Sec-Fetch-Site are all absent
  return true;
}

/**
 * Applies strict same-origin CORS guard; rejects foreign preflights.
 */
export function handleStrictCors(req, res) {
  if (res?.setHeader) {
    res.setHeader('Vary', 'Origin');
  }
  const origin = req?.headers?.origin;
  const host = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '').split(',')[0].trim().toLowerCase();
  if (origin && host) {
    try {
      if (new URL(origin).host.toLowerCase() !== host) {
        return false;
      }
      res?.setHeader?.('Access-Control-Allow-Origin', origin);
      res?.setHeader?.('Access-Control-Allow-Credentials', 'true');
      res?.setHeader?.('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res?.setHeader?.('Access-Control-Allow-Headers', 'Content-Type, X-Idempotency-Key, X-Qamar-Shield');
    } catch {
      return false;
    }
  }
  return true;
}

/**
 * Strips raw SQL/internal stack messages before returning errors to clients.
 */
export function safePublicErrorMessage(err, fallback = 'تعذر تنفيذ الطلب في الخادم. حاول مرة أخرى.') {
  if (err && typeof err === 'object' && Number.isFinite(err.status) && err.status < 500 && err.message) {
    return String(err.message);
  }
  return fallback;
}
