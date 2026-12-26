import { neon } from '@neondatabase/serverless';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isSearchEngineCrawlerUa, isSocialOgPreviewCrawlerUa } from '../lib/edgeShield.js';
import { buildArabicTransliterationHint, buildRichProductSeoDescription } from '../src/utils/seoText.js';
import { resolveStoreMapsUrl } from '../src/utils/storeLocation.js';

const TEMPLATE_CACHE_TTL_MS = 10 * 60 * 1000;
const DB_CACHE_TTL_MS = 10 * 60 * 1000;
const DB_MISS_CACHE_TTL_MS = 60 * 1000;
const MAX_DB_CACHE_ENTRIES = 200;
const SITE_HTML_CDN_CACHE = 'public, s-maxage=600, stale-while-revalidate=1800';
const MISS_HTML_CDN_CACHE = 'public, s-maxage=60, stale-while-revalidate=120';
let cachedIndexTemplate = '';
let cachedIndexFetchedAt = 0;
const dbResponseCache = new Map();

function readDbCache(key) {
  const entry = dbResponseCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at >= entry.ttlMs) {
    dbResponseCache.delete(key);
    return null;
  }
  dbResponseCache.delete(key);
  dbResponseCache.set(key, entry);
  return entry.value;
}

function writeDbCache(key, value, ttlMs = DB_CACHE_TTL_MS) {
  if (dbResponseCache.has(key)) {
    dbResponseCache.delete(key);
  } else if (dbResponseCache.size >= MAX_DB_CACHE_ENTRIES) {
    const oldestKey = dbResponseCache.keys().next().value;
    if (oldestKey !== undefined) dbResponseCache.delete(oldestKey);
  }
  dbResponseCache.set(key, { at: Date.now(), ttlMs, value });
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonLd(obj) {
  return JSON.stringify(obj).replace(/</g, '\\u003c');
}

function decodeSafe(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function toFullUrl(baseUrl, pathOrUrl) {
  const s = String(pathOrUrl || '').trim();
  if (!s) return `${baseUrl}/pwa/icon-512.png`;
  return s.startsWith('http') ? s : `${baseUrl}${s.startsWith('/') ? '' : '/'}${s}`;
}

function resolveSafeBaseUrl(req) {
  const rawHost = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || 'qamar-fragrances.com')
    .split(',')[0]
    .trim();
  const host = /^[a-z0-9.-]+(:\d+)?$/i.test(rawHost) ? rawHost : 'qamar-fragrances.com';
  const protoHeader = String(req?.headers?.['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const proto = protoHeader === 'http' || protoHeader === 'https'
    ? protoHeader
    : /^(localhost|127\.0\.0\.1)(:|$)/i.test(host)
      ? 'http'
      : 'https';
  return `${proto}://${host}`;
}

const FALLBACK_SHELL_HTML = `<!doctype html>
<html lang="ar" dir="rtl">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5, viewport-fit=cover" />
    <title>قمر للعطور — عطور محاكاة فاخرة في مصر | Qamar Fragrances</title>
    <meta name="description" content="متجر قمر للعطور (Qamar Fragrances) — عطور محاكاة بجودة مطابقة للأوريجينال في مصر." />
    <meta property="og:site_name" content="قمر للعطور" />
    <meta name="robots" content="index, follow, max-image-preview:large" />
    <meta name="facebook-domain-verification" content="iwz1wcqabub8v34pz4gn4jqqfwb7pr" />
    <link rel="icon" href="/favicon.ico" sizes="48x48" />
    <link rel="icon" type="image/png" sizes="48x48" href="/pwa/favicon-48.png" />
    <link rel="icon" type="image/png" sizes="96x96" href="/pwa/favicon-96.png" />
    <link rel="icon" type="image/png" sizes="144x144" href="/pwa/favicon-144.png" />
    <link rel="icon" type="image/png" sizes="192x192" href="/pwa/favicon-192.png" />
    <link rel="apple-touch-icon" sizes="180x180" href="/pwa/apple-touch-icon.png" />
  </head>
  <body class="bg-[#FCFCFD] text-[#4f4335] antialiased">
    <div id="root"></div>
  </body>
</html>`;

async function loadIndexHtmlTemplate(baseUrl, deps) {
  if (typeof deps?.templateHtml === 'string' && deps.templateHtml.includes('<div id="root">')) {
    return { html: deps.templateHtml, fromRealTemplate: true };
  }
  const now = Date.now();
  if (cachedIndexTemplate && now - cachedIndexFetchedAt < TEMPLATE_CACHE_TTL_MS) {
    return { html: cachedIndexTemplate, fromRealTemplate: true };
  }
  try {
    const distPath = resolve(process.cwd(), 'dist', 'index.html');
    if (existsSync(distPath)) {
      const diskHtml = readFileSync(distPath, 'utf8');
      if (diskHtml.includes('<div id="root">') && diskHtml.includes('/assets/')) {
        cachedIndexTemplate = diskHtml;
        cachedIndexFetchedAt = now;
        return { html: diskHtml, fromRealTemplate: true };
      }
    }
  } catch {}

  if (typeof fetch === 'function' && !deps?.skipTemplateFetch) {
    try {
      const res = await fetch(`${baseUrl}/index.html`, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; QamarSSR/1.0)',
          Accept: 'text/html'
        },
        signal: AbortSignal.timeout(3000)
      });
      if (res.ok) {
        const html = await res.text();
        if (html.includes('<div id="root">')) {
          cachedIndexTemplate = html;
          cachedIndexFetchedAt = now;
          return { html, fromRealTemplate: true };
        }
      }
    } catch {}
  }
  return { html: FALLBACK_SHELL_HTML, fromRealTemplate: false };
}

function upsertHeadTag(html, regex, replacement) {
  if (regex.test(html)) {
    return html.replace(regex, replacement);
  }
  if (!replacement) return html;
  return html.replace(/<\/head>/i, `    ${replacement}\n  </head>`);
}

function stripHeadTag(html, regex) {
  return html.replace(regex, '');
}

