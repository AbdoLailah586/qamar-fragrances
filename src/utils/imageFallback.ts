import type React from 'react';

const DEFAULT_PRODUCT_FALLBACK = '/qamar-images/626c06f2fe557fd9.webp';

/**
 * Retries a transient failed product image load once via a cache-busting query
 * parameter, then falls back cleanly to the Qamar placeholder emblem.
 */
export function handleProductImageError(
  event: React.SyntheticEvent<HTMLImageElement>,
  fallbackSrc = DEFAULT_PRODUCT_FALLBACK
): void {
  const img = event.currentTarget;
  const stage = img.dataset.imgRetried || '';
  if (!stage) {
    img.dataset.imgRetried = '1';
    const currentSrc = img.getAttribute('src') || '';
    if (currentSrc && !currentSrc.startsWith('data:')) {
      const sep = currentSrc.includes('?') ? '&' : '?';
      img.src = `${currentSrc}${sep}retry=1`;
      return;
    }
  }
  if (stage !== 'done') {
    img.dataset.imgRetried = 'done';
    if (img.getAttribute('src') !== fallbackSrc) {
      img.src = fallbackSrc;
    }
  }
}
