import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks, stripTypeScriptTypes, createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const req = createRequire(import.meta.url);
const React = req('react');
const { renderToStaticMarkup } = req('react-dom/server');
const iconsMod = new Proxy({}, { get: (_, name) => (name === '__esModule' ? true : () => React.createElement('svg')) });

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('.') && context.parentURL?.startsWith('file:')) {
      const base = resolve(dirname(fileURLToPath(context.parentURL)), specifier);
      if (specifier.endsWith('.js') && !existsSync(base) && existsSync(base.replace(/\.js$/, '.ts'))) {
        return { url: pathToFileURL(base.replace(/\.js$/, '.ts')).href, shortCircuit: true };
      }
      if (!specifier.endsWith('.js') && !specifier.endsWith('.ts') && !existsSync(base) && existsSync(`${base}.ts`)) {
        return { url: pathToFileURL(`${base}.ts`).href, shortCircuit: true };
      }
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.startsWith('file:') && url.endsWith('.ts')) {
      const code = readFileSync(fileURLToPath(url), 'utf8');
      return {
        format: 'module',
        source: stripTypeScriptTypes(code, { mode: 'strip', sourceUrl: url }),
        shortCircuit: true
      };
    }
    return next(url, context);
  }
});

const bundleOffers = await import(pathToFileURL(resolve(ROOT, 'src/utils/bundleOffers.ts')).href);
const delivery = await import(pathToFileURL(resolve(ROOT, 'src/utils/deliveryAddress.ts')).href);
const storeApi = await import(pathToFileURL(resolve(ROOT, 'api/store.ts')).href);
const serverStore = await import(pathToFileURL(resolve(ROOT, 'server/store.ts')).href);
const whatsappCrm = await import(pathToFileURL(resolve(ROOT, 'server/whatsappCrm.ts')).href);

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

function makeItem(id, nameAr, size, price, quantity = 1) {
  return {
    product: { id, name_ar: nameAr, price, variants: [{ id: `${id}-v`, label: size, price }], size_options: [size] },
    selectedSize: size,
    variantId: `${id}-v`,
    unitPrice: price,
    quantity
  };
}