function resolveSiteOgImage(baseUrl, settings, preferredImg = '') {
  const custom = String(preferredImg || '').trim();
  if (custom) return toFullUrl(baseUrl, custom);
  const logo = String(settings?.logo_url || '').trim();
  if (logo && !logo.endsWith('626c06f2fe557fd9.webp')) {
    return toFullUrl(baseUrl, logo);
  }
  return `${baseUrl}/pwa/icon-512.png`;
}

function buildProductSeoData(baseUrl, product, settings, approvedReviews, requestedSize = '', notesEntry = null) {
  const imgs = (Array.isArray(product.images) && product.images.length
    ? product.images
    : ['/pwa/icon-512.png']
  )
    .slice(0, 6)
    .map(src => toFullUrl(baseUrl, src));
  const canonicalUrl = `${baseUrl}/ar/product/all/${encodeURIComponent(product.handle || product.id)}`;
  const variants = Array.isArray(product.variants) ? product.variants : [];
  const prices = variants.map(v => Number(v?.price)).filter(n => Number.isFinite(n) && n > 0);
  const lowPrice = prices.length ? Math.min(...prices) : Number(product.price || 0);
  const highPrice = prices.length ? Math.max(...prices) : Number(product.price || 0);
  const normalizedReqSize = String(requestedSize || '').trim().toLowerCase();
  const matchedVariant = normalizedReqSize
    ? variants.find(v => {
        const lbl = String(v?.label || v?.size || '').trim().toLowerCase();
        const vid = String(v?.id || '').trim().toLowerCase();
        return (lbl && lbl === normalizedReqSize) || (vid && vid === normalizedReqSize);
      }) || null
    : null;
  const matchedLabel = matchedVariant ? String(matchedVariant.label || matchedVariant.size || requestedSize).trim() : '';
  const selectedPrice = matchedVariant && Number(matchedVariant.price) > 0 ? Number(matchedVariant.price) : lowPrice;
  const offerUrl = matchedLabel ? `${canonicalUrl}?size=${encodeURIComponent(matchedLabel)}` : canonicalUrl;
  const inStock = Number(product.stock_quantity ?? product.stock ?? 1) > 0;
  const storeName = settings?.store_name_ar || 'قمر للعطور';
  const specsObj = product.specs && typeof product.specs === 'object' ? product.specs : {};
  const details = specsObj.__product_data && typeof specsObj.__product_data === 'object' ? specsObj.__product_data : {};
  const sizeLabels = variants.map(v => String(v?.label || '').trim()).filter(Boolean);
  const fullDesc = buildRichProductSeoDescription(product, notesEntry, storeName);
  const desc = fullDesc.slice(0, 260);
  const arabicHint = buildArabicTransliterationHint(product);
  const altNames = [
    product.name_en && product.name_en !== product.name_ar ? product.name_en : '',
    arabicHint ? `عطر ${arabicHint}` : ''
  ].filter(Boolean);

  const productSchema = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name_ar,
    alternateName: altNames.length === 1 ? altNames[0] : altNames.length > 1 ? altNames : undefined,
    url: canonicalUrl,
    mainEntityOfPage: canonicalUrl,
    description: desc,
    productID: product.id,
    sku: details.sku || product.id,
    image: imgs,
    brand: { '@type': 'Brand', name: product.brand || 'Qamar Fragrances' },
    category: product.category,
    offers:
      !matchedLabel && prices.length > 1 && lowPrice !== highPrice
        ? {
            '@type': 'AggregateOffer',
            url: canonicalUrl,
            priceCurrency: 'EGP',
            lowPrice,
            highPrice,
            offerCount: prices.length,
            availability: inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
            seller: { '@type': 'Organization', name: storeName }
          }
        : {
            '@type': 'Offer',
            url: offerUrl,
            priceCurrency: 'EGP',
            price: selectedPrice,
            availability: inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
            seller: { '@type': 'Organization', name: storeName }
          }
  };

  if (Array.isArray(approvedReviews) && approvedReviews.length > 0) {
    const valid = approvedReviews.filter(r => Number(r?.rating) >= 1 && Number(r?.rating) <= 5);
    if (valid.length > 0) {
      const avg = valid.reduce((sum, r) => sum + Number(r.rating), 0) / valid.length;
      productSchema.aggregateRating = {
        '@type': 'AggregateRating',
        ratingValue: Number(avg.toFixed(1)),
        reviewCount: valid.length
      };
    }
  }

  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'الرئيسية', item: `${baseUrl}/ar` },
      { '@type': 'ListItem', position: 2, name: 'المتجر', item: `${baseUrl}/ar/shop` },
      { '@type': 'ListItem', position: 3, name: product.name_ar, item: canonicalUrl }
    ]
  };

  return {
    imgs,
    canonicalUrl,
    offerUrl,
    lowPrice,
    highPrice,
    selectedPrice,
    matchedLabel,
    sizeLabels,
    inStock,
    desc,
    fullDesc,
    arabicHint,
    notesEntry,
    storeName,
    schemas: [productSchema, breadcrumbSchema]
  };
}

