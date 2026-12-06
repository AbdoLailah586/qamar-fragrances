export const DEFAULT_STORE_ADDRESS_AR = 'المنصورة - شارع الإمام محمد عبده - فى مقدمة شارع المدارس';

export const DEFAULT_STORE_MAPS_URL = 'https://maps.app.goo.gl/o2gi1iCL5DnNUYxM6';

/** Verify that a configured store map URL uses HTTPS and points to Google Maps. */
export function isSafeStoreMapsUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'www.google.com' ||
      host === 'google.com' ||
      host === 'maps.google.com' ||
      host === 'maps.app.goo.gl' ||
      (host === 'goo.gl' && parsed.pathname.startsWith('/maps'))
    );
  } catch {
    return false;
  }
}

/** Resolve the clickable Google Maps link for the physical store. */
export function resolveStoreMapsUrl(settings) {
  const configured = String(settings?.store_maps_url || '').trim();
  if (configured && isSafeStoreMapsUrl(configured)) return configured;
  return DEFAULT_STORE_MAPS_URL;
}
