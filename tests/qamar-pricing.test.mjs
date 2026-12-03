import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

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

const pricing = await import(pathToFileURL(resolve(ROOT, 'src/utils/pricing.ts')).href);
const metaFeedApi = await import(pathToFileURL(resolve(ROOT, 'api/meta-feed.js')).href);
const serverStore = await import(pathToFileURL(resolve(ROOT, 'server/store.ts')).href);

describe('Pricing & Discount Helpers (src/utils/pricing.ts)', () => {
  test('calculates discount percentage accurately from original and selling prices', () => {
    assert.equal(pricing.calcDiscountPercentage(1000, 800), 20);
    assert.equal(pricing.calcDiscountPercentage(650, 520), 20);
    assert.equal(pricing.calcDiscountPercentage(650, 550), 15);
    assert.equal(pricing.calcDiscountPercentage(100, 100), null);
    assert.equal(pricing.calcDiscountPercentage(100, 120), null);
    assert.equal(pricing.calcDiscountPercentage(null, 100), null);
    assert.equal(pricing.calcDiscountPercentage(1000, 999), 1);
  });

  test('computes selling price and reverse discount value in both % and EGP amount modes', () => {
    assert.equal(pricing.calcPriceFromDiscount(650, 'pct', 20), 520);
    assert.equal(pricing.calcPriceFromDiscount(650, 'amount', 150), 500);
    assert.equal(pricing.calcPriceFromDiscount(100, 'amount', 500), 1);
    assert.equal(pricing.calcPriceFromDiscount(100, 'pct', 0), 100);

    assert.equal(pricing.calcDiscountValue(650, 520, 'pct'), 20);
    assert.equal(pricing.calcDiscountValue(650, 520, 'amount'), 130);
    assert.equal(pricing.calcDiscountValue(650, 650, 'amount'), 0);
  });

  test('summarizes discounts accurately without mispairing starting price with larger-variant compareAt', () => {
    const partialDiscountPerfume = {
      id: 'p-partial',
      price: 95,
      variants: [
        { id: 'v5', label: '5ml', price: 95, compareAtPrice: null },
        { id: 'v50', label: '50ml', price: 520, compareAtPrice: 650 },
        { id: 'v100', label: '100ml', price: 900, compareAtPrice: 1200 }
      ]
    };

    const summary = pricing.getProductDiscountSummary(partialDiscountPerfume);
    assert.equal(summary.startingPrice, 95);
    assert.equal(summary.startingOriginalPrice, null);
    assert.equal(summary.startingDiscountPct, null);
    assert.equal(summary.maxDiscountPct, 25);
    assert.equal(summary.hasPartialVariantDiscounts, true);

    const singleDiscountProduct = {
      id: 'p-single',
      price: 700,
      original_price: 850,
      variants: []
    };
    const singleSummary = pricing.getProductDiscountSummary(singleDiscountProduct);
    assert.equal(singleSummary.startingPrice, 700);
    assert.equal(singleSummary.startingOriginalPrice, 850);
    assert.equal(singleSummary.startingDiscountPct, 18);
    assert.equal(singleSummary.maxDiscountPct, 18);
    assert.equal(singleSummary.hasPartialVariantDiscounts, false);
  });

  test('normalizes product pricing and clears invalid compareAtPrice / original_price', () => {
    const normalized = pricing.normalizeProductPricing({
      id: 'p1',
      price: 1200,
      original_price: 999,
      variants: [
        { id: 'v1', label: '50ml', price: 650, compareAtPrice: 600 },
        { id: 'v2', label: '100ml', price: 960, compareAtPrice: 1200 }
      ]
    });

    assert.equal(normalized.price, 650);
    assert.equal(normalized.original_price, undefined);
    assert.equal(normalized.discount_percentage, undefined);
    assert.equal(normalized.variants[0].compareAtPrice, null);
    assert.equal(normalized.variants[1].compareAtPrice, 1200);
  });

  test('resolves cart item compareAtPrice for variants and single-price items', () => {
    const product = {
      id: 'p1',
      price: 95,
      variants: [
        { id: 'v5', label: '5ml', price: 95, compareAtPrice: null },
        { id: 'v100', label: '100ml', price: 960, compareAtPrice: 1200 }
      ]
    };
    assert.equal(
      pricing.getCartItemCompareAtPrice({ product, quantity: 1, selectedSize: '100ml', variantId: 'v100', unitPrice: 960 }),
      1200
    );
    assert.equal(
      pricing.getCartItemCompareAtPrice({ product, quantity: 1, selectedSize: '5ml', variantId: 'v5', unitPrice: 95 }),
      null
    );
  });

  test('detects 50ml and 100ml sizes and builds calm value copy', () => {
    assert.equal(pricing.parseHighlightVolumeMl('50ml'), 50);
    assert.equal(pricing.parseHighlightVolumeMl('100 ml'), 100);
    assert.equal(pricing.parseHighlightVolumeMl('5ml'), null);

    assert.match(
      pricing.getLargerSizesValueNote([{ id: '1', label: '50ml', price: 650 }, { id: '2', label: '100ml', price: 1200 }]),
      /50ml.*100ml.*توفير أقصى/
    );
    assert.match(
      pricing.getLargerSizesValueNote([{ id: '1', label: '50ml', price: 650 }]),
      /50ml.*توفير أقصى/
    );
    assert.equal(
      pricing.getLargerSizesValueNote([{ id: '1', label: '5ml', price: 95 }, { id: '2', label: '10ml', price: 175 }]),
      null
    );
  });
});

