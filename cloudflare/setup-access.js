// Run in a private owner terminal. No token, identity or account settings
// in command arguments, configuration files, logs or diagnostic messages.
import { cloudflare, ownerSettings, provision, SetupError } from './access.js';
import { ownerTerminal } from './owner-terminal.js';
import { installSettings } from './worker-settings.js';
import { loadSite } from './site.js';

async function main(mode) {
  if (!['--check', '--create', '--bind'].includes(mode) || process.argv.length !== 3) {
    throw new SetupError('Run access:check, access:create or access:bind in your own interactive terminal.');
  }
  const terminal = ownerTerminal();
  const { ask } = terminal;
  try {
    console.log('Salon · private EET test. Entries are hidden. Never enter Google or tax credentials.');
    const site = await loadSite();
    if (site) console.log('Using the private target ' + site.host);
    const host = site?.host ?? (await ask('Dedicated test hostname')).toLowerCase();
    const operator = await ask('Operator Google email');
    const helper = await ask('Helper Google email (optional)');
    const settings = ownerSettings({ host, operator, helper });
    const account = await ask('Cloudflare account ID');
    const token = await ask('Scoped Cloudflare Access API token');
    const api = cloudflare(account, token);
    if (mode !== '--check') {
      console.log(mode === '--create' ? 'Create a dedicated Google policy and Access application if absent.' :
        'Update the encrypted login bindings on the existing salon-eet-playground Worker.');
      console.log('Target ' + host + ' · ' + (helper ? 'two Google accounts' : 'one Google account'));
      if (await ask('Retype the hostname to continue') !== host) throw new SetupError('Cancelled.');
    }
    const result = await provision(api, settings, {
      create: mode === '--create', googleId: process.env.SALON_GOOGLE_IDP, expectedTeam: site?.team
    });
    console.log(result.created ? 'Created and verified Google-only Access.' : 'Verified Google-only Access.');
    if (mode === '--bind') {
      await installSettings(account, result.bindings);
      console.log('Updated the selected Worker and checked the secret names. Test sign-in before use.');
    }
    console.log('No DNS or Google provider changes.');
  } finally { terminal.close(); }
}

main(process.argv[2]).catch(error => {
  console.error(error instanceof SetupError ? error.message : 'Setup incomplete. Review Cloudflare privately.');
  process.exitCode = 1;
});
