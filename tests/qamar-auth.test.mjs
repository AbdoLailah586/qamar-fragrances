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

const storeApi = await import(pathToFileURL(resolve(ROOT, 'api/store.ts')).href);

function createMockReq(overrides = {}) {
  return {
    method: 'POST',
    headers: { host: 'qamar-fragrances.com', origin: 'https://qamar-fragrances.com', 'x-forwarded-proto': 'https', ...(overrides.headers || {}) },
    query: overrides.query || {},
    body: overrides.body || {}
  };
}

function createMockRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) {
      this.headers[k] = v;
      this.headers[k.toLowerCase()] = v;
    },
    getHeader(k) {
      return this.headers[k] ?? this.headers[k.toLowerCase()];
    },
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(p) {
      this.body = p;
      return this;
    },
    end() {
      return this;
    }
  };
  return res;
}

describe('Frictionless Customer Signup Without Email OTP', () => {
  test('AuthModal registers customers directly with registerWithEmail and removes customer OTP steps', () => {
    const src = readFileSync(resolve(ROOT, 'src/components/AuthModal.tsx'), 'utf8');
    assert.match(src, /registerWithEmail\(/);
    assert.match(src, /loadGoogleIdentity/);
    assert.match(src, /auth-policy-checkbox/);
    assert.match(src, /pendingSecondFactor/);
    assert.match(src, /completeSecondFactor/);
    assert.doesNotMatch(src, /sendOtp|otp_verify|verifyOtpAndRegister|login_otp|requestLoginOtp/);
  });

  test('registerCustomer signs customer in immediately without OTP, links orders to user_id, and keeps unverified IDOR blocked', async () => {
    const users = [];
    const sessions = [];
    const orders = [
      {
        id: 'ord-sara-old',
        order_number: 'QMR-2026-SARA1',
        customer_id: null,
        customer_name: 'سارة',
        customer_phone: '01011223344',
        customer_email: 'sara@example.com',
        governorate: 'القاهرة',
        address_details: 'المعادي',
        items: [{ product: { id: 'p1', name_ar: 'عطر', price: 400 }, quantity: 1, unitPrice: 400 }],
        subtotal: 400,
        shipping_fee: 60,
        total: 460,
        payment_method: 'cod',
        payment_status: 'unpaid',
        status: 'pending',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      }
    ];
    let emailSendCount = 0;

    const sqlMock = Object.assign(
      async (strings, ...vals) => {
        const q = strings.join('?');
        if (q.includes('SELECT id FROM users WHERE lower(email)')) {
          return users.filter(u => u.email === String(vals[0] || '').toLowerCase());
        }
        if (q.includes('INSERT INTO users')) {
          const row = {
            id: vals[0],
            name: vals[1],
            email: vals[2],
            phone: vals[3],
            role: 'customer',
            admin_permissions: [],
            provider: 'email',
            email_verified: false,
            addresses: [],
            created_at: new Date().toISOString()
          };
          users.push(row);
          return [row];
        }
        if (q.includes('SELECT COALESCE(token_version')) {
          return [{ token_version: 1 }];
        }
        if (q.includes('INSERT INTO app_sessions')) {
          sessions.push({ token_hash: vals[0], user_id: vals[1], two_factor_verified: vals[2] });
          return [];
        }
        if (q.includes('FROM orders WHERE upper(order_number)')) {
          return orders.filter(o => o.order_number.toUpperCase() === String(vals[0] || '').toUpperCase());
        }
        if (q.includes('FROM orders WHERE customer_id=') && !q.includes('OR lower(customer_email)')) {
          return orders.filter(o => o.customer_id === vals[0]);
        }
        if (q.includes('FROM products WHERE id = ANY')) {
          return [{ id: 'p1', name_ar: 'عطر قمر', price: 400, variants: [], stock_quantity: 10, is_active: true }];
        }
        return [];
      },
      {
        query: async (_q, params) => {
          const ord = JSON.parse(params[0]);
          orders.push({
            ...ord,
            guest_access_hash: params[4],
            status: 'pending',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          });
          return [{ id: ord.id }];
        }
      }
    );

    // 1. Direct customer signup succeeds cleanly without any email OTP
    const regRes = createMockRes();
    await storeApi.default(
      createMockReq({
        body: {
          method: 'registerCustomer',
          args: ['عبده', 'blylh91@gmail.com', '01554826207', 'QamarPass2026', { ageConfirmed: true, marketingOptIn: false }]
        }
      }),
      regRes,
      {
        sql: sqlMock,
        store: { async recordConsentChoice() {} },
        skipBotId: true,
        skipRateLimit: true,
        sendEmail: async () => { emailSendCount += 1; return { success: true }; }
      }
    );
    assert.equal(regRes.statusCode, 200);
    assert.equal(regRes.body.result.success, true);
    assert.equal(regRes.body.result.user.email, 'blylh91@gmail.com');
    assert.equal(regRes.body.result.user.role, 'customer');
    assert.equal(sessions.length, 1);
    assert.equal(sessions[0].two_factor_verified, true);
    assert.equal(emailSendCount, 0);
    assert.match(String(regRes.headers['set-cookie'] || ''), /qamar_session=.*HttpOnly/);

    const newCustomer = regRes.body.result.user;

    // 2. Duplicate registration returns 409 conflict cleanly
    const dupRes = createMockRes();
    await storeApi.default(
      createMockReq({
        body: {
          method: 'registerCustomer',
          args: ['عبده', 'blylh91@gmail.com', '01554826207', 'QamarPass2026', { ageConfirmed: true }]
        }
      }),
      dupRes,
      { sql: sqlMock, store: {}, skipBotId: true, skipRateLimit: true }
    );
    assert.equal(dupRes.statusCode, 409);

    // 3. New customer places an order -> server binds customer_id to logged-in user (ignores forged customer_id)
    const ordRes = createMockRes();
    await storeApi.default(
      createMockReq({
        body: {
          method: 'createOrder',
          args: [{
            customer_id: 'forged-user-id',
            order_number: 'QMR-2026-NEW1',
            customer_name: 'عبده',
            customer_phone: '01554826207',
            governorate: 'القاهرة',
            address_details: 'مدينة نصر',
            subtotal: 400,
            shipping_fee: 0,
            total: 400,
            payment_method: 'cod',
            items: [{ product: { id: 'p1', price: 400 }, quantity: 1, unitPrice: 400 }]
          }]
        }
      }),
      ordRes,
      { sql: sqlMock, store: {}, user: newCustomer, skipBotId: true, skipRateLimit: true }
    );
    assert.equal(ordRes.statusCode, 200);
    const createdRow = orders.find(o => o.order_number === 'QMR-2026-NEW1');
    assert.equal(createdRow.customer_id, newCustomer.id);

    // 4. Customer without email OTP can still view their OWN placed order via getOrders & getOrderDetails
    const myOrdersRes = createMockRes();
    await storeApi.default(
      createMockReq({ body: { method: 'getOrders', args: [] } }),
      myOrdersRes,
      { sql: sqlMock, store: {}, user: newCustomer }
    );
    assert.equal(myOrdersRes.statusCode, 200);
    assert.equal(myOrdersRes.body.result.length, 1);
    assert.equal(myOrdersRes.body.result[0].order_number, 'QMR-2026-NEW1');

    const ownDetailsRes = createMockRes();
    await storeApi.default(
      createMockReq({ body: { method: 'getOrderDetails', args: ['QMR-2026-NEW1'] } }),
      ownDetailsRes,
      { sql: sqlMock, store: {}, user: newCustomer, skipRateLimit: true }
    );
    assert.equal(ownDetailsRes.statusCode, 200);
    assert.equal(ownDetailsRes.body.result.order.order_number, 'QMR-2026-NEW1');

    // 5. Unverified customer registering someone else's email CANNOT probe their historical guest order (403)
    const saraImpersonator = { id: 'usr-attacker', email: 'sara@example.com', role: 'customer', email_verified: false };
    const attackDetailsRes = createMockRes();
    await storeApi.default(
      createMockReq({ body: { method: 'getOrderDetails', args: ['QMR-2026-SARA1'] } }),
      attackDetailsRes,
      { sql: sqlMock, store: {}, user: saraImpersonator, skipRateLimit: true }
    );
    assert.equal(attackDetailsRes.statusCode, 403);
  });
});
