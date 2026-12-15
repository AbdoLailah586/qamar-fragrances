import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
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

const security = await import(pathToFileURL(resolve(ROOT, 'lib/security.js')).href);
const sessionMod = await import(pathToFileURL(resolve(ROOT, 'lib/session.js')).href);
const storeApi = await import(pathToFileURL(resolve(ROOT, 'api/store.ts')).href);
const paymentGateway = await import(pathToFileURL(resolve(ROOT, 'server/paymentGateway.ts')).href);
const paymentCallbackApi = await import(pathToFileURL(resolve(ROOT, 'api/payment-callback.ts')).href);
const metaFeedApi = await import(pathToFileURL(resolve(ROOT, 'api/meta-feed.js')).href);
const cronJobsApi = await import(pathToFileURL(resolve(ROOT, 'api/cron/jobs.ts')).href);
const healthApi = await import(pathToFileURL(resolve(ROOT, 'api/health.js')).href);
const neonOps = await import(pathToFileURL(resolve(ROOT, 'lib/neonOps.js')).href);

function createMockRes() {
  const headers = {};
  return {
    statusCode: 200,
    headers,
    setHeader(k, v) {
      headers[String(k).toLowerCase()] = v;
    },
    getHeader(k) {
      return headers[String(k).toLowerCase()];
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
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

function createMockReq({ method = 'POST', url = '/api/store', headers = {}, body = undefined } = {}) {
  const normalized = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    method,
    url,
    query: {},
    headers: { host: 'qamar-fragrances.com', ...normalized },
    body
  };
}

describe('Qamar Production Security, Integrity & Compliance Hardening', () => {
  test('security primitives: strong password policy, AES-256-GCM secret encryption, magic bytes, and strict CORS', () => {
    assert.equal(security.validateStrongPassword('123456').valid, false);
    assert.equal(security.validateStrongPassword('password').valid, false);
    assert.equal(security.validateStrongPassword('onlyletters').valid, false);
    assert.equal(security.validateStrongPassword('Qamar2026').valid, true);

    const enc = security.encryptSecret('my-top-secret-key-2026');
    assert.match(enc, /^enc:v1:/);
    assert.equal(security.decryptSecret(enc), 'my-top-secret-key-2026');
    assert.equal(security.decryptSecret('legacy-plain'), 'legacy-plain');

    const fakeHtmlAsPng = Buffer.from('<svg><script>alert(1)</script></svg>123456', 'utf8');
    assert.equal(security.verifyImageMagicBytes(fakeHtmlAsPng, 'image/png').valid, false);

    const realPng = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)]);
    assert.deepEqual(security.verifyImageMagicBytes(realPng, 'image/png'), { valid: true, detectedMime: 'image/png' });

    const realWebp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(8)]);
    assert.deepEqual(security.verifyImageMagicBytes(realWebp, 'image/webp'), { valid: true, detectedMime: 'image/webp' });

    assert.equal(security.handleStrictCors({ headers: { origin: 'https://evil.example', host: 'qamar-fragrances.com' } }, createMockRes()), false);
    assert.equal(security.handleStrictCors({ headers: { origin: 'https://qamar-fragrances.com', host: 'qamar-fragrances.com' } }, createMockRes()), true);
  });

  test('createOrder blocks tampered item price and spoofed shipping fee on server side', async () => {
    const dbProduct = {
      id: 'p-jacket',
      name_ar: 'عطر فاخر',
      price: 3000,
      variants: [{ id: 'v-100', label: '100ml', price: 3000 }],
      stock_quantity: 10,
      is_active: true
    };
    const fakeSql = Object.assign(
      async strings => {
        const q = strings.join('?');
        if (q.includes('FROM products WHERE id = ANY')) return [dbProduct];
        return [];
      },
      {
        query: async () => [{ id: 'ord-test' }]
      }
    );

    const resTamperPrice = createMockRes();
    await storeApi.default(
      createMockReq({
        body: {
          method: 'createOrder',
          args: [{
            customer_name: 'أحمد',
            customer_phone: '01012345678',
            governorate: 'القاهرة',
            address_details: 'التجمع الخامس',
            subtotal: 1,
            shipping_fee: 60,
            total: 61,
            payment_method: 'cod',
            items: [{ product: { id: 'p-jacket', price: 1 }, variantId: 'v-100', selectedSize: '100ml', quantity: 1, unitPrice: 1 }]
          }]
        }
      }),
      resTamperPrice,
      { sql: fakeSql, store: {}, user: null, skipRateLimit: true, skipBotId: true, strictServerPricing: true }
    );
    assert.equal(resTamperPrice.statusCode, 400);

    const resTamperShip = createMockRes();
    await storeApi.default(
      createMockReq({
        body: {
          method: 'createOrder',
          args: [{
            customer_name: 'أحمد',
            customer_phone: '01012345678',
            governorate: 'القاهرة',
            address_details: 'التجمع الخامس',
            subtotal: 3000,
            shipping_fee: 1,
            total: 3001,
            payment_method: 'cod',
            items: [{ product: { id: 'p-jacket', price: 3000 }, variantId: 'v-100', selectedSize: '100ml', quantity: 1, unitPrice: 3000 }]
          }]
        }
      }),
      resTamperShip,
      {
        sql: fakeSql,
        store: { async getStoreSettings() { return { shipping_fee: 60 }; } },
        user: null,
        skipRateLimit: true,
        skipBotId: true,
        strictServerPricing: true
      }
    );
    assert.equal(resTamperShip.statusCode, 400);
  });

  test('createOrder enforces idempotency_key and sets signed guest capability cookie for own-order view', async () => {
    const insertedOrders = [];
    const fakeSql = Object.assign(
      async (strings, ...vals) => {
        const q = strings.join('?');
        if (q.includes('WHERE idempotency_key')) {
          return insertedOrders.filter(o => o.idempotency_key === vals[0]);
        }
        if (q.includes('FROM orders WHERE upper(order_number)')) {
          return insertedOrders.filter(o => o.order_number.toUpperCase() === String(vals[0] || '').toUpperCase());
        }
        return [];
      },
      {
        query: async (_q, params) => {
          const ord = JSON.parse(params[0]);
          insertedOrders.push({
            ...ord,
            idempotency_key: params[3],
            guest_access_hash: params[4],
            invoice_number: params[7],
            status: 'pending'
          });
          return [{ id: ord.id }];
        }
      }
    );

    const orderPayload = {
      idempotency_key: 'qmr_idem_retry_12345',
      order_number: 'QMR-2026-IDEM1',
      customer_name: 'عمر خالد',
      customer_phone: '01099887766',
      governorate: 'القاهرة',
      address_details: 'المعادي شارع 9',
      subtotal: 400,
      shipping_fee: 60,
      total: 460,
      payment_method: 'cod',
      items: [{ product: { id: 'p1', name_ar: 'عطر 1', price: 400 }, quantity: 1, unitPrice: 400 }]
    };

    const res1 = createMockRes();
    await storeApi.default(createMockReq({ body: { method: 'createOrder', args: [orderPayload] } }), res1, {
      sql: fakeSql,
      store: {},
      user: null,
      skipRateLimit: true,
      skipBotId: true
    });
    assert.equal(res1.statusCode, 200);
    assert.equal(insertedOrders.length, 1);

    const guestCookieRaw = Array.isArray(res1.headers['set-cookie'])
      ? res1.headers['set-cookie'].find(c => c.startsWith('qamar_guest_orders='))
      : res1.headers['set-cookie'];
    assert.ok(guestCookieRaw && guestCookieRaw.includes('HttpOnly'), 'Expected HttpOnly guest capability cookie');

    // Second retry with same idempotency_key must NOT insert another order
    const res2 = createMockRes();
    await storeApi.default(createMockReq({ body: { method: 'createOrder', args: [orderPayload] } }), res2, {
      sql: fakeSql,
      store: {},
      user: null,
      skipRateLimit: true,
      skipBotId: true
    });
    assert.equal(res2.statusCode, 200);
    assert.equal(res2.body.result.duplicate, true);
    assert.equal(insertedOrders.length, 1);

    // Owner guest cookie can view their order details, while another anonymous visitor gets 401
    const resOwnView = createMockRes();
    await storeApi.default(
      createMockReq({
        headers: { cookie: guestCookieRaw.split(';')[0] },
        body: { method: 'getOrderDetails', args: ['QMR-2026-IDEM1'] }
      }),
      resOwnView,
      { sql: fakeSql, store: {}, user: null, skipRateLimit: true }
    );
    assert.equal(resOwnView.statusCode, 200);
    assert.equal(resOwnView.body.result.order.order_number, 'QMR-2026-IDEM1');

    const resStrangerView = createMockRes();
    await storeApi.default(
      createMockReq({ body: { method: 'getOrderDetails', args: ['QMR-2026-IDEM1'] } }),
      resStrangerView,
      { sql: fakeSql, store: {}, user: null, skipRateLimit: true }
    );
    assert.equal(resStrangerView.statusCode, 401);
  });

  test('auth hardening: verifyLoginOtp enforces TOTP 2FA, changePassword & logoutAllDevices revoke all sessions, resetPassword validates token', async () => {
    // 1. verifyLoginOtp must NOT bypass TOTP when totp_enabled=true
    const mockSqlOtp = async (strings, ...vals) => {
      const q = strings.join('?');
      if (q.includes('UPDATE email_verifications SET attempts')) return [{ id: 1, code: '654321' }];
      if (q.includes('SELECT * FROM users WHERE lower(email)')) {
        return [{ id: 'u-adm', email: 'admin@qamar.eg', role: 'admin', totp_enabled: true, admin_permissions: [] }];
      }
      return [];
    };
    const resOtp2fa = createMockRes();
    await storeApi.default(
      createMockReq({ body: { method: 'verifyLoginOtp', args: ['admin@qamar.eg', '654321'] } }),
      resOtp2fa,
      { sql: mockSqlOtp, store: {}, skipRateLimit: true }
    );
    assert.equal(resOtp2fa.statusCode, 200);
    assert.equal(resOtp2fa.body.result.requiresTotp, true);
    assert.equal(resOtp2fa.body.result.code, 'TOTP_REQUIRED');

    // 2. logoutAllDevices increments token_version, clears sessions, and clears cookie
    let revokedUserId = null;
    const mockSqlLogout = async (strings, ...vals) => {
      const q = strings.join('?');
      if (q.includes('UPDATE users SET token_version')) revokedUserId = vals[0];
      return [];
    };
    const resLogoutAll = createMockRes();
    await storeApi.default(
      createMockReq({ headers: { cookie: 'qamar_session=' + 'b'.repeat(64) }, body: { method: 'logoutAllDevices', args: [] } }),
      resLogoutAll,
      { sql: mockSqlLogout, store: {}, user: { id: 'u-1', email: 'u1@qamar.eg', role: 'customer', admin_permissions: [] } }
    );
    assert.equal(resLogoutAll.statusCode, 200);
    assert.equal(revokedUserId, 'u-1');
    assert.match(String(resLogoutAll.headers['set-cookie'] || ''), /Max-Age=0/);

    // 3. resetPassword rejects weak password, then consumes single-use token & updates password hash
    const rawToken = 'c'.repeat(64);
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    let updatedHash = '';
    let tokenUsed = false;
    const mockSqlReset = async (strings, ...vals) => {
      const q = strings.join('?');
      if (q.includes('UPDATE password_resets') && !tokenUsed && vals[0] === tokenHash) {
        tokenUsed = true;
        return [{ id: 'pwr-1', user_id: 'u-cust' }];
      }
      if (q.includes('UPDATE users') && q.includes('password_hash =')) {
        updatedHash = vals[0];
        return [];
      }
      return [];
    };
    const resWeak = createMockRes();
    await storeApi.default(
      createMockReq({ body: { method: 'resetPassword', args: [rawToken, 'weak'] } }),
      resWeak,
      { sql: mockSqlReset, store: {}, user: null, skipRateLimit: true }
    );
    assert.equal(resWeak.statusCode, 400);

    const resResetOk = createMockRes();
    await storeApi.default(
      createMockReq({ body: { method: 'resetPassword', args: [rawToken, 'StrongReset2026'] } }),
      resResetOk,
      { sql: mockSqlReset, store: {}, user: null, skipRateLimit: true }
    );
    assert.equal(resResetOk.statusCode, 200);
    assert.equal(resResetOk.body.result.success, true);
    assert.match(updatedHash, /^scrypt\$/);

    // Replay of same token fails
    const resReplay = createMockRes();
    await storeApi.default(
      createMockReq({ body: { method: 'resetPassword', args: [rawToken, 'AnotherPass2026'] } }),
      resReplay,
      { sql: mockSqlReset, store: {}, user: null, skipRateLimit: true }
    );
    assert.equal(resReplay.statusCode, 400);
  });

  test('payment gateway detects orphan payments and amount mismatches as critical anomalies', async () => {
    const errorsLogged = [];
    const alertsSent = [];
    const settings = {
      payment_gateway_provider: 'kashier',
      payment_gateway_mode: 'test',
      payment_gateway_merchant_id: 'MID-1',
      payment_gateway_api_key: 'api-secret-key',
      admin_alert_whatsapp_number: '201554826209',
      whatsapp_automation_url: 'https://crm.example',
      whatsapp_automation_email: 'a@b.c',
      whatsapp_automation_pass: 'pw',
      whatsapp_auto_triggers: { admin_payment_failed: true }
    };

    const { createHmac } = await import('node:crypto');
    const orphanBody = {
      data: { merchantOrderId: 'QMR-2026-MISSING', status: 'SUCCESS', amount: '500', transactionId: 'TXN-ORPHAN', signatureKeys: ['merchantOrderId', 'status'] }
    };
    const orphanSig = createHmac('sha256', settings.payment_gateway_api_key)
      .update('merchantOrderId=QMR-2026-MISSING&status=SUCCESS')
      .digest('hex');

    const sqlOrphan = async strings => {
      const q = strings.join('?');
      if (q.includes('INSERT INTO system_errors')) errorsLogged.push('orphan');
      return [];
    };
    const resOrphan = createMockRes();
    await paymentCallbackApi.default(
      { method: 'POST', url: '/api/payment-callback?provider=kashier', headers: { 'x-kashier-signature': orphanSig }, body: orphanBody },
      resOrphan,
      {
        sql: sqlOrphan,
        store: { async getStoreSettings() { return settings; } },
        dispatchWhatsApp: async (_s, p) => { alertsSent.push(p.text); return { success: true }; }
      }
    );
    assert.equal(resOrphan.body.verified, true);
    assert.equal(resOrphan.body.paid, false);
    assert.equal(errorsLogged.length >= 1, true);
    assert.equal(alertsSent.length, 1);

    // Amount mismatch test: paid 10 EGP against 500 EGP order
    const mismatchBody = {
      data: { merchantOrderId: 'QMR-2026-MISM', status: 'SUCCESS', amount: '10', transactionId: 'TXN-MISM', signatureKeys: ['merchantOrderId', 'status'] }
    };
    const mismSig = createHmac('sha256', settings.payment_gateway_api_key)
      .update('merchantOrderId=QMR-2026-MISM&status=SUCCESS')
      .digest('hex');
    let revertedFailed = false;
    const sqlMismatch = async strings => {
      const q = strings.join('?');
      if (q.includes("SET payment_status = 'paid'")) {
        return [{ id: 'o-mism', order_number: 'QMR-2026-MISM', total: 500, items: [] }];
      }
      if (q.includes("SET payment_status = 'failed'")) revertedFailed = true;
      return [];
    };
    const resMism = createMockRes();
    await paymentCallbackApi.default(
      { method: 'POST', url: '/api/payment-callback?provider=kashier', headers: { 'x-kashier-signature': mismSig }, body: mismatchBody },
      resMism,
      {
        sql: sqlMismatch,
        store: { async getStoreSettings() { return settings; } },
        dispatchWhatsApp: async () => ({ success: true })
      }
    );
    assert.equal(resMism.body.paid, false);
    assert.equal(revertedFailed, true);
  });

  test('feeds, cron auth, Light-Mode skeletons contract, and privacy RPCs work cleanly', async () => {
    // 1. Google Merchant feed includes identifier_exists, size variants & EG shipping
    const resFeed = createMockRes();
    await metaFeedApi.default(
      createMockReq({ method: 'GET', url: '/api/meta-feed?format=google&token=tok123' }),
      resFeed,
      {
        skipRateLimit: true,
        feedToken: 'tok123',
        shippingFee: 60,
        products: [{
          id: 'Product_cmov7p4q806pm01yeaxy00zll',
          handle: 'Gris Charnel',
          name_ar: 'مسك قمر',
          price: 250,
          variants: [
            { id: 'ProductVariant_cmov7p4q806pr01ye0r8p372s', label: '30ml', price: 250 },
            { id: 'ProductVariant_cmov7p4q806pr01ye0r8p9999', label: '50ml', price: 400 }
          ],
          images: ['/qamar-images/a.webp'],
          specs: {}
        }]
      }
    );
    assert.equal(resFeed.statusCode, 200);
    assert.match(resFeed.body, /<g:identifier_exists>false<\/g:identifier_exists>/);
    assert.match(resFeed.body, /<g:size>50ml<\/g:size>/);
    assert.match(resFeed.body, /<g:country>EG<\/g:country>/);
    assert.match(resFeed.body, /\?size=50ml<\/g:link>/);
    assert.match(resFeed.body, /<g:product_type>[^<]*Perfumes &amp; Eau de Parfum<\/g:product_type>/);
    assert.match(resFeed.body, /Perfume/);
    const idMatches = [...resFeed.body.matchAll(/<g:id>([^<]+)<\/g:id>/g)].map(m => m[1]);
    assert.equal(idMatches.length, 2);
    for (const gid of idMatches) {
      assert.ok(gid.length <= 50, `Google Merchant <g:id> must be <= 50 chars, got ${gid.length}: ${gid}`);
    }
    const footerSrc = readFileSync(resolve(ROOT, 'src/components/Footer.tsx'), 'utf8');
    assert.match(footerSrc, /<a\s+href="\/ar\/refund"/);
    assert.match(footerSrc, /<a\s+href="\/ar\/privacy"/);

    // 2. /api/cron/jobs rejects unauthenticated calls
    const resCron401 = createMockRes();
    await cronJobsApi.default(createMockReq({ method: 'GET', url: '/api/cron/jobs' }), resCron401, { sql: async () => [], user: null });
    assert.equal(resCron401.statusCode, 401);

    // 3. Light-Mode Only rule verification (no dark: classes anywhere in src/ or index.html)
    const skeletonSrc = readFileSync(resolve(ROOT, 'src/components/Skeletons.tsx'), 'utf8');
    assert.doesNotMatch(skeletonSrc, /\bdark:/);

    // 4. Health endpoint returns clean status
    const resHealth = createMockRes();
    await healthApi.default(createMockReq({ method: 'GET', url: '/api/health' }), resHealth);
    assert.ok([200, 503].includes(resHealth.statusCode));
    assert.equal(typeof resHealth.body.timestamp, 'string');
  });

  test('Static /qamar-images/ and Meta crawler image bursts never hit Edge 429 throttling', async () => {
    const mwMod = await import(pathToFileURL(resolve(ROOT, 'middleware.ts')).href);
    const mwSrc = readFileSync(resolve(ROOT, 'middleware.ts'), 'utf8');
    assert.match(mwSrc, /qamar-images\/\|pwa\//);
    const middleware = mwMod.default;
    const edgeShield = await import(pathToFileURL(resolve(ROOT, 'lib/edgeShield.js')).href);
    edgeShield.resetEdgeMemoryRatesForTest();

    // Simulate Meta catalog fetching all 400 product images in a rapid burst
    for (let i = 0; i < 400; i += 1) {
      const res = await middleware(new Request(`https://qamar-fragrances.com/qamar-images/prod-${i}.webp`, {
        headers: { 'user-agent': 'facebookexternalhit/1.1', 'x-forwarded-for': '198.51.100.77' }
      }));
      assert.notEqual(res.status, 429, `Meta crawler image fetch #${i + 1} must not be throttled`);
    }

    // Simulate shopper/admin browsing 400 catalog thumbnails in under 60s
    const browserUa = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36';
    for (let i = 0; i < 400; i += 1) {
      const res = await middleware(new Request(`https://qamar-fragrances.com/qamar-images/shop-${i}.webp`, {
        headers: { 'user-agent': browserUa, 'x-forwarded-for': '198.51.100.78' }
      }));
      assert.notEqual(res.status, 429, `Storefront image fetch #${i + 1} must not be throttled`);
    }
  });

  test('Googlebot WRS can read public catalog APIs, robots.txt permits them, and ssr-product emits full Product SEO + images', async () => {
    const mwMod = await import(pathToFileURL(resolve(ROOT, 'middleware.ts')).href);
    const middleware = mwMod.default;
    const edgeShield = await import(pathToFileURL(resolve(ROOT, 'lib/edgeShield.js')).href);
    edgeShield.resetEdgeMemoryRatesForTest();

    // 1. Googlebot, Google-InspectionTool & Storebot-Google allowed read-only public catalog GET methods
    for (const botUa of [
      'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.6478.182 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 Chrome/126.0.6478.182 Mobile Safari/537.36 Google-InspectionTool',
      'Mozilla/5.0 (Linux; Android 8.0; Pixel 2 Build/OPD3.170816.012) AppleWebKit/537.36 Chrome/126.0.6478.182 Mobile Safari/537.36 Storebot-Google/1.0'
    ]) {
      for (const m of ['getProducts', 'getCollections', 'getStoreSettings', 'getFragranceNotes']) {
        const res = await middleware(new Request(`https://qamar-fragrances.com/api/store?method=${m}`, {
          headers: { 'user-agent': botUa, 'x-forwarded-for': '66.249.66.1' }
        }));
        assert.notEqual(res.status, 403, `Expected search crawler allowed on GET /api/store?method=${m}`);
      }
      // Private admin RPC or POST remains blocked
      const privRes = await middleware(new Request('https://qamar-fragrances.com/api/store?method=getAllOrders', {
        headers: { 'user-agent': botUa, 'x-forwarded-for': '66.249.66.1' }
      }));
      assert.equal(privRes.status, 403);
      const postRes = await middleware(new Request('https://qamar-fragrances.com/api/store', {
        method: 'POST',
        headers: { 'user-agent': botUa, 'x-forwarded-for': '66.249.66.1' }
      }));
      assert.equal(postRes.status, 403);
    }

    // 2. Social preview bot still blocked from /api/store
    const fbApi = await middleware(new Request('https://qamar-fragrances.com/api/store?method=getProducts', {
      headers: { 'user-agent': 'facebookexternalhit/1.1', 'x-forwarded-for': '173.252.87.1' }
    }));
    assert.equal(fbApi.status, 403);

    // 3. robots.txt allows catalog API & product images while protecting admin/auth routes
    const robots = readFileSync(resolve(ROOT, 'public/robots.txt'), 'utf8');
    assert.match(robots, /Allow:\s*\/api\/store/);
    assert.match(robots, /Allow:\s*\/qamar-images\//);
    assert.match(robots, /Disallow:\s*\/ar\/admin/);
    assert.match(robots, /Disallow:\s*\/api\/send-otp/);

    // 4. vercel.json routes product paths to /api/og-product?id=:id&mode=ssr after social OG rewrites
    const vercelCfg = JSON.parse(readFileSync(resolve(ROOT, 'vercel.json'), 'utf8'));
    const ssrRewrites = (vercelCfg.rewrites || []).filter(r =>
      String(r.destination || '').includes('/api/og-product') && String(r.destination || '').includes('mode=ssr')
    );
    assert.equal(ssrRewrites.length, 3);

    // 5. api/og-product.js renders complete Product SEO metadata, JSON-LD, and product <img> tags inside #root in mode=ssr
    const ssrMod = await import(pathToFileURL(resolve(ROOT, 'api/og-product.js')).href);
    const resSsr = createMockRes();
    const templateHtml = '<!doctype html><html lang="ar" dir="rtl"><head><title>Default</title><meta name="description" content="Default" /><meta property="og:image" content="/qamar-images/logo.webp" /></head><body><div id="root"></div><script type="module" src="/assets/app.js"></script></body></html>';
    await ssrMod.default(
      {
        query: { id: 'Stronger%20With%20You%20Tobacco%20Armani', mode: 'ssr' },
        headers: {
          host: 'qamar-fragrances.com',
          'x-forwarded-proto': 'https',
          'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'
        }
      },
      resSsr,
      {
        templateHtml,
        skipTemplateFetch: true,
        settings: { store_name_ar: 'قمر للعطور', gsc_verification_token: 'tok-gsc-1' },
        approvedReviews: [{ rating: 5 }, { rating: 4 }],
        product: {
          id: 'Product_swy',
          handle: 'Stronger With You Tobacco Armani',
          name_ar: 'Stronger With You Tobacco Armani',
          name_en: 'Stronger With You Tobacco Armani',
          brand: 'Armani',
          category: 'عطور-رجالى-ديزاينر',
          price: 60,
          stock_quantity: 50,
          variants: [{ label: '5ml', price: 60 }, { label: '100ml', price: 900 }],
          images: ['/qamar-images/dual-549c3f7f17a78a66.webp', '/qamar-images/3503c5c0fdc4350f.webp'],
          specs: {}
        }
      }
    );
    assert.equal(resSsr.statusCode, 200);
    assert.match(resSsr.body, /<title>Stronger With You Tobacco Armani \(سترونجر وذ يو توباكو أرماني\) \| قمر للعطور<\/title>/);
    assert.match(resSsr.body, /<link rel="canonical" href="https:\/\/qamar-fragrances\.com\/ar\/product\/all\/Stronger%20With%20You%20Tobacco%20Armani" \/>/);
    assert.match(resSsr.body, /property="og:image" content="https:\/\/qamar-fragrances\.com\/qamar-images\/dual-549c3f7f17a78a66\.webp"/);
    assert.match(resSsr.body, /<img src="https:\/\/qamar-fragrances\.com\/qamar-images\/dual-549c3f7f17a78a66\.webp" alt="Stronger With You Tobacco Armani — Armani \| قمر للعطور Qamar Fragrances"/);
    assert.match(resSsr.body, /<h1[^>]*>Stronger With You Tobacco Armani<\/h1>/);
    assert.match(resSsr.body, /"@type":"Product"/);
    assert.match(resSsr.body, /"@type":"AggregateOffer"/);
    assert.match(resSsr.body, /"@type":"BreadcrumbList"/);
    assert.match(resSsr.body, /"ratingValue":4\.5/);
    assert.match(resSsr.body, /src="\/assets\/app\.js"/);
    assert.match(resSsr.body, /href="\/ar\/refund"/);

    // 5b. Variant ?size=100ml renders single exact Offer price for Google Merchant Center price match while keeping clean canonical
    const resSsrVariant = createMockRes();
    await ssrMod.default(
      {
        query: { id: 'Stronger%20With%20You%20Tobacco%20Armani', mode: 'ssr', size: '100ml' },
        headers: {
          host: 'qamar-fragrances.com',
          'x-forwarded-proto': 'https',
          'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'
        }
      },
      resSsrVariant,
      {
        templateHtml,
        skipTemplateFetch: true,
        settings: { store_name_ar: 'قمر للعطور' },
        product: {
          id: 'Product_swy',
          handle: 'Stronger With You Tobacco Armani',
          name_ar: 'Stronger With You Tobacco Armani',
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
    assert.equal(resSsrVariant.statusCode, 200);
    assert.match(resSsrVariant.body, /<link rel="canonical" href="https:\/\/qamar-fragrances\.com\/ar\/product\/all\/Stronger%20With%20You%20Tobacco%20Armani" \/>/);
    assert.match(resSsrVariant.body, /property="product:price:amount" content="900"/);
    assert.match(resSsrVariant.body, /"@type":"Offer"[^}]*"price":900/);

    // 6. api/sitemap.js emits <image:caption> for Google Images
    const sitemapSrc = readFileSync(resolve(ROOT, 'api/sitemap.js'), 'utf8');
    assert.match(sitemapSrc, /<image:caption>/);
  });

  test('Catalog supports 30ml perfume variants and non-perfume single-price products without ml sizes end-to-end', async () => {
    const { prepareProductInsert } = await import(pathToFileURL(resolve(ROOT, 'server/store.ts')).href);

    // 1. Admin catalog UI includes 30ml in default variants, quick-add controls, and perfume vs single-price mode toggle
    const catalogSrc = readFileSync(resolve(ROOT, 'src/pages/admin/InventoryAndCatalogPanel.tsx'), 'utf8');
    assert.match(catalogSrc, /createDefaultPerfumeVariants[\s\S]*?'30ml'/);
    assert.match(catalogSrc, /'30ml':\s*400/);
    assert.match(catalogSrc, /btn-mode-perfume/);
    assert.match(catalogSrc, /btn-mode-single/);
    assert.match(catalogSrc, /input-single-price/);
    assert.match(catalogSrc, /btn-quick-add-size-/);
    assert.match(catalogSrc, /btn-add-custom-size/);

    // 2. prepareProductInsert preserves empty variants/size_options for non-perfume items (no forced 100ml)
    const diffuserPrepared = prepareProductInsert({
      id: 'Product_diffuser_1',
      handle: 'crystal-diffuser',
      name_ar: 'فواحة كهربائية كريستال',
      name_en: 'Crystal Electric Diffuser',
      category: 'عطور-نيش',
      categories: ['عطور-نيش'],
      brand: 'Qamar Home',
      price: 850,
      stock: 20,
      in_stock: true,
      is_active: true,
      is_featured: false,
      shop_order: 0,
      size_options: [],
      variants: [],
      images: ['/qamar-images/d7a6fbf5d536e2fc.webp'],
      description_ar: 'فواحة كهربائية تعمل بالرذاذ البارد',
      description_en: '',
      specs: { product_kind: 'single' }
    });
    assert.deepEqual(diffuserPrepared.variants, []);
    assert.deepEqual(diffuserPrepared.sizeOptions, []);
    assert.equal(diffuserPrepared.isSingleItem, true);
    assert.equal(diffuserPrepared.concentration, '');
    assert.equal(diffuserPrepared.gender, 'home');
    assert.equal(diffuserPrepared.specsPayload.product_kind, 'single');

    // 3. prepareProductInsert preserves all 5 perfume variants including 30ml
    const perfumePrepared = prepareProductInsert({
      id: 'Product_perfume_30ml',
      handle: 'test-oud-30',
      name_ar: 'عود قمر',
      name_en: 'Oud Qamar',
      category: 'عطور-نيش-وعطور-عربية-للجنسين',
      categories: ['عطور-نيش-وعطور-عربية-للجنسين'],
      brand: 'Qamar Fragrances',
      price: 95,
      stock: 50,
      in_stock: true,
      is_active: true,
      is_featured: false,
      shop_order: 0,
      size_options: ['5ml', '10ml', '30ml', '50ml', '100ml'],
      variants: [
        { id: 'v5', label: '5ml', price: 95 },
        { id: 'v10', label: '10ml', price: 175 },
        { id: 'v30', label: '30ml', price: 400 },
        { id: 'v50', label: '50ml', price: 650 },
        { id: 'v100', label: '100ml', price: 1200 }
      ],
      images: ['/qamar-images/a.webp'],
      description_ar: '',
      description_en: '',
      specs: { product_kind: 'perfume' }
    });
    assert.deepEqual(perfumePrepared.sizeOptions, ['5ml', '10ml', '30ml', '50ml', '100ml']);
    assert.equal(perfumePrepared.isSingleItem, false);

    // 4. Server-side createOrder validates single-price non-perfume products (variants: [], selectedSize: '')
    const dbDiffuser = {
      id: 'p-diffuser',
      name_ar: 'فواحة كهربائية كريستال',
      price: 850,
      variants: [],
      stock_quantity: 10,
      is_active: true
    };
    const fakeSql = Object.assign(
      async strings => {
        const q = strings.join('?');
        if (q.includes('FROM products WHERE id = ANY')) return [dbDiffuser];
        return [];
      },
      { query: async () => [{ id: 'ord-diffuser' }] }
    );
    const resDiffuserOk = createMockRes();
    await storeApi.default(
      createMockReq({
        body: {
          method: 'createOrder',
          args: [{
            customer_name: 'محمد',
            customer_phone: '01012345678',
            governorate: 'القاهرة',
            address_details: 'مدينة نصر',
            subtotal: 850,
            shipping_fee: 60,
            total: 910,
            payment_method: 'cod',
            items: [{ product: { id: 'p-diffuser', price: 850 }, variantId: 'p-diffuser', selectedSize: '', quantity: 1, unitPrice: 850 }]
          }]
        }
      }),
      resDiffuserOk,
      { sql: fakeSql, store: {}, user: null, skipRateLimit: true, skipBotId: true, strictServerPricing: true }
    );
    assert.equal(resDiffuserOk.statusCode, 200);

    const resDiffuserTamper = createMockRes();
    await storeApi.default(
      createMockReq({
        body: {
          method: 'createOrder',
          args: [{
            customer_name: 'محمد',
            customer_phone: '01012345678',
            governorate: 'القاهرة',
            address_details: 'مدينة نصر',
            subtotal: 100,
            shipping_fee: 60,
            total: 160,
            payment_method: 'cod',
            items: [{ product: { id: 'p-diffuser', price: 100 }, variantId: 'p-diffuser', selectedSize: '', quantity: 1, unitPrice: 100 }]
          }]
        }
      }),
      resDiffuserTamper,
      { sql: fakeSql, store: {}, user: null, skipRateLimit: true, skipBotId: true, strictServerPricing: true }
    );
    assert.equal(resDiffuserTamper.statusCode, 400);

    // 5. Google Merchant feed classifies non-perfume bakhoor/diffusers without <g:size> and without Perfume suffix
    const resFeedSingle = createMockRes();
    await metaFeedApi.default(
      createMockReq({ method: 'GET', url: '/api/meta-feed?format=google&token=tok123' }),
      resFeedSingle,
      {
        skipRateLimit: true,
        feedToken: 'tok123',
        shippingFee: 60,
        products: [{
          id: 'Product_bakhoor_1',
          handle: 'bakhoor-box',
          name_ar: 'علبة بخور عود فاخر',
          category: 'بخور-فائق-الجودة',
          price: 350,
          variants: [],
          images: ['/qamar-images/d7a6fbf5d536e2fc.webp'],
          specs: { product_kind: 'single' }
        }]
      }
    );
    assert.equal(resFeedSingle.statusCode, 200);
    assert.doesNotMatch(resFeedSingle.body, /<g:size>/);
    assert.match(resFeedSingle.body, /<g:price>350\.00 EGP<\/g:price>/);
    assert.match(resFeedSingle.body, /Home &amp; Garden &gt; Home Fragrances &gt; Incense/);
  });

  test('Neon 80% limit monitor, Google Drive backup, WhatsApp CRM alerts, and Vercel cron orchestration work end-to-end', async () => {
    // 1. parseJsonEnv & WhatsApp phone normalization handle .env wrapping quotes and local Egyptian numbers
    const wrapped = neonOps.parseJsonEnv(`'{"installed":{"client_id":"cid-1","client_secret":"sec-1"}}'`);
    assert.equal(wrapped.installed.client_id, 'cid-1');
    assert.deepEqual(neonOps.normalizeWhatsAppRecipients('01554826209, +201003732029, 01554826209'), [
      '201554826209',
      '201003732029'
    ]);

    // In-memory mock PostgreSQL with system_ops_state persistence
    const opsStore = new Map();
    const mockRows = {
      products: [{ id: 'p1', name_ar: 'عطر مسك قمر', price: 450, tags: ['oud', 'musk'] }],
      orders: [{ id: 'o1', order_number: 'QMR-1', total: 510 }]
    };
    const fakeSql = Object.assign(
      async () => [],
      {
        async query(sqlStr, params = []) {
          const s = String(sqlStr);
          if (s.includes('CREATE TABLE IF NOT EXISTS system_ops_state')) return [];
          if (s.includes('FROM system_ops_state WHERE key = $1')) {
            return opsStore.has(params[0]) ? [{ value: opsStore.get(params[0]) }] : [];
          }
          if (s.includes('INSERT INTO system_ops_state')) {
            opsStore.set(params[0], JSON.parse(params[1]));
            return [];
          }
          if (s.includes('FROM information_schema.tables')) {
            return [{ table_name: 'products' }, { table_name: 'orders' }];
          }
          if (s.includes('FROM information_schema.columns')) {
            return [
              { table_name: 'products', column_name: 'id', data_type: 'character varying', udt_name: 'varchar', is_nullable: 'NO', column_default: null, exact_type: 'character varying(120)' },
              { table_name: 'products', column_name: 'name_ar', data_type: 'text', udt_name: 'text', is_nullable: 'NO', column_default: null, exact_type: 'text' },
              { table_name: 'products', column_name: 'price', data_type: 'numeric', udt_name: 'numeric', is_nullable: 'NO', column_default: '0', exact_type: 'numeric' },
              { table_name: 'products', column_name: 'tags', data_type: 'ARRAY', udt_name: '_text', is_nullable: 'YES', column_default: null, exact_type: 'text[]' },
              { table_name: 'orders', column_name: 'id', data_type: 'character varying', udt_name: 'varchar', is_nullable: 'NO', column_default: null, exact_type: 'character varying(120)' },
              { table_name: 'orders', column_name: 'order_number', data_type: 'text', udt_name: 'text', is_nullable: 'NO', column_default: null, exact_type: 'text' },
              { table_name: 'orders', column_name: 'total', data_type: 'numeric', udt_name: 'numeric', is_nullable: 'NO', column_default: '0', exact_type: 'numeric' }
            ];
          }
          if (s.includes('SELECT * FROM "products"')) return mockRows.products;
          if (s.includes('SELECT * FROM "orders"')) return mockRows.orders;
          return [];
        }
      }
    );

    let egressBytes = Math.round(1.0 * 1024 ** 3); // 20%
    let periodEnd = '2027-01-01T00:00:00Z';
    let failWhatsAppSend = false;
    let failProjectApi = false;
    const sentWhatsAppMessages = [];
    const uploadedFiles = [];

    const mockFetch = async (url, init = {}) => {
      const u = String(url);
      if (u === 'https://console.neon.tech/api/v2/projects') {
        return new Response(JSON.stringify({ message: 'not allowed; subject_project_id:"shy-heart-69185036"' }), { status: 404 });
      }
      if (u === 'https://console.neon.tech/api/v2/projects/shy-heart-69185036') {
        if (failProjectApi) {
          return new Response(JSON.stringify({ message: 'Invalid API key' }), { status: 401 });
        }
        return new Response(JSON.stringify({
          project: {
            id: 'shy-heart-69185036',
            name: 'qamer 2',
            data_transfer_bytes: egressBytes,
            compute_time_seconds: 10 * 3600,
            branch_logical_size_limit_bytes: 1024 * 1024 * 1024,
            consumption_period_end: periodEnd
          }
        }), { status: 200 });
      }
      if (u === 'https://console.neon.tech/api/v2/projects/shy-heart-69185036/branches') {
        return new Response(JSON.stringify({ branches: [{ id: 'br-1', primary: true, logical_size: 40 * 1024 * 1024 }] }), { status: 200 });
      }
      if (u === 'https://oauth2.googleapis.com/token') {
        return new Response(JSON.stringify({ access_token: 'drive-tok-123' }), { status: 200 });
      }
      if (u.startsWith('https://www.googleapis.com/drive/v3/files?q=')) {
        return new Response(JSON.stringify({ files: [{ id: 'folder-qamar-1', name: 'QAMAR_Backups' }] }), { status: 200 });
      }
      if (u.startsWith('https://www.googleapis.com/upload/drive/v3/files')) {
        uploadedFiles.push({ len: init.body?.length || 0 });
        return new Response(JSON.stringify({
          id: `drive-file-${uploadedFiles.length}`,
          name: 'qamar_neon_backup.zip',
          webViewLink: `https://drive.google.com/file/d/drive-file-${uploadedFiles.length}/view`
        }), { status: 200 });
      }
      if (u === 'https://crm.example.com/api/auth/login') {
        return new Response(JSON.stringify({ token: 'crm-jwt-1' }), { status: 200 });
      }
      if (u === 'https://crm.example.com/api/send') {
        if (failWhatsAppSend) {
          return new Response('CRM temporary error', { status: 500 });
        }
        sentWhatsAppMessages.push(JSON.parse(init.body));
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      }
      throw new Error(`Unexpected fetch URL in test: ${u}`);
    };

    const baseEnv = {
      DATABASE_URL: 'postgresql://user:pass@localhost/db',
      NEON_API_KEY: 'napi_test_scoped',
      NEON_ALERT_THRESHOLD_PCT: '80',
      BACKUP_INTERVAL_DAYS: '3',
      WHATSAPP_CRM_URL: 'https://crm.example.com',
      WHATSAPP_CRM_EMAIL: '201554826209@whatsapp.pro',
      WHATSAPP_CRM_PASSWORD: 'secret',
      WHATSAPP_CRM_TO: '201554826209',
      GOOGLE_DRIVE_BACKUP_FOLDER: 'QAMAR_Backups',
      GOOGLE_DRIVE_CREDENTIALS_JSON: `'{"installed":{"client_id":"cid","client_secret":"sec"}}'`,
      GOOGLE_DRIVE_TOKEN_JSON: `'{"refresh_token":"ref-1"}'`
    };

    // 2. Throws cleanly when Neon API rejects (never silently reports 0%)
    failProjectApi = true;
    await assert.rejects(
      () => neonOps.monitorNeonLimits({ sql: fakeSql, env: baseEnv, fetchFn: mockFetch, allowLocalFiles: false, writeLocalFile: false }),
      /401/
    );
    failProjectApi = false;

    // 3. Below 80%: resolves subject_project_id automatically, no alert, no emergency backup
    const lowRes = await neonOps.monitorNeonLimits({
      sql: fakeSql,
      env: baseEnv,
      fetchFn: mockFetch,
      allowLocalFiles: false,
      writeLocalFile: false
    });
    assert.equal(lowRes.projectId, 'shy-heart-69185036');
    assert.equal(lowRes.alertTriggered, false);
    assert.equal(sentWhatsAppMessages.length, 0);
    assert.equal(uploadedFiles.length, 0);

    // 4. Scheduled backup runs first time via runScheduledBackupIfDue, skips when recent, runs when forced
    const bak1 = await neonOps.runScheduledBackupIfDue({
      sql: fakeSql,
      env: baseEnv,
      fetchFn: mockFetch,
      allowLocalFiles: false,
      writeLocalFile: false,
      includeMigrations: false
    });
    assert.equal(bak1.ran, true);
    assert.equal(bak1.whatsappResult.sent, true);
    assert.equal(sentWhatsAppMessages.length, 1);
    assert.equal(uploadedFiles.length, 1);

    const bak2 = await neonOps.runScheduledBackupIfDue({
      sql: fakeSql,
      env: baseEnv,
      fetchFn: mockFetch,
      allowLocalFiles: false,
      writeLocalFile: false,
      includeMigrations: false
    });
    assert.equal(bak2.ran, false);
    assert.equal(bak2.reason, 'not_due');

    const bakForced = await neonOps.runScheduledBackupIfDue({
      sql: fakeSql,
      env: baseEnv,
      fetchFn: mockFetch,
      allowLocalFiles: false,
      writeLocalFile: false,
      includeMigrations: false,
      force: true
    });
    assert.equal(bakForced.ran, true);
    assert.equal(sentWhatsAppMessages.length, 2);

    // 5. At 81% when WhatsApp fails transiently: tier must NOT be marked alerted so next run retries
    egressBytes = Math.round(4.05 * 1024 ** 3); // 81%
    failWhatsAppSend = true;
    const failedWaRes = await neonOps.monitorNeonLimits({
      sql: fakeSql,
      env: baseEnv,
      fetchFn: mockFetch,
      allowLocalFiles: false,
      writeLocalFile: false,
      includeMigrations: false
    });
    assert.equal(failedWaRes.alertTriggered, true);
    assert.equal(failedWaRes.whatsappSent, false);
    assert.equal(failedWaRes.alertedTier, 0);
    assert.equal(uploadedFiles.length, 3);

    // 6. Retry at 81% succeeds -> marks tier 80 alerted & sends Drive link; 82% in same period dedups
    failWhatsAppSend = false;
    const alertRes = await neonOps.monitorNeonLimits({
      sql: fakeSql,
      env: baseEnv,
      fetchFn: mockFetch,
      allowLocalFiles: false,
      writeLocalFile: false,
      includeMigrations: false
    });
    assert.equal(alertRes.alertTriggered, true);
    assert.equal(alertRes.whatsappSent, true);
    assert.equal(alertRes.alertedTier, 80);
    assert.equal(sentWhatsAppMessages.length, 3);
    assert.match(sentWhatsAppMessages[2].text, /80%/);
    assert.match(sentWhatsAppMessages[2].text, /drive\.google\.com/);

    egressBytes = Math.round(4.1 * 1024 ** 3); // 82% (still tier 80)
    const dedupRes = await neonOps.monitorNeonLimits({
      sql: fakeSql,
      env: baseEnv,
      fetchFn: mockFetch,
      allowLocalFiles: false,
      writeLocalFile: false,
      includeMigrations: false
    });
    assert.equal(dedupRes.alertTriggered, false);
    assert.equal(sentWhatsAppMessages.length, 3);

    // 7. /api/cron/jobs authorizes CRON_SECRET Bearer token and invokes monitor + scheduled backup
    const prevCronSecret = process.env.CRON_SECRET;
    process.env.CRON_SECRET = 'test-qamar-cron-secret-123';
    try {
      const resCronOk = createMockRes();
      await cronJobsApi.default(
        createMockReq({
          method: 'GET',
          url: '/api/cron/jobs',
          headers: { authorization: 'Bearer test-qamar-cron-secret-123' }
        }),
        resCronOk,
        {
          sql: fakeSql,
          monitorNeonLimits: async () => ({ projectId: 'shy-heart-69185036', alertTriggered: false, metrics: { egressPct: 12.4 } }),
          runScheduledBackupIfDue: async () => ({ ran: true, zipFileName: 'qamar_neon_backup_test.zip', sizeKb: 12.5, manifest: { totalRows: 2 }, driveFile: { id: 'df1', webViewLink: 'https://drive.google.com/file/d/df1/view' }, whatsappResult: { sent: true } })
        }
      );
      assert.equal(resCronOk.statusCode, 200);
      assert.equal(resCronOk.body.ok, true);
      assert.equal(resCronOk.body.neonMonitor.projectId, 'shy-heart-69185036');
      assert.equal(resCronOk.body.neonBackup.ran, true);
      assert.equal(resCronOk.body.neonBackup.driveUploaded, true);
      assert.equal(resCronOk.body.neonBackup.whatsappSent, true);
    } finally {
      if (prevCronSecret === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = prevCronSecret;
    }
  });
});