function buildSiteSeoData({ baseUrl, route, category, collection, products, collections, settings, page = 1, totalProducts = 0 }) {
  const storeName = settings?.store_name_ar || 'قمر للعطور';
  const storeMapsUrl = resolveStoreMapsUrl(settings);
  let canonicalUrl = `${baseUrl}/`;
  let pageTitle = `${storeName} — عطور محاكاة فاخرة في مصر | Qamar Fragrances`;
  let desc =
    settings?.tagline_ar ||
    'متجر قمر للعطور (Qamar Fragrances) — عطور محاكاة بجودة مطابقة للأوريجينال، عطور نيش وزيوت عطرية وفواحات بأعلى ثبات وفوحان وتوصيل لجميع محافظات مصر.';
  let heading = settings?.hero_heading || `${storeName} — عطور محاكاة فاخرة في مصر`;
  let ogImage = resolveSiteOgImage(baseUrl, settings);

  if (category && collection) {
    canonicalUrl = `${baseUrl}/ar/product/${encodeURIComponent(collection.handle)}`;
    pageTitle = `${collection.title} | ${storeName}`;
    desc =
      String(collection.short_description || '').trim() ||
      `تصفح تشكيلة ${collection.title} من ${storeName} (Qamar Fragrances) بأحجام 5ml و10ml و30ml و50ml و100ml وتوصيل لجميع محافظات مصر.`;
    heading = collection.title;
    if (collection.image) ogImage = toFullUrl(baseUrl, collection.image);
  } else if (route === 'shop') {
    canonicalUrl = page > 1 ? `${baseUrl}/ar/shop?page=${page}` : `${baseUrl}/ar/shop`;
    pageTitle = `${page > 1 ? `جميع العطور — صفحة ${page}` : 'جميع العطور والمنتجات'} | ${storeName}`;
    desc = `تصفح جميع عطور ${storeName} (Qamar Fragrances) — عطور رجالية ونسائية ونيش وبخور وفواحات بأعلى جودة وثبات في مصر.`;
    heading = page > 1 ? `جميع العطور والمنتجات — صفحة ${page}` : 'جميع العطور والمنتجات';
  } else if (route === 'categories') {
    canonicalUrl = `${baseUrl}/ar/categories`;
    pageTitle = `أقسام العطور | ${storeName}`;
    desc = `استكشف أقسام ${storeName} (Qamar Fragrances): عطور رجالي ديزاينر، عطور نسائي، عطور نيش وعربية، مسك خام وفواحات.`;
    heading = 'أقسام قمر للعطور';
  } else if (category) {
    canonicalUrl = `${baseUrl}/ar/product/${encodeURIComponent(category)}`;
    pageTitle = `${category.replace(/-/g, ' ')} | ${storeName}`;
    heading = category.replace(/-/g, ' ');
  }

  const storeSchema = {
    '@context': 'https://schema.org',
    '@type': 'Store',
    name: storeName,
    alternateName: ['Qamar Fragrances', 'قمر للعطور - Qamar Fragrances'],
    url: `${baseUrl}/`,
    logo: `${baseUrl}/pwa/icon-512.png`,
    image: ogImage,
    description: desc,
    telephone: settings?.phone || '+201003732029',
    email: settings?.email || 'qamaraboalnaga@gmail.com',
    hasMap: storeMapsUrl,
    currenciesAccepted: 'EGP',
    priceRange: '$$',
    openingHours: 'Mo-Su 00:00-23:59',
    openingHoursSpecification: [
      {
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
        opens: '00:00',
        closes: '23:59'
      }
    ],
    areaServed: { '@type': 'Country', name: 'Egypt' },
    address: {
      '@type': 'PostalAddress',
      streetAddress: settings?.address_ar || 'شارع الإمام محمد عبده - المنصورة',
      addressLocality: 'المنصورة',
      addressRegion: 'الدقهلية',
      addressCountry: 'EG'
    }
  };

  const websiteSchema = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: storeName,
    alternateName: ['Qamar Fragrances'],
    url: `${baseUrl}/`,
    potentialAction: {
      '@type': 'SearchAction',
      target: `${baseUrl}/ar/shop?q={search_term_string}`,
      'query-input': 'required name=search_term_string'
    }
  };

  const listItems = (products || []).slice(0, 24).map((p, idx) => ({
    '@type': 'ListItem',
    position: idx + 1,
    url: `${baseUrl}/ar/product/all/${encodeURIComponent(p.handle || p.id)}`,
    name: p.name_ar,
    image: toFullUrl(baseUrl, Array.isArray(p.images) && p.images[0] ? p.images[0] : '/pwa/icon-512.png')
  }));

  const itemListSchema = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: heading,
    numberOfItems: listItems.length,
    itemListElement: listItems
  };

  const isDefaultPngLogo = ogImage.endsWith('/pwa/icon-512.png');

  return {
    storeName,
    canonicalUrl,
    pageTitle,
    desc: desc.slice(0, 260),
    heading,
    ogImage,
    isDefaultPngLogo,
    route,
    page,
    totalPages: totalProducts > 0 ? Math.max(1, Math.ceil(totalProducts / 24)) : 1,
    schemas: [storeSchema, websiteSchema, itemListSchema],
    collections: collections || [],
    products: products || []
  };
}

