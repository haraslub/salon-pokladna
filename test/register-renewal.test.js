import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomUUID } from 'node:crypto';
import { authorityCall } from '../cloudflare/register/authority.js';
import { custody } from '../cloudflare/register/custody.js';
import { day, expiry, idle, renew, renewalNotice, InvalidRenewalCheckpoint } from '../cloudflare/register/renewal.js';
import { vault } from '../register/vault.js';
import { unwrap } from '../cloudflare/register/unwrap.js';
import { registerChannel } from '../register/channel.js';
import { authorities } from '../register/pins.js';
import { config, synthetic, simulator, localPins, material } from '../scripts/register-test/simulator.js';

const at = Date.parse('2027-01-03T11:00:00Z');
const data = synthetic(at, { renewal: true });
const before = { ...authorities };
Object.assign(authorities, localPins(data));
after(() => Object.assign(authorities, before));
const pair = { cert: data.cash, key: data.cashKey };
const replacement = { cert: data.renewed, key: data.renewedKey };
const id = randomUUID();
const privateToken = () => randomBytes(32).toString('hex');
const owner = { ...config, stage: 'live', register: 'SAL-0123456789AB', scope: privateToken(), reference: privateToken() };

function setup(t, phase = 'idle') {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const sql = (query, ...values) => db.prepare(query).all(...values);
  const key = privateToken();
  const open = () => custody(sql, owner, key);
  const store = open();
  assert.equal(store.active(), false);
  store.initialize(pair);
  assert.equal(open().active(), true);
  const server = simulator(data);
  t.mock.method(globalThis, 'fetch', server.fetch);
  const calls = [];
  let time = at;
  const state = () => open().read().state;
  if (phase !== 'idle') store.save({ ...state(), id, started: time, phase,
    ...(['ack', 'verify'].includes(phase) ? { previous: pair, pair: replacement } : {}) });
  const step = (reply, options = {}) => renew(state(), {
    stage: 'live', automatic: true, now: () => time, save: next => open().save(next),
    validate: candidate => registerChannel(owner, { ...material(data), ...candidate }, () => time).ready(),
    call: async (current, operation, requestId) => {
      calls.push(operation);
      assert.ok(current.cert === pair.cert && current.key === pair.key);
      assert.equal(requestId, operation === 'renew' ? null : id);
      if (reply instanceof Error) throw reply;
      return reply;
    }, ...options
  });
  const advance = () => { time = Math.max(time, state().due); };
  return { sql, key, open, store, state, step, advance, server, calls };
}

test('CA protocol binds the request ID, response type, bounds, JWT lifetime and polling delay', async () => {
  const status = (body, options) => authorityCall(pair, 'status', id, at, async (url, opts) => {
    assert.equal(url, 'https://ca.caeet.gov.cz/api/request/' + id + '/status');
    assert.equal(opts.redirect, 'error');
    assert.equal(opts.credentials, 'omit');
    assert.equal(opts.cache, 'no-store');
    assert.equal(opts.body, undefined);
    assert.ok(opts.headers.authorization.startsWith('Bearer '));
    return Response.json(body, options);
  });
  const waiting = { state: 'INPROCESS', reqId: id, pollAfterSeconds: 30 };
  assert.deepEqual(await status(waiting, { headers: { 'Retry-After': '60' } }), { state: 'INPROCESS', seconds: 60 });
  const later = new Date(at + 120000).toUTCString();
  assert.deepEqual(await status(waiting, { headers: { 'Retry-After': later } }), { state: 'INPROCESS', seconds: 120 });
  for (const change of [{ state: 'UNKNOWN' }, { reqId: randomUUID() }, { pollAfterSeconds: 0 },
    { pollAfterSeconds: 0.1 }, { details: 'x'.repeat(4096) }]) await assert.rejects(status({ ...waiting, ...change }));
  for (const options of [{ status: 201 },
    { headers: { 'content-type': 'text/plain' } }]) await assert.rejects(status(waiting, options));
  let attempts = 0;
  const send = async () => { attempts++; return Response.json({ reqId: id }, { status: 201 }); };
  assert.equal((await authorityCall(pair, 'renew', null, at, send)).id, id);
  for (const [command, requestId] of [['renew', id], ['status', '../other'], ['not-finished', null], ['toString', id]]) {
    await assert.rejects(authorityCall(pair, command, requestId, at, send));
  }
  await assert.rejects(authorityCall(pair, 'renew', null, expiry(pair), send));
  assert.equal(attempts, 1);
  for (const [operation, status] of [['claim-download', 204], ['ack-download', 200]]) {
    await assert.rejects(authorityCall(pair, operation, id, at, async () => new Response(null, { status })));
  }
});

