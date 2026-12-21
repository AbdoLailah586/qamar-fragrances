import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Register Node 24 TypeScript module resolver for testing TS backend/util files directly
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

const access = await import(pathToFileURL(resolve(ROOT, 'lib/access.js')).href);
const googleCred = await import(pathToFileURL(resolve(ROOT, 'lib/googleCredential.js')).href);
const googleAuthApi = await import(pathToFileURL(resolve(ROOT, 'api/google-auth.js')).href);
const arabic = await import(pathToFileURL(resolve(ROOT, 'src/utils/arabicNumbers.ts')).href);
const governoratesMod = await import(pathToFileURL(resolve(ROOT, 'src/data/governorates.ts')).href);
const delivery = await import(pathToFileURL(resolve(ROOT, 'src/utils/deliveryAddress.ts')).href);
const egyptLocation = await import(pathToFileURL(resolve(ROOT, 'src/utils/egyptLocation.ts')).href);
const attribution = await import(pathToFileURL(resolve(ROOT, 'src/utils/visitorAttribution.ts')).href);
const seo = await import(pathToFileURL(resolve(ROOT, 'src/utils/seo.ts')).href);
const sitemapApi = await import(pathToFileURL(resolve(ROOT, 'api/sitemap.js')).href);
const metaFeedApi = await import(pathToFileURL(resolve(ROOT, 'api/meta-feed.js')).href);
const ogProductApi = await import(pathToFileURL(resolve(ROOT, 'api/og-product.js')).href);
const adLinks = await import(pathToFileURL(resolve(ROOT, 'src/utils/adLinks.ts')).href);
const metaPixel = await import(pathToFileURL(resolve(ROOT, 'src/utils/metaPixel.ts')).href);
const storeApi = await import(pathToFileURL(resolve(ROOT, 'api/store.ts')).href);
const whatsappCrm = await import(pathToFileURL(resolve(ROOT, 'server/whatsappCrm.ts')).href);
const paymentGateway = await import(pathToFileURL(resolve(ROOT, 'server/paymentGateway.ts')).href);
const paymentCallbackApi = await import(pathToFileURL(resolve(ROOT, 'api/payment-callback.ts')).href);
const mailer = await import(pathToFileURL(resolve(ROOT, 'server/mailer.ts')).href);
const mediaApi = await import(pathToFileURL(resolve(ROOT, 'api/media.ts')).href);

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

function createMockReq({ method = 'GET', query = {}, body = undefined, headers = {} } = {}) {
  const normalizedHeaders = Object.fromEntries(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])
  );
  return {
    method,
    query,
    url: `/api/store${method === 'GET' && Object.keys(query).length ? '?' + new URLSearchParams(query).toString() : ''}`,
    headers: { host: 'qamar-fragrances.com', ...normalizedHeaders },
    body
  };
}

describe('RBAC & Access Policy (lib/access.js)', () => {
  test('defines all 23 perfume ERP sections and exact owner email', () => {
    assert.equal(access.OWNER_EMAIL, 'qamaraboalnaga@gmail.com');
    assert.equal(access.ADMIN_SECTIONS.length, 23);
    for (const sec of ['oils', 'offers', 'notes_finder', 'pricing', 'labels', 'products', 'orders', 'security', 'settings']) {
      assert.ok(access.ADMIN_SECTIONS.includes(sec), `Missing section ${sec}`);
    }
  });

  test('full admin gets all 23 sections; unprivileged customer gets zero sections', () => {
    const admin = { email: 'qamaraboalnaga@gmail.com', role: 'admin', admin_permissions: [] };
    assert.equal(access.isFullAdmin(admin), true);
    assert.equal(access.permittedSections(admin).length, 23);

    const customer = { email: 'client@example.com', role: 'customer', admin_permissions: [] };
    assert.equal(access.isFullAdmin(customer), false);
    assert.deepEqual(access.permittedSections(customer), []);
    assert.equal(access.canAccessSection(customer, 'orders'), false);
    assert.equal(access.canAccessSection(null, 'overview'), false);
  });

  test('staff permissions normalize cleanly in canonical order and ignore unknown sections', () => {
    const staff = { email: 'staff@qamar.eg', role: 'customer', admin_permissions: ['oils', 'notes_finder', 'fake_section'] };
    assert.deepEqual(access.permittedSections(staff), ['notes_finder', 'oils']);
    assert.equal(access.canAccessSection(staff, 'oils'), true);
    assert.equal(access.canAccessSection(staff, 'pricing'), false);
  });
});

describe('Arabic Formatting & Phone Normalization', () => {
  test('formats digits and EGP currency into Arabic-Indic output', () => {
    assert.equal(arabic.toArabicDigits('250 ml / 100'), '٢٥٠ ml / ١٠٠');
    assert.equal(arabic.formatEGP(1250), '١,٢٥٠ ج.م.');
    assert.equal(arabic.formatEGP(200, false), '200 ج.م.');
  });

  test('normalizes Egyptian phones including Arabic numerals and +20 prefix', () => {
    assert.equal(delivery.normalizePhone('+20 101 234 5678'), '01012345678');
    assert.equal(delivery.normalizePhone('00201155443322'), '01155443322');
    assert.equal(delivery.normalizePhone('٠١٠١٢٣٤٥٦٧٨'), '01012345678');
  });
});

describe('API Store Edge Caching & Security Boundary (api/store.ts)', () => {
  const sampleProductsResult = {
    products: [
      {
        id: 'p-1',
        name_ar: 'عطر قمر الساحر',
        price: 200,
        cost_price: 95,
        variants: [{ id: 'v1', label: '50ml', price: 200, costPrice: 70 }],
        is_hidden: false
      }
    ],
    total: 1
  };

  test('GET getProducts caches on CDN, ignores admin cookie & includeHidden, and strips costs', async () => {
    let seenOpts = null;
    const mockStore = {
      async getProducts(opts) {
        seenOpts = opts;
        return structuredClone(sampleProductsResult);
      }
    };
    const req = createMockReq({
      method: 'GET',
      query: { method: 'getProducts', limit: '400', offset: '0', includeHidden: 'true' },
      headers: { cookie: 'qamar_session=admin-token-should-be-ignored' }
    });
    const res = createMockRes();

    await storeApi.default(req, res, { sql: async () => [], store: mockStore, user: { role: 'admin' } });

    assert.equal(res.statusCode, 200);
    assert.equal(seenOpts.includeHidden, false);
    assert.equal(res.headers['cache-control'], 'public, max-age=0, s-maxage=30, stale-while-revalidate=120');
    assert.equal(res.body.result.products[0].cost_price, undefined);
    assert.equal(res.body.result.products[0].variants[0].costPrice, undefined);
  });

  test('GET getProducts keeps no-store when result is empty', async () => {
    const mockStore = {
      async getProducts() {
        return { products: [], total: 0 };
      }
    };
    const req = createMockReq({ method: 'GET', query: { method: 'getProducts', limit: '40', offset: '0' } });
    const res = createMockRes();

    await storeApi.default(req, res, { sql: async () => [], store: mockStore });

    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['cache-control'], 'no-store');
  });

  test('GET caches getCollections, getStoreSettings, and getFragranceNotes when non-empty', async () => {
    const mockStore = {
      async getCollections() { return [{ id: 'c1', handle: 'test', title_ar: 'عطور' }]; },
      async getStoreSettings() { return { shipping_fee: 60 }; },
      async getFragranceNotes() { return [{ product_id: 'p-1', top_notes: 'برغموت' }]; }
    };

    for (const method of ['getCollections', 'getStoreSettings', 'getFragranceNotes']) {
      const req = createMockReq({ method: 'GET', query: { method } });
      const res = createMockRes();
      await storeApi.default(req, res, { sql: async () => [], store: mockStore });
      assert.equal(res.statusCode, 200);
      assert.equal(res.headers['cache-control'], 'public, max-age=0, s-maxage=30, stale-while-revalidate=120', `Expected CDN cache header for ${method}`);
    }
  });

  test('GET rejects mutations and private ERP endpoints with 405 and no-store', async () => {
    for (const method of ['createOrder', 'getAllUsers', 'upsertOilReserve', 'updateBottleSupply', 'upsertFragranceNotes']) {
      const req = createMockReq({ method: 'GET', query: { method } });
      const res = createMockRes();
      await storeApi.default(req, res, { sql: async () => [], store: {} });
      assert.equal(res.statusCode, 405, `Expected 405 for GET ?method=${method}`);
      assert.equal(res.headers['cache-control'], 'no-store');
    }
  });

  test('POST sets no-store and enforces auth/section RBAC before touching DB', async () => {
    let mutated = false;
    const mockStore = {
      async upsertOilReserve() { mutated = true; return { success: true }; },
      async updateBottleSupply() { mutated = true; return { success: true }; },
      async upsertFragranceNotes() { mutated = true; return { success: true }; },
      async updateProduct() { mutated = true; return { success: true }; },
      async getAllUsers() { mutated = true; return []; }
    };

    for (const method of ['upsertOilReserve', 'updateBottleSupply', 'upsertFragranceNotes', 'updateProduct', 'getAllUsers']) {
      const req = createMockReq({
        method: 'POST',
        headers: { origin: 'https://qamar-fragrances.com' },
        body: { method, args: [{}] }
      });
      const res = createMockRes();
      await storeApi.default(req, res, { sql: async () => [], store: mockStore, user: null });
      assert.equal(res.statusCode, 403, `Expected 403 for unauthenticated ${method}`);
      assert.equal(res.headers['cache-control'], 'no-store');
    }
    assert.equal(mutated, false, 'Store methods must not run before auth fails');

    // Staff with only 'oils' permission cannot edit fragrance notes (403)
    const staffOnlyOils = { id: 's1', email: 's@q.eg', role: 'customer', admin_permissions: ['oils'] };
    const reqDenied = createMockReq({
      method: 'POST',
      headers: { origin: 'https://qamar-fragrances.com' },
      body: { method: 'upsertFragranceNotes', args: [{ product_id: 'p-1' }] }
    });
    const resDenied = createMockRes();
    await storeApi.default(reqDenied, resDenied, { sql: async () => [], store: mockStore, user: staffOnlyOils });
    assert.equal(resDenied.statusCode, 403);
    assert.equal(mutated, false);

    // Staff with 'oils' permission succeeds on upsertOilReserve
    const reqAllowed = createMockReq({
      method: 'POST',
      headers: { origin: 'https://qamar-fragrances.com' },
      body: { method: 'upsertOilReserve', args: [{ perfume_title: 'سوفاج' }] }
    });
    const resAllowed = createMockRes();
    await storeApi.default(reqAllowed, resAllowed, { sql: async () => [], store: mockStore, user: staffOnlyOils });
    assert.equal(resAllowed.statusCode, 200);
    assert.equal(mutated, true);
  });

  test('POST createOrder validates Egyptian phone & totals and enforces safe QMR order number', async () => {
    let seenPayload = null;
    const fakeSql = Object.assign(async () => [], {
      query: async (_queryText, params) => {
        seenPayload = JSON.parse(params[0]);
        return [{ id: seenPayload.id }];
      }
    });

    const reqInvalid = createMockReq({
      method: 'POST',
      headers: { origin: 'https://qamar-fragrances.com' },
      body: {
        method: 'createOrder',
        args: [{
          customer_name: 'أحمد',
          customer_phone: '12345',
          governorate: 'القاهرة',
          address_details: 'شارع عباس العقاد',
          subtotal: 200,
          shipping_fee: 60,
          total: 260,
          payment_method: 'cod',
          items: [{ product: { id: 'p-1', price: 200 }, quantity: 1, unitPrice: 200 }]
        }]
      }
    });
    const resInvalid = createMockRes();
    await storeApi.default(reqInvalid, resInvalid, { sql: fakeSql, store: {}, user: null });
    assert.equal(resInvalid.statusCode, 400);
    assert.equal(seenPayload, null);

    const reqValid = createMockReq({
      method: 'POST',
      headers: { origin: 'https://qamar-fragrances.com' },
      body: {
        method: 'createOrder',
        args: [{
          order_number: 'BAD-SPOOF-999',
          customer_name: 'محمد قمر',
          customer_phone: '+20 101 234 5678',
          governorate: 'القاهرة',
          city: 'مدينة نصر',
          address_details: 'شارع عباس العقاد',
          subtotal: 400,
          shipping_fee: 60,
          total: 460,
          payment_method: 'cod',
          items: [{ product: { id: 'p-1', name_ar: 'عطر قمر', price: 200 }, selectedSize: '50ml', quantity: 2, unitPrice: 200 }]
        }]
      }
    });
    const resValid = createMockRes();
    await storeApi.default(reqValid, resValid, { sql: fakeSql, store: {}, user: null });
    assert.equal(resValid.statusCode, 200);
    assert.equal(resValid.body.result, true);
    assert.match(seenPayload.order_number, /^QMR-/);
    assert.equal(seenPayload.customer_phone, '01012345678');
    assert.equal(seenPayload.payment_status, 'unpaid');
    assert.equal(seenPayload.order_status, 'pending');
  });
});

describe('Frontend Client & Guard Wiring Contracts', () => {
  test('neonDb client routes public catalog calls over GET and hidden admin reads over POST', () => {
    const neonDbSrc = readFileSync(resolve(ROOT, 'src/services/neonDb.ts'), 'utf8');
    assert.match(neonDbSrc, /async function callPublicStoreGet/);
    assert.match(neonDbSrc, /if \(params\?\.includeHidden\)\s*\{\s*return await callStore\('getProducts'/);
    assert.match(neonDbSrc, /callPublicStoreGet\('getCollections'\)/);
    assert.match(neonDbSrc, /callPublicStoreGet\('getStoreSettings'\)/);
  });

  test('AdminDashboard places React hooks before the !canAccessAdmin access guard return', () => {
    const adminSrc = readFileSync(resolve(ROOT, 'src/pages/admin/AdminDashboard.tsx'), 'utf8');
    const hookIdx = adminSrc.indexOf('useState');
    const guardIdx = adminSrc.indexOf('if (!canAccessAdmin)');
    assert.ok(hookIdx !== -1 && guardIdx !== -1, 'Expected useState and !canAccessAdmin guard');
    assert.ok(hookIdx < guardIdx, 'React hooks must execute unconditionally before !canAccessAdmin early return');
  });

  test('AuthModal wires Google Identity Services and Email OTP verification', () => {
    const authModalSrc = readFileSync(resolve(ROOT, 'src/components/AuthModal.tsx'), 'utf8');
    assert.match(authModalSrc, /loadGoogleIdentity/);
    assert.match(authModalSrc, /loginWithGoogle/);
    assert.match(authModalSrc, /renderButton/);
  });
});

describe('Google Sign-In Verification & Session Policy', () => {
  test('verifyGoogleCredential enforces verified Google emails and non-empty client ID fallback', async () => {
    assert.match(googleCred.DEFAULT_GOOGLE_CLIENT_ID, /apps\.googleusercontent\.com$/);
    await assert.rejects(() => googleCred.verifyGoogleCredential('short'), /Invalid Google credential/);
    await assert.rejects(
      () => googleCred.verifyGoogleCredential('x'.repeat(30), 'aud', {
        async verifyIdToken() { return { getPayload: () => ({ sub: '123', email: 'u@gmail.com', email_verified: false }) }; }
      }),
      /Unverified Google account/
    );
    const verified = await googleCred.verifyGoogleCredential('x'.repeat(30), 'aud', {
      async verifyIdToken() {
        return { getPayload: () => ({ sub: 'g-1', email: ' AbdoLailah586@Gmail.com ', name: 'Abdo', picture: 'https://pic', email_verified: true }) };
      }
    });
    assert.equal(verified.email, 'abdolailah586@gmail.com');
    assert.equal(verified.googleId, 'g-1');
  });

  test('api/google-auth sets no-store, rejects cross-origin, and promotes OWNER_EMAIL on first Google login', async () => {
    let seenRole = null;
    const mockSql = async (_strings, ...vals) => {
      seenRole = vals[4];
      return [{ id: vals[0], name: vals[1], email: vals[2], avatar: vals[3], phone: '', role: vals[4], provider: 'google', email_verified: true, addresses: [], created_at: '2026-01-01', admin_permissions: [], totp_enabled: false }];
    };

    const crossReq = createMockReq({ method: 'POST', headers: { origin: 'https://evil.example' }, body: { credential: 'x'.repeat(30) } });
    const crossRes = createMockRes();
    await googleAuthApi.default(crossReq, crossRes);
    assert.equal(crossRes.statusCode, 403);
    assert.equal(crossRes.headers['cache-control'], 'no-store');

    const okReq = createMockReq({ method: 'POST', headers: { origin: 'https://qamar-fragrances.com' }, body: { credential: 'x'.repeat(30) } });
    const okRes = createMockRes();
    await googleAuthApi.default(okReq, okRes, {
      verifyGoogleCredential: async () => ({ googleId: '99', email: 'qamaraboalnaga@gmail.com', name: 'Owner', avatar: '' }),
      sql: mockSql,
      issueSession: async () => {}
    });
    assert.equal(okRes.statusCode, 200);
    assert.equal(seenRole, 'admin');
    assert.equal(okRes.body.success, true);
    assert.equal(okRes.body.user.role, 'admin');
  });
});

describe('WhatsApp CRM Automation & Security Boundary', () => {
  test('GET getStoreSettings strips CRM URL/email/password secrets while preserving public flags', async () => {
    const mockStore = {
      async getStoreSettings() {
        return {
          whatsapp_number: '201003732029',
          shipping_fee: 60,
          auto_send_on_order: true,
          whatsapp_automation_url: 'https://crm.example',
          whatsapp_automation_email: 'secret@crm.pro',
          whatsapp_automation_pass: 'super-secret'
        };
      }
    };
    const req = createMockReq({ method: 'GET', query: { method: 'getStoreSettings' } });
    const res = createMockRes();
    await storeApi.default(req, res, { sql: async () => [], store: mockStore });

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.result.whatsapp_number, '201003732029');
    assert.equal(res.body.result.auto_send_on_order, true);
    assert.equal(res.body.result.whatsapp_automation_url, undefined);
    assert.equal(res.body.result.whatsapp_automation_email, undefined);
    assert.equal(res.body.result.whatsapp_automation_pass, undefined);
  });

  test('WhatsApp CRM admin RPCs reject unauthenticated callers with 403', async () => {
    for (const method of ['getWhatsAppAdminConfig', 'saveWhatsAppAdminConfig', 'testWhatsAppConnection', 'getWhatsAppNotifications', 'sendOrderWhatsApp', 'sendTestWhatsApp']) {
      const req = createMockReq({
        method: 'POST',
        headers: { origin: 'https://qamar-fragrances.com' },
        body: { method, args: [{}] }
      });
      const res = createMockRes();
      await storeApi.default(req, res, { sql: async () => [], store: {}, user: null });
      assert.equal(res.statusCode, 403, `Expected 403 for ${method}`);
    }
  });

  test('whatsappCrm builds Qamar fragrance templates and dispatches via CRM + logs in DB', async () => {
    assert.equal(whatsappCrm.formatWhatsAppPhone('٠١٠١٢٣٤٥٦٧٨'), '201012345678');

    const msg = whatsappCrm.buildServerOrderWhatsAppMessage('order_confirmed', {
      order_number: 'QMR-2026-101',
      customer_name: 'سارة',
      governorate: 'القاهرة',
      address_details: 'مدينة نصر',
      shipping_fee: 60,
      total: 410,
      payment_method: 'cod',
      items: [{ product: { name_ar: 'عطر سوفاج', price: 350 }, selectedSize: '50ml', quantity: 1, unitPrice: 350 }]
    });
    assert.match(msg, /QMR-2026-101/);
    assert.match(msg, /50ml/);
    assert.match(msg, /410/);

    const calls = [];
    let insertedLog = false;
    const fakeSql = Object.assign(async () => { insertedLog = true; return []; }, { query: async () => [] });
    const mockFetch = async (url, opts) => {
      calls.push({ url, body: JSON.parse(opts.body) });
      if (url.endsWith('/api/auth/login')) {
        return { ok: true, json: async () => ({ token: 'jwt-123' }) };
      }
      return { ok: true, json: async () => ({ ok: true }) };
    };

    const res = await whatsappCrm.dispatchWhatsAppViaCrm(fakeSql, {
      recipient: '01012345678',
      text: msg,
      type: 'order_confirmed',
      orderId: 'ord-1',
      orderNumber: 'QMR-2026-101',
      settings: {
        whatsapp_automation_url: 'https://crm.example',
        whatsapp_automation_email: 'bot@crm.pro',
        whatsapp_automation_pass: 'secret'
      }
    }, mockFetch);

    assert.equal(res.success, true);
    assert.equal(res.status, 'sent');
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, 'https://crm.example/api/auth/login');
    assert.equal(calls[1].url, 'https://crm.example/api/send');
    assert.equal(calls[1].body.to, '201012345678');
    assert.equal(insertedLog, true);
  });

  test('POST createOrder auto-dispatches order_confirmed WhatsApp when configured', async () => {
    const dispatched = [];
    const fakeSql = Object.assign(async () => [], {
      query: async (_q, params) => [{ id: JSON.parse(params[0]).id }]
    });
    const req = createMockReq({
      method: 'POST',
      headers: { origin: 'https://qamar-fragrances.com' },
      body: {
        method: 'createOrder',
        args: [{
          customer_name: 'محمد قمر',
          customer_phone: '01012345678',
          governorate: 'القاهرة',
          address_details: 'شارع عباس العقاد',
          subtotal: 350,
          shipping_fee: 60,
          total: 410,
          payment_method: 'cod',
          items: [{ product: { id: 'p-1', name_ar: 'عطر قمر', price: 350 }, selectedSize: '50ml', quantity: 1, unitPrice: 350 }]
        }]
      }
    });
    const res = createMockRes();
    await storeApi.default(req, res, {
      sql: fakeSql,
      store: {
        async getStoreSettings() {
          return {
            auto_send_on_order: true,
            whatsapp_automation_url: 'https://crm.example',
            whatsapp_automation_email: 'bot@crm.pro',
            whatsapp_automation_pass: 'secret'
          };
        }
      },
      user: null,
      dispatchWhatsApp: async (_sql, payload) => { dispatched.push(payload); return { success: true }; }
    });

    assert.equal(res.statusCode, 200);
    assert.equal(dispatched.length, 1);
    assert.equal(dispatched[0].type, 'order_confirmed');
    assert.equal(dispatched[0].recipient, '01012345678');
  });
});

