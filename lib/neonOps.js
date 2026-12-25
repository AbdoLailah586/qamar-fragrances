import { readFileSync, mkdirSync, writeFileSync, readdirSync, unlinkSync, existsSync, statSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { neon } from '@neondatabase/serverless';
import { zipSync, strToU8 } from 'fflate';

export const NEON_EGRESS_LIMIT_BYTES = 5 * 1024 * 1024 * 1024; // 5 GiB Free Tier
export const NEON_COMPUTE_LIMIT_HOURS = 100; // 100 CU-hours Free Tier
export const NEON_DEFAULT_STORAGE_LIMIT_BYTES = 512 * 1024 * 1024; // 512 MiB fallback
export const DEFAULT_BACKUP_FOLDER = 'QAMAR_Backups';
export const DEFAULT_BACKUP_INTERVAL_DAYS = 3;
export const DEFAULT_NEON_THRESHOLD_PCT = 80;

const OPS_STATE_TABLE = 'system_ops_state';
const BACKUP_STATE_KEY = 'neon_backup_state';
const MONITOR_STATE_KEY = 'neon_alert_state';

/**
 * Loads key=value pairs from a local .env file without overriding existing environment variables.
 */
export function loadProjectEnv(cwd = process.cwd(), env = process.env) {
  const envPath = resolve(cwd, '.env');
  if (!existsSync(envPath)) return;
  const raw = readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if ((val.startsWith("'") && val.endsWith("'")) || (val.startsWith('"') && val.endsWith('"'))) {
      val = val.slice(1, -1);
    }
    if (!env[key]) {
      env[key] = val;
    }
  }
}

/**
 * Parses a JSON environment variable, safely unwrapping single quotes or double-encoded strings
 * that frequently happen when copying values from .env into hosting dashboards like Vercel.
 */
export function parseJsonEnv(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'object') return raw;
  let text = String(raw).trim();
  if (!text) return null;

  if ((text.startsWith("'") && text.endsWith("'")) || (text.startsWith('`') && text.endsWith('`'))) {
    text = text.slice(1, -1).trim();
  }
  const parsed = JSON.parse(text);
  if (typeof parsed === 'string') {
    const inner = parsed.trim();
    if (inner.startsWith('{') || inner.startsWith('[')) {
      return JSON.parse(inner);
    }
  }
  return parsed;
}

/**
 * Normalizes comma/semicolon/newline-separated Egyptian/international WhatsApp numbers.
 */
export function normalizeWhatsAppRecipients(raw) {
  const parts = Array.isArray(raw) ? raw : String(raw || '').split(/[,;\n\r]+/);
  const out = [];
  const seen = new Set();
  for (const part of parts) {
    let digits = String(part || '').replace(/\D/g, '');
    if (digits.startsWith('00')) digits = digits.slice(2);
    if (/^01[0-9]{9}$/.test(digits)) digits = `2${digits}`;
    if (digits.length >= 10 && !seen.has(digits)) {
      seen.add(digits);
      out.push(digits);
    }
  }
  return out;
}

function isServerlessEnv(env = process.env) {
  return Boolean(env.VERCEL || env.AWS_LAMBDA_FUNCTION_NAME || env.NETLIFY);
}

function isQueryableSql(sql) {
  return Boolean(sql && typeof sql.query === 'function');
}

