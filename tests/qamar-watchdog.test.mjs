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

const monitoring = await import(pathToFileURL(resolve(ROOT, 'lib/monitoring.js')).href);
const whatsappCrm = await import(pathToFileURL(resolve(ROOT, 'server/whatsappCrm.ts')).href);
const jobsMod = await import(pathToFileURL(resolve(ROOT, 'server/jobs.ts')).href);
const storeApi = await import(pathToFileURL(resolve(ROOT, 'api/store.ts')).href);

function createMockRes() {
  const headers = {};
  return {
    statusCode: 200,
    headers,
    setHeader(k, v) { headers[String(k).toLowerCase()] = v; },
    getHeader(k) { return headers[String(k).toLowerCase()]; },
    status(code) { this.statusCode = code; return this; },
    json(data) { this.body = data; return this; },
    send(data) { this.body = data; return this; },
    end() { return this; }
  };
}

function createMockReq({ method = 'GET', url = '/api/store', headers = {}, body = undefined } = {}) {
  const normalized = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return { method, url, headers: { host: 'qamar-fragrances.com', ...normalized }, body };
}

describe('Qamar Cloud Watchdog & Real-Time Monitoring', () => {
  test('safeTokenMatches performs constant-time match and rejects empty/mismatch tokens', () => {
    assert.equal(monitoring.safeTokenMatches('abc123', 'abc123'), true);
    assert.equal(monitoring.safeTokenMatches('abc123', 'abc124'), false);
    assert.equal(monitoring.safeTokenMatches('abc123', 'abc'), false);
    assert.equal(monitoring.safeTokenMatches('', ''), false);
  });

  test('formatPlainArabicAlert produces plain Arabic badges without leaking technical jargon', () => {
    const crit = monitoring.formatPlainArabicAlert({ severity: 'critical', source: 'api/health', message: 'ECONNREFUSED 5432' });
    assert.match(crit, /^🚨/);
    assert.match(crit, /قمر للعطور/);
    assert.match(crit, /qamar-fragrances\.com/);
    assert.doesNotMatch(crit, /ECONNREFUSED|5432|SQL/i);

    const warn = monitoring.formatPlainArabicAlert({ severity: 'warn', source: 'client:slow_lcp', message: 'LCP 9500ms' });
    assert.match(warn, /^🟡/);
    assert.match(warn, /قمر للعطور/);
    assert.doesNotMatch(warn, /LCP|9500/i);

    const sec = monitoring.formatPlainArabicAlert({ severity: 'security', source: 'auth.bruteForceBlocked' });
    assert.match(sec, /^🔴/);
    assert.match(sec, /قمر للعطور/);
  });

  test('recordSystemError deduplicates unresolved DB alerts and awaits WhatsApp Pro send', async () => {
    monitoring.resetAlertCooldownsForTest();
    let seenExisting = false;
    let inserts = 0;
    let sentWaCalls = 0;

    const fakeSql = Object.assign(
      async strings => {
        const q = strings.join('?');
        if (q.includes('INSERT INTO system_errors')) {
          inserts += 1;
          seenExisting = true;
          return [];
        }
        return [];
      },
      {
        async query(sqlStr) {
          if (sqlStr.includes('SELECT id FROM system_errors')) {
            return seenExisting ? [{ id: 'err-dup' }] : [];
          }
          return [];
        }
      }
    );

    const fakeFetch = async url => {
      if (String(url).includes('/api/auth/login')) {
        return new Response(JSON.stringify({ token: 'jwt-test' }), { status: 200 });
      }
      if (String(url).includes('/api/send')) {
        sentWaCalls += 1;
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    };

    const prevUrl = process.env.WHATSAPP_CRM_URL;
    const prevEmail = process.env.WHATSAPP_CRM_EMAIL;
    const prevPass = process.env.WHATSAPP_CRM_PASSWORD;
    const prevTo = process.env.WHATSAPP_CRM_TO;
    process.env.WHATSAPP_CRM_URL = 'wa-test.example.com';
    process.env.WHATSAPP_CRM_EMAIL = 'bot@example.com';
    process.env.WHATSAPP_CRM_PASSWORD = 'test-only-password';
    process.env.WHATSAPP_CRM_TO = '201000000000';
    try {
      const id1 = await monitoring.recordSystemError(fakeSql, {
        severity: 'error',
        source: 'client:error_boundary',
        message: 'TypeError: boom',
        alertAdmin: true,
        dispatchWorkflow: false,
        dedupeKey: 'client:error_boundary:/ar/shop',
        dedupeWindowSeconds: 3600,
        fetchFn: fakeFetch
      });
      const id2 = await monitoring.recordSystemError(fakeSql, {
        severity: 'error',
        source: 'client:error_boundary',
        message: 'TypeError: boom',
        alertAdmin: true,
        dispatchWorkflow: false,
        dedupeKey: 'client:error_boundary:/ar/shop',
        dedupeWindowSeconds: 3600,
        fetchFn: fakeFetch
      });
      assert.ok(id1);
      assert.equal(id2, null);
      assert.equal(inserts, 1);
      assert.equal(sentWaCalls, 1);
    } finally {
      if (prevUrl === undefined) delete process.env.WHATSAPP_CRM_URL; else process.env.WHATSAPP_CRM_URL = prevUrl;
      if (prevEmail === undefined) delete process.env.WHATSAPP_CRM_EMAIL; else process.env.WHATSAPP_CRM_EMAIL = prevEmail;
      if (prevPass === undefined) delete process.env.WHATSAPP_CRM_PASSWORD; else process.env.WHATSAPP_CRM_PASSWORD = prevPass;
      if (prevTo === undefined) delete process.env.WHATSAPP_CRM_TO; else process.env.WHATSAPP_CRM_TO = prevTo;
    }
  });

  test('whatsappCrm normalizes bare hostnames and accepts WHATSAPP_PRO_* env fallbacks', () => {
    const prev = {
      url: process.env.WHATSAPP_CRM_URL,
      email: process.env.WHATSAPP_CRM_EMAIL,
      pass: process.env.WHATSAPP_CRM_PASSWORD,
      to: process.env.WHATSAPP_CRM_TO,
      pUrl: process.env.WHATSAPP_PRO_URL,
      pEmail: process.env.WHATSAPP_PRO_EMAIL,
      pPass: process.env.WHATSAPP_PRO_PASSWORD,
      pTo: process.env.ADMIN_WHATSAPP_TO
    };
    delete process.env.WHATSAPP_CRM_URL;
    delete process.env.WHATSAPP_CRM_EMAIL;
    delete process.env.WHATSAPP_CRM_PASSWORD;
    delete process.env.WHATSAPP_CRM_TO;
    process.env.WHATSAPP_PRO_URL = 'wa-host.example.com/';
    process.env.WHATSAPP_PRO_EMAIL = 'svc@example.com';
    process.env.WHATSAPP_PRO_PASSWORD = 'demo-password';
    process.env.ADMIN_WHATSAPP_TO = '01012345678';
    try {
      const cfg = whatsappCrm.resolveCrmConfig({});
      assert.equal(cfg.baseUrl, 'https://wa-host.example.com');
      assert.equal(cfg.configured, true);
      assert.deepEqual(cfg.adminAlertRecipients, ['201012345678']);
    } finally {
      for (const [k, envKey] of [
        ['url', 'WHATSAPP_CRM_URL'],
        ['email', 'WHATSAPP_CRM_EMAIL'],
        ['pass', 'WHATSAPP_CRM_PASSWORD'],
        ['to', 'WHATSAPP_CRM_TO'],
        ['pUrl', 'WHATSAPP_PRO_URL'],
        ['pEmail', 'WHATSAPP_PRO_EMAIL'],
        ['pPass', 'WHATSAPP_PRO_PASSWORD'],
        ['pTo', 'ADMIN_WHATSAPP_TO']
      ]) {
        if (prev[k] === undefined) delete process.env[envKey]; else process.env[envKey] = prev[k];
      }
    }
  });

  test('processDueBackgroundJobs skips stale (>2h) and already-sent duplicate WhatsApp jobs', async () => {
    const staleDate = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
    const freshDate = new Date().toISOString();
    const updates = [];
    let dispatched = 0;

    const fakeSql = Object.assign(
      async (strings, ...vals) => {
        const q = strings.join('?');
        if (q.includes('RETURNING *')) {
          return [
            { id: 'j-stale', job_type: 'whatsapp', created_at: staleDate, payload: { orderNumber: 'QMR-1', type: 'order_confirmed', recipient: '01011111111', text: 'hi' } },
            { id: 'j-dup', job_type: 'whatsapp', created_at: freshDate, payload: { orderNumber: 'QMR-2', type: 'order_confirmed', recipient: '01022222222', text: 'hi' } }
          ];
        }
        if (q.includes('UPDATE background_jobs SET status')) {
          updates.push({ q, vals });
        }
        return [];
      },
      {
        async query(sqlStr) {
          if (sqlStr.includes('FROM whatsapp_notifications')) {
            return [{ id: 'wa-existing' }];
          }
          return [];
        }
      }
    );

    const out = await jobsMod.processDueBackgroundJobs(fakeSql, 10, {
      dispatchWhatsApp: async () => {
        dispatched += 1;
        return { success: true };
      }
    });
    assert.equal(out.processed, 2);
    assert.equal(out.skipped, 2);
    assert.equal(out.succeeded, 0);
    assert.equal(dispatched, 0);
    assert.equal(updates[0].vals[0], 'stale_whatsapp_skipped');
    assert.equal(updates[1].vals[0], 'already_sent_dedupe');
  });

  test('GET /api/store?cron=watchdog-status enforces CRON_SECRET and returns compact health JSON', async () => {
    const prevSecret = process.env.CRON_SECRET;
    process.env.CRON_SECRET = 'test-cron-secret-value-123456';
    const fakeSql = Object.assign(
      async strings => {
        const q = strings.join('?');
        if (q.includes('FROM system_errors')) return [];
        if (q.includes('FROM background_jobs')) return [{ pending: 0, retry: 0, processing: 0, failed: 0, skipped: 0, completed: 2 }];
        if (q.includes('FROM breach_reports')) return [{ cnt: 0 }];
        if (q.includes('FROM products')) return [{ cnt: 356 }];
        if (q.includes('FROM orders')) return [{ cnt: 4 }];
        return [];
      },
      { query: async () => [] }
    );
    try {
      const unauth = createMockRes();
      await storeApi.default(createMockReq({ url: '/api/store?cron=watchdog-status' }), unauth, { sql: fakeSql });
      assert.equal(unauth.statusCode, 401);

      const wrong = createMockRes();
      await storeApi.default(
        createMockReq({ url: '/api/store?cron=watchdog-status', headers: { authorization: 'Bearer wrong' } }),
        wrong,
        { sql: fakeSql }
      );
      assert.equal(wrong.statusCode, 401);

      const okRes = createMockRes();
      await storeApi.default(
        createMockReq({ url: '/api/store?cron=watchdog-status', headers: { authorization: 'Bearer test-cron-secret-value-123456' } }),
        okRes,
        { sql: fakeSql }
      );
      assert.equal(okRes.statusCode, 200);
      assert.equal(okRes.body.ok, true);
      assert.equal(okRes.body.productsCount, 356);
      assert.equal(okRes.body.ordersLast24h, 4);
      assert.equal(typeof okRes.body.dbLatencyMs, 'number');
      assert.equal(okRes.body.security.openBreachReportsCount, 0);
      assert.equal(okRes.body.backgroundJobs.completed, 2);
    } finally {
      if (prevSecret === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = prevSecret;
    }
  });

  test('middleware.ts exempts authenticated cron=watchdog-status while keeping unauthenticated blocked', () => {
    const mw = readFileSync(resolve(ROOT, 'middleware.ts'), 'utf8');
    assert.match(mw, /cron.*===.*'watchdog-status'/);
    assert.match(mw, /authorization/i);
  });

  test('reportClientIncident sanitizes input and records cleanly without triggering workflow dispatch', async () => {
    const recorded = [];
    const fakeSql = Object.assign(
      async (strings, ...vals) => {
        if (strings.join('?').includes('INSERT INTO system_errors')) recorded.push(vals);
        return [];
      },
      { query: async () => [] }
    );
    const res = createMockRes();
    await storeApi.default(
      createMockReq({
        method: 'POST',
        headers: { origin: 'https://qamar-fragrances.com' },
        body: {
          method: 'reportClientIncident',
          args: [{ kind: 'slow_lcp', path: '/ar/shop?secret=123', message: 'Slow LCP', durationMs: 999999, deviceType: 'mobile' }]
        }
      }),
      res,
      { sql: fakeSql, user: null, skipRateLimit: true, skipBotId: true }
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.result.ok, true);
    assert.equal(recorded.length, 1);
    const ctx = JSON.parse(recorded[0][4]);
    assert.equal(ctx.path, '/ar/shop');
    assert.equal(ctx.durationMs, 60000);
  });

  test('GitHub workflows define least-privilege permissions and pinned checkout SHAs', () => {
    for (const file of ['ci.yml', 'neon-backup.yml', 'security-scan.yml', 'watchdog-dispatch.yml']) {
      const content = readFileSync(resolve(ROOT, '.github/workflows', file), 'utf8');
      assert.match(content, /^permissions:/m, `${file} must declare permissions`);
      assert.match(content, /actions\/checkout@[0-9a-f]{40}/, `${file} must pin checkout SHA`);
    }
  });

  test('runtime DDL helpers execute single-statement queries compatible with Neon HTTP prepared statements', async () => {
    const rateLimit = await import(pathToFileURL(resolve(ROOT, 'lib/rateLimit.js')).href);
    rateLimit.resetRateLimiterMemoryForTest();
    const statements = [];
    const strictSingleStmtSql = {
      async query(sqlText) {
        const trimmed = String(sqlText || '').trim().replace(/;+\s*$/, '');
        if (trimmed.includes(';')) {
          throw new Error('cannot insert multiple commands into a prepared statement');
        }
        statements.push(trimmed);
        return [];
      }
    };

    const prevDbUrl = process.env.DATABASE_URL;
    process.env.DATABASE_URL = 'postgresql://localhost/mock_test_db';
    try {
      await monitoring.ensureSystemErrorsTable(strictSingleStmtSql);
      await monitoring.ensureBreachReportsTable(strictSingleStmtSql);
      await jobsMod.ensureBackgroundJobsTable(strictSingleStmtSql);
      await rateLimit.purgeExpiredRateLimits(strictSingleStmtSql);
    } finally {
      if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = prevDbUrl;
      rateLimit.resetRateLimiterMemoryForTest();
    }

    assert.ok(statements.some(s => /ALTER TABLE system_errors ADD COLUMN IF NOT EXISTS dedupe_key/i.test(s)));
    assert.ok(statements.some(s => /CREATE INDEX IF NOT EXISTS system_errors_dedupe_idx/i.test(s)));
    assert.ok(statements.some(s => /CREATE INDEX IF NOT EXISTS breach_reports_status_idx/i.test(s)));
    assert.ok(statements.some(s => /CREATE INDEX IF NOT EXISTS background_jobs_due_idx/i.test(s)));
    assert.ok(statements.some(s => /CREATE INDEX IF NOT EXISTS api_rate_limits_updated_idx/i.test(s)));
  });
});