describe('Installable PWA & Mobile/Desktop Responsive Contracts', () => {
  test('manifest.webmanifest defines standalone install config, shortcuts, and existing PNG icons', () => {
    const manifest = JSON.parse(readFileSync(resolve(ROOT, 'public/manifest.webmanifest'), 'utf8'));
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.start_url, '/ar');
    assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2);
    for (const icon of manifest.icons) {
      const diskPath = resolve(ROOT, 'public', icon.src.replace(/^\//, ''));
      assert.ok(existsSync(diskPath), `Missing manifest icon file: ${diskPath}`);
    }
    assert.ok(existsSync(resolve(ROOT, 'public/pwa/apple-touch-icon.png')));
  });

  test('Service Worker builder keeps /api/ network-only, never caches stale /index.html or /assets/, and provides SKIP_WAITING', () => {
    const buildPwaSrc = readFileSync(resolve(ROOT, 'scripts/build_pwa.mjs'), 'utf8');
    const appSrc = readFileSync(resolve(ROOT, 'src/App.tsx'), 'utf8');
    const mainSrc = readFileSync(resolve(ROOT, 'src/main.tsx'), 'utf8');
    assert.match(buildPwaSrc, /url\.pathname\.startsWith\('\/api\/'\)\) return/);
    assert.match(buildPwaSrc, /qamar-app-v4/);
    assert.doesNotMatch(buildPwaSrc, /c\.put\('\/index\.html'/);
    assert.doesNotMatch(buildPwaSrc, /url\.pathname\.startsWith\('\/assets\/'\)/);
    assert.match(buildPwaSrc, /SKIP_WAITING/);
    assert.match(buildPwaSrc, /\/offline\.html/);
    assert.match(appSrc, /StoreErrorBoundary/);
    assert.match(mainSrc, /vite:preloadError/);
  });

  test('App renders PwaStatus and dedicated MobileBottomNav shell', () => {
    const appSrc = readFileSync(resolve(ROOT, 'src/App.tsx'), 'utf8');
    const bottomSrc = readFileSync(resolve(ROOT, 'src/components/MobileBottomNav.tsx'), 'utf8');
    assert.match(appSrc, /PwaStatus/);
    assert.match(appSrc, /MobileBottomNav/);
    assert.match(appSrc, /qamar-page-enter/);
    assert.match(bottomSrc, /md:hidden/);
  });

  test('ProductCard shows second image on hover with silky zoom and Home Hero animates on open', () => {
    const cardSrc = readFileSync(resolve(ROOT, 'src/components/ProductCard.tsx'), 'utf8');
    const homeSrc = readFileSync(resolve(ROOT, 'src/pages/Home.tsx'), 'utf8');
    assert.match(cardSrc, /product\.images\?\.\[1\]/);
    assert.match(cardSrc, /group-hover:opacity-100/);
    assert.match(homeSrc, /qamar-hero-kenburns/);
    assert.match(homeSrc, /qamar-hero-up/);
  });

  test('Navbar and Footer render real vector SocialIconLinks instead of plain text abbreviations', () => {
    const navSrc = readFileSync(resolve(ROOT, 'src/components/Navbar.tsx'), 'utf8');
    const footerSrc = readFileSync(resolve(ROOT, 'src/components/Footer.tsx'), 'utf8');
    const socialSrc = readFileSync(resolve(ROOT, 'src/components/SocialIcons.tsx'), 'utf8');
    assert.match(navSrc, /SocialIconLinks/);
    assert.match(footerSrc, /SocialIconLinks/);
    assert.doesNotMatch(navSrc, />IG<|>WA<|>TT</);
    assert.doesNotMatch(footerSrc, />IG<|>WA<|>TT</);
    assert.match(socialSrc, /<svg viewBox="0 0 24 24"/);
  });
});

describe('Customer Account Management & Deletion (Profile / api/store)', () => {
  test('POST deleteUser permanently deletes self-account and clears session cookie', async () => {
    let deletedId = null;
    const mockSql = async (strings, ...vals) => {
      const q = strings.join('?');
      if (q.includes('DELETE FROM users')) {
        deletedId = vals[0];
        return [{ id: vals[0] }];
      }
      return [];
    };

    const customer = { id: 'usr-cust-1', email: 'abdolailah586@gmail.com', role: 'customer', admin_permissions: [] };
    const reqOther = createMockReq({
      method: 'POST',
      headers: { origin: 'https://qamar-fragrances.com' },
      body: { method: 'deleteUser', args: ['usr-other-2'] }
    });
    const resOther = createMockRes();
    await storeApi.default(reqOther, resOther, { sql: mockSql, store: {}, user: customer });
    assert.equal(resOther.statusCode, 403);
    assert.equal(deletedId, null);

    const reqSelf = createMockReq({
      method: 'POST',
      headers: { origin: 'https://qamar-fragrances.com', cookie: 'qamar_session=' + 'a'.repeat(64) },
      body: { method: 'deleteUser', args: ['usr-cust-1'] }
    });
    const resSelf = createMockRes();
    await storeApi.default(reqSelf, resSelf, { sql: mockSql, store: {}, user: customer });
    assert.equal(resSelf.statusCode, 200);
    assert.equal(resSelf.body.result.success, true);
    assert.equal(deletedId, 'usr-cust-1');
    assert.match(resSelf.headers['set-cookie'] || '', /qamar_session=;.*Max-Age=0/);
  });

  test('POST changePassword allows Google users without password_hash to set an initial password', async () => {
    let savedHash = null;
    const mockSql = async (strings, ...vals) => {
      const q = strings.join('?');
      if (q.includes('SELECT password_hash FROM users')) return [{ password_hash: '' }];
      if (q.includes('UPDATE users SET password_hash')) { savedHash = vals[0]; return []; }
      return [];
    };

    const googleUser = { id: 'usr-google-1', email: 'g@gmail.com', role: 'customer', provider: 'google', admin_permissions: [] };
    const req = createMockReq({
      method: 'POST',
      headers: { origin: 'https://qamar-fragrances.com' },
      body: { method: 'changePassword', args: ['usr-google-1', '', 'NewStrongPass123'] }
    });
    const res = createMockRes();
    await storeApi.default(req, res, { sql: mockSql, store: {}, user: googleUser });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.result.success, true);
    assert.match(savedHash, /^scrypt\$/);
  });

  test('Profile page renders sidebar tabs, edit buttons, and deleteAccount action', () => {
    const profileSrc = readFileSync(resolve(ROOT, 'src/pages/Profile.tsx'), 'utf8');
    assert.match(profileSrc, /حسابي/);
    assert.match(profileSrc, /طلباتي/);
    assert.match(profileSrc, /عناويني/);
    assert.match(profileSrc, /حذف الحساب/);
    assert.match(profileSrc, /deleteAccount/);
  });
});

describe('Checkout GPS & Manual Map Location Picker', () => {
  test('validates safe Google Maps URLs and persists coordinates cleanly via delivery notes', () => {
    assert.equal(delivery.isGoogleMapsUrl(''), true);
    assert.equal(delivery.isGoogleMapsUrl('https://www.google.com/maps?q=31.0409,31.3785'), true);
    assert.equal(delivery.isGoogleMapsUrl('https://maps.app.goo.gl/abc123'), true);
    assert.equal(delivery.isGoogleMapsUrl('javascript:alert(1)'), false);
    assert.equal(delivery.isGoogleMapsUrl('https://evil.example.com/maps?q=1,2'), false);

    const url = delivery.coordsToGoogleMapsUrl(31.0409123, 31.3785123);
    assert.equal(url, 'https://www.google.com/maps?q=31.040912,31.378512');

    const encoded = delivery.encodeDeliveryNotes({
      city: 'المنصورة',
      address_details: 'شارع الجمهورية',
      notes: 'تغليف هدية',
      customer_whatsapp: '01003732029',
      google_maps_url: url,
      latitude: 31.0409123,
      longitude: 31.3785123
    });
    const decoded = delivery.decodeDeliveryNotes(encoded);
    assert.equal(decoded.google_maps_url, url);
    assert.equal(decoded.latitude, 31.040912);
    assert.equal(decoded.longitude, 31.378512);

    const unsafeDecoded = delivery.decodeDeliveryNotes(JSON.stringify({
      city: 'القاهرة',
      google_maps_url: 'javascript:alert(1)'
    }));
    assert.equal(unsafeDecoded.google_maps_url, undefined);
  });

  test('matches Arabic/English reverse-geocoded governorate names accurately', () => {
    assert.equal(egyptLocation.matchGovernorateFromText('محافظة الدقهلية، المنصورة'), 'الدقهلية - المنصورة');
    assert.equal(egyptLocation.matchGovernorateFromText('Cairo Governorate, Egypt'), 'القاهرة');
    assert.equal(egyptLocation.matchGovernorateFromText('Alexandria, Egypt'), 'الإسكندرية');
  });

  test('includes delivery map URL in WhatsApp confirmation for legacy orders while Checkout omits GPS/location prompts', () => {
    const mapUrl = 'https://www.google.com/maps?q=31.040900,31.378500';
    const withMap = whatsappCrm.buildServerOrderWhatsAppMessage('order_confirmed', {
      order_number: 'QMR-2026-999111',
      customer_name: 'عميل الخريطة',
      governorate: 'الدقهلية - المنصورة',
      shipping_fee: 45,
      total: 495,
      payment_method: 'cod',
      google_maps_url: mapUrl,
      items: []
    });
    assert.match(withMap, /https:\/\/www\.google\.com\/maps\?q=31\.040900,31\.378500/);

    const checkoutSrc = readFileSync(resolve(ROOT, 'src/pages/Checkout.tsx'), 'utf8');
    const adminOrdersSrc = readFileSync(resolve(ROOT, 'src/pages/admin/OrdersCrmSupportPanel.tsx'), 'utf8');
    assert.doesNotMatch(checkoutSrc, /navigator\.geolocation\.getCurrentPosition/);
    assert.doesNotMatch(checkoutSrc, /LocationPickerMap/);
    assert.doesNotMatch(checkoutSrc, /input-google-maps-url/);
    assert.doesNotMatch(checkoutSrc, /customerWhatsapp/);
    assert.match(adminOrdersSrc, /google_maps_url/);
  });
});

describe('Admin Users CRM, Insights & Legal Policy Pages', () => {
  test('adminCreateUser enforces Full Admin RBAC, hashes passwords, and strips secrets', async () => {
    const insertedRows = [];
    const mockSql = async (strings, ...vals) => {
      const q = strings.join('?');
      if (q.includes('SELECT id FROM users WHERE lower(email)')) {
        return vals[0] === 'existing@qamar.com' ? [{ id: 'usr-old' }] : [];
      }
      if (q.includes('INSERT INTO users')) {
        const row = {
          id: vals[0],
          name: vals[1],
          email: vals[2],
          phone: vals[3],
          password_hash: vals[4],
          role: vals[5],
          admin_permissions: JSON.parse(vals[6] || '[]'),
          provider: 'email',
          email_verified: true,
          addresses: [],
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        };
        insertedRows.push(row);
        return [row];
      }
      return [];
    };

    const staffOnly = { id: 'usr-staff', email: 'staff@qamar.com', role: 'customer', admin_permissions: ['users'] };
    const reqDenied = createMockReq({
      method: 'POST',
      headers: { origin: 'https://qamar-fragrances.com' },
      body: { method: 'adminCreateUser', args: [{ name: 'موظف', email: 'new@qamar.com', password: 'Password123', role: 'customer', permissions: ['orders'] }] }
    });
    const resDenied = createMockRes();
    await storeApi.default(reqDenied, resDenied, { sql: mockSql, store: {}, user: staffOnly });
    assert.equal(resDenied.statusCode, 403);

    const admin = { id: 'usr-owner', email: 'qamaraboalnaga@gmail.com', role: 'admin', admin_permissions: [] };
    const reqOk = createMockReq({
      method: 'POST',
      headers: { origin: 'https://qamar-fragrances.com' },
      body: { method: 'adminCreateUser', args: [{ name: 'أحمد مبيعات', email: 'Ahmed@Qamar.com', phone: '01012345678', password: 'Password123', role: 'customer', permissions: ['orders', 'crm'] }] }
    });
    const resOk = createMockRes();
    await storeApi.default(reqOk, resOk, { sql: mockSql, store: {}, user: admin });
    assert.equal(resOk.statusCode, 200);
    assert.equal(resOk.body.result.success, true);
    assert.equal(resOk.body.result.user.email, 'ahmed@qamar.com');
    assert.equal(resOk.body.result.user.password_hash, undefined);
    assert.deepEqual(resOk.body.result.user.admin_permissions, ['orders', 'crm']);
    assert.match(insertedRows[0].password_hash, /^scrypt\$/);

    const reqDup = createMockReq({
      method: 'POST',
      headers: { origin: 'https://qamar-fragrances.com' },
      body: { method: 'adminCreateUser', args: [{ name: 'مكرر', email: 'existing@qamar.com', password: 'Password123', role: 'customer' }] }
    });
    const resDup = createMockRes();
    await storeApi.default(reqDup, resDup, { sql: mockSql, store: {}, user: admin });
    assert.equal(resDup.statusCode, 409);
  });

  test('getAllUsers and getUserInsights require users section and preserve CRM telemetry', async () => {
    const customer = { id: 'usr-1', email: 'c@qamar.com', role: 'customer', admin_permissions: [] };
    const staffWithUsers = { id: 'usr-2', email: 'u@qamar.com', role: 'customer', admin_permissions: ['users'] };
    const fakeStore = {
      async getAllUsers() {
        return [{
          id: 'usr-9',
          name: 'سارة',
          email: 'sara@example.com',
          phone: '01001112223',
          role: 'customer',
          provider: 'google',
          email_verified: true,
          created_at: '2026-11-20T10:00:00Z',
          last_seen_at: '2026-11-25T14:00:00Z',
          last_activity_at: '2026-11-25T14:05:00Z',
          orders_count: 3,
          completed_orders_count: 2,
          total_spent: 1850,
          cart_items_count: 2,
          cart_subtotal: 700,
          views_count: 15,
          password_hash: 'secret-should-strip'
        }];
      },
      async getUserInsights(id) {
        return { success: true, user: { id }, recentViews: [{ product_id: 'p1', view_count: 2 }], activeCarts: [{ items: [{}], subtotal: 400 }], orders: [] };
      }
    };

    const res403 = createMockRes();
    await storeApi.default(createMockReq({ method: 'POST', headers: { origin: 'https://qamar-fragrances.com' }, body: { method: 'getUserInsights', args: ['usr-9'] } }), res403, { sql: async () => [], store: fakeStore, user: customer });
    assert.equal(res403.statusCode, 403);

    const resList = createMockRes();
    await storeApi.default(createMockReq({ method: 'POST', headers: { origin: 'https://qamar-fragrances.com' }, body: { method: 'getAllUsers', args: [] } }), resList, { sql: async () => [], store: fakeStore, user: staffWithUsers });
    assert.equal(resList.statusCode, 200);
    assert.equal(resList.body.result[0].views_count, 15);
    assert.equal(resList.body.result[0].cart_items_count, 2);
    assert.equal(resList.body.result[0].completed_orders_count, 2);
    assert.equal(resList.body.result[0].password_hash, undefined);

    const resIns = createMockRes();
    await storeApi.default(createMockReq({ method: 'POST', headers: { origin: 'https://qamar-fragrances.com' }, body: { method: 'getUserInsights', args: ['usr-9'] } }), resIns, { sql: async () => [], store: fakeStore, user: staffWithUsers });
    assert.equal(resIns.statusCode, 200);
    assert.equal(resIns.body.result.recentViews.length, 1);
  });

  test('UsersCrmPanel, PolicyPage, Footer, and StoreContext expose full user CRM and policy routes', () => {
    const crmSrc = readFileSync(resolve(ROOT, 'src/pages/admin/UsersCrmPanel.tsx'), 'utf8');
    const policySrc = readFileSync(resolve(ROOT, 'src/pages/PolicyPage.tsx'), 'utf8');
    const policyDefaultsSrc = readFileSync(resolve(ROOT, 'src/utils/policyDefaults.ts'), 'utf8');
    const policyEditorSrc = readFileSync(resolve(ROOT, 'src/pages/admin/PolicyPagesEditorCard.tsx'), 'utf8');
    const footerSrc = readFileSync(resolve(ROOT, 'src/components/Footer.tsx'), 'utf8');
    const ctxSrc = readFileSync(resolve(ROOT, 'src/context/StoreContext.tsx'), 'utf8');
    const appSrc = readFileSync(resolve(ROOT, 'src/App.tsx'), 'utf8');

    assert.match(crmSrc, /إضافة حساب جديد/);
    assert.match(crmSrc, /حذف الحساب/);
    assert.match(crmSrc, /آخر 15 منتج زارهم/);
    assert.match(crmSrc, /في السلة الآن/);
    assert.match(crmSrc, /الأوردرات المنفذة/);
    assert.match(crmSrc, /آخر ترافيك/);

    assert.match(policySrc, /getDefaultPolicyDoc/);
    assert.match(policySrc, /policy_pages/);
    assert.match(policyDefaultsSrc, /شروط وأحكام استخدام المتجر/);
    assert.match(policyDefaultsSrc, /سياسة الخصوصية وحماية البيانات/);
    assert.match(policyDefaultsSrc, /سياسة الاستبدال والاسترجاع/);
    assert.match(policyDefaultsSrc, /سياسة الشحن والتوصيل/);
    assert.match(policyEditorSrc, /تعديل محتوى صفحات السياسات والشروط والأحكام/);
    assert.match(footerSrc, /navigate\('terms'\)/);
    assert.match(footerSrc, /navigate\('privacy'\)/);
    assert.match(footerSrc, /navigate\('refund'\)/);
    assert.match(footerSrc, /navigate\('shipping'\)/);
    assert.match(ctxSrc, /\/ar\/privacy-policy/);
    assert.match(ctxSrc, /\/ar\/return-policy/);
    assert.match(ctxSrc, /\/ar\/shipping-policy/);
    assert.match(appSrc, /PolicyPage/);
  });
});

