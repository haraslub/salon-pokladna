import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { SetupError } from '../cloudflare/access.js';
import { siteSettings } from '../cloudflare/site.js';
import { checkConfig, operate } from '../cloudflare/register/control.js';
import { collect, preferences } from '../cloudflare/register/owner.js';
import { checkCertificate, extract, fromOwner, publishedCAs } from '../cloudflare/register/certificate.js';
import { kit, menu, unlockKit, lockKit, marker, saveKit, privateFile } from '../cloudflare/register/kit.js';
import { targets, settings } from '../register/settings.js';
import { authorities } from '../register/pins.js';
import { config, synthetic, simulator, decode, localPins } from '../scripts/register-test/simulator.js';
import { fakeCloud } from '../scripts/register-test/cloud.js';

const at = Date.parse('2026-12-22T11:00:00Z');
const data = synthetic(at);
const original = { ...authorities };
Object.assign(authorities, localPins(data));
after(() => Object.assign(authorities, original));
const current = () => at;
const team = 'example-team';
const operator = 'register@example.invalid';
const token = 'synthetic-only';
const salePrices = 'služba;Masáž;99,50;ano\nprodukt;Krém;250;ne';
const seller = { name: 'Fiktivní salon', address: 'Ukázková 1, Praha', ico: '00000000' };
const fields = { ...config, operator, seller, team, host: 'zkouska-salon.example.invalid', account: '19-123/9999' };
const make = () => kit('rehearsal', fields);
const answers = (...values) => async () => values.shift() ?? '';

test('owner setup defaults to an empty live price list and supports reviewed Czech prices and cash only', async () => {
  const values = [operator, operator, config.eic, config.unit, config.unit, seller.name, seller.ico, seller.address];
  const existing = { host: 'other.example.invalid', team };
  const draft = await collect('live', answers(...values, '', ''), () => {}, existing);
  assert.equal(draft.prices.items.length, 0);
  assert.equal(draft.register.iban, null);
  assert.equal(draft.site.host, 'pokladna-salon.example.invalid');
  const filled = await collect('live', answers(...values, fields.account, fields.account, '/fixture.csv'), () => {},
    existing, async () => Buffer.from(salePrices));
  assert.equal(filled.prices.items[0].price, 9950);
  assert.equal(filled.register.iban, 'CZ3699990000190000000123');
  assert.deepEqual(filled.prices.favourites, [1]);
  assert.throws(() => menu('služba;Špatná cena;0'), SetupError);
  assert.throws(() => menu('služba;A;1;ano\n'.repeat(5)), SetupError);
  assert.throws(() => kit('live', fields), SetupError);
  assert.throws(() => kit('rehearsal', { ...fields, account: 'bad' }), SetupError);
  assert.throws(() => kit('rehearsal', { ...fields, unit: '0' }), SetupError);
  assert.throws(() => kit('rehearsal', { ...fields, operator: 'test,test' }), SetupError);
});

test('preparation and legacy certificate checks identify the right input before asking for secrets', async () => {
  const setup = { host: 'other.example.invalid', team };
  const input = [operator, operator, config.eic, config.unit, config.unit, seller.name, seller.ico, seller.address];
  await assert.rejects(collect('live', answers(...input, '', '/fixture.csv'), () => {}, setup,
    async () => Buffer.from([255, 254])), /UTF-8/);
  for (const [invalid, message] of [[{ eic: 'CZ' }, /EIČ/], [{ unit: '0' }, /jednotky/],
    [{ seller: { ...seller, ico: '1' } }, /IČO/], [{ seller: { ...seller, address: '' } }, /adresu/]]) {
    assert.throws(() => kit('rehearsal', { ...fields, ...invalid }), message);
  }
  const { custody, ...legacy } = make();
  await assert.rejects(fromOwner(legacy, {}, async () => assert.fail('Unexpected certificate prompt')), /podpisové služby/);
  assert.equal(marker(legacy), marker({ ...legacy, custody }));
});

