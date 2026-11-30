import { hasAnalyticsConsent } from '../components/CookieBanner';

declare global {
  interface Window {
    dataLayer?: any[];
    gtag?: (...args: any[]) => void;
  }
}

let initializedGaId = '';

export function normalizeGa4Id(raw?: string | null): string {
  const s = String(raw || '').trim().toUpperCase();
  return /^G-[A-Z0-9]{6,16}$/.test(s) ? s : '';
}

export function applyGoogleSiteVerificationMeta(token?: string | null) {
  if (typeof document === 'undefined') return;
  const clean = String(token || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120);
  let meta = document.querySelector('meta[name="google-site-verification"]') as HTMLMetaElement | null;
  if (!clean) {
    if (meta) meta.remove();
    return;
  }
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'google-site-verification';
    document.head.appendChild(meta);
  }
  meta.content = clean;
}

export function initGa4(rawMeasurementId?: string | null): boolean {
  const id = normalizeGa4Id(rawMeasurementId);
  if (!id || typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (!hasAnalyticsConsent()) return false;

  if (!window.dataLayer) window.dataLayer = [];
  if (!window.gtag) {
    window.gtag = function gtag() {
      // Google gtag.js ignores plain Arrays in dataLayer; native `arguments` is required.
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer?.push(arguments);
    };
  }
  if (!document.getElementById('qamar-ga4-script')) {
    const script = document.createElement('script');
    script.id = 'qamar-ga4-script';
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
    document.head.appendChild(script);
  }
  if (initializedGaId !== id) {
    window.gtag('js', new Date());
    window.gtag('config', id, { send_page_view: false, anonymize_ip: true });
    initializedGaId = id;
  }
  return true;
}

export function trackGa4Event(
  eventName: 'page_view' | 'view_item' | 'add_to_cart' | 'begin_checkout' | 'purchase' | 'search',
  params?: Record<string, any>
) {
  if (typeof window === 'undefined' || typeof window.gtag !== 'function' || !initializedGaId) return;
  if (!hasAnalyticsConsent()) return;
  try {
    window.gtag('event', eventName, params || {});
  } catch {}
}
