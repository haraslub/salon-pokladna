// Only the two hostnames belong here. The file stays in the owner's
// home directory, outside the browser and Worker bundles.
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { SetupError, trialHost } from './access.js';

const file = join(homedir(), '.config', 'eet-salon', 'trial.json');
const invalid = 'Review the owner-only trial.json file. Use just host and optionally team.';

export function siteSettings(value) {
  if (!value || typeof value !== 'object' ||
      Object.keys(value).some(key => !['host', 'team'].includes(key))) throw new SetupError(invalid);
  const host = trialHost(value.host);
  if (!Object.hasOwn(value, 'team')) return { host };
  const match = typeof value.team === 'string' &&
    /^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.cloudflareaccess\.com)?$/.exec(value.team);
  if (!match) throw new SetupError('Use the team name or the exact team.cloudflareaccess.com domain shown in Zero Trust.');
  const team = match[1];
  const origin = 'https://' + team + '.cloudflareaccess.com';
  return { host, team, origin, redirect: origin + '/cdn-cgi/access/callback' };
}

export async function loadSite(path = file) {
  let handle;
  try {
    handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const info = await handle.stat();
    if (!info.isFile() || info.uid !== process.getuid() || (info.mode & 0o077) || info.size > 1024) {
      throw new SetupError(invalid);
    }
    return siteSettings(JSON.parse(await handle.readFile('utf8')));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error instanceof SetupError ? error : new SetupError(invalid);
  } finally { await handle?.close(); }
}

if (import.meta.main) {
  try {
    const site = await loadSite();
    if (!site) throw new SetupError('No private target saved. See docs/cloudflare.md for the two hostname fields.');
    console.log('Private trial · ' + site.host);
    if (site.team) {
      console.log('Google Auth Platform · Web application');
      console.log('Authorized JavaScript origin  ' + site.origin);
      console.log('Authorized redirect URI       ' + site.redirect);
      console.log('Transfer the client settings directly from Google to Cloudflare and test Google there.');
    } else {
      console.log('Next, open https://dash.cloudflare.com/ and select Zero Trust.');
      console.log('Find the team domain under Settings → Team name and domain.');
      console.log('Add only that domain as team in the private trial.json to prepare the Google URLs.');
    }
    console.log('Offline preparation only. No account, DNS or Worker changes.');
  } catch (error) {
    console.error(error instanceof SetupError ? error.message : invalid);
    process.exitCode = 1;
  }
}