test('owner kit remains outside Git, protected against changes and cannot be replaced by accident', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'salon-test-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const path = join(folder, 'fixture.owner');
  const record = make();
  const pass = randomBytes(22).toString('hex');
  const sealed = await saveKit(record, pass, null, path);
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  assert.equal((await privateFile(path, 32768, true)).toString(), sealed);
  for (const value of [pass, record.recovery, record.register.eic, record.operator]) assert.ok(!sealed.includes(value));
  assert.equal(unlockKit(sealed, pass, 'rehearsal').register.register, record.register.register);
  assert.throws(() => unlockKit(sealed, pass, 'live'), SetupError);
  assert.throws(() => unlockKit(sealed, pass + 'x', 'rehearsal'), SetupError);
  const changed = sealed.slice(0, -18) + (sealed.at(-18) === 'A' ? 'B' : 'A') + sealed.slice(-17);
  assert.throws(() => unlockKit(changed, pass, 'rehearsal'), SetupError);
  assert.throws(() => lockKit(record, 'short'), SetupError);
  await assert.rejects(saveKit(record, pass, null, path), { code: 'EEXIST' });
  const next = { ...record, generation: 2 };
  const saved = await saveKit(next, pass, sealed, path);
  assert.equal(unlockKit(saved, pass, 'rehearsal').generation, 2);
  await assert.rejects(saveKit(record, pass, sealed, path), /mezitím změnilo/);
  assert.deepEqual(await readdir(folder), ['fixture.owner']);
  assert.equal((await privateFile(path, 32768, true)).toString(), saved);
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  assert.equal(marker(record), marker(next));
});

test('unattended or malformed commands never prompt for real secrets or send a request', async () => {
  for (const argv of [[], ['--help'], ['live', 'enable'], ['live', 'install', 'forbidden']]) {
    const run = spawnSync(process.execPath, ['cloudflare/register/owner.js', ...argv], { encoding: 'utf8' });
    assert.equal(run.status, argv.length <= 1 ? 0 : 1);
    assert.ok(!(run.stdout + run.stderr).includes('forbidden'));
  }
  for (const stage of ['live', 'rehearsal']) {
    const config = JSON.parse(await readFile('cloudflare/register/' + stage + '.jsonc'));
    const signer = JSON.parse(await readFile('cloudflare/register/sign-' + stage + '.jsonc'));
    checkConfig(stage, signer, true);
    for (const change of [{ name: config.name }, { services: [] }, { routes: [] }, { preview_urls: true },
      { main: config.main }, { observability: { enabled: true } }, { compatibility_flags: ['nodejs_compat'] }]) {
      assert.throws(() => checkConfig(stage, { ...signer, ...change }, true));
    }
    checkConfig(stage, config);
    for (const change of [{ name: 'salon-eet-playground' }, { workers_dev: true }, { preview_urls: true },
      { route: 'example.invalid' }, { define: { SALON_RELEASE: '"wrong"' } },
      { assets: { ...config.assets, run_worker_first: false } }, { migrations: [] },
      { services: [{ binding: 'FISCAL', service: signer.name }] }]) {
      assert.throws(() => checkConfig(stage, { ...config, ...change }));
    }
  }
});

test('disposable PKCS#12 unlocks only with its own password, pinned chain and matching EIČ', async t => {
  const input = decode(data.p12);
  const credentials = extract(input, 'fixture');
  assert.ok(input.every(byte => byte === 0));
  assert.ok(credentials.SIGNING_KEY === data.cashKey && credentials.CERTIFICATE === data.cash);
  assert.throws(() => extract(decode(data.p12), 'incorrect'), SetupError);
  const server = simulator(data);
  t.mock.method(globalThis, 'fetch', server.fetch);
  const parts = { ...credentials, ...await publishedCAs() };
  const owner = make();
  const bindings = { ACCESS_AUD: 'a'.repeat(64) };
  const checked = await checkCertificate(owner, bindings, parts, current);
  assert.equal(checked.channel.usable(), true);
  assert.equal(server.requests.length, 0);
  owner.register.eic = 'CZ11111111';
  await assert.rejects(checkCertificate(owner, bindings, parts, current));
  assert.equal(server.requests.length, 0);
});

