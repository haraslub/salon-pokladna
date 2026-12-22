import { strict as assert } from 'node:assert';
import test from 'node:test';
import { chmod, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadSite, siteSettings } from '../cloudflare/site.js';
import { cloudflare, googleApplication, googlePolicy, ownerSettings, provision, SetupError } from '../cloudflare/access.js';
import { installSettings } from '../cloudflare/worker-settings.js';
import { fixtureNames, testBindings, validSize } from '../cloudflare/fixture-binding.js';

const account = '1'.repeat(32);
const provider = '2'.repeat(32);
const application = '33333333-3333-4333-8333-333333333333';
const policyId = '55555555-5555-4555-8555-555555555555';
const audience = '4'.repeat(64);
const operator = 'operator@example.invalid';
const helper = 'helper@example.invalid';
const host = 'salon-test.example.invalid';

test('the offline trial preset separates the app domain and Google callback and keeps other fields out', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'salon-site-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'trial.json');
  assert.equal(await loadSite(path), null);
  assert.deepEqual(siteSettings({ host }), { host });
  const record = { host, team: 'example-team.cloudflareaccess.com' };
  await writeFile(path, JSON.stringify(record), { mode: 0o600 });
  const target = await loadSite(path);
  assert.deepEqual(target, { host, team: 'example-team', origin: 'https://example-team.cloudflareaccess.com',
    redirect: 'https://example-team.cloudflareaccess.com/cdn-cgi/access/callback' });
  assert.deepEqual(target, siteSettings({ host, team: 'example-team' }));
  for (const team of [host, '', 'team.', 'wrong.team', 'https://example-team.cloudflareaccess.com',
    'user@example.invalid', '-test', 'bad-', 'abc/path', null]) {
    assert.throws(() => siteSettings({ host, team }), SetupError);
  }
  assert.throws(() => siteSettings({ host, operator }), SetupError);
  await symlink(path, join(dir, 'alias'));
  await assert.rejects(loadSite(join(dir, 'alias')), SetupError);
  await chmod(path, 0o644);
  await assert.rejects(loadSite(path), SetupError);
  await chmod(path, 0o600);
  await writeFile(path, 'not json ' + operator);
  await assert.rejects(loadSite(path), error => error instanceof SetupError && !error.message.includes(operator));
});

test('when the owner has specified a team, a different organization stops setup before any write', async () => {
  const fake = fixture();
  await assert.rejects(provision(fake.api, settings, { create: true, expectedTeam: 'different' }), /private trial/);
  assert.deepEqual(fake.reads, ['organizations']);
  assert.deepEqual(fake.writes, []);
  await provision(fake.api, settings, { create: true, expectedTeam: 'sample' });
  assert.deepEqual(fake.writes, ['policies', 'apps']);
});
const settings = ownerSettings({ host, operator, helper });
const app = (people = settings) => ({
  ...googleApplication(people, provider, policyId), aud: audience, id: application,
  policies: [{ ...googlePolicy(people, provider), id: policyId, precedence: 1 }]
});

// Fake management API, independent of the Worker and the sign-in provider.
// No real token, account, personal address or external request is involved.
function fixture(initial, providers = [{ id: provider, type: 'google' }]) {
  const saved = initial ? [initial] : [];
  const policies = [];
  const writes = [];
  const reads = [];
  const api = cloudflare(account, 'simulated', async (url, options) => {
    const root = 'https://api.cloudflare.com/client/v4/accounts/' + account + '/access/';
    assert.ok(url.startsWith(root));
    assert.equal(options.redirect, 'error');
    const [path] = url.slice(root.length).split('?');
    const ok = result => Response.json({ success: true, result });
    if (options.method === 'POST') {
      writes.push(path);
      if (path === 'policies') {
        policies.push({ ...JSON.parse(options.body), id: policyId, app_count: 0 });
        return ok(policies.at(-1));
      }
      assert.equal(path, 'apps');
      const created = { ...JSON.parse(options.body), id: application, aud: audience };
      saved.push(created);
      policies[0].app_count++;
      return ok(created);
    }
    assert.equal(options.method, 'GET');
    reads.push(path);
    if (path === 'organizations') return ok({ auth_domain: 'sample.cloudflareaccess.com' });
    if (path === 'identity_providers') return ok(providers);
    if (path === 'apps') return ok(saved);
    if (path === 'apps/' + application) return ok(saved[0]);
    if (path === 'policies') return ok(policies);
    if (path === 'policies/' + policyId) return ok(policies[0]);
    throw new Error('Unsupported request');
  });
  return { api, saved, policies, writes, reads };
}

