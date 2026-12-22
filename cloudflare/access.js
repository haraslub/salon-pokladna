// Owner-side tools only. The Worker has no Cloudflare management permission.
import { accounts } from './accounts.js';

export class SetupError extends Error {}
const requireValue = (ok, message) => { if (!ok) throw new SetupError(message); };
const id = value => typeof value === 'string' &&
  /^(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(value);
const duration = '12h';
const name = 'Salon · Zkouška EET';

export function trialHost(host) {
  requireValue(typeof host === 'string' && host.length <= 253 && host.split('.').length >= 3 &&
    host.split('.').every(part => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part)) &&
    !/^\d+$/.test(host.split('.').at(-1)) && !host.endsWith('.workers.dev') && !host.endsWith('.pages.dev'),
    'Choose a dedicated lower-case hostname in your own zone. Omit https, ports and paths.');
  return host;
}

export function ownerSettings({ host, operator, helper = '' }) {
  trialHost(host);
  const people = typeof operator === 'string' && typeof helper === 'string' &&
    accounts([operator, helper].filter(Boolean).join(','), helper);
  requireValue(people && people.operator === operator.toLowerCase() && people.helper === helper.toLowerCase(),
    'Enter one exact operator address and optionally one different helper address.');
  return { host, users: [people.operator, people.helper].filter(Boolean), helper: people.helper };
}

// Exact addresses are alternatives. The Google identity provider is a
// requirement for every address, even when Access has an existing session.
export function googlePolicy({ host, users }, google) {
  requireValue(id(google), 'Select the Google identity provider in this Zero Trust account.');
  return {
    name: 'Salon · Google · ' + host, decision: 'allow', session_duration: duration,
    include: users.map(email => ({ email: { email } })),
    require: [{ login_method: { id: google } }], exclude: []
  };
}

export function googleApplication({ host, displayName = name }, google, policy) {
  requireValue(id(google) && id(policy), 'Verify the Google identity provider and the approved policy.');
  return {
    name: displayName, type: 'self_hosted', domain: host,
    destinations: [{ type: 'public', uri: host }],
    allowed_idps: [google], auto_redirect_to_identity: true,
    allow_authenticate_via_warp: false, options_preflight_bypass: false,
    http_only_cookie_attribute: true, session_duration: duration,
    app_launcher_visible: false,
    policies: [{ id: policy, precedence: 1 }]
  };
}

function scope(app) {
  return [...new Set([app.domain, ...(app.self_hosted_domains ?? []),
    ...(app.destinations ?? []).filter(d => d.type === 'public').map(d => d.uri)].filter(Boolean))];
}

function overlaps(app, host) {
  return scope(app).some(route => {
    const domain = route.toLowerCase().split('/')[0].split(':')[0];
    if (domain === host) return true;
    if (!domain.includes('*')) return false;
    const prefix = domain.slice(0, domain.indexOf('*'));
    const suffix = domain.slice(domain.lastIndexOf('*') + 1);
    return host.startsWith(prefix) && host.endsWith(suffix);
  });
}

function verifyPolicy(settings, google, policy, account) {
  requireValue((!policy.policy_resolution_account_id || policy.policy_resolution_account_id === account) &&
    (!policy.account_id || policy.account_id === account), 'Use a local policy in the selected Cloudflare account.');
  requireValue(policy.decision === 'allow' && !policy.exclude?.length &&
    (!policy.session_duration || policy.session_duration === duration) &&
    policy.require?.length === 1 && Object.keys(policy.require[0]).length === 1 &&
    policy.require[0].login_method?.id === google,
    'Use one Allow policy with Require → Login Methods → Google.');
  const emails = policy.include?.map(rule => Object.keys(rule).length === 1 && rule.email?.email?.toLowerCase());
  requireValue(emails?.length === settings.users.length && settings.users.every(mail => emails.includes(mail)),
    'The policy must include only the selected Google accounts by exact email.');
}