function renderSiteSsrHtml(baseHtml, baseUrl, siteData, settings) {
  let html = baseHtml;
  html = upsertHeadTag(html, /<title>[\s\S]*?<\/title>/i, `<title>${esc(siteData.pageTitle)}</title>`);
  html = upsertHeadTag(html, /<meta\s+name="description"[^>]*>/i, `<meta name="description" content="${esc(siteData.desc)}" />`);
  html = upsertHeadTag(html, /<link\s+rel="canonical"[^>]*>/i, `<link rel="canonical" href="${esc(siteData.canonicalUrl)}" />`);
  html = upsertHeadTag(html, /<meta\s+property="og:type"[^>]*>/i, `<meta property="og:type" content="website" />`);
  html = upsertHeadTag(html, /<meta\s+property="og:site_name"[^>]*>/i, `<meta property="og:site_name" content="${esc(siteData.storeName)}" />`);
  html = upsertHeadTag(html, /<meta\s+property="og:title"[^>]*>/i, `<meta property="og:title" content="${esc(siteData.pageTitle)}" />`);
  html = upsertHeadTag(html, /<meta\s+property="og:description"[^>]*>/i, `<meta property="og:description" content="${esc(siteData.desc)}" />`);
  html = upsertHeadTag(html, /<meta\s+property="og:url"[^>]*>/i, `<meta property="og:url" content="${esc(siteData.canonicalUrl)}" />`);
  html = upsertHeadTag(html, /<meta\s+property="og:image"[^>]*>/i, `<meta property="og:image" content="${esc(siteData.ogImage)}" />`);
  html = upsertHeadTag(html, /<meta\s+property="og:image:secure_url"[^>]*>/i, `<meta property="og:image:secure_url" content="${esc(siteData.ogImage)}" />`);
  html = upsertHeadTag(html, /<meta\s+property="og:image:alt"[^>]*>/i, `<meta property="og:image:alt" content="${esc(siteData.pageTitle)}" />`);
  if (!siteData.isDefaultPngLogo) {
    html = stripHeadTag(html, /<meta\s+property="og:image:(?:width|height|type)"[^>]*>\s*/gi);
  }
  html = upsertHeadTag(html, /<meta\s+name="twitter:title"[^>]*>/i, `<meta name="twitter:title" content="${esc(siteData.pageTitle)}" />`);
  html = upsertHeadTag(html, /<meta\s+name="twitter:description"[^>]*>/i, `<meta name="twitter:description" content="${esc(siteData.desc)}" />`);
  html = upsertHeadTag(html, /<meta\s+name="twitter:image"[^>]*>/i, `<meta name="twitter:image" content="${esc(siteData.ogImage)}" />`);
  if (settings?.gsc_verification_token) {
    html = upsertHeadTag(
      html,
      /<meta\s+name="google-site-verification"[^>]*>/i,
      `<meta name="google-site-verification" content="${esc(settings.gsc_verification_token)}" />`
    );
  }
  html = upsertHeadTag(
    html,
    /<script\s+id="qamar-dynamic-jsonld"[^>]*>[\s\S]*?<\/script>/i,
    `<script id="qamar-dynamic-jsonld" type="application/ld+json">${safeJsonLd(siteData.schemas)}</script>`
  );

  const navCollectionsHtml = siteData.collections
    .map(
      c =>
        `<a href="/ar/product/${encodeURIComponent(c.handle)}" style="display:inline-block;padding:6px 12px;border:1px solid #e5e7eb;border-radius:999px;color:#252a31;text-decoration:none;font-size:13px;">${esc(c.title)}</a>`
    )
    .join(' ');

  const productsHtml = siteData.products
    .map(p => {
      const href = `/ar/product/all/${encodeURIComponent(p.handle || p.id)}`;
      const imgUrl = toFullUrl(baseUrl, Array.isArray(p.images) && p.images[0] ? p.images[0] : '/pwa/icon-512.png');
      const alt = `${p.name_ar}${p.name_en && p.name_en !== p.name_ar ? ` — ${p.name_en}` : ''}${p.brand ? ` — ${p.brand}` : ''} | قمر للعطور Qamar Fragrances`;
      return `<article style="border:1px solid #f1f5f9;border-radius:14px;padding:10px;background:#fff;"><a href="${href}" style="text-decoration:none;color:#252a31;display:block;"><img src="${esc(imgUrl)}" alt="${esc(alt)}" width="400" height="400" style="width:100%;height:auto;aspect-ratio:1/1;object-fit:cover;border-radius:10px;" /><h2 style="font-size:14px;font-weight:700;margin:8px 0 4px;">${esc(p.name_ar)}</h2><p style="font-size:13px;font-weight:800;color:#b45309;margin:0;">${Number(p.price || 0)} ج.م.</p></a></article>`;
    })
    .join('');

  const paginationHtml =
    siteData.route === 'shop' && siteData.totalPages > 1
      ? `<nav aria-label="صفحات المتجر" style="margin-top:20px;display:flex;flex-wrap:wrap;gap:6px;">${Array.from({ length: siteData.totalPages }, (_, i) => i + 1)
          .map(
            pNum =>
              `<a href="${pNum > 1 ? `/ar/shop?page=${pNum}` : '/ar/shop'}" style="padding:6px 10px;border:1px solid #e5e7eb;border-radius:8px;text-decoration:none;color:${pNum === siteData.page ? '#b45309' : '#252a31'};font-weight:700;font-size:12px;">${pNum}</a>`
          )
          .join('')}</nav>`
      : '';

  const contactSnippet = [settings?.address_ar, settings?.phone, settings?.email].filter(Boolean).map(esc).join(' • ');
  const ssrRootHtml = `<div id="root"><header style="max-width:1320px;margin:0 auto;padding:16px 24px;display:flex;flex-wrap:wrap;gap:14px;align-items:center;border-bottom:1px solid #f1f5f9;"><a href="/" style="display:inline-flex;align-items:center;gap:8px;font-weight:800;color:#252a31;text-decoration:none;"><img src="${esc(baseUrl)}/pwa/icon-512.png" alt="قمر للعطور | Qamar Fragrances" width="44" height="44" style="width:44px;height:44px;object-fit:contain;" /><span>${esc(siteData.storeName)} | Qamar Fragrances</span></a><a href="/ar/shop" style="color:#b45309;text-decoration:none;font-weight:700;">المتجر</a><a href="/ar/categories" style="color:#252a31;text-decoration:none;font-weight:600;">الأقسام</a></header><main dir="rtl" style="max-width:1320px;margin:0 auto;padding:24px 16px;font-family:sans-serif;color:#252a31;"><h1 style="font-size:26px;font-weight:800;margin:0 0 8px;">${esc(siteData.heading)}</h1><p style="color:#4b5563;line-height:1.7;margin:0 0 18px;">${esc(siteData.desc)}</p>${navCollectionsHtml ? `<nav style="display:flex;flex-wrap:wrap;gap:8px;margin:0 0 22px;">${navCollectionsHtml}</nav>` : ''}${productsHtml ? `<section style="display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:16px;">${productsHtml}</section>` : ''}${paginationHtml}</main><footer style="max-width:1320px;margin:24px auto 0;padding:16px 24px;border-top:1px solid #f1f5f9;font-size:12px;color:#6b7280;display:flex;flex-wrap:wrap;gap:12px;justify-content:center;"><a href="/ar/contact-us">تواصل معنا</a><a href="/ar/terms">شروط الاستخدام</a><a href="/ar/privacy">سياسة الخصوصية</a><a href="/ar/refund">الاستبدال والاسترجاع</a><a href="/ar/shipping">الشحن والتوصيل</a>${contactSnippet ? `<span>${contactSnippet}</span>` : ''}</footer></div>`;

  return html.replace(/<div\s+id="root"\s*><\/div>/i, ssrRootHtml);
}