test('create one private Access application, read it back and leave an existing application untouched', async () => {
  const fake = fixture();
  await assert.rejects(provision(fake.api, settings), SetupError);
  assert.deepEqual(fake.writes, []);
  const result = await provision(fake.api, settings, { create: true });
  assert.equal(result.created, true);
  assert.deepEqual(fake.writes, ['policies', 'apps']);
  const [created] = fake.saved;
  assert.equal(created.type, 'self_hosted');
  assert.deepEqual(created.destinations, [{ type: 'public', uri: host }]);
  assert.deepEqual(created.allowed_idps, [provider]);
  assert.equal(created.auto_redirect_to_identity, true);
  assert.equal(created.allow_authenticate_via_warp, false);
  assert.equal(created.session_duration, '12h');
  assert.deepEqual(created.policies, [{ id: policyId, precedence: 1 }]);
  const policy = fake.policies[0];
  assert.equal(policy.app_count, 1);
  assert.equal(policy.session_duration, '12h');
  assert.equal(policy.decision, 'allow');
  assert.deepEqual(policy.include, [operator, helper].map(email => ({ email: { email } })));
  assert.deepEqual(policy.require, [{ login_method: { id: provider } }]);
  assert.deepEqual(result.bindings, {
    SALON_HOST: host, ACCESS_TEAM: 'sample', ACCESS_AUD: audience,
    ACCESS_USERS: operator + ',' + helper, SUPPORT_USER: helper
  });
  assert.ok(fake.reads.includes('apps/' + application));
  assert.equal(fake.reads.filter(path => path === 'policies/' + policyId).length, 2);
  assert.equal((await provision(fake.api, settings, { create: true })).created, false);
  assert.deepEqual(fake.writes, ['policies', 'apps']);
});

test('the helper is optional and an existing unrelated app stays independent', async () => {
  const one = ownerSettings({ host, operator });
  const fake = fixture({ domain: 'other.example.invalid' });
  fake.saved.unshift(app(one));
  const result = await provision(fake.api, one);
  assert.ok(!('SUPPORT_USER' in result.bindings));
  assert.equal(result.bindings.ACCESS_USERS, operator);
  assert.deepEqual(fake.writes, []);
});

test('missing, ambiguous and non-Google providers never lead to an email fallback', async () => {
  const another = { id: '5'.repeat(32), type: 'google' };
  for (const providers of [[], [{ id: provider, type: 'onetimepin' }], [{ type: 'google', id: provider }, another]]) {
    const fake = fixture(null, providers);
    await assert.rejects(provision(fake.api, settings, { create: true }), /Connect and test Google/);
    assert.deepEqual(fake.writes, []);
  }
  const fake = fixture(null, [another, { type: 'google', id: provider }]);
  await provision(fake.api, settings, { googleId: provider, create: true });
  assert.deepEqual(fake.saved[0].allowed_idps, [provider]);
});

