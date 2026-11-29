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

export async function compressImageForUpload(file: File, maxDim = 1200): Promise<{ dataUrl: string; mimeType: string }> {
  if (file.type === 'image/gif') {
    const dataUrl = await readFileAsDataUrl(file);
    return { dataUrl, mimeType: 'image/gif' };
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  if (typeof document === 'undefined') {
    return { dataUrl: rawDataUrl, mimeType: file.type || 'image/webp' };
  }

  try {
    const img = await loadImageElement(rawDataUrl);
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || maxDim) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || maxDim) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { dataUrl: rawDataUrl, mimeType: file.type || 'image/jpeg' };
    ctx.drawImage(img, 0, 0, width, height);

    const webp = canvas.toDataURL('image/webp', 0.86);
    if (webp.startsWith('data:image/webp')) {
      return { dataUrl: webp, mimeType: 'image/webp' };
    }
    const jpeg = canvas.toDataURL('image/jpeg', 0.88);
    return { dataUrl: jpeg, mimeType: 'image/jpeg' };
  } catch {
    return { dataUrl: rawDataUrl, mimeType: file.type || 'image/jpeg' };
  }
}

export async function uploadProductMediaFile(file: File): Promise<{ success: boolean; url?: string; error?: string }> {
  try {
    const { dataUrl, mimeType } = await compressImageForUpload(file);
    const res = await fetch('/api/media', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filename: file.name,
        mimeType,
        dataUrl
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.url) {
      return { success: false, error: data?.error || 'تعذر رفع الصورة إلى الخادم.' };
    }
    return { success: true, url: String(data.url) };
  } catch (err: any) {
    return { success: false, error: err?.message || 'حدث خطأ أثناء رفع الصورة.' };
  }
}