test('a valid status delay survives a malformed header or a requested wait of more than one day', async t => {
  for (const [header, expected] of [['-1', 3600], ['not a date', 3600], ['90000', 90000],
    [new Date(at + 25 * 3600000).toUTCString(), 90000], ['9999999999999999999', null]]) {
    const { state, step } = setup(t, 'poll');
    let messages = 0;
    const call = (...args) => authorityCall(...args, async () => {
      messages++;
      return Response.json({ state: 'INPROCESS', reqId: id, pollAfterSeconds: 3600 },
        { headers: { 'Retry-After': header } });
    });
    await step(null, { call });
    assert.equal(state().phase, expected === null ? 'review' : 'poll');
    if (expected !== null) assert.equal(state().due, at + expected * 1000);
    await step(null, { call, now: () => at + 61000 });
    assert.equal(messages, 1);
  }
});

test('known renewal requests respect the longer of server delay and local backoff across restart', async t => {
  for (const phase of ['poll', 'claim', 'ack', 'verify']) {
    const { state, step, advance } = setup(t, phase);
    const requests = [];
    const status = ['claim', 'verify'].includes(phase) ? 503 : 429;
    const delay = status === 429 ? '3600' : new Date(at + 3600000).toUTCString();
    const call = (...args) => authorityCall(...args, async url => {
      requests.push(url.split('/').pop());
      return new Response(null, { status, headers: { 'Retry-After': delay } });
    });
    await step(null, { call });
    assert.equal(state().phase, phase === 'ack' ? 'verify' : phase);
    assert.equal(state().id, id);
    assert.equal(state().due, at + 3600000);
    assert.equal(state().failures, 1);
    await step(null, { call });
    assert.equal(requests.length, 1);
    advance();
    await step(null, { call: (...args) => authorityCall(...args,
      async () => new Response(null, { status: 503, headers: { 'Retry-After': '2' } })) });
    assert.equal(state().due, at + 3600000 + 2 * 60000);
  }
});

test('an uncertain first request stays stopped even when the server supplies a delay', async t => {
  const { step, state } = setup(t);
  let requests = 0;
  const call = (...args) => authorityCall(...args, async () => {
    requests++;
    return new Response(null, { status: 503, headers: { 'Retry-After': '120' } });
  });
  await step(null, { call });
  await step(null, { call, now: () => at + day });
  assert.equal(state().phase, 'uncertain');
  assert.equal(requests, 1);
});

test('repeated lost acknowledgements back off even when the intervening status check succeeds', async t => {
  const { state, step, advance, calls } = setup(t, 'claim');
  await step(data.replacement);
  for (const [i, minutes] of [1, 2, 4].entries()) {
    const due = state().due;
    advance();
    await step(new Error('lost'));
    assert.equal(state().phase, 'verify');
    assert.equal(state().failures, i + 1);
    assert.equal(state().due, due + minutes * 60000);
    advance();
    await step({ state: i < 2 ? 'DELIVERING' : 'FINISHED' });
  }
  assert.equal(state().phase, 'idle');
  assert.equal(state().failures, 0);
  assert.deepEqual(calls, ['claim-download', 'ack-download', 'status', 'ack-download', 'status', 'ack-download', 'status']);
});

test('a revoked previous certificate leaves the replacement in place for manual review', async t => {
  const { step, state, advance, calls, server } = setup(t, 'claim');
  await step(data.replacement);
  advance();
  await step(new Error('lost'));
  advance();
  server.lists.cashIssuer = data.cashRevoked;
  await step({ state: 'FINISHED' });
  assert.equal(state().phase, 'review');
  assert.equal(state().id, id);
  assert.equal(state().pair.cert, replacement.cert);
  assert.deepEqual(calls, ['claim-download', 'ack-download']);
});

test('manual mode suppresses idle retries but never discards an unresolved renewal intent', () => {
  const state = { ...idle(replacement), failures: 1 };
  assert.equal(renewalNotice(state, at, false), null);
  assert.equal(renewalNotice({ ...state, phase: 'uncertain' }, at, false), 'renewal');
  assert.equal(renewalNotice({ ...state, phase: 'poll', failures: 0, started: at }, at, false), 'renewal');
});

test('legacy container and certificate metadata must match before the independent chain and key check', () => {
  const response = data.replacement;
  const next = unwrap(response);
  assert.ok(next.key === replacement.key && next.cert === replacement.cert);
  for (const change of [{ sn: '0001' }, { state: 'ON_CRL' }, { revocationTime: 'yesterday' },
    { validFrom: '2027-01-03' }, { validTo: response.certificate.validFrom }]) {
    assert.throws(() => unwrap({ ...response, certificate: { ...response.certificate, ...change } }));
  }
  for (const change of [{ pkcs12: response.pkcs12 + '\n' }, { password: 'Badpass1' }, { pkcs12: 'AAAA' }]) {
    assert.throws(() => unwrap({ ...response, ...change }));
  }
  const credentials = { ...material(data), ...next };
  assert.throws(() => registerChannel({ ...owner, eic: 'CZ11111111' }, credentials, () => at));
  assert.throws(() => registerChannel(owner, { ...credentials, key: pair.key }, () => at));
});

