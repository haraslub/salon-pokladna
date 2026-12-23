// Initial installation on a dedicated, unused hostname. No updates, deletions,
// Google client settings or Cloudflare credentials in the phone or Worker.
import { cloudflare, inspectAccess, management, ownerSettings, provision, SetupError } from './access.js';
import { installSettings, workerName } from './worker-settings.js';

const ensure = (ok, message) => { if (!ok) throw new SetupError(message); };
const identifier = id => typeof id === 'string' && /^[a-f0-9]{32}$/i.test(id);
export const targetsWorker = (domain, name) => domain.service === name &&
  (domain.environment === undefined || domain.environment === 'production');

export function checkConfig(config) {
  ensure(config.name === workerName && config.main === './worker.js' &&
    config.workers_dev === false && config.preview_urls === false &&
    !config.route && !config.routes && !config.env && !config.build &&
    config.assets?.run_worker_first === true && config.assets.directory === './dist/assets' &&
    config.observability?.enabled === false,
  'Check the test Worker name, assets and publishing settings before deployment.');
}

function covers(pattern, host) {
  ensure(typeof pattern === 'string' && pattern, 'Check incomplete route data in Cloudflare.');
  const domain = pattern.toLowerCase().replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
  if (!domain.includes('*')) return domain === host;
  return host.startsWith(domain.slice(0, domain.indexOf('*'))) &&
    host.endsWith(domain.slice(domain.lastIndexOf('*') + 1));
}

export function trialAccount(site, operator, token, request = fetch) {
  return hostingAccount(site, operator, token, request, null);
}

// Never select whichever account is the default in a CLI profile.
export async function activeZone(api, zoneName) {
  const zones = await api.list('zones?name=' + zoneName, 50);
  const zone = zones[0];
  ensure(zones.length === 1 && zone.name === zoneName && zone.status === 'active' &&
    identifier(zone.id) && identifier(zone.account?.id), 'Check your active parent zone and token permissions.');
  return zone;
}