test('a different provider, additional policy, public override or wider audience stops setup', async () => {
  for (const change of [
    a => a.allowed_idps.push('other'),
    a => { a.auto_redirect_to_identity = false; },
    a => { a.options_preflight_bypass = true; },
    a => { a.allow_authenticate_via_warp = true; },
    a => { a.http_only_cookie_attribute = false; },
    a => { a.session_duration = '168h'; },
    a => { a.assertion_alg = 'unsupported'; },
    a => { a.destinations[0].overrides = [{ behavior: 'public', path_pattern: '/assets/*' }]; },
    a => { a.destinations[0].uri += '/subpath'; },
    a => a.destinations.push({ type: 'public', uri: 'other.example.invalid' }),
    a => a.policies.push({ decision: 'bypass' }),
    a => { a.policies = []; },
    a => { a.policies[0].decision = 'bypass'; },
    a => { a.policies[0].session_duration = '48h'; },
    a => { a.policies[0].account_id = '9'.repeat(32); },
    a => { a.policies[0].policy_resolution_account_id = '9'.repeat(32); },
    a => { a.policies[0].require = []; },
    a => { a.policies[0].require[0].login_method.id = 'other'; },
    a => { a.policies[0].include[0] = { everyone: {} }; },
    a => { a.policies[0].include[0].email.email = 'other@example.invalid'; },
    a => a.policies[0].include.push({ email_domain: { domain: 'example.invalid' } }),
    a => { a.aud = ''; }
  ]) {
    const candidate = app();
    change(candidate);
    const fake = fixture(candidate);
    await assert.rejects(provision(fake.api, settings, { create: true }), SetupError);
    assert.deepEqual(fake.writes, []);
  }
});

test('a saved policy link is checked against the selected account and provider on each run', async () => {
  const fake = fixture();
  await provision(fake.api, settings, { create: true });
  const policy = fake.policies[0];
  policy.account_id = account;
  policy.policy_resolution_account_id = account;
  await provision(fake.api, settings);
  policy.require = [{ login_method: { id: '9'.repeat(32) } }];
  await assert.rejects(provision(fake.api, settings), /Require/);
  assert.deepEqual(fake.writes, ['policies', 'apps']);
});

test('a retry after a lost policy reply safely reuses the same unassigned policy', async () => {
  const fake = fixture();
  const create = fake.api.createPolicy;
  fake.api.createPolicy = async data => {
    await create(data);
    throw new SetupError('Lost response');
  };
  await assert.rejects(provision(fake.api, settings, { create: true }), /Lost response/);
  assert.deepEqual(fake.writes, ['policies']);
  assert.equal(fake.saved.length, 0);
  await provision(fake.api, settings, { create: true });
  assert.deepEqual(fake.writes, ['policies', 'apps']);
  assert.equal(fake.policies.length, 1);
});

test('the setup tool leaves conflicting policies and concurrent hostname changes alone', async () => {
  for (const change of [
    fake => { fake.policies[0].app_count = 1; },
    fake => { fake.policies[0].decision = 'bypass'; },
    fake => { fake.policies.push({ ...fake.policies[0], id: provider }); },
    fake => { fake.policies[0].include = [{ everyone: {} }]; },
    fake => { fake.policies[0].require = []; },
    fake => { fake.policies[0].session_duration = '24h'; }
  ]) {
    const fake = fixture();
    fake.policies.push({ ...googlePolicy(settings, provider), id: policyId, app_count: 0 });
    change(fake);
    await assert.rejects(provision(fake.api, settings, { create: true }), SetupError);
    assert.deepEqual(fake.writes, []);
  }
  const fake = fixture();
  const create = fake.api.createPolicy;
  fake.api.createPolicy = data => {
    fake.saved.push({ domain: host + '/assets' });
    return create(data);
  };
  await assert.rejects(provision(fake.api, settings, { create: true }), /hostname changed/);
  assert.deepEqual(fake.writes, ['policies']);
});

test('overlapping apps and wildcard or path targets are never overwritten', async () => {
  for (const domain of ['*.example.invalid', host + '/other', 'salon-*.example.invalid']) {
    const fake = fixture(app());
    fake.saved.push({ domain });
    await assert.rejects(provision(fake.api, settings, { create: true }), /overlapping/);
    assert.deepEqual(fake.writes, []);
  }
  for (const bad of ['example.invalid', '*.example.invalid', 'https://' + host, host + '/sale',
    host + ':1234', 'demo.workers.dev', '127.0.0.1', 'a..b.invalid']) {
    assert.throws(() => ownerSettings({ host: bad, operator }), SetupError);
  }
  assert.throws(() => ownerSettings({ host, operator, helper: operator }), SetupError);
});

