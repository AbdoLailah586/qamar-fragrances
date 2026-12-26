import { randomBytes, timingSafeEqual } from 'node:crypto';
import { trace, SpanStatusCode } from '@opentelemetry/api';
import { sendEmail, resolveEmailConfig } from './mailer.js';
import { sendWhatsAppCrmAlert } from './neonOps.js';

const alertCooldowns = new Map();
const workflowDispatchCooldowns = new Map();
const ALERT_COOLDOWN_MS = 5 * 60_000;
const WORKFLOW_DISPATCH_COOLDOWN_MS = 15 * 60_000;
const DEFAULT_REPO_SLUG = 'AbdoLailah586/qamar-fragrances';

export function resetAlertCooldownsForTest() {
  alertCooldowns.clear();
  workflowDispatchCooldowns.clear();
}

/**
 * Constant-time bearer/secret comparison to avoid timing side channels.
 */
export function safeTokenMatches(expected, provided) {
  const a = String(expected || '').trim();
  const b = String(provided || '').trim();
  if (!a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Translates internal monitoring source keys into short, plain Arabic labels for WhatsApp alerts.
 */
export function formatPlainArabicAlert({ severity = 'error', source = 'api', message = '' } = {}) {
  const src = String(source || '').toLowerCase();
  const badge =
    severity === 'critical'
      ? '🚨 *خطر عاجل — قمر للعطور (qamar-fragrances.com)*'
      : severity === 'security'
        ? '🔴 *مهم — تنبيه أمان — قمر للعطور (qamar-fragrances.com)*'
        : severity === 'warn'
          ? '🟡 *تنبيه بسيط — قمر للعطور (qamar-fragrances.com)*'
          : '🔴 *مهم — قمر للعطور (qamar-fragrances.com)*';

  let friendlySummary = 'حدث خطأ غير متوقع في المتجر ويحتاج فحص سريع.';
  if (src.includes('health')) {
    friendlySummary = 'فحص الاتصال بقاعدة البيانات فشل ويحتاج تدخل فوري.';
  } else if (src.includes('payment')) {
    friendlySummary = 'مشكلة في معالجة الدفع الإلكتروني أو إشعار بوابة الدفع.';
  } else if (src.includes('breach')) {
    friendlySummary = 'وصل بلاغ حادث أمني جديد ويحتاج مراجعة خلال 48 ساعة.';
  } else if (src.includes('bruteforce') || src.includes('lockout')) {
    friendlySummary = 'تم إيقاف محاولات دخول متكررة غير صحيحة لحماية الحسابات.';
  } else if (src.includes('csrf')) {
    friendlySummary = 'تم منع طلب مريب قادم من خارج نطاق المتجر.';
  } else if (src.includes('botblocked')) {
    friendlySummary = 'تم حظر طلب آلي غير مصرح به من نظام الحماية.';
  } else if (src.includes('client:error_boundary')) {
    friendlySummary = 'إحدى صفحات المتجر توقفت عند مستخدم وظهر له زر التحديث.';
  } else if (src.includes('client:slow') || src.includes('client:lcp')) {
    friendlySummary = 'تم رصد بطء ملحوظ في فتح إحدى صفحات المتجر عند مستخدم.';
  } else if (src.includes('client:')) {
    friendlySummary = 'حدث خطأ في متصفح أحد المستخدمين أثناء استخدام المتجر.';
  } else if (src.includes('neon_backup')) {
    friendlySummary = 'النسخ الاحتياطي التلقائي لقاعدة البيانات واجه تنبيهاً في الإرسال.';
  } else if (src.includes('neon_monitor')) {
    friendlySummary = 'فحص استهلاك قاعدة البيانات أو إرسال تنبيه الحد واجه مشكلة.';
  } else if (src.includes('background_job')) {
    friendlySummary = 'تعذر تنفيذ مهمة خلفية (رسالة أو بريد) وسيعاد المحاولة تلقائياً.';
  } else if (message && /^[\u0600-\u06FF\s0-9.,!?:—\-()]+$/.test(String(message).slice(0, 120))) {
    friendlySummary = String(message).slice(0, 220);
  }

  return [
    badge,
    `*الوضع حالياً:* ${friendlySummary}`,
    '*الخطوة الجاية:* المراقب الساعي هيتابع المشكلة ويبلغك لو محتاج تتدخل.'
  ].join('\n');
}

export async function ensureSystemErrorsTable(sql) {
  if (!sql || typeof sql.query !== 'function') return;
  await sql.query(`
    CREATE TABLE IF NOT EXISTS system_errors (
      id VARCHAR(120) PRIMARY KEY,
      severity VARCHAR(20) NOT NULL DEFAULT 'error',
      source VARCHAR(120) NOT NULL,
      message TEXT NOT NULL,
      context JSONB NOT NULL DEFAULT '{}'::jsonb,
      dedupe_key VARCHAR(180),
      resolved BOOLEAN NOT NULL DEFAULT false,
      resolved_by VARCHAR(120),
      resolved_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `).catch(() => {});
  await sql.query(`ALTER TABLE system_errors ADD COLUMN IF NOT EXISTS dedupe_key VARCHAR(180);`).catch(() => {});
  await sql.query(`CREATE INDEX IF NOT EXISTS system_errors_dedupe_idx ON system_errors(dedupe_key, resolved, created_at DESC);`).catch(() => {});
}

export async function ensureBreachReportsTable(sql) {
  if (!sql || typeof sql.query !== 'function') return;
  await sql.query(`
    CREATE TABLE IF NOT EXISTS breach_reports (
      id VARCHAR(120) PRIMARY KEY,
      reporter_name VARCHAR(200) NOT NULL DEFAULT '',
      reporter_email VARCHAR(255) NOT NULL DEFAULT '',
      reporter_phone VARCHAR(40) NOT NULL DEFAULT '',
      user_id VARCHAR(100),
      summary TEXT NOT NULL,
      severity VARCHAR(30) NOT NULL DEFAULT 'high',
      status VARCHAR(30) NOT NULL DEFAULT 'open',
      admin_notes TEXT NOT NULL DEFAULT '',
      deadline_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '48 hours'),
      notified_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `).catch(() => {});
  await sql.query(`ALTER TABLE breach_reports ADD COLUMN IF NOT EXISTS admin_notes TEXT NOT NULL DEFAULT '';`).catch(() => {});
  await sql.query(`ALTER TABLE breach_reports ADD COLUMN IF NOT EXISTS deadline_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '48 hours');`).catch(() => {});
  await sql.query(`ALTER TABLE breach_reports ADD COLUMN IF NOT EXISTS notified_at TIMESTAMPTZ;`).catch(() => {});
  await sql.query(`ALTER TABLE breach_reports ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();`).catch(() => {});
  await sql.query(`CREATE INDEX IF NOT EXISTS breach_reports_status_idx ON breach_reports(status, deadline_at ASC);`).catch(() => {});
}

async function dispatchEmergencyWorkflow({ source, severity, summary, alertId, fetchFn = fetch }) {
  const token = String(process.env.GITHUB_WATCHDOG_TOKEN || '').trim();
  if (!token) return { dispatched: false, reason: 'missing_token' };
  const repo = String(process.env.GITHUB_REPOSITORY || DEFAULT_REPO_SLUG).trim() || DEFAULT_REPO_SLUG;
  const workflowFile = 'watchdog-dispatch.yml';
  const last = workflowDispatchCooldowns.get(repo) || 0;
  if (Date.now() - last < WORKFLOW_DISPATCH_COOLDOWN_MS) {
    return { dispatched: false, reason: 'cooldown' };
  }
  workflowDispatchCooldowns.set(repo, Date.now());
  try {
    const res = await fetchFn(
      `https://api.github.com/repos/${repo}/actions/workflows/${workflowFile}/dispatches`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json',
          'X-GitHub-Api-Version': '2022-11-28'
        },
        body: JSON.stringify({
          ref: 'main',
          inputs: {
            source: String(source || 'api').slice(0, 100),
            severity: String(severity || 'critical').slice(0, 20),
            summary: String(summary || '').slice(0, 220),
            alert_id: String(alertId || '').slice(0, 80)
          }
        }),
        signal: AbortSignal.timeout(8000)
      }
    );
    return { dispatched: res.ok, status: res.status };
  } catch (err) {
    return { dispatched: false, reason: String(err?.message || 'dispatch_error').slice(0, 120) };
  }
}