describe('Admin WhatsApp Alert on New Orders', () => {
  test('POST createOrder dispatches instant admin_new_order WhatsApp with customer details, payment method, and direct chat link', async () => {
    const dispatched = [];
    const fakeSql = Object.assign(async () => [], {
      query: async (_q, params) => [{ id: JSON.parse(params[0]).id }]
    });
    const req = createMockReq({
      method: 'POST',
      headers: { origin: 'https://qamar-fragrances.com' },
      body: {
        method: 'createOrder',
        args: [{
          customer_name: 'أحمد قمر',
          customer_phone: '01098765432',
          customer_whatsapp: '01098765432',
          governorate: 'الدقهلية - المنصورة',
          city: 'المنصورة',
          address_details: 'شارع الجمهورية برج النيل',
          google_maps_url: 'https://www.google.com/maps?q=31.040900,31.378500',
          subtotal: 350,
          shipping_fee: 45,
          total: 395,
          payment_method: 'instapay',
          payment_reference: 'IP-9988',
          notes: 'الاتصال قبل الوصول',
          items: [{ product: { id: 'p-1', name_ar: 'عطر ميجامير', price: 350 }, selectedSize: '50ml', quantity: 1, unitPrice: 350 }]
        }]
      }
    });
    const res = createMockRes();
    await storeApi.default(req, res, {
      sql: fakeSql,
      store: {
        async getStoreSettings() {
          return {
            whatsapp_number: '201003732029',
            admin_alert_whatsapp_number: '01003732029, 01554826209',
            auto_send_on_order: true,
            auto_alert_admin_on_order: true,
            whatsapp_automation_url: 'https://crm.example',
            whatsapp_automation_email: 'bot@crm.pro',
            whatsapp_automation_pass: 'secret'
          };
        }
      },
      user: null,
      dispatchWhatsApp: async (_sql, payload) => { dispatched.push(payload); return { success: true }; }
    });

    assert.equal(res.statusCode, 200);
    assert.equal(dispatched.length, 3);
    assert.equal(dispatched[0].type, 'order_confirmed');
    assert.equal(dispatched[0].recipient, '01098765432');

    const adminAlerts = dispatched.filter(d => d.type === 'admin_new_order');
    assert.equal(adminAlerts.length, 2);
    assert.deepEqual(adminAlerts.map(a => a.recipient), ['201003732029', '201554826209']);

    const body = adminAlerts[0].text;
    assert.match(body, /أحمد قمر/);
    assert.match(body, /01098765432/);
    assert.match(body, /عطر ميجامير/);
    assert.match(body, /395/);
    assert.match(body, /إنستاباي InstaPay/);
    assert.match(body, /IP-9988/);
    assert.match(body, /https:\/\/wa\.me\/201098765432\?text=/);
    assert.match(body, /https:\/\/www\.google\.com\/maps\?q=31\.040900,31\.378500/);
  });

  test('SystemAdminPanel exposes admin order alert toggle, recipient phone input, and admin_new_order template', () => {
    const sysSrc = readFileSync(resolve(ROOT, 'src/pages/admin/SystemAdminPanel.tsx'), 'utf8');
    assert.match(sysSrc, /admin_new_order/);
    assert.match(sysSrc, /auto_alert_admin_on_order/);
    assert.match(sysSrc, /admin_alert_whatsapp_number/);
    assert.match(sysSrc, /تنبيه فوري للأدمن على الواتساب عند وصول أي طلب جديد/);
  });
});

describe('Guest Tracking, Ad Attribution, SEO & Home Recently Viewed', () => {
  test('detectVisitorAttribution accurately classifies Facebook, Instagram, TikTok, Google Ads/Search, and device type', () => {
    const fb = attribution.detectVisitorAttribution({
      search: '?utm_source=facebook&utm_medium=cpc&utm_campaign=ramadan_oud&fbclid=IwAR123',
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148',
      pathname: '/ar/shop'
    });
    assert.equal(fb.source_channel, 'facebook_ads');
    assert.match(fb.source_label, /إعلان فيسبوك/);
    assert.equal(fb.utm_campaign, 'ramadan_oud');
    assert.match(fb.device_type, /موبايل/);

    const ig = attribution.detectVisitorAttribution({
      referrer: 'https://l.instagram.com/',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      pathname: '/ar'
    });
    assert.equal(ig.source_channel, 'instagram');
    assert.match(ig.source_label, /إنستجرام/);
    assert.match(ig.device_type, /Desktop/);

    const tt = attribution.detectVisitorAttribution({
      search: '?ttclid=abc999&utm_campaign=megamare_video',
      pathname: '/ar/product/all/megamare'
    });
    assert.equal(tt.source_channel, 'tiktok_ads');
    assert.match(tt.source_label, /إعلان تيك توك/);

    const gSearch = attribution.detectVisitorAttribution({
      referrer: 'https://www.google.com/',
      pathname: '/ar'
    });
    assert.equal(gSearch.source_channel, 'google_search');
    assert.match(gSearch.source_label, /بحث جوجل/);

    const gAds = attribution.detectVisitorAttribution({
      search: '?gclid=CjwKCAiA',
      pathname: '/ar'
    });
    assert.equal(gAds.source_channel, 'google_ads');
    assert.match(gAds.source_label, /إعلان جوجل/);
  });

  test('getGuestVisitors, getGuestInsights, and deleteGuestVisitor enforce RBAC safely', async () => {
    const customer = { id: 'usr-c', email: 'c@qamar.com', role: 'customer', admin_permissions: [] };
    const crmStaff = { id: 'usr-s', email: 'crm@qamar.com', role: 'customer', admin_permissions: ['crm'] };
    const fullAdmin = { id: 'usr-a', email: 'admin@qamar.com', role: 'admin', admin_permissions: [] };
    const fakeStore = {
      async getGuestVisitors() { return [{ session_id: 'qmr_123', source_channel: 'tiktok_ads', views_count: 4 }]; },
      async getGuestInsights(sid) { return { success: true, guest: { session_id: sid }, recentViews: [], orders: [] }; },
      async deleteGuestVisitor(sid) { return { success: true, sid }; }
    };

    const r403 = createMockRes();
    await storeApi.default(createMockReq({ method: 'POST', headers: { origin: 'https://qamar-fragrances.com' }, body: { method: 'getGuestVisitors', args: [] } }), r403, { sql: async () => [], store: fakeStore, user: customer });
    assert.equal(r403.statusCode, 403);

    const rGuests = createMockRes();
    await storeApi.default(createMockReq({ method: 'POST', headers: { origin: 'https://qamar-fragrances.com' }, body: { method: 'getGuestVisitors', args: [] } }), rGuests, { sql: async () => [], store: fakeStore, user: crmStaff });
    assert.equal(rGuests.statusCode, 200);
    assert.equal(rGuests.body.result[0].source_channel, 'tiktok_ads');

    const rDelDenied = createMockRes();
    await storeApi.default(createMockReq({ method: 'POST', headers: { origin: 'https://qamar-fragrances.com' }, body: { method: 'deleteGuestVisitor', args: ['qmr_123'] } }), rDelDenied, { sql: async () => [], store: fakeStore, user: crmStaff });
    assert.equal(rDelDenied.statusCode, 403);

    const rDelOk = createMockRes();
    await storeApi.default(createMockReq({ method: 'POST', headers: { origin: 'https://qamar-fragrances.com' }, body: { method: 'deleteGuestVisitor', args: ['qmr_123'] } }), rDelOk, { sql: async () => [], store: fakeStore, user: fullAdmin });
    assert.equal(rDelOk.statusCode, 200);
  });

  test('SEO JSON-LD Product/Store schemas, sitemap.xml, robots.txt, and Home Recently Viewed section work cleanly', async () => {
    const productSchemas = seo.buildProductJsonLd('https://qamar-fragrances.com', {
      id: 'p1',
      handle: 'sauvage-elixir',
      sku: 'QMR-01',
      name_ar: 'سوفاج اليكسير',
      name_en: 'Sauvage Elixir',
      category: 'عطور-رجالى-ديزاينر',
      brand: 'Dior / Qamar',
      price: 350,
      in_stock: true,
      variants: [{ label: '30ml', price: 250 }, { label: '50ml', price: 350 }],
      images: ['/qamar-images/test.webp']
    }, { store_name_ar: 'قمر للعطور' }, [{ rating: 5, status: 'approved' }]);
    assert.equal(productSchemas[0]['@type'], 'Product');
    assert.equal(productSchemas[0].offers['@type'], 'AggregateOffer');
    assert.equal(productSchemas[0].offers.priceCurrency, 'EGP');
    assert.equal(productSchemas[0].aggregateRating.ratingValue, 5);
    assert.equal(productSchemas[1]['@type'], 'BreadcrumbList');

    let xmlBody = '';
    const sRes = {
      setHeader() {},
      status() { return this; },
      send(body) { xmlBody = body; return this; }
    };
    await sitemapApi.default({ headers: { host: 'qamar-fragrances.com', 'x-forwarded-proto': 'https' } }, sRes);
    assert.match(xmlBody, /<urlset/);
    assert.match(xmlBody, /https:\/\/qamar-fragrances\.com\/ar\/shop/);
    assert.match(xmlBody, /https:\/\/qamar-fragrances\.com\/ar\/privacy-policy/);

    const robots = readFileSync(resolve(ROOT, 'public/robots.txt'), 'utf8');
    const vercelCfg = readFileSync(resolve(ROOT, 'vercel.json'), 'utf8');
    const homeSrc = readFileSync(resolve(ROOT, 'src/pages/Home.tsx'), 'utf8');
    const crmSrc = readFileSync(resolve(ROOT, 'src/pages/admin/UsersCrmPanel.tsx'), 'utf8');

    assert.match(robots, /Sitemap: https:\/\/qamar-fragrances\.com\/sitemap\.xml/);
    assert.match(vercelCfg, /\/sitemap\.xml/);
    assert.match(homeSrc, /عطور زرتها مؤخراً/);
    assert.match(homeSrc, /home-recently-viewed/);
    assert.match(crmSrc, /الزوار بدون حساب/);
  });
});

describe('Meta Ads Tools: Social Crawler OG, Catalog Feed CSV/XML, Pixel & Encoded Links', () => {
  test('encodes Arabic/space product handles for Meta Carousel URLs and validates Meta Pixel IDs strictly', () => {
    const adUrl = adLinks.buildProductAdUrl({
      origin: 'https://qamarfragrances.com',
      handle: 'Timber Amouage تيمبر امواج',
      source: 'facebook',
      medium: 'cpc',
      campaign: 'winter_ads'
    });
    assert.match(adUrl, /^https:\/\/qamarfragrances\.com\/ar\/product\/all\/Timber%20Amouage/);
    assert.doesNotMatch(adUrl, /\s/);
    assert.match(adUrl, /utm_source=facebook/);
    assert.match(adUrl, /utm_campaign=winter_ads/);

    assert.equal(metaPixel.normalizeMetaPixelId('123456789012345'), '123456789012345');
    assert.equal(metaPixel.normalizeMetaPixelId('  9876543210  '), '9876543210');
    assert.equal(metaPixel.normalizeMetaPixelId('alert(1)'), '');
    assert.equal(metaPixel.normalizeMetaPixelId('123'), '');
  });

  test('meta-feed.js generates valid Meta Commerce CSV and XML feeds with EGP prices and encoded links', async () => {
    const sampleProducts = [{
      id: 'Product_1',
      handle: 'Gris Charnel BDK Parfums',
      name_ar: 'جريس تشارنيل BDK',
      brand: 'BDK Parfums',
      price: 175,
      stock_quantity: 20,
      images: ['/qamar-images/img1.webp', '/qamar-images/img2.webp'],
      specs: {}
    }];

    let csvOut = '';
    await metaFeedApi.default(
      { url: '/api/meta-feed?format=csv', headers: { host: 'qamarfragrances.com', 'x-forwarded-proto': 'https' } },
      { setHeader() {}, status() { return this; }, send(b) { csvOut = b; return this; } },
      { products: sampleProducts }
    );
    assert.match(csvOut, /id,title,description,availability,condition,price,link,image_link/);
    assert.match(csvOut, /"175\.00 EGP"/);
    assert.match(csvOut, /https:\/\/qamarfragrances\.com\/ar\/product\/all\/Gris%20Charnel%20BDK%20Parfums/);
    assert.match(csvOut, /https:\/\/qamarfragrances\.com\/qamar-images\/img1\.webp/);

    let xmlOut = '';
    await metaFeedApi.default(
      { url: '/api/meta-feed?format=xml', headers: { host: 'qamarfragrances.com', 'x-forwarded-proto': 'https' } },
      { setHeader() {}, status() { return this; }, send(b) { xmlOut = b; return this; } },
      { products: sampleProducts }
    );
    assert.match(xmlOut, /<g:id>Product_1<\/g:id>/);
    assert.match(xmlOut, /<g:price>175\.00 EGP<\/g:price>/);
    assert.match(xmlOut, /<g:image_link>https:\/\/qamarfragrances\.com\/qamar-images\/img1\.webp<\/g:image_link>/);
  });

  test('og-product.js and vercel.json serve product OpenGraph metadata to Facebook/Instagram/WhatsApp bots', async () => {
    let htmlOut = '';
    await ogProductApi.default(
      { query: { id: 'Gris%20Charnel%20BDK%20Parfums' }, headers: { host: 'qamarfragrances.com', 'x-forwarded-proto': 'https' } },
      { setHeader() {}, status() { return this; }, send(b) { htmlOut = b; return this; } },
      {
        product: {
          id: 'Product_1',
          handle: 'Gris Charnel BDK Parfums',
          name_ar: 'Gris Charnel BDK Parfums',
          brand: 'BDK Parfums',
          price: 175,
          stock_quantity: 10,
          images: ['/qamar-images/img1.webp']
        }
      }
    );
    assert.match(htmlOut, /property="og:image" content="https:\/\/qamarfragrances\.com\/qamar-images\/img1\.webp"/);
    assert.match(htmlOut, /property="product:price:amount" content="175"/);
    assert.match(htmlOut, /property="product:price:currency" content="EGP"/);
    assert.match(htmlOut, /application\/ld\+json/);

    const vercelCfg = JSON.parse(readFileSync(resolve(ROOT, 'vercel.json'), 'utf8'));
    const botRewrites = (vercelCfg.rewrites || []).filter(r => String(r.destination || '').includes('/api/og-product'));
    assert.ok(botRewrites.length >= 2);
    assert.match(botRewrites[0].has[0].value, /facebookexternalhit/);
    assert.match(botRewrites[0].has[0].value, /WhatsApp/);
    const botRewriteRe = new RegExp(botRewrites[0].has[0].value);
    assert.equal(botRewriteRe.test('facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)'), true);
    assert.equal(botRewriteRe.test('WhatsApp/2.24.6.79 A'), true);
    assert.equal(
      botRewriteRe.test('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21F90 Instagram 334.0.0.21.92'),
      false,
      'Instagram in-app browser must NOT be rewritten to static OG preview'
    );
    assert.equal(
      botRewriteRe.test('Mozilla/5.0 (Linux; Android 13; SM-S918B; wv) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/445.0.0.34.118;]'),
      false,
      'Facebook in-app browser must NOT be rewritten to static OG preview'
    );
    assert.ok(vercelCfg.rewrites.some(r => r.source === '/meta-feed.csv'));
    assert.ok(vercelCfg.rewrites.some(r => r.source === '/meta-feed.xml'));

    const marketingSrc = readFileSync(resolve(ROOT, 'src/pages/admin/MarketingAdToolsCard.tsx'), 'utf8');
    assert.match(marketingSrc, /meta-feed\.csv/);
    assert.match(marketingSrc, /meta_pixel_id/);
  });
});

