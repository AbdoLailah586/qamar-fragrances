import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const req = createRequire(import.meta.url);
const React = req('react');
const { renderToStaticMarkup } = req('react-dom/server');
const iconsMod = new Proxy({}, { get: (_, name) => (name === '__esModule' ? true : () => React.createElement('svg')) });

function loadTsxComponent(relPath, mocks) {
  const source = readFileSync(resolve(ROOT, relPath), 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true
    }
  }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', transpiled)(id => mocks[id] || req(id), mod, mod.exports);
  return mod.exports;
}

describe('Storefront UX, Favicons, Google Site Name, Copy Freedom & Mini-Cart Updates', () => {
  test('removes all copy, selection, drag, and right-click blocks across storefront files', () => {
    assert.equal(existsSync(resolve(ROOT, 'src/components/ContentProtection.tsx')), false);
    const appSrc = readFileSync(resolve(ROOT, 'src/App.tsx'), 'utf8');
    const cssSrc = readFileSync(resolve(ROOT, 'src/index.css'), 'utf8');
    const homeSrc = readFileSync(resolve(ROOT, 'src/pages/Home.tsx'), 'utf8');
    const cardSrc = readFileSync(resolve(ROOT, 'src/components/ProductCard.tsx'), 'utf8');
    const detailsSrc = readFileSync(resolve(ROOT, 'src/pages/ProductDetails.tsx'), 'utf8');
    const lightboxSrc = readFileSync(resolve(ROOT, 'src/components/ProductImageLightbox.tsx'), 'utf8');

    assert.doesNotMatch(appSrc, /ContentProtection|qamar-no-copy/);
    assert.doesNotMatch(cssSrc, /qamar-no-copy|user-select:\s*none/);
    for (const src of [homeSrc, cardSrc, detailsSrc, lightboxSrc]) {
      assert.doesNotMatch(src, /onContextMenu|draggable=\{false\}|onDragStart/);
    }
    assert.doesNotMatch(detailsSrc, /className="absolute inset-0 z-\[3\]/);
  });

  test('provides crisp multi-size favicons, ICO file, and unified قمر للعطور Site Name metadata', async () => {
    const requiredIcons = [
      'public/favicon.ico',
      'public/pwa/favicon-48.png',
      'public/pwa/favicon-96.png',
      'public/pwa/favicon-144.png',
      'public/pwa/favicon-192.png',
      'public/pwa/icon-192.png',
      'public/pwa/icon-512.png',
      'public/pwa/apple-touch-icon.png'
    ];
    for (const rel of requiredIcons) {
      assert.ok(existsSync(resolve(ROOT, rel)), `Missing icon file: ${rel}`);
    }

    const icoBuf = readFileSync(resolve(ROOT, 'public/favicon.ico'));
    assert.equal(icoBuf.readUInt16LE(0), 0);
    assert.equal(icoBuf.readUInt16LE(2), 1); // ICO type
    assert.ok(icoBuf.readUInt16LE(4) >= 3, 'favicon.ico should contain 16/32/48 sizes');

    const indexHtml = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    assert.match(indexHtml, /<meta property="og:site_name" content="قمر للعطور" \/>/);
    assert.match(indexHtml, /<link rel="icon" href="\/favicon\.ico" sizes="48x48" \/>/);
    assert.match(indexHtml, /sizes="48x48" href="\/pwa\/favicon-48\.png"/);
    assert.match(indexHtml, /sizes="96x96" href="\/pwa\/favicon-96\.png"/);
    assert.match(indexHtml, /sizes="144x144" href="\/pwa\/favicon-144\.png"/);
    assert.match(indexHtml, /sizes="192x192" href="\/pwa\/favicon-192\.png"/);

    const vercelCfg = JSON.parse(readFileSync(resolve(ROOT, 'vercel.json'), 'utf8'));
    const spaRewrite = vercelCfg.rewrites.find(r => r.destination === '/index.html');
    assert.match(spaRewrite.source, /favicon\\\.ico\$/);

    const manifest = JSON.parse(readFileSync(resolve(ROOT, 'public/manifest.webmanifest'), 'utf8'));
    assert.equal(manifest.name, 'قمر للعطور');
    assert.equal(manifest.short_name, 'قمر للعطور');

    const ogProductApi = await import(pathToFileURL(resolve(ROOT, 'api/og-product.js')).href);
    const res = {
      statusCode: 200,
      headers: {},
      body: '',
      setHeader(k, v) { this.headers[k] = v; },
      status(c) { this.statusCode = c; return this; },
      send(b) { this.body = b; return this; }
    };
    await ogProductApi.default(
      {
        query: { route: 'home', mode: 'site' },
        headers: { host: 'qamar-fragrances.com', 'x-forwarded-proto': 'https', 'user-agent': 'Googlebot/2.1' }
      },
      res,
      {
        templateHtml: indexHtml,
        skipTemplateFetch: true,
        settings: { store_name_ar: 'قمر للعطور' },
        collections: [],
        products: []
      }
    );
    assert.match(res.body, /<meta property="og:site_name" content="قمر للعطور" \/>/);
    assert.match(res.body, /"@type":"WebSite","name":"قمر للعطور","alternateName":\["Qamar Fragrances"\],"url":"https:\/\/qamar-fragrances\.com\/"/);
  });

  test('storeLocation.js validates and resolves Google Maps URLs safely', async () => {
    const loc = await import(pathToFileURL(resolve(ROOT, 'src/utils/storeLocation.js')).href);
    assert.equal(loc.isSafeStoreMapsUrl('https://maps.app.goo.gl/xyz123'), true);
    assert.equal(loc.isSafeStoreMapsUrl('https://www.google.com/maps?q=31.04,31.37'), true);
    assert.equal(loc.isSafeStoreMapsUrl('javascript:alert(1)'), false);
    assert.equal(loc.isSafeStoreMapsUrl('https://evil.example/maps'), false);

    assert.equal(
      loc.resolveStoreMapsUrl({ store_maps_url: 'https://maps.app.goo.gl/customPin' }),
      'https://maps.app.goo.gl/customPin'
    );
    assert.equal(
      loc.resolveStoreMapsUrl({ store_maps_url: 'javascript:alert(1)' }),
      'https://maps.app.goo.gl/o2gi1iCL5DnNUYxM6'
    );
    assert.equal(
      loc.resolveStoreMapsUrl({ address_ar: 'المنصورة - شارع الإمام محمد عبده - في مقدمة شارع المدارس' }),
      'https://maps.app.goo.gl/o2gi1iCL5DnNUYxM6'
    );
  });

  test('Footer removes breach/unsubscribe links, links phone to WhatsApp, links address to Maps, and renders payment badges', async () => {
    const arabicMod = loadTsxComponent('src/utils/arabicNumbers.ts', {});
    const deliveryMod = loadTsxComponent('src/utils/deliveryAddress.ts', {});
    const waMod = loadTsxComponent('src/utils/whatsappService.ts', {
      './deliveryAddress': deliveryMod
    });
    const locMod = await import(pathToFileURL(resolve(ROOT, 'src/utils/storeLocation.js')).href);

    const { Footer } = loadTsxComponent('src/components/Footer.tsx', {
      react: React,
      'lucide-react': iconsMod,
      '../context/StoreContext': {
        useStore: () => ({
          settings: {
            address_ar: 'المنصورة - شارع الإمام محمد عبده - فى مقدمة شارع المدارس',
            store_maps_url: 'https://maps.app.goo.gl/QamarShop123',
            phone: '+20 10 03732029',
            whatsapp_number: '201003732029',
            email: 'qamaraboalnaga@gmail.com'
          },
          navigate: () => {}
        })
      },
      './PwaControls': { InstallAppButton: () => React.createElement('button', null, 'PWA') },
      './SocialIcons': { SocialIconLinks: () => React.createElement('div', null, 'SOCIAL') },
      '../utils/arabicNumbers': arabicMod,
      '../utils/whatsappService': waMod,
      '../utils/storeLocation.js': locMod
    });

    const html = renderToStaticMarkup(React.createElement(Footer));
    assert.doesNotMatch(html, /report-breach|الإبلاغ عن حادث أمني/);
    assert.doesNotMatch(html, /unsubscribe|إلغاء الاشتراك التسويقي/);
    assert.match(html, /href="https:\/\/api\.whatsapp\.com\/send\?phone=201003732029"[^>]*data-testid="footer-phone-link"/);
    assert.match(html, /href="https:\/\/maps\.app\.goo\.gl\/QamarShop123"[^>]*data-testid="footer-address-link"/);
    assert.match(html, /data-testid="footer-payment-methods"/);
    assert.match(html, /VISA/);
    assert.match(html, /Mastercard/);
    assert.match(html, /Meeza/);
    assert.match(html, /فودافون كاش/);
    assert.match(html, /InstaPay/);
    assert.match(html, /الدفع عند الاستلام/);
  });

  test('Home renders store visit invitation banner with clean map button at the top of the page', async () => {
    const deliveryMod = loadTsxComponent('src/utils/deliveryAddress.ts', {});
    const waMod = loadTsxComponent('src/utils/whatsappService.ts', {
      './deliveryAddress': deliveryMod
    });
    const locMod = await import(pathToFileURL(resolve(ROOT, 'src/utils/storeLocation.js')).href);
    const offersMod = loadTsxComponent('src/utils/bundleOffers.ts', {});

    const { Home } = loadTsxComponent('src/pages/Home.tsx', {
      react: React,
      'lucide-react': iconsMod,
      '../context/StoreContext': {
        buildShopPath: () => '/ar/shop',
        useStore: () => ({
          products: [],
          collections: [],
          settings: {
            address_ar: 'المنصورة - شارع الإمام محمد عبده - فى مقدمة شارع المدارس',
            store_maps_url: 'https://maps.app.goo.gl/QamarMansoura',
            hero_heading: 'عطور محاكاة فاخرة',
            hero_subheading: 'ثبات وفوحان',
            whatsapp_number: '201003732029'
          },
          isCatalogLoading: false,
          recentlyViewedIds: [],
          clearRecentlyViewed: () => {},
          navigate: () => {}
        })
      },
      '../components/ProductCard': { ProductCard: () => React.createElement('div') },
      '../components/Skeletons': {
        CollectionStripSkeleton: () => React.createElement('div'),
        ProductGridSkeleton: () => React.createElement('div')
      },
      '../utils/whatsappService': waMod,
      '../utils/storeLocation.js': locMod,
      '../utils/bundleOffers': offersMod
    });

    const html = renderToStaticMarkup(React.createElement(Home));
    assert.match(html, /data-testid="home-store-visit-banner"/);
    assert.match(html, /تنورونا في فرع قمر للعطور/);
    assert.match(html, /href="https:\/\/maps\.app\.goo\.gl\/QamarMansoura"[^>]*data-testid="home-store-maps-btn"/);
    assert.match(html, /موقع المحل على الخريطة/);
    assert.match(html, /data-testid="home-egypt-seo-faq"/);
    assert.ok(html.indexOf('home-store-visit-banner') < html.indexOf('<h1'));
  });

  test('FloatingWhatsAppButton, MiniCartBar, and ProductDetails sticky quick-bar render cleanly', async () => {
    const arabicMod = loadTsxComponent('src/utils/arabicNumbers.ts', {});
    const deliveryMod = loadTsxComponent('src/utils/deliveryAddress.ts', {});
    const waMod = loadTsxComponent('src/utils/whatsappService.ts', {
      './deliveryAddress': deliveryMod
    });

    const { FloatingWhatsAppButton } = loadTsxComponent('src/components/FloatingWhatsAppButton.tsx', {
      react: React,
      '../context/StoreContext': {
        useStore: () => ({
          settings: { whatsapp_number: '201003732029', phone: '+20 10 03732029' },
          currentTab: 'home',
          isProductStickyBarVisible: false,
          isMiniCartOpen: false
        })
      },
      '../utils/whatsappService': waMod
    });
    const waHtml = renderToStaticMarkup(React.createElement(FloatingWhatsAppButton));
    assert.match(waHtml, /data-testid="floating-whatsapp-btn"/);
    assert.match(waHtml, /left-4 md:left-6/);
    assert.match(waHtml, /https:\/\/api\.whatsapp\.com\/send\?phone=201003732029/);

    const { MiniCartBar } = loadTsxComponent('src/components/MiniCartBar.tsx', {
      react: React,
      'lucide-react': iconsMod,
      '../context/StoreContext': {
        useStore: () => ({
          cart: [
            {
              product: { id: 'p1', name_ar: 'سوفاج ديور', images: ['/qamar-images/test.webp'], price: 250 },
              quantity: 2,
              selectedSize: '50ml',
              unitPrice: 250
            }
          ],
          cartCount: 2,
          cartSubtotal: 500,
          isMiniCartOpen: true,
          setIsMiniCartOpen: () => {},
          isProductStickyBarVisible: false,
          currentTab: 'product',
          updateCartQuantity: () => {},
          removeFromCart: () => {},
          navigate: () => {}
        })
      },
      '../utils/arabicNumbers': arabicMod,
      '../utils/imageFallback': { handleProductImageError: () => {} },
      '../utils/bundleOffers': { getOfferProgressMessage: () => '' }
    });
    const miniHtml = renderToStaticMarkup(React.createElement(MiniCartBar));
    assert.match(miniHtml, /data-testid="mini-cart-bar"/);
    assert.match(miniHtml, /سوفاج ديور/);
    assert.match(miniHtml, /mini-cart-continue-btn/);
    assert.match(miniHtml, /mini-cart-view-btn/);
    assert.match(miniHtml, /mini-cart-checkout-btn/);
    assert.match(miniHtml, /استمرار/);
    assert.match(miniHtml, /معاينة السلة/);
    assert.match(miniHtml, /إتمام الطلب/);

    const storeCtxSrc = readFileSync(resolve(ROOT, 'src/context/StoreContext.tsx'), 'utf8');
    const addToCartBlock = storeCtxSrc.slice(
      storeCtxSrc.indexOf('const addToCart ='),
      storeCtxSrc.indexOf('const buyNow =')
    );
    assert.match(addToCartBlock, /setIsMiniCartOpen\(true\)/);
    assert.doesNotMatch(addToCartBlock, /setIsCartOpen\(true\)/);

    const detailsSrc = readFileSync(resolve(ROOT, 'src/pages/ProductDetails.tsx'), 'utf8');
    assert.match(detailsSrc, /product-sticky-quick-bar/);
    assert.match(detailsSrc, /sticky-add-to-cart-btn/);
    assert.match(detailsSrc, /sticky-buy-now-btn/);

    const indexHtml = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    const seoTsSrc = readFileSync(resolve(ROOT, 'src/utils/seo.ts'), 'utf8');
    assert.match(seoTsSrc, /Mo-Su 00:00-23:59/);
    assert.match(indexHtml, /<link rel="canonical" href="https:\/\/qamar-fragrances\.com\/" \/>/);
    assert.match(indexHtml, /<meta property="og:url" content="https:\/\/qamar-fragrances\.com\/" \/>/);
    assert.match(storeCtxSrc, /currentTab === 'home'\s*\?\s*'\/'/);
  });
});
