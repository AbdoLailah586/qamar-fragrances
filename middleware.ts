import { ipAddress, next } from '@vercel/functions';
import {
  PUBLIC_READ_STORE_METHODS,
  SHIELD_COOKIE_NAME,
  SHIELD_HEADER_NAME,
  buildShieldInterstitialHtml,
  checkEdgeMemoryRate,
  createChallengePayload,
  extractCookie,
  isBotOrLoadToolUa,
  isInAppBrowserUa,
  isSearchEngineCrawlerUa,
  isSocialOgPreviewCrawlerUa,
  isVerifiedGoodCrawlerUa,
  mintShieldCookieValue,
  resolveRuntimeEdgeSecret,
  verifyPowSolution,
  verifyShieldCookieValue
} from './lib/edgeShield.js';

export const config = {
  matcher: ['/((?!assets/|qamar-images/|pwa/|149e9513-|favicon\\.|sw\\.js$|manifest\\.webmanifest$|offline\\.html$).*)']
};

const SENSITIVE_PATH_RE =
  /(?:^\/(?:\.env|\.git|migrations|scripts|server|lib|tests|backups|data)(?:\/|$|\.)|\.(?:sql|env|bak|log|pem|key|map)$)/i;

async function getShieldSecret() {
  return resolveRuntimeEdgeSecret(typeof process !== 'undefined' ? process.env : {});
}

function getClientIp(request) {
  return (
    ipAddress(request) ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    'unknown'
  );
}

function jsonBlock(status, body, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders
    }
  });
}

function tooManyResponse(isApi, retryAfterSec) {
  if (isApi) {
    return jsonBlock(
      429,
      { error: 'تم تجاوز حد الطلبات المسموح به. انتظر لحظات ثم أعد المحاولة.', code: 'RATE_LIMITED' },
      { 'Retry-After': String(retryAfterSec) }
    );
  }
  return new Response('Too Many Requests — يرجى الانتظار قليلاً قبل إعادة تحميل الصفحة.', {
    status: 429,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'Retry-After': String(retryAfterSec)
    }
  });
}

function hasSameHostOriginOrReferer(request, url) {
  const targetHost = url.host.toLowerCase();
  for (const headerName of ['origin', 'referer']) {
    const raw = request.headers.get(headerName);
    if (!raw) continue;
    try {
      if (new URL(raw).host.toLowerCase() === targetHost) return true;
    } catch {}
  }
  return false;
}

function isSuspiciousApiClient(request, url, ua) {
  const acceptLang = request.headers.get('accept-language');
  const secFetchSite = request.headers.get('sec-fetch-site');
  const secFetchMode = request.headers.get('sec-fetch-mode');
  const sameHostRef = hasSameHostOriginOrReferer(request, url);
  const inAppBrowser = isInAppBrowserUa(ua);

  // Modern browsers send Sec-Fetch-* on same-origin fetch()
  if (secFetchSite || secFetchMode) {
    return !acceptLang && !sameHostRef && !inAppBrowser;
  }
  // iOS WKWebView (<16.4) & Facebook/Instagram in-app WebViews frequently omit Sec-Fetch-* headers
  if (inAppBrowser && (acceptLang || sameHostRef)) {
    return false;
  }
  // Classic browsers / WebViews sending both Accept-Language and same-host Referer/Origin
  if (acceptLang && sameHostRef) {
    return false;
  }
  return true;
}

