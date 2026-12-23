// The local release run and pull request jobs share this plan. Keep account
// operations, deployment, the Playground and taxpayer services outside it.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const flags = process.argv.slice(2);
const suites = ['finance', 'mobile', 'chromium', 'webkit'];
const selection = flags.filter(flag => flag.startsWith('--suite='));
const suite = selection[0]?.slice(8);
if (flags.some(flag => !['--list', '--site', '--webkit', ...selection].includes(flag)) ||
    (selection.length && (selection.length !== 1 || !suites.includes(suite) ||
      (flags.includes('--site') && suite !== 'mobile') || flags.includes('--webkit')))) {
  console.error('Usage: npm run test:release -- [--list] [[--site] [--webkit] | --suite=mobile [--site] | --suite=finance|chromium|webkit]');
  process.exit(2);
}
const root = new URL('../', import.meta.url);
const cloud = new URL('cloudflare/', root);
const env = { ...process.env, PLAYWRIGHT_BROWSERS_PATH: fileURLToPath(new URL('.playwright/', root)),
  WRANGLER_SEND_METRICS: 'false', WRANGLER_WRITE_LOGS: 'false', WRANGLER_HIDE_BANNER: 'true' };
const steps = [];
if (!suite || suite === 'finance') steps.push(
  [root, 'node', '--test', '--test-reporter=spec', '--test-concurrency=2'],
  [root, 'npm', 'run', 'test:money'],
  [root, 'npm', 'run', 'test:transactions']
);
if (!suite || suite === 'mobile') steps.push(
  [root, 'npm', 'run', 'test:install'],
  [root, 'npm', 'run', 'test:browser', '--', '--timeout=100000'],
  [cloud, 'npm', 'run', flags.includes('--site') ? 'test:site' : 'test']
);

// test:register produces both local builds once. Each journey starts
// with a new browser and an independent Worker and database.
const engines = ['chromium', 'webkit'].filter(engine =>
  suite ? suite === engine : engine === 'chromium' || flags.includes('--webkit'));
if (engines.length) steps.push([cloud, 'npm', 'run', 'test:register']);
for (const name of engines) {
  const engine = name === 'webkit' ? ['--webkit'] : [];
  for (const stage of [[], ['--rehearsal']]) {
    for (const journey of [[], ['--cash-only'], ['--money'], ['--limits']]) {
      steps.push([cloud, 'node', 'register/check-phone.js', ...stage, ...journey, ...engine]);
    }
  }
  steps.push([cloud, 'node', 'register/check-phone.js', '--interruption', ...engine]);
  steps.push([cloud, 'node', 'register/check-phone.js', '--rehearsal', '--walkthrough', ...engine]);
  steps.push([cloud, 'node', 'register/check-phone.js', '--rehearsal', '--tiles', ...engine]);
  steps.push([cloud, 'node', 'register/check-phone.js', '--volume', ...engine]);
  steps.push([cloud, 'node', 'register/check-dashboard.js', ...engine]);
}

for (const [index, [cwd, command, ...args]] of steps.entries()) {
  const label = [cwd === root ? 'root' : 'cloudflare', command, ...args].join(' ');
  console.log('[' + (index + 1) + '/' + steps.length + '] ' + label);
  if (flags.includes('--list')) continue;
  const result = spawnSync(command === 'node' ? process.execPath : command, args, { cwd, env, stdio: 'inherit' });
  if (result.status !== 0) {
    console.error('Stopped at ' + label);
    if (result.signal) console.error('Process stopped by ' + result.signal);
    if (result.error) console.error(result.error.message);
    process.exit(result.status ?? 1);
  }
}
if (!flags.includes('--list')) {
  const checks = suite ?? ('Local release with Chromium' + (flags.includes('--webkit') ? ' and WebKit' : ' only'));
  const site = !suite || suite === 'mobile' ?
    (flags.includes('--site') ? ' Used the configured hostname locally.' : ' Used a fictional hostname.') : '';
  console.log(checks + ' checks passed.' + site + ' Device and owner checks are still required.');
}