test('automatic renewal stays off outside the live window, in rehearsal, without consent and before day 21', async t => {
  const { step, calls, state } = setup(t);
  assert.equal(state().due, expiry(pair) - 21 * day);
  const beforeLaunch = Date.UTC(2026, 11, 31, 22);
  assert.ok(state().due <= beforeLaunch);
  for (const options of [{ automatic: false }, { stage: 'rehearsal' }, { now: () => beforeLaunch }]) {
    await step({ id }, options);
  }
  // The expiry fixture is already within 21 days on launch day. Use an
  // independently later expiry to exercise the due-time guard in live mode.
  const future = idle(replacement);
  assert.ok(future.due > at);
  await renew(future, { stage: 'live', automatic: true, now: () => at, save: assert.fail,
    validate: assert.fail, call: assert.fail });
  assert.equal(renewalNotice(state(), at, false), 'expiry');
  assert.equal(renewalNotice(state(), at, true), null);
  assert.equal(renewalNotice(state(), expiry(pair) - 14 * day, true), 'expiry');
  await step({ id }, { now: () => expiry(pair) });
  assert.equal(state().phase, 'review');
  assert.equal(renewalNotice(state(), at, true), 'renewal');
  assert.deepEqual(calls, []);
});

test('the only renewal request has a durable intent, even on a lost response or failed local write', async t => {
  const { step, calls, state, store } = setup(t);
  const failure = new Error('test interruption');
  await assert.rejects(step({ id }, { save: () => { throw failure; } }), /interruption/);
  assert.deepEqual(calls, []);
  await assert.rejects(step({ id }, { save(next) {
    if (next.phase === 'poll') throw failure;
    store.save(next);
  } }), /interruption/);
  assert.equal(state().phase, 'uncertain');
  await step({ id });
  store.save(idle(pair));
  await step(failure);
  await step({ id });
  assert.deepEqual(calls, ['renew', 'renew']);
  assert.equal(state().phase, 'uncertain');
  assert.equal(renewalNotice(state(), at, true), 'renewal');
});

test('renewal survives restart at every transition and reconciles a lost final acknowledgement', async t => {
  const { step, state, advance, calls, open, sql, key } = setup(t);
  await step({ id });
  assert.equal(state().phase, 'poll');
  await step({ state: 'ISSUED' });
  assert.deepEqual(calls, ['renew']);
  advance();
  await step({ state: 'INPROCESS', seconds: 35 });
  assert.equal(state().due, at + 37000);
  advance();
  await step({ state: 'ISSUED' });
  advance();
  await assert.rejects(step(data.replacement, { save: () => { throw new Error('storage interrupted'); } }));
  assert.equal(state().phase, 'claim');
  assert.ok(state().pair.key === pair.key);
  await step(data.replacement);
  assert.ok(state().pair.key === replacement.key && state().previous.key === pair.key);
  assert.equal(state().phase, 'ack');
  const raw = JSON.stringify(sql('SELECT * FROM custody'));
  for (const secret of [pair.key, replacement.key, replacement.cert, key, id, data.replacement.password]) {
    assert.ok(!raw.includes(secret));
  }
  assert.throws(() => custody(sql, owner, privateToken()).read());
  assert.throws(() => custody(sql, { ...owner, scope: privateToken() }, key).read());
  advance();
  await step(new Error('lost acknowledgement'));
  assert.equal(state().phase, 'verify');
  advance();
  await step({ state: 'FINISHED' });
  assert.deepEqual(calls, ['renew', 'status', 'status', 'claim-download', 'claim-download', 'ack-download', 'status']);
  assert.equal(state().phase, 'idle');
  assert.ok(!state().previous && !state().id);
  open().initialize(pair);
  assert.ok(state().pair.key === replacement.key);
  assert.equal(state().due, expiry(replacement) - 21 * day);
});

test('retry uses only the known request, rejection stops and an unconfirmed download is never acknowledged', async t => {
  const { step, state, advance, calls } = setup(t, 'poll');
  await step(new Error('unavailable'));
  assert.equal(state().failures, 1);
  assert.equal(state().due, at + 60000);
  advance();
  await step({ state: 'REJECTED' });
  await step({ state: 'ISSUED' });
  assert.equal(state().phase, 'review');
  assert.deepEqual(calls, ['status', 'status']);
});

