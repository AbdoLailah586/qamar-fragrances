export interface UploadedImageMeta {
  mimeType: string;
  sizeBytes: number;
  originalType: string;
  originalSizeBytes: number;
  width?: number;
  height?: number;
}

export interface ImageUploadResult {
  success: boolean;
  url?: string;
  error?: string;
  meta?: UploadedImageMeta;
}

const SHIELD_STORAGE_KEY = '__qamar_shield_tok';

export function formatImageSize(bytes?: number): string {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function getImageFormatLabel(mimeOrUrl?: string, filename?: string): string {
  const raw = String(mimeOrUrl || '').trim().toLowerCase();
  if (raw.startsWith('image/')) {
    const sub = raw.slice('image/'.length).split('+')[0];
    if (sub === 'jpeg') return 'JPG';
    if (sub === 'x-icon' || sub === 'vnd.microsoft.icon') return 'ICO';
    if (sub === 'x-ms-bmp') return 'BMP';
    return sub.toUpperCase();
  }
  const source = String(filename || mimeOrUrl || '').trim().toLowerCase().split('?')[0];
  const extMatch = source.match(/\.([a-z0-9]{2,5})$/i);
  if (extMatch) return extMatch[1].toUpperCase();
  if (source.includes('/api/media')) return 'صورة مرفوعة';
  return 'صورة';
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('تعذر معالجة ملف الصورة.'));
    img.src = src;
  });
}

function estimateBase64Bytes(dataUrl: string): number {
  const idx = dataUrl.indexOf('base64,');
  if (idx === -1) return dataUrl.length;
  const b64 = dataUrl.slice(idx + 7);
  return Math.floor((b64.length * 3) / 4);
}

function hasZeroBits(bytes: Uint8Array, difficulty: number): boolean {
  const fullBytes = Math.floor(difficulty / 8);
  const remBits = difficulty % 8;
  for (let i = 0; i < fullBytes; i += 1) {
    if (bytes[i] !== 0) return false;
  }
  if (remBits > 0) {
    const mask = (0xff << (8 - remBits)) & 0xff;
    if ((bytes[fullBytes] & mask) !== 0) return false;
  }
  return true;
}

async function solveEdgeShieldForUpload(): Promise<string> {
  if (typeof window === 'undefined' || !window.crypto?.subtle) return '';
  try {
    const chalRes = await fetch('/__qamar_shield', { method: 'GET', credentials: 'same-origin' });
    if (!chalRes.ok) return '';
    const chal = await chalRes.json();
    const seed = String(chal?.seed || '');
    const expiresAt = Number(chal?.expiresAt || 0);
    const difficulty = Math.max(4, Math.min(20, Number(chal?.difficulty || 10)));
    const sig = String(chal?.sig || '');
    if (!seed || !sig || !expiresAt) return '';

    const enc = new TextEncoder();
    let foundNonce = -1;
    for (let nonce = 0; nonce < 50000; nonce += 1) {
      const buf = await window.crypto.subtle.digest('SHA-256', enc.encode(`${seed}:${nonce}`));
      if (hasZeroBits(new Uint8Array(buf), difficulty)) {
        foundNonce = nonce;
        break;
      }
    }
    if (foundNonce < 0) return '';

    const verifyRes = await fetch('/__qamar_shield', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ seed, expiresAt, sig, nonce: String(foundNonce) })
    });
    if (!verifyRes.ok) return '';
    const payload = await verifyRes.json().catch(() => ({}));
    const token = String(payload?.token || '');
    if (token) {
      try {
        window.sessionStorage?.setItem(SHIELD_STORAGE_KEY, token);
      } catch {}
    }
    return token;
  } catch {
    return '';
  }
}

