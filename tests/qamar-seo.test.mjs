import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ogProductApi = await import(pathToFileURL(resolve(ROOT, 'api/og-product.js')).href);
const sitemapApi = await import(pathToFileURL(resolve(ROOT, 'api/sitemap.js')).href);
const seoText = await import(pathToFileURL(resolve(ROOT, 'src/utils/seoText.js')).href);

function createMockRes() {
  const headers = {};
  return {
    statusCode: 200,
    headers,
    body: null,
    setHeader(k, v) {
      headers[String(k).toLowerCase()] = String(v);
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    send(data) {
      this.body = data;
      return this;
    },
    end() {
      return this;
    }
  };
}

describe('WhatsApp Site Preview, Unified Canonicals, Legacy 301 & Image SEO', () => {
  test('serves absolute HTTPS PNG og:image and Store metadata on / and /ar for WhatsApp & Meta crawlers', async () => {
    const res = createMockRes();
    await ogProductApi.default(
      {
        query: { route: 'home', mode: 'og' },
        headers: { host: 'qamar-fragrances.com', 'x-forwarded-proto': 'https', 'user-agent': 'WhatsApp/2.24.6.79 A' }
      },
      res,
      {
        settings: { store_name_ar: 'قمر للعطور', logo_url: '/qamar-images/626c06f2fe557fd9.webp' },
        collections: [],
        products: []
      }
    );

    assert.equal(res.statusCode, 200);
    assert.match(res.body, /facebook-domain-verification/);
    assert.match(res.body, /property="og:url" content="https:\/\/qamar-fragrances\.com\/"/);
    assert.match(res.body, /property="og:image" content="https:\/\/qamar-fragrances\.com\/pwa\/icon-512\.png"/);
    assert.match(res.body, /property="og:image:secure_url" content="https:\/\/qamar-fragrances\.com\/pwa\/icon-512\.png"/);
    assert.match(res.body, /property="og:image:width" content="512"/);
    assert.match(res.body, /name="twitter:image" content="https:\/\/qamar-fragrances\.com\/pwa\/icon-512\.png"/);
  });

  test('renders unified root / canonical, ItemList JSON-LD, 24/7 hours, and crawlable <a href> product & image links on mode=site', async () => {
    const templateHtml = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    const res = createMockRes();
    await ogProductApi.default(
      {
        query: { route: 'home', mode: 'site' },
        headers: { host: 'qamar-fragrances.com', 'x-forwarded-proto': 'https', 'user-agent': 'Googlebot/2.1' }
      },
      res,
      {
        templateHtml,
        skipTemplateFetch: true,
        settings: { store_name_ar: 'قمر للعطور', tagline_ar: 'عطور محاكاة فاخرة' },
        collections: [{ handle: 'عطور-رجالى-ديزاينر', title: 'عطور رجالي ديزاينر', image: '/qamar-images/cat.webp' }],
        products: [
          {
            id: 'p1',
            handle: 'Bianco Latte Giardini Di Toscana',
            name_ar: 'بيانكو لاتيه',
            name_en: 'Bianco Latte',
            brand: 'Giardini Di Toscana',
            price: 95,
            images: ['/qamar-images/bianco.webp']
          }
        ]
      }
    );

    assert.equal(res.statusCode, 200);
    assert.match(res.body, /<link rel="canonical" href="https:\/\/qamar-fragrances\.com\/" \/>/);
    assert.match(res.body, /"openingHours":"Mo-Su 00:00-23:59"/);
    assert.match(res.body, /property="og:image" content="https:\/\/qamar-fragrances\.com\/pwa\/icon-512\.png"/);
    assert.match(res.body, /"@type":"ItemList"/);
    assert.match(res.body, /href="\/ar\/product\/all\/Bianco%20Latte%20Giardini%20Di%20Toscana"/);
    assert.match(res.body, /<img src="https:\/\/qamar-fragrances\.com\/qamar-images\/bianco\.webp" alt="بيانكو لاتيه — Bianco Latte — Giardini Di Toscana \| قمر للعطور Qamar Fragrances"/);
  });

  test('redirects legacy /ar/product/:category/:id permanently (301) to canonical /ar/product/all/:id', async () => {
    const res = createMockRes();
    await ogProductApi.default(
      {
        query: { category: 'عطور-نسائى-ديزاينر', id: 'Stronger With You Amber Armani', mode: 'legacy' },
        headers: { host: 'qamar-fragrances.com', 'x-forwarded-proto': 'https' }
      },
      res,
      {
        product: { id: 'p-amber', handle: 'Stronger With You Amber Armani' }
      }
    );

    assert.equal(res.statusCode, 301);
    assert.equal(
      res.headers.location,
      'https://qamar-fragrances.com/ar/product/all/Stronger%20With%20You%20Amber%20Armani'
    );
  });

  test('strips static PNG dimensions/type from index.html template when serving WebP product SSR', async () => {
    const templateHtml = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    const res = createMockRes();
    await ogProductApi.default(
      {
        query: { id: 'Stronger%20With%20You%20Tobacco%20Armani', mode: 'ssr' },
        headers: { host: 'qamar-fragrances.com', 'x-forwarded-proto': 'https', 'user-agent': 'Googlebot/2.1' }
      },
      res,
      {
        templateHtml,
        skipTemplateFetch: true,
        settings: { store_name_ar: 'قمر للعطور' },
        product: {
          id: 'p-swy',
          handle: 'Stronger With You Tobacco Armani',
          name_ar: 'Stronger With You Tobacco Armani',
          name_en: 'Stronger With You Tobacco Armani',
          brand: 'Armani',
          category: 'عطور-رجالى-ديزاينر',
          price: 60,
          stock_quantity: 50,
          variants: [{ label: '5ml', price: 60 }, { label: '100ml', price: 900 }],
          images: ['/qamar-images/dual-549c3f7f17a78a66.webp'],
          specs: {}
        }
      }
    );

    assert.equal(res.statusCode, 200);
    assert.match(res.body, /property="og:image" content="https:\/\/qamar-fragrances\.com\/qamar-images\/dual-549c3f7f17a78a66\.webp"/);
    assert.doesNotMatch(res.body, /property="og:image:type" content="image\/png"/);
    assert.match(res.body, /<link rel="canonical" href="https:\/\/qamar-fragrances\.com\/ar\/product\/all\/Stronger%20With%20You%20Tobacco%20Armani" \/>/);
  });

  test('vercel.json keeps exact 3 mode=ssr rewrites, adds site/legacy rewrites, and ProductCard uses crawlable <a href>', async () => {
    const vercelCfg = JSON.parse(readFileSync(resolve(ROOT, 'vercel.json'), 'utf8'));
    const ssrRewrites = (vercelCfg.rewrites || []).filter(
      r => String(r.destination || '').includes('/api/og-product') && String(r.destination || '').includes('mode=ssr')
    );
    assert.equal(ssrRewrites.length, 3);
    assert.ok(vercelCfg.rewrites.some(r => r.source === '/ar/product/:category/:id' && r.destination.includes('mode=legacy')));
    assert.ok(vercelCfg.rewrites.some(r => r.source === '/ar' && r.destination.includes('route=home')));

    const cardSrc = readFileSync(resolve(ROOT, 'src/components/ProductCard.tsx'), 'utf8');
    assert.match(cardSrc, /<a\s+href=\{productHref\}/);
    const indexHtml = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    assert.match(indexHtml, /property="og:image" content="https:\/\/qamar-fragrances\.com\/pwa\/icon-512\.png"/);

    let xmlBody = '';
    await sitemapApi.default(
      { headers: { host: 'qamar-fragrances.com', 'x-forwarded-proto': 'https' } },
      { setHeader() {}, status() { return this; }, send(b) { xmlBody = b; return this; } }
    );
    assert.match(xmlBody, /https:\/\/qamar-fragrances\.com\/pwa\/icon-512\.png/);
    assert.match(xmlBody, /<loc>https:\/\/qamar-fragrances\.com\/<\/loc>/);
  });

  test('enriches English-only perfume pages with Arabic transliteration, fragrance notes, and rich bilingual SEO description', async () => {
    const prod = {
      id: 'p-purpose',
      handle: 'Purpose Amouage',
      name_ar: 'Purpose Amouage',
      name_en: 'Purpose Amouage',
      brand: 'Amouage',
      category: 'عطور-نيش-وعطور-عربية-للجنسين',
      price: 60,
      stock_quantity: 50,
      variants: [{ label: '5ml', price: 60 }, { label: '50ml', price: 450 }, { label: '100ml', price: 850 }],
      images: ['/qamar-images/purpose.webp'],
      specs: {}
    };
    const notes = {
      scent_family: 'خشبي حار',
      top_notes: 'برغموت، فلفل وردي',
      heart_notes: 'بخور، نجيل الهند',
      base_notes: 'خشب الصندل، جلد'
    };

    const hint = seoText.buildArabicTransliterationHint(prod);
    assert.match(hint, /بيربوس/);
    assert.match(hint, /أمواج/);

    const rich = seoText.buildRichProductSeoDescription(prod, notes, 'قمر للعطور');
    assert.match(rich, /بيربوس/);
    assert.match(rich, /برغموت/);
    assert.match(rich, /50ml/);

    const templateHtml = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    const res = createMockRes();
    await ogProductApi.default(
      {
        query: { id: 'Purpose%20Amouage', mode: 'ssr' },
        headers: { host: 'qamar-fragrances.com', 'x-forwarded-proto': 'https', 'user-agent': 'Googlebot/2.1' }
      },
      res,
      { templateHtml, skipTemplateFetch: true, settings: { store_name_ar: 'قمر للعطور' }, product: prod, notesEntry: notes }
    );
    assert.equal(res.statusCode, 200);
    assert.match(res.body, /عطر بيربوس أمواج/);
    assert.match(res.body, /افتتاحية العطر:/);
    assert.match(res.body, /"url":"https:\/\/qamar-fragrances\.com\/ar\/product\/all\/Purpose%20Amouage"/);
    assert.match(res.body, /property="product:retailer_item_id" content="p-purpose"/);
    assert.match(res.body, /property="product:availability" content="in stock"/);
    assert.match(res.body, /"productID":"p-purpose"/);
  });

  test('Meta Pixel ViewContent, Catalog event matching, and facebookcatalog crawler access are properly wired', async () => {
    const edgeShield = await import(pathToFileURL(resolve(ROOT, 'lib/edgeShield.js')).href);
    assert.equal(edgeShield.isVerifiedGoodCrawlerUa('facebookcatalog/1.0'), true);
    assert.equal(edgeShield.isBotOrLoadToolUa('facebookcatalog/1.0'), false);

    const storeCtxSrc = readFileSync(resolve(ROOT, 'src/context/StoreContext.tsx'), 'utf8');
    assert.match(storeCtxSrc, /lastTrackedPixelViewRef/);
    assert.match(storeCtxSrc, /trackMetaEvent\('InitiateCheckout'[\s\S]*?content_type:\s*'product'/);
    assert.match(storeCtxSrc, /trackMetaEvent\('Purchase'[\s\S]*?content_type:\s*'product'/);
    assert.match(storeCtxSrc, /trackMetaEvent\('Search'/);
  });

  test('caches og-product site and product SSR DB payloads in memory and emits Vercel-CDN-Cache-Control headers', async () => {
    const templateHtml = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    let siteSqlCalls = 0;
    const fakeSiteSql = async (strings) => {
      siteSqlCalls += 1;
      const q = strings.join('?');
      if (q.includes('store_settings')) return [{ store_name_ar: 'قمر للعطور' }];
      if (q.includes('FROM collections')) return [{ handle: 'men', title: 'رجالي' }];
      if (q.includes('FROM products')) {
        return [
          {
            id: 'p-cache-1',
            handle: 'cache-perfume',
            name_ar: 'عطر تجريبي',
            name_en: 'Cache Perfume',
            brand: 'Qamar',
            category: 'men',
            price: 100,
            images: ['/qamar-images/test.webp']
          }
        ];
      }
      return [];
    };

    const siteReq = {
      query: { route: 'home', mode: 'site' },
      headers: { host: 'qamar-fragrances.com', 'x-forwarded-proto': 'https', 'user-agent': 'Googlebot/2.1' }
    };
    const siteRes1 = createMockRes();
    await ogProductApi.default(siteReq, siteRes1, {
      templateHtml,
      skipTemplateFetch: true,
      sql: fakeSiteSql,
      cacheDbReads: true
    });
    const firstSiteCalls = siteSqlCalls;
    assert.ok(firstSiteCalls >= 3);
    assert.equal(siteRes1.headers['cache-control'], 'no-cache, max-age=0, must-revalidate');
    assert.equal(siteRes1.headers['vercel-cdn-cache-control'], 'public, s-maxage=600, stale-while-revalidate=1800');

    const siteRes2 = createMockRes();
    await ogProductApi.default(siteReq, siteRes2, {
      templateHtml,
      skipTemplateFetch: true,
      sql: fakeSiteSql,
      cacheDbReads: true
    });
    assert.equal(siteSqlCalls, firstSiteCalls);
    assert.equal(siteRes2.statusCode, 200);

    let prodSqlCalls = 0;
    const fakeProdSql = async (strings) => {
      prodSqlCalls += 1;
      const q = strings.join('?');
      if (q.includes('FROM products')) {
        return [
          {
            id: 'p-cache-2',
            handle: 'cached-ssr-perfume',
            name_ar: 'عطر كاش',
            name_en: 'Cached SSR Perfume',
            brand: 'Qamar',
            category: 'men',
            price: 120,
            stock_quantity: 10,
            variants: [{ label: '50ml', price: 120 }],
            images: ['/qamar-images/test.webp'],
            specs: {}
          }
        ];
      }
      if (q.includes('store_settings')) return [{ store_name_ar: 'قمر للعطور' }];
      return [];
    };

    const prodReq = {
      query: { id: 'cached-ssr-perfume', mode: 'ssr' },
      headers: { host: 'qamar-fragrances.com', 'x-forwarded-proto': 'https', 'user-agent': 'Googlebot/2.1' }
    };
    const prodRes1 = createMockRes();
    await ogProductApi.default(prodReq, prodRes1, {
      templateHtml,
      skipTemplateFetch: true,
      sql: fakeProdSql,
      cacheDbReads: true
    });
    const firstProdCalls = prodSqlCalls;
    assert.ok(firstProdCalls >= 2);
    assert.equal(prodRes1.headers['cache-control'], 'no-cache, max-age=0, must-revalidate');
    assert.equal(prodRes1.headers['vercel-cdn-cache-control'], 'public, s-maxage=600, stale-while-revalidate=1800');

    const prodRes2 = createMockRes();
    await ogProductApi.default(prodReq, prodRes2, {
      templateHtml,
      skipTemplateFetch: true,
      sql: fakeProdSql,
      cacheDbReads: true
    });
    assert.equal(prodSqlCalls, firstProdCalls);
    assert.equal(prodRes2.statusCode, 200);

    const missRes = createMockRes();
    await ogProductApi.default(
      {
        query: { id: 'nonexistent-cache-check', mode: 'ssr' },
        headers: { host: 'qamar-fragrances.com', 'x-forwarded-proto': 'https', 'user-agent': 'Googlebot/2.1' }
      },
      missRes,
      {
        templateHtml,
        skipTemplateFetch: true,
        sql: async () => [],
        cacheDbReads: true
      }
    );
    assert.equal(missRes.headers['cache-control'], 'no-cache, max-age=0, must-revalidate');
    assert.equal(missRes.headers['vercel-cdn-cache-control'], 'public, s-maxage=60, stale-while-revalidate=120');
  });
});
