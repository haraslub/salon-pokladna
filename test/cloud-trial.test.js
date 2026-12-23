import { fakeCloud } from '../scripts/register-test/cloud.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { SetupError, management } from '../cloudflare/access.js';
import { tokenTemplate } from '../cloudflare/connect.js';
import { siteSettings } from '../cloudflare/site.js';
import { checkConfig, checkLogin, publicChecks, trialAccount } from '../cloudflare/trial.js';
import { workerName } from '../cloudflare/worker-settings.js';
import { fixtureNames } from '../cloudflare/fixture-binding.js';

const site = siteSettings({ host: 'salon.example.invalid', team: 'example-team' });
const operator = 'owner@example.invalid';
const account = 'a'.repeat(32);
const zone = 'b'.repeat(32);
const provider = 'c'.repeat(32);
const key = 'synthetic-only';
const fixture = Object.fromEntries(fixtureNames.map(name => [name, 'fixture']));
const login = site.origin + '/cdn-cgi/access/login/' + site.host;

function simulated() {
  const { current, tasks, request, messages, writes, reads } = fakeCloud(site, workerName, key);
  const inspect = trialAccount(site, operator, key, request);
  const connect = plan => plan.connect(tasks, fixture, text => messages.push(text));
  return { current, inspect, tasks, connect, writes, reads, messages };
}

test('one owner installation checks the signed-in team and connects the domain last, then a repeat is read only', async () => {
  const { current, inspect, connect, writes, messages } = simulated();
  const plan = await inspect();
  assert.equal(plan.connected, false);
  assert.deepEqual(writes, []);
  await connect(plan);
  assert.deepEqual(writes, ['policy', 'app', 'deploy', 'fixture', 'login', 'domain']);
  assert.deepEqual(current.values, { ...fixture, ACCESS_USERS: operator, SALON_HOST: site.host,
    ACCESS_TEAM: site.team, ACCESS_AUD: 'f'.repeat(64) });
  assert.deepEqual(current.policies[0].include, [{ email: { email: operator } }]);
  assert.deepEqual(current.policies[0].require, [{ login_method: { id: provider } }]);
  assert.deepEqual(current.domains, [{ hostname: site.host, service: workerName, zone_id: zone,
    environment: 'production', enabled: true, previews_enabled: false }]);
  assert.doesNotMatch(messages.join(' '), /synthetic-only|owner@|[a-f0-9]{32}/);
  assert.deepEqual(await inspect(), { connected: true });
  assert.equal(writes.length, 6);
  current.policies[0].include.push({ email: { email: 'helper@example.invalid' } });
  await assert.rejects(inspect(), SetupError);
  assert.equal(writes.length, 6);
});

test('missing Google, another team, overlaps, existing Workers and DNS conflicts stop before writes', async () => {
  for (const change of [
    c => { c.providers = []; },
    c => { c.team = 'another.cloudflareaccess.com'; },
    c => c.apps.push({ domain: site.host + '/records' }),
    c => c.domains.push({ hostname: site.host, service: 'other' }),
    c => c.domains.push({ hostname: 'other.example.invalid', service: workerName }),
    c => { c.secondPage = true; },
    c => c.dns.push({ name: site.host }),
    c => c.dns.push({ name: '*.example.invalid' }),
    c => c.routes.push({ pattern: '*example.invalid/api/*' }),
    c => c.routes.push({ pattern: 'https://*.example.invalid/*' }),
    c => c.routes.push({ pattern: 'other.example.invalid/*', script: workerName }),
    c => c.workers.push({ id: workerName })
  ]) {
    const { inspect, current, writes } = simulated();
    change(current);
    await assert.rejects(inspect(), SetupError);
    assert.deepEqual(writes, []);
  }
});

