import { timingSafeEqual } from 'node:crypto';
import { database, currentUser } from '../../lib/session.js';
import { purgeExpiredRateLimits } from '../../lib/rateLimit.js';
import { processDueBackgroundJobs } from '../../server/jobs.js';
import { neonDb } from '../../server/store.js';
import { recordSystemError } from '../../lib/monitoring.js';
import { dispatchWhatsAppViaCrm, resolveCrmConfig } from '../../server/whatsappCrm.js';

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
  const user = deps && 'user' in deps ? deps.user : await currentUser(req, sql).catch(() => null);
  if (!isAuthorizedCron(req, user)) {
    return res.status(401).json({ error: 'Unauthorized cron execution' });
  }

  try {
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

    return res.status(200).json({
      ok: true,
      jobs: jobsRes,
      purgedRateLimits,
      retention: retentionRes,
      openCriticalErrors: Number(criticalErrors?.[0]?.cnt || 0),
      urgentBreaches: urgentBreaches?.length || 0
    });
  } catch (err: any) {
    return res.status(500).json({ error: 'Cron execution failed' });
  }
}