function sqlLiteral(value, dataType = '', udtName = '') {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'NULL';
  if (value instanceof Date) return `'${value.toISOString().replace(/'/g, "''")}'::timestamptz`;
  if (Buffer.isBuffer(value)) return `decode('${value.toString('hex')}', 'hex')`;
  if (Array.isArray(value)) {
    if (dataType === 'ARRAY') {
      const elemType = String(udtName || '_text').replace(/^_/, '') || 'text';
      if (value.length === 0) return `ARRAY[]::${elemType}[]`;
      return `ARRAY[${value.map(v => sqlLiteral(v)).join(', ')}]::${elemType}[]`;
    }
    const jsonArr = JSON.stringify(value).replace(/'/g, "''");
    return `'${jsonArr}'::jsonb`;
  }
  if (typeof value === 'object') {
    const json = JSON.stringify(value).replace(/'/g, "''");
    return `'${json}'::jsonb`;
  }
  const str = String(value).replace(/'/g, "''");
  if (dataType === 'jsonb' || dataType === 'json') {
    return `'${str}'::jsonb`;
  }
  return `'${str}'`;
}

function buildColumnDef(col) {
  const name = `"${String(col.column_name).replace(/"/g, '""')}"`;
  const arrayFallback =
    col.data_type === 'ARRAY' && col.udt_name
      ? `${String(col.udt_name).replace(/^_/, '')}[]`
      : col.data_type;
  const type = col.exact_type || (col.data_type === 'USER-DEFINED' ? col.udt_name : arrayFallback);
  const nullable = col.is_nullable === 'NO' ? ' NOT NULL' : '';
  const def = col.column_default ? ` DEFAULT ${col.column_default}` : '';
  return `  ${name} ${type}${nullable}${def}`;
}

/**
 * Ensures the lightweight ops key-value table exists in PostgreSQL.
 */
export async function ensureOpsStateTable(sql) {
  if (!isQueryableSql(sql)) return false;
  try {
    await sql.query(`
      CREATE TABLE IF NOT EXISTS ${OPS_STATE_TABLE} (
        key VARCHAR(120) PRIMARY KEY,
        value JSONB NOT NULL DEFAULT '{}'::jsonb,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    return true;
  } catch {
    return false;
  }
}

export async function readOpsState(sql, key) {
  if (!isQueryableSql(sql)) return null;
  try {
    const ok = await ensureOpsStateTable(sql);
    if (!ok) return null;
    const rows = await sql.query(`SELECT value FROM ${OPS_STATE_TABLE} WHERE key = $1 LIMIT 1;`, [key]);
    const val = rows?.[0]?.value;
    return val && typeof val === 'object' ? val : null;
  } catch {
    return null;
  }
}

export async function writeOpsState(sql, key, value) {
  if (!isQueryableSql(sql)) return false;
  try {
    const ok = await ensureOpsStateTable(sql);
    if (!ok) return false;
    await sql.query(
      `
      INSERT INTO ${OPS_STATE_TABLE} (key, value, updated_at)
      VALUES ($1, $2::jsonb, NOW())
      ON CONFLICT (key) DO UPDATE
      SET value = EXCLUDED.value, updated_at = NOW();
    `,
      [key, JSON.stringify(value || {})]
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Sends a WhatsApp alert via the configured WhatsApp Pro CRM server (/api/auth/login + /api/send).
 */
export async function sendWhatsAppCrmAlert(message, opts = {}) {
  const env = opts.env || process.env;
  const fetchFn = opts.fetchFn || fetch;
  const rawBaseUrl = String(env.WHATSAPP_CRM_URL || env.WHATSAPP_PRO_URL || '').trim().replace(/\/+$/, '');
  const baseUrl = rawBaseUrl && !/^https?:\/\//i.test(rawBaseUrl) ? `https://${rawBaseUrl}` : rawBaseUrl;
  const email = String(env.WHATSAPP_CRM_EMAIL || env.WHATSAPP_PRO_EMAIL || '').trim();
  const password = String(env.WHATSAPP_CRM_PASSWORD || env.WHATSAPP_PRO_PASSWORD || '').trim();
  const recipients = normalizeWhatsAppRecipients(
    opts.to || env.ADMIN_ALERT_WHATSAPP || env.ADMIN_WHATSAPP_TO || env.WHATSAPP_CRM_TO || env.WHATSAPP_PRO_TO || ''
  );

  if (!baseUrl || !email || !password || recipients.length === 0) {
    return { sent: false, reason: 'WhatsApp CRM env vars missing' };
  }

  let token = '';
  let lastReason = 'WhatsApp CRM network error';
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const loginRes = await fetchFn(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
        signal: AbortSignal.timeout(15000)
      });
      const loginJson = await loginRes.json().catch(() => ({}));
      token = loginJson?.token || loginJson?.accessToken || loginJson?.data?.token || '';
      if (loginRes.ok && token) break;
      token = '';
      lastReason = `CRM auth failed (${loginRes.status})`;
      if (loginRes.status >= 400 && loginRes.status < 500) {
        return { sent: false, status: loginRes.status, reason: lastReason };
      }
    } catch (err) {
      lastReason = err?.message || 'WhatsApp CRM login error';
    }
  }

  if (!token) {
    return { sent: false, reason: lastReason };
  }

  let sentCount = 0;
  let lastStatus = null;
  for (const to of recipients) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const sendRes = await fetchFn(`${baseUrl}/api/send`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ to, text: message }),
          signal: AbortSignal.timeout(15000)
        });
        lastStatus = sendRes.status;
        if (sendRes.ok) {
          sentCount += 1;
          break;
        }
        const errText = await sendRes.text().catch(() => '');
        lastReason = `CRM send failed (${sendRes.status})${errText ? `: ${errText.slice(0, 120)}` : ''}`;
        if (sendRes.status >= 400 && sendRes.status < 500) break;
      } catch (err) {
        lastReason = err?.message || 'WhatsApp CRM network error';
      }
    }
  }

  if (sentCount > 0) {
    return { sent: true, status: lastStatus || 200, sentCount, recipients };
  }
  return { sent: false, status: lastStatus, reason: lastReason };
}