async function verify(api, settings, google, app, expectedPolicy) {
  const routes = scope(app);
  const destination = app.destinations?.[0];
  requireValue(app.type === 'self_hosted' && routes.length === 1 && routes[0] === settings.host &&
    app.destinations?.length === 1 && destination.type === 'public' && destination.uri === settings.host &&
    !destination.overrides?.length && !app.options_preflight_bypass,
    'Review the dedicated hostname, public paths and preflight settings. Nothing may bypass Access.');
  requireValue(app.allowed_idps?.length === 1 && app.allowed_idps[0] === google &&
    app.auto_redirect_to_identity === true && app.allow_authenticate_via_warp === false &&
    app.http_only_cookie_attribute === true && app.session_duration === duration,
    'Require only Google with instant authentication, a 12-hour session, HttpOnly and no One Client login.');
  requireValue(!app.assertion_alg || app.assertion_alg === 'RS256',
    'This Worker expects the default RS256 Access application token.');
  const link = app.policies?.[0];
  requireValue(app.policies?.length === 1 && id(link?.id) && (!expectedPolicy || expectedPolicy === link.id),
    'The application must use just the approved salon policy.');
  // Application reads can include full rules or only a reusable policy link.
  const policy = link.include ? link : await api.read('policies/' + link.id);
  requireValue(policy.id === link.id && (!link.account_id || link.account_id === api.account) &&
    (!link.decision || link.decision === policy.decision) &&
    (!link.session_duration || link.session_duration === duration), 'Review the linked policy in Access.');
  verifyPolicy(settings, google, policy, api.account);
  requireValue(typeof app.aud === 'string' && /^[a-f0-9]{64}$/i.test(app.aud),
    'Cloudflare did not return an application audience.');
}

// Only fixed labels may enter diagnostics. The URL and response can include
// account identifiers, an address or provider configuration.
function resource(path) {
  const labels = {
    zones: 'zone', dns_records: 'DNS records', domains: 'Worker domains', routes: 'Worker routes',
    scripts: 'Workers', subdomain: 'Worker previews', organizations: 'Zero Trust team',
    identity_providers: 'Google provider', apps: 'Access application', policies: 'Access policy'
  };
  const parts = path.split('?')[0].split('/').reverse();
  const key = parts.find(part => Object.hasOwn(labels, part));
  return labels[key] ?? 'account settings';
}

// Owner terminal only. Keep management requests on Cloudflare and refuse redirects.
export function management(token, request = fetch) {
  requireValue(typeof token === 'string' && token.length > 0 && !/\s/.test(token),
    'Use a scoped Cloudflare API token in the private terminal.');
  async function call(path, body) {
    const operation = body === undefined ? 'GET' :
      /^accounts\/[a-f0-9]{32}\/access\/(apps|policies)$/i.test(path) ? 'POST' :
        /^accounts\/[a-f0-9]{32}\/workers\/domains$/i.test(path) ? 'PUT' : null;
    requireValue(operation && /^(accounts|zones)(\/|\?)/.test(path) && !path.includes('..'),
      'Unsupported Cloudflare operation.');
    let response, envelope;
    try {
      response = await request('https://api.cloudflare.com/client/v4/' + path, {
        method: operation, redirect: 'error', signal: AbortSignal.timeout(15000),
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined
      });
      envelope = await response.json();
    } catch { /* Never print request or response data. */ }
    requireValue(response?.ok && envelope?.success === true && envelope.result != null,
      'Cloudflare did not confirm the ' + resource(path) + (body ? ' change' : ' read') +
      (response ? ' (HTTP ' + response.status + ')' : '') + '. Check the dashboard and permissions before retrying.');
    return envelope;
  }
  async function list(path, size = 100) {
    const result = [];
    for (let page = 1; page <= 100; page++) {
      const { result: rows, result_info: info } = await call(path + (path.includes('?') ? '&' : '?') +
        'page=' + page + '&per_page=' + size);
      requireValue(Array.isArray(rows) && (!info?.page || info.page === page), 'Unexpected Cloudflare list response.');
      result.push(...rows);
      if (info?.total_count != null && result.length === info.total_count) return result;
      if (info?.total_pages != null ? page >= info.total_pages : rows.length < (info?.per_page ?? size)) {
        requireValue(info?.total_count == null, 'Incomplete Cloudflare list. Review the dashboard.');
        return result;
      }
    }
    throw new SetupError('Too many pages to confirm the Cloudflare configuration.');
  }
  return { read: async path => (await call(path)).result, list,
    write: async (path, body) => (await call(path, body)).result };
}