describe('Server Store & Feed Integration for Discounts', () => {
  test('prepareProductInsert preserves discounted variant compareAtPrice and clears stale single original_price', () => {
    const preparedSingleCleared = serverStore.prepareProductInsert({
      id: 'p-single',
      name_ar: 'فواحة',
      price: 850,
      original_price: 800,
      variants: [],
      specs: { product_kind: 'single' }
    });
    assert.equal(preparedSingleCleared.price, 850);
    assert.equal(preparedSingleCleared.originalPrice, null);

    const preparedPerfume = serverStore.prepareProductInsert({
      id: 'p-perfume',
      name_ar: 'عطر قمر',
      price: 80,
      variants: [
        { id: 'v5', label: '5ml', price: 80, compareAtPrice: 100 },
        { id: 'v100', label: '100ml', price: 900, compareAtPrice: 1200 }
      ]
    });
    assert.equal(preparedPerfume.price, 80);
    assert.equal(preparedPerfume.originalPrice, 100);
    assert.equal(preparedPerfume.variants[1].compareAtPrice, 1200);
  });

  test('meta-feed.js emits g:price + g:sale_price for discounted items and omits sale_price when not discounted', async () => {
    const products = [
      {
        id: 'p-sale',
        handle: 'oud-sale',
        name_ar: 'عود قمر',
        brand: 'Qamar Fragrances',
        price: 520,
        old_price: 650,
        stock_quantity: 15,
        images: ['/qamar-images/img1.webp'],
        variants: [
          { id: 'v50', label: '50ml', price: 520, compareAtPrice: 650 },
          { id: 'v100', label: '100ml', price: 1200, compareAtPrice: null }
        ],
        specs: {}
      }
    ];

    let xmlOut = '';
    await metaFeedApi.default(
      { url: '/api/meta-feed?format=xml', headers: { host: 'qamarfragrances.com', 'x-forwarded-proto': 'https' } },
      { setHeader() {}, status() { return this; }, send(b) { xmlOut = b; return this; } },
      { products }
    );
    assert.match(xmlOut, /<g:price>650\.00 EGP<\/g:price>\s*<g:sale_price>520\.00 EGP<\/g:sale_price>/);
    assert.match(xmlOut, /<g:price>1200\.00 EGP<\/g:price>/);

    let csvOut = '';
    await metaFeedApi.default(
      { url: '/api/meta-feed?format=csv', headers: { host: 'qamarfragrances.com', 'x-forwarded-proto': 'https' } },
      { setHeader() {}, status() { return this; }, send(b) { csvOut = b; return this; } },
      { products }
    );
    assert.match(csvOut, /id,title,description,availability,condition,price,link,image_link,additional_image_link,brand,google_product_category,sale_price/);
    assert.match(csvOut, /"650\.00 EGP"/);
    assert.match(csvOut, /"520\.00 EGP"/);
  });
});