function control(t, owner = make(), fixture = data, now = current) {
  const site = siteSettings(owner.site);
  const { current: saved, tasks, request, messages, writes } = fakeCloud(site, targets[owner.stage].worker, token);
  const server = simulator(fixture);
  t.mock.method(globalThis, 'fetch', server.fetch);
  let replacement;
  const opts = { token, now, deploy: tasks, info: message => messages.push(message),
    save: async values => { replacement = values; },
    request: (url, opts) => url.startsWith('https://' + site.host + '/') ?
      Response.redirect(site.origin + '/cdn-cgi/access/login/' + site.host, 302) : request(url, opts),
    getCertificate: async (owner, bindings) => checkCertificate(owner, bindings,
      { ...extract(decode(fixture.p12), 'fixture'), ...await publishedCAs() }, now) };
  const run = (action, ...input) => operate(action, owner, { ...opts, ask: answers(...input) });
  return { owner, run, opts, server, saved, messages, writes, replacement: () => replacement };
}

test('an optional dashboard receives its own approved Google identity without a second operator', async t => {
  const admin = 'manager@example.invalid';
  const site = { host: 'other.example.invalid', team };
  await assert.rejects(collect('rehearsal', answers(operator, operator, operator, operator),
    () => {}, site, undefined, true), SetupError);
  const owner = await collect('rehearsal', answers(operator, operator, admin, admin, 'SPRAVCE',
    config.eic, config.unit, config.unit, seller.name, seller.ico, seller.address), () => {}, site, undefined, true);
  const { run, saved } = control(t, owner);
  await run('install', 'INSTALOVAT');
  await run('status');
  assert.deepEqual(saved.policies[0].include, [operator, admin].map(email => ({ email: { email } })));
  assert.equal(saved.values.ACCESS_USERS, operator);
  assert.equal(saved.values.SUPPORT_USER, undefined);
  assert.equal(settings(owner.stage, saved.values).administrator, admin);
});

test('simulated installation is closed, requires Google, verifies format separately and has an emergency stop', async t => {
  const { run, saved, writes, messages, server, owner, replacement } = control(t);
  await assert.rejects(run('install', 'no'), SetupError);
  assert.deepEqual(writes, []);
  await run('install', 'INSTALOVAT');
  assert.deepEqual(writes, ['policy', 'app', 'deploy', 'signer', 'login', 'domain']);
  assert.equal(saved.apps[0].name, 'Salon · Zkouška s úřadem');
  assert.equal(saved.domains[0].service, 'salon-eet-rehearsal');
  assert.deepEqual(saved.policies[0].include, [{ email: { email: operator } }]);
  assert.equal(saved.signerValues.SIGNING_KEY, 'unconfigured');
  assert.ok(!settings(owner.stage, saved.values).armed);
  await run('status');
  await assert.rejects(run('install', 'INSTALOVAT'), SetupError);
  await assert.rejects(run('enable', 'cancel'), SetupError);
  assert.equal(server.requests.length, 0);
  await assert.rejects(run('enable', 'OVERIT FORMAT', 'SPUSTIT EET'), SetupError);
  assert.equal(server.requests.length, 1);
  assert.equal(server.requests[0].header.overeni, 'true');
  assert.equal(server.results.size, 0);
  assert.ok(!settings(owner.stage, saved.values).armed);
  await run('enable', 'OVERIT FORMAT', 'SPUSTIT ZKOUSKU');
  assert.ok(settings(owner.stage, saved.values).armed);
  assert.ok(saved.signerValues.SIGNING_KEY === data.cashKey);
  assert.ok(!JSON.stringify(saved.values).includes(data.cashKey));
  assert.ok(!JSON.stringify(saved.values).includes(owner.custody));
  assert.equal(saved.values.SIGNING_KEY, undefined);
  assert.equal(saved.values.CERTIFICATE, undefined);
  assert.equal(server.results.size, 0);
  await run('pause', 'POZASTAVIT');
  assert.ok(!settings(owner.stage, saved.values).armed);
  assert.equal(saved.signerValues.SIGNING_KEY, 'unconfigured');
  await run('replace', 'NOVY TELEFON');
  assert.equal(saved.values.PHONE_GENERATION, '2');
  assert.equal(replacement().generation, 2);
  assert.equal(replacement().register.register, owner.register.register);
  for (const value of [operator, owner.register.eic, owner.recovery, token, data.cashKey, data.cash]) {
    assert.ok(!messages.join(' ').includes(value));
  }
});

