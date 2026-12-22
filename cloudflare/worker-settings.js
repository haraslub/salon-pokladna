// Owner terminal only. Keep values off the command line and out of logs.
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SetupError } from './access.js';
import { fixtureNames, validSize } from './fixture-binding.js';

const command = fileURLToPath(new URL('./node_modules/.bin/wrangler', import.meta.url));
export const workerName = 'salon-eet-playground';
const target = ['--name', workerName];
const login = ['SALON_HOST', 'ACCESS_TEAM', 'ACCESS_AUD', 'ACCESS_USERS'];
const known = new Set([...login, 'SUPPORT_USER', ...fixtureNames]);

function invoke(account, args, values, token, destination = target) {
  // The one-time installer does not inherit alternate API destinations,
  // shell credentials, debug options or unrelated build environment variables.
  const env = token ? { HOME: process.env.HOME, PATH: process.env.PATH,
    CLOUDFLARE_API_TOKEN: token, CI: 'true', CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false' } : process.env;
  return new Promise((resolve, reject) => {
    const child = execFile(command, [...args, ...destination], {
      cwd: new URL('.', import.meta.url), timeout: args[0] === 'deploy' ? 180000 : 60000,
      env: { ...env, ...(account && { CLOUDFLARE_ACCOUNT_ID: account }),
        WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true', WRANGLER_LOG: 'log',
        WRANGLER_WRITE_LOGS: 'false', WRANGLER_LOG_SANITIZE: 'true' }
    }, (error, stdout) => {
      if (error) return reject(new SetupError(args[0] === 'deploy' ?
        'Worker upload unconfirmed. Check Workers & Pages before retrying.' :
        'Check the existing Worker, account and Wrangler permissions.'));
      if (values || args[0] === 'deploy') return resolve();
      try { resolve(JSON.parse(stdout).map(item => item.name)); }
      catch { reject(new SetupError('Could not verify the Worker secret names.')); }
    });
    child.stdin.on('error', () => reject(new SetupError('Could not pass settings to Wrangler.')));
    child.stdin.end(values && JSON.stringify(values));
  });
}

function wrangler(account, values, token) {
  return invoke(account, values ? ['secret', 'bulk'] : ['secret', 'list', '--format', 'json'], values, token);
}

export function firstDeployment(token) {
  return {
    deploy: account => invoke(account, ['deploy', '--config', 'wrangler.jsonc', '--no-autoconfig'], undefined, token),
    secrets: (account, values) => wrangler(account, values, token)
  };
}

// A register command cannot fall back to the trial configuration or
// choose an arbitrary Worker from a shell variable or user-supplied URL.
export function registerDeployment(stage, token) {
  if (!['live', 'rehearsal'].includes(stage) || !token) throw new SetupError('Select a dedicated register.');
  const destination = ['--name', 'salon-eet-' + stage, '--config', 'register/' + stage + '.jsonc'];
  const signer = ['--name', 'salon-sign-' + stage, '--config', 'register/sign-' + stage + '.jsonc'];
  const binding = target => (account, values) => invoke(account,
    values ? ['secret', 'bulk'] : ['secret', 'list', '--format', 'json'], values, token, target);
  return {
    async deploy(account) {
      await invoke(account, ['deploy', '--no-autoconfig'], undefined, token, signer);
      await invoke(account, ['deploy', '--no-autoconfig'], undefined, token, destination);
    },
    secrets: binding(destination),
    signerSecrets: binding(signer)
  };
}

export async function installSettings(account, values, run = wrangler) {
  // Wrangler can create a draft Worker when secrets are set on a missing
  // target. Check for an existing deployment before sending anything.
  const before = await run(account);
  if (before.some(key => !known.has(key))) {
    throw new SetupError('Unexpected secrets on this Worker. Verify the destination.');
  }
  const keys = Object.keys(values);
  if (keys.some(key => !known.has(key) || !validSize(values[key]))) {
    throw new SetupError('Invalid Worker settings.');
  }
  if (fixtureNames.some(key => keys.includes(key))) {
    if (keys.length !== fixtureNames.length || !fixtureNames.every(key => keys.includes(key))) {
      throw new SetupError('Install the whole developer bundle separately.');
    }
  } else {
    if (!fixtureNames.every(key => before.includes(key)) || !login.every(key => keys.includes(key))) {
      throw new SetupError('Install the test fixture first and verify all login settings.');
    }
    if (before.includes('SUPPORT_USER') && !values.SUPPORT_USER) {
      throw new SetupError('Review the existing helper binding before switching to a single account.');
    }
  }
  await run(account, values);
  const after = await run(account);
  if (![...before, ...keys].every(key => after.includes(key))) {
    throw new SetupError('Worker secret names were not confirmed. Check the deployment in Cloudflare.');
  }
}
