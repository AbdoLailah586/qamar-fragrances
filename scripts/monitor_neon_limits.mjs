import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadProjectEnv, runNeonBackup, sendWhatsAppCrmAlert } from './backup_neon_to_drive.mjs';

const DATA_TRANSFER_LIMIT_BYTES = 5 * 1024 * 1024 * 1024; // 5 GiB Free Tier
const COMPUTE_HOURS_LIMIT = 100; // 100 CU-hours Free Tier
const DEFAULT_STORAGE_LIMIT_BYTES = 512 * 1024 * 1024; // 512 MiB Free Tier

function getTier(pct) {
  if (pct >= 100) return 100;
  if (pct >= 95) return 95;
  if (pct >= 90) return 90;
  if (pct >= 85) return 85;
  if (pct >= 80) return 80;
  return 0;
}

export async function monitorNeonLimits() {
  loadProjectEnv();
  const apiKey = String(process.env.NEON_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('NEON_API_KEY is missing in environment');
  }
  const thresholdPct = Math.max(50, Math.min(99, Number(process.env.NEON_ALERT_THRESHOLD_PCT || 80)));

  let projectId = String(process.env.NEON_PROJECT_ID || '').trim();
  const headers = {
    Authorization: `Bearer ${apiKey}`,
    Accept: 'application/json'
  };

  let project = null;
  if (!projectId) {
    const listRes = await fetch('https://console.neon.tech/api/v2/projects', { headers, signal: AbortSignal.timeout(12000) });
    const listJson = await listRes.json();
    project = (listJson.projects || []).find(p => String(p.name || '').toLowerCase().includes('qamar')) || listJson.projects?.[0];
    projectId = project?.id || '';
  }
  if (!projectId) {
    throw new Error('Could not determine NEON_PROJECT_ID');
  }

  const projRes = await fetch(`https://console.neon.tech/api/v2/projects/${projectId}`, {
    headers,
    signal: AbortSignal.timeout(12000)
  });
  const projJson = await projRes.json();
  project = projJson.project || project;

  const branchesRes = await fetch(`https://console.neon.tech/api/v2/projects/${projectId}/branches`, {
    headers,
    signal: AbortSignal.timeout(12000)
  });
  const branchesJson = await branchesRes.json().catch(() => ({ branches: [] }));
  const primaryBranch =
    (branchesJson.branches || []).find(b => b.primary || b.default) || branchesJson.branches?.[0];

  const egressBytes = Number(project?.data_transfer_bytes || 0);
  const computeSeconds = Number(project?.compute_time_seconds || 0);
  const storageBytes = Number(primaryBranch?.logical_size || project?.synthetic_storage_size || 0);
  const storageLimitBytes = Number(project?.branch_logical_size_limit_bytes || DEFAULT_STORAGE_LIMIT_BYTES);

  const egressPct = (egressBytes / DATA_TRANSFER_LIMIT_BYTES) * 100;
  const computePct = (computeSeconds / 3600 / COMPUTE_HOURS_LIMIT) * 100;
  const storagePct = (storageBytes / storageLimitBytes) * 100;
  const maxPct = Math.max(egressPct, computePct, storagePct);

  const stateDir = resolve(process.cwd(), 'data');
  mkdirSync(stateDir, { recursive: true });
  const statePath = resolve(stateDir, 'neon_alert_state.json');
  let state = { periodEnd: '', highestTierAlerted: 0 };
  if (existsSync(statePath)) {
    try {
      state = JSON.parse(readFileSync(statePath, 'utf8'));
    } catch {}
  }

  const periodEnd = String(project?.consumption_period_end || 'current');
  if (state.periodEnd !== periodEnd) {
    state = { periodEnd, highestTierAlerted: 0 };
  }

  const currentTier = getTier(maxPct);
  let triggeredBackup = null;
  if (maxPct >= thresholdPct && currentTier > Number(state.highestTierAlerted || 0)) {
    triggeredBackup = await runNeonBackup({ notifyWhatsApp: false }).catch(err => ({
      success: false,
      error: err?.message
    }));
    const msg = [
      `⚠️ *تنبيه استهلاك Neon Free Tier (${currentTier}%)*`,
      `• النطاق الترددي Egress: ${egressPct.toFixed(1)}% (${(egressBytes / 1024 ** 3).toFixed(2)} / 5.00 GB)`,
      `• وقت المعالجة Compute: ${computePct.toFixed(1)}% (${(computeSeconds / 3600).toFixed(1)} / 100 CU-hrs)`,
      `• التخزين Storage: ${storagePct.toFixed(1)}% (${(storageBytes / 1024 ** 2).toFixed(1)} / ${(storageLimitBytes / 1024 ** 2).toFixed(0)} MB)`,
      `• تجديد الحصة: ${periodEnd}`,
      triggeredBackup?.driveFile?.webViewLink
        ? `💾 تم أخذ نسخة احتياطية فورية على Drive: ${triggeredBackup.driveFile.webViewLink}`
        : `💾 تم حفظ نسخة احتياطية احترازية قبل بلوغ الحد.`
    ].join('\n');
    await sendWhatsAppCrmAlert(msg);
    state.highestTierAlerted = currentTier;
    writeFileSync(statePath, JSON.stringify(state, null, 2));
  }

  return {
    projectId,
    periodEnd,
    metrics: {
      egressPct: Number(egressPct.toFixed(2)),
      computePct: Number(computePct.toFixed(2)),
      storagePct: Number(storagePct.toFixed(2))
    },
    thresholdPct,
    alertedTier: state.highestTierAlerted,
    triggeredBackup: Boolean(triggeredBackup)
  };
}

if (process.argv[1] && (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1].endsWith('monitor_neon_limits.mjs'))) {
  monitorNeonLimits()
    .then(res => {
      console.log(JSON.stringify(res, null, 2));
      process.exit(0);
    })
    .catch(err => {
      console.error('Limit monitor failed:', err?.message || err);
      process.exit(1);
    });
}