// Shared owner-side preflight. The private register supplies a separate
// fixed Worker and installation callback. The trial stays fixture-only.
export function hostingAccount(site, operator, token, request, release) {
  const script = release?.worker ?? workerName;
  ensure(site?.team, 'Save the trial hostname and team domain before connecting.');
  const settings = ownerSettings({ host: site.host, operator, helper: release?.administrator });
  if (release) {
    ensure(script !== workerName && site.host.startsWith(release.prefix), 'Check the dedicated register address.');
    settings.displayName = release.name;
  }
  const api = management(token, request);
  const zoneName = site.host.slice(site.host.indexOf('.') + 1);
  const readList = path => api.list(path, 50);

  return async function inspect() {
    const zone = await activeZone(api, zoneName);
    const account = zone.account.id;
    const access = cloudflare(account, token, request);
    const options = { expectedTeam: site.team };
    const { google, existing } = await inspectAccess(access, settings, options);
    const verify = (create = false) => provision(access, settings, { ...options, googleId: google, create });
    const found = existing.length ? await verify() : null;

    const workers = 'accounts/' + account + '/workers/';
    const zoneRoot = 'zones/' + zone.id + '/';
    async function checkRoutes() {
      const routes = await readList(zoneRoot + 'workers/routes');
      ensure(!routes.some(route => covers(route.pattern, site.host) || route.script === script ||
        (release?.signer && route.script === release.signer)),
        'A Worker route already covers this hostname or uses this Worker. Review it in Cloudflare.');
    }
    const matches = async () => (await readList(workers + 'domains')).filter(d =>
      d.service === script || covers(d.hostname, site.host));
    const exact = d => d.hostname === site.host && targetsWorker(d, script) &&
      d.zone_id === zone.id && d.enabled === true && d.previews_enabled === false;
    const verifyBound = async () => {
      const domains = await matches();
      ensure(domains.length === 1 && exact(domains[0]), 'Cloudflare has not confirmed the dedicated domain.');
    };
    async function unused() {
      await checkRoutes();
      for (const name of [site.host, '*.' + zoneName]) {
        const records = await readList(zoneRoot + 'dns_records?name=' + encodeURIComponent(name));
        ensure(records.length === 0, 'An exact or wildcard DNS record exists. No record will be replaced.');
      }
      ensure(!(await matches()).length, 'Check the existing Worker domains. The target must be unused.');
    }
    async function available() {
      const scripts = await readList(workers + 'scripts');
      ensure(scripts.every(item => typeof item.id === 'string' && item.id !== script && item.id !== release?.signer),
        'The Worker name may already be in use. Review it before resuming the installation.');
    }
    async function privateWorker() {
      const preview = await api.read(workers + 'scripts/' + script + '/subdomain');
      ensure(preview?.enabled === false && preview.previews_enabled === false,
        'Confirm workers.dev and preview URLs are both disabled in Workers & Pages.');
    }
    const domains = await matches();
    if (domains.length) {
      ensure(domains.length === 1 && exact(domains[0]) && existing.length === 1,
        'The existing hostname or Worker binding differs. Review it before continuing.');
      await checkRoutes();
      await privateWorker();
      return release ? { connected: true, account, bindings: found.bindings } : { connected: true };
    }
    await unused();
    await available();

    return {
      connected: false, ...(release && { account }),
      async connect({ deploy, secrets, signerSecrets }, fixture, progress) {
        // Check again after the operator has had time to confirm the plan.
        await unused();
        await available();
        if (release) await release.guard(api, account);
        const { bindings } = await verify(true);
        progress('Google-only Access confirmed for a single operator.');
        await unused();
        await available();
        if (release) await release.guard(api, account);
        await deploy(account);
        await privateWorker();
        ensure(!(await secrets(account)).length, 'Unexpected Worker settings. Review this deployment.');
        if (release) {
          await release.install(account, bindings, secrets, signerSecrets);
          progress('Closed register and single-operator bindings confirmed.');
        } else {
          progress('Private test Worker uploaded without a domain.');
          await installSettings(account, fixture, secrets);
          await installSettings(account, bindings, secrets);
          progress('Developer fixture and login setting names confirmed.');
        }

        // Re-read Access before publishing. Any changed audience, identity
        // provider, domain or policy leaves the Worker disconnected.
        await privateWorker();
        await unused();
        const current = await verify();
        ensure(current.bindings.ACCESS_AUD === bindings.ACCESS_AUD,
          'The application audience changed. Review Access before connecting the domain.');
        if (release) await release.guard(api, account, true);
        const domain = await api.write(workers + 'domains', { hostname: site.host, service: script,
          zone_id: zone.id, environment: 'production', enabled: true, previews_enabled: false });
        ensure(exact(domain), 'Check the new domain in Cloudflare before any further changes.');
        await verifyBound();
        await privateWorker();
        await verify();
        progress('Cloudflare confirmed the custom domain and Google-only policy.');
      }
    };
  };
}

export const publicChecks = ['/', '/session', '/phone.js', '/salon.webmanifest', '/sw.js', '/api/report'];

// Only unauthenticated GETs. Never follow, print or retain a sign-in URL.
export async function checkLogin(site, request = fetch) {
  ensure(site?.origin && site?.host, 'Set both the trial hostname and team first.');
  for (const path of publicChecks) {
    let reply, target;
    try {
      reply = await request('https://' + site.host + path, { method: 'GET', redirect: 'manual',
        headers: { Accept: 'text/html' }, signal: AbortSignal.timeout(8000) });
      await reply.body?.cancel();
      if (reply.headers.has('location')) target = new URL(reply.headers.get('location'));
    } catch { /* No raw network errors in diagnostics. */ }
    ensure(reply, 'The hostname or its HTTPS certificate is not available yet. Retry trial:verify later.');
    ensure([302, 303, 307].includes(reply.status) && target?.origin === site.origin &&
      !target.username && !target.password && target.pathname === '/cdn-cgi/access/login/' + site.host,
    'The expected Access redirect was not confirmed for ' + path + ' (HTTP ' + reply.status + '). Review the site.');
  }
}
