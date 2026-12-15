import {
  loadProjectEnv,
  sendWhatsAppCrmAlert,
  runNeonBackup,
  runScheduledBackupIfDue
} from '../lib/neonOps.js';

export { loadProjectEnv, sendWhatsAppCrmAlert, runNeonBackup, runScheduledBackupIfDue };

const isEntrypoint =
  process.argv[1] &&
  (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` ||
    process.argv[1].endsWith('backup_neon_to_drive.mjs'));

if (isEntrypoint) {
  const args = new Set(process.argv.slice(2));
  const strict = process.env.BACKUP_STRICT === 'true' || args.has('--strict');
  const ifDue = args.has('--if-due');

  loadProjectEnv();
  const runner = ifDue
    ? () => runScheduledBackupIfDue({ writeLocalFile: true, allowLocalFiles: true, throwOnMissingConfig: true, source: 'github_actions' })
    : () => runNeonBackup({ writeLocalFile: true, allowLocalFiles: true, source: process.env.GITHUB_ACTIONS ? 'github_actions' : 'cli' });

  runner()
    .then(res => {
      if (ifDue && !res.ran) {
        console.log(JSON.stringify({ success: true, skipped: true, reason: res.reason, lastBackupAt: res.lastBackupAt, intervalDays: res.intervalDays }, null, 2));
        process.exit(0);
      }
      const summary = {
        success: res.success,
        zipFileName: res.zipFileName,
        sizeKb: res.sizeKb,
        totalRows: res.manifest.totalRows,
        driveUploaded: Boolean(res.driveFile?.id),
        driveLink: res.driveFile?.webViewLink || null,
        driveError: res.driveError,
        whatsappSent: Boolean(res.whatsappResult?.sent),
        whatsappStatus: res.whatsappResult?.status ?? null,
        whatsappError: res.whatsappResult?.sent ? null : res.whatsappResult?.reason || null
      };
      console.log(JSON.stringify(summary, null, 2));
      if (strict && (!summary.driveUploaded || !summary.whatsappSent)) {
        process.exit(1);
      }
      process.exit(0);
    })
    .catch(err => {
      console.error('Backup failed:', err?.message || err);
      process.exit(1);
    });
}
