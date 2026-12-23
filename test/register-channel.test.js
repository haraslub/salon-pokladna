import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { authorities } from '../register/pins.js';
import { registerChannel } from '../register/channel.js';
import { Revoked } from '../register/lists.js';
import { validPeriod, validRegister, newYear, opening } from '../register/period.js';
import { config, synthetic, simulator, localPins, material, decode } from '../scripts/register-test/simulator.js';
import { sqlite } from '../reporting/sqlite.js';
import { Ledger } from '../reporting/ledger.js';

const point = Date.parse('2027-01-03T11:00:00Z');
const data = synthetic(point);
const secrets = material(data);
const original = { ...authorities };
const productionPins = JSON.stringify(original);
assert.throws(() => registerChannel(config, secrets, () => point));
Object.assign(authorities, localPins(data));
after(() => Object.assign(authorities, original));
let server;
let now;
let setup;
let sale;
let attempt;
const channel = () => registerChannel(setup, secrets, () => now);
beforeEach(t => {
  now = point;
  setup = { ...config, register: 'SAL-0123456789AB', stage: 'live' };
  sale = { register: setup.register, sequence: 1, at: now - 1000, cents: 80000, kind: 'sale', parent: null };
  attempt = { id: randomUUID(), sent: now, first: true, check: false };
  server = simulator(data);
  t.mock.method(globalThis, 'fetch', server.fetch);
});

test('release trust is distinct from disposable identities and stage boundaries use Prague midnight', () => {
  assert.notEqual(productionPins, JSON.stringify(authorities));
  assert.equal(validPeriod('rehearsal', opening - 1), false);
  assert.equal(validPeriod('rehearsal', opening), true);
  assert.equal(validPeriod('rehearsal', newYear - 1), true);
  assert.equal(validPeriod('rehearsal', newYear), false);
  assert.equal(validPeriod('live', newYear - 1), false);
  assert.equal(validPeriod('live', newYear), true);
  assert.equal(validPeriod('test', newYear), false);
  assert.equal(validRegister('live', config.register), false);
  assert.equal(validRegister('rehearsal', 'PG-0123456789AB'), false);
});

test('strict issuer, usage, policy, key, EIČ, unit and stage are required even before signing', () => {
  for (const leaf of ['wrong', 'expired', 'reply']) {
    assert.throws(() => registerChannel(setup, material(data, leaf), () => now));
  }
  assert.throws(() => registerChannel(setup, { ...secrets, key: data.renewedKey }, () => now));
  for (const change of [{ unit: '01' }, { unit: '1"' }, { eic: 'CZ11111111' },
    { register: 'PG-0123456789AB' }, { stage: 'practice' }]) {
    assert.throws(() => registerChannel({ ...setup, ...change }, secrets, () => now));
  }
  assert.ok(registerChannel(setup, material(data, 'renewed'), () => now).usable());
  assert.equal(server.requests.length, 0);
});

test('a format probe cannot register a transaction and a normal request has only six sale fields', async () => {
  const agent = channel();
  assert.ok(await agent.checkFormat());
  assert.equal(server.results.size, 0);
  assert.equal(server.requests[0].header.overeni, 'true');
  assert.throws(() => agent.send(sale, { ...attempt, check: true }));
  assert.equal((await agent.send(sale, attempt)).status, 'accepted');
  const sent = server.requests[1];
  assert.equal(sent.header.overeni, 'false');
  assert.deepEqual(sent.sale, { eic_popl: config.eic, id_jednotky: '452', id_pokl: setup.register,
    porad_cis: '1', dat_trzby: sent.sale.dat_trzby, celk_trzba: '800.00' });
  assert.equal(server.results.size, 1);
});

test('missing, forged, mismatched and Playground confirmations are never accepted', async () => {
  const agent = channel();
  for (const plan of [{ unsigned: true }, { code: 0 }, { leaf: 'other' }, { id: randomUUID() },
    { test: ' test="true"' }, { pok: randomUUID() + '-ff' }, { pok: randomUUID() + '-FF' },
    { alter: xml => xml.replace('-01"', '-02"') }]) {
    server.plans.push(plan);
    await assert.rejects(agent.send(sale, attempt));
  }
  server.plans.push({ warnings: [1, 6] }, { code: -1 }, { code: 4 }, { test: ' test="false"' });
  assert.deepEqual((await agent.send(sale, attempt)).warnings, [1, 6]);
  assert.equal((await agent.send(sale, attempt)).status, 'retry');
  assert.equal((await agent.send(sale, attempt)).status, 'rejected');
  assert.equal((await agent.send(sale, attempt)).status, 'accepted');
});