for (const timing of ['before', 'after']) {
  test('replacement resumes the same phone generation after loss ' + timing + ' remote update', async t => {
    const { run, saved, opts, replacement, messages } = control(t);
    await run('install', 'INSTALOVAT');
    const original = opts.deploy.secrets;
    opts.deploy.secrets = async (account, values) => {
      if (!values) return original(account);
      if (timing === 'after') await original(account, values);
      throw new Error('Simulated outage');
    };
    await assert.rejects(run('replace', 'NOVY TELEFON'), /Simulated outage/);
    const partial = replacement();
    assert.equal(partial.generation, 1);
    assert.equal(partial.replacing, true);
    assert.equal(saved.values.PHONE_GENERATION, timing === 'before' ? '1' : '2');
    opts.deploy.secrets = original;
    await operate('status', partial, opts);
    assert.ok(messages.some(text => text.includes('Výměna telefonu není potvrzená')));
    await assert.rejects(operate('enable', partial, opts), /Výměna telefonu/);
    await operate('replace', partial, { ...opts, ask: answers('NOVY TELEFON') });
    assert.equal(replacement().generation, 2);
    assert.equal(replacement().replacing, undefined);
    assert.equal(saved.values.PHONE_GENERATION, '2');
    assert.equal(saved.values.SALON_GATE, 'closed');
  });
}

test('a missing generation marker stops activation and replacement but preserves emergency pause', async t => {
  const { run, saved, server } = control(t);
  await run('install', 'INSTALOVAT');
  delete saved.values.SALON_PHONE_1;
  await assert.rejects(run('enable', 'OVERIT FORMAT', 'SPUSTIT ZKOUSKU'), SetupError);
  await assert.rejects(run('replace', 'NOVY TELEFON'), SetupError);
  assert.equal(server.requests.length, 0);
  await run('pause', 'POZASTAVIT');
  assert.equal(saved.values.SALON_GATE, 'closed');
  assert.equal(saved.values.PHONE_GENERATION, '1');
});

test('an older owner backup cannot activate or reuse an earlier phone generation', async t => {
  const { run, saved, opts, replacement, server } = control(t);
  await run('install', 'INSTALOVAT');
  await run('replace', 'NOVY TELEFON');
  const second = replacement();
  await assert.rejects(run('replace', 'NOVY TELEFON'), SetupError);
  await assert.rejects(run('enable', 'OVERIT FORMAT', 'SPUSTIT ZKOUSKU'), SetupError);
  assert.equal(server.requests.length, 0);
  assert.equal(saved.values.PHONE_GENERATION, '2');
  await operate('replace', second, { ...opts, ask: answers('NOVY TELEFON') });
  assert.equal(saved.values.PHONE_GENERATION, '3');
  await assert.rejects(operate('status', second, opts), SetupError);
  await operate('status', replacement(), opts);
});

test('owner control refuses a different encrypted kit, unverified login and the wrong calendar', async t => {
  const { owner, run, saved, server, opts } = control(t);
  await run('install', 'INSTALOVAT');
  const ask = answers('OVERIT FORMAT', 'SPUSTIT ZKOUSKU');
  await assert.rejects(operate('enable', owner, { ...opts, ask, now: () => Date.UTC(2027, 0, 5) }), SetupError);
  await assert.rejects(operate('enable', make(), { ...opts, ask }), SetupError);
  saved.policies[0].include.push({ email: { email: 'someone@example.invalid' } });
  await assert.rejects(run('enable', 'OVERIT FORMAT', 'SPUSTIT ZKOUSKU'), SetupError);
  assert.equal(server.requests.length, 0);
  assert.equal(saved.signerValues.SIGNING_KEY, 'unconfigured');
});