test('a concurrent change, additional user, failed upload or enabled preview leaves the domain untouched', async () => {
  for (const change of [
    f => f.current.dns.push({ name: site.host }),
    f => f.current.workers.push({ id: workerName }),
    f => { f.current.subdomain.enabled = true; },
    f => { f.current.subdomain.previews_enabled = true; },
    f => { f.current.values.OTHER = 'already present'; },
    f => { f.tasks.deploy = async () => { throw new SetupError('Test failure'); }; },
    ...[
      c => c.policies[0].include.push({ everyone: {} }),
      c => { c.apps[0].aud = 'b'.repeat(64); },
      c => { c.providers[0].id = '1'.repeat(32); },
      c => c.routes.push({ pattern: site.host + '/*' }),
      c => c.dns.push({ name: site.host }),
      c => { c.subdomain.previews_enabled = true; },
      c => { delete c.values.PLAYGROUND_KEY; }
    ].map(alter => f => {
      const save = f.tasks.secrets;
      f.tasks.secrets = async (account, values) => {
        const result = await save(account, values);
        if (values?.ACCESS_USERS) alter(f.current);
        return result;
      };
    })
  ]) {
    const f = simulated();
    const plan = await f.inspect();
    change(f);
    await assert.rejects(f.connect(plan), SetupError);
    assert.equal(f.writes.includes('domain'), false);
  }
});

test('anonymous live checks are scoped, use no credentials and never follow or output login links', async () => {
  const seen = [];
  await checkLogin(site, async (url, opts) => {
    assert.equal(opts.method, 'GET');
    assert.equal(opts.redirect, 'manual');
    assert.deepEqual(opts.headers, { Accept: 'text/html' });
    seen.push(url);
    return Response.redirect(login + '?metadata=private', 302);
  });
  assert.deepEqual(seen, publicChecks.map(path => 'https://' + site.host + path));
  for (const reply of [
    () => new Response('private'),
    () => new Response(null, { status: 403 }),
    () => Response.redirect('https://another.cloudflareaccess.com/cdn-cgi/access/login/' + site.host, 302),
    () => Response.redirect(login + '/private', 302),
    () => { throw new Error('private'); }
  ]) {
    await assert.rejects(checkLogin(site, reply), e => e instanceof SetupError && !e.message.includes('private'));
  }
});

test('one-time command requires an interactive owner and limits the configuration and permission request', async () => {
  for (const command of ['connect.js', 'setup-access.js']) {
    const child = spawnSync(process.execPath, [new URL('../cloudflare/' + command, import.meta.url).pathname,
      command === 'connect.js' ? '--connect' : '--create'], { encoding: 'utf8', input: 'unused' });
    assert.equal(child.status, 1);
    assert.match(child.stderr, /interactive/);
    assert.equal(child.stdout, '');
  }
  const config = JSON.parse(await readFile(new URL('../cloudflare/wrangler.jsonc', import.meta.url)));
  checkConfig(config);
  for (const change of [{ name: 'other' }, { workers_dev: true }, { preview_urls: true },
    { assets: {} }, { routes: ['elsewhere'] }, { observability: { enabled: true } }]) {
    assert.throws(() => checkConfig({ ...config, ...change }), SetupError);
  }
  const template = new URL(tokenTemplate());
  assert.equal(template.origin, 'https://dash.cloudflare.com');
  assert.equal(template.searchParams.get('to'), '/:account/api-tokens');
  const grants = JSON.parse(template.searchParams.get('permissionGroupKeys'));
  assert.deepEqual(grants.filter(r => r.type === 'edit').map(r => r.key), ['access', 'workers_scripts']);
  assert.deepEqual(grants.filter(r => r.type === 'read').map(r => r.key),
    ['access_acct', 'zone', 'dns', 'workers_routes']);
});

test('the owner API rejects unexpected changes and hides upstream errors', async () => {
  let calls = 0;
  const client = management(key, async () => {
    calls++;
    throw new Error(key + operator);
  });
  for (const path of ['zones/' + zone + '/dns_records', 'accounts/' + account + '/access/identity_providers',
    'https://elsewhere.invalid/accounts', 'accounts/../zones']) {
    await assert.rejects(client.write(path, {}), SetupError);
  }
  assert.equal(calls, 0);
  await assert.rejects(client.list('zones?name=example.invalid'), e =>
    e instanceof SetupError && /zone read/.test(e.message) && !e.message.includes(key) && !e.message.includes('example.invalid'));
  assert.equal(calls, 1);
});
