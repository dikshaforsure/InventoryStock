// Idempotent first-time setup at start (free hosting has no shell): the tenant, the first Coordinator's
// invite and the catalog. PILOT_TENANT and PILOT_COORDINATOR_EMAIL are required; PILOT_CATALOG defaults
// to the demo catalog. Re-running changes nothing that already exists.
import { spawnSync } from 'node:child_process';
import { required } from './config.mjs';

const tenant = required('PILOT_TENANT');
const email = required('PILOT_COORDINATOR_EMAIL');
const coordinatorId = process.env.PILOT_COORDINATOR_ID ?? 'coordinator';
const catalog = process.env.PILOT_CATALOG ?? new URL('./demo-catalog.json', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const steps = [['tenant', tenant], ['invite', tenant, email, coordinatorId, 'coordinator'], ['catalog', tenant, catalog]];
for (const args of steps) {
  const run = spawnSync(process.execPath, [new URL('./bootstrap.mjs', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), ...args],
    { encoding: 'utf8', env: process.env });
  const output = `${run.stdout}${run.stderr}`.trim();
  // A Coordinator who has already joined keeps their account; that is the expected rerun state.
  if (run.status !== 0 && !(args[0] === 'invite' && /already (joined|in use)/.test(output))) {
    console.error(`Setup step ${args[0]} failed: ${output}`);
    process.exit(1);
  }
  console.log(`Setup ${args[0]}: ${run.status === 0 ? 'ok' : 'already done'}`);
}