test('January activation needs its own approval and matching identity after the format check', async t => {
  const when = () => Date.parse('2027-01-03T11:00:00Z');
  const fixture = synthetic(when());
  Object.assign(authorities, localPins(fixture));
  t.after(() => Object.assign(authorities, localPins(data)));
  const owner = kit('live', { ...fields, host: 'pokladna-salon.example.invalid' });
  const { run, saved, server, opts } = control(t, owner, fixture, when);
  await run('install', 'INSTALOVAT');
  assert.equal(saved.domains[0].service, 'salon-eet-live');
  assert.equal(saved.values.SALON_GATE, 'closed');
  await assert.rejects(operate('enable', owner, { ...opts, now: current,
    ask: answers('OVERIT FORMAT', 'SPUSTIT EET') }), SetupError);
  assert.equal(server.requests.length, 0);
  await assert.rejects(run('enable', 'OVERIT FORMAT', 'SPUSTIT ZKOUSKU'), SetupError);
  server.plans.push({ warnings: [4] });
  await assert.rejects(run('enable', 'OVERIT FORMAT', 'SPUSTIT EET'), SetupError);
  assert.equal(saved.signerValues.SIGNING_KEY, 'unconfigured');
  const onPrompt = async label => {
    if (label.endsWith('OVERIT FORMAT')) return 'OVERIT FORMAT';
    saved.apps[0].aud = 'a'.repeat(64);
    return 'SPUSTIT EET';
  };
  await assert.rejects(operate('enable', owner, { ...opts, ask: onPrompt }), SetupError);
  assert.equal(saved.signerValues.SIGNING_KEY, 'unconfigured');
  saved.apps[0].aud = 'f'.repeat(64);
  await run('enable', 'OVERIT FORMAT', 'SPUSTIT EET');
  assert.ok(settings('live', saved.values).armed);
  assert.equal(server.results.size, 0);
  assert.equal(server.requests.length, 4);
  assert.ok(server.requests.every(req => req.header.overeni === 'true' && req.sale.celk_trzba === '1.00'));
});

test('install fails before writing on incomplete MFA, enforcement or administrator evidence', async t => {
  const { run, saved, writes, opts, owner } = control(t);
  const [admin] = saved.members;
  for (const members of [[], [admin, admin], [{ ...admin, status: 'pending' }], [{ ...admin, user: {} }],
    [{ ...admin, roles: [] }], [{ ...admin, user: { two_factor_authentication_enabled: false } }]]) {
    saved.members = members;
    await assert.rejects(run('install', 'INSTALOVAT'), SetupError);
  }
  saved.members = [admin];
  for (const enforcement of [false, null, undefined]) {
    saved.enforcement = enforcement;
    await assert.rejects(run('install', 'INSTALOVAT'), SetupError);
  }
  saved.enforcement = true;
  await assert.rejects(operate('install', owner, { ...opts, ask: async () => {
    saved.enforcement = false;
    return 'INSTALOVAT';
  } }), SetupError);
  assert.deepEqual(writes, []);
});

test('equivalent flag orders identify the same release and domain environments stay distinct', async t => {
  const { run, saved, writes } = control(t);
  saved.metadata.compatibility_flags.reverse();
  await run('install', 'INSTALOVAT');
  assert.equal(saved.domains[0].environment, 'production');
  await run('status');
  const changes = writes.length;
  saved.domains[0].environment = 'staging';
  await assert.rejects(run('status'), SetupError);
  await assert.rejects(run('pause', 'POZASTAVIT'), SetupError);
  assert.equal(writes.length, changes);
});

test('unexpected signer routing, binding or logging prevents activation before a format request', async t => {
  const { run, saved, server, writes } = control(t);
  await run('install', 'INSTALOVAT');
  const installed = writes.length;
  for (const patch of [
    { fiscal: { ...saved.fiscal, entrypoint: 'DifferentService' } },
    { fiscal: { ...saved.fiscal, service: targets.live.signer } },
    { fiscal: { ...saved.fiscal, environment: 'preview' } },
    { extra: [{ type: 'plain_text', name: 'UNEXPECTED' }] },
    { extra: [{ type: 'service', name: 'EXTRA', service: targets.live.worker }] },
    { metadata: { ...saved.metadata, logpush: true } },
    { metadata: { ...saved.metadata, logpush: undefined } },
    { metadata: { ...saved.metadata, tail_consumers: null } },
    { metadata: { ...saved.metadata, tail_consumers: [{ service: 'sample' }] } },
    { metadata: { ...saved.metadata, observability: { enabled: true } } },
    { metadata: { ...saved.metadata, compatibility_flags: ['nodejs_compat'] } },
    { metadata: { ...saved.metadata, compatibility_flags: ['nodejs_compat', 'nodejs_compat'] } },
    { signerPreview: { enabled: false, previews_enabled: true } },
    { signerPreview: { enabled: true, previews_enabled: false } },
    { domains: [...saved.domains, { hostname: 'signer.example.invalid', service: targets.rehearsal.signer }] },
    { routes: [{ pattern: 'elsewhere.example.invalid/*', script: targets.rehearsal.signer }] },
    { signerValues: { ...saved.signerValues, ACCESS_USERS: operator } },
    { values: { ...saved.values, SIGNING_KEY: 'unconfigured' } }
  ]) {
    const field = Object.keys(patch)[0];
    const previous = saved[field];
    Object.assign(saved, patch);
    await assert.rejects(run('enable', 'OVERIT FORMAT', 'SPUSTIT ZKOUSKU'), SetupError);
    saved[field] = previous;
  }
  assert.equal(server.requests.length, 0);
  assert.equal(writes.length, installed);
});

