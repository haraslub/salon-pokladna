import assert from 'node:assert/strict';

export function fakeCloud(site, workerName, key) {
  const account = 'a'.repeat(32);
  const zone = 'b'.repeat(32);
  const provider = 'c'.repeat(32);
  const writes = [], reads = [], messages = [];
  const signer = workerName.replace('salon-eet-', 'salon-sign-');
  const current = {
    enforcement: true, members: [{ status: 'accepted', user: { two_factor_authentication_enabled: true },
      roles: [{ name: 'Super Administrator - All Privileges' }] }],
    signerValues: {}, signerPreview: { enabled: false, previews_enabled: false },
    extra: [], metadata: { logpush: false, tail_consumers: [],
      compatibility_flags: ['nodejs_compat', 'nodejs_compat_do_not_populate_process_env'] },
    fiscal: { name: 'FISCAL', type: 'service', service: signer, entrypoint: 'FiscalService' },
    team: new URL(site.origin).hostname, apps: [], policies: [], domains: [], routes: [], dns: [], workers: [],
    values: {}, providers: [{ id: provider, type: 'google' }],
    subdomain: { enabled: false, previews_enabled: false }
  };
  const workers = '/client/v4/accounts/' + account + '/workers/';
  const access = '/client/v4/accounts/' + account + '/access/';
  const zoneRoot = '/client/v4/zones/' + zone + '/';
  const ok = (result, info) => Response.json({ success: true, result, result_info: info });
  const request = async (url, opts) => {
    const { pathname, searchParams, origin } = new URL(url);
    assert.equal(origin, 'https://api.cloudflare.com');
    assert.equal(opts.headers.Authorization, 'Bearer ' + key);
    assert.equal(opts.redirect, 'error');
    if (opts.method === 'POST' && pathname === access + 'policies') {
      writes.push('policy');
      const policy = { ...JSON.parse(opts.body), id: 'd'.repeat(32), app_count: 0 };
      current.policies.push(policy);
      return ok(policy);
    }
    if (opts.method === 'POST' && pathname === access + 'apps') {
      writes.push('app');
      const app = { ...JSON.parse(opts.body), id: 'e'.repeat(32), aud: 'f'.repeat(64) };
      current.apps.push(app);
      current.policies[0].app_count = 1;
      return ok(app);
    }
    if (opts.method === 'PUT' && pathname === workers + 'domains') {
      writes.push('domain');
      current.domains.push(JSON.parse(opts.body));
      return ok(current.domains.at(-1));
    }
    assert.equal(opts.method, 'GET');
    reads.push(pathname);
    if (pathname === '/client/v4/accounts/' + account) return ok({ id: account, settings: { enforce_twofactor: current.enforcement } });
    if (pathname === '/client/v4/accounts/' + account + '/members') return ok(current.members);
    if (pathname === workers + 'scripts/' + signer + '/subdomain') return ok(current.signerPreview);
    if (pathname === workers + 'scripts/' + signer + '/settings') return ok({ ...current.metadata, bindings: [
      { type: 'durable_object_namespace', name: 'KEYSTORE', class_name: 'SigningOffice' }, ...current.extra,
      ...Object.keys(current.signerValues).map(name => ({ name, type: 'secret_text' }))] });
    if (pathname === workers + 'scripts/' + workerName + '/settings') return ok({ ...current.metadata, bindings: [
      current.fiscal, { type: 'durable_object_namespace', name: 'REGISTER_DB', class_name: 'SalonRegister' },
      ...Object.keys(current.values).map(name => ({ name, type: 'secret_text' }))] });
    if (pathname === '/client/v4/zones') {
      assert.equal(searchParams.get('name'), 'example.invalid');
      return ok([{ id: zone, name: 'example.invalid', status: 'active', account: { id: account } }]);
    }
    if (pathname === access + 'organizations') return ok({ auth_domain: current.team });
    if (pathname === access + 'identity_providers') return ok(current.providers);
    if (pathname === access + 'apps') return ok(current.apps);
    if (pathname === access + 'policies') return ok(current.policies);
    if (pathname === access + 'apps/' + 'e'.repeat(32)) return ok(current.apps[0]);
    if (pathname === access + 'policies/' + 'd'.repeat(32)) return ok(current.policies[0]);
    if (pathname === zoneRoot + 'workers/routes') return ok(current.routes);
    if (pathname === zoneRoot + 'dns_records') {
      return ok(current.dns.filter(record => record.name === searchParams.get('name')));
    }
    if (pathname === workers + 'domains') {
      if (current.secondPage) {
        const page = Number(searchParams.get('page'));
        return ok([{ hostname: page === 1 ? 'other.example.invalid' : site.host }], { page, total_pages: 2 });
      }
      return ok(current.domains);
    }
    if (pathname === workers + 'scripts') return ok(current.workers);
    if (pathname === workers + 'scripts/' + workerName + '/subdomain') return ok(current.subdomain);
    throw new Error('Unsupported request.');
  };
  const tasks = {
    async deploy(id) {
      assert.equal(id, account);
      writes.push('deploy');
      current.workers.push({ id: workerName });
      if (workerName !== 'salon-eet-playground') current.workers.push({ id: signer });
    },
    async signerSecrets(id, values) {
      assert.equal(id, account);
      if (!values) return Object.keys(current.signerValues);
      writes.push('signer');
      Object.assign(current.signerValues, values);
    },
    async secrets(id, values) {
      assert.equal(id, account);
      if (!values) return Object.keys(current.values);
      writes.push(values.ACCESS_USERS ? 'login' : 'fixture');
      Object.assign(current.values, values);
    }
  };
  return { current, tasks, request, messages, writes, reads };
}
