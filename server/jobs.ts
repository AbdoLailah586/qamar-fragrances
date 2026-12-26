import { randomBytes } from 'node:crypto';
import { waitUntil } from '@vercel/functions';
import { dispatchWhatsAppViaCrm } from './whatsappCrm.js';
import { dispatchAdminNotificationEmail, sendEmail } from './mailer.js';
import { recordSystemError } from '../lib/monitoring.js';

export type BackgroundJobType = 'whatsapp' | 'admin_email' | 'customer_email' | 'system_alert';

export async function ensureBackgroundJobsTable(sql: any) {
  if (!sql || typeof sql.query !== 'function') return;
  await sql.query(`
    CREATE TABLE IF NOT EXISTS background_jobs (
      id VARCHAR(120) PRIMARY KEY,
      job_type VARCHAR(80) NOT NULL,
      payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      status VARCHAR(30) NOT NULL DEFAULT 'pending',
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 3,
      last_error TEXT,
      run_after TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      completed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `).catch(() => {});
  await sql.query(`CREATE INDEX IF NOT EXISTS background_jobs_due_idx ON background_jobs(status, run_after ASC);`).catch(() => {});
}

const STALE_WHATSAPP_MAX_AGE_MS = 2 * 60 * 60 * 1000;

async function shouldSkipWhatsAppJob(
  sql: any,
  jobMeta: { created_at?: string | Date } | null | undefined,
  payload: any
): Promise<string | null> {
  if (jobMeta?.created_at) {
    const createdMs = Date.parse(String(jobMeta.created_at));
    if (Number.isFinite(createdMs) && Date.now() - createdMs > STALE_WHATSAPP_MAX_AGE_MS) {
      return 'stale_whatsapp_skipped';
    }
  }
  const orderNumber = String(payload?.orderNumber || payload?.order?.order_number || '').trim();
  const notifType = String(payload?.type || '').trim();
  const phone = String(payload?.recipient || '').replace(/\D/g, '');
  if (sql && typeof sql.query === 'function' && orderNumber && notifType && phone.length >= 10) {
    try {
      const existing = await sql.query(
        `SELECT id FROM whatsapp_notifications
         WHERE order_number = $1
           AND notification_type = $2
           AND regexp_replace(phone, '\\D', '', 'g') = $3
           AND status = 'sent'
           AND created_at > NOW() - INTERVAL '24 hours'
         LIMIT 1;`,
        [orderNumber, notifType, phone.startsWith('01') ? `2${phone}` : phone]
      ).catch(() => []);
      if (Array.isArray(existing) && existing.length > 0) {
        return 'already_sent_dedupe';
      }
    } catch {}
  }
  return null;
}

async function runSingleJob(sql: any, jobType: string, payload: any, deps?: any, jobMeta?: any) {
  if (jobType === 'whatsapp') {
    const skipReason = await shouldSkipWhatsAppJob(sql, jobMeta, payload);
    if (skipReason) {
      return { skipped: true, reason: skipReason };
    }
    const dispatch = deps?.dispatchWhatsApp || dispatchWhatsAppViaCrm;
    const res = await dispatch(sql, payload, deps?.fetchFn);
    if (!res?.success) {
      throw new Error(res?.error || 'WhatsApp dispatch failed');
    }
    return res;
  }

  if (jobType === 'admin_email') {
    const res = await dispatchAdminNotificationEmail(sql, {
      ...payload,
      dispatchEmail: deps?.dispatchEmail,
      fetchFn: deps?.fetchFn
    });
    if (!res?.success && !res?.skipped) {
      throw new Error(res?.error || 'Admin email dispatch failed');
    }
    return res;
  }

  if (jobType === 'customer_email') {
    const sender = deps?.sendEmail || sendEmail;
    const res = await sender({
      ...payload,
      fetchFn: deps?.fetchFn
    });
    if (!res?.success && !res?.skipped) {
      throw new Error(res?.error || 'Customer email dispatch failed');
    }
    return res;
  }

  if (jobType === 'system_alert') {
    await recordSystemError(sql, {
      severity: payload?.severity || 'error',
      source: payload?.source || 'background_job',
      message: payload?.message || 'Alert',
      context: payload?.context || {},
      alertAdmin: true,
      settings: payload?.settings,
      fetchFn: deps?.fetchFn
    });
    return { success: true };
  }

  throw new Error(`Unsupported job_type: ${jobType}`);
}

