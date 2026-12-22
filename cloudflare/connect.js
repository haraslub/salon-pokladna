// Run only in the owner's terminal. The token stays in this process and its
// local Wrangler children. It must never become a Worker binding.
import { readFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { playgroundCredentials } from '../reporting/fixtures.js';
import { testBindings } from './fixture-binding.js';
import { ownerSettings, SetupError } from './access.js';
import { ownerTerminal } from './owner-terminal.js';
import { loadSite, siteSettings } from './site.js';
import { checkConfig, checkLogin, publicChecks, trialAccount } from './trial.js';
import { firstDeployment } from './worker-settings.js';

const directory = new URL('.', import.meta.url);

export function tokenTemplate() {
  const permissions = ['access', 'workers_scripts', 'access_acct', 'zone', 'dns', 'workers_routes']
    .map(key => ({ key, type: ['access', 'workers_scripts'].includes(key) ? 'edit' : 'read' }));
  const url = new URL('https://dash.cloudflare.com/');
  // The account template leaves the specific account and zone to the owner.
  url.searchParams.set('to', '/:account/api-tokens');
  url.searchParams.set('name', 'Salon - private trial');
  url.searchParams.set('permissionGroupKeys', JSON.stringify(permissions));
  return url.href;
}

async function prepare() {
  const config = JSON.parse(await readFile(new URL('wrangler.jsonc', directory), 'utf8'));
  checkConfig(config);
  const run = promisify(execFile);
  const options = { cwd: directory, timeout: 90000, maxBuffer: 1024 * 1024,
    env: { HOME: process.env.HOME, PATH: process.env.PATH, CI: 'true', WRANGLER_SEND_METRICS: 'false',
      WRANGLER_HIDE_BANNER: 'true', WRANGLER_WRITE_LOGS: 'false' } };
  try {
    await run(process.execPath, ['build.js'], options);
    await run('./node_modules/.bin/wrangler', ['deploy', '--dry-run', '--config', 'wrangler.jsonc',
      '--no-autoconfig', '--outdir', 'dist/worker'], options);
    await run(process.execPath, ['check.js'], options);
  } catch {
    throw new SetupError('Local Worker checks failed. Run npm test in cloudflare/ for details.');
  }
  try {
    return testBindings(await playgroundCredentials());
  } catch {
    throw new SetupError('Check the official developer downloads and python3-cryptography. No account changes.');
  }
}

async function connect(site, ask) {
  console.log('Salon · first installation for one Google account, no helper. Developer trial only.');
  console.log('Use this installer after Google Test succeeds in Zero Trust. Check the plan before proceeding.');
  console.log('Checking the local Worker and public developer fixture before requesting account access…');
  const fixture = await prepare();
  console.log('Cloudflare account token for this one installation');
  console.log(tokenTemplate());
  console.log('Use the selected account and zone only. Choose a short lifetime. No billing or plan changes.');
  console.log('Entries are hidden. Never enter a Google password, Google client secret or tax credentials.');
  const operator = await ask('Your exact Google email for the trial');
  ownerSettings({ host: site.host, operator });
  if ((await ask('Repeat that email to confirm the only person with access')).toLowerCase() !== operator.toLowerCase()) {
    throw new SetupError('The addresses differ. No account changes.');
  }
  const token = await ask('Temporary Cloudflare API token');
  try {
    const inspect = trialAccount(site, operator, token);
    console.log('Checking Google, Access, Worker names, routes and DNS…');
    const result = await inspect();
    if (result.connected) {
      console.log('Existing domain and Google-only Access found. No changes made.');
      return;
    }
    console.log('Ready to protect https://' + site.host + ' and publish the private EET test Worker.');
    console.log('Continue only after the Google provider Test passed and you checked the account and plan.');
    if (await ask('Retype ' + site.host + ' to connect, or press Enter to cancel') !== site.host) {
      throw new SetupError('Cancelled. No account changes.');
    }
    await result.connect(firstDeployment(token), fixture, console.log);
  } finally {
    console.log('Revoke the temporary token in Cloudflare now.');
  }
}

async function main(mode) {
  if (!['--connect', '--verify'].includes(mode) || process.argv.length !== 3) {
    throw new SetupError('Use npm run trial:connect or npm run trial:verify. No other arguments.');
  }
  let site = await loadSite();
  if (mode === '--connect' || !site?.team) {
    const terminal = ownerTerminal();
    try {
      if (!site?.team) {
        site = siteSettings({ host: site?.host ?? await terminal.ask('Exact trial hostname'),
          team: await terminal.ask('Zero Trust team domain') });
      }
      if (mode === '--connect') await connect(site, terminal.ask);
    } finally { terminal.close(); }
  }
  await checkLogin(site);
  console.log('All ' + publicChecks.length + ' signed-out checks redirected to the selected Access team.');
  console.log('Test the Google login at https://' + site.host + ' in a private window.');
}

if (import.meta.main) {
  main(process.argv[2]).catch(error => {
    console.error(error instanceof SetupError ? error.message : 'Setup incomplete. Review Cloudflare privately.');
    process.exitCode = 1;
  });
}
