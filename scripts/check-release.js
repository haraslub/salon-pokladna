// One manually invoked local check. Keep account operations, deployment,
// the external developer Playground and taxpayer services outside this plan.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const flags = process.argv.slice(2);
if (flags.some(flag => !['--list', '--site', '--webkit'].includes(flag))) {
  console.error('Usage: npm run test:release -- [--list] [--site] [--webkit]');
  process.exit(2);
}
const root = new URL('../', import.meta.url);
const cloud = new URL('cloudflare/', root);
const env = { ...process.env, PLAYWRIGHT_BROWSERS_PATH: fileURLToPath(new URL('.playwright/', root)),
  WRANGLER_SEND_METRICS: 'false', WRANGLER_WRITE_LOGS: 'false', WRANGLER_HIDE_BANNER: 'true' };
const steps = [
  [root, 'node', '--test', '--test-reporter=spec', '--test-concurrency=2'],
  [root, 'npm', 'run', 'test:money'],
  [root, 'npm', 'run', 'test:install'],
  [root, 'npm', 'run', 'test:browser', '--', '--timeout=100000'],
  [cloud, 'npm', 'run', flags.includes('--site') ? 'test:site' : 'test'],
  [cloud, 'npm', 'run', 'test:register']
];

// test:register produces both local builds once. Each journey starts
// with a new browser and an independent Worker and database.
for (const engine of flags.includes('--webkit') ? [[], ['--webkit']] : [[]]) {
  for (const stage of [[], ['--rehearsal']]) {
    for (const journey of [[], ['--cash-only'], ['--money'], ['--limits']]) {
      steps.push([cloud, 'node', 'register/check-phone.js', ...stage, ...journey, ...engine]);
    }
  }
  steps.push([cloud, 'node', 'register/check-phone.js', '--volume', ...engine]);
}

for (const [index, [cwd, command, ...args]] of steps.entries()) {
  const label = [cwd === root ? 'root' : 'cloudflare', command, ...args].join(' ');
  console.log('[' + (index + 1) + '/' + steps.length + '] ' + label);
  if (flags.includes('--list')) continue;
  const result = spawnSync(command === 'node' ? process.execPath : command, args, { cwd, env, stdio: 'inherit' });
  if (result.status !== 0) {
    console.error('Stopped at ' + label);
    if (result.error) console.error(result.error.message);
    process.exit(result.status ?? 1);
  }
}
if (!flags.includes('--list')) console.log('All local checks passed. Device and owner checks are still required.');
