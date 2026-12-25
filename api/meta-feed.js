import { neon } from '@neondatabase/serverless';
import { createHash, timingSafeEqual } from 'node:crypto';
import { enforceRateLimitOr429 } from '../lib/rateLimit.js';

function resolveGoogleProductType(category, productName = '', isSingleItem = false) {
  const cat = String(category || '');
  const name = String(productName || '');
  if (/فواحات|مباخر/i.test(cat) || (/فواح|مبخر/i.test(name) && !/عطر|برفيوم|perfume/i.test(name))) {
    return 'معطرات منزلية وفواحات | Home & Garden > Home Fragrances > Reed Diffusers';
  }
  if (/بخور/i.test(cat) || (/بخور/i.test(name) && !/عطر|برفيوم|perfume/i.test(name))) {
    return 'بخور وعود | Home & Garden > Home Fragrances > Incense';
  }
  if (/سبلاش|لوشن|بادي/i.test(cat)) return 'سبلاش ولوشن معطر للجسم | Health & Beauty > Personal Care > Cosmetics > Body Mist & Lotion';
  if (isSingleItem) return 'منتجات تعطير المنزل والعود | Home & Garden > Home Fragrances';
  return 'عطور ومستحضرات تجميل | Health & Beauty > Personal Care > Cosmetics > Perfumes & Eau de Parfum';
}

function formatGooglePerfumeTitle(rawTitle, category, sizeLabel, isSingleItem = false) {
  const base = String(rawTitle || '').trim();
  const isNonBottleCat = /فواحات|مباخر|سبلاش|لوشن|بخور/i.test(String(category || '')) || isSingleItem;
  const hasFragranceWord = /(?:عطر|برفيوم|perfume|parfum|cologne|فواح|مبخر|سبلاش|لوشن|مسك|بخور|زيت)/i.test(base);
  const enriched = hasFragranceWord || isNonBottleCat ? base : `عطر ${base} Perfume`;
  const maxBaseLen = sizeLabel ? 150 - (` - ${sizeLabel}`).length : 150;
  return `${enriched.slice(0, Math.max(20, maxBaseLen))}${sizeLabel ? ` - ${sizeLabel}` : ''}`;
}

function formatGooglePerfumeDescription(rawDesc, productName, category, isSingleItem = false) {
  const desc = String(rawDesc || '').trim();
  const isNonBottleCat = /فواحات|مباخر|سبلاش|لوشن|بخور/i.test(String(category || '')) || isSingleItem;
  const hasFragranceContext = /(?:عطر|برفيوم|perfume|eau de parfum|فواح|مبخر|سبلاش|لوشن|مسك|بخور)/i.test(desc);
  if (hasFragranceContext) {
    return `${desc}${isNonBottleCat || /perfume|eau de parfum/i.test(desc) ? '' : ' — Perfume Fragrance'}`.slice(0, 1000);
  }
  const prefix = isNonBottleCat
    ? `منتج تعطير ${productName} للاستخدام المنزلي أو الشخصي — `
    : `عطر ${productName} (Eau de Parfum Perfume Spray للتعطير الشخصي على الملابس والبشرة) — `;
  return `${prefix}${desc}`.slice(0, 1000);
}

function buildCompactGoogleId(productId, variant, idx, usedIds) {
  const base = String(productId || 'p').replace(/[^a-zA-Z0-9_-]/g, '') || 'p';
  const rawLabel = variant ? String(variant.label || variant.size || '').trim() : '';
  const labelSlug = rawLabel.replace(/[^a-zA-Z0-9_-]/g, '');
  const varIdTail = variant
    ? String(variant.id || '')
        .replace(/^ProductVariant_/i, '')
        .replace(/[^a-zA-Z0-9_-]/g, '')
    : '';
  const suffix = variant ? labelSlug || varIdTail || `v${idx + 1}` : '';
  let candidate = suffix ? `${base}_${suffix}` : base;
  if (candidate.length > 50 || (usedIds && usedIds.has(candidate))) {
    const shortHash = createHash('sha256')
      .update(`${productId}:${rawLabel}:${variant?.id || ''}:${idx}`)
      .digest('hex')
      .slice(0, 8);
    const trimmedBase = base.slice(0, Math.max(12, 50 - 1 - shortHash.length));
    candidate = `${trimmedBase}_${shortHash}`;
  }
  if (usedIds) usedIds.add(candidate);
  return candidate;
}