describe('Online Payment Gateway Infrastructure (Kashier / Paymob) & Liquid Glass Dock', () => {
  test('GET getStoreSettings strips payment secrets while exposing safe payment_gateway_public capabilities', async () => {
    const mockStore = {
      async getStoreSettings() {
        return {
          whatsapp_number: '201003732029',
          payment_gateway_provider: 'kashier',
          payment_gateway_mode: 'test',
          payment_gateway_merchant_id: 'MID-12345',
          payment_gateway_api_key: 'super-secret-api-key',
          payment_gateway_secret_key: 'super-secret-key',
          payment_gateway_hmac_secret: 'super-hmac',
          payment_gateway_enable_card: true,
          payment_gateway_enable_wallet: true,
          payment_gateway_enable_instapay: false
        };
      }
    };
    const req = createMockReq({ method: 'GET', query: { method: 'getStoreSettings' } });
    const res = createMockRes();
    await storeApi.default(req, res, { sql: async () => [], store: mockStore });

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.result.payment_gateway_api_key, undefined);
    assert.equal(res.body.result.payment_gateway_secret_key, undefined);
    assert.equal(res.body.result.payment_gateway_hmac_secret, undefined);
    assert.equal(res.body.result.payment_gateway_public.configured, true);
    assert.equal(res.body.result.payment_gateway_public.provider, 'kashier');
    assert.deepEqual(res.body.result.payment_gateway_public.methods, { card: true, wallet: true, instapay: false });
  });

  test('Payment gateway admin RPCs enforce RBAC and unconfigured card checkout is rejected cleanly', async () => {
    for (const method of ['getPaymentGatewayAdminConfig', 'savePaymentGatewayConfig', 'testPaymentGatewayConfig']) {
      const res = createMockRes();
      await storeApi.default(
        createMockReq({ method: 'POST', headers: { origin: 'https://qamar-fragrances.com' }, body: { method, args: [{}] } }),
        res,
        { sql: async () => [], store: {}, user: null }
      );
      assert.equal(res.statusCode, 403);
    }

    const resUnconf = createMockRes();
    await storeApi.default(
      createMockReq({
        method: 'POST',
        headers: { origin: 'https://qamar-fragrances.com' },
        body: {
          method: 'createOrder',
          args: [{
            customer_name: 'أحمد قمر',
            customer_phone: '01012345678',
            governorate: 'القاهرة',
            address_details: 'شارع عباس العقاد',
            subtotal: 300,
            shipping_fee: 50,
            total: 350,
            payment_method: 'card',
            items: [{ product: { id: 'p-1', name_ar: 'عطر قمر', price: 300 }, selectedSize: '50ml', quantity: 1, unitPrice: 300 }]
          }]
        }
      }),
      resUnconf,
      { sql: Object.assign(async () => [], { query: async () => [] }), store: { async getStoreSettings() { return {}; } }, user: null }
    );
    assert.equal(resUnconf.statusCode, 400);
  });

  test('Kashier createOrder returns signed checkoutUrl and /api/payment-callback verifies HMAC before marking paid', async () => {
    const updates = [];
    const fakeSql = Object.assign(
      async (strings, ...vals) => {
        const q = strings.join('?');
        if (q.includes('UPDATE orders')) {
          updates.push({ q, vals });
          return [{
            id: 'ord-k1',
            order_number: 'QMR-2026-KASH1',
            customer_name: 'عميل كاشير',
            customer_phone: '01012345678',
            governorate: 'القاهرة',
            address: 'المعادي',
            items: [{ product: { name_ar: 'عطر قمر', price: 300 }, quantity: 1, unitPrice: 300 }],
            subtotal: 300,
            shipping_fee: 50,
            total: 350,
            payment_method: 'card',
            payment_status: 'paid'
          }];
        }
        return [];
      },
      { query: async (_q, params) => [{ id: JSON.parse(params[0]).id }] }
    );
    const kashierSettings = {
      payment_gateway_provider: 'kashier',
      payment_gateway_mode: 'test',
      payment_gateway_merchant_id: 'MID-TEST-99',
      payment_gateway_api_key: 'test-kashier-api-key',
      payment_gateway_enable_card: true,
      payment_gateway_enable_wallet: true,
      payment_gateway_enable_instapay: true
    };

    const resCreate = createMockRes();
    await storeApi.default(
      createMockReq({
        method: 'POST',
        headers: { origin: 'https://qamar-fragrances.com', host: 'qamar-fragrances.com', 'x-forwarded-proto': 'https' },
        body: {
          method: 'createOrder',
          args: [{
            id: 'ord-k1',
            order_number: 'QMR-2026-KASH1',
            customer_name: 'عميل كاشير',
            customer_phone: '01012345678',
            governorate: 'القاهرة',
            address_details: 'المعادي',
            subtotal: 300,
            shipping_fee: 50,
            total: 350,
            payment_method: 'card',
            items: [{ product: { id: 'p-1', name_ar: 'عطر قمر', price: 300 }, selectedSize: '50ml', quantity: 1, unitPrice: 300 }]
          }]
        }
      }),
      resCreate,
      { sql: fakeSql, store: { async getStoreSettings() { return kashierSettings; } }, user: null }
    );
    assert.equal(resCreate.statusCode, 200);
    assert.equal(resCreate.body.result.payment.provider, 'kashier');
    assert.match(resCreate.body.result.payment.checkoutUrl, /^https:\/\/checkout\.kashier\.io\/\?/);
    assert.match(resCreate.body.result.payment.checkoutUrl, /merchantId=MID-TEST-99/);
    assert.match(resCreate.body.result.payment.checkoutUrl, /currency=EGP/);

    const badWebhookRes = createMockRes();
    await paymentCallbackApi.default(
      {
        method: 'POST',
        url: '/api/payment-callback?provider=kashier',
        headers: { 'x-kashier-signature': '00'.repeat(32) },
        body: { data: { merchantOrderId: 'QMR-2026-KASH1', status: 'SUCCESS', signatureKeys: ['status', 'merchantOrderId'] } }
      },
      badWebhookRes,
      { sql: fakeSql, store: { async getStoreSettings() { return kashierSettings; } } }
    );
    assert.equal(badWebhookRes.statusCode, 400);
    assert.equal(updates.length, 0);

    const { createHmac } = await import('node:crypto');
    const payloadData = { merchantOrderId: 'QMR-2026-KASH1', status: 'SUCCESS', transactionId: 'TXN-88', signatureKeys: ['merchantOrderId', 'status'] };
    const sig = createHmac('sha256', kashierSettings.payment_gateway_api_key).update('merchantOrderId=QMR-2026-KASH1&status=SUCCESS').digest('hex');

    const goodWebhookRes = createMockRes();
    await paymentCallbackApi.default(
      {
        method: 'POST',
        url: '/api/payment-callback?provider=kashier',
        headers: { 'x-kashier-signature': sig },
        body: { data: payloadData }
      },
      goodWebhookRes,
      { sql: fakeSql, store: { async getStoreSettings() { return kashierSettings; } } }
    );
    assert.equal(goodWebhookRes.statusCode, 200);
    assert.equal(goodWebhookRes.body.verified, true);
    assert.equal(goodWebhookRes.body.paid, true);
    assert.equal(updates.length, 1);
  });

  test('MobileBottomNav renders floating iPhone Liquid Glass pill detached from bottom edge', () => {
    const bottomSrc = readFileSync(resolve(ROOT, 'src/components/MobileBottomNav.tsx'), 'utf8');
    const cssSrc = readFileSync(resolve(ROOT, 'src/index.css'), 'utf8');
    const cardSrc = readFileSync(resolve(ROOT, 'src/pages/admin/PaymentGatewaySettingsCard.tsx'), 'utf8');
    assert.match(bottomSrc, /bottom-\[max\(14px,env\(safe-area-inset-bottom\)\)\]/);
    assert.match(bottomSrc, /qamar-liquid-glass-dock/);
    assert.match(bottomSrc, /rounded-full/);
    assert.match(cssSrc, /backdrop-filter:\s*blur\(26px\)/);
    assert.match(cardSrc, /Kashier/);
    assert.match(cardSrc, /Paymob/);
    assert.ok(typeof paymentGateway.verifyPaymobHmac === 'function');
  });

  test('WhatsApp per-event checkboxes default to disabled and gate createOrder & updateOrderState individually', async () => {
    const defaultCfg = whatsappCrm.resolveCrmConfig({
      whatsapp_automation_url: 'https://crm.example',
      whatsapp_automation_email: 'bot@crm.pro',
      whatsapp_automation_pass: 'secret'
    });
    for (const key of ['admin_new_order', 'admin_payment_success', 'admin_payment_failed', 'payment_failed_customer', 'order_confirmed', 'payment_verified', 'processing', 'shipped', 'out_for_delivery', 'delivered', 'cancelled']) {
      assert.equal(defaultCfg.shouldAutoSend(key), false, `Expected ${key} to default to false`);
    }

    const dispatched = [];
    const sampleOrder = {
      id: 'ord-qmr-chk-1',
      order_number: 'QMR-2026-CHK1',
      customer_name: 'سلمى قمر',
      customer_phone: '01011223344',
      customer_whatsapp: '01011223344',
      governorate: 'القاهرة',
      address_details: 'مدينة نصر',
      subtotal: 400,
      shipping_fee: 60,
      total: 460,
      payment_method: 'cod',
      items: [{ product: { id: 'p-1', name_ar: 'عطر قمر', price: 400 }, selectedSize: '50ml', quantity: 1, unitPrice: 400 }]
    };
    const fakeSql = Object.assign(
      async (strings) => (/SELECT \* FROM orders/i.test(strings.join('?')) ? [sampleOrder] : []),
      { query: async (_q, params) => [{ id: JSON.parse(params[0]).id }] }
    );
    const adminUser = { id: 'adm-qmr', role: 'admin', admin_permissions: ['orders', 'whatsapp'] };
    const selectiveSettings = {
      whatsapp_automation_url: 'https://crm.example',
      whatsapp_automation_email: 'bot@crm.pro',
      whatsapp_automation_pass: 'secret',
      admin_alert_whatsapp_number: '01003732029',
      whatsapp_auto_triggers: {
        admin_new_order: false,
        order_confirmed: true,
        payment_verified: false,
        processing: false,
        shipped: true,
        out_for_delivery: false,
        delivered: false,
        cancelled: false
      }
    };

    const runRpc = async (method, args, user) => {
      const req = createMockReq({
        method: 'POST',
        headers: { origin: 'https://qamar-fragrances.com' },
        body: { method, args }
      });
      const res = createMockRes();
      await storeApi.default(req, res, {
        sql: fakeSql,
        store: { async getStoreSettings() { return selectiveSettings; } },
        user,
        dispatchWhatsApp: async (_sql, payload) => { dispatched.push(payload.type); return { success: true }; }
      });
      return res;
    };

    await runRpc('createOrder', [sampleOrder], null);
    await runRpc('updateOrderState', [sampleOrder.id, { payment_status: 'verified' }], adminUser);
    await runRpc('updateOrderState', [sampleOrder.id, { order_status: 'processing' }], adminUser);
    await runRpc('updateOrderState', [sampleOrder.id, { order_status: 'shipped' }], adminUser);
    await runRpc('updateOrderState', [sampleOrder.id, { order_status: 'delivered' }], adminUser);

    assert.deepEqual(dispatched, ['order_confirmed', 'shipped']);
  });

  test('AuthModal requires policy acceptance while Checkout stays frictionless without policy checkbox, COD inspection, or preselected zone', async () => {
    const authSrc = readFileSync(resolve(ROOT, 'src/components/AuthModal.tsx'), 'utf8');
    assert.match(authSrc, /auth-policy-checkbox/);
    assert.match(authSrc, /Cookies/);
    assert.match(authSrc, /!acceptedPolicies/);

    const checkoutSrc = readFileSync(resolve(ROOT, 'src/pages/Checkout.tsx'), 'utf8');
    const cartDrawerSrc = readFileSync(resolve(ROOT, 'src/components/CartDrawer.tsx'), 'utf8');
    const cartPageSrc = readFileSync(resolve(ROOT, 'src/pages/CartPage.tsx'), 'utf8');
    assert.doesNotMatch(checkoutSrc, /checkout-policy-checkbox/);
    assert.doesNotMatch(checkoutSrc, /معاينة الطلب عند الاستلام/);
    assert.doesNotMatch(checkoutSrc, /useState\('الدقهلية - المنصورة'\)/);
    assert.match(checkoutSrc, /useState\(''\)/);
    assert.match(checkoutSrc, /<option value="">اختر منطقة التوصيل\.\.\.<\/option>/);
    assert.match(cartDrawerSrc, /تأكيد الأوردر/);
    assert.doesNotMatch(cartDrawerSrc, />\s*الدفع\s*</);
    assert.match(cartPageSrc, /تأكيد الأوردر/);

    const blankShip = governoratesMod.resolveShippingDetails('', 500, { shipping_fee: 60 });
    assert.equal(blankShip.shippingFee, 0);
    assert.equal(blankShip.availableZones.length, 0);

    // Server createOrder rejects blank governorate instead of silently defaulting to Dakahlia
    const resMissingGov = createMockRes();
    await storeApi.default(
      createMockReq({
        method: 'POST',
        headers: { origin: 'https://qamar-fragrances.com' },
        body: {
          method: 'createOrder',
          args: [{
            customer_name: 'عميل جديد',
            customer_phone: '01012345678',
            governorate: '',
            address_details: 'شارع الجمهورية',
            subtotal: 300,
            shipping_fee: 0,
            total: 300,
            payment_method: 'cod',
            items: [{ product: { id: 'p-1', price: 300 }, quantity: 1, unitPrice: 300 }]
          }]
        }
      }),
      resMissingGov,
      { sql: Object.assign(async () => [], { query: async () => [] }), store: {}, user: null }
    );
    assert.equal(resMissingGov.statusCode, 400);

    const qrMod = await import(pathToFileURL(resolve(ROOT, 'src/utils/qrSvg.ts')).href);
    const svg = qrMod.buildQrSvgMarkup('https://qamar-fragrances.com', 1200, 'H', 4);
    assert.ok(svg && svg.includes('<svg') && svg.includes('width="1200"'));
  });

  test('CookieBanner auto-accepts consent on link open without displaying a popup banner', async () => {
    const ts = (await import('typescript')).default;
    const { createRequire } = await import('node:module');
    const req = createRequire(import.meta.url);
    const React = req('react');
    const iconsMod = new Proxy({}, { get: (_, name) => name === '__esModule' ? true : () => React.createElement('svg') });
    const storeMap = new Map();
    const mocks = {
      react: { ...React, useEffect: fn => fn() },
      'lucide-react': iconsMod,
      '../context/StoreContext': { useStore: () => ({ navigate: () => {}, sessionId: 'sess-auto-1' }) },
      '../utils/browserStorage': {
        readStorage: (k) => storeMap.get(k) ?? null,
        writeStorage: (k, v) => { storeMap.set(k, v); return true; }
      }
    };
    const src = readFileSync(resolve(ROOT, 'src/components/CookieBanner.tsx'), 'utf8');
    const code = ts.transpileModule(src, {
      compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true }
    }).outputText;
    const mod = { exports: {} };
    new Function('require', 'module', 'exports', code)(id => mocks[id] || req(id), mod, mod.exports);
    const cookieMod = mod.exports;

    assert.equal(cookieMod.hasCookieConsent(), false);
    assert.equal(cookieMod.hasAnalyticsConsent(), true);
    assert.equal(cookieMod.hasMarketingConsent(), true);
    assert.equal(cookieMod.CookieBanner({}), null);
    assert.equal(cookieMod.hasCookieConsent(), true);
    assert.equal(cookieMod.ensureAutoCookieConsent(), false);

    const appSrc = readFileSync(resolve(ROOT, 'src/App.tsx'), 'utf8');
    assert.match(appSrc, /CookieBanner/);
  });

  test('Anti-k6 Edge Middleware blocks k6, scrapers, and direct API calls without PoW shield while allowing verified crawlers & valid PoW', async () => {
    const edgeShield = await import(pathToFileURL(resolve(ROOT, 'lib/edgeShield.js')).href);
    const mwMod = await import(pathToFileURL(resolve(ROOT, 'middleware.ts')).href);
    const middleware = mwMod.default;
    edgeShield.resetEdgeMemoryRatesForTest();

    // 1. Default k6 load tester blocked immediately (403) on storefront & API
    for (const targetUrl of ['https://qamar-fragrances.com/ar', 'https://qamar-fragrances.com/api/store?method=getProducts']) {
      const k6Res = await middleware(new Request(targetUrl, {
        headers: { 'user-agent': 'k6/0.51.0 (https://k6.io/)', 'x-forwarded-for': '198.51.100.10' }
      }));
      assert.equal(k6Res.status, 403, `Expected k6 to be blocked with 403 on ${targetUrl}`);
    }

    // 2. Python/curl/HTTrack/Puppeteer scrapers blocked immediately (403)
    for (const badUa of ['python-requests/2.31.0', 'Scrapy/2.11.0', 'HTTrack 3.49', 'curl/8.4.0']) {
      const scraperRes = await middleware(new Request('https://qamar-fragrances.com/ar', {
        headers: { 'user-agent': badUa, 'x-forwarded-for': '198.51.100.11' }
      }));
      assert.equal(scraperRes.status, 403, `Expected ${badUa} to be blocked`);
    }

    // 3. Spoofed Chrome UA hitting /api/store directly without Edge PoW cookie -> 403 SHIELD_CHALLENGE_REQUIRED
    const chromeUa = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36';
    const unverifiedApi = await middleware(new Request('https://qamar-fragrances.com/api/store?method=getProducts', {
      headers: { 'user-agent': chromeUa, 'x-forwarded-for': '198.51.100.12' }
    }));
    assert.equal(unverifiedApi.status, 403);
    const apiBody = await unverifiedApi.json();
    assert.equal(apiBody.code, 'SHIELD_CHALLENGE_REQUIRED');

    // 4. First-visit real browser loads /ar immediately (0ms LCP conversion preservation),
    //    while suspicious burst traffic triggers conditional PoW HTML challenge, which solves & unlocks API
    const firstVisitRes = await middleware(new Request('https://qamar-fragrances.com/ar', {
      headers: {
        'user-agent': chromeUa,
        accept: 'text/html',
        'accept-language': 'ar-EG,ar;q=0.9',
        'sec-fetch-site': 'none',
        'x-forwarded-for': '198.51.100.12'
      }
    }));
    assert.notEqual(firstVisitRes.status, 403);

    // Fetch challenge JSON from /__qamar_shield, solve SHA-256 PoW, and unlock protected API calls
    const chalRes = await middleware(new Request('https://qamar-fragrances.com/__qamar_shield', {
      method: 'GET',
      headers: { 'user-agent': chromeUa, 'x-forwarded-for': '198.51.100.12' }
    }));
    assert.equal(chalRes.status, 200);
    const ch = await chalRes.json();
    assert.ok(ch.seed && ch.sig && ch.difficulty, 'Challenge JSON payload must include seed, sig, difficulty');
    const enc = new TextEncoder();
    let solvedNonce = '';
    for (let n = 0; n < 200000; n += 1) {
      const digest = await crypto.subtle.digest('SHA-256', enc.encode(`${ch.seed}:${n}`));
      if (edgeShield.hasLeadingZeroBits(new Uint8Array(digest), ch.difficulty)) {
        solvedNonce = String(n);
        break;
      }
    }
    assert.ok(solvedNonce, 'Must solve PoW challenge within bound');

    const verifyRes = await middleware(new Request('https://qamar-fragrances.com/__qamar_shield', {
      method: 'POST',
      headers: { 'user-agent': chromeUa, 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.12' },
      body: JSON.stringify({ seed: ch.seed, expiresAt: ch.expiresAt, sig: ch.sig, nonce: solvedNonce })
    }));
    assert.equal(verifyRes.status, 200);
    const setCookie = verifyRes.headers.get('set-cookie') || '';
    const cookiePair = setCookie.split(';')[0];
    assert.ok(cookiePair.startsWith('__qamar_shield='));

    // With valid signed cookie, API passes cleanly
    const authedApiRes = await middleware(new Request('https://qamar-fragrances.com/api/store?method=getProducts', {
      headers: { 'user-agent': chromeUa, cookie: cookiePair, 'x-forwarded-for': '198.51.100.12' }
    }));
    assert.notEqual(authedApiRes.status, 403);

    // Sensitive dotfile & migration paths return 404 directly at the Edge
    for (const sensitivePath of ['/.env', '/migrations/001_initial_schema.sql', '/assets/app.js.map']) {
      const probeRes = await middleware(new Request(`https://qamar-fragrances.com${sensitivePath}`, {
        headers: { 'user-agent': chromeUa, 'accept-language': 'ar-EG', 'sec-fetch-site': 'none', 'x-forwarded-for': '198.51.100.14' }
      }));
      assert.equal(probeRes.status, 404, `Expected ${sensitivePath} to be blocked with 404`);
    }

    // 5. Verified crawlers allowed on storefront/OG preview ONLY, blocked from /api/store
    const fbOgRes = await middleware(new Request('https://qamar-fragrances.com/ar/product/all/test', {
      headers: { 'user-agent': 'facebookexternalhit/1.1', 'x-forwarded-for': '198.51.100.13' }
    }));
    assert.notEqual(fbOgRes.status, 403);
    const fbApiRes = await middleware(new Request('https://qamar-fragrances.com/api/store?method=getProducts', {
      headers: { 'user-agent': 'facebookexternalhit/1.1', 'x-forwarded-for': '198.51.100.13' }
    }));
    assert.equal(fbApiRes.status, 403);

    const waBotOgRes = await middleware(new Request('https://qamar-fragrances.com/ar/product/all/test', {
      headers: { 'user-agent': 'WhatsApp/2.24.6.79 A', 'x-forwarded-for': '198.51.100.13' }
    }));
    assert.equal(waBotOgRes.status, 307);

    // 5b. Facebook & Instagram In-App Browsers (Android WebView + iOS WKWebView without Sec-Fetch-*) MUST open store & load products
    const inAppUas = [
      'Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.179 Mobile Safari/537.36 Instagram 334.0.0.34.100 Android (34/14; 420dpi; 1080x2340; samsung; SM-S918B; dm3q; qcom; ar_EG; 595123456)',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 16_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/20C65 Instagram 334.0.0.21.92 (iPhone14,2; iOS 16_2; ar_EG; ar; scale=3.00; 1170x2532; 594999999)',
      'Mozilla/5.0 (Linux; Android 13; SM-S918B Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.230 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/445.0.0.34.118;]',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 16_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/20B82 [FBAN/FBIOS;FBAV/445.0.0.35.114;FBBV/548374921;FBDV/iPhone14,5;FBMD/iPhone;FBSN/iOS;FBSV/16.1;FBSS/3;FBID/phone;FBLC/ar_EG;FBOP/5;FBRV/0]'
    ];
    for (let idx = 0; idx < inAppUas.length; idx += 1) {
      const iabUa = inAppUas[idx];
      const iabIp = `198.51.100.${120 + idx}`;
      assert.equal(edgeShield.isInAppBrowserUa(iabUa), true);
      assert.equal(edgeShield.isVerifiedGoodCrawlerUa(iabUa), false);
      assert.equal(edgeShield.isBotOrLoadToolUa(iabUa), false);

      // Direct product link must NOT be redirected to /api/og-product or blocked
      const iabProductRes = await middleware(new Request('https://qamar-fragrances.com/ar/product/all/test-perfume', {
        headers: { 'user-agent': iabUa, accept: 'text/html', 'accept-language': 'ar-EG,ar;q=0.9', 'x-forwarded-for': iabIp }
      }));
      assert.notEqual(iabProductRes.status, 403);
      assert.notEqual(iabProductRes.status, 307);

      // Catalog API call without Sec-Fetch-* (classic iOS WKWebView behavior) must NOT be blocked
      const iabApiRes = await middleware(new Request('https://qamar-fragrances.com/api/store?method=getProducts', {
        headers: {
          'user-agent': iabUa,
          'accept-language': 'ar-EG,ar;q=0.9',
          referer: 'https://qamar-fragrances.com/ar/product/all/test-perfume',
          'x-forwarded-for': iabIp
        }
      }));
      assert.notEqual(iabApiRes.status, 403, `Expected in-app browser API call to succeed for ${iabUa.slice(0, 50)}`);
    }

    // 5c. Cookie-less restricted WebView can unlock PoW via x-qamar-shield header + deterministic runtime secret
    const verifyJson = await verifyRes.json();
    assert.ok(verifyJson.ok && verifyJson.token, 'Expected /__qamar_shield POST to return JSON token alongside cookie');
    const headerAuthedApiRes = await middleware(new Request('https://qamar-fragrances.com/api/store?method=getProducts', {
      headers: { 'user-agent': chromeUa, 'x-qamar-shield': verifyJson.token, 'x-forwarded-for': '198.51.100.12' }
    }));
    assert.notEqual(headerAuthedApiRes.status, 403);

    const det1 = await edgeShield.resolveRuntimeEdgeSecret({ DATABASE_URL: 'postgres://user:pass@ep-1.neon.tech/db', VERCEL_PROJECT_ID: 'prj_1' });
    const det2 = await edgeShield.resolveRuntimeEdgeSecret({ DATABASE_URL: 'postgres://user:pass@ep-1.neon.tech/db', VERCEL_PROJECT_ID: 'prj_1' });
    assert.equal(det1, det2);
    assert.equal(det1.length, 64);

    // 6. Edge burst limiter throttles flood to 429 Too Many Requests
    let saw429 = false;
    for (let i = 0; i < 20; i += 1) {
      const r = await middleware(new Request('https://qamar-fragrances.com/api/send-otp', {
        method: 'POST',
        headers: { 'user-agent': chromeUa, 'x-forwarded-for': '198.51.100.99' }
      }));
      if (r.status === 429) { saw429 = true; break; }
    }
    assert.equal(saw429, true, 'Expected 429 burst throttle on rapid Auth calls');
  });

  test('Distributed rate limiter blocks brute-force sign-in & tracking floods (429), BotID blocks bots (403), and Meta feed enforces secret token', async () => {
    const rateLimitMod = await import(pathToFileURL(resolve(ROOT, 'lib/rateLimit.js')).href);
    rateLimitMod.resetRateLimiterMemoryForTest();

    // 1. Sign-in brute-force rate limiter (10 attempts per IP -> 11th rejected with 429 + Retry-After)
    for (let i = 0; i < 10; i += 1) {
      const reqTry = createMockReq({
        method: 'POST',
        headers: { origin: 'https://qamar-fragrances.com', 'x-forwarded-for': '203.0.113.50' },
        body: { method: 'authenticateUser', args: [`user${i}@example.com`, 'wrongpass'] }
      });
      const resTry = createMockRes();
      await storeApi.default(reqTry, resTry, { sql: async () => [], store: {}, user: null, skipBotId: true });
      assert.equal(resTry.statusCode, 401);
    }
    const reqBlocked = createMockReq({
      method: 'POST',
      headers: { origin: 'https://qamar-fragrances.com', 'x-forwarded-for': '203.0.113.50' },
      body: { method: 'authenticateUser', args: ['victim@example.com', 'wrongpass'] }
    });
    const resBlocked = createMockRes();
    await storeApi.default(reqBlocked, resBlocked, { sql: async () => [], store: {}, user: null, skipBotId: true });
    assert.equal(resBlocked.statusCode, 429);
    assert.ok(Number(resBlocked.headers['retry-after']) > 0);

    // 2. Per-email brute force across rotating IPs (8 attempts per email -> 9th from a brand new IP hits 429!)
    for (let i = 0; i < 8; i += 1) {
      const reqEmail = createMockReq({
        method: 'POST',
        headers: { origin: 'https://qamar-fragrances.com', 'x-forwarded-for': `203.0.114.${i + 10}` },
        body: { method: 'authenticateUser', args: ['targeted@qamar.eg', 'badpass'] }
      });
      await storeApi.default(reqEmail, createMockRes(), { sql: async () => [], store: {}, user: null, skipBotId: true });
    }
    const reqEmailLocked = createMockReq({
      method: 'POST',
      headers: { origin: 'https://qamar-fragrances.com', 'x-forwarded-for': '203.0.114.250' },
      body: { method: 'authenticateUser', args: ['targeted@qamar.eg', 'badpass'] }
    });
    const resEmailLocked = createMockRes();
    await storeApi.default(reqEmailLocked, resEmailLocked, { sql: async () => [], store: {}, user: null, skipBotId: true });
    assert.equal(resEmailLocked.statusCode, 429);

    // 3. BotID active verdict blocks automated login cleanly with 403
    const reqBotId = createMockReq({
      method: 'POST',
      headers: { origin: 'https://qamar-fragrances.com', 'x-forwarded-for': '203.0.115.1' },
      body: { method: 'authenticateUser', args: ['bot@qamar.eg', '123456'] }
    });
    const resBotId = createMockRes();
    await storeApi.default(reqBotId, resBotId, {
      sql: async () => [],
      store: {},
      user: null,
      checkBotId: async () => ({ isBot: true, isVerifiedBot: false, bypassed: false })
    });
    assert.equal(resBotId.statusCode, 403);

    // 4. Meta feed rejects missing or wrong token when feedToken is active, accepts matching token
    const sampleFeedProducts = [{ id: 'p1', name_ar: 'عطر محمي', price: 300, images: ['/qamar-images/img1.webp'], specs: {} }];
    const makeTextRes = () => ({
      statusCode: 200,
      headers: {},
      body: '',
      setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
      status(c) { this.statusCode = c; return this; },
      send(b) { this.body = b; return this; }
    });
    const missingTokRes = makeTextRes();
    await metaFeedApi.default(
      { url: '/api/meta-feed?format=csv', headers: { host: 'qamar-fragrances.com', 'x-forwarded-for': '203.0.116.5' } },
      missingTokRes,
      { products: sampleFeedProducts, feedToken: 'secret-feed-xyz' }
    );
    assert.equal(missingTokRes.statusCode, 403);

    const validTokRes = makeTextRes();
    await metaFeedApi.default(
      { url: '/api/meta-feed?format=csv&token=secret-feed-xyz', headers: { host: 'qamar-fragrances.com', 'x-forwarded-for': '203.0.116.5' } },
      validTokRes,
      { products: sampleFeedProducts, feedToken: 'secret-feed-xyz' }
    );
    assert.equal(validTokRes.statusCode, 200);
    assert.equal(validTokRes.headers['cache-control'], 'private, no-store');

    // 5. Public getStoreSettings never leaks meta_feed_token
    const getSettingsRes = createMockRes();
    await storeApi.default(
      createMockReq({ method: 'GET', query: { method: 'getStoreSettings' }, headers: { 'x-forwarded-for': '203.0.116.9' } }),
      getSettingsRes,
      { sql: async () => [], store: { async getStoreSettings() { return { store_name: 'Qamar', meta_feed_token: 'super-secret-feed' }; } } }
    );
    assert.equal(getSettingsRes.statusCode, 200);
    assert.equal(getSettingsRes.body.result.meta_feed_token, undefined);

    // 6. Frontend watermark, unrestricted right-click/copy, BotID client init, and disabled sourcemaps present
    const cardSrc = readFileSync(resolve(ROOT, 'src/components/ProductCard.tsx'), 'utf8');
    const detailsSrc = readFileSync(resolve(ROOT, 'src/pages/ProductDetails.tsx'), 'utf8');
    const appSrc = readFileSync(resolve(ROOT, 'src/App.tsx'), 'utf8');
    const mainSrc = readFileSync(resolve(ROOT, 'src/main.tsx'), 'utf8');
    const viteSrc = readFileSync(resolve(ROOT, 'vite.config.ts'), 'utf8');
    assert.match(cardSrc, /WatermarkOverlay/);
    assert.match(detailsSrc, /WatermarkOverlay/);
    assert.doesNotMatch(appSrc, /ContentProtection|qamar-no-copy/);
    assert.match(mainSrc, /initBotId/);
    assert.doesNotMatch(mainSrc, /path:\s*'\/api\/store',\s*method:\s*'\*'/);
    assert.match(mainSrc, /path:\s*'\/api\/store',\s*method:\s*'POST'/);
    assert.match(viteSrc, /sourcemap:\s*false/);
  });

  test('Kashier v3 Payment Sessions, failureRedirect signature, test ping, and WhatsApp admin payment alerts work end-to-end', async () => {
    const { createHmac } = await import('node:crypto');
    const apiKey = 'test-kashier-v3-api-key';
    const secretKey = 'test-secret-key-xyz';

    // 1. Payment Sessions v3 used when secretKey is provided; embeds serverWebhook
    let calledUrl = '';
    let calledHeaders = null;
    let calledBody = null;
    const sqlNoop = Object.assign(async () => [], { query: async () => [] });
    const sessionRes = await paymentGateway.createGatewayCheckoutSession(sqlNoop, {
      order: { id: 'o-v3', order_number: 'QMR-2026-V3', total: 450, payment_method: 'card', customer_email: 'ali@qamar.eg', customer_phone: '01012345678' },
      baseUrl: 'https://qamar-fragrances.vercel.app',
      settings: {
        payment_gateway_provider: 'kashier',
        payment_gateway_mode: 'test',
        payment_gateway_merchant_id: 'MID-38745-360',
        payment_gateway_api_key: apiKey,
        payment_gateway_secret_key: secretKey
      },
      fetchFn: async (url, init) => {
        calledUrl = String(url);
        calledHeaders = init.headers;
        calledBody = JSON.parse(String(init.body));
        return {
          ok: true,
          async json() {
            return { _id: 'sess-123', sessionUrl: 'https://payments.kashier.io/session/sess-123?mode=test' };
          }
        };
      }
    });
    assert.equal(calledUrl, 'https://test-api.kashier.io/v3/payment/sessions');
    assert.equal(calledHeaders.Authorization, secretKey);
    assert.equal(calledHeaders['api-key'], apiKey);
    assert.equal(calledBody.failureRedirect, true);
    assert.equal(calledBody.serverWebhook, 'https://qamar-fragrances.vercel.app/api/payment-callback?provider=kashier');
    assert.equal(sessionRes.checkoutUrl, 'https://payments.kashier.io/session/sess-123?mode=test');

    // 2. Fallback to HPP checkout.kashier.io when Payment Sessions API fails
    const fallbackRes = await paymentGateway.createGatewayCheckoutSession(sqlNoop, {
      order: { id: 'o-fb', order_number: 'QMR-2026-FB', total: 300, payment_method: 'card' },
      baseUrl: 'https://qamar-fragrances.vercel.app',
      settings: {
        payment_gateway_provider: 'kashier',
        payment_gateway_mode: 'test',
        payment_gateway_merchant_id: 'MID-38745-360',
        payment_gateway_api_key: apiKey,
        payment_gateway_secret_key: secretKey
      },
      fetchFn: async () => ({ ok: false, async json() { return { message: 'Forbidden' }; } })
    });
    assert.match(fallbackRes.checkoutUrl, /^https:\/\/checkout\.kashier\.io\/\?/);

    // 3. Failure redirect signature ignores payment_hint & provider and supports Kashier 10-field format
    const fixedStr = 'paymentStatus=FAILURE&cardDataToken=null&maskedCard=411111xxxxxx1111&merchantOrderId=QMR-2026-F1&orderId=K-9&cardBrand=Visa&orderReference=REF-1&transactionId=TX-F1&amount=450&currency=EGP';
    const redirectSig = createHmac('sha256', apiKey).update(fixedStr).digest('hex');
    const okRedirectSig = paymentGateway.verifyKashierRedirectSignature(
      {
        provider: 'kashier',
        payment_hint: 'failed',
        paymentStatus: 'FAILURE',
        maskedCard: '411111xxxxxx1111',
        merchantOrderId: 'QMR-2026-F1',
        orderId: 'K-9',
        cardBrand: 'Visa',
        orderReference: 'REF-1',
        transactionId: 'TX-F1',
        amount: '450',
        currency: 'EGP',
        mode: 'test',
        signature: redirectSig
      },
      apiKey
    );
    assert.equal(okRedirectSig, true);

    // 4. Webhook test ping returns 200 without modifying orders
    const pingRes = createMockRes();
    await paymentCallbackApi.default(
      {
        method: 'POST',
        url: '/api/payment-callback?provider=kashier',
        headers: {},
        body: { event: 'test' }
      },
      pingRes,
      { sql: sqlNoop, store: { async getStoreSettings() { return { payment_gateway_provider: 'kashier', payment_gateway_merchant_id: 'MID-38745-360', payment_gateway_api_key: apiKey }; } } }
    );
    assert.equal(pingRes.statusCode, 200);
    assert.equal(pingRes.body.ping, true);
    assert.equal(pingRes.body.paid, false);

    // 5. Admin WhatsApp alerts sent on both SUCCESS and FAILURE (with reason)
    const sentAlerts = [];
    const baseOrder = {
      id: 'ord-a1',
      order_number: 'QMR-2026-ALRT1',
      customer_name: 'محمد قمر',
      customer_phone: '01099887766',
      governorate: 'الجيزة',
      address_details: 'الدقي',
      items: [{ product: { name_ar: 'عطر قمر', price: 450 }, quantity: 1, unitPrice: 450 }],
      subtotal: 450,
      shipping_fee: 0,
      total: 450,
      payment_method: 'card',
      payment_status: 'pending'
    };
    const settingsWithAdminAlerts = {
      payment_gateway_provider: 'kashier',
      payment_gateway_mode: 'test',
      payment_gateway_merchant_id: 'MID-38745-360',
      payment_gateway_api_key: apiKey,
      whatsapp_automation_url: 'https://crm.example',
      whatsapp_automation_email: 'bot@crm.pro',
      whatsapp_automation_pass: 'secret',
      admin_alert_whatsapp_number: '01003732029',
      whatsapp_auto_triggers: {
        admin_new_order: false,
        admin_payment_success: true,
        admin_payment_failed: true,
        order_confirmed: false,
        payment_verified: false,
        processing: false,
        shipped: false,
        out_for_delivery: false,
        delivered: false,
        cancelled: false
      }
    };
    const alertSql = Object.assign(
      async (strings) => {
        const q = strings.join('?');
        if (q.includes('UPDATE orders')) return [baseOrder];
        if (q.includes('SELECT * FROM orders')) return [baseOrder];
        return [];
      },
      { query: async () => [] }
    );

    const failData = {
      merchantOrderId: 'QMR-2026-ALRT1',
      status: 'FAILURE',
      transactionId: 'TXN-FAIL-1',
      transactionResponseCode: 'DECLINED',
      transactionResponseMessage: { en: 'Insufficient funds', ar: 'الرصيد غير كافٍ' },
      cardBrand: 'Visa',
      maskedCard: '411111xxxxxx1111',
      amount: '450.00',
      signatureKeys: ['amount', 'merchantOrderId', 'status']
    };
    const failSig = createHmac('sha256', apiKey).update('amount=450.00&merchantOrderId=QMR-2026-ALRT1&status=FAILURE').digest('hex');
    const failRes = createMockRes();
    await paymentCallbackApi.default(
      {
        method: 'POST',
        url: '/api/payment-callback?provider=kashier',
        headers: { 'x-kashier-signature': failSig },
        body: { data: failData }
      },
      failRes,
      {
        sql: alertSql,
        store: { async getStoreSettings() { return settingsWithAdminAlerts; } },
        dispatchWhatsApp: async (_sql, payload) => { sentAlerts.push(payload); return { success: true }; }
      }
    );
    assert.equal(failRes.statusCode, 200);
    assert.equal(failRes.body.paid, false);
    assert.equal(sentAlerts.length, 1);
    assert.equal(sentAlerts[0].type, 'admin_payment_failed');
    assert.equal(sentAlerts[0].recipient, '201003732029');
    assert.match(sentAlerts[0].text, /DECLINED/);
    assert.match(sentAlerts[0].text, /الرصيد غير كافٍ/);

    const okData = {
      merchantOrderId: 'QMR-2026-ALRT1',
      status: 'SUCCESS',
      transactionId: 'TXN-OK-1',
      cardBrand: 'Mastercard',
      maskedCard: '512345xxxxxx2345',
      amount: '450.00',
      signatureKeys: ['amount', 'merchantOrderId', 'status']
    };
    const okSig = createHmac('sha256', apiKey).update('amount=450.00&merchantOrderId=QMR-2026-ALRT1&status=SUCCESS').digest('hex');
    const okRes = createMockRes();
    await paymentCallbackApi.default(
      {
        method: 'POST',
        url: '/api/payment-callback?provider=kashier',
        headers: { 'x-kashier-signature': okSig },
        body: { data: okData }
      },
      okRes,
      {
        sql: alertSql,
        store: { async getStoreSettings() { return settingsWithAdminAlerts; } },
        dispatchWhatsApp: async (_sql, payload) => { sentAlerts.push(payload); return { success: true }; }
      }
    );
    assert.equal(okRes.statusCode, 200);
    assert.equal(okRes.body.paid, true);
    assert.equal(sentAlerts.length, 2);
    assert.equal(sentAlerts[1].type, 'admin_payment_success');
    assert.match(sentAlerts[1].text, /TXN-OK-1/);

    // 6. Real-world Kashier enrichment: strips literal 'null' response code, pulls cardBrand/maskedCard/holder/UPG/QNB/IP & adds clear diagnosis
    const enrichAlerts = [];
    const redirQuery = {
      provider: 'kashier',
      paymentStatus: 'FAILURE',
      cardDataToken: 'null',
      maskedCard: '507808******7984',
      merchantOrderId: 'QMR-2026-ALRT1',
      orderId: 'ord-ref-k1',
      cardBrand: 'MEEZA',
      orderReference: 'TEST-ORD-193549141',
      transactionId: 'TX-3874536001',
      amount: '140',
      currency: 'EGP',
      mode: 'test'
    };
    const redirStr = 'paymentStatus=FAILURE&cardDataToken=null&maskedCard=507808******7984&merchantOrderId=QMR-2026-ALRT1&orderId=ord-ref-k1&cardBrand=MEEZA&orderReference=TEST-ORD-193549141&transactionId=TX-3874536001&amount=140&currency=EGP';
    redirQuery.signature = createHmac('sha256', apiKey).update(redirStr).digest('hex');

    const enrichRes = createMockRes();
    await paymentCallbackApi.default(
      {
        method: 'GET',
        url: '/api/payment-callback?' + new URLSearchParams(redirQuery).toString(),
        query: redirQuery,
        headers: {}
      },
      enrichRes,
      {
        sql: alertSql,
        store: { async getStoreSettings() { return { ...settingsWithAdminAlerts, payment_gateway_secret_key: secretKey }; } },
        dispatchWhatsApp: async (_sql, payload) => { enrichAlerts.push(payload); return { success: true }; },
        fetchFn: async () => ({
          ok: true,
          async json() {
            return {
              body: {
                transactionId: 'TX-3874536001',
                method: 'card',
                provider: 'upg',
                pcc: { financial_institution: 'qnb' },
                transactionResponseCode: 'null',
                transactionResponseMessage: { en: 'A General Error Occured, please contact support.', ar: 'حدث خطأ عام ، يرجى الاتصال بالدعم.' },
                order: { orderReference: 'TEST-ORD-193549141' },
                metaData: { termsAndConditions: { ip: '197.35.127.121' } },
                sourceOfFunds: { cardBrand: 'MEEZA', maskedCard: '507808******7984', cardHolderName: 'Abdulrahman Reda', expiryMonth: '01', expiryYear: '28' }
              }
            };
          }
        })
      }
    );
    assert.equal(enrichRes.statusCode, 302);
    assert.equal(enrichAlerts.length, 1);
    const enrichedText = enrichAlerts[0].text;
    assert.doesNotMatch(enrichedText, /كود الرد البنكي:\s*\*?null\*?/);
    assert.match(enrichedText, /UPG \/ QNB/);
    assert.match(enrichedText, /MEEZA \(507808\*\*\*\*\*\*7984\)/);
    assert.match(enrichedText, /Abdulrahman Reda/);
    assert.match(enrichedText, /01\/28/);
    assert.match(enrichedText, /197\.35\.127\.121/);
    assert.match(enrichedText, /A General Error Occured/);
    assert.match(enrichedText, /التشخيص والتفسير/);
  });

  test('Failed payment notifies customer via WhatsApp with signed retry link, supports 1-click & storefront retry, and normalizes --TRY callback', async () => {
    const { createHmac } = await import('node:crypto');
    const apiKey = 'test-kashier-retry-api-key';
    const secretKey = 'test-kashier-retry-secret';
    const baseOrder = {
      id: 'ord-ret-1',
      order_number: 'QMR-2026-RET1',
      customer_name: 'أحمد قمر',
      customer_phone: '01055566677',
      customer_whatsapp: '01055566677',
      customer_email: 'ahmed@qamar.eg',
      governorate: 'القاهرة',
      address_details: 'التجمع الخامس',
      items: [{ product: { name_ar: 'عطر قمر', price: 200 }, quantity: 1, unitPrice: 200 }],
      subtotal: 200,
      shipping_fee: 0,
      total: 200,
      payment_method: 'card',
      payment_status: 'unpaid',
      status: 'pending'
    };

    const settingsWithCustomerRetry = {
      payment_gateway_provider: 'kashier',
      payment_gateway_mode: 'test',
      payment_gateway_merchant_id: 'MID-38745-360',
      payment_gateway_api_key: apiKey,
      payment_gateway_secret_key: secretKey,
      whatsapp_automation_url: 'https://crm.example',
      whatsapp_automation_email: 'bot@crm.pro',
      whatsapp_automation_pass: 'secret',
      admin_alert_whatsapp_number: '01003732029',
      whatsapp_auto_triggers: {
        admin_new_order: false,
        admin_payment_success: false,
        admin_payment_failed: true,
        payment_failed_customer: true,
        order_confirmed: false,
        payment_verified: false,
        processing: false,
        shipped: false,
        out_for_delivery: false,
        delivered: false,
        cancelled: false
      }
    };

    const dispatches = [];
    const updatedToPaid = [];
    const sqlMock = Object.assign(
      async (strings, ...vals) => {
        const q = strings.join('?');
        if (q.includes("SET payment_status = 'paid'")) {
          updatedToPaid.push(vals);
          return [{ ...baseOrder, payment_status: 'paid', status: 'confirmed' }];
        }
        if (q.includes('UPDATE orders')) return [baseOrder];
        if (q.includes('SELECT * FROM orders')) return [baseOrder];
        return [];
      },
      { query: async () => [] }
    );

    // 1. Failed payment GET redirect generates retry_token in redirect AND sends customer WhatsApp message with retry URL
    const rQuery = {
      provider: 'kashier',
      paymentStatus: 'FAILURE',
      cardDataToken: 'null',
      maskedCard: '507808******7984',
      merchantOrderId: 'QMR-2026-RET1',
      orderId: 'k-ord-1',
      cardBrand: 'MEEZA',
      orderReference: 'ORD-REF-1',
      transactionId: 'TX-FAIL-RET1',
      transactionResponseCode: '51',
      amount: '200',
      currency: 'EGP',
      mode: 'test'
    };
    const signStr = 'paymentStatus=FAILURE&cardDataToken=null&maskedCard=507808******7984&merchantOrderId=QMR-2026-RET1&orderId=k-ord-1&cardBrand=MEEZA&orderReference=ORD-REF-1&transactionId=TX-FAIL-RET1&amount=200&currency=EGP';
    rQuery.signature = createHmac('sha256', apiKey).update(signStr).digest('hex');

    const failCallbackRes = createMockRes();
    await paymentCallbackApi.default(
      {
        method: 'GET',
        url: '/api/payment-callback?' + new URLSearchParams(rQuery).toString(),
        query: rQuery,
        headers: { host: 'qamar-fragrances.vercel.app', 'x-forwarded-proto': 'https' }
      },
      failCallbackRes,
      {
        sql: sqlMock,
        store: { async getStoreSettings() { return settingsWithCustomerRetry; } },
        dispatchWhatsApp: async (_sql, payload) => { dispatches.push(payload); return { success: true }; },
        fetchFn: async () => ({ ok: false, async json() { return {}; } })
      }
    );
    assert.equal(failCallbackRes.statusCode, 302);
    const redirectLocation = failCallbackRes.headers.location;
    assert.match(redirectLocation, /retry_token=[a-f0-9]{32}/);

    const custMsg = dispatches.find(d => d.type === 'payment_failed_customer');
    assert.ok(custMsg, 'Customer WhatsApp failed alert should be sent');
    assert.equal(custMsg.recipient, '01055566677');
    assert.match(custMsg.text, /action=retry&order=QMR-2026-RET1&token=[a-f0-9]{32}/);

    // Extract token and hit 1-click GET ?action=retry
    const tokMatch = redirectLocation.match(/retry_token=([a-f0-9]{32})/);
    const token = tokMatch[1];
    let createdRetryOrderId = '';
    const retryGetRes = createMockRes();
    await paymentCallbackApi.default(
      {
        method: 'GET',
        url: `/api/payment-callback?action=retry&order=QMR-2026-RET1&token=${token}`,
        query: { action: 'retry', order: 'QMR-2026-RET1', token },
        headers: { host: 'qamar-fragrances.vercel.app', 'x-forwarded-proto': 'https' }
      },
      retryGetRes,
      {
        sql: sqlMock,
        store: { async getStoreSettings() { return settingsWithCustomerRetry; } },
        fetchFn: async (_url, init) => {
          const parsed = JSON.parse(String(init.body));
          createdRetryOrderId = parsed.order;
          return {
            ok: true,
            async json() {
              return { _id: 'sess-retry-1', sessionUrl: 'https://payments.kashier.io/session/sess-retry-1?mode=test' };
            }
          };
        }
      }
    );
    assert.equal(retryGetRes.statusCode, 302);
    assert.equal(retryGetRes.headers.location, 'https://payments.kashier.io/session/sess-retry-1?mode=test');
    assert.match(createdRetryOrderId, /^QMR-2026-RET1--TRY-[A-F0-9]+$/);

    // 2. Store RPC retryOrderPayment enforces auth (rejects wrong phone with 403, succeeds with matching phone)
    const badRetryRpcRes = createMockRes();
    await storeApi.default(
      createMockReq({
        method: 'POST',
        headers: { origin: 'https://qamar-fragrances.vercel.app', host: 'qamar-fragrances.vercel.app', 'x-forwarded-proto': 'https' },
        body: { method: 'retryOrderPayment', args: [{ orderNumber: 'QMR-2026-RET1', phone: '01099999999' }] }
      }),
      badRetryRpcRes,
      { sql: sqlMock, store: { async getStoreSettings() { return settingsWithCustomerRetry; } }, user: null }
    );
    assert.equal(badRetryRpcRes.statusCode, 403);

    const goodRetryRpcRes = createMockRes();
    await storeApi.default(
      createMockReq({
        method: 'POST',
        headers: { origin: 'https://qamar-fragrances.vercel.app', host: 'qamar-fragrances.vercel.app', 'x-forwarded-proto': 'https' },
        body: { method: 'retryOrderPayment', args: [{ orderNumber: 'QMR-2026-RET1', phone: '01055566677' }] }
      }),
      goodRetryRpcRes,
      {
        sql: sqlMock,
        store: { async getStoreSettings() { return settingsWithCustomerRetry; } },
        user: null,
        fetch: async () => ({
          ok: true,
          async json() { return { _id: 'sess-retry-2', sessionUrl: 'https://payments.kashier.io/session/sess-retry-2?mode=test' }; }
        })
      }
    );
    assert.equal(goodRetryRpcRes.statusCode, 200);
    assert.equal(goodRetryRpcRes.body.result.checkoutUrl, 'https://payments.kashier.io/session/sess-retry-2?mode=test');

    // 3. Subsequent SUCCESS webhook with --TRY- order id marks base order QMR-2026-RET1 paid
    const retryOkData = {
      merchantOrderId: createdRetryOrderId,
      status: 'SUCCESS',
      transactionId: 'TXN-RETRY-OK',
      signatureKeys: ['merchantOrderId', 'status']
    };
    const retryOkSig = createHmac('sha256', apiKey)
      .update(`merchantOrderId=${createdRetryOrderId}&status=SUCCESS`)
      .digest('hex');
    const retryOkRes = createMockRes();
    await paymentCallbackApi.default(
      {
        method: 'POST',
        url: '/api/payment-callback?provider=kashier',
        headers: { 'x-kashier-signature': retryOkSig },
        body: { data: retryOkData }
      },
      retryOkRes,
      {
        sql: sqlMock,
        store: { async getStoreSettings() { return { ...settingsWithCustomerRetry, payment_gateway_secret_key: '' }; } },
        dispatchWhatsApp: async () => ({ success: true })
      }
    );
    assert.equal(retryOkRes.statusCode, 200);
    assert.equal(retryOkRes.body.paid, true);
    assert.equal(retryOkRes.body.order_number, 'QMR-2026-RET1');
    assert.equal(updatedToPaid.length, 1);

    // 4. UI Retry button wiring assertions
    const orderSuccessSrc = readFileSync(resolve(ROOT, 'src/pages/OrderSuccess.tsx'), 'utf8');
    const trackingSrc = readFileSync(resolve(ROOT, 'src/pages/OrderTracking.tsx'), 'utf8');
    const profileSrc = readFileSync(resolve(ROOT, 'src/pages/Profile.tsx'), 'utf8');
    const checkoutUiSrc = readFileSync(resolve(ROOT, 'src/pages/Checkout.tsx'), 'utf8');
    assert.match(orderSuccessSrc, /retryOrderPayment/);
    assert.match(orderSuccessSrc, /إعادة محاولة الدفع/);
    assert.match(trackingSrc, /retryOrderPayment/);
    assert.match(profileSrc, /retryOrderPayment/);
    assert.match(checkoutUiSrc, /id: 'instapay'[\s\S]*badge: 'خارج الخدمة حالياً'[\s\S]*disabled: true/);
  });

  test('Kashier maps payment methods 1-to-1 (instapay -> instapay, vodafone_cash -> wallet, card -> card)', async () => {
    const sqlNoop = Object.assign(async () => [], { query: async () => [] });
    const captured = {};
    for (const [pm, expected] of [
      ['instapay', 'instapay'],
      ['vodafone_cash', 'wallet'],
      ['card', 'card']
    ]) {
      await paymentGateway.createGatewayCheckoutSession(sqlNoop, {
        order: { id: `o-${pm}`, order_number: `QMR-PM-${pm}`, total: 250, payment_method: pm, customer_phone: '01012345678' },
        baseUrl: 'https://qamar-fragrances.vercel.app',
        settings: {
          payment_gateway_provider: 'kashier',
          payment_gateway_mode: 'test',
          payment_gateway_merchant_id: 'MID-38745-360',
          payment_gateway_api_key: 'test-key',
          payment_gateway_secret_key: 'test-sec',
          payment_gateway_enable_card: true,
          payment_gateway_enable_wallet: true,
          payment_gateway_enable_instapay: true
        },
        fetchFn: async (_u, init) => {
          captured[pm] = JSON.parse(String(init.body)).allowedMethods;
          return { ok: true, async json() { return { _id: `s-${pm}`, sessionUrl: `https://payments.kashier.io/session/s-${pm}` }; } };
        }
      });
      assert.equal(captured[pm], expected);
    }
  });
});