test('only an error can omit the original message ID, and an explicit mismatch is never trusted', async () => {
  const agent = channel();
  const removeId = xml => xml.replace(/ uuid_zpravy="[^"]+"/, '');
  server.plans.push({ code: 3, alter: removeId }, { code: -1, alter: removeId },
    { code: 4, id: randomUUID() }, { code: 0, alter: removeId }, { code: 0, alter: removeId });
  const rejection = await agent.send(sale, attempt);
  assert.equal(rejection.status, 'rejected');
  assert.equal(rejection.code, 3);
  assert.equal((await agent.send(sale, attempt)).status, 'retry');
  await assert.rejects(agent.send(sale, attempt));
  await assert.rejects(agent.send(sale, attempt));
  await assert.rejects(agent.checkFormat());
});

test('concurrent readiness checks share one refresh and a failed refresh can be retried', async t => {
  const agent = channel();
  const requests = [];
  let outage = true, cancelled = false;
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    requests.push(url);
    if (outage && url === authorities.cashIssuer.list) {
      return new Response(new ReadableStream({ cancel() { cancelled = true; } }), { status: 503 });
    }
    return server.fetch(url, opts);
  });
  const batch = () => Promise.allSettled(Array.from({ length: 5 }, () => agent.ready()));
  assert.ok((await batch()).every(r => r.status === 'rejected'));
  assert.equal(requests.length, 4);
  assert.equal(cancelled, true);
  outage = false;
  assert.ok((await batch()).every(r => r.status === 'fulfilled'));
  assert.equal(requests.length, 5);
  now += 301000;
  server.lists.cashIssuer = data.cashRevoked;
  const stopped = await batch();
  assert.ok(stopped.every(r => r.status === 'rejected' && r.reason instanceof Revoked));
  assert.equal(requests.length, 9);
  assert.equal(server.requests.length, 0);
});

test('stale, malformed, tampered, revoked and substituted public lists stop acceptance', async () => {
  const corrupted = decode(data.cashIssuerList);
  corrupted[corrupted.length - 1] ^= 1;
  for (const list of [data.stale, data.replyIssuerList, 'AAAA', corrupted.toString('base64')]) {
    server.lists.cashIssuer = list;
    await assert.rejects(channel().ready());
  }
  server.lists.cashIssuer = data.cashRevoked;
  await assert.rejects(channel().ready(), Revoked);
  delete server.lists.cashIssuer;
  assert.equal(server.requests.length, 0);
  server.lists.replyIssuer = data.replyRevoked;
  await assert.rejects(channel().send(sale, attempt), Revoked);
  delete server.lists.replyIssuer;
  const agent = channel();
  await agent.ready();
  now += 301000;
  server.lists.cashIssuer = data.cashRevoked;
  await assert.rejects(agent.ready(), Revoked);
  await assert.rejects(agent.send({ ...sale, at: opening - 1 }, attempt));
  await assert.rejects(agent.send({ ...sale, register: 'PG-0123456789AB' }, attempt));
});

test('lost signed response, retry and linked correction use stable data with independent signatures', async t => {
  server.plans.push({ lost: true });
  const db = sqlite(':memory:');
  t.after(() => db.close());
  const ledger = new Ledger(db, channel().send, () => now, {
    allows: (register, at) => register === setup.register && validPeriod(setup.stage, at)
  });
  assert.equal((await ledger.submit(sale)).status, 'retry');
  now += 6000;
  assert.equal((await ledger.submit(sale)).status, 'accepted');
  assert.equal(server.results.size, 1);
  const [first, retry] = server.requests;
  assert.deepEqual(first.sale, retry.sale);
  assert.notEqual(first.header.uuid_zpravy, retry.header.uuid_zpravy);
  assert.equal(retry.header.prvni_zaslani, 'false');
  await ledger.submit([{ ...sale, sequence: 2, at: now, cents: -80000, kind: 'reverse', parent: 1 },
    { ...sale, sequence: 3, at: now, cents: 75000, kind: 'corrected', parent: 1 }]);
  await ledger.drain();
  assert.deepEqual(server.requests.map(item => item.sale.celk_trzba), ['800.00', '800.00', '-800.00', '750.00']);
  assert.equal(ledger.state(setup.register, 3).status, 'accepted');
  assert.equal(ledger.lastSequence(setup.register), 3);
  assert.equal(server.results.size, 3);
});