function tokensEqual(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  if (!sa || sa.length !== sb.length) return false;
  return timingSafeEqual(Buffer.from(sa), Buffer.from(sb));
}

function toFullUrl(baseUrl, pathOrUrl) {
  const s = String(pathOrUrl || '').trim();
  if (!s) return '';
  return s.startsWith('http') ? s : `${baseUrl}${s.startsWith('/') ? '' : '/'}${s}`;
}

function escCsv(val) {
  const raw = String(val ?? '').replace(/\r?\n+/g, ' ').trim();
  const guarded = /^[=+\-@\t]/.test(raw) ? `'${raw}` : raw;
  return `"${guarded.replace(/"/g, '""')}"`;
}

function escXml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export default async function handler(req, res, deps) {
  const host = req.headers['x-forwarded-host'] || req.headers['host'] || 'qamar-fragrances.com';
  const proto = req.headers['x-forwarded-proto'] || (/^(localhost|127\.0\.0\.1)(:|$)/i.test(host) ? 'http' : 'https');
  const baseUrl = `${proto}://${host}`;

  const urlObj = new URL(req.url || '/api/meta-feed', 'http://localhost');
  const format = String(urlObj.searchParams.get('format') || req.query?.format || 'csv').toLowerCase();
  const sql = deps?.sql || (process.env.DATABASE_URL ? neon(process.env.DATABASE_URL) : null);

  if (!deps?.skipRateLimit) {
    const rl = await enforceRateLimitOr429(req, res, sql, {
      bucket: 'meta_feed_ip',
      maxHits: 20,
      windowSeconds: 600,
      blockSeconds: 600,
      path: '/api/meta-feed',
      message: 'تم تجاوز حد طلبات ملف الكتالوج.'
    });
    if (rl.limited) return res.status(429).send('Too Many Requests');
  }

  let requiredToken = String(deps?.feedToken ?? process.env.META_FEED_SECRET ?? '').trim();
  if (!requiredToken && !deps?.products && sql) {
    try {
      const sRows = await sql`SELECT settings->>'meta_feed_token' AS tok FROM store_settings WHERE id = 'main' LIMIT 1;`;
      requiredToken = String(sRows?.[0]?.tok || '').trim();
    } catch {}
  }

  // Require secret token on Meta feeds whenever configured (or in production DB mode when token is generated)
  if (requiredToken || (!deps?.products && process.env.NODE_ENV === 'production')) {
    const authHeader = String(req.headers?.authorization || '');
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const provided = String(urlObj.searchParams.get('token') || req.query?.token || req.headers?.['x-feed-token'] || bearer || '').trim();
    if (!requiredToken || !tokensEqual(provided, requiredToken)) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(403).send('Forbidden: Valid feed security token is required (?token=...)');
    }
  }

  let products = deps?.products || [];
  let defaultShippingFee = Number(deps?.shippingFee ?? 60);
  if (!deps?.products && sql) {
    try {
      const sRows = await sql`SELECT settings->>'shipping_fee' AS ship FROM store_settings WHERE id = 'main' LIMIT 1;`.catch(() => []);
      const sf = Number(sRows?.[0]?.ship);
      if (Number.isFinite(sf) && sf >= 0) defaultShippingFee = sf;
      products = await sql`
        SELECT id, handle, name_ar, name_en, brand, category, price, old_price, stock_quantity, images, variants, specs
        FROM products
        WHERE is_active = true AND price > 0
        ORDER BY shop_order ASC, created_at DESC
        LIMIT 1000;
      `;
    } catch {
      products = [];
    }
  }

  const usedGoogleIds = new Set();
  const normalized = [];
  for (const p of products || []) {
    const specsObj = p.specs && typeof p.specs === 'object' ? p.specs : {};
    const details = specsObj.__product_data && typeof specsObj.__product_data === 'object' ? specsObj.__product_data : {};
    const rawDesc = details.description_ar || specsObj.description_ar || `عطر ${p.name_ar} بجودة مطابقة للأوريجينال وثبات فائق من قمر للعطور`;
    const imgs = (Array.isArray(p.images) && p.images.length ? p.images : ['/qamar-images/626c06f2fe557fd9.webp'])
      .map(src => toFullUrl(baseUrl, src))
      .filter(Boolean);
    const inStock = Number(p.stock_quantity ?? p.stock ?? 1) > 0;
    const vars = Array.isArray(p.variants) ? p.variants.filter(v => Number(v?.price) > 0) : [];
    const baseName = String(p.name_ar || p.name_en || p.handle || p.id);
    const isSingleItem =
      specsObj.product_kind === 'single' ||
      (Array.isArray(p.variants) && vars.length === 0 && /فواح|مبخر|بخور/i.test(baseName));
    const fallbackDesc = isSingleItem
      ? `${p.name_ar} بجودة عالية من قمر للعطور`
      : `عطر ${p.name_ar} بجودة مطابقة للأوريجينال وثبات فائق من قمر للعطور`;
    const resolvedRawDesc = details.description_ar || specsObj.description_ar || fallbackDesc;
    const isHomeCategory = /فواح|مبخر|بخور/i.test(String(p.category || '')) || isSingleItem;
    const baseItem = {
      item_group_id: vars.length > 1 ? (format === 'google' ? String(p.id).slice(0, 50) : p.id) : '',
      description:
        format === 'google'
          ? formatGooglePerfumeDescription(resolvedRawDesc, baseName, p.category, isSingleItem)
          : String(resolvedRawDesc).slice(0, 1000),
      availability: inStock ? 'in stock' : 'out of stock',
      condition: 'new',
      link: `${baseUrl}/ar/product/all/${encodeURIComponent(p.handle || p.id)}`,
      image_link: imgs[0] || `${baseUrl}/qamar-images/626c06f2fe557fd9.webp`,
      additional_images: imgs.slice(1, 5),
      brand: String(p.brand || 'Qamar Fragrances').slice(0, 100),
      google_product_category: isHomeCategory
        ? 'Home & Garden > Decor > Home Fragrance'
        : 'Health & Beauty > Personal Care > Cosmetics > Perfume & Cologne',
      product_type:
        format === 'google'
          ? resolveGoogleProductType(p.category, baseName, isSingleItem)
          : String(p.category || '').replace(/-/g, ' ').trim(),
      custom_label_0: String(p.category || '').trim(),
      shipping_price: `${defaultShippingFee.toFixed(2)} EGP`
    };
    if ((format === 'google' || format === 'xml') && vars.length > 1) {
      for (let idx = 0; idx < vars.length; idx++) {
        const v = vars[idx];
        const label = String(v.label || v.size || '').trim();
        const itemId =
          format === 'google'
            ? buildCompactGoogleId(p.id, v, idx, usedGoogleIds)
            : `${p.id}_${String(v.id || label || 'v').replace(/[^a-zA-Z0-9_-]/g, '')}`;
        const itemLink =
          format === 'google' && label
            ? `${baseItem.link}?size=${encodeURIComponent(label)}`
            : baseItem.link;
        const itemTitle =
          format === 'google'
            ? formatGooglePerfumeTitle(baseName, p.category, label, isSingleItem)
            : `${baseName.slice(0, 125)}${label ? ` - ${label}` : ''}`;
        const unitPrice = Number(v.price || p.price || 0);
        const compareAt = v.compareAtPrice != null ? Number(v.compareAtPrice) : null;
        const hasSale = compareAt != null && Number.isFinite(compareAt) && compareAt > unitPrice && unitPrice > 0;
        normalized.push({
          ...baseItem,
          id: itemId,
          link: itemLink,
          title: itemTitle,
          size: label,
          price: `${(hasSale ? compareAt : unitPrice).toFixed(2)} EGP`,
          sale_price: hasSale ? `${unitPrice.toFixed(2)} EGP` : ''
        });
      }
    } else {
      const firstLabel = String(vars[0]?.label || vars[0]?.size || '').trim();
      const singleId = format === 'google' ? buildCompactGoogleId(p.id, null, 0, usedGoogleIds) : p.id;
      const singleTitle =
        format === 'google'
          ? formatGooglePerfumeTitle(baseName, p.category, '', isSingleItem)
          : baseName.slice(0, 150);
      const unitPrice = Number(vars[0]?.price || p.price || 0);
      const compareAt =
        vars.length > 0
          ? (vars[0]?.compareAtPrice != null ? Number(vars[0].compareAtPrice) : null)
          : (p.old_price != null ? Number(p.old_price) : null);
      const hasSale = compareAt != null && Number.isFinite(compareAt) && compareAt > unitPrice && unitPrice > 0;
      normalized.push({
        ...baseItem,
        id: singleId,
        title: singleTitle,
        size: firstLabel,
        price: `${(hasSale ? compareAt : unitPrice).toFixed(2)} EGP`,
        sale_price: hasSale ? `${unitPrice.toFixed(2)} EGP` : ''
      });
    }
  }

  res.setHeader(
    'Cache-Control',
    requiredToken ? 'private, no-store' : 'public, s-maxage=3600, stale-while-revalidate=86400'
  );

  if (format === 'xml' || format === 'google') {
    const itemsXml = normalized
      .map(
        item => `    <item>
      <g:id>${escXml(item.id)}</g:id>${item.item_group_id ? `\n      <g:item_group_id>${escXml(item.item_group_id)}</g:item_group_id>` : ''}
      <g:title>${escXml(item.title)}</g:title>
      <g:description>${escXml(item.description)}</g:description>
      <g:link>${escXml(item.link)}</g:link>
      <g:image_link>${escXml(item.image_link)}</g:image_link>${item.additional_images
          .map(img => `\n      <g:additional_image_link>${escXml(img)}</g:additional_image_link>`)
          .join('')}
      <g:brand>${escXml(item.brand)}</g:brand>
      <g:identifier_exists>false</g:identifier_exists>
      <g:condition>${item.condition}</g:condition>
      <g:availability>${item.availability === 'in stock' ? 'in_stock' : 'out_of_stock'}</g:availability>
      <g:price>${escXml(item.price)}</g:price>${item.sale_price ? `\n      <g:sale_price>${escXml(item.sale_price)}</g:sale_price>` : ''}${item.size ? `\n      <g:size>${escXml(item.size)}</g:size>` : ''}
      <g:shipping>
        <g:country>EG</g:country>
        <g:price>${escXml(item.shipping_price)}</g:price>
      </g:shipping>
      <g:google_product_category>${escXml(item.google_product_category)}</g:google_product_category>${item.product_type ? `\n      <g:product_type>${escXml(item.product_type)}</g:product_type>` : ''}${item.custom_label_0 ? `\n      <g:custom_label_0>${escXml(item.custom_label_0)}</g:custom_label_0>` : ''}
    </item>`
      )
      .join('\n');

    const xmlTag = (tag, val) => '<' + tag + '>' + escXml(val) + '</' + tag + '>';
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    return res.status(200).send(`<?xml version="1.0" encoding="UTF-8"?>
<rss xmlns:g="http://base.google.com/ns/1.0" version="2.0">
  <channel>
    <title>قمر للعطور | Qamar Fragrances Catalog</title>
    ${xmlTag('link', baseUrl)}
    <description>كتالوج عطور قمر للعطور لإعلانات Meta و Google Merchant Center</description>
${itemsXml}
  </channel>
</rss>`);
  }

  const headerRow = 'id,title,description,availability,condition,price,link,image_link,additional_image_link,brand,google_product_category,sale_price,product_type,custom_label_0';
  const csvRows = normalized.map(item =>
    [
      item.id,
      item.title,
      item.description,
      item.availability,
      item.condition,
      item.price,
      item.link,
      item.image_link,
      item.additional_images.join(','),
      item.brand,
      item.google_product_category,
      item.sale_price || '',
      item.product_type || '',
      item.custom_label_0 || ''
    ]
      .map(escCsv)
      .join(',')
  );

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  return res.status(200).send(`\uFEFF${[headerRow, ...csvRows].join('\n')}`);
}