export async function compressImageForUpload(
  file: File,
  maxDim = 1400
): Promise<{ dataUrl: string; mimeType: string; width?: number; height?: number; sizeBytes: number }> {
  const rawDataUrl = await readFileAsDataUrl(file);
  const rawBytes = file.size || estimateBase64Bytes(rawDataUrl);

  if (file.type === 'image/gif' && rawBytes <= 3_500_000) {
    return { dataUrl: rawDataUrl, mimeType: 'image/gif', sizeBytes: rawBytes };
  }

  if (typeof document === 'undefined') {
    return { dataUrl: rawDataUrl, mimeType: file.type || 'image/webp', sizeBytes: rawBytes };
  }

  try {
    const img = await loadImageElement(rawDataUrl);
    const natW = img.naturalWidth || maxDim;
    const natH = img.naturalHeight || maxDim;
    const attempts = [
      { dim: maxDim, quality: 0.88 },
      { dim: 1100, quality: 0.8 },
      { dim: 850, quality: 0.72 }
    ];

    let bestUrl = '';
    let bestMime = '';
    let bestW = natW;
    let bestH = natH;

    for (const step of attempts) {
      const scale = Math.min(1, step.dim / Math.max(1, natW, natH));
      const width = Math.max(1, Math.round(natW * scale));
      const height = Math.max(1, Math.round(natH * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      ctx.drawImage(img, 0, 0, width, height);

      const webp = canvas.toDataURL('image/webp', step.quality);
      const chosen = webp.startsWith('data:image/webp')
        ? { url: webp, mime: 'image/webp' }
        : { url: canvas.toDataURL('image/jpeg', step.quality), mime: 'image/jpeg' };

      bestUrl = chosen.url;
      bestMime = chosen.mime;
      bestW = width;
      bestH = height;

      if (estimateBase64Bytes(chosen.url) <= 2_600_000) {
        break;
      }
    }

    if (bestUrl) {
      return {
        dataUrl: bestUrl,
        mimeType: bestMime,
        width: bestW,
        height: bestH,
        sizeBytes: estimateBase64Bytes(bestUrl)
      };
    }
  } catch {
    // Browser cannot rasterize this format natively (e.g. HEIC/TIFF on some desktops): upload raw bytes directly
  }

  return {
    dataUrl: rawDataUrl,
    mimeType: file.type || 'application/octet-stream',
    sizeBytes: rawBytes
  };
}

async function postMediaPayload(
  payload: { filename: string; mimeType: string; dataUrl: string },
  retriedShield = false
): Promise<{ response: Response; data: any }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const shieldTok = typeof window !== 'undefined' ? window.sessionStorage?.getItem(SHIELD_STORAGE_KEY) || '' : '';
    if (shieldTok) headers['x-qamar-shield'] = shieldTok;
  } catch {}

  const response = await fetch('/api/media', {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify(payload)
  });
  const data = await response.json().catch(() => ({}));

  if (!response.ok && !retriedShield && response.status === 403 && data?.code === 'SHIELD_CHALLENGE_REQUIRED') {
    const solved = await solveEdgeShieldForUpload();
    if (solved) return postMediaPayload(payload, true);
  }
  return { response, data };
}

export async function uploadProductMediaFile(file: File): Promise<ImageUploadResult> {
  const originalType = getImageFormatLabel(file.type, file.name);
  const originalSizeBytes = file.size || 0;
  try {
    const prepared = await compressImageForUpload(file);
    const { response, data } = await postMediaPayload({
      filename: file.name,
      mimeType: prepared.mimeType,
      dataUrl: prepared.dataUrl
    });

    if (!response.ok || !data?.url) {
      return {
        success: false,
        error: data?.error || 'تعذر رفع الصورة إلى الخادم.',
        meta: {
          mimeType: prepared.mimeType,
          sizeBytes: prepared.sizeBytes,
          originalType,
          originalSizeBytes,
          width: prepared.width,
          height: prepared.height
        }
      };
    }

    return {
      success: true,
      url: String(data.url),
      meta: {
        mimeType: String(data.mimeType || prepared.mimeType),
        sizeBytes: Number(data.sizeBytes || prepared.sizeBytes),
        originalType,
        originalSizeBytes,
        width: prepared.width,
        height: prepared.height
      }
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'حدث خطأ أثناء رفع الصورة.',
      meta: {
        mimeType: file.type || 'image/*',
        sizeBytes: originalSizeBytes,
        originalType,
        originalSizeBytes
      }
    };
  }
}