/**
 * Wraps an async operation in an OpenTelemetry span when Vercel Tracing is active.
 */
export async function withSpan(name, attributes, fn) {
  let tracer;
  try {
    tracer = trace.getTracer('qamar-fragrances');
  } catch {
    return fn(null);
  }
  if (!tracer || typeof tracer.startActiveSpan !== 'function') {
    return fn(null);
  }
  return tracer.startActiveSpan(name, { attributes }, async span => {
    try {
      const out = await fn(span);
      span.setStatus({ code: SpanStatusCode.OK });
      return out;
    } catch (err) {
      span.recordException(err);
      span.setStatus({ code: SpanStatusCode.ERROR, message: String(err?.message || 'error').slice(0, 200) });
      throw err;
    } finally {
      span.end();
    }
  });
}

/**
 * Records an operational, payment, or security error to PostgreSQL with L1 + DB dedupe,
 * and optionally alerts admins via plain-language WhatsApp Pro, email, and emergency workflow dispatch.
 */
export async function recordSystemError(
  sql,
  {
    severity = 'error',
    source = 'api',
    message = 'Unknown error',
    context = {},
    alertAdmin = false,
    notifyAdmin = false,
    alertDedupKey = '',
    dedupeKey = '',
    dedupeWindowSeconds = 300,
    dispatchWorkflow = undefined,
    settings = null,
    fetchFn = undefined
  }
) {
  const cleanMsg = String(message || 'Unknown error').slice(0, 1500);
  const cleanSource = String(source || 'api').slice(0, 120);
  const cleanSeverity = ['critical', 'error', 'warn', 'security'].includes(severity) ? severity : 'error';
  const effectiveDedupe = String(dedupeKey || alertDedupKey || `${cleanSeverity}:${cleanSource}:${cleanMsg.slice(0, 80)}`).slice(0, 180);
  const windowSec = Math.max(30, Number(dedupeWindowSeconds) || Math.round(ALERT_COOLDOWN_MS / 1000));
  const shouldAlertAdmin = Boolean(alertAdmin || notifyAdmin);
  const shouldDispatch = dispatchWorkflow === undefined ? cleanSeverity === 'critical' : Boolean(dispatchWorkflow);
  const id = `err-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;

  console.error(`[${cleanSeverity.toUpperCase()}] [${cleanSource}]`, cleanMsg);

  let dbDeduped = false;
  if (sql) {
    try {
      await ensureSystemErrorsTable(sql);
      if (typeof sql.query === 'function' && effectiveDedupe) {
        const dupRows = await sql.query(
          `SELECT id FROM system_errors WHERE resolved = false AND (dedupe_key = $1 OR context->>'dedupeKey' = $1) AND created_at > NOW() - ($2::text || ' seconds')::interval LIMIT 1;`,
          [effectiveDedupe, String(windowSec)]
        ).catch(() => []);
        if (Array.isArray(dupRows) && dupRows.length > 0) {
          dbDeduped = true;
        }
      }
      if (!dbDeduped) {
        const storedContext = { ...(context || {}), dedupeKey: effectiveDedupe };
        await sql`
          INSERT INTO system_errors (id, severity, source, message, context, dedupe_key)
          VALUES (${id}, ${cleanSeverity}, ${cleanSource}, ${cleanMsg}, ${JSON.stringify(storedContext)}::jsonb, ${effectiveDedupe});
        `;
      }
    } catch {}
  }

  if (dbDeduped) {
    return null;
  }

  if (shouldAlertAdmin) {
    const lastSent = alertCooldowns.get(effectiveDedupe) || 0;
    if (Date.now() - lastSent > windowSec * 1000) {
      alertCooldowns.set(effectiveDedupe, Date.now());
      try {
        let storeSettings = settings;
        if (!storeSettings && sql) {
          const rows = await sql`SELECT settings FROM store_settings WHERE id = 'main' LIMIT 1;`.catch(() => []);
          storeSettings = rows?.[0]?.settings || {};
        }

        // Plain-language WhatsApp Pro notification (awaited so serverless does not freeze before delivery)
        const waEnv = {
          ...process.env,
          ...(storeSettings?.whatsapp_automation_url ? { WHATSAPP_CRM_URL: storeSettings.whatsapp_automation_url } : {}),
          ...(storeSettings?.whatsapp_automation_email ? { WHATSAPP_CRM_EMAIL: storeSettings.whatsapp_automation_email } : {}),
          ...(storeSettings?.whatsapp_automation_pass ? { WHATSAPP_CRM_PASSWORD: storeSettings.whatsapp_automation_pass } : {})
        };
        const waTo =
          storeSettings?.admin_alert_whatsapp_number ||
          process.env.ADMIN_ALERT_WHATSAPP ||
          process.env.ADMIN_WHATSAPP_TO ||
          process.env.WHATSAPP_CRM_TO ||
          process.env.WHATSAPP_PRO_TO ||
          '';
        if (waTo && (waEnv.WHATSAPP_CRM_URL || waEnv.WHATSAPP_PRO_URL)) {
          const plainWaText = formatPlainArabicAlert({
            severity: cleanSeverity,
            source: cleanSource,
            message: cleanMsg
          });
          await sendWhatsAppCrmAlert(plainWaText, {
            env: waEnv,
            to: waTo,
            fetchFn: fetchFn || fetch
          }).catch(() => {});
        }

        const emailCfg = resolveEmailConfig(storeSettings || {});
        if (emailCfg.configured && emailCfg.adminRecipients.length > 0) {
          await sendEmail({
            to: emailCfg.adminRecipients,
            subject: `🚨 تنبيه تقني [${cleanSeverity.toUpperCase()}] — ${cleanSource}`,
            text: `حدث تنبيه في متجر قمر للعطور:\nالمصدر: ${cleanSource}\nالخطورة: ${cleanSeverity}\nالرسالة: ${cleanMsg}\nالتفاصيل: ${JSON.stringify(context || {}, null, 2)}`,
            settings: storeSettings || {},
            fetchFn
          }).catch(() => {});
        }
      } catch {}
    }
  }

  if (cleanSeverity === 'critical' && shouldDispatch) {
    await dispatchEmergencyWorkflow({
      source: cleanSource,
      severity: cleanSeverity,
      summary: formatPlainArabicAlert({ severity: cleanSeverity, source: cleanSource, message: cleanMsg }).replace(/\*/g, '').slice(0, 220),
      alertId: id,
      fetchFn: fetchFn || fetch
    }).catch(() => {});
  }

  return id;
}