test('emergency pause still closes both known Workers when routing and Access need repair', async t => {
  const { run, saved, writes, server } = control(t);
  await run('install', 'INSTALOVAT');
  await run('enable', 'OVERIT FORMAT', 'SPUSTIT ZKOUSKU');
  saved.routes = [{ pattern: 'elsewhere.example.invalid/*', script: targets.rehearsal.signer }];
  const before = writes.length;
  await assert.rejects(run('enable', 'OVERIT FORMAT', 'SPUSTIT ZKOUSKU'), SetupError);
  await assert.rejects(run('replace', 'NOVY TELEFON'), SetupError);
  await run('pause', 'POZASTAVIT');
  assert.deepEqual(writes.slice(before), ['fixture', 'signer']);
  assert.equal(saved.values.SALON_GATE, 'closed');
  assert.equal(saved.signerValues.SIGNER_GATE, 'unconfigured');
  saved.providers = [];
  saved.subdomain.enabled = true;
  saved.enforcement = false;
  await run('pause', 'POZASTAVIT');
  assert.equal(saved.values.PHONE_GENERATION, '1');
  assert.equal(server.requests.length, 1);
});

test('pause verifies its fixed destination before and after consent and refuses another owner', async t => {
  const { owner, run, opts, saved, writes } = control(t);
  await run('install', 'INSTALOVAT');
  const before = writes.length;
  await assert.rejects(operate('pause', make(), { ...opts, ask: answers('POZASTAVIT') }), SetupError);
  await assert.rejects(run('pause', 'SPUSTIT ZKOUSKU'), SetupError);
  await assert.rejects(operate('pause', owner, { ...opts, ask: async () => {
    saved.domains[0].service = targets.live.worker;
    return 'POZASTAVIT';
  } }), SetupError);
  assert.equal(writes.length, before);
});

test('a different private marker cannot stop the public pause or receive a signer write', async t => {
  const { owner, run, saved, writes } = control(t);
  await run('install', 'INSTALOVAT');
  await run('enable', 'OVERIT FORMAT', 'SPUSTIT ZKOUSKU');
  const before = writes.length;
  delete saved.signerValues[marker(owner)];
  await assert.rejects(run('pause', 'POZASTAVIT'), /podpisové služby/);
  assert.equal(saved.values.SALON_GATE, 'closed');
  assert.deepEqual(writes.slice(before), ['fixture']);
});

test('MFA is rechecked before each activation write while emergency pause remains available', async t => {
  const { run, saved, opts, owner } = control(t);
  await run('install', 'INSTALOVAT');
  await assert.rejects(operate('enable', owner, { ...opts, ask: async prompt => {
    if (prompt.endsWith('OVERIT FORMAT')) return 'OVERIT FORMAT';
    saved.enforcement = false;
    return 'SPUSTIT ZKOUSKU';
  } }), SetupError);
  assert.ok(saved.signerValues.SIGNING_KEY === 'unconfigured');
  saved.enforcement = true;
  const original = opts.deploy.signerSecrets;
  opts.deploy.signerSecrets = async (account, values) => {
    const result = await original(account, values);
    if (values) saved.members[0].user.two_factor_authentication_enabled = false;
    return result;
  };
  await assert.rejects(run('enable', 'OVERIT FORMAT', 'SPUSTIT ZKOUSKU'), /oba Workery.*pause/);
  assert.equal(saved.values.SALON_GATE, 'closed');
  assert.ok(saved.signerValues.SIGNING_KEY === data.cashKey);
  await run('pause', 'POZASTAVIT');
  assert.ok(saved.signerValues.SIGNING_KEY === 'unconfigured');
  assert.equal(saved.values.SIGNER_REF, 'unconfigured');
});

