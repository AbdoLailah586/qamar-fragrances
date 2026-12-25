export type ClientIncidentKind =
  | 'error_boundary'
  | 'js_error'
  | 'unhandled_rejection'
  | 'slow_page'
  | 'slow_lcp';

const MAX_REPORTS_PER_LOAD = 5;
const MAX_REALISTIC_TIMING_MS = 60_000;
const SLOW_PAGE_THRESHOLD_MS = 8_000;
const SLOW_LCP_THRESHOLD_MS = 6_000;
const SHIELD_STORAGE_KEY = '__qamar_shield_tok';

let initialized = false;
let reportCount = 0;
let pageWasHidden = false;
const reportedKeys = new Set<string>();

function sanitizeMessage(raw: unknown): string {
  const s = String(raw || '').slice(0, 400);
  // Strip emails, long digit runs (phones/cards/tokens), and Bearer strings
  return s
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]')
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [redacted]')
    .replace(/\b\d{8,}\b/g, '[redacted-num]')
    .trim();
}

function currentPath(): string {
  if (typeof window === 'undefined') return '/';
  return (window.location.pathname || '/').split('?')[0].split('#')[0].slice(0, 140) || '/';
}

function deviceType(): string {
  if (typeof window === 'undefined') return 'unknown';
  if (window.innerWidth < 768) return 'mobile';
  if (window.innerWidth < 1024) return 'tablet';
  return 'desktop';
}

function sendIncident(kind: ClientIncidentKind, message: string, durationMs?: number) {
  if (typeof window === 'undefined') return;
  if (reportCount >= MAX_REPORTS_PER_LOAD) return;

  const path = currentPath();
  const key = `${kind}:${path}`;
  if (reportedKeys.has(key)) return;

  if ((kind === 'slow_page' || kind === 'slow_lcp') && pageWasHidden) return;
  if (durationMs !== undefined && (!Number.isFinite(durationMs) || durationMs <= 0 || durationMs > MAX_REALISTIC_TIMING_MS)) {
    return;
  }

  reportedKeys.add(key);
  reportCount += 1;

  const body = JSON.stringify({
    method: 'reportClientIncident',
    args: [{
      kind,
      path,
      message: sanitizeMessage(message),
      durationMs: durationMs !== undefined ? Math.round(durationMs) : undefined,
      deviceType: deviceType(),
      pageWasHidden
    }]
  });

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const shieldTok = window.sessionStorage?.getItem(SHIELD_STORAGE_KEY) || '';
    if (shieldTok) headers['x-qamar-shield'] = shieldTok;
  } catch {}

  try {
    void fetch('/api/store', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body,
      keepalive: true
    }).catch(() => {});
  } catch {}
}

export function reportBoundaryCrash(error: Error | unknown, componentStack?: string) {
  const errMsg = error instanceof Error ? `${error.name}: ${error.message}` : String(error || 'Render crash');
  const stackHint = componentStack ? componentStack.trim().split('\n')[0]?.slice(0, 100) || '' : '';
  sendIncident('error_boundary', stackHint ? `${errMsg} | ${stackHint}` : errMsg);
}

export function initClientWatchdog() {
  if (initialized || typeof window === 'undefined') return;
  if (
    typeof navigator !== 'undefined' &&
    /(googlebot|google-inspectiontool|adsbot-google|googleother|bingbot|applebot)/i.test(navigator.userAgent || '')
  ) {
    return;
  }
  initialized = true;
  pageWasHidden = typeof document !== 'undefined' && document.visibilityState !== 'visible';

  try {
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') pageWasHidden = true;
      });
    }

    window.addEventListener('error', event => {
      const msg = event?.message || event?.error?.message || '';
      if (!msg || /ResizeObserver loop|Script error\.?$/i.test(msg)) return;
      sendIncident('js_error', msg);
    });

    window.addEventListener('unhandledrejection', event => {
      const reason = event?.reason;
      const msg = reason instanceof Error ? `${reason.name}: ${reason.message}` : String(reason || '');
      if (!msg || /AbortError|KPSDK|Failed to fetch/i.test(msg)) return;
      sendIncident('unhandled_rejection', msg);
    });

    window.addEventListener('load', () => {
      setTimeout(() => {
        try {
          if (pageWasHidden) return;
          const navEntries = performance.getEntriesByType?.('navigation') as PerformanceNavigationTiming[] | undefined;
          const nav = navEntries?.[0];
          const loadMs = nav ? nav.loadEventEnd - nav.startTime : 0;
          if (loadMs > SLOW_PAGE_THRESHOLD_MS && loadMs <= MAX_REALISTIC_TIMING_MS) {
            sendIncident('slow_page', `Slow page load (${Math.round(loadMs)}ms)`, loadMs);
          }
        } catch {}
      }, 2000);
    }, { once: true });

    if (typeof PerformanceObserver !== 'undefined') {
      const observer = new PerformanceObserver(list => {
        if (pageWasHidden) return;
        const entries = list.getEntries();
        const last = entries[entries.length - 1];
        const lcpMs = last?.startTime || 0;
        if (lcpMs > SLOW_LCP_THRESHOLD_MS && lcpMs <= MAX_REALISTIC_TIMING_MS) {
          sendIncident('slow_lcp', `Slow LCP (${Math.round(lcpMs)}ms)`, lcpMs);
        }
      });
      observer.observe({ type: 'largest-contentful-paint', buffered: true });
    }
  } catch {}
}
