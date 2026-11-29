import { randomBytes, createHash, timingSafeEqual, scryptSync } from 'node:crypto';
import { neon } from '@neondatabase/serverless';
import { publicUser } from './access.js';
import { isTrustedSameOrigin, maskClientIp, parseDeviceLabel } from './security.js';
import { extractClientIp } from './rateLimit.js';

export const SESSION_TTL_DAYS = 7;
export const SESSION_MAX_AGE_SECONDS = SESSION_TTL_DAYS * 24 * 60 * 60;

export const database = () => neon(process.env.DATABASE_URL || '');
const hash = token => createHash('sha256').update(token).digest('hex');

export function sessionToken(req) {
  const cookies = req.headers?.cookie || '';
  return cookies.split(';').map(x => x.trim()).find(x => x.startsWith('qamar_session='))?.slice(14) || '';
}

export function sessionTokenHash(req) {
  const token = sessionToken(req);
  return /^[a-f0-9]{64}$/.test(token) ? hash(token) : '';
}

export async function issueSession(req, res, userId, sql = database(), verified = true) {
  const token = randomBytes(32).toString('hex');
  const ua = String(req?.headers?.['user-agent'] || '').slice(0, 300);
  const deviceLabel = parseDeviceLabel(ua);
  const ipMasked = maskClientIp(extractClientIp(req));
  const tokenHash = hash(token);

  let tokenVersion = 1;
  try {
    const vRows = await sql`SELECT COALESCE(token_version, 1) AS token_version FROM users WHERE id=${userId} LIMIT 1`;
    if (vRows?.[0]?.token_version) tokenVersion = Number(vRows[0].token_version);
  } catch {}

  try {
    await sql`
      INSERT INTO app_sessions (token_hash, user_id, expires_at, two_factor_verified, device_label, user_agent, ip_masked, last_active_at, token_version)
      VALUES (${tokenHash}, ${userId}, NOW() + INTERVAL '7 days', ${verified}, ${deviceLabel}, ${ua}, ${ipMasked}, NOW(), ${tokenVersion})
    `;
  } catch {
    // Fallback for test/pre-migration schemas lacking extra device columns
    await sql`INSERT INTO app_sessions (token_hash,user_id,expires_at,two_factor_verified) VALUES (${tokenHash},${userId},NOW()+INTERVAL '7 days',${verified})`;
  }

  try {
    await sql`UPDATE users SET last_seen_at=NOW() WHERE id=${userId}`;
  } catch {}
  const secure = process.env.NODE_ENV === 'production' || req.headers?.['x-forwarded-proto'] === 'https';
  res.setHeader('Set-Cookie', `qamar_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MAX_AGE_SECONDS}${secure ? '; Secure' : ''}`);
  return tokenHash;
}

export async function currentUser(req, sql = database()) {
  const token = sessionToken(req);
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  const tokenHash = hash(token);
  const rows = await sql`
    SELECT u.*, s.token_version AS session_token_version
    FROM app_sessions s
    JOIN users u ON u.id=s.user_id
    WHERE s.token_hash=${tokenHash} AND s.expires_at>NOW() AND s.two_factor_verified=true
    LIMIT 1
  `;
  const row = rows[0];
  if (!row) return null;

  // Enforce global token_version revocation (password reset / logout all devices)
  if (
    row.token_version !== undefined &&
    row.session_token_version !== undefined &&
    Number(row.session_token_version) !== Number(row.token_version)
  ) {
    return null;
  }

  const lastSeenMs = row.last_seen_at ? new Date(row.last_seen_at).getTime() : 0;
  if (!lastSeenMs || Date.now() - lastSeenMs > 120_000) {
    try {
      await sql`UPDATE users SET last_seen_at=NOW() WHERE id=${row.id}`;
      await sql`UPDATE app_sessions SET last_active_at=NOW() WHERE token_hash=${tokenHash}`.catch(() => {});
      row.last_seen_at = new Date().toISOString();
    } catch {}
  }
  return publicUser(row);
}

export async function pendingSecondFactor(req, sql = database()) {
  const token = sessionToken(req);
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  const rows = await sql`UPDATE app_sessions s SET two_factor_attempts=two_factor_attempts+1 FROM users u WHERE s.token_hash=${hash(token)} AND u.id=s.user_id AND s.two_factor_verified=false AND s.two_factor_attempts<8 AND s.created_at>NOW()-INTERVAL '10 minutes' AND s.expires_at>NOW() RETURNING u.*,s.token_hash`;
  return rows[0] || null;
}

export async function endSession(req, res, sql = database()) {
  const token = sessionToken(req);
  if (/^[a-f0-9]{64}$/.test(token)) await sql`DELETE FROM app_sessions WHERE token_hash=${hash(token)}`;
  const secure = process.env.NODE_ENV === 'production' || req.headers?.['x-forwarded-proto'] === 'https';
  res.setHeader('Set-Cookie', `qamar_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure ? '; Secure' : ''}`);
}

export async function revokeAllUserSessions(userId, sql = database(), { exceptTokenHash = '' } = {}) {
  try {
    await sql`UPDATE users SET token_version = COALESCE(token_version, 1) + 1, updated_at = NOW() WHERE id = ${userId}`;
  } catch {}
  if (exceptTokenHash) {
    await sql`DELETE FROM app_sessions WHERE user_id = ${userId} AND token_hash <> ${exceptTokenHash}`.catch(() => {});
    // Keep current session synced to the new token_version if requested
    await sql`UPDATE app_sessions SET token_version = (SELECT COALESCE(token_version, 1) FROM users WHERE id = ${userId}) WHERE token_hash = ${exceptTokenHash}`.catch(() => {});
  } else {
    await sql`DELETE FROM app_sessions WHERE user_id = ${userId}`.catch(() => {});
  }
}

export async function listUserSessions(req, userId, sql = database()) {
  const curHash = sessionTokenHash(req);
  try {
    const rows = await sql`
      SELECT token_hash, device_label, ip_masked, created_at, last_active_at, expires_at
      FROM app_sessions
      WHERE user_id = ${userId} AND expires_at > NOW() AND two_factor_verified = true
      ORDER BY last_active_at DESC, created_at DESC
      LIMIT 30
    `;
    return (rows || []).map(r => ({
      id: String(r.token_hash || '').slice(0, 12),
      device_label: r.device_label || 'متصفح مسجّل',
      ip_masked: r.ip_masked || '',
      created_at: r.created_at,
      last_active_at: r.last_active_at || r.created_at,
      expires_at: r.expires_at,
      is_current: Boolean(curHash && r.token_hash === curHash)
    }));
  } catch {
    return [];
  }
}

export function sameOrigin(req) {
  return isTrustedSameOrigin(req);
}

export function passwordHash(value) {
  const salt = randomBytes(16).toString('hex');
  return `scrypt$${salt}$${scryptSync(value, salt, 64).toString('hex')}`;
}

export function passwordMatches(password, saved) {
  if (typeof password !== 'string' || !password || typeof saved !== 'string' || !saved) return false;
  if (!saved.startsWith('scrypt$')) return false;
  const [, salt, digest] = saved.split('$');
  if (!salt || !/^[a-f0-9]{128}$/.test(digest || '')) return false;
  const a = scryptSync(password, salt, 64), b = Buffer.from(digest, 'hex');
  return timingSafeEqual(a, b);
}