export default async function handler(req, res, deps) {
  const rawId = decodeSafe(req?.query?.id || '');
  const rawCategory = decodeSafe(req?.query?.category || '');
  const rawRoute = String(req?.query?.route || '').trim().toLowerCase();
  const baseUrl = resolveSafeBaseUrl(req);
  const ua = String(req?.headers?.['user-agent'] || '');
  const rawMode = String(req?.query?.mode || '').trim().toLowerCase();
  const requestedSize = String(req?.query?.size || '').trim();
  const isSearchCrawler = isSearchEngineCrawlerUa(ua);
  const isPureSocialPreview = isSocialOgPreviewCrawlerUa(ua) && !isSearchCrawler;

  const isLegacyCategoryProduct =
    Boolean(rawId && rawCategory && rawCategory.toLowerCase() !== 'all') &&
    (rawMode === 'legacy' || !rawRoute);

  if (isLegacyCategoryProduct) {
    let foundProduct = deps?.product || null;
    let foundCol = deps?.collection || null;
    if (!foundProduct && process.env.DATABASE_URL) {
      try {
        const sql = neon(process.env.DATABASE_URL);
        const [pRows, cRows] = await Promise.all([
          sql`
            SELECT id, handle FROM products
            WHERE (id = ${rawId} OR handle = ${rawId} OR lower(handle) = lower(${rawId}) OR lower(name_ar) = lower(${rawId}))
              AND is_active = true
            LIMIT 1
          `,
          sql`
            SELECT handle FROM collections
            WHERE (handle = ${rawCategory} OR lower(handle) = lower(${rawCategory}))
              AND is_visible = true
            LIMIT 1
          `.catch(() => [])
        ]);
        foundProduct = pRows?.[0] || null;
        foundCol = cRows?.[0] || null;
      } catch {}
    }

    if (foundProduct) {
      const targetUrl = `${baseUrl}/ar/product/all/${encodeURIComponent(foundProduct.handle || foundProduct.id)}`;
      res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
      res.setHeader('Location', targetUrl);
      return res.status(301).end();
    }
    if (foundCol) {
      const colUrl = `${baseUrl}/ar/product/${encodeURIComponent(foundCol.handle)}`;
      res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
      res.setHeader('Location', colUrl);
      return res.status(301).end();
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, max-age=0, must-revalidate');
    return res
      .status(404)
      .send('<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>المنتج غير موجود | قمر للعطور</title></head><body><h1>المنتج غير موجود</h1><p><a href="/ar/shop">العودة إلى المتجر</a></p></body></html>');
  }

  const isSiteRequest =
    rawMode === 'site' ||
    Boolean(rawRoute) ||
    Boolean(!rawId && rawCategory && rawCategory.toLowerCase() !== 'all');

  if (isSiteRequest) {
    let settings = deps?.settings || {};
    let collections = Array.isArray(deps?.collections) ? deps.collections : [];
    let products = Array.isArray(deps?.products) ? deps.products : [];
    let matchedCol = deps?.collection || null;
    const rawPage = Number(req?.query?.page || 1);
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
    let totalProducts = products.length;

    if ((deps?.sql || process.env.DATABASE_URL) && (!deps?.products || !deps?.collections)) {
      const siteCacheKey = `site:${rawRoute || ''}:${String(rawCategory || '').toLowerCase()}:${page}`;
      const useSiteCache = !deps?.sql || Boolean(deps?.cacheDbReads);
      const cachedSite = useSiteCache ? readDbCache(siteCacheKey) : null;
      if (cachedSite) {
        settings = cachedSite.settings;
        collections = cachedSite.collections;
        products = cachedSite.products;
        matchedCol = cachedSite.matchedCol;
        totalProducts = cachedSite.totalProducts;
      } else {
        try {
          const sql = deps?.sql || neon(process.env.DATABASE_URL);
          const [sRows, cRows] = await Promise.all([
            sql`SELECT settings->>'store_name_ar' AS store_name_ar, settings->>'tagline_ar' AS tagline_ar, settings->>'hero_heading' AS hero_heading, settings->>'logo_url' AS logo_url, settings->>'gsc_verification_token' AS gsc_verification_token, settings->>'email' AS email, settings->>'phone' AS phone, settings->>'address_ar' AS address_ar, settings->>'store_maps_url' AS store_maps_url FROM store_settings WHERE id = 'main' LIMIT 1`.catch(
              () => []
            ),
            sql`SELECT handle, title, short_description, image FROM collections WHERE is_visible = true ORDER BY sort_order ASC`.catch(
              () => []
            )
          ]);
          settings = sRows?.[0] || settings;
          collections = cRows || [];
          if (rawCategory) {
            matchedCol =
              collections.find(c => String(c.handle || '').toLowerCase() === rawCategory.toLowerCase()) || null;
          }
          const catFilter = matchedCol?.handle || rawCategory;
          if (catFilter) {
            products = await sql`
              SELECT id, handle, name_ar, name_en, brand, category, price, images
              FROM products
              WHERE is_active = true AND (category = ${catFilter} OR categories ? ${catFilter})
              ORDER BY shop_order ASC, created_at DESC
              LIMIT 48
            `.catch(() => []);
            totalProducts = products.length;
          } else if (rawRoute === 'home') {
            products = await sql`
              SELECT id, handle, name_ar, name_en, brand, category, price, images
              FROM products
              WHERE is_active = true
              ORDER BY is_featured DESC, featured_order ASC NULLS LAST, shop_order ASC
              LIMIT 12
            `.catch(() => []);
            totalProducts = products.length;
          } else {
            const offset = (page - 1) * 24;
            const [pRows, cntRows] = await Promise.all([
              sql`
                SELECT id, handle, name_ar, name_en, brand, category, price, images
                FROM products
                WHERE is_active = true
                ORDER BY shop_order ASC, created_at DESC
                LIMIT 24 OFFSET ${offset}
              `.catch(() => []),
              sql`SELECT COUNT(*)::int AS total FROM products WHERE is_active = true`.catch(() => [])
            ]);
            products = pRows || [];
            totalProducts = Number(cntRows?.[0]?.total || products.length);
          }
          if (useSiteCache && (collections.length > 0 || products.length > 0)) {
            writeDbCache(siteCacheKey, { settings, collections, products, matchedCol, totalProducts });
          }
        } catch {}
      }
    }

    const siteData = buildSiteSeoData({
      baseUrl,
      route: rawRoute || (rawCategory ? 'collection' : 'home'),
      category: rawCategory,
      collection: matchedCol,
      products,
      collections,
      settings,
      page,
      totalProducts
    });

    res.setHeader('Content-Type', 'text/html; charset=utf-8');

    if (rawMode === 'og' || isPureSocialPreview) {
      res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
      return res.status(200).send(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="facebook-domain-verification" content="iwz1wcqabub8v34pz4gn4jqqfwb7pr" />
  <title>${esc(siteData.pageTitle)}</title>
  <link rel="canonical" href="${esc(siteData.canonicalUrl)}" />
  <meta name="description" content="${esc(siteData.desc)}" />
  <meta property="og:type" content="website" />
  <meta property="og:locale" content="ar_EG" />
  <meta property="og:site_name" content="${esc(siteData.storeName)}" />
  <meta property="og:title" content="${esc(siteData.pageTitle)}" />
  <meta property="og:description" content="${esc(siteData.desc)}" />
  <meta property="og:url" content="${esc(siteData.canonicalUrl)}" />
  <meta property="og:image" content="${esc(siteData.ogImage)}" />
  <meta property="og:image:secure_url" content="${esc(siteData.ogImage)}" />
  ${siteData.isDefaultPngLogo ? '<meta property="og:image:type" content="image/png" />\n  <meta property="og:image:width" content="512" />\n  <meta property="og:image:height" content="512" />' : ''}
  <meta property="og:image:alt" content="${esc(siteData.pageTitle)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(siteData.pageTitle)}" />
  <meta name="twitter:description" content="${esc(siteData.desc)}" />
  <meta name="twitter:image" content="${esc(siteData.ogImage)}" />
  <script id="qamar-dynamic-jsonld" type="application/ld+json">${safeJsonLd(siteData.schemas)}</script>
</head>
<body style="font-family:sans-serif;text-align:center;padding:32px;direction:rtl;">
  <img src="${esc(siteData.ogImage)}" alt="${esc(siteData.pageTitle)}" style="max-width:320px;border-radius:16px;" />
  <h1>${esc(siteData.heading)}</h1>
  <p>${esc(siteData.desc)}</p>
  <a href="${esc(siteData.canonicalUrl)}" style="display:inline-block;margin-top:16px;padding:12px 24px;background:#fe9931;color:#fff;text-decoration:none;border-radius:999px;font-weight:bold;">تصفح متجر قمر للعطور</a>
</body>
</html>`);
    }

    const { html: baseHtml } = await loadIndexHtmlTemplate(baseUrl, deps);
    const html = renderSiteSsrHtml(baseHtml, baseUrl, siteData, settings);
    res.setHeader('Cache-Control', 'no-cache, max-age=0, must-revalidate');
    res.setHeader('Vercel-CDN-Cache-Control', SITE_HTML_CDN_CACHE);
    return res.status(200).send(html);
  }

  const id = rawId;
  const useSsrAppShell =
    !isPureSocialPreview &&
    rawMode !== 'og' &&
    (rawMode === 'ssr' || typeof deps?.templateHtml === 'string');

  let product = deps?.product || null;
  let approvedReviews = Array.isArray(deps?.approvedReviews) ? deps.approvedReviews : [];
  let notesEntry = deps?.notesEntry || null;
  let settings = deps?.settings || {};

  if (!product && id && (deps?.sql || process.env.DATABASE_URL)) {
    const productCacheKey = `prod:${useSsrAppShell ? 'ssr' : 'og'}:${id.toLowerCase()}`;
    const useCache = !deps?.sql || Boolean(deps?.cacheDbReads);
    const cachedProduct = useCache ? readDbCache(productCacheKey) : null;
    if (cachedProduct) {
      product = cachedProduct.product;
      settings = cachedProduct.settings;
      approvedReviews = cachedProduct.approvedReviews;
      notesEntry = cachedProduct.notesEntry;
    } else {
      try {
        const sql = deps?.sql || neon(process.env.DATABASE_URL);
        const [pRows, sRows] = await Promise.all([
          sql`
            SELECT id, handle, name_ar, name_en, brand, category, gender, concentration, scent_family, notes_top, notes_heart, notes_base, price, stock_quantity, images, variants, specs
            FROM products
            WHERE (id = ${id} OR handle = ${id} OR lower(handle) = lower(${id}) OR lower(name_ar) = lower(${id}))
              AND is_active = true
            LIMIT 1
          `,
          sql`SELECT settings->>'store_name_ar' AS store_name_ar, settings->>'gsc_verification_token' AS gsc_verification_token, settings->>'email' AS email, settings->>'phone' AS phone, settings->>'address_ar' AS address_ar, settings->>'store_maps_url' AS store_maps_url FROM store_settings WHERE id = 'main' LIMIT 1`.catch(
            () => []
          )
        ]);
        product = pRows?.[0] || null;
        settings = sRows?.[0] || {};
        if (product?.id && useSsrAppShell) {
          const [revRows, noteRows] = await Promise.all([
            sql`
              SELECT rating FROM product_reviews
              WHERE product_id = ${product.id} AND status = 'approved'
              LIMIT 200
            `.catch(() => []),
            sql`
              SELECT scent_family, inspired_by, concentration, top_notes, heart_notes, base_notes, longevity_hours, sillage, season
              FROM fragrance_notes
              WHERE product_id = ${product.id}
              LIMIT 1
            `.catch(() => [])
          ]);
          approvedReviews = revRows || [];
          notesEntry = noteRows?.[0] || null;
        }
        if (useCache) {
          writeDbCache(
            productCacheKey,
            { product, settings, approvedReviews, notesEntry },
            product ? DB_CACHE_TTL_MS : DB_MISS_CACHE_TTL_MS
          );
        }
      } catch {}
    }
  }

  res.setHeader('Content-Type', 'text/html; charset=utf-8');

  if (!useSsrAppShell) {
    const seo = product ? buildProductSeoData(baseUrl, product, settings, approvedReviews, requestedSize, notesEntry) : null;
    const arSuffix = seo?.arabicHint && !/[\u0600-\u06FF]/.test(String(product?.name_ar || '')) ? ` (${seo.arabicHint})` : '';
    const title = product ? `${product.name_ar}${arSuffix} | ${settings?.store_name_ar || 'قمر للعطور'}` : `${settings?.store_name_ar || 'قمر للعطور'} — عطور محاكاة فاخرة في مصر`;
    const desc = seo ? seo.desc : 'نؤمن أن العطر ليس مجرد رائحة، بل أثر يدوم مع كل حضور.';
    const firstImg = seo ? seo.imgs[0] : `${baseUrl}/pwa/icon-512.png`;
    const canonicalUrl = seo ? seo.canonicalUrl : `${baseUrl}/`;

    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    return res.status(200).send(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="facebook-domain-verification" content="iwz1wcqabub8v34pz4gn4jqqfwb7pr" />
  <title>${esc(title)}</title>
  <link rel="canonical" href="${esc(canonicalUrl)}" />
  <meta name="description" content="${esc(desc)}" />
  <meta property="og:type" content="${product ? 'product' : 'website'}" />
  <meta property="og:site_name" content="${esc(settings?.store_name_ar || 'قمر للعطور')}" />
  <meta property="og:locale" content="ar_EG" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(desc)}" />
  <meta property="og:url" content="${esc(seo ? seo.offerUrl : canonicalUrl)}" />
  <meta property="og:image" content="${esc(firstImg)}" />
  <meta property="og:image:secure_url" content="${esc(firstImg)}" />
  <meta property="og:image:alt" content="${esc(title)}" />
  ${product && seo ? `<meta property="product:brand" content="${esc(product.brand || 'Qamar Fragrances')}" />
  <meta property="product:availability" content="${seo.inStock ? 'in stock' : 'out of stock'}" />
  <meta property="product:condition" content="new" />
  <meta property="product:price:amount" content="${seo.selectedPrice}" />
  <meta property="product:price:currency" content="EGP" />
  <meta property="product:retailer_item_id" content="${esc(product.id)}" />` : ''}
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(title)}" />
  <meta name="twitter:description" content="${esc(desc)}" />
  <meta name="twitter:image" content="${esc(firstImg)}" />
  ${seo ? `<script id="qamar-dynamic-jsonld" type="application/ld+json">${safeJsonLd(seo.schemas[0])}</script>` : ''}
</head>
<body style="font-family:sans-serif;text-align:center;padding:32px;direction:rtl;">
  <img src="${esc(firstImg)}" alt="${esc(title)}" style="max-width:320px;border-radius:16px;" />
  <h1>${esc(title)}</h1>
  <p>${esc(desc)}</p>
  <a href="${esc(canonicalUrl)}" style="display:inline-block;margin-top:16px;padding:12px 24px;background:#fe9931;color:#fff;text-decoration:none;border-radius:999px;font-weight:bold;">تصفح العطر في المتجر</a>
</body>
</html>`);
  }

  const { html: baseHtml } = await loadIndexHtmlTemplate(baseUrl, deps);
  if (!product) {
    res.setHeader('Cache-Control', 'no-cache, max-age=0, must-revalidate');
    res.setHeader('Vercel-CDN-Cache-Control', MISS_HTML_CDN_CACHE);
    return res.status(200).send(baseHtml);
  }

  const seoData = buildProductSeoData(baseUrl, product, settings, approvedReviews, requestedSize, notesEntry);
  const altTitle = product.name_en && product.name_en !== product.name_ar ? product.name_en : '';
  const hasArabicInName = /[\u0600-\u06FF]/.test(String(product.name_ar || ''));
  const titleHintPart = !hasArabicInName && seoData.arabicHint ? ` (${seoData.arabicHint})` : '';
  const pageTitle = `${product.name_ar}${titleHintPart} | ${seoData.storeName}`;
  const imgAlt = `${product.name_ar}${altTitle ? ` — ${altTitle}` : ''}${product.brand ? ` — ${product.brand}` : ''} | قمر للعطور Qamar Fragrances`;
  const bilingualSubtitle = [altTitle, seoData.arabicHint ? `عطر ${seoData.arabicHint}` : ''].filter(Boolean).join(' · ');
  const variantsListHtml = Array.isArray(product.variants) && product.variants.length
    ? `<ul style="display:flex;flex-wrap:wrap;gap:8px;list-style:none;padding:0;margin:0 0 12px;">${product.variants
        .filter(v => Number(v?.price) > 0)
        .map(v => `<li style="padding:4px 10px;border-radius:999px;background:#f3f4f6;font-size:12px;">${esc(v.label)} — ${Math.round(Number(v.price))} ج.م.</li>`)
        .join('')}</ul>`
    : '';
  const notesHtml = notesEntry
    ? `<section style="margin-top:14px;padding:12px;border-radius:12px;background:#fffbeb;font-size:13px;">${notesEntry.scent_family ? `<p style="margin:0 0 4px;"><strong>العائلة العطرية:</strong> ${esc(notesEntry.scent_family)}</p>` : ''}${notesEntry.top_notes ? `<p style="margin:0 0 4px;"><strong>افتتاحية العطر:</strong> ${esc(notesEntry.top_notes)}</p>` : ''}${notesEntry.heart_notes ? `<p style="margin:0 0 4px;"><strong>قلب العطر:</strong> ${esc(notesEntry.heart_notes)}</p>` : ''}${notesEntry.base_notes ? `<p style="margin:0;"><strong>قاعدة العطر:</strong> ${esc(notesEntry.base_notes)}</p>` : ''}</section>`
    : '';

  let html = baseHtml;
  html = upsertHeadTag(html, /<title>[\s\S]*?<\/title>/i, `<title>${esc(pageTitle)}</title>`);
  html = upsertHeadTag(html, /<meta\s+name="description"[^>]*>/i, `<meta name="description" content="${esc(seoData.desc)}" />`);
  html = upsertHeadTag(html, /<link\s+rel="canonical"[^>]*>/i, `<link rel="canonical" href="${esc(seoData.canonicalUrl)}" />`);
  html = upsertHeadTag(html, /<meta\s+property="og:type"[^>]*>/i, `<meta property="og:type" content="product" />`);
  html = upsertHeadTag(html, /<meta\s+property="og:title"[^>]*>/i, `<meta property="og:title" content="${esc(pageTitle)}" />`);
  html = upsertHeadTag(html, /<meta\s+property="og:description"[^>]*>/i, `<meta property="og:description" content="${esc(seoData.desc)}" />`);
  html = upsertHeadTag(html, /<meta\s+property="og:url"[^>]*>/i, `<meta property="og:url" content="${esc(seoData.offerUrl)}" />`);
  html = upsertHeadTag(html, /<meta\s+property="og:image"[^>]*>/i, `<meta property="og:image" content="${esc(seoData.imgs[0])}" />`);
  html = upsertHeadTag(html, /<meta\s+property="og:image:secure_url"[^>]*>/i, `<meta property="og:image:secure_url" content="${esc(seoData.imgs[0])}" />`);
  html = upsertHeadTag(html, /<meta\s+property="og:image:alt"[^>]*>/i, `<meta property="og:image:alt" content="${esc(imgAlt)}" />`);
  html = stripHeadTag(html, /<meta\s+property="og:image:(?:width|height|type)"[^>]*>\s*/gi);
  html = upsertHeadTag(html, /<meta\s+property="product:brand"[^>]*>/i, `<meta property="product:brand" content="${esc(product.brand || 'Qamar Fragrances')}" />`);
  html = upsertHeadTag(html, /<meta\s+property="product:availability"[^>]*>/i, `<meta property="product:availability" content="${seoData.inStock ? 'in stock' : 'out of stock'}" />`);
  html = upsertHeadTag(html, /<meta\s+property="product:condition"[^>]*>/i, `<meta property="product:condition" content="new" />`);
  html = upsertHeadTag(html, /<meta\s+property="product:price:amount"[^>]*>/i, `<meta property="product:price:amount" content="${seoData.selectedPrice}" />`);
  html = upsertHeadTag(html, /<meta\s+property="product:price:currency"[^>]*>/i, `<meta property="product:price:currency" content="EGP" />`);
  html = upsertHeadTag(html, /<meta\s+property="product:retailer_item_id"[^>]*>/i, `<meta property="product:retailer_item_id" content="${esc(product.id)}" />`);
  html = upsertHeadTag(html, /<meta\s+name="twitter:title"[^>]*>/i, `<meta name="twitter:title" content="${esc(pageTitle)}" />`);
  html = upsertHeadTag(html, /<meta\s+name="twitter:description"[^>]*>/i, `<meta name="twitter:description" content="${esc(seoData.desc)}" />`);
  html = upsertHeadTag(html, /<meta\s+name="twitter:image"[^>]*>/i, `<meta name="twitter:image" content="${esc(seoData.imgs[0])}" />`);
  if (settings?.gsc_verification_token) {
    html = upsertHeadTag(
      html,
      /<meta\s+name="google-site-verification"[^>]*>/i,
      `<meta name="google-site-verification" content="${esc(settings.gsc_verification_token)}" />`
    );
  }
  html = upsertHeadTag(
    html,
    /<script\s+id="qamar-dynamic-jsonld"[^>]*>[\s\S]*?<\/script>/i,
    `<script id="qamar-dynamic-jsonld" type="application/ld+json">${safeJsonLd(seoData.schemas)}</script>`
  );

  const priceDisplay = seoData.matchedLabel
    ? `${seoData.selectedPrice} ج.م. (${esc(seoData.matchedLabel)})`
    : `${seoData.lowPrice} ج.م.${seoData.highPrice > seoData.lowPrice ? ` — ${seoData.highPrice} ج.م.` : ''}`;
  const contactSnippet = [settings?.address_ar, settings?.phone, settings?.email].filter(Boolean).map(esc).join(' • ');
  const catLinkHtml = product.category
    ? `<a href="/ar/product/${encodeURIComponent(product.category)}" style="color:#252a31;text-decoration:none;font-weight:600;">${esc(product.category.replace(/-/g, ' '))}</a>`
    : '';
  const ssrRootHtml = `<div id="root"><header style="max-width:1320px;margin:0 auto;padding:16px 24px;display:flex;gap:16px;align-items:center;border-bottom:1px solid #f1f5f9;"><a href="/" style="font-weight:700;color:#252a31;text-decoration:none;">قمر للعطور | Qamar Fragrances</a><a href="/ar/shop" style="color:#fe9931;text-decoration:none;font-weight:600;">المتجر</a>${catLinkHtml}</header><main dir="rtl" style="max-width:1320px;margin:0 auto;padding:24px 16px;font-family:sans-serif;color:#252a31;"><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:32px;align-items:start;"><div>${seoData.imgs
    .map(
      (imgUrl, idx) =>
        `<img src="${esc(imgUrl)}" alt="${esc(idx === 0 ? imgAlt : `${product.name_ar} — صورة ${idx + 1} | قمر للعطور`)}" width="600" height="600" loading="${idx === 0 ? 'eager' : 'lazy'}" style="width:100%;max-width:520px;height:auto;border-radius:16px;object-fit:cover;display:${idx === 0 ? 'block' : 'inline-block'};margin-bottom:8px;" />`
    )
    .join('')}</div><div>${product.brand ? `<p style="color:#fe9931;font-weight:700;font-size:13px;margin:0 0 6px;">${esc(product.brand)}</p>` : ''}<h1 style="font-size:28px;font-weight:700;margin:0 0 12px;">${esc(product.name_ar)}</h1>${bilingualSubtitle ? `<p style="color:#6b7280;margin:0 0 12px;">${esc(bilingualSubtitle)}</p>` : ''}<p style="font-size:24px;font-weight:800;color:#252a31;margin:0 0 16px;">${priceDisplay}</p>${variantsListHtml}<p style="line-height:1.7;color:#4b5563;">${esc(seoData.fullDesc)}</p>${notesHtml}</div></div></main><footer style="max-width:1320px;margin:24px auto 0;padding:16px 24px;border-top:1px solid #f1f5f9;font-size:12px;color:#6b7280;display:flex;flex-wrap:wrap;gap:12px;justify-content:center;"><a href="/ar/contact-us">تواصل معنا</a><a href="/ar/terms">شروط الاستخدام</a><a href="/ar/privacy">سياسة الخصوصية</a><a href="/ar/refund">الاستبدال والاسترجاع</a><a href="/ar/shipping">الشحن والتوصيل</a>${contactSnippet ? `<span>${contactSnippet}</span>` : ''}</footer></div>`;

  html = html.replace(/<div\s+id="root"\s*><\/div>/i, ssrRootHtml);

  res.setHeader('Cache-Control', 'no-cache, max-age=0, must-revalidate');
  res.setHeader('Vercel-CDN-Cache-Control', SITE_HTML_CDN_CACHE);
  return res.status(200).send(html);
}