export default async function middleware(request) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();
  const ua = request.headers.get('user-agent') || '';
  const ip = getClientIp(request);
  const secret = await getShieldSecret();

  // 0. Hard-block probes for sensitive dotfiles, migrations, scripts, or source maps
  if (SENSITIVE_PATH_RE.test(path)) {
    return new Response('Not Found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }

  // 1. Payment gateway webhooks, health checks, and authenticated cron/watchdog endpoints verify tokens inside handlers
  const isAuthenticatedStoreCron =
    path === '/api/store' &&
    (url.searchParams.get('cron') === 'jobs' || url.searchParams.get('cron') === 'watchdog-status') &&
    Boolean(request.headers.get('authorization'));
  if (path === '/api/payment-callback' || path === '/api/health' || path.startsWith('/api/cron/') || isAuthenticatedStoreCron) {
    return next();
  }

  // 2. Meta/Merchant feeds, sitemap, robots (rate-limited at Edge)
  if (
    path === '/sitemap.xml' ||
    path === '/robots.txt' ||
    path === '/meta-feed.csv' ||
    path === '/meta-feed.xml' ||
    path === '/google-merchant-feed.xml' ||
    path.startsWith('/api/meta-feed') ||
    path === '/api/sitemap'
  ) {
    const rate = checkEdgeMemoryRate(`feed:${ip}`, 30, 60_000);
    if (!rate.allowed) return tooManyResponse(true, rate.retryAfterSec);
    return next();
  }

  const isApi = path.startsWith('/api/');
  const isMediaGet = path === '/api/media' && (method === 'GET' || method === 'HEAD');
  const isStaticImage = path.startsWith('/qamar-images/') || path.startsWith('/pwa/');
  const isImage = isStaticImage || isMediaGet;
  if (isStaticImage && (method === 'GET' || method === 'HEAD')) {
    return next();
  }
  const cookieHeader = request.headers.get('cookie') || '';
  const shieldToken = request.headers.get(SHIELD_HEADER_NAME) || extractCookie(cookieHeader, SHIELD_COOKIE_NAME);

  // 3. Proof-of-Work challenge & verification endpoint handled purely at the Edge
  if (path === '/__qamar_shield') {
    if (isBotOrLoadToolUa(ua)) {
      return jsonBlock(403, { error: 'Blocked automated client', code: 'BOT_BLOCKED' });
    }
    if (method === 'GET') {
      const rate = checkEdgeMemoryRate(`pow_get:${ip}`, 20, 60_000);
      if (!rate.allowed) return tooManyResponse(true, rate.retryAfterSec);
      const challenge = await createChallengePayload(secret, ua);
      return jsonBlock(200, challenge);
    }
    if (method !== 'POST') return jsonBlock(405, { error: 'Method Not Allowed' });
    const rate = checkEdgeMemoryRate(`pow:${ip}`, 15, 60_000);
    if (!rate.allowed) return tooManyResponse(true, rate.retryAfterSec);
    let body = {};
    try {
      body = (await request.json()) || {};
    } catch {
      return jsonBlock(400, { error: 'Invalid challenge payload' });
    }
    const ok = await verifyPowSolution({
      seed: body?.seed,
      expiresAt: body?.expiresAt,
      sig: body?.sig,
      nonce: body?.nonce,
      ua,
      secret
    });
    if (!ok) {
      return jsonBlock(403, { error: 'Security verification failed', code: 'POW_INVALID' });
    }
    const token = await mintShieldCookieValue(secret, ua);
    const secureFlag = url.protocol === 'https:' ? '; Secure' : '';
    return new Response(JSON.stringify({ ok: true, token }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Set-Cookie': `${SHIELD_COOKIE_NAME}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=21600${secureFlag}`
      }
    });
  }

  // 4. Hard-block load testers (k6, Locust, JMeter, Artillery, etc.) and scrapers BEFORE cache & DB
  if (isBotOrLoadToolUa(ua)) {
    if (isApi) {
      return jsonBlock(403, { error: 'الوصول عبر الأدوات الآلية محظور.', code: 'AUTOMATED_TOOL_BLOCKED' });
    }
    return new Response('Access denied: automated scraping and load-testing tools are blocked.', {
      status: 403,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
    });
  }

  // 5. Verified search & social preview crawlers (Googlebot, Meta OG, WhatsApp crawler) allowed on public HTML/images ONLY
  const goodCrawler = isVerifiedGoodCrawlerUa(ua);
  if (goodCrawler) {
    const isSearchBot = isSearchEngineCrawlerUa(ua);
    const storeMethod = path === '/api/store' ? String(url.searchParams.get('method') || '') : '';
    const isAllowedPublicStoreGet =
      isSearchBot &&
      path === '/api/store' &&
      ['GET', 'HEAD'].includes(method) &&
      PUBLIC_READ_STORE_METHODS.has(storeMethod);

    if (
      isApi &&
      !path.startsWith('/api/og-product') &&
      !isMediaGet &&
      !isAllowedPublicStoreGet
    ) {
      return jsonBlock(403, { error: 'Restricted API endpoint' });
    }
    if (!['GET', 'HEAD'].includes(method)) {
      return new Response('Method Not Allowed', { status: 405 });
    }
    const botRate = checkEdgeMemoryRate(`goodbot:${isImage ? 'img:' : ''}${ip}`, isImage ? 2000 : 120, 60_000);
    if (!botRate.allowed) return tooManyResponse(false, botRate.retryAfterSec);
    if (
      (path.startsWith('/ar/product/') || path.startsWith('/en/product/') || path.startsWith('/product/')) &&
      isSocialOgPreviewCrawlerUa(ua)
    ) {
      const parts = url.pathname.split('/').filter(Boolean);
      const allIdx = parts.indexOf('all');
      if (allIdx !== -1 && parts[allIdx + 1]) {
        const ogUrl = new URL(url.toString());
        ogUrl.pathname = '/api/og-product';
        ogUrl.searchParams.set('id', decodeURIComponent(parts[allIdx + 1]));
        return Response.redirect(ogUrl, 307);
      }
    }
    return next();
  }

  // 6. Edge burst rate limits per route class
  let apiBurstTriggered = false;
  let pageBurstTriggered = false;

  if (path === '/api/send-otp' || path === '/api/verify-otp' || path === '/api/google-auth') {
    const authRate = checkEdgeMemoryRate(`edgeauth:${ip}`, 15, 60_000);
    if (!authRate.allowed) return tooManyResponse(true, authRate.retryAfterSec);
    if (authRate.count >= 6) apiBurstTriggered = true;
  } else if (path.startsWith('/api/store')) {
    const isPost = method === 'POST';
    const apiRate = checkEdgeMemoryRate(`edgeapi:${isPost ? 'w' : 'r'}:${ip}`, isPost ? 45 : 90, 60_000);
    if (!apiRate.allowed) return tooManyResponse(true, apiRate.retryAfterSec);
    if (apiRate.count >= (isPost ? 25 : 45)) apiBurstTriggered = true;
  } else if (isImage) {
    const imgRate = checkEdgeMemoryRate(`edgeimg:${ip}`, 1200, 60_000);
    if (!imgRate.allowed) return tooManyResponse(false, imgRate.retryAfterSec);
    return next();
  } else {
    const pageRate = checkEdgeMemoryRate(`edgepage:${ip}`, 90, 60_000);
    if (!pageRate.allowed) return tooManyResponse(false, pageRate.retryAfterSec);
    if (pageRate.count >= 35) pageBurstTriggered = true;
  }

  // 7. Conditional Edge Proof-of-Work Shield:
  // Normal shoppers (including Facebook/Instagram in-app browsers) open the storefront instantaneously (0ms LCP penalty!).
  // Challenge is enforced ONLY when abnormal burst pressure or suspicious non-browser API headers appear.
  const hasShield = shieldToken ? await verifyShieldCookieValue(shieldToken, secret, ua) : false;

  if (isApi && !path.startsWith('/api/og-product') && !isMediaGet) {
    if (!hasShield && (apiBurstTriggered || isSuspiciousApiClient(request, url, ua))) {
      return jsonBlock(403, {
        error: 'يرجى إتمام التحقق الأمني للمتصفح قبل متابعة الطلب.',
        code: 'SHIELD_CHALLENGE_REQUIRED'
      });
    }
    return next();
  }

  if (['GET', 'HEAD'].includes(method) && !hasShield && !isImage && pageBurstTriggered) {
    const accept = request.headers.get('accept') || '';
    if (accept.includes('text/html') || accept === '*/*' || !accept) {
      const challenge = await createChallengePayload(secret, ua);
      return new Response(buildShieldInterstitialHtml(challenge), {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store, no-cache, must-revalidate',
          'X-Robots-Tag': 'noindex'
        }
      });
    }
  }

  return next();
}
