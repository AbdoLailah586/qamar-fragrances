import { timingSafeEqual } from 'node:crypto';
import { database, currentUser } from '../../lib/session.js';
import { purgeExpiredRateLimits } from '../../lib/rateLimit.js';
import { processDueBackgroundJobs } from '../../server/jobs.js';
import { neonDb } from '../../server/store.js';
import { recordSystemError } from '../../lib/monitoring.js';
import { dispatchWhatsAppViaCrm, resolveCrmConfig } from '../../server/whatsappCrm.js';
import { monitorNeonLimits, runScheduledBackupIfDue } from '../../lib/neonOps.js';

function isAuthorizedCron(req: any, user: any): boolean {
  const cronSecret = String(process.env.CRON_SECRET || '').trim();
  const auth = String(req?.headers?.authorization || '').trim();
  if (cronSecret && auth.startsWith('Bearer ')) {
    const supplied = auth.slice(7).trim();
    const a = Buffer.from(cronSecret);
    const b = Buffer.from(supplied);
    if (a.length === b.length && timingSafeEqual(a, b)) return true;
  }
  if (user && (user.role === 'admin' || (Array.isArray(user.admin_permissions) && user.admin_permissions.includes('security')))) {
    return true;
  }
  return false;
}

export default async function handler(req: any, res: any, deps?: any) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const sql = deps?.sql || database();
  const bearerAuthorized = isAuthorizedCron(req, null);
  const user = bearerAuthorized
    ? null
    : (deps && 'user' in deps ? deps.user : await currentUser(req, sql).catch(() => null));
  if (!bearerAuthorized && !isAuthorizedCron(req, user)) {
    return res.status(401).json({ error: 'Unauthorized cron execution' });
  }

  try {
    const reqUrl = new URL(String(req?.url || '/api/cron/jobs'), 'http://localhost');
    const skipOps = deps?.skipOps === true || reqUrl.searchParams.get('skipOps') === '1';
    const skipMonitor = skipOps || reqUrl.searchParams.get('skipMonitor') === '1';
    const skipBackup = skipOps || reqUrl.searchParams.get('skipBackup') === '1';
    const forceMonitor = reqUrl.searchParams.get('monitor') === 'force';
    const forceBackup = reqUrl.searchParams.get('backup') === 'force';

    const jobsRes = await processDueBackgroundJobs(sql, 30, deps);
    const purgedRateLimits = await purgeExpiredRateLimits(sql);
    const retentionRes = await neonDb.runRetentionCleanup();

    // Check critical open errors or near-deadline breach reports
    const criticalErrors = await sql`
      SELECT COUNT(*)::int AS cnt
      FROM system_errors
      WHERE resolved = false AND severity IN ('critical', 'security') AND created_at > NOW() - INTERVAL '24 hours';
    `.catch(() => [{ cnt: 0 }]);

    const urgentBreaches = await sql`
      SELECT id, deadline_at
      FROM breach_reports
      WHERE status = 'open' AND deadline_at < NOW() + INTERVAL '12 hours';
    `.catch(() => []);

    if ((urgentBreaches?.length || 0) > 0) {
      const settings = (await neonDb.getStoreSettings()) || {};
      const crm = resolveCrmConfig(settings);
      const alertText = `🚨 تذكير مهلة 48 ساعة: يوجد ${urgentBreaches.length} بلاغ حادث أمني مفتوح اقترب موعده النهائي. راجع لوحة الأمان فوراً.`;
      await recordSystemError(sql, {
        severity: 'security',
        source: 'cron/jobs:breach_sla',
        message: alertText,
        alertAdmin: true,
        alertDedupKey: 'breach_sla_daily',
        settings
      }).catch(() => {});
      if (crm.configured && crm.adminAlertRecipients[0]) {
        await dispatchWhatsAppViaCrm(sql, {
          recipient: crm.adminAlertRecipients[0],
          text: alertText,
          type: 'custom',
          settings
        }).catch(() => {});
      }
    }

    // Neon Free Tier 80% Usage Monitor + Scheduled DB Backup to Google Drive + WhatsApp CRM
    let neonMonitor: any = { skipped: true, reason: 'skipped' };
    if (!skipMonitor) {
      const runMonitor = deps?.monitorNeonLimits || monitorNeonLimits;
      try {
        neonMonitor = await runMonitor({
          sql,
          env: process.env,
          fetchFn: deps?.fetchFn,
          allowLocalFiles: false,
          writeLocalFile: false,
          throwOnMissingKey: false,
          forceAlert: forceMonitor
        });
        if (neonMonitor?.alertTriggered && !neonMonitor?.whatsappSent) {
          await recordSystemError(sql, {
            severity: 'warn',
            source: 'cron/jobs:neon_monitor_whatsapp',
            message: neonMonitor.whatsappError || 'Failed to send Neon 80% alert via WhatsApp CRM',
            context: { projectId: neonMonitor.projectId, metrics: neonMonitor.metrics },
            alertAdmin: true,
            alertDedupKey: 'neon_monitor_whatsapp_fail'
          }).catch(() => {});
        }
      } catch (monErr: any) {
        neonMonitor = { error: String(monErr?.message || 'Neon monitor failed') };
        await recordSystemError(sql, {
          severity: 'warn',
          source: 'cron/jobs:neon_monitor',
          message: neonMonitor.error,
          alertAdmin: true,
          alertDedupKey: 'neon_monitor_fail'
        }).catch(() => {});
      }
    }

    let neonBackup: any = { skipped: true, reason: 'skipped' };
    if (!skipBackup) {
      const runScheduled = deps?.runScheduledBackupIfDue || runScheduledBackupIfDue;
      try {
        neonBackup = await runScheduled({
          sql,
          env: process.env,
          fetchFn: deps?.fetchFn,
          allowLocalFiles: false,
          writeLocalFile: false,
          throwOnMissingConfig: false,
          force: forceBackup,
          alreadyBackedUp: Boolean(neonMonitor?.triggeredBackup),
          source: 'vercel_cron'
        });
        if (neonBackup?.ran && (neonBackup?.driveError || !neonBackup?.whatsappResult?.sent)) {
          await recordSystemError(sql, {
            severity: 'warn',
            source: 'cron/jobs:neon_backup',
            message:
              neonBackup.driveError ||
              neonBackup.whatsappResult?.reason ||
              'Scheduled backup completed with delivery warnings',
            context: {
              zipFileName: neonBackup.zipFileName,
              driveUploaded: Boolean(neonBackup.driveFile?.id),
              whatsappSent: Boolean(neonBackup.whatsappResult?.sent)
            },
            alertAdmin: true,
            alertDedupKey: 'neon_backup_warn'
          }).catch(() => {});
        }
      } catch (bakErr: any) {
        neonBackup = { error: String(bakErr?.message || 'Neon backup failed') };
        await recordSystemError(sql, {
          severity: 'error',
          source: 'cron/jobs:neon_backup',
          message: neonBackup.error,
          alertAdmin: true,
          alertDedupKey: 'neon_backup_fail'
        }).catch(() => {});
      }
    }

    return res.status(200).json({
      ok: true,
      jobs: jobsRes,
      purgedRateLimits,
      retention: retentionRes,
      openCriticalErrors: Number(criticalErrors?.[0]?.cnt || 0),
      urgentBreaches: urgentBreaches?.length || 0,
      neonMonitor,
      neonBackup: neonBackup?.ran
        ? {
            ran: true,
            zipFileName: neonBackup.zipFileName,
            sizeKb: neonBackup.sizeKb,
            totalRows: neonBackup.manifest?.totalRows ?? 0,
            driveUploaded: Boolean(neonBackup.driveFile?.id),
            driveLink: neonBackup.driveFile?.webViewLink || null,
            driveError: neonBackup.driveError || null,
            whatsappSent: Boolean(neonBackup.whatsappResult?.sent),
            whatsappError: neonBackup.whatsappResult?.sent ? null : neonBackup.whatsappResult?.reason || null
          }
        : neonBackup
    });
  } catch (err: any) {
    return res.status(500).json({ error: 'Cron execution failed' });
  }
}