/**
 * Exchanges Google Drive OAuth refresh token for a fresh short-lived access token.
 */
export async function getGoogleDriveAccessToken(opts = {}) {
  const env = opts.env || process.env;
  const fetchFn = opts.fetchFn || fetch;
  const cwd = opts.cwd || process.cwd();
  const allowLocalFiles = opts.allowLocalFiles ?? !isServerlessEnv(env);

  let clientId = String(env.GOOGLE_DRIVE_CLIENT_ID || '').trim();
  let clientSecret = String(env.GOOGLE_DRIVE_CLIENT_SECRET || '').trim();
  let refreshToken = String(env.GOOGLE_DRIVE_REFRESH_TOKEN || '').trim();

  let credsRaw = env.GOOGLE_DRIVE_CREDENTIALS_JSON || '';
  if (!credsRaw && allowLocalFiles && existsSync(resolve(cwd, 'oauth-credentials.json'))) {
    credsRaw = readFileSync(resolve(cwd, 'oauth-credentials.json'), 'utf8');
  }
  let tokenRaw = env.GOOGLE_DRIVE_TOKEN_JSON || '';
  if (!tokenRaw && allowLocalFiles && existsSync(resolve(cwd, 'data/google_drive_token.json'))) {
    tokenRaw = readFileSync(resolve(cwd, 'data/google_drive_token.json'), 'utf8');
  }

  if (credsRaw) {
    const credsJson = parseJsonEnv(credsRaw);
    const client = credsJson?.installed || credsJson?.web || credsJson;
    clientId = clientId || String(client?.client_id || '').trim();
    clientSecret = clientSecret || String(client?.client_secret || '').trim();
  }
  if (tokenRaw) {
    const tokenJson = parseJsonEnv(tokenRaw);
    refreshToken = refreshToken || String(tokenJson?.refresh_token || '').trim();
  }

  if (!clientId || !clientSecret || !refreshToken) {
    return null;
  }

  const params = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token'
  });
  const res = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
    signal: AbortSignal.timeout(12000)
  });
  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    const detail = errJson?.error_description || errJson?.error || '';
    throw new Error(`Google OAuth refresh failed: ${res.status}${detail ? ` (${detail})` : ''}`);
  }
  const data = await res.json();
  return data.access_token || null;
}

export async function ensureDriveFolder(accessToken, folderName, fetchFn = fetch) {
  const escaped = String(folderName || DEFAULT_BACKUP_FOLDER).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const q = encodeURIComponent(
    `name='${escaped}' and mimeType='application/vnd.google-apps.folder' and trashed=false`
  );
  const searchRes = await fetchFn(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(12000)
  });
  if (!searchRes.ok) {
    throw new Error(`Google Drive search failed: ${searchRes.status}`);
  }
  const found = await searchRes.json();
  if (found?.files?.[0]?.id) {
    return found.files[0].id;
  }
  const createRes = await fetchFn('https://www.googleapis.com/drive/v3/files?fields=id,name', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      name: folderName || DEFAULT_BACKUP_FOLDER,
      mimeType: 'application/vnd.google-apps.folder'
    }),
    signal: AbortSignal.timeout(12000)
  });
  if (!createRes.ok) {
    throw new Error(`Google Drive folder creation failed: ${createRes.status}`);
  }
  const created = await createRes.json();
  return created.id;
}

