import { neon } from '@neondatabase/serverless';
import { buildArabicTransliterationHint } from '../src/utils/seoText.js';

function escXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function xmlTag(tag, val) {
  return '<' + tag + '>' + escXml(val) + '</' + tag + '>';
}

function toFullUrl(baseUrl, pathOrUrl) {
  const s = String(pathOrUrl || '').trim();
  if (!s) return '';
  return s.startsWith('http') ? s : `${baseUrl}${s.startsWith('/') ? '' : '/'}${s}`;
}

export default async function handler(req, res) {
  const host = req.headers['x-forwarded-host'] || req.headers['host'] || 'qamar-fragrances.com';
  const proto = req.headers['x-forwarded-proto'] || (/^(localhost|127\.0\.0\.1)(:|$)/i.test(host) ? 'http' : 'https');
  const baseUrl = `${proto}://${host}`;

  let products = [];
  let collections = [];
  if (process.env.DATABASE_URL) {
    try {
      const sql = neon(process.env.DATABASE_URL);
      const [pRows, cRows] = await Promise.all([
        sql`SELECT id, handle, name_ar, name_en, brand, category, images, updated_at FROM products WHERE is_active = true ORDER BY shop_order ASC, created_at DESC LIMIT 2000`,
        sql`SELECT handle, title, image FROM collections WHERE is_visible = true ORDER BY sort_order ASC`
      ]);
      products = pRows || [];
      collections = cRows || [];
    } catch {}
  }

  const staticPaths = [
    {
      path: '/',
      priority: '1.0',
      changefreq: 'daily',
      images: [
        {
          loc: `${baseUrl}/pwa/icon-512.png`,
          title: 'شعار قمر للعطور | Qamar Fragrances',
          caption: 'قمر للعطور Qamar Fragrances — عطور محاكاة فاخرة في مصر'
        }
      ]
    },
    { path: '/ar/shop', priority: '0.9', changefreq: 'daily' },
    { path: '/ar/categories', priority: '0.85', changefreq: 'weekly' },
    { path: '/ar/contact-us', priority: '0.6', changefreq: 'monthly' },
    { path: '/ar/terms', priority: '0.4', changefreq: 'monthly' },
    { path: '/ar/privacy-policy', priority: '0.4', changefreq: 'monthly' },
    { path: '/ar/return-policy', priority: '0.4', changefreq: 'monthly' },
    { path: '/ar/shipping-policy', priority: '0.4', changefreq: 'monthly' }
  ];

  const urls = [
    ...staticPaths.map(
      p => `  <url>
    ${xmlTag('loc', `${baseUrl}${p.path}`)}
    <changefreq>${p.changefreq}</changefreq>
    <priority>${p.priority}</priority>${(p.images || [])
      .map(
        img => `
    <image:image>
      ${xmlTag('image:loc', img.loc)}
      <image:title>${escXml(img.title)}</image:title>
      <image:caption>${escXml(img.caption)}</image:caption>
    </image:image>`
      )
      .join('')}
  </url>`
    ),
    ...collections.map(c => {
      const img = c.image ? toFullUrl(baseUrl, c.image) : '';
      return `  <url>
    ${xmlTag('loc', `${baseUrl}/ar/product/${encodeURIComponent(c.handle)}`)}
    <changefreq>weekly</changefreq>
    <priority>0.8</priority>${
      img
        ? `
    <image:image>
      ${xmlTag('image:loc', img)}
      <image:title>${escXml(`${c.title} | قمر للعطور Qamar Fragrances`)}</image:title>
    </image:image>`
        : ''
    }
  </url>`;
    }),
    ...products.map(p => {
      const imgs = (Array.isArray(p.images) ? p.images : []).slice(0, 10).map(src => toFullUrl(baseUrl, src)).filter(Boolean);
      const lastmod = p.updated_at ? new Date(p.updated_at).toISOString().split('T')[0] : undefined;
      const enPart = p.name_en && p.name_en !== p.name_ar ? ` — ${p.name_en}` : '';
      const arHint = buildArabicTransliterationHint(p);
      const arPart = arHint ? ` (${arHint})` : '';
      const imgTitle = `${p.name_ar}${enPart}${arPart}${p.brand ? ` — ${p.brand}` : ''} | قمر للعطور Qamar Fragrances`;
      const caption = `${p.name_ar}${enPart}${arPart}${p.brand ? ` (${p.brand})` : ''} — متوفر في قمر للعطور Qamar Fragrances مصر`;
      return `  <url>
    ${xmlTag('loc', `${baseUrl}/ar/product/all/${encodeURIComponent(p.handle || p.id)}`)}${
      lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : ''
    }
    <changefreq>weekly</changefreq>
    <priority>0.8</priority>${imgs
      .map(
        img => `
    <image:image>
      ${xmlTag('image:loc', img)}
      <image:title>${escXml(imgTitle)}</image:title>
      <image:caption>${escXml(caption)}</image:caption>
    </image:image>`
      )
      .join('')}
  </url>`;
    })
  ];

  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
  return res.status(200).send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urls.join('\n')}
</urlset>`);
}
