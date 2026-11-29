import { readFileSync, mkdirSync, writeFileSync, readdirSync, unlinkSync, existsSync, statSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { neon } from '@neondatabase/serverless';
import { zipSync, strToU8 } from 'fflate';

export function loadProjectEnv(cwd = process.cwd()) {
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
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

function sqlLiteral(value, dataType = '') {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'NULL';
  if (value instanceof Date) return `'${value.toISOString().replace(/'/g, "''")}'::timestamptz`;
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
  const type = col.data_type === 'USER-DEFINED' ? col.udt_name : col.data_type;
  const nullable = col.is_nullable === 'NO' ? ' NOT NULL' : '';
  const def = col.column_default ? ` DEFAULT ${col.column_default}` : '';
  return `  ${name} ${type}${nullable}${def}`;
}

export async function sendWhatsAppCrmAlert(message) {
  const baseUrl = String(process.env.WHATSAPP_CRM_URL || '').trim().replace(/\/$/, '');
  const email = String(process.env.WHATSAPP_CRM_EMAIL || '').trim();
  const password = String(process.env.WHATSAPP_CRM_PASSWORD || '').trim();
  const to = String(process.env.WHATSAPP_CRM_TO || '').trim();
  if (!baseUrl || !email || !password || !to) {
    return { sent: false, reason: 'WhatsApp CRM env vars missing' };
  }
  try {
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(10000)
    });
    const loginJson = await loginRes.json().catch(() => ({}));
    const token = loginJson?.token || loginJson?.accessToken || loginJson?.data?.token;
    if (!loginRes.ok || !token) {
      return { sent: false, reason: `CRM auth failed (${loginRes.status})` };
    }
    const sendRes = await fetch(`${baseUrl}/api/send`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ to, text: message }),
      signal: AbortSignal.timeout(12000)
    });
    return { sent: sendRes.ok, status: sendRes.status };
  } catch (err) {
    return { sent: false, reason: err?.message || 'WhatsApp CRM network error' };
  }
}

async function getGoogleDriveAccessToken() {
  let credsRaw = process.env.GOOGLE_DRIVE_CREDENTIALS_JSON || '';
  if (!credsRaw && existsSync(resolve(process.cwd(), 'oauth-credentials.json'))) {
    credsRaw = readFileSync(resolve(process.cwd(), 'oauth-credentials.json'), 'utf8');
  }
  let tokenRaw = process.env.GOOGLE_DRIVE_TOKEN_JSON || '';
  if (!tokenRaw && existsSync(resolve(process.cwd(), 'data/google_drive_token.json'))) {
    tokenRaw = readFileSync(resolve(process.cwd(), 'data/google_drive_token.json'), 'utf8');
  }
  if (!credsRaw || !tokenRaw) {
    return null;
  }
  const credsJson = JSON.parse(credsRaw);
  const client = credsJson.installed || credsJson.web || credsJson;
  const tokenJson = JSON.parse(tokenRaw);
  if (!client?.client_id || !client?.client_secret || !tokenJson?.refresh_token) {
    return null;
  }

  const params = new URLSearchParams({
    client_id: client.client_id,
    client_secret: client.client_secret,
    refresh_token: tokenJson.refresh_token,
    grant_type: 'refresh_token'
  });
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
    signal: AbortSignal.timeout(12000)
  });
  if (!res.ok) {
    throw new Error(`Google OAuth refresh failed: ${res.status}`);
  }
  const data = await res.json();
  return data.access_token || null;
}

