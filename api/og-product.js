import { neon } from '@neondatabase/serverless';
import { isSearchEngineCrawlerUa, isSocialOgPreviewCrawlerUa } from '../lib/edgeShield.js';

const TEMPLATE_CACHE_TTL_MS = 60 * 1000;
let cachedIndexTemplate = '';
let cachedIndexFetchedAt = 0;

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
    <title>قمر للعطور | Qamar Fragrances</title>
    <meta name="description" content="متجر قمر للعطور (Qamar Fragrances) — عطور محاكاة بجودة مطابقة للأوريجينال في مصر." />
    <meta name="robots" content="index, follow, max-image-preview:large" />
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
  return html.replace(/<\/head>/i, `    ${replacement}\n  </head>`);
}

function buildProductSeoData(baseUrl, product, settings, approvedReviews, requestedSize = '') {
  const imgs = (Array.isArray(product.images) && product.images.length
    ? product.images
    : ['/qamar-images/626c06f2fe557fd9.webp']
  ).map(src => (String(src).startsWith('http') ? src : `${baseUrl}${src.startsWith('/') ? '' : '/'}${src}`));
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
  const rawDesc = details.description_ar || specsObj.description_ar || '';
  const sizeLabels = variants.map(v => String(v?.label || '').trim()).filter(Boolean);
  const isSingleItem = specsObj.product_kind === 'single' || variants.length === 0;
  const sizesHint = sizeLabels.length ? ` بأحجام (${sizeLabels.join(' / ')})` : '';
  const desc = (
    rawDesc ||
    `اطلب ${isSingleItem ? '' : 'عطر '}${product.name_ar}${product.brand ? ` من ${product.brand}` : ''}${sizesHint} بسعر يبدأ من ${lowPrice} ج.م. من متجر ${storeName} Qamar Fragrances${isSingleItem ? ' — جودة عالية وتوصيل لجميع محافظات مصر.' : ' — ثبات وفوحان فائق وتوصيل لجميع محافظات مصر.'}`
  ).slice(0, 260);

  const productSchema = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name_ar,
    alternateName: product.name_en && product.name_en !== product.name_ar ? product.name_en : undefined,
    description: desc,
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
    storeName,
    schemas: [productSchema, breadcrumbSchema]
  };
}

