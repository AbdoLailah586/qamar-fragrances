import { onCLS, onFCP, onINP, onLCP, onTTFB } from 'web-vitals';

let initialized = false;

function sendRumMetric(metric: { name: string; value: number; rating?: string }) {
  if (typeof window === 'undefined') return;
  const path = window.location.pathname.slice(0, 200) || '/';
  const deviceType = window.innerWidth < 768 ? 'mobile' : window.innerWidth < 1024 ? 'tablet' : 'desktop';
  const conn = (navigator as any)?.connection?.effectiveType || '';
  const body = JSON.stringify({
    method: 'recordRumMetric',
    args: [{
      name: metric.name,
      value: Number(metric.value.toFixed(3)),
      rating: metric.rating || 'good',
      path,
      deviceType,
      connectionType: String(conn).slice(0, 32)
    }]
  });

  try {
    if (navigator.sendBeacon) {
      const blob = new Blob([body], { type: 'application/json' });
      if (navigator.sendBeacon('/api/store', blob)) return;
    }
    void fetch('/api/store', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true
    }).catch(() => {});
  } catch {}
}

export function initWebVitalsRum() {
  if (initialized || typeof window === 'undefined') return;
  if (
    typeof navigator !== 'undefined' &&
    /(googlebot|google-inspectiontool|adsbot-google|googleother|bingbot|applebot)/i.test(navigator.userAgent || '')
  ) {
    return;
  }
  initialized = true;
  try {
    onLCP(sendRumMetric);
    onINP(sendRumMetric);
    onCLS(sendRumMetric);
    onFCP(sendRumMetric);
    onTTFB(sendRumMetric);
  } catch {}
}