export function cloudflare(account, token, request = fetch) {
  requireValue(/^[a-f0-9]{32}$/i.test(account), 'Check the Cloudflare account ID.');
  const root = 'accounts/' + account + '/access/';
  const api = management(token, request);
  return {
    account, list: path => api.list(root + path), read: path => api.read(root + path),
    createPolicy: policy => api.write(root + 'policies', policy),
    create: app => api.write(root + 'apps', app)
  };
}

async function preparePolicy(api, settings, google) {
  const desired = googlePolicy(settings, google);
  const candidates = (await api.list('policies')).filter(p => p.name === desired.name);
  requireValue(candidates.length <= 1, 'Multiple salon policies found. Review the dashboard.');
  const policy = candidates[0] ?? await api.createPolicy(desired);
  requireValue(id(policy.id), 'Check the dedicated Google policy in Access.');
  const saved = await api.read('policies/' + policy.id);
  // A retry can reuse a matching, unassigned policy after an interrupted
  // create. Never attach a policy that is already used by another app.
  requireValue(saved.id === policy.id && saved.name === desired.name &&
    (saved.app_count === 0 || (!candidates.length && saved.app_count == null)),
    'Check the dedicated unassigned Google policy before continuing.');
  verifyPolicy(settings, google, saved, api.account);
  return saved.id;
}

export async function inspectAccess(api, settings, { googleId, expectedTeam } = {}) {
  const organization = await api.read('organizations');
  const team = /^([a-z0-9-]+)\.cloudflareaccess\.com$/.exec(organization.auth_domain)?.[1];
  requireValue(team, 'Check the Zero Trust team domain in the selected account.');
  requireValue(!expectedTeam || team === expectedTeam, 'The signed-in team differs from the private trial settings.');
  const providers = (await api.list('identity_providers'))
    .filter(p => p.type === 'google' && (!googleId || p.id === googleId));
  requireValue(providers.length === 1 && id(providers[0].id),
    'Connect and test Google in Zero Trust → Integrations → Identity providers. Select one provider if there are several.');
  const google = providers[0].id;
  const matches = async () => (await api.list('apps')).filter(app => overlaps(app, settings.host));
  const existing = await matches();
  return { team, google, existing, matches };
}

export async function provision(api, settings, { create = false, googleId, expectedTeam } = {}) {
  const { team, google, existing: initial, matches } = await inspectAccess(api, settings, { googleId, expectedTeam });
  let existing = initial;
  let created;
  let policy;
  if (!existing.length && create) {
    policy = await preparePolicy(api, settings, google);
    requireValue(!(await matches()).length, 'The hostname changed during setup. Review the dashboard.');
    created = await api.create(googleApplication(settings, google, policy));
    requireValue(id(created.id), 'Check the new Access application in the dashboard before continuing.');
    existing = await matches();
  }
  requireValue(existing.length === 1 && id(existing[0].id) && (!created || existing[0].id === created.id),
    'Expected one matching Access application. Check for an unused host, overlapping paths or wildcard applications.');
  const path = 'apps/' + existing[0].id;
  const app = await api.read(path);
  requireValue(app.id === existing[0].id, 'Cloudflare returned a different application.');
  await verify(api, settings, google, app, policy);
  return {
    created: Boolean(created),
    bindings: {
      SALON_HOST: settings.host, ACCESS_TEAM: team, ACCESS_AUD: app.aud,
      ACCESS_USERS: settings.users.join(','),
      ...(settings.helper ? { SUPPORT_USER: settings.helper } : {})
    }
  };
}