test('invalid web settings stop activation before the first private write or format request', async t => {
  const { run, saved, opts, server } = control(t);
  await run('install', 'INSTALOVAT');
  const original = opts.getCertificate;
  opts.getCertificate = async (...args) => {
    const candidate = await original(...args);
    candidate.values.UNEXPECTED = 'extra';
    return candidate;
  };
  await assert.rejects(run('enable', 'OVERIT FORMAT', 'SPUSTIT ZKOUSKU'), SetupError);
  assert.equal(server.requests.length, 0);
  assert.equal(saved.signerValues.SIGNING_KEY, 'unconfigured');
});

for (const reason of ['lost signer reply', 'period ended', 'lost web reply']) {
  test('uncertain activation identifies both services and offers pause after ' + reason, async t => {
    const { run, saved, opts, server } = control(t);
    await run('install', 'INSTALOVAT');
    let updated = false;
    opts.now = () => updated && reason === 'period ended' ? Date.UTC(2027, 0, 5) : at;
    const method = reason === 'lost web reply' ? 'secrets' : 'signerSecrets';
    const original = opts.deploy[method];
    opts.deploy[method] = async (account, values) => {
      const result = await original(account, values);
      if (values && !updated) {
        updated = true;
        if (reason !== 'period ended') throw new Error('simulated dropped response');
      }
      return result;
    };
    await assert.rejects(run('enable', 'OVERIT FORMAT', 'SPUSTIT ZKOUSKU'), /oba Workery.*pause/);
    assert.ok(updated);
    assert.equal(settings('rehearsal', saved.values).armed, reason === 'lost web reply');
    assert.ok(saved.signerValues.SIGNING_KEY === data.cashKey);
    await run('pause', 'POZASTAVIT');
    assert.equal(saved.values.SALON_GATE, 'closed');
    assert.equal(saved.signerValues.SIGNING_KEY, 'unconfigured');
    assert.equal(server.results.size, 0);
  });
}

test('owner explicitly opts in to a fixed HTTPS notification destination and live-only renewal', async t => {
  const alert = 'https://messages.example.invalid/private';
  const info = () => {};
  assert.deepEqual(await preferences('live', answers('', ''), info), { alert: 'off', automatic: false });
  assert.deepEqual(await preferences('live', answers(alert, 'UPOZORNENI', 'OBNOVOVAT'), info), { alert, automatic: true });
  assert.deepEqual(await preferences('rehearsal', answers('', 'OBNOVOVAT'), info), { alert: 'off', automatic: false });
  for (const args of [[alert, 'NO'], ['http://example.invalid/path'], ['', 'YES']]) {
    await assert.rejects(preferences('live', answers(...args), info), SetupError);
  }
  const { run, saved, opts, messages } = control(t);
  await run('install', 'INSTALOVAT');
  for (const choice of [{ automatic: true }, { automatic: 0 }, { alert: '' }]) {
    opts.preferences = async () => choice;
    await assert.rejects(run('enable', 'OVERIT FORMAT', 'SPUSTIT ZKOUSKU'), SetupError);
  }
  assert.ok(saved.signerValues.SIGNING_KEY === 'unconfigured');
  opts.preferences = async () => ({ alert });
  await run('enable', 'OVERIT FORMAT', 'SPUSTIT ZKOUSKU');
  const initial = saved.values.SIGNER_REF;
  assert.ok(saved.signerValues.ALERT_URL === alert);
  assert.ok(saved.signerValues.RENEWAL === 'manual');
  assert.ok(initial === saved.signerValues.SIGNER_GATE);
  assert.ok(!JSON.stringify(saved.values).includes(alert));
  assert.ok(!messages.join(' ').includes(alert));
  await run('pause', 'POZASTAVIT');
  await run('enable', 'OVERIT FORMAT', 'SPUSTIT ZKOUSKU');
  assert.ok(initial !== saved.values.SIGNER_REF);
});