/**
 * Persists a background job in PostgreSQL and runs it asynchronously via Vercel waitUntil
 * so slow external APIs (WhatsApp CRM / SMTP / Resend / Invoice emails) never block checkout responses.
 */
export async function enqueueBackgroundJob(
  sql: any,
  jobType: BackgroundJobType,
  payload: Record<string, any>,
  deps?: any
): Promise<{ queued: boolean; id: string }> {
  const id = `job-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;
  if (sql && typeof sql.query === 'function' && process.env.DATABASE_URL) {
    try {
      await ensureBackgroundJobsTable(sql);
      await sql`
        INSERT INTO background_jobs (id, job_type, payload, status, attempts, max_attempts, run_after)
        VALUES (${id}, ${jobType}, ${JSON.stringify(payload || {})}::jsonb, 'pending', 0, 3, NOW());
      `;
    } catch {}
  }

  const executeAsync = async () => {
    try {
      if (sql && typeof sql.query === 'function' && process.env.DATABASE_URL) {
        await sql`
          UPDATE background_jobs SET status = 'processing', attempts = attempts + 1, updated_at = NOW()
          WHERE id = ${id};
        `.catch(() => {});
      }
      await runSingleJob(sql, jobType, payload, deps);
      if (sql && typeof sql.query === 'function' && process.env.DATABASE_URL) {
        await sql`
          UPDATE background_jobs SET status = 'completed', completed_at = NOW(), last_error = NULL, updated_at = NOW()
          WHERE id = ${id};
        `.catch(() => {});
      }
    } catch (err: any) {
      const errMsg = String(err?.message || 'Background job failed').slice(0, 500);
      if (sql && typeof sql.query === 'function' && process.env.DATABASE_URL) {
        await sql`
          UPDATE background_jobs
          SET status = CASE WHEN attempts >= max_attempts THEN 'failed' ELSE 'pending' END,
              last_error = ${errMsg},
              run_after = NOW() + (attempts * INTERVAL '2 minutes'),
              updated_at = NOW()
          WHERE id = ${id};
        `.catch(() => {});
      }
      await recordSystemError(sql, {
        severity: 'warn',
        source: `background_job:${jobType}`,
        message: errMsg,
        context: { jobId: id, orderNumber: payload?.orderNumber || payload?.order?.order_number }
      }).catch(() => {});
    }
  };

  if (deps?.runSyncInTest) {
    await executeAsync();
  } else {
    try {
      waitUntil(executeAsync());
    } catch {
      void executeAsync();
    }
  }

  return { queued: true, id };
}

/**
 * Processes due pending background jobs (called by /api/cron/jobs or manual admin retry).
 */
export async function processDueBackgroundJobs(sql: any, limit = 20, deps?: any) {
  if (!sql || typeof sql.query !== 'function') return { processed: 0, succeeded: 0, skipped: 0, failed: 0 };
  await ensureBackgroundJobsTable(sql);
  const safeLimit = Math.max(1, Math.min(50, Number(limit) || 20));
  const due = await sql`
    UPDATE background_jobs
    SET status = 'processing', attempts = attempts + 1, updated_at = NOW()
    WHERE id IN (
      SELECT id FROM background_jobs
      WHERE status = 'pending' AND run_after <= NOW() AND attempts < max_attempts
      ORDER BY run_after ASC
      LIMIT ${safeLimit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING *;
  `.catch(() => []);

  let succeeded = 0;
  let skipped = 0;
  let failed = 0;
  for (const job of due || []) {
    try {
      const outcome: any = await runSingleJob(sql, job.job_type, job.payload, deps, job);
      if (outcome?.skipped) {
        skipped++;
        await sql`
          UPDATE background_jobs SET status = 'skipped', completed_at = NOW(), last_error = ${String(outcome.reason || 'skipped')}, updated_at = NOW()
          WHERE id = ${job.id};
        `;
      } else {
        succeeded++;
        await sql`
          UPDATE background_jobs SET status = 'completed', completed_at = NOW(), last_error = NULL, updated_at = NOW()
          WHERE id = ${job.id};
        `;
      }
    } catch (err: any) {
      failed++;
      const errMsg = String(err?.message || 'Job failed').slice(0, 500);
      await sql`
        UPDATE background_jobs
        SET status = CASE WHEN attempts >= max_attempts THEN 'failed' ELSE 'pending' END,
            last_error = ${errMsg},
            run_after = NOW() + (attempts * INTERVAL '2 minutes'),
            updated_at = NOW()
        WHERE id = ${job.id};
      `;
    }
  }
  return { processed: (due || []).length, succeeded, skipped, failed };
}