export default async function handler(req, res, deps) {
  const rawId = String(req?.query?.id || '').trim();
  let id = rawId;
  try {
    id = decodeURIComponent(rawId);
  } catch {}
  const baseUrl = resolveSafeBaseUrl(req);
  const ua = String(req?.headers?.['user-agent'] || '');
  const rawMode = String(req?.query?.mode || '').trim().toLowerCase();
  const requestedSize = String(req?.query?.size || '').trim();
  const isSearchCrawler = isSearchEngineCrawlerUa(ua);
  const isPureSocialPreview = isSocialOgPreviewCrawlerUa(ua) && !isSearchCrawler;
  const useSsrAppShell =
    !isPureSocialPreview &&
    rawMode !== 'og' &&
    (rawMode === 'ssr' || typeof deps?.templateHtml === 'string');

  let product = deps?.product || null;
  let approvedReviews = Array.isArray(deps?.approvedReviews) ? deps.approvedReviews : [];
  let settings = deps?.settings || {};

  if (!product && id && process.env.DATABASE_URL) {
    try {
      const sql = neon(process.env.DATABASE_URL);
      const [pRows, sRows] = await Promise.all([
        sql`
          SELECT id, handle, name_ar, name_en, brand, category, price, stock_quantity, images, variants, specs
          FROM products
          WHERE (id = ${id} OR handle = ${id} OR lower(handle) = lower(${id}))
            AND is_active = true
          LIMIT 1
        `,
        sql`SELECT settings->>'store_name_ar' AS store_name_ar, settings->>'gsc_verification_token' AS gsc_verification_token, settings->>'email' AS email, settings->>'phone' AS phone, settings->>'address_ar' AS address_ar FROM store_settings WHERE id = 'main' LIMIT 1`.catch(
          () => []
        )
      ]);
      product = pRows?.[0] || null;
      settings = sRows?.[0] || {};
      if (product?.id && useSsrAppShell) {
        approvedReviews = await sql`
          SELECT rating FROM product_reviews
          WHERE product_id = ${product.id} AND status = 'approved'
          LIMIT 200
        `.catch(() => []);
      }
    } catch {}
  }

  res.setHeader('Content-Type', 'text/html; charset=utf-8');

  if (!useSsrAppShell) {
    const title = product ? `${product.name_ar} | قمر للعطور Qamar Fragrances` : 'قمر للعطور | Qamar Fragrances';
    const seo = product ? buildProductSeoData(baseUrl, product, settings, approvedReviews, requestedSize) : null;
    const desc = seo ? seo.desc : 'نؤمن أن العطر ليس مجرد رائحة، بل أثر يدوم مع كل حضور.';
    const firstImg = seo ? seo.imgs[0] : `${baseUrl}/qamar-images/626c06f2fe557fd9.webp`;
    const canonicalUrl = seo ? seo.canonicalUrl : `${baseUrl}/ar`;

    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    return res.status(200).send(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>${esc(title)}</title>
  <link rel="canonical" href="${esc(canonicalUrl)}" />
  <meta name="description" content="${esc(desc)}" />
  <meta property="og:type" content="${product ? 'product' : 'website'}" />
  <meta property="og:site_name" content="قمر للعطور | Qamar Fragrances" />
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

  const { html: baseHtml, fromRealTemplate } = await loadIndexHtmlTemplate(baseUrl, deps);
  if (!product) {
    res.setHeader('Cache-Control', 'no-cache, max-age=0, must-revalidate');
    return res.status(200).send(baseHtml);
  }

  const seoData = buildProductSeoData(baseUrl, product, settings, approvedReviews, requestedSize);
  const altTitle = product.name_en && product.name_en !== product.name_ar ? product.name_en : '';
  const pageTitle = `${product.name_ar} | قمر للعطور Qamar Fragrances`;
  const imgAlt = `${product.name_ar}${product.brand ? ` — ${product.brand}` : ''} | قمر للعطور Qamar Fragrances`;

  let html = baseHtml;
  html = upsertHeadTag(html, /<title>[\s\S]*?<\/title>/i, `<title>${esc(pageTitle)}</title>`);
  html = upsertHeadTag(html, /<meta\s+name="description"[^>]*>/i, `<meta name="description" content="${esc(seoData.desc)}" />`);
  html = upsertHeadTag(html, /<link\s+rel="canonical"[^>]*>/i, `<link rel="canonical" href="${esc(seoData.canonicalUrl)}" />`);
  html = upsertHeadTag(html, /<meta\s+property="og:type"[^>]*>/i, `<meta property="og:type" content="product" />`);
  html = upsertHeadTag(html, /<meta\s+property="og:title"[^>]*>/i, `<meta property="og:title" content="${esc(pageTitle)}" />`);
  html = upsertHeadTag(html, /<meta\s+property="og:description"[^>]*>/i, `<meta property="og:description" content="${esc(seoData.desc)}" />`);
  html = upsertHeadTag(html, /<meta\s+property="og:url"[^>]*>/i, `<meta property="og:url" content="${esc(seoData.offerUrl)}" />`);
  html = upsertHeadTag(html, /<meta\s+property="og:image"[^>]*>/i, `<meta property="og:image" content="${esc(seoData.imgs[0])}" />`);
  html = upsertHeadTag(html, /<meta\s+property="og:image:alt"[^>]*>/i, `<meta property="og:image:alt" content="${esc(imgAlt)}" />`);
  html = upsertHeadTag(html, /<meta\s+property="product:price:amount"[^>]*>/i, `<meta property="product:price:amount" content="${seoData.selectedPrice}" />`);
  html = upsertHeadTag(html, /<meta\s+property="product:price:currency"[^>]*>/i, `<meta property="product:price:currency" content="EGP" />`);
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
  const ssrRootHtml = `<div id="root"><header style="max-width:1320px;margin:0 auto;padding:16px 24px;display:flex;gap:16px;align-items:center;border-bottom:1px solid #f1f5f9;"><a href="/ar" style="font-weight:700;color:#252a31;text-decoration:none;">قمر للعطور | Qamar Fragrances</a><a href="/ar/shop" style="color:#fe9931;text-decoration:none;font-weight:600;">المتجر</a></header><main dir="rtl" style="max-width:1320px;margin:0 auto;padding:24px 16px;font-family:sans-serif;color:#252a31;"><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:32px;align-items:start;"><div>${seoData.imgs
    .map(
      (imgUrl, idx) =>
        `<img src="${esc(imgUrl)}" alt="${esc(idx === 0 ? imgAlt : `${product.name_ar} — صورة ${idx + 1} | قمر للعطور`)}" width="600" height="600" style="width:100%;max-width:520px;height:auto;border-radius:16px;object-fit:cover;display:${idx === 0 ? 'block' : 'inline-block'};margin-bottom:8px;" />`
    )
    .join('')}</div><div>${product.brand ? `<p style="color:#fe9931;font-weight:700;font-size:13px;margin:0 0 6px;">${esc(product.brand)}</p>` : ''}<h1 style="font-size:28px;font-weight:700;margin:0 0 12px;">${esc(product.name_ar)}</h1>${altTitle ? `<p style="color:#6b7280;margin:0 0 12px;">${esc(altTitle)}</p>` : ''}<p style="font-size:24px;font-weight:800;color:#252a31;margin:0 0 16px;">${priceDisplay}</p>${seoData.sizeLabels.length ? `<p style="margin:0 0 12px;color:#4f4335;">الأحجام المتوفرة: ${esc(seoData.sizeLabels.join(' • '))}</p>` : ''}<p style="line-height:1.7;color:#4b5563;">${esc(seoData.desc)}</p></div></div></main><footer style="max-width:1320px;margin:24px auto 0;padding:16px 24px;border-top:1px solid #f1f5f9;font-size:12px;color:#6b7280;display:flex;flex-wrap:wrap;gap:12px;justify-content:center;"><a href="/ar/contact-us">تواصل معنا</a><a href="/ar/terms">شروط الاستخدام</a><a href="/ar/privacy">سياسة الخصوصية</a><a href="/ar/refund">الاستبدال والاسترجاع</a><a href="/ar/shipping">الشحن والتوصيل</a>${contactSnippet ? `<span>${contactSnippet}</span>` : ''}</footer></div>`;

  html = html.replace(/<div\s+id="root"\s*><\/div>/i, ssrRootHtml);

  res.setHeader('Cache-Control', fromRealTemplate ? 'public, s-maxage=300, stale-while-revalidate=1800' : 'no-store');
  return res.status(200).send(html);
}