describe('Bundle Offers Pricing Engine (src/utils/bundleOffers.ts)', () => {
  test('normalizes Arabic and English perfume size labels consistently', () => {
    assert.equal(bundleOffers.normalizeSizeToken('100ml'), '100ml');
    assert.equal(bundleOffers.normalizeSizeToken('100 ml'), '100ml');
    assert.equal(bundleOffers.normalizeSizeToken('100 مل'), '100ml');
    assert.equal(bundleOffers.normalizeSizeToken('100 مللي'), '100ml');
    assert.equal(bundleOffers.normalizeSizeToken('١٠٠مل'), '100ml');
    assert.equal(bundleOffers.normalizeSizeToken('50 ملي'), '50ml');
    assert.equal(bundleOffers.normalizeSizeToken('ربع تولا'), 'ربع تولا');
  });

  test('normalizes offers, clamps invalid bounds, and clears inactive scope arrays', () => {
    const normalized = bundleOffers.normalizeBundleOffers([
      {
        id: 'offer-main',
        enabled: true,
        buy_quantity: 0,
        free_quantity: 99,
        product_scope: 'all',
        product_ids: ['p1', 'p2'],
        size_scope: 'specific',
        size_labels: ['100ml', '100 مللي', '100 ml'],
        max_applications: 0
      },
      {
        id: 'offer-main',
        enabled: false,
        buy_quantity: 2,
        free_quantity: 1,
        product_scope: 'specific',
        product_ids: ['p1', 'p1', 'p3'],
        size_scope: 'all',
        size_labels: ['50ml']
      }
    ]);

    assert.equal(normalized.length, 2);
    assert.equal(normalized[0].buy_quantity, 1);
    assert.equal(normalized[0].free_quantity, 50);
    assert.deepEqual(normalized[0].product_ids, []);
    assert.deepEqual(normalized[0].size_labels, ['100ml']);
    assert.equal(normalized[0].max_applications, null);
    assert.notEqual(normalized[1].id, normalized[0].id);
    assert.deepEqual(normalized[1].product_ids, ['p1', 'p3']);
    assert.deepEqual(normalized[1].size_labels, []);
  });

  test('Buy 2 Get 1 Free on 100ml makes the cheapest bottle free (equal or lower price)', () => {
    const offers = [{
      id: 'b2g1-100',
      title: 'عرض 2 + 1 مجاناً (100ml)',
      enabled: true,
      buy_quantity: 2,
      free_quantity: 1,
      product_scope: 'all',
      product_ids: [],
      size_scope: 'specific',
      size_labels: ['100ml']
    }];

    // Different prices: 1200, 1000, 800 -> pays 2200, gets 800 free
    const diffRes = bundleOffers.evaluateBundleOffers([
      makeItem('p1', 'عود قمر', '100ml', 1200, 1),
      makeItem('p2', 'سوفاج', '100 مللي', 1000, 1),
      makeItem('p3', 'بلو شانيل', '100 ml', 800, 1)
    ], offers);
    assert.equal(diffRes.totalDiscount, 800);
    assert.equal(diffRes.appliedOffers.length, 1);
    assert.equal(diffRes.appliedOffers[0].free_units_count, 1);
    assert.equal(diffRes.appliedOffers[0].free_items[0].product_id, 'p3');
    assert.equal(diffRes.freeUnitCountByLine['p3::100 ml'], 1);

    // Equal prices: 900 x 3 -> gets 900 free, pays 1800
    const eqRes = bundleOffers.evaluateBundleOffers([
      makeItem('p1', 'عود قمر', '100ml', 900, 3)
    ], offers);
    assert.equal(eqRes.totalDiscount, 900);
    assert.equal(eqRes.freeUnitCountByLine['p1::100ml'], 1);

    // 4 bottles: 1200, 1000, 900, 500 -> globally cheapest (500) is free!
    const fourRes = bundleOffers.evaluateBundleOffers([
      makeItem('p1', 'أ', '100ml', 1200, 1),
      makeItem('p2', 'ب', '100ml', 1000, 1),
      makeItem('p3', 'ج', '100ml', 900, 1),
      makeItem('p4', 'د', '100ml', 500, 1)
    ], offers);
    assert.equal(fourRes.totalDiscount, 500);
    assert.equal(fourRes.progress[0].missingUnits, 2);
  });

  test('supports multiples (6 bottles -> 2 cheapest free) and respects max_applications cap', () => {
    const baseOffer = {
      id: 'b2g1',
      title: 'عرض 2+1',
      enabled: true,
      buy_quantity: 2,
      free_quantity: 1,
      product_scope: 'all',
      product_ids: [],
      size_scope: 'specific',
      size_labels: ['100ml']
    };
    const items = [
      makeItem('p1', '1', '100ml', 1500),
      makeItem('p2', '2', '100ml', 1400),
      makeItem('p3', '3', '100ml', 1300),
      makeItem('p4', '4', '100ml', 700),
      makeItem('p5', '5', '100ml', 600),
      makeItem('p6', '6', '100ml', 500)
    ];
    const unlimited = bundleOffers.evaluateBundleOffers(items, [baseOffer]);
    assert.equal(unlimited.totalDiscount, 1100); // 500 + 600
    assert.equal(unlimited.appliedOffers[0].applications, 2);

    const capped = bundleOffers.evaluateBundleOffers(items, [{ ...baseOffer, max_applications: 1 }]);
    assert.equal(capped.totalDiscount, 500);
    assert.equal(capped.appliedOffers[0].applications, 1);
  });

  test('enforces size-specific, product-specific, incomplete-scope, and disabled toggles strictly', () => {
    const sizeOnly = [{
      id: 'o1',
      enabled: true,
      buy_quantity: 2,
      free_quantity: 1,
      product_scope: 'all',
      product_ids: [],
      size_scope: 'specific',
      size_labels: ['100ml']
    }];
    // Mixing 100ml and 50ml should NOT trigger the 100ml offer
    const mixed = bundleOffers.evaluateBundleOffers([
      makeItem('p1', 'أ', '100ml', 1000, 2),
      makeItem('p2', 'ب', '50ml', 600, 1)
    ], sizeOnly);
    assert.equal(mixed.totalDiscount, 0);
    assert.equal(mixed.progress[0].missingUnits, 1);

    // Product-specific offer only applies to selected product
    const prodOnly = [{
      id: 'o2',
      enabled: true,
      buy_quantity: 2,
      free_quantity: 1,
      product_scope: 'specific',
      product_ids: ['p1'],
      size_scope: 'all',
      size_labels: []
    }];
    assert.equal(
      bundleOffers.evaluateBundleOffers([makeItem('p1', 'أ', '100ml', 1000, 3)], prodOnly).totalDiscount,
      1000
    );
    assert.equal(
      bundleOffers.evaluateBundleOffers([makeItem('p2', 'ب', '100ml', 1000, 3)], prodOnly).totalDiscount,
      0
    );

    // Incomplete specific scope must never accidentally apply to all products
    const emptyScope = [{ ...prodOnly[0], product_ids: [] }];
    assert.equal(
      bundleOffers.evaluateBundleOffers([makeItem('p1', 'أ', '100ml', 1000, 3)], emptyScope).totalDiscount,
      0
    );

    // Disabled offer produces 0 discount
    const disabled = [{ ...sizeOnly[0], enabled: false }];
    assert.equal(
      bundleOffers.evaluateBundleOffers([makeItem('p1', 'أ', '100ml', 1000, 3)], disabled).totalDiscount,
      0
    );
  });

  test('never double-discounts the same bottle across multiple concurrent active offers', () => {
    const offers = [
      {
        id: 'first',
        title: 'أول',
        enabled: true,
        buy_quantity: 2,
        free_quantity: 1,
        product_scope: 'all',
        product_ids: [],
        size_scope: 'specific',
        size_labels: ['100ml']
      },
      {
        id: 'second',
        title: 'ثاني',
        enabled: true,
        buy_quantity: 2,
        free_quantity: 1,
        product_scope: 'all',
        product_ids: [],
        size_scope: 'all',
        size_labels: []
      }
    ];
    const evalRes = bundleOffers.evaluateBundleOffers([
      makeItem('p1', 'أ', '100ml', 1000, 3)
    ], offers);
    assert.equal(evalRes.totalDiscount, 1000);
    assert.equal(evalRes.appliedOffers.length, 1);
  });

  test('builds natural Arabic progress and rule messages without mentioning lowest/cheapest price', () => {
    const offer21 = {
      id: 'b2g1-100',
      title: 'عرض 2+1',
      enabled: true,
      buy_quantity: 2,
      free_quantity: 1,
      product_scope: 'all',
      product_ids: [],
      size_scope: 'specific',
      size_labels: ['100ml']
    };
    const oneBottle = bundleOffers.evaluateBundleOffers([makeItem('p1', 'أ', '100ml', 1000, 1)], [offer21]);
    assert.equal(
      bundleOffers.getOfferProgressMessage(oneBottle.progress[0]),
      'أضف واحدة كمان (100ml) للحصول على الثالثة مجاناً!'
    );

    const twoBottles = bundleOffers.evaluateBundleOffers([makeItem('p1', 'أ', '100ml', 1000, 2)], [offer21]);
    assert.equal(
      bundleOffers.getOfferProgressMessage(twoBottles.progress[0]),
      'أضف الثالثة (100ml) للحصول عليها مجاناً!'
    );

    const ruleMsg = bundleOffers.getOfferRuleExplanation(offer21);
    assert.doesNotMatch(ruleMsg, /الأقل|الأرخص|أغلى/);
    assert.match(ruleMsg, /الثالثة مجاناً/);

    const offer31 = { ...offer21, buy_quantity: 3, free_quantity: 1, size_labels: ['50ml'] };
    const threeBottles = bundleOffers.evaluateBundleOffers([makeItem('p1', 'أ', '50ml', 600, 3)], [offer31]);
    assert.equal(
      bundleOffers.getOfferProgressMessage(threeBottles.progress[0]),
      'أضف الرابعة (50ml) للحصول عليها مجاناً!'
    );

    const detailsSrc = readFileSync(resolve(ROOT, 'src/pages/ProductDetails.tsx'), 'utf8');
    assert.doesNotMatch(detailsSrc, /varOffers\[0\]\.buy_quantity\}\+\{varOffers\[0\]\.free_quantity\} هدية/);
  });
});