describe('Admin Email Mirroring & Custom Domain Mailer', () => {
  test('resolveEmailConfig defaults to qamaraboalnaga@gmail.com and supports Resend domain sender @qamar-fragrances.com', () => {
    const emptyCfg = mailer.resolveEmailConfig({}, {});
    assert.deepEqual(emptyCfg.adminRecipients, ['qamaraboalnaga@gmail.com']);
    assert.equal(emptyCfg.mirrorAdminWhatsApp, true);
    assert.equal(emptyCfg.configured, false);

    const resendCfg = mailer.resolveEmailConfig(
      {
        resend_api_key: 're_test_domain_key',
        email_from_name: 'Qamar Fragrances',
        email_from_address: 'orders@qamar-fragrances.com'
      },
      {}
    );
    assert.equal(resendCfg.configured, true);
    assert.equal(resendCfg.provider, 'resend');
    assert.equal(resendCfg.fromEmail, 'orders@qamar-fragrances.com');
    assert.equal(resendCfg.usingCustomDomain, true);
    assert.equal(resendCfg.fromHeader, '"Qamar Fragrances" <orders@qamar-fragrances.com>');

    const hostingerCfg = mailer.resolveEmailConfig(
      {
        smtp_host: 'smtp.hostinger.com',
        smtp_port: 465,
        smtp_user: 'orders@qamar-fragrances.com',
        smtp_pass: 'domain-mail-pass'
      },
      {}
    );
    assert.equal(hostingerCfg.configured, true);
    assert.equal(hostingerCfg.provider, 'smtp');
    assert.equal(hostingerCfg.fromEmail, 'orders@qamar-fragrances.com');
    assert.equal(hostingerCfg.usingCustomDomain, true);
    assert.equal(hostingerCfg.isGmailSmtp, false);
  });

  test('getStoreSettings strips email secrets and email admin RPCs enforce RBAC (403 unauthenticated)', async () => {
    const sqlNoop = Object.assign(async () => [], { query: async () => [] });
    const mockStore = {
      async getStoreSettings() {
        return {
          store_name_ar: 'قمر للعطور',
          email: 'info@qamar-fragrances.com',
          admin_alert_email: 'qamaraboalnaga@gmail.com',
          smtp_user: 'orders@qamar-fragrances.com',
          smtp_pass: 'secret-smtp-pass',
          resend_api_key: 're_secret_api_key'
        };
      }
    };

    const pubRes = createMockRes();
    await storeApi.default(
      { method: 'POST', headers: { host: 'localhost:3000' }, body: { method: 'getStoreSettings', args: [] } },
      pubRes,
      { sql: sqlNoop, store: mockStore }
    );
    assert.equal(pubRes.statusCode, 200);
    assert.equal(pubRes.body.result.smtp_pass, undefined);
    assert.equal(pubRes.body.result.resend_api_key, undefined);
    assert.equal(pubRes.body.result.admin_alert_email, 'qamaraboalnaga@gmail.com');

    for (const method of ['getEmailAdminConfig', 'saveEmailAdminConfig', 'testEmailConfig', 'getEmailNotifications', 'sendTestAdminEmail']) {
      const denyRes = createMockRes();
      await storeApi.default(
        { method: 'POST', headers: { host: 'localhost:3000' }, body: { method, args: [] } },
        denyRes,
        { sql: sqlNoop, store: mockStore }
      );
      assert.equal(denyRes.statusCode, 403, `${method} must reject unauthenticated callers`);
    }
  });

  test('createOrder (admin_new_order) mirrors single formatted email to qamaraboalnaga@gmail.com via domain Resend sender', async () => {
    const sentEmails = [];
    const sentWhatsApps = [];
    const loggedEmailRows = [];
    const sqlMock = Object.assign(
      async (strings, ...values) => {
        const q = strings.join('?');
        if (q.includes('INSERT INTO email_notifications')) {
          loggedEmailRows.push({ strings: q, values });
        }
        return [];
      },
      { query: async (_q, params) => [{ id: params?.[0] ? JSON.parse(params[0]).id : 'ord-eml-1' }] }
    );
    const mockStore = {
      async getProducts() {
        return [{ id: 'p1', name_ar: 'عطر قمر الملكي', price: 350, variants: [{ size: '50ml', price: 350 }] }];
      },
      async getStoreSettings() {
        return {
          store_name_ar: 'قمر للعطور',
          shipping_fee: 0,
          whatsapp_automation_url: 'https://crm.example',
          whatsapp_automation_email: 'bot@crm.pro',
          whatsapp_automation_pass: 'secret',
          admin_alert_whatsapp_number: '01003732029, 01554826209',
          resend_api_key: 're_live_qamar_domain',
          email_from_name: 'Qamar Fragrances',
          email_from_address: 'orders@qamar-fragrances.com',
          admin_alert_email: 'qamaraboalnaga@gmail.com',
          whatsapp_auto_triggers: {
            admin_new_order: true,
            order_confirmed: false
          }
        };
      },
      async createOrder(ord) {
        return { success: true, id: ord.id, order_number: ord.order_number };
      },
      async trackActivity() {}
    };

    const res = createMockRes();
    await storeApi.default(
      {
        method: 'POST',
        headers: { host: 'qamar-fragrances.com', 'x-forwarded-proto': 'https' },
        body: {
          method: 'createOrder',
          args: [
            {
              customer_name: 'أحمد علي',
              customer_phone: '01098765432',
              customer_email: 'ahmed@example.com',
              governorate: 'الدقهلية',
              city: 'المنصورة',
              address_details: 'شارع الجمهورية',
              subtotal: 700,
              shipping_fee: 0,
              total: 700,
              payment_method: 'cod',
              items: [{ product: { id: 'p1', name_ar: 'عطر قمر الملكي', price: 350 }, selectedSize: '50ml', quantity: 2, unitPrice: 350 }]
            }
          ]
        }
      },
      res,
      {
        sql: sqlMock,
        store: mockStore,
        skipRateLimit: true,
        dispatchWhatsApp: async (_sql, payload) => {
          sentWhatsApps.push(payload);
          return { success: true };
        },
        fetch: async (url, init) => {
          if (String(url).includes('api.resend.com/emails')) {
            const body = JSON.parse(String(init.body));
            sentEmails.push(body);
            return { ok: true, async json() { return { id: 're_msg_123' }; } };
          }
          return { ok: true, async json() { return {}; } };
        }
      }
    );

    assert.equal(res.statusCode, 200);
    assert.equal(sentWhatsApps.length, 2, 'Two admin WhatsApp numbers should be notified');
    assert.equal(sentEmails.length, 1, 'Exactly one deduplicated email must be sent to admin Gmail');
    assert.equal(sentEmails[0].from, '"Qamar Fragrances" <orders@qamar-fragrances.com>');
    assert.deepEqual(sentEmails[0].to, ['qamaraboalnaga@gmail.com']);
    assert.match(sentEmails[0].subject, /طلب جديد/);
    assert.match(sentEmails[0].text, /أحمد علي/);
    assert.match(sentEmails[0].text, /01098765432/);
    assert.match(sentEmails[0].html, /dir="rtl"/);
    assert.equal(loggedEmailRows.length, 1);
  });

  test('paymentCallbackApi mirrors admin_payment_success and admin_payment_failed (with failure reason) to qamaraboalnaga@gmail.com', async () => {
    const { createHmac } = await import('node:crypto');
    const apiKey = 'kashier-email-mirror-key';
    const baseOrder = {
      id: 'ord-em1',
      order_number: 'QMR-2026-EML1',
      customer_name: 'نورا محمد',
      customer_phone: '01044556677',
      governorate: 'القاهرة',
      address_details: 'مدينة نصر',
      items: [{ product: { name_ar: 'عنبر ليل', price: 600 }, quantity: 1, unitPrice: 600 }],
      subtotal: 600,
      shipping_fee: 0,
      total: 600,
      payment_method: 'card',
      payment_status: 'pending'
    };
    const settings = {
      payment_gateway_provider: 'kashier',
      payment_gateway_mode: 'live',
      payment_gateway_merchant_id: 'MID-38745-360',
      payment_gateway_api_key: apiKey,
      admin_alert_email: 'qamaraboalnaga@gmail.com',
      email_from_address: 'orders@qamar-fragrances.com',
      resend_api_key: 're_live_qamar_domain',
      whatsapp_auto_triggers: {
        admin_payment_success: true,
        admin_payment_failed: true
      }
    };
    const sqlMock = Object.assign(
      async (strings) => {
        const q = strings.join('?');
        if (q.includes('UPDATE orders')) return [baseOrder];
        if (q.includes('SELECT * FROM orders')) return [baseOrder];
        return [];
      },
      { query: async () => [] }
    );

    const dispatchedEmails = [];
    const failData = {
      merchantOrderId: 'QMR-2026-EML1',
      status: 'FAILURE',
      transactionId: 'TXN-EML-FAIL',
      transactionResponseCode: '05',
      transactionResponseMessage: { en: 'Do not honor', ar: 'البطاقة مرفوضة من البنك' },
      amount: '600.00',
      signatureKeys: ['amount', 'merchantOrderId', 'status']
    };
    const failSig = createHmac('sha256', apiKey).update('amount=600.00&merchantOrderId=QMR-2026-EML1&status=FAILURE').digest('hex');

    await paymentCallbackApi.default(
      {
        method: 'POST',
        url: '/api/payment-callback?provider=kashier',
        headers: { host: 'qamar-fragrances.com', 'x-kashier-signature': failSig },
        body: { data: failData }
      },
      createMockRes(),
      {
        sql: sqlMock,
        store: { async getStoreSettings() { return settings; } },
        dispatchWhatsApp: async () => ({ success: true }),
        dispatchEmail: async (payload) => {
          dispatchedEmails.push(payload);
          return { success: true, provider: 'resend', from: 'orders@qamar-fragrances.com' };
        }
      }
    );

    assert.equal(dispatchedEmails.length, 1);
    assert.deepEqual(dispatchedEmails[0].to, ['qamaraboalnaga@gmail.com']);
    assert.match(dispatchedEmails[0].subject, /فشل دفع/);
    assert.match(dispatchedEmails[0].text, /البطاقة مرفوضة من البنك/);

    const okData = {
      merchantOrderId: 'QMR-2026-EML1',
      status: 'SUCCESS',
      transactionId: 'TXN-EML-OK',
      amount: '600.00',
      signatureKeys: ['amount', 'merchantOrderId', 'status']
    };
    const okSig = createHmac('sha256', apiKey).update('amount=600.00&merchantOrderId=QMR-2026-EML1&status=SUCCESS').digest('hex');

    await paymentCallbackApi.default(
      {
        method: 'POST',
        url: '/api/payment-callback?provider=kashier',
        headers: { host: 'qamar-fragrances.com', 'x-kashier-signature': okSig },
        body: { data: okData }
      },
      createMockRes(),
      {
        sql: sqlMock,
        store: { async getStoreSettings() { return settings; } },
        dispatchWhatsApp: async () => ({ success: true }),
        dispatchEmail: async (payload) => {
          dispatchedEmails.push(payload);
          return { success: true, provider: 'resend', from: 'orders@qamar-fragrances.com' };
        }
      }
    );

    assert.equal(dispatchedEmails.length, 2);
    assert.match(dispatchedEmails[1].subject, /تم الدفع أونلاين/);
    assert.match(dispatchedEmails[1].text, /QMR-2026-EML1/);

    const cardSrc = readFileSync(resolve(ROOT, 'src/pages/admin/AdminEmailSettingsCard.tsx'), 'utf8');
    assert.match(cardSrc, /qamaraboalnaga@gmail\.com/);
    assert.match(cardSrc, /orders@qamar-fragrances\.com/);
  });
});

