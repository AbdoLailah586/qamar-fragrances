import { loadProjectEnv, monitorNeonLimits } from '../lib/neonOps.js';

export { monitorNeonLimits };

const isEntrypoint =
  process.argv[1] &&
  (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` ||
    process.argv[1].endsWith('monitor_neon_limits.mjs'));

if (isEntrypoint) {
  const args = new Set(process.argv.slice(2));
  loadProjectEnv();
  monitorNeonLimits({
    allowLocalFiles: true,
    writeLocalFile: true,
    throwOnMissingKey: true,
    forceAlert: args.has('--force'),
    skipBackup: args.has('--no-backup')
  })
    .then(res => {
      console.log(JSON.stringify(res, null, 2));
      process.exit(0);
    })
    .catch(err => {
      console.error('Limit monitor failed:', err?.message || err);
      process.exit(1);
    });
}