async function ensureDriveFolder(accessToken, folderName) {
  const escaped = folderName.replace(/'/g, "\\'");
  const q = encodeURIComponent(
    `name='${escaped}' and mimeType='application/vnd.google-apps.folder' and trashed=false`
  );
  const searchRes = await fetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)`, {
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
  const createRes = await fetch('https://www.googleapis.com/drive/v3/files?fields=id,name', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      name: folderName,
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

async function uploadZipToGoogleDrive(accessToken, folderId, fileName, zipBuffer) {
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

  const uploadRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink,size',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
        'Content-Length': String(body.length)
      },
      body,
      signal: AbortSignal.timeout(60000)
    }
  );
  if (!uploadRes.ok) {
    const errText = await uploadRes.text().catch(() => '');
    throw new Error(`Google Drive upload failed (${uploadRes.status}): ${errText.slice(0, 180)}`);
  }
  return uploadRes.json();
}

export async function runNeonBackup({ notifyWhatsApp = true } = {}) {
  loadProjectEnv();
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    throw new Error('DATABASE_URL is required in .env to run backup.');
  }

  const sql = neon(dbUrl);
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const tablesRows = await sql.query(`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    ORDER BY table_name ASC;
  `);
  const tableNames = (tablesRows || []).map(r => r.table_name);

  const sqlChunks = [
    `-- Qamar Fragrances Neon PostgreSQL Backup`,
    `-- Generated At: ${new Date().toISOString()}`,
    `BEGIN;\n`
  ];
  const zipFiles = {};
  const rowCounts = {};

  for (const tbl of tableNames) {
    const cols = await sql.query(
      `
      SELECT column_name, data_type, udt_name, is_nullable, column_default
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1
      ORDER BY ordinal_position ASC;
    `,
      [tbl]
    );
    const dataRows = await sql.query(`SELECT * FROM "${tbl.replace(/"/g, '""')}";`);
    rowCounts[tbl] = dataRows.length;

    const colDefs = cols.map(buildColumnDef).join(',\n');
    sqlChunks.push(`CREATE TABLE IF NOT EXISTS "${tbl}" (\n${colDefs}\n);\n`);

    if (dataRows.length > 0) {
      const colTypeMap = new Map(cols.map(c => [c.column_name, c.data_type]));
      const colNames = cols.map(c => `"${c.column_name}"`).join(', ');
      const batchSize = 100;
      for (let i = 0; i < dataRows.length; i += batchSize) {
        const batch = dataRows.slice(i, i + batchSize);
        const valuesSql = batch
          .map(row => {
            const vals = cols.map(c => sqlLiteral(row[c.column_name], colTypeMap.get(c.column_name)));
            return `(${vals.join(', ')})`;
          })
          .join(',\n');
        sqlChunks.push(`INSERT INTO "${tbl}" (${colNames}) VALUES\n${valuesSql}\nON CONFLICT DO NOTHING;\n`);
      }
    }

    zipFiles[`tables/${tbl}.json`] = strToU8(JSON.stringify(dataRows, null, 2));
  }

  sqlChunks.push('\nCOMMIT;\n');
  const manifest = {
    project: 'qamar-fragrances',
    createdAt: new Date().toISOString(),
    tableCount: tableNames.length,
    totalRows: Object.values(rowCounts).reduce((a, b) => a + b, 0),
    rowCounts
  };

  zipFiles['backup.sql'] = strToU8(sqlChunks.join('\n'));
  zipFiles['manifest.json'] = strToU8(JSON.stringify(manifest, null, 2));

  const zipped = zipSync(zipFiles, { level: 9 });
  const backupsDir = resolve(process.cwd(), 'backups');
  mkdirSync(backupsDir, { recursive: true });
  const zipFileName = `qamar_neon_backup_${timestamp}.zip`;
  const zipPath = join(backupsDir, zipFileName);
  writeFileSync(zipPath, zipped);

  // Prune local backups older than 30 days
  const cutoffMs = Date.now() - 30 * 24 * 60 * 60 * 1000;
  for (const name of readdirSync(backupsDir)) {
    if (!name.endsWith('.zip')) continue;
    const p = join(backupsDir, name);
    try {
      if (statSync(p).mtimeMs < cutoffMs) unlinkSync(p);
    } catch {}
  }

  let driveFile = null;
  let driveError = '';
  try {
    const accessToken = await getGoogleDriveAccessToken();
    if (accessToken) {
      const folderName = process.env.GOOGLE_DRIVE_BACKUP_FOLDER || 'Qamar_Fragrances_Backups';
      const folderId = await ensureDriveFolder(accessToken, folderName);
      driveFile = await uploadZipToGoogleDrive(accessToken, folderId, zipFileName, zipped);
    } else {
      driveError = 'Google Drive OAuth env/token not configured';
    }
  } catch (err) {
    driveError = err?.message || 'Google Drive upload failed';
  }

  const sizeKb = (zipped.byteLength / 1024).toFixed(1);
  if (notifyWhatsApp) {
    const lines = [
      `💾 *نسخة احتياطية ناجحة لقاعدة بيانات قمر للعطور*`,
      `• الجداول: ${manifest.tableCount} | إجمالي الصفوف: ${manifest.totalRows}`,
      `• المنتجات: ${rowCounts.products ?? 0} | الطلبات: ${rowCounts.orders ?? 0} | العملاء: ${rowCounts.users ?? 0}`,
      `• الحجم المضغوط: ${sizeKb} KB`,
      driveFile?.webViewLink ? `• رابط Google Drive: ${driveFile.webViewLink}` : `• ملاحظة Drive: ${driveError || 'محلي فقط'}`
    ];
    await sendWhatsAppCrmAlert(lines.join('\n'));
  }

  return {
    success: true,
    zipPath,
    zipFileName,
    sizeKb: Number(sizeKb),
    manifest,
    driveFile,
    driveError: driveError || null
  };
}

if (process.argv[1] && (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1].endsWith('backup_neon_to_drive.mjs'))) {
  runNeonBackup()
    .then(res => {
      console.log(JSON.stringify({
        success: res.success,
        zipFileName: res.zipFileName,
        sizeKb: res.sizeKb,
        totalRows: res.manifest.totalRows,
        driveUploaded: Boolean(res.driveFile?.id),
        driveLink: res.driveFile?.webViewLink || null,
        driveError: res.driveError
      }, null, 2));
      process.exit(0);
    })
    .catch(err => {
      console.error('Backup failed:', err?.message || err);
      process.exit(1);
    });
}