test('a revoked replacement requires review without retrying or acknowledging the download', async t => {
  const { step, state, advance, calls, server } = setup(t, 'claim');
  server.lists.cashIssuer = data.renewedRevoked;
  await step(data.replacement);
  assert.ok(state().pair.key === pair.key);
  assert.equal(state().phase, 'review');
  assert.equal(renewalNotice(state(), at, true), 'renewal');
  advance();
  delete server.lists.cashIssuer;
  await step(data.replacement);
  assert.deepEqual(calls, ['claim-download']);
});

test('a mismatched download cannot replace the existing pair or be acknowledged', async t => {
  const { step, state, calls } = setup(t, 'claim');
  await step({ ...data.replacement, password: 'Badpass1' });
  await step(data.replacement);
  assert.equal(state().phase, 'review');
  assert.ok(state().pair.key === pair.key);
  assert.deepEqual(calls, ['claim-download']);
});

test('repeated list failures while checking a replacement stop after six bounded attempts', async t => {
  const { step, state, advance, calls } = setup(t, 'claim');
  for (let i = 0; i < 7; i++) {
    await step(data.replacement, { validate: async candidate => {
      if (candidate.cert === replacement.cert) throw new Error('Simulated list timeout');
    } });
    assert.ok(state().pair.key === pair.key);
    if (i < 5) assert.equal(state().phase, 'claim');
    advance();
  }
  assert.equal(state().phase, 'review');
  assert.deepEqual(calls, Array(6).fill('claim-download'));
});

test('only an undelivered acknowledgement is retried after status confirmation', async t => {
  const { step, state, advance, calls } = setup(t, 'claim');
  await step(data.replacement);
  advance();
  await step(new Error('lost'));
  advance();
  await step({ state: 'DELIVERING' });
  assert.equal(state().phase, 'ack');
  advance();
  await step();
  assert.equal(state().phase, 'idle');
  assert.deepEqual(calls, ['claim-download', 'ack-download', 'status', 'ack-download']);
});

test('the private signer only accepts the same register and receipt payload on retry', t => {
  const { store, open, sql } = setup(t);
  const sale = { register: owner.register, sequence: 1, at, cents: 85000, kind: 'sale', parent: null };
  const attempt = { id: randomUUID(), sent: at, first: true, check: false };
  store.claim(sale, attempt, at);
  open().claim(sale, { ...attempt, id: randomUUID(), first: false }, at);
  assert.equal(sql('SELECT COUNT(*) AS n FROM submitted')[0].n, 1);
  for (const change of [{ cents: 80000 }, { at: at - 1 }, { register: config.register },
    { cents: -1 }, { parent: 1 }, { kind: 'refund' }, { customer: 'sample' }]) {
    assert.throws(() => open().claim({ ...sale, ...change }, attempt, at));
  }
  for (const change of [{ check: true }, { sent: at + 300001 }, { body: 'sample' }, { id: 'wrong' }]) {
    assert.throws(() => open().claim(sale, { ...attempt, ...change }, at));
  }
});

function savedRenewal({ sql, key }) {
  const box = vault({ recoveryKey: Buffer.from(key, 'hex'), scope: 'signer/' + owner.scope });
  const raw = () => sql('SELECT sealed FROM custody')[0].sealed;
  const read = () => box.read('renewal', raw());
  const write = state => sql('UPDATE custody SET sealed=?', box.seal('renewal', { ...read(), state }));
  return { raw, read, write };
}

test('legacy renewal resumes the known request and upgrades only on a committed transition', async t => {
  const fixture = setup(t, 'poll');
  const { read, write, raw } = savedRenewal(fixture);
  const old = read().state;
  delete old.format;
  write(old);
  const before = raw();
  assert.equal(fixture.state().format, 1);
  assert.equal(raw(), before);
  await fixture.step({ state: 'ISSUED' });
  assert.deepEqual(fixture.calls, ['status']);
  assert.equal(read().state.format, 1);
  assert.equal(read().state.phase, 'claim');
  assert.equal(read().state.id, id);
});

test('unknown or incomplete renewal checkpoints block activation and external work without erasing evidence', async t => {
  const fixture = setup(t, 'poll');
  const { read, write, raw } = savedRenewal(fixture);
  const current = read().state;
  for (const change of [{ format: 2 }, { phase: 'future' }, { id: undefined }, { phase: 'ack' },
    { phase: 'idle' }, { due: null }, { failures: -1 }]) {
    write({ ...current, ...change });
    const before = raw();
    assert.throws(fixture.state, InvalidRenewalCheckpoint);
    assert.throws(() => fixture.open().initialize(pair), InvalidRenewalCheckpoint);
    assert.throws(() => fixture.step({ id }), InvalidRenewalCheckpoint);
    assert.equal(raw(), before);
    assert.deepEqual(fixture.calls, []);
  }
});