describe('Server RBAC, Order Validation, Notes Persistence & UI for Bundle Offers', () => {
  test('saveBundleOffers enforces RBAC (customer blocked, offers staff allowed, settings blocked for offers-only staff)', async () => {
    let savedSettings = { store_name_ar: 'قمر للعطور', bundle_offers: [] };
    const mockStore = {
      getStoreSettings: async () => savedSettings,
      updateStoreSettings: async next => {
        savedSettings = next;
        return { success: true };
      }
    };
    const mockSql = async () => [];
    const reqObj = { method: 'POST', headers: { host: 'qamar-fragrances.com' } };
    const resObj = { setHeader() {} };
    const offersPayload = [{
      id: 'b2g1-100',
      title: '2 + 1 مجاناً 100ml',
      enabled: true,
      buy_quantity: 2,
      free_quantity: 1,
      product_scope: 'all',
      size_scope: 'specific',
      size_labels: ['100ml']
    }];

    await assert.rejects(
      () => storeApi.execute(reqObj, resObj, { method: 'saveBundleOffers', args: [offersPayload] }, { user: { id: 'c1', role: 'customer', admin_permissions: [] }, sql: mockSql, store: mockStore }),
      err => err.status === 403
    );

    const offersStaff = { id: 's1', name: 'Staff', role: 'customer', admin_permissions: ['offers'] };
    const savedRes = await storeApi.execute(reqObj, resObj, { method: 'saveBundleOffers', args: [offersPayload] }, { user: offersStaff, sql: mockSql, store: mockStore });
    assert.equal(savedRes.success, true);
    assert.equal(savedSettings.bundle_offers.length, 1);
    assert.equal(savedSettings.bundle_offers[0].enabled, true);

    await assert.rejects(
      () => storeApi.execute(reqObj, resObj, { method: 'updateStoreSettings', args: [{ store_name_ar: 'Hack' }] }, { user: offersStaff, sql: mockSql, store: mockStore }),
      err => err.status === 403
    );
  });

  test('createOrder validates bundle offer discount server-side and rejects tampered totals', async () => {
    const dbProducts = [
      { id: 'p1', name_ar: 'عود قمر', price: 1200, stock_quantity: 10, is_active: true, variants: [{ id: 'v1', label: '100ml', price: 1200 }] },
      { id: 'p2', name_ar: 'سوفاج', price: 1000, stock_quantity: 10, is_active: true, variants: [{ id: 'v2', label: '100ml', price: 1000 }] },
      { id: 'p3', name_ar: 'بلو', price: 800, stock_quantity: 10, is_active: true, variants: [{ id: 'v3', label: '100ml', price: 800 }] }
    ];
    let insertedOrderPayload = null;
    const mockSql = Object.assign(
      async strings => {
        const q = strings.join(' ');
        if (q.includes('FROM products WHERE id = ANY')) return dbProducts;
        return [];
      },
      {
        query: async (_q, params) => {
          insertedOrderPayload = JSON.parse(params[0]);
          return [{ id: insertedOrderPayload.id }];
        }
      }
    );
    const mockStore = {
      getStoreSettings: async () => ({
        shipping_fee: 60,
        bundle_offers: [{
          id: 'b2g1-100',
          title: 'عرض 2+1 (100ml)',
          enabled: true,
          buy_quantity: 2,
          free_quantity: 1,
          product_scope: 'all',
          size_scope: 'specific',
          size_labels: ['100ml']
        }]
      })
    };
    const items = [
      makeItem('p1', 'عود قمر', '100ml', 1200),
      makeItem('p2', 'سوفاج', '100ml', 1000),
      makeItem('p3', 'بلو', '100ml', 800)
    ];
    items[0].variantId = 'v1';
    items[1].variantId = 'v2';
    items[2].variantId = 'v3';

    const baseOrder = {
      id: 'ord-test-1234',
      order_number: 'QMR-2026-998877',
      customer_name: 'أحمد علي',
      customer_phone: '01012345678',
      governorate: 'الدقهلية - المنصورة',
      address_details: 'شارع الجيش',
      items,
      subtotal: 3000,
      shipping_fee: 60,
      payment_method: 'cod'
    };
    const reqObj = { method: 'POST', headers: { host: 'qamar-fragrances.com' } };
    const resObj = { setHeader() {}, getHeader() { return undefined; } };
    const deps = { sql: mockSql, store: mockStore, skipBotId: true, skipRateLimit: true, user: null };

    // Tampered discount (claims 2000 discount instead of 800) -> rejected!
    await assert.rejects(
      () => storeApi.execute(reqObj, resObj, { method: 'createOrder', args: [{ ...baseOrder, discount: 2000, total: 1060 }] }, deps),
      err => err.status === 400
    );

    // Legitimate discounted total (3000 - 800 + 60 = 2260) -> accepted!
    const ok = await storeApi.execute(reqObj, resObj, { method: 'createOrder', args: [{ ...baseOrder, discount: 800, total: 2260 }] }, deps);
    assert.equal(ok, true);
    assert.equal(insertedOrderPayload.subtotal, 3000);
    assert.equal(insertedOrderPayload.discount, 800);
    assert.equal(insertedOrderPayload.total, 2260);
    assert.equal(insertedOrderPayload.applied_offers.length, 1);

    // Notes round-trip & mapRowToOrder preserves discount and applied_offers
    const encoded = delivery.encodeDeliveryNotes(insertedOrderPayload);
    const decoded = delivery.decodeDeliveryNotes(encoded);
    assert.equal(decoded.discount, 800);
    assert.equal(decoded.applied_offers.length, 1);

    const mapped = serverStore.mapRowToOrder({
      id: 'ord-test-1234',
      order_number: 'QMR-2026-998877',
      notes: encoded,
      subtotal: 3000,
      shipping_fee: 60,
      total: 2260,
      items
    });
    assert.equal(mapped.discount, 800);
    assert.equal(mapped.applied_offers.length, 1);

    // WhatsApp message includes discount line
    const waText = whatsappCrm.buildServerOrderWhatsAppMessage('order_confirmed', mapped, {});
    assert.match(waText, /خصم العروض/);
    assert.match(waText, /-800/);
  });

  test('OffersPanel & Home render active bundle offers cleanly', () => {
    const arabicMod = loadTsxComponent('src/utils/arabicNumbers.ts', {});
    const offersMod = loadTsxComponent('src/utils/bundleOffers.ts', {});
    const { OffersPanel } = loadTsxComponent('src/pages/admin/OffersPanel.tsx', {
      react: React,
      'lucide-react': iconsMod,
      '../../context/StoreContext': {
        useStore: () => ({
          products: [
            { id: 'p1', name_ar: 'عود قمر', name_en: 'Oud Qamar', brand: 'Qamar', price: 1000, size_options: ['100ml'], variants: [{ id: 'v1', label: '100ml', price: 1000 }], images: [] }
          ],
          settings: {
            bundle_offers: [{
              id: 'b2g1-100',
              title: 'عرض اشترِ 2 واحصل على 1 هدية (100ml)',
              enabled: true,
              buy_quantity: 2,
              free_quantity: 1,
              product_scope: 'all',
              product_ids: [],
              size_scope: 'specific',
              size_labels: ['100ml'],
              show_banner: true
            }]
          },
          saveBundleOffers: async o => o,
          refreshSettings: async () => null
        })
      },
      '../../utils/bundleOffers': offersMod,
      '../../utils/arabicNumbers': arabicMod,
      '../../hooks/useDebounce': { useDebounce: v => v }
    });

    const panelHtml = renderToStaticMarkup(React.createElement(OffersPanel));
    assert.match(panelHtml, /data-testid="toggle-offer-b2g1-100"/);
    assert.match(panelHtml, /data-testid="btn-quick-offer-2plus1-100ml"/);
    assert.match(panelHtml, /مفعّل \(اضغط للإيقاف\)/);
    assert.match(panelHtml, /حاسبة تجربة العرض مباشرة/);

    const deliveryMod = loadTsxComponent('src/utils/deliveryAddress.ts', {});
    const waMod = loadTsxComponent('src/utils/whatsappService.ts', { './deliveryAddress': deliveryMod });
    const locMod = loadTsxComponent('src/utils/storeLocation.js', {});
    const { Home } = loadTsxComponent('src/pages/Home.tsx', {
      react: React,
      'lucide-react': iconsMod,
      '../context/StoreContext': {
        buildShopPath: () => '/ar/shop',
        useStore: () => ({
          products: [],
          collections: [],
          settings: {
            address_ar: 'المنصورة',
            bundle_offers: [{
              id: 'b2g1-100',
              title: 'عرض اشترِ 2 واحصل على 1 هدية (100ml)',
              enabled: true,
              buy_quantity: 2,
              free_quantity: 1,
              product_scope: 'all',
              product_ids: [],
              size_scope: 'specific',
              size_labels: ['100ml'],
              show_banner: true
            }]
          },
          isCatalogLoading: false,
          recentlyViewedIds: [],
          clearRecentlyViewed: () => {},
          navigate: () => {}
        })
      },
      '../components/ProductCard': { ProductCard: () => React.createElement('div') },
      '../components/Skeletons': { CollectionStripSkeleton: () => React.createElement('div'), ProductGridSkeleton: () => React.createElement('div') },
      '../utils/whatsappService': waMod,
      '../utils/storeLocation.js': locMod,
      '../utils/bundleOffers': offersMod
    });
    const homeHtml = renderToStaticMarkup(React.createElement(Home));
    assert.match(homeHtml, /data-testid="home-bundle-offers-banner"/);
    assert.match(homeHtml, /عرض اشترِ 2 واحصل على 1 هدية \(100ml\)/);
  });
});
