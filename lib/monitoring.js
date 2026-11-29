import { randomBytes } from 'node:crypto';
import { trace, SpanStatusCode } from '@opentelemetry/api';
import { sendEmail, resolveEmailConfig } from './mailer.js';

const alertCooldowns = new Map();
const ALERT_COOLDOWN_MS = 5 * 60_000;

export async function ensureSystemErrorsTable(sql) {
  if (!sql || typeof sql.query !== 'function') return;
  await sql.query(`
    CREATE TABLE IF NOT EXISTS system_errors (
      id VARCHAR(120) PRIMARY KEY,
      severity VARCHAR(20) NOT NULL DEFAULT 'error',
      source VARCHAR(120) NOT NULL,
      message TEXT NOT NULL,
      context JSONB NOT NULL DEFAULT '{}'::jsonb,
      resolved BOOLEAN NOT NULL DEFAULT false,
      resolved_by VARCHAR(120),
      resolved_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `).catch(() => {});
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
 * Records an operational, payment, or security error to PostgreSQL and optionally alerts admins.
 */
export async function recordSystemError(
  sql,
  {
    severity = 'error',
    source = 'api',
    message = 'Unknown error',
    context = {},
    alertAdmin = false,
    alertDedupKey = '',
    settings = null,
    fetchFn = undefined
  }
) {
  const cleanMsg = String(message || 'Unknown error').slice(0, 1500);
  const cleanSource = String(source || 'api').slice(0, 120);
  const cleanSeverity = ['critical', 'error', 'warn', 'security'].includes(severity) ? severity : 'error';
  const id = `err-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;

  console.error(`[${cleanSeverity.toUpperCase()}] [${cleanSource}]`, cleanMsg);

  if (sql) {
    try {
      await ensureSystemErrorsTable(sql);
      await sql`
        INSERT INTO system_errors (id, severity, source, message, context)
        VALUES (${id}, ${cleanSeverity}, ${cleanSource}, ${cleanMsg}, ${JSON.stringify(context || {})}::jsonb);
      `;
    } catch {}
  }

  if (alertAdmin) {
    const dedup = alertDedupKey || `${cleanSeverity}:${cleanSource}:${cleanMsg.slice(0, 80)}`;
    const lastSent = alertCooldowns.get(dedup) || 0;
    if (Date.now() - lastSent > ALERT_COOLDOWN_MS) {
      alertCooldowns.set(dedup, Date.now());
      try {
        let storeSettings = settings;
        if (!storeSettings && sql) {
          const rows = await sql`SELECT settings FROM store_settings WHERE id = 'main' LIMIT 1;`.catch(() => []);
          storeSettings = rows?.[0]?.settings || {};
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

  return id;
}