test('all pages are checked and Cloudflare errors never disclose the response or input', async () => {
  const paged = cloudflare(account, 'simulated', async url => {
    const page = Number(new URL(url).searchParams.get('page'));
    return Response.json({ success: true, result: [page], result_info: { total_count: 2, total_pages: 2, page } });
  });
  assert.deepEqual(await paged.list('apps'), [1, 2]);
  for (const send of [
    async () => Response.json({ success: false, errors: [{ message: operator }] }, { status: 403 }),
    async () => { throw new Error('simulated ' + operator); }
  ]) {
    const api = cloudflare(account, 'simulated', send);
    await assert.rejects(provision(api, settings), error => {
      assert.ok(error instanceof SetupError);
      assert.doesNotMatch(error.message, /simulated|@/);
      return true;
    });
  }
});

test('only the existing testing Worker gets login settings and only after checking Access', async () => {
  const { bindings } = await provision(fixture(app()).api, settings);
  let names = [];
  const writes = [];
  let checks = 0;
  const run = async (target, values) => {
    assert.equal(target, account);
    if (!values) { checks++; return names; }
    writes.push(values);
    names = [...new Set([...names, ...Object.keys(values)])];
  };
  await assert.rejects(installSettings(account, bindings, run), /fixture/);
  assert.deepEqual(writes, []);
  const materials = Object.fromEntries(fixtureNames.map(key => [key, 'test']));
  await assert.rejects(installSettings(account, { PLAYGROUND_CERTIFICATE: 'only' }, run), /whole/);
  await assert.rejects(installSettings(account, { ...materials, PLAYGROUND_ROOT: 'x'.repeat(5001) }, run), /Invalid/);
  await installSettings(account, materials, run);
  await installSettings(account, bindings, run);
  assert.equal(checks, 7);
  assert.deepEqual(writes, [materials, bindings]);
  const sole = { ...bindings, ACCESS_USERS: operator };
  delete sole.SUPPORT_USER;
  await assert.rejects(installSettings(account, sole, run), /helper/);
  await assert.rejects(installSettings(account, { ...bindings, ACCESS_AUD: null }, run), /Invalid/);
  await assert.rejects(installSettings(account, { ...bindings, ...materials }, run), /separately/);
  names.push('UNRELATED');
  await assert.rejects(installSettings(account, bindings, run), /Unexpected/);
  assert.deepEqual(writes, [materials, bindings]);
});

test('failed Worker checks stop setup without creating or silently claiming a successful update', async () => {
  const { bindings } = await provision(fixture(app()).api, settings);
  let writes = 0;
  await assert.rejects(installSettings(account, bindings, async (_, values) => {
    if (values) writes++;
    throw new SetupError('Missing Worker');
  }), /Missing Worker/);
  assert.equal(writes, 0);
  await assert.rejects(installSettings(account, bindings, async (_, values) => {
    if (values) writes++;
    return fixtureNames;
  }), /not confirmed/);
  assert.equal(writes, 1);
});

test('developer credentials fit the 5 KB per-variable budget including encoding overhead', () => {
  const example = {
    certificate: { raw: Buffer.alloc(1037) }, issuer: { raw: Buffer.alloc(1820) },
    root: { raw: Buffer.alloc(1479) }, key: { export: () => Buffer.alloc(1216) }
  };
  const values = testBindings(example);
  assert.deepEqual(Object.keys(values), fixtureNames);
  assert.ok(Object.values(values).every(validSize));
  assert.ok(Buffer.byteLength(JSON.stringify(values)) > 5000);
  assert.ok(validSize('č'.repeat(2500)));
  assert.ok(!validSize('č'.repeat(2501)));
  assert.throws(() => testBindings({ ...example, root: { raw: Buffer.alloc(3751) } }), /sizes/);
});