export async function uploadZipToGoogleDrive(accessToken, folderId, fileName, zipBuffer, fetchFn = fetch) {
  const boundary = `----qamarDriveBoundary${Date.now().toString(16)}`;
  const metadata = JSON.stringify({
    name: fileName,
    parents: folderId ? [folderId] : undefined
  });
  const part1 = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: application/zip\r\n\r\n`,
    'utf8'
  );
  const part2 = Buffer.from(`\r\n--${boundary}--`, 'utf8');
  const body = Buffer.concat([part1, Buffer.from(zipBuffer), part2]);

  const uploadRes = await fetchFn(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink,size',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
        'Content-Length': String(body.length)
      },
      body,
      signal: AbortSignal.timeout(45000)
    }
  );
  if (!uploadRes.ok) {
    const errText = await uploadRes.text().catch(() => '');
    throw new Error(`Google Drive upload failed (${uploadRes.status}): ${errText.slice(0, 180)}`);
  }
  return uploadRes.json();
}

/**
 * Exports all public Neon PostgreSQL tables into a compressed ZIP (DDL + inserts + JSON + migrations),
 * uploads to Google Drive, persists last-backup metadata in PostgreSQL, and notifies WhatsApp CRM.
 */
export async function runNeonBackup(options = {}) {
  const env = options.env || process.env;
  const cwd = options.cwd || process.cwd();
  const fetchFn = options.fetchFn || fetch;
  const allowLocalFiles = options.allowLocalFiles ?? !isServerlessEnv(env);
  const writeLocalFile = options.writeLocalFile ?? allowLocalFiles;
  const notifyWhatsApp = options.notifyWhatsApp !== false;

  if (allowLocalFiles && !options.env) {
    loadProjectEnv(cwd, env);
  }

  let sql = options.sql;
  if (!isQueryableSql(sql)) {
    const dbUrl = String(env.DATABASE_URL || '').trim();
    if (!dbUrl) {
      throw new Error('DATABASE_URL is required to run backup.');
    }
    sql = neon(dbUrl);
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const tablesRows = await sql.query(`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    ORDER BY table_name ASC;
  `);
  const tableNames = (tablesRows || []).map(r => r.table_name);

  let allColsRows = [];
  if (tableNames.length > 0) {
    try {
      allColsRows = await sql.query(`
        SELECT
          c.table_name,
          c.column_name,
          c.data_type,
          c.udt_name,
          c.is_nullable,
          c.column_default,
          pg_catalog.format_type(a.atttypid, a.atttypmod) AS exact_type
        FROM information_schema.columns c
        LEFT JOIN pg_catalog.pg_namespace n ON n.nspname = c.table_schema
        LEFT JOIN pg_catalog.pg_class cls ON cls.relnamespace = n.oid AND cls.relname = c.table_name
        LEFT JOIN pg_catalog.pg_attribute a ON a.attrelid = cls.oid AND a.attname = c.column_name AND a.attnum > 0 AND NOT a.attisdropped
        WHERE c.table_schema = 'public'
        ORDER BY c.table_name ASC, c.ordinal_position ASC;
      `);
    } catch {
      allColsRows = await sql.query(`
        SELECT table_name, column_name, data_type, udt_name, is_nullable, column_default
        FROM information_schema.columns
        WHERE table_schema = 'public'
        ORDER BY table_name ASC, ordinal_position ASC;
      `);
    }
  }

  const colsByTable = new Map();
  for (const col of allColsRows || []) {
    if (!colsByTable.has(col.table_name)) colsByTable.set(col.table_name, []);
    colsByTable.get(col.table_name).push(col);
  }

  // Fetch all table rows in bounded parallel batches for fast serverless execution
  const rowsByTable = new Map();
  const CONCURRENCY = 6;
  for (let i = 0; i < tableNames.length; i += CONCURRENCY) {
    const chunk = tableNames.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      chunk.map(async tbl => {
        const rows = await sql.query(`SELECT * FROM "${tbl.replace(/"/g, '""')}";`);
        return [tbl, rows || []];
      })
    );
    for (const [tbl, rows] of results) {
      rowsByTable.set(tbl, rows);
    }
  }

  const sqlChunks = [
    `-- Qamar Fragrances Neon PostgreSQL Backup`,
    `-- Generated At: ${new Date().toISOString()}`,
    `BEGIN;\n`
  ];
  const zipFiles = {};
  const rowCounts = {};

  for (const tbl of tableNames) {
    const cols = colsByTable.get(tbl) || [];
    const dataRows = rowsByTable.get(tbl) || [];
    rowCounts[tbl] = dataRows.length;

    const colDefs = cols.map(buildColumnDef).join(',\n');
    sqlChunks.push(`CREATE TABLE IF NOT EXISTS "${tbl}" (\n${colDefs}\n);\n`);

    if (dataRows.length > 0) {
      const colMetaMap = new Map(cols.map(c => [c.column_name, c]));
      const colNames = cols.map(c => `"${c.column_name}"`).join(', ');
      const batchSize = 100;
      for (let i = 0; i < dataRows.length; i += batchSize) {
        const batch = dataRows.slice(i, i + batchSize);
        const valuesSql = batch
          .map(row => {
            const vals = cols.map(c => {
              const meta = colMetaMap.get(c.column_name);
              return sqlLiteral(row[c.column_name], meta?.data_type, meta?.udt_name);
            });
            return `(${vals.join(', ')})`;
          })
          .join(',\n');
        sqlChunks.push(`INSERT INTO "${tbl}" (${colNames}) VALUES\n${valuesSql}\nON CONFLICT DO NOTHING;\n`);
      }
    }

    zipFiles[`tables/${tbl}.json`] = strToU8(
      dataRows.length > 200 ? JSON.stringify(dataRows) : JSON.stringify(dataRows, null, 2)
    );
  }

  sqlChunks.push('\nCOMMIT;\n');
  const manifest = {
    project: 'qamar-fragrances',
    createdAt: new Date().toISOString(),
    tableCount: tableNames.length,
    totalRows: Object.values(rowCounts).reduce((a, b) => a + b, 0),
    rowCounts
  };

  if (options.includeMigrations !== false) {
    const migrationsDir = resolve(cwd, 'migrations');
    if (existsSync(migrationsDir)) {
      for (const name of readdirSync(migrationsDir).sort()) {
        if (!name.endsWith('.sql')) continue;
        zipFiles[`migrations/${name}`] = strToU8(readFileSync(join(migrationsDir, name), 'utf8'));
      }
    }
  }

  zipFiles['backup.sql'] = strToU8(sqlChunks.join('\n'));
  zipFiles['manifest.json'] = strToU8(JSON.stringify(manifest, null, 2));

  const zipped = zipSync(zipFiles, { level: 9 });
  const zipFileName = `qamar_neon_backup_${timestamp}.zip`;
  let zipPath = null;

  if (writeLocalFile) {
    const backupsDir = resolve(cwd, 'backups');
    mkdirSync(backupsDir, { recursive: true });
    zipPath = join(backupsDir, zipFileName);
    writeFileSync(zipPath, zipped);

    const cutoffMs = Date.now() - 30 * 24 * 60 * 60 * 1000;
    for (const name of readdirSync(backupsDir)) {
      if (!name.endsWith('.zip')) continue;
      const p = join(backupsDir, name);
      try {
        if (statSync(p).mtimeMs < cutoffMs) unlinkSync(p);
      } catch {}
    }
  }

  let driveFile = null;
  let driveError = '';
  let driveConfigured = false;
  try {
    const accessToken = await getGoogleDriveAccessToken({ env, fetchFn, cwd, allowLocalFiles });
    if (accessToken) {
      driveConfigured = true;
      const folderName = String(env.GOOGLE_DRIVE_BACKUP_FOLDER || DEFAULT_BACKUP_FOLDER).trim() || DEFAULT_BACKUP_FOLDER;
      const folderId = await ensureDriveFolder(accessToken, folderName, fetchFn);
      driveFile = await uploadZipToGoogleDrive(accessToken, folderId, zipFileName, zipped, fetchFn);
    } else {
      driveError = 'Google Drive OAuth env/token not configured';
    }
  } catch (err) {
    driveConfigured = true;
    driveError = err?.message || 'Google Drive upload failed';
  }

  const sizeKb = Number((zipped.byteLength / 1024).toFixed(1));
  let whatsappResult = null;
  if (notifyWhatsApp) {
    const ghRunUrl =
      env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY && env.GITHUB_RUN_ID
        ? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`
        : '';
    const lines = [
      driveError
        ? `⚠️ *نسخة احتياطية لقاعدة بيانات قمر للعطور (تعذر الرفع إلى Drive)*`
        : `💾 *نسخة احتياطية ناجحة لقاعدة بيانات قمر للعطور*`,
      `• الجداول: ${manifest.tableCount} | إجمالي الصفوف: ${manifest.totalRows}`,
      `• المنتجات: ${rowCounts.products ?? 0} | الطلبات: ${rowCounts.orders ?? 0} | العملاء: ${rowCounts.users ?? 0}`,
      `• الحجم المضغوط: ${sizeKb} KB`,
      driveFile?.webViewLink ? `• رابط Google Drive: ${driveFile.webViewLink}` : `• ملاحظة Drive: ${driveError || 'محلي فقط'}`,
      ghRunUrl ? `• نسخة GitHub Actions: ${ghRunUrl}` : ''
    ].filter(Boolean);
    whatsappResult = await sendWhatsAppCrmAlert(lines.join('\n'), { env, fetchFn });
  }

  const completedCleanly = Boolean(driveFile?.id) && (!notifyWhatsApp || Boolean(whatsappResult?.sent));
  if (completedCleanly || (!driveConfigured && !notifyWhatsApp)) {
    await writeOpsState(sql, BACKUP_STATE_KEY, {
      lastBackupAt: new Date().toISOString(),
      lastBackupFileName: zipFileName,
      lastDriveFileId: driveFile?.id || null,
      lastDriveLink: driveFile?.webViewLink || null,
      lastTotalRows: manifest.totalRows,
      lastSizeKb: sizeKb,
      lastSource: options.source || (isServerlessEnv(env) ? 'vercel_cron' : 'cli')
    });
  }

  return {
    success: true,
    zipPath,
    zipFileName,
    sizeKb,
    manifest,
    driveConfigured,
    driveFile,
    driveError: driveError || null,
    whatsappResult
  };
}

/**
 * Runs scheduled Neon backup if enough time has elapsed since last successful backup in DB.
 */
export async function runScheduledBackupIfDue(options = {}) {
  const env = options.env || process.env;
  const sql = options.sql;
  const force = Boolean(options.force);
  const throwOnMissingConfig = Boolean(options.throwOnMissingConfig);

  if (!isQueryableSql(sql) && !String(env.DATABASE_URL || '').trim()) {
    if (throwOnMissingConfig) throw new Error('DATABASE_URL is missing in environment');
    return { ran: false, skipped: true, reason: 'DATABASE_URL not configured' };
  }

  if (options.alreadyBackedUp && !force) {
    return { ran: false, skipped: true, reason: 'already_backed_up_in_run' };
  }

  const intervalDays = Math.max(1, Number(env.BACKUP_INTERVAL_DAYS || options.intervalDays || DEFAULT_BACKUP_INTERVAL_DAYS) || DEFAULT_BACKUP_INTERVAL_DAYS);
  const activeSql = isQueryableSql(sql) ? sql : neon(String(env.DATABASE_URL).trim());
  const state = await readOpsState(activeSql, BACKUP_STATE_KEY);
  const lastMs = state?.lastBackupAt ? Date.parse(state.lastBackupAt) : 0;
  // 2-hour grace window prevents daily cron timing jitter from skipping an entire cycle.
  const thresholdMs = Math.max(1, intervalDays * 24 - 2) * 60 * 60 * 1000;
  const isDue = force || !lastMs || Number.isNaN(lastMs) || Date.now() - lastMs >= thresholdMs;

  if (!isDue) {
    return {
      ran: false,
      skipped: true,
      reason: 'not_due',
      intervalDays,
      lastBackupAt: state.lastBackupAt
    };
  }

  const res = await runNeonBackup({ ...options, sql: activeSql });
  return { ran: true, intervalDays, ...res };
}

function getTier(pct, thresholdPct = DEFAULT_NEON_THRESHOLD_PCT) {
  if (pct >= 100) return 100;
  if (pct >= 95) return 95;
  if (pct >= 90) return 90;
  if (pct >= 85) return 85;
  if (pct >= 80) return 80;
  if (pct >= thresholdPct) return Math.floor(pct);
  return 0;
}

/**
 * Resolves NEON_PROJECT_ID, supporting both org/personal API keys and project-scoped keys.
 */
export async function resolveNeonProjectId(apiKey, explicitProjectId = '', fetchFn = fetch) {
  const cleanId = String(explicitProjectId || '').trim();
  if (cleanId) return { projectId: cleanId, project: null };

  const headers = {
    Authorization: `Bearer ${apiKey}`,
    Accept: 'application/json'
  };
  const listRes = await fetchFn('https://console.neon.tech/api/v2/projects', {
    headers,
    signal: AbortSignal.timeout(12000)
  });
  const listText = await listRes.text();
  let listJson = {};
  try {
    listJson = JSON.parse(listText);
  } catch {}

  if (!listRes.ok) {
    const scopedMatch = String(listJson?.message || listText).match(/subject_project_id:"([^"]+)"/i);
    if (scopedMatch?.[1]) {
      return { projectId: scopedMatch[1], project: null };
    }
    throw new Error(`Neon API projects list failed (${listRes.status}): ${listJson?.message || listText.slice(0, 160)}`);
  }

  const projects = listJson.projects || [];
  const preferred =
    projects.find(p => /qamar|qamer/i.test(String(p.name || ''))) || projects[0];
  if (!preferred?.id) {
    throw new Error('Could not determine NEON_PROJECT_ID');
  }
  return { projectId: preferred.id, project: preferred };
}

/**
 * Queries Neon API usage metrics (Egress, Compute, Storage), sends WhatsApp alerts at >=80%,
 * and triggers an immediate Google Drive backup before limits are exhausted.
 */
export async function monitorNeonLimits(options = {}) {
  const env = options.env || process.env;
  const cwd = options.cwd || process.cwd();
  const fetchFn = options.fetchFn || fetch;
  const allowLocalFiles = options.allowLocalFiles ?? !isServerlessEnv(env);
  const throwOnMissingKey = options.throwOnMissingKey !== false;

  if (allowLocalFiles && !options.env) {
    loadProjectEnv(cwd, env);
  }

  const apiKey = String(env.NEON_API_KEY || '').trim();
  if (!apiKey) {
    if (throwOnMissingKey) {
      throw new Error('NEON_API_KEY is missing in environment');
    }
    return { skipped: true, reason: 'NEON_API_KEY not configured' };
  }

  const thresholdPct = Math.max(50, Math.min(99, Number(env.NEON_ALERT_THRESHOLD_PCT || DEFAULT_NEON_THRESHOLD_PCT) || DEFAULT_NEON_THRESHOLD_PCT));
  const headers = {
    Authorization: `Bearer ${apiKey}`,
    Accept: 'application/json'
  };

  const resolved = await resolveNeonProjectId(apiKey, env.NEON_PROJECT_ID, fetchFn);
  const projectId = resolved.projectId;
  let project = resolved.project;

  const projRes = await fetchFn(`https://console.neon.tech/api/v2/projects/${projectId}`, {
    headers,
    signal: AbortSignal.timeout(12000)
  });
  const projJson = await projRes.json().catch(() => ({}));
  if (!projRes.ok || !projJson?.project) {
    throw new Error(
      `Neon API project check failed (${projRes.status}) for ${projectId}: ${projJson?.message || 'Unknown error'}`
    );
  }
  project = projJson.project;

  const branchesRes = await fetchFn(`https://console.neon.tech/api/v2/projects/${projectId}/branches`, {
    headers,
    signal: AbortSignal.timeout(12000)
  });
  const branchesJson = branchesRes.ok ? await branchesRes.json().catch(() => ({ branches: [] })) : { branches: [] };
  const primaryBranch =
    (branchesJson.branches || []).find(b => b.primary || b.default) || branchesJson.branches?.[0];

  const egressBytes = Number(project?.data_transfer_bytes || 0);
  const computeSeconds = Number(project?.compute_time_seconds || 0);
  const storageBytes = Number(primaryBranch?.logical_size || project?.synthetic_storage_size || 0);
  const storageLimitBytes = Number(project?.branch_logical_size_limit_bytes || NEON_DEFAULT_STORAGE_LIMIT_BYTES);

  const egressPct = (egressBytes / NEON_EGRESS_LIMIT_BYTES) * 100;
  const computePct = (computeSeconds / 3600 / NEON_COMPUTE_LIMIT_HOURS) * 100;
  const storagePct = (storageBytes / storageLimitBytes) * 100;
  const maxPct = Math.max(egressPct, computePct, storagePct);

  let sql = options.sql;
  if (!isQueryableSql(sql) && String(env.DATABASE_URL || '').trim()) {
    sql = neon(String(env.DATABASE_URL).trim());
  }

  const statePath = resolve(cwd, 'data', 'neon_alert_state.json');
  let state = (await readOpsState(sql, MONITOR_STATE_KEY)) || null;
  if (!state && allowLocalFiles && existsSync(statePath)) {
    try {
      state = JSON.parse(readFileSync(statePath, 'utf8'));
    } catch {}
  }
  if (!state || typeof state !== 'object') {
    state = { periodEnd: '', highestTierAlerted: 0 };
  }

  const periodEnd = String(project?.consumption_period_end || 'current');
  if (state.periodEnd !== periodEnd) {
    state = { periodEnd, highestTierAlerted: 0 };
  }

  const currentTier = getTier(maxPct, thresholdPct);
  const shouldTrigger = Boolean(
    options.forceAlert || (maxPct >= thresholdPct && currentTier > Number(state.highestTierAlerted || 0))
  );

  let triggeredBackup = null;
  let whatsappResult = null;

  if (shouldTrigger) {
    if (!options.skipBackup && (isQueryableSql(sql) || String(env.DATABASE_URL || '').trim())) {
      triggeredBackup = await runNeonBackup({
        ...options,
        sql,
        notifyWhatsApp: false,
        source: 'limit_monitor'
      }).catch(err => ({
        success: false,
        error: err?.message || 'Backup failed'
      }));
    }

    const displayTier = currentTier > 0 ? currentTier : Math.round(maxPct);
    const msg = [
      `⚠️ *تنبيه استهلاك قاعدة بيانات قمر Neon (${displayTier}%)*`,
      `• المشروع: ${project.name || projectId} (${projectId})`,
      `• النطاق الترددي Egress: ${egressPct.toFixed(1)}% (${(egressBytes / 1024 ** 3).toFixed(2)} / 5.00 GB)`,
      `• وقت المعالجة Compute: ${computePct.toFixed(1)}% (${(computeSeconds / 3600).toFixed(1)} / 100 CU-hrs)`,
      `• التخزين Storage: ${storagePct.toFixed(1)}% (${(storageBytes / 1024 ** 2).toFixed(1)} / ${(storageLimitBytes / 1024 ** 2).toFixed(0)} MB)`,
      `• تجديد الحصة: ${periodEnd}`,
      triggeredBackup?.driveFile?.webViewLink
        ? `💾 تم أخذ نسخة احتياطية فورية على Drive: ${triggeredBackup.driveFile.webViewLink}`
        : triggeredBackup?.error
          ? `⚠️ تعذر النسخ الاحتياطي التلقائي: ${triggeredBackup.error}`
          : `💾 تنبيه استهلاك احترازي قبل بلوغ الحد.`
    ].join('\n');

    whatsappResult = await sendWhatsAppCrmAlert(msg, { env, fetchFn });
    if (whatsappResult?.sent && currentTier > Number(state.highestTierAlerted || 0)) {
      state.highestTierAlerted = currentTier;
    }
  }

  const nextState = {
    periodEnd,
    highestTierAlerted: Number(state.highestTierAlerted || 0),
    lastCheckedAt: new Date().toISOString(),
    lastMetrics: {
      egressPct: Number(egressPct.toFixed(2)),
      computePct: Number(computePct.toFixed(2)),
      storagePct: Number(storagePct.toFixed(2))
    }
  };

  await writeOpsState(sql, MONITOR_STATE_KEY, nextState);
  if (allowLocalFiles) {
    try {
      mkdirSync(resolve(cwd, 'data'), { recursive: true });
      writeFileSync(statePath, JSON.stringify(nextState, null, 2));
    } catch {}
  }

  return {
    projectId,
    projectName: project.name || projectId,
    periodEnd,
    metrics: nextState.lastMetrics,
    maxPct: Number(maxPct.toFixed(2)),
    thresholdPct,
    alertedTier: nextState.highestTierAlerted,
    alertTriggered: shouldTrigger,
    whatsappSent: Boolean(whatsappResult?.sent),
    whatsappError: whatsappResult && !whatsappResult.sent ? whatsappResult.reason || null : null,
    triggeredBackup: Boolean(triggeredBackup),
    triggeredBackupDriveLink: triggeredBackup?.driveFile?.webViewLink || null
  };
}
