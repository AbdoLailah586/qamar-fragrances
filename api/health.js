import { neon } from '@neondatabase/serverless';
import { currentUser } from '../lib/session.js';
import { isFullAdmin } from '../lib/access.js';
import { recordSystemError, withSpan } from '../lib/monitoring.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ status: 'error', error: 'Method Not Allowed' });
  const DB_URL = process.env.DATABASE_URL || '';
  if (!DB_URL) return res.status(503).json({ status: 'error', database: 'Unavailable', timestamp: new Date().toISOString() });

  const startedAt = Date.now();
  try {
    return await withSpan('api.health', {}, async () => {
      const sql = neon(DB_URL);
      await sql`SELECT 1;`;
      const dbLatencyMs = Date.now() - startedAt;
      const user = await currentUser(req, sql).catch(() => null);
      if (!user || !isFullAdmin(user)) {
        return res.status(200).json({
          status: 'ok',
          database: 'connected',
          latency_ms: dbLatencyMs,
          timestamp: new Date().toISOString()
        });
      }
      const [prodRes, errRes, jobRes, breachRes] = await Promise.all([
        sql`SELECT COUNT(*)::int AS count FROM products`,
        sql`SELECT COUNT(*)::int AS count FROM system_errors WHERE resolved = false`.catch(() => [{ count: 0 }]),
        sql`SELECT COUNT(*)::int AS count FROM background_jobs WHERE status IN ('pending', 'failed')`.catch(() => [{ count: 0 }]),
        sql`SELECT COUNT(*)::int AS count FROM breach_reports WHERE status IN ('open', 'investigating')`.catch(() => [{ count: 0 }])
      ]);
      return res.status(200).json({
        status: 'ok',
        database: 'connected',
        latency_ms: dbLatencyMs,
        products_count: prodRes[0]?.count ?? 0,
        unresolved_errors: errRes[0]?.count ?? 0,
        pending_jobs: jobRes[0]?.count ?? 0,
        open_breach_reports: breachRes[0]?.count ?? 0,
        timestamp: new Date().toISOString()
      });
    });
  } catch (err) {
    await recordSystemError(null, {
      severity: 'critical',
      source: 'api/health',
      message: err?.message || 'Database health check failed',
      alertAdmin: true,
      alertDedupKey: 'health_db_down'
    }).catch(() => {});
    return res.status(503).json({ status: 'error', error: 'Service temporarily unavailable', timestamp: new Date().toISOString() });
  }
}