describe('Strict Order Links, Admin Corporate Email OTP, Categories & Media Upload', () => {
  test('buildEnterpriseOtpEmail renders corporate 2-card OTP design and admin password login requires single-use Email OTP', async () => {
    const otpMail = mailer.buildEnterpriseOtpEmail({
      code: '449031',
      recipientEmail: 'qamaraboalnaga@gmail.com',
      recipientName: 'مدير قمر',
      purpose: 'admin_login',
      supportUrl: 'https://qamar-fragrances.com/ar/contact-us'
    });
    assert.match(otpMail.subject, /449 031/);
    assert.match(otpMail.html, /449 031/);
    assert.match(otpMail.html, /ألا تتعرف على هذا الطلب؟/);
    assert.match(otpMail.html, /qamar-fragrances\.com\/ar\/contact-us/);

    const savedOtps = [];
    const savedSessions = [];
    const sentEmails = [];
    const { scryptSync, randomBytes } = await import('node:crypto');
    const salt = randomBytes(8).toString('hex');
    const pwHash = `scrypt$${salt}$${scryptSync('AdminPass123!', salt, 64).toString('hex')}`;
    const adminRow = {
      id: 'usr-admin-1',
      name: 'Qamar Owner',
      email: 'qamaraboalnaga@gmail.com',
      phone: '01003732029',
      password_hash: pwHash,
      role: 'admin',
      admin_permissions: [],
      totp_enabled: false,
      email_verified: true
    };
    const mockSql = async (strings, ...vals) => {
      const q = strings.join('?');
      if (q.includes('SELECT * FROM users WHERE lower(email)')) return [adminRow];
      if (q.includes('SELECT COUNT(*)::int AS count FROM email_verifications')) return [{ count: 0 }];
      if (q.includes('INSERT INTO email_verifications')) {
        savedOtps.push({ id: savedOtps.length + 1, email: vals[0], code: vals[1], verified: false });
        return [];
      }
      if (q.includes('INSERT INTO app_sessions')) {
        savedSessions.push({ token_hash: vals[0], user_id: vals[1], two_factor_verified: vals[2] });
        return [];
      }
      if (q.includes('UPDATE app_sessions s SET two_factor_attempts')) {
        const s = savedSessions.find(x => !x.two_factor_verified);
        return s ? [{ ...adminRow, token_hash: s.token_hash }] : [];
      }
      if (q.includes('UPDATE email_verifications SET attempts')) {
        const latest = [...savedOtps].reverse().find(x => !x.verified);
        return latest ? [{ id: latest.id, code: latest.code }] : [];
      }
      if (q.includes('UPDATE email_verifications SET verified = true')) {
        const row = savedOtps.find(x => x.id === vals[0]);
        if (row) row.verified = true;
        return [];
      }
      if (q.includes('DELETE FROM app_sessions WHERE token_hash')) {
        return [{ user_id: adminRow.id }];
      }
      return [];
    };

    const loginRes = createMockRes();
    await storeApi.default(
      {
        method: 'POST',
        headers: { host: 'qamar-fragrances.com', 'x-forwarded-proto': 'https' },
        body: { method: 'authenticateUser', args: ['qamaraboalnaga@gmail.com', 'AdminPass123!'] }
      },
      loginRes,
      {
        sql: mockSql,
        skipBotId: true,
        skipRateLimit: true,
        store: { async getStoreSettings() { return { resend_api_key: 're_test' }; } },
        sendEmail: async (payload) => { sentEmails.push(payload); return { success: true }; }
      }
    );
    assert.equal(loginRes.statusCode, 200);
    assert.equal(loginRes.body.result.requiresTotp, true);
    assert.equal(loginRes.body.result.requiresEmailOtp, true);
    assert.equal(sentEmails.length, 1);
    assert.equal(savedOtps.length, 1);

    // Extract session cookie from pending login and complete 2FA with the Email OTP
    const setCookieHeader = String(loginRes.headers['Set-Cookie'] || loginRes.headers['set-cookie'] || '');
    const cookieToken = setCookieHeader.match(/qamar_session=([a-f0-9]{64})/)?.[1] || 'a'.repeat(64);

    // Wrong OTP must fail 401
    const bad2faRes = createMockRes();
    await storeApi.default(
      {
        method: 'POST',
        headers: { host: 'qamar-fragrances.com', cookie: `qamar_session=${cookieToken}` },
        body: { method: 'completeSecondFactor', args: ['000000'] }
      },
      bad2faRes,
      { sql: mockSql, skipRateLimit: true }
    );
    assert.equal(bad2faRes.statusCode, 401);

    // Correct Email OTP logs admin in
    const ok2faRes = createMockRes();
    await storeApi.default(
      {
        method: 'POST',
        headers: { host: 'qamar-fragrances.com', cookie: `qamar_session=${cookieToken}` },
        body: { method: 'completeSecondFactor', args: [savedOtps[0].code] }
      },
      ok2faRes,
      { sql: mockSql, skipRateLimit: true }
    );
    assert.equal(ok2faRes.statusCode, 200);
    assert.equal(ok2faRes.body.result.success, true);
    assert.equal(ok2faRes.body.result.user.role, 'admin');
    assert.equal(savedOtps[0].verified, true, 'OTP must be burned after single use');
  });

  test('getOrderDetails blocks anonymous & cross-customer order ID probing (401/403) and allows ONLY owner account or admin', async () => {
    const orderRow = {
      id: 'ord-acl-1',
      order_number: 'QMR-2026-ACL1',
      customer_name: 'سارة',
      customer_phone: '01011223344',
      customer_email: 'sara@example.com',
      governorate: 'القاهرة',
      address_details: 'المعادي',
      items: [{ product: { id: 'p1', name_ar: 'عطر ليالي', price: 400 }, quantity: 1, unitPrice: 400 }],
      subtotal: 400,
      shipping_fee: 0,
      total: 400,
      payment_method: 'cod',
      payment_status: 'unpaid',
      status: 'pending',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    const mockSql = async (strings, ...vals) => {
      const q = strings.join('?');
      if (q.includes('FROM orders WHERE upper(order_number)')) {
        return String(vals[0] || '').toUpperCase() === 'QMR-2026-ACL1' ? [orderRow] : [];
      }
      if (q.includes('FROM payment_transactions')) {
        return [{ provider: 'kashier', status: 'paid', gateway_reference: 'KSH-99', response_code: '00' }];
      }
      return [];
    };

    // 1. Anonymous user -> 401
    const anonRes = createMockRes();
    await storeApi.default(
      { method: 'POST', headers: { host: 'qamar-fragrances.com' }, body: { method: 'getOrderDetails', args: ['QMR-2026-ACL1'] } },
      anonRes,
      { sql: mockSql, user: null, skipRateLimit: true }
    );
    assert.equal(anonRes.statusCode, 401);

    // 2. Different logged-in customer trying URL manipulation -> 403
    const otherRes = createMockRes();
    await storeApi.default(
      { method: 'POST', headers: { host: 'qamar-fragrances.com' }, body: { method: 'getOrderDetails', args: ['QMR-2026-ACL1'] } },
      otherRes,
      { sql: mockSql, user: { id: 'u-other', email: 'intruder@example.com', role: 'customer', email_verified: true }, skipRateLimit: true }
    );
    assert.equal(otherRes.statusCode, 403);

    // 3. Unverified email account claiming order email -> 403
    const unverifiedRes = createMockRes();
    await storeApi.default(
      { method: 'POST', headers: { host: 'qamar-fragrances.com' }, body: { method: 'getOrderDetails', args: ['QMR-2026-ACL1'] } },
      unverifiedRes,
      { sql: mockSql, user: { id: 'u-unv', email: 'sara@example.com', role: 'customer', email_verified: false }, skipRateLimit: true }
    );
    assert.equal(unverifiedRes.statusCode, 403);

    // 4. Actual verified Owner account -> 200 (no admin transaction internals)
    const ownerRes = createMockRes();
    await storeApi.default(
      { method: 'POST', headers: { host: 'qamar-fragrances.com' }, body: { method: 'getOrderDetails', args: ['QMR-2026-ACL1'] } },
      ownerRes,
      { sql: mockSql, user: { id: 'u-sara', email: 'sara@example.com', role: 'customer', email_verified: true }, skipRateLimit: true }
    );
    assert.equal(ownerRes.statusCode, 200);
    assert.equal(ownerRes.body.result.order.order_number, 'QMR-2026-ACL1');
    assert.equal(ownerRes.body.result.canAdminManage, false);
    assert.equal(ownerRes.body.result.transaction, null);

    // 5. Store Admin -> 200 + admin management & gateway metadata
    const adminRes = createMockRes();
    await storeApi.default(
      { method: 'POST', headers: { host: 'qamar-fragrances.com' }, body: { method: 'getOrderDetails', args: ['QMR-2026-ACL1'] } },
      adminRes,
      { sql: mockSql, user: { id: 'u-adm', email: 'qamaraboalnaga@gmail.com', role: 'admin', email_verified: true }, skipRateLimit: true }
    );
    assert.equal(adminRes.statusCode, 200);
    assert.equal(adminRes.body.result.canAdminManage, true);
    assert.equal(adminRes.body.result.transaction.gateway_reference, 'KSH-99');

    // 6. WhatsApp templates append direct admin/owner order links automatically
    const adminMsg = whatsappCrm.buildServerOrderWhatsAppMessage('admin_new_order', orderRow, {}, undefined, { baseUrl: 'https://qamar-fragrances.com' });
    const custMsg = whatsappCrm.buildServerOrderWhatsAppMessage('order_confirmed', orderRow, {}, undefined, { baseUrl: 'https://qamar-fragrances.com' });
    assert.match(adminMsg, /https:\/\/qamar-fragrances\.com\/ar\/admin\?section=orders&order=QMR-2026-ACL1/);
    assert.match(custMsg, /https:\/\/qamar-fragrances\.com\/ar\/orders\/QMR-2026-ACL1/);
  });

  test('api/media upload enforces admin catalog RBAC, blocks SVG/XSS, serves binary images with immutable cache, and Category CRUD enforces RBAC', async () => {
    const storedMedia = new Map();
    const sqlMock = async (strings, ...vals) => {
      const q = strings.join('?');
      if (q.includes('INSERT INTO media_assets')) {
        storedMedia.set(vals[0], { id: vals[0], mime_type: vals[1], data_base64: vals[2] });
        return [];
      }
      if (q.includes('SELECT mime_type, data_base64 FROM media_assets')) {
        const hit = storedMedia.get(vals[0]);
        return hit ? [hit] : [];
      }
      return [];
    };

    const validPngB64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

    // 1. Customer cannot upload product image -> 403
    const custUploadRes = createMockRes();
    await mediaApi.default(
      {
        method: 'POST',
        headers: { host: 'qamar-fragrances.com' },
        body: { mimeType: 'image/png', dataBase64: validPngB64 }
      },
      custUploadRes,
      { sql: sqlMock, user: { id: 'u-cust', role: 'customer', admin_permissions: [] }, skipBotId: true, skipRateLimit: true }
    );
    assert.equal(custUploadRes.statusCode, 403);

    // 2. Admin cannot upload unsafe SVG -> 400
    const svgUploadRes = createMockRes();
    await mediaApi.default(
      {
        method: 'POST',
        headers: { host: 'qamar-fragrances.com' },
        body: { mimeType: 'image/svg+xml', dataBase64: Buffer.from('<svg></svg>').toString('base64') }
      },
      svgUploadRes,
      { sql: sqlMock, user: { id: 'u-adm', role: 'admin' }, skipBotId: true, skipRateLimit: true }
    );
    assert.equal(svgUploadRes.statusCode, 400);

    // 3. Admin uploads PNG -> 200 + GET /api/media?id=... serves exact bytes with immutable cache
    const okUploadRes = createMockRes();
    await mediaApi.default(
      {
        method: 'POST',
        headers: { host: 'qamar-fragrances.com' },
        body: { filename: 'perfume.png', mimeType: 'image/png', dataBase64: validPngB64 }
      },
      okUploadRes,
      { sql: sqlMock, user: { id: 'u-adm', role: 'admin' }, skipBotId: true, skipRateLimit: true }
    );
    assert.equal(okUploadRes.statusCode, 200);
    assert.match(okUploadRes.body.url, /^\/api\/media\?id=med-[a-f0-9]+$/);

    const getRes = createMockRes();
    await mediaApi.default(
      { method: 'GET', url: okUploadRes.body.url, query: { id: okUploadRes.body.id } },
      getRes,
      { sql: sqlMock }
    );
    assert.equal(getRes.statusCode, 200);
    assert.equal(getRes.headers['content-type'], 'image/png');
    assert.match(String(getRes.headers['cache-control']), /immutable/);

    // 4. Category CRUD RPCs reject unauthenticated callers (403)
    const noopSql = Object.assign(async () => [], { query: async () => [] });
    for (const method of ['getAdminCollections', 'createCollection', 'updateCollection', 'deleteCollection']) {
      const denyRes = createMockRes();
      await storeApi.default(
        { method: 'POST', headers: { host: 'qamar-fragrances.com' }, body: { method, args: [] } },
        denyRes,
        { sql: noopSql, user: null }
      );
      assert.equal(denyRes.statusCode, 403, `${method} must reject unauthenticated callers`);
    }

    // 5. Catalog UI contains Category creator & image file uploader
    const catalogSrc = readFileSync(resolve(ROOT, 'src/pages/admin/InventoryAndCatalogPanel.tsx'), 'utf8');
    assert.match(catalogSrc, /btn-toggle-categories-manager/);
    assert.match(catalogSrc, /btn-create-category/);
    assert.match(catalogSrc, /input-upload-product-images/);
  });

  test('Governorate shipping overrides normalize, persist via updateStoreSettings, expose publicly, and resolve at checkout', async () => {
    // 1. Normalization & 0 EGP override support; free_shipping_threshold is completely removed/ignored
    const normalized = governoratesMod.normalizeGovernorateShippingRates({
      'الدقهلية - المنصورة': { shipping_fee: 0, eta_days: 'نفس اليوم' },
      القاهرة: { shipping_fee: 85.5 },
      الجيزة: { shipping_fee: -15 },
      أسوان: { shipping_fee: 'not-a-number' }
    });
    assert.deepEqual(normalized, {
      'الدقهلية - المنصورة': { shipping_fee: 0, eta_days: 'نفس اليوم' },
      القاهرة: { shipping_fee: 85.5 }
    });

    const settingsMock = { shipping_fee: 60, free_shipping_threshold: 1500, governorate_shipping_rates: normalized };
    const effective = governoratesMod.getEffectiveGovernorates(settingsMock);
    assert.equal(effective.length, 27);
    assert.equal(effective.find(g => g.name_ar === 'الدقهلية - المنصورة')?.shipping_fee, 0);
    assert.equal(effective.find(g => g.name_ar === 'الدقهلية - المنصورة')?.eta_days, 'نفس اليوم');
    assert.equal(effective.find(g => g.name_ar === 'القاهرة')?.shipping_fee, 85.5);
    assert.equal(effective.find(g => g.name_ar === 'الجيزة')?.shipping_fee, 60);

    // High subtotals (e.g. 1600+) keep governorate shipping fee; legacy free_shipping_threshold is ignored
    assert.equal(governoratesMod.resolveShippingFeeForGovernorate('القاهرة', 500, settingsMock), 85.5);
    assert.equal(governoratesMod.resolveShippingFeeForGovernorate('الدقهلية - المنصورة', 500, settingsMock), 0);
    assert.equal(governoratesMod.resolveShippingFeeForGovernorate('القاهرة', 1600, settingsMock), 85.5);

    // 2. API persistence + secret & legacy-threshold stripping + public read
    let persistedSettings = {
      shipping_fee: 60,
      free_shipping_threshold: 1500,
      payment_gateway_secret_key: 'sec-keep',
      resend_api_key: 're_keep'
    };
    const fakeStore = {
      async getStoreSettings() { return { ...persistedSettings }; },
      async updateStoreSettings(next) { persistedSettings = next; return { success: true }; }
    };
    const noopSql = Object.assign(async () => [], { query: async () => [] });

    // Customer cannot update rates -> 403
    const custDenyRes = createMockRes();
    await storeApi.default(
      { method: 'POST', headers: { host: 'qamar-fragrances.com' }, body: { method: 'updateStoreSettings', args: [{ governorate_shipping_rates: { القاهرة: { shipping_fee: 1 } } }] } },
      custDenyRes,
      { sql: noopSql, store: fakeStore, user: { id: 'u-cust', role: 'customer' } }
    );
    assert.equal(custDenyRes.statusCode, 403);

    // Admin updates governorate shipping rates -> 200 & clean normalization
    const admRes = createMockRes();
    await storeApi.default(
      {
        method: 'POST',
        headers: { host: 'qamar-fragrances.com' },
        body: {
          method: 'updateStoreSettings',
          args: [{
            governorate_shipping_rates: {
              القاهرة: { shipping_fee: 75, eta_days: '1-2 يوم' },
              الإسكندرية: { shipping_fee: 0 },
              مطروح: { shipping_fee: -50 }
            }
          }]
        }
      },
      admRes,
      { sql: noopSql, store: fakeStore, user: { id: 'u-adm', role: 'admin' } }
    );
    assert.equal(admRes.statusCode, 200);
    assert.equal(persistedSettings.payment_gateway_secret_key, 'sec-keep');
    assert.equal(persistedSettings.resend_api_key, 're_keep');
    assert.deepEqual(persistedSettings.governorate_shipping_rates, {
      القاهرة: { shipping_fee: 75, eta_days: '1-2 يوم' },
      الإسكندرية: { shipping_fee: 0 }
    });

    // Public GET exposes governorate_shipping_rates while keeping secrets stripped
    const pubRes = createMockRes();
    await storeApi.default(
      createMockReq({ method: 'GET', query: { method: 'getStoreSettings' } }),
      pubRes,
      { sql: noopSql, store: fakeStore }
    );
    assert.equal(pubRes.statusCode, 200);
    assert.deepEqual(pubRes.body.result.governorate_shipping_rates, persistedSettings.governorate_shipping_rates);
    assert.equal(pubRes.body.result.resend_api_key, undefined);
    assert.equal(pubRes.body.result.free_shipping_threshold, undefined);
    assert.equal(persistedSettings.free_shipping_threshold, undefined);

    // 3. UI wiring verification & free-shipping UI removal
    const checkoutSrc = readFileSync(resolve(ROOT, 'src/pages/Checkout.tsx'), 'utf8');
    assert.match(checkoutSrc, /getEffectiveGovernorates\(settings\)/);
    assert.match(checkoutSrc, /resolveShippingDetails/);
    assert.match(checkoutSrc, /manual-zone-selector/);
    assert.doesNotMatch(checkoutSrc, /if\s*\(\s*geo\.governorate\s*\)\s*setGovernorate/);
    assert.doesNotMatch(checkoutSrc, /isFreeShippingByThreshold|شحن مجاني|توصيل مجاني/);
    const profileSrc = readFileSync(resolve(ROOT, 'src/pages/Profile.tsx'), 'utf8');
    assert.match(profileSrc, /getEffectiveGovernorates\(settings\)/);
    const editorSrc = readFileSync(resolve(ROOT, 'src/pages/admin/GovernorateShippingRatesCard.tsx'), 'utf8');
    assert.match(editorSrc, /save-governorate-shipping-btn/);
    assert.match(editorSrc, /btn-add-governorate/);
    assert.match(editorSrc, /btn-add-shipping-rule/);
    assert.doesNotMatch(editorSrc, /free_shipping_threshold|حد الشحن المجاني/);
    const sysAdminSrc = readFileSync(resolve(ROOT, 'src/pages/admin/SystemAdminPanel.tsx'), 'utf8');
    assert.doesNotMatch(sysAdminSrc, /free_shipping_threshold|حد الشحن المجاني/);
    const policyDefaultsSrc = readFileSync(resolve(ROOT, 'src/utils/policyDefaults.ts'), 'utf8');
    assert.doesNotMatch(policyDefaultsSrc, /الشحن المجاني|الشحن مجاني/);
  });

  test('Custom governorates (e.g. الدقهلية - خارج المنصورة) and manual sub-zone choices evaluate strictly without GPS override', async () => {
    const customGovs = governoratesMod.normalizeCustomGovernorates([
      { name_ar: 'الدقهلية - خارج المنصورة', name_en: 'Dakahlia Outside Mansoura', shipping_fee: 60, eta_days: '1-3 أيام' },
      { name_ar: 'الساحل الشمالي', name_en: 'North Coast', shipping_fee: 110, eta_days: '2-3 أيام' },
      { name_ar: 'القاهره', shipping_fee: 10 }, // duplicate normalized built-in -> rejected
      { name_ar: 'مدن القناة', shipping_fee: -5 }  // negative -> rejected
    ]);
    assert.equal(customGovs.length, 2);
    assert.equal(customGovs[0].name_ar, 'الدقهلية - خارج المنصورة');
    assert.equal(customGovs[0].is_custom, true);

    const rules = governoratesMod.normalizeShippingConditionRules([
      {
        id: 'r-mansoura',
        governorate: 'الدقهلية - المنصورة',
        match_type: 'manual',
        zone_name: 'جوه المنصورة',
        city_keywords: 'جوه المنصورة',
        shipping_fee: 35,
        eta_days: '1-2 يوم',
        is_active: true
      },
      {
        id: 'r-dakahlia-other',
        governorate: 'الدقهلية - المنصورة',
        match_type: 'manual',
        zone_name: 'بره المنصورة',
        city_keywords: 'بره المنصورة',
        shipping_fee: 60,
        eta_days: '1-3 أيام',
        is_active: true
      },
      {
        id: 'r-disabled',
        governorate: 'القاهرة',
        match_type: 'manual',
        zone_name: 'المعادي',
        city_keywords: 'المعادي',
        shipping_fee: 0,
        is_active: false
      }
    ]);
    assert.equal(rules.length, 3);

    const settingsObj = {
      shipping_fee: 60,
      governorate_shipping_rates: { 'الدقهلية - المنصورة': { shipping_fee: 35 } },
      custom_governorates: customGovs,
      governorate_shipping_rules: rules
    };

    const effective = governoratesMod.getEffectiveGovernorates(settingsObj);
    assert.equal(effective.length, 29);
    assert.equal(governoratesMod.resolveShippingFeeForGovernorate('الدقهلية - خارج المنصورة', 400, settingsObj, ''), 60);
    assert.equal(governoratesMod.resolveShippingFeeForGovernorate('الساحل الشمالي', 400, settingsObj, ''), 110);

    // Selecting explicit manual zone by id/name works cleanly regardless of neighborhood/GPS string (like توريل)
    const mansouraRes = governoratesMod.resolveShippingDetails('الدقهلية - المنصورة', 400, settingsObj, 'r-mansoura');
    assert.equal(mansouraRes.shippingFee, 35);
    assert.equal(mansouraRes.matchedRule?.id, 'r-mansoura');
    assert.equal(mansouraRes.cityMissingForRules, false);

    const outRes = governoratesMod.resolveShippingDetails('الدقهلية - المنصورة', 400, settingsObj, 'r-dakahlia-other');
    assert.equal(outRes.shippingFee, 60);
    assert.equal(outRes.matchedRule?.id, 'r-dakahlia-other');

    // Free-text neighborhood ('توريل') NEVER auto-triggers any other zone -> stays manual!
    const torielUnpicked = governoratesMod.resolveShippingDetails('الدقهلية - المنصورة', 400, settingsObj, 'توريل');
    assert.equal(torielUnpicked.cityMissingForRules, true);
    assert.equal(torielUnpicked.matchedRule, null);
    assert.equal(torielUnpicked.shippingFee, 35);

    // Disabled rule ignored & high subtotals do not trigger free shipping
    assert.equal(governoratesMod.resolveShippingFeeForGovernorate('القاهرة', 400, settingsObj, 'r-disabled'), 60);
    assert.equal(governoratesMod.resolveShippingFeeForGovernorate('الدقهلية - المنصورة', 1600, settingsObj, 'r-dakahlia-other'), 60);

    // API persistence round-trip preserves custom_governorates & governorate_shipping_rules and drops legacy threshold
    let stored = { shipping_fee: 60, free_shipping_threshold: 1500 };
    const fakeStore = {
      async getStoreSettings() { return { ...stored }; },
      async updateStoreSettings(next) { stored = next; return { success: true }; }
    };
    const noopSql = Object.assign(async () => [], { query: async () => [] });
    const saveRes = createMockRes();
    await storeApi.default(
      {
        method: 'POST',
        headers: { host: 'qamar-fragrances.com' },
        body: {
          method: 'updateStoreSettings',
          args: [{ custom_governorates: customGovs, governorate_shipping_rules: rules }]
        }
      },
      saveRes,
      { sql: noopSql, store: fakeStore, user: { id: 'u-adm', role: 'admin' } }
    );
    assert.equal(saveRes.statusCode, 200);
    assert.equal(stored.custom_governorates.length, 2);
    assert.equal(stored.governorate_shipping_rules.length, 3);
  });

  test('Shop pagination & filters persist in URL across product detail navigation and back', async () => {
    const ts = (await import('typescript')).default;
    const { createRequire } = await import('node:module');
    const req = createRequire(import.meta.url);
    const React = req('react');
    const noopMod = new Proxy({}, { get: (_, k) => (k === '__esModule' ? true : () => {}) });
    const src = readFileSync(resolve(ROOT, 'src/context/StoreContext.tsx'), 'utf8');
    const code = ts.transpileModule(src, {
      compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true }
    }).outputText;
    const mod = { exports: {} };
    const mocks = {
      react: React,
      '../services/neonDb': { neonDb: {} },
      './AuthContext': { useAuth: () => ({ user: null, sessionReady: true, adminSections: [] }) },
      '../services/offlineCatalog': noopMod,
      '../utils/browserStorage': noopMod,
      '../utils/visitorAttribution': noopMod,
      '../utils/seo': noopMod,
      '../utils/metaPixel': noopMod,
      '../utils/analytics': noopMod,
      '../components/CookieBanner': noopMod,
      '../utils/pricing': noopMod,
      '../utils/bundleOffers': noopMod,
      '../utils/storeLocation.js': { DEFAULT_STORE_MAPS_URL: 'https://maps.app.goo.gl/o2gi1iCL5DnNUYxM6' }
    };
    new Function('require', 'module', 'exports', code)(id => mocks[id] || req(id), mod, mod.exports);

    const urlAllP2 = mod.exports.buildShopPath({ category: 'all', page: 2 });
    assert.equal(urlAllP2, '/ar/shop?page=2');
    assert.equal(mod.exports.parseUrlRoute('/ar/shop', '?page=2').page, 2);

    const urlCatP3 = mod.exports.buildShopPath({
      category: 'عطور-نيش',
      page: 3,
      filters: { sortBy: 'price_asc', size: '50ml', minPrice: '200' }
    });
    assert.equal(urlCatP3, '/ar/product/%D8%B9%D8%B7%D9%88%D8%B1-%D9%86%D9%8A%D8%B4?page=3&sort=price_asc&size=50ml&minPrice=200');
    const parsedCat = mod.exports.parseUrlRoute('/ar/product/%D8%B9%D8%B7%D9%88%D8%B1-%D9%86%D9%8A%D8%B4', '?page=3&sort=price_asc&size=50ml&minPrice=200');
    assert.equal(parsedCat.tab, 'shop');
    assert.equal(parsedCat.category, 'عطور-نيش');
    assert.equal(parsedCat.page, 3);
    assert.equal(parsedCat.filters.sortBy, 'price_asc');
    assert.equal(parsedCat.filters.size, '50ml');
    assert.equal(parsedCat.filters.minPrice, '200');

    const shopSrc = readFileSync(resolve(ROOT, 'src/pages/Shop.tsx'), 'utf8');
    const detailsSrc = readFileSync(resolve(ROOT, 'src/pages/ProductDetails.tsx'), 'utf8');
    assert.match(shopSrc, /shopPage/);
    assert.match(shopSrc, /setShopPage/);
    assert.match(detailsSrc, /goBackToShop/);

    // /ar/categories and /ar/wishlist routes resolve cleanly
    assert.equal(mod.exports.parseUrlRoute('/ar/categories', '').tab, 'categories');
    assert.equal(mod.exports.parseUrlRoute('/ar/wishlist', '').tab, 'wishlist');
  });

  test('Flexible image upload supports HEIC/BMP/mismatched MIME, BotID protects /api/media, and UI displays type & size', async () => {
    const storedMedia = new Map();
    const sqlMock = async (strings, ...vals) => {
      const q = strings.join('?');
      if (q.includes('INSERT INTO media_assets')) {
        storedMedia.set(vals[0], { id: vals[0], mime_type: vals[1], data_base64: vals[2] });
        return [];
      }
      return [];
    };

    const heicBuf = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic'), Buffer.alloc(16)]);
    const heicRes = createMockRes();
    await mediaApi.default(
      {
        method: 'POST',
        headers: { host: 'qamar-fragrances.com' },
        body: { filename: 'iphone.heic', mimeType: 'application/octet-stream', dataBase64: heicBuf.toString('base64') }
      },
      heicRes,
      { sql: sqlMock, user: { id: 'u-adm', role: 'admin' }, skipRateLimit: true }
    );
    assert.equal(heicRes.statusCode, 200);
    assert.equal(heicRes.body.mimeType, 'image/heic');

    // WebP bytes uploaded with .jpg/jpeg MIME should normalize cleanly to image/webp instead of blocking
    const webpBuf = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(12)]);
    const mismatchRes = createMockRes();
    await mediaApi.default(
      {
        method: 'POST',
        headers: { host: 'qamar-fragrances.com' },
        body: { filename: 'photo.jpg', mimeType: 'image/jpeg', dataBase64: webpBuf.toString('base64') }
      },
      mismatchRes,
      { sql: sqlMock, user: { id: 'u-adm', role: 'admin' }, skipRateLimit: true }
    );
    assert.equal(mismatchRes.statusCode, 200);
    assert.equal(mismatchRes.body.mimeType, 'image/webp');

    const mainSrc = readFileSync(resolve(ROOT, 'src/main.tsx'), 'utf8');
    const catalogSrc = readFileSync(resolve(ROOT, 'src/pages/admin/InventoryAndCatalogPanel.tsx'), 'utf8');
    assert.match(mainSrc, /\/api\/media/);
    assert.match(catalogSrc, /formatImageSize/);
    assert.match(catalogSrc, /getImageFormatLabel/);
  });

  test('Navigation, Categories page, Wishlist, Account Mobile Dock, Home autoplay/swipe, and Footer phone BiDi formatting', () => {
    assert.equal(arabic.formatPhoneDisplay('+20 10 03732029'), '+20 100 373 2029');
    assert.equal(arabic.formatPhoneDisplay('01003732029'), '0100 373 2029');
    assert.equal(arabic.toTelHref('+20 10 03732029'), 'tel:+201003732029');

    const navSrc = readFileSync(resolve(ROOT, 'src/components/Navbar.tsx'), 'utf8');
    const bottomSrc = readFileSync(resolve(ROOT, 'src/components/MobileBottomNav.tsx'), 'utf8');
    const profileSrc = readFileSync(resolve(ROOT, 'src/pages/Profile.tsx'), 'utf8');
    const homeSrc = readFileSync(resolve(ROOT, 'src/pages/Home.tsx'), 'utf8');
    const footerSrc = readFileSync(resolve(ROOT, 'src/components/Footer.tsx'), 'utf8');
    const storeCtxSrc = readFileSync(resolve(ROOT, 'src/context/StoreContext.tsx'), 'utf8');

    assert.match(navSrc, /nav-categories-link/);
    assert.match(navSrc, /navbar-wishlist-btn/);
    assert.match(bottomSrc, /الرئيسية/);
    assert.match(bottomSrc, /الأقسام/);
    assert.match(bottomSrc, /السلة/);
    assert.match(bottomSrc, /المفضلة/);
    assert.match(bottomSrc, /حسابي/);
    assert.doesNotMatch(bottomSrc, />الإدارة</);
    assert.match(profileSrc, /profile-admin-btn/);
    assert.match(profileSrc, /profile-logout-btn/);
    assert.match(homeSrc, /AUTO_SLIDE_INTERVAL_MS/);
    assert.match(homeSrc, /home-collections-mobile-track/);
    assert.match(homeSrc, /onTouchStart/);
    assert.match(homeSrc, /onTouchEnd/);
    assert.match(footerSrc, /footer-phone-link/);
    assert.match(footerSrc, /unicodeBidi:\s*'isolate'/);
    assert.match(storeCtxSrc, /بخور فائق الجودة/);
    assert.match(storeCtxSrc, /عطور في الباكينج الاوريجينال/);
    assert.match(storeCtxSrc, /بادي سبلاش & بادي لوشن & بادي أويل \(زيت الجسم\)/);
  });

  test('ProductDetails renders uncropped object-contain gallery and opens accessible ProductImageLightbox popup', async () => {
    const detailsSrc = readFileSync(resolve(ROOT, 'src/pages/ProductDetails.tsx'), 'utf8');
    const lightboxSrc = readFileSync(resolve(ROOT, 'src/components/ProductImageLightbox.tsx'), 'utf8');

    assert.match(detailsSrc, /ProductImageLightbox/);
    assert.match(detailsSrc, /open-image-lightbox-btn/);
    assert.match(detailsSrc, /object-contain/);
    assert.match(detailsSrc, /اضغط لعرض الصورة كاملة/);

    assert.match(lightboxSrc, /role="dialog"/);
    assert.match(lightboxSrc, /aria-modal="true"/);
    assert.match(lightboxSrc, /lightbox-close-btn/);
    assert.match(lightboxSrc, /lightbox-zoom-btn/);
    assert.match(lightboxSrc, /WatermarkOverlay/);

    const ts = (await import('typescript')).default;
    const { createRequire } = await import('node:module');
    const req = createRequire(import.meta.url);
    const React = req('react');
    const { renderToStaticMarkup } = req('react-dom/server');
    const iconsMod = new Proxy({}, { get: (_, name) => (name === '__esModule' ? true : () => React.createElement('svg')) });
    const arabicMod = await import(pathToFileURL(resolve(ROOT, 'src/utils/arabicNumbers.ts')).href);
    const code = ts.transpileModule(lightboxSrc, {
      compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true }
    }).outputText;
    const mod = { exports: {} };
    const mocks = {
      react: React,
      'lucide-react': iconsMod,
      './WatermarkOverlay': { WatermarkOverlay: () => React.createElement('div', { 'data-testid': 'qamar-watermark-overlay' }) },
      '../utils/imageFallback': { handleProductImageError: () => {} },
      '../utils/arabicNumbers': arabicMod
    };
    new Function('require', 'module', 'exports', code)(id => mocks[id] || req(id), mod, mod.exports);

    const Lightbox = mod.exports.ProductImageLightbox;
    const closedHtml = renderToStaticMarkup(
      React.createElement(Lightbox, {
        isOpen: false,
        images: ['/img1.webp', '/img2.webp'],
        activeIndex: 1,
        productName: 'عطر قمر',
        onChangeIndex: () => {},
        onClose: () => {}
      })
    );
    assert.equal(closedHtml, '');

    const openHtml = renderToStaticMarkup(
      React.createElement(Lightbox, {
        isOpen: true,
        images: ['/img1.webp', '/img2.webp'],
        activeIndex: 1,
        productName: 'عطر قمر',
        onChangeIndex: () => {},
        onClose: () => {}
      })
    );
    assert.match(openHtml, /role="dialog"/);
    assert.match(openHtml, /aria-modal="true"/);
    assert.match(openHtml, /src="\/img2\.webp"/);
    assert.match(openHtml, /object-contain/);
    assert.match(openHtml, /تكبير التفاصيل/);
  });

  test('vercel.json avoids immutable caching on /assets 404s, Vite drops poisoned vendor-icons chunk, and index.html includes pre-mount recovery', () => {
    const vercelCfg = JSON.parse(readFileSync(resolve(ROOT, 'vercel.json'), 'utf8'));
    const assetsRule = (vercelCfg.headers || []).find(rule => rule.source === '/assets/(.*)');
    assert.equal(assetsRule, undefined);

    const viteCfg = readFileSync(resolve(ROOT, 'vite.config.ts'), 'utf8');
    assert.equal(viteCfg.includes('vendor-icons'), false);

    const indexHtml = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    assert.match(indexHtml, /qamar_boot_retry/);
    assert.match(indexHtml, /qamar-boot-reload-btn/);
    assert.match(indexHtml, /addEventListener\('error'/);
  });
});
