import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { sandbox, token } from './sandbox.js';
import { activation, settings, targets } from '../../register/settings.js';
import { closedSigner } from '../../register/signing.js';
import { readArchive } from './recovery.js';
import { randomUUID } from 'node:crypto';
import { validRegister } from '../../register/period.js';

const test = await sandbox({ stage: process.argv.includes('--rehearsal') ? 'rehearsal' : 'live' });
const { mf, origin, request, login, assertion, now, service, release, env } = test;
const stage = JSON.parse(release.define.SALON_RELEASE);
async function call(path, body, status = 200, extra) {
  const reply = await request('/api/' + path, body, extra);
  assert.equal(reply.status, status, path + ' gave ' + reply.status + ', expected ' + status);
  if (status === 200) {
    assert.match(reply.headers.get('cache-control'), /no-store/);
    const value = await reply.text();
    for (const name of ['ACCESS_USERS', 'RECOVERY_KEY', 'SIGNING_KEY', 'CERTIFICATE', 'SALON_GATE']) {
      const binding = env[name] ?? test.privateEnv[name];
      assert.ok(binding && (binding === 'closed' || !value.includes(binding)), 'Unexpected binding in ' + path);
    }
    assert.ok(!value.includes('CZ00000000'));
    return JSON.parse(value);
  }
  await reply.body?.cancel();
}
try {
  assert.equal(release.name, targets[stage].worker);
  assert.equal(release.assets.run_worker_first, true);
  assert.equal(release.workers_dev, false);
  assert.equal(release.preview_urls, false);
  assert.equal(release.observability.enabled, false);
  assert.ok(!release.routes && !release.route);
  const get = (path, headers) => mf.dispatchFetch(origin + path, { headers, redirect: 'manual' });
  for (const path of ['/', '/phone.js', '/api/report', '/api/history', '/api/archive', '/api/confirmations',
    '/api/readiness', '/api/operations', '/api/backup-failed', '/session', '/sw.js', '/signin']) {
    assert.equal((await get(path)).status, 403);
  }
  for (const change of [{ email: 'unknown@example.invalid' }, { audience: 'another' }, { expiry: -5 }]) {
    const headers = { 'cf-access-jwt-assertion': await assertion(change) };
    assert.equal((await get('/session', headers)).status, 403);
  }
  assert.equal((await get('/session', login)).status, 200);
  assert.equal((await get('/signin', login)).status, 303);
  assert.equal((await get('/api/history', login)).status, 403);
  for (const headers of [{ 'x-salon': 'playground-v1' }, { origin: 'https://other.invalid' },
    { 'x-salon-device': '?' }, { 'x-salon-profile': 'helper' }, { 'content-type': 'text/plain' }]) {
    await call('open', { join: true }, 403, headers);
  }
  await call('lookup', {}, 404);
  await call('open', { join: false }, 423);
  await call('open', { join: true, extra: true }, 422);
  const opened = await call('open', { join: true });
  const register = opened.register;
  assert.ok(validRegister(stage, register));
  assert.equal(opened.condition, 'ready');
  assert.equal(opened.count, 0);
  assert.equal(opened.catalogue.favourites.length, 3);
  assert.equal(service.requests.length, 0);
  const second = { 'x-salon-device': token() };
  await call('operations', { register }, 423, second);
  await call('backup-failed', { register }, 423, second);
  const health = await call('operations', { register });
  assert.equal(health.alerts, 'off');
  assert.equal(health.renewal, 'manual');
  assert.equal(health.review, false);
  await call('open', { join: true }, 423, second);
  await call('history', { register, after: 0 }, 423, second);
  const original = {
    id: 1, method: 'cash', type: 'sale', corrects: null, status: 'saved', createdAt: now(),
    lines: [{ itemId: 1, name: 'Ošetření', qty: 1, price: 80000 }]
  };
  original.savedAt = original.createdAt;
  const report = entries => ({ register, entries });
  await call('report', report([original]), 423, second);
  await call('report', { register: 'PG-0123456789AB', entries: [original] }, 409);
  await call('report', report([{ ...original, customer: 'forbidden' }]), 422);
  await call('report', report([{ ...original, id: 2 }]), 425);
  assert.equal(service.requests.length, 0);
  const first = await Promise.all([call('report', report([original])), call('report', report([original]))]);
  assert.ok(first.some(r => r.status === 'accepted'), 'First delivery should receive signed confirmation');
  assert.equal(service.requests.length, 1);
  const receipt = await call('report', report([original]));
  assert.match(receipt.pok, /-01$/);
  assert.equal(receipt.attempts, 1);
  await call('report', report([{ ...original, method: 'qr' }]), 409);
  const next = { ...original, id: 2, method: 'qr' };
  service.plans.push({ lost: true });
  assert.equal((await call('report', report([next]))).status, 'retry');
  // No phone request drives this retry. Leave it to the Durable Object.
  for (let count = 0; service.requests.length < 3 && count < 26; count++) await wait(500);
  assert.equal(service.requests.length, 3, 'alarm should retry once');
  assert.equal(service.results.size, 2);
  assert.equal(service.requests[2].header.prvni_zaslani, 'false');
  assert.deepEqual(service.requests[1].sale, service.requests[2].sale);
  const book = { register, catalogue: opened.catalogue, count: 2, revision: 3,
    paymentChecks: [{ id: 2, at: now(), result: 'matched' }] };
  await call('book', book);
  await call('book', { ...book, revision: 2 }, 409);
  await call('book', { ...book, paymentChecks: [], revision: 4 }, 409);
  const at = now();
  const reversal = { id: 3, method: 'cash', type: 'reverse', refunds: 1, status: 'saved',
    lines: [{ index: 0, name: 'Ošetření', price: 80000, qty: 1 }], createdAt: at, savedAt: at };
  const corrected = { ...original, id: 4, corrects: 1, savedAt: at, createdAt: at,
    lines: [{ ...original.lines[0], price: 75000 }] };
  await call('report', report([reversal, { ...corrected, corrects: 2 }]), 422);
  assert.equal((await call('open', { join: false })).count, 2);
  assert.equal((await call('report', report([reversal, corrected]))).status, 'accepted');
  assert.equal((await call('report', report([corrected]))).status, 'accepted');
  assert.deepEqual(service.requests.slice(-2).map(r => r.sale.celk_trzba), ['-800.00', '750.00']);
  service.plans.push({ code: 4 });
  const rejected = await call('report', report([{ ...original, id: 5 }]));
  assert.equal(rejected.status, 'rejected');
  assert.equal(rejected.code, 4);
  const resume = { register, sequence: 5, attempts: rejected.attempts };
  await call('resume', { ...resume, sequence: 1 }, 409);
  assert.equal((await call('resume', resume)).status, 'accepted');
  await call('resume', resume, 409);
  const history = await call('history', { register, after: 0 });
  assert.equal(history.count, 5);
  assert.deepEqual(history.entries[0], original);
  assert.ok(history.results.every(result => result.status === 'accepted'));
  assert.equal(history.results[1].attempts, 2);
  const accepted = await call('confirmations', { register, after: 0, through: 5 });
  assert.deepEqual(accepted.map(row => row.pok), history.results.map(row => row.pok));
  assert.deepEqual(accepted.map(row => row.sequence), [1, 2, 3, 4, 5]);
  await call('confirmations', { register, after: 0, through: 501 }, 422);
  await call('confirmations', { register, after: 0, through: 1 }, 423, second);
  const nonce = randomUUID();
  const query = { nonce, count: 5, revision: 3, register, after: 0 };
  await call('archive', query, 423, second);
  await call('archive', { ...query, count: 0 }, 409);
  const copy = await call('archive', query);
  assert.equal(copy.next, 5);
  const archive = JSON.stringify({ format: 'salon-journal-1', nonce, pages: [copy.sealed] });
  const reportCopy = readArchive(archive, settings(stage, env));
  assert.equal(reportCopy.all.net, 235000);
  assert.equal(reportCopy.rows[1].evidence.pok, history.results[1].pok);
  const sent = service.requests.length;
  await test.change({ SALON_GATE: 'closed' });
  assert.equal((await call('open', { join: false })).condition, 'closed');
  await call('report', report([{ ...original, id: 6 }]), 412);
  const replacement = { ...env, PHONE_GENERATION: '2',
    REGISTER: JSON.stringify({ ...JSON.parse(env.REGISTER), iban: null }) };
  await test.change({ PHONE_GENERATION: '2', REGISTER: replacement.REGISTER, SALON_GATE: activation(replacement) });
  await call('open', { join: true }, 423);
  const resumed = await call('open', { join: true }, 200, second);
  assert.equal(resumed.count, 5);
  assert.equal(resumed.iban, null);
  assert.equal(resumed.paymentChecks[0].result, 'matched');
  await call('history', { register, after: 0 }, 423);
  const restored = await call('history', { register, after: 0 }, 200, second);
  assert.deepEqual(restored, history);
  // The replacement is cash-only. It can still reverse the historical
  // QR transfer, but cannot collect another one.
  await call('report', report([{ ...next, id: 6 }]), 422, second);
  assert.equal(service.requests.length, sent);
  // Cold Worker, no usable public list. The receipt is saved, including
  // its original timestamp, but no attempt has been made yet.
  service.lists.cashIssuer = 'AAAA';
  await test.change({ SALON_GATE: 'closed' });
  await test.change({ SALON_GATE: activation(replacement) });
  const sixth = report([{ ...reversal, id: 6, method: 'qr', refunds: 2 }]);
  const waiting = await call('report', sixth, 200, second);
  assert.equal(waiting.status, 'waiting');
  assert.equal(waiting.hold, 'connection');
  assert.equal(waiting.attempts, 0);
  assert.equal(service.requests.length, sent);
  // The retry alarm and a returning phone can race after the list outage.
  // Hold the single signed response while another request checks the same
  // receipt. An in-flight result may be observed but must never resubmit.
  const gate = Promise.withResolvers();
  service.plans.push({ hold: gate.promise });
  delete service.lists.cashIssuer;
  const recovery = call('report', sixth, 200, second);
  try {
    for (let i = 0; service.requests.length === sent && i < 80; i++) await wait(50);
    assert.equal(service.requests.length, sent + 1);
    const simultaneous = await call('report', sixth, 200, second);
    assert.equal(simultaneous.status, 'sending');
    assert.equal(simultaneous.attempts, 1);
  } finally { gate.resolve(); }
  let final = await recovery;
  for (let i = 0; final.status === 'sending' && i < 80; i++) {
    await wait(50);
    [final] = (await call('history', { register, after: 5 }, 200, second)).results;
  }
  assert.equal(final.status, 'accepted');
  assert.equal(final.sequence, 6);
  assert.equal(final.attempts, 1);
  assert.equal(final.pok, service.results.get(JSON.stringify(service.requests.at(-1).sale)));
  assert.equal(service.requests.at(-1).sale.celk_trzba, '-800.00');
  assert.equal(service.requests.at(-1).header.prvni_zaslani, 'true');
  assert.equal(service.requests.length, sent + 1);
  const checks = Array.from({ length: 12000 }, (_, i) =>
    ({ id: 2, at: at + i + 1, result: i % 2 ? 'matched' : 'pending' }));
  const large = { ...book, count: 6, revision: 12004, paymentChecks: book.paymentChecks.concat(checks) };
  await call('book', large, 413, second);
  for (let start = 0; start < checks.length; start += 1000) {
    await call('book', { ...large, offset: start + 1, revision: start + 1004,
      paymentChecks: checks.slice(start, start + 1000) }, 200, second);
  }
  const after = await call('open', { join: false }, 200, second);
  assert.deepEqual(after.paymentChecks, large.paymentChecks);
  const complete = await call('archive', { ...query, count: 6, revision: large.revision }, 200, second);
  const largeArchive = JSON.stringify({ format: 'salon-journal-1', nonce, pages: [complete.sealed] });
  const copied = readArchive(largeArchive, settings(stage, env));
  assert.equal(copied.history.length, 12001);
  assert.equal(copied.all.net, 155000);
  assert.equal(service.requests.length, sent + 1);
  // The issuer's signature is valid but the POK belongs to receipt one.
  // Neither an alarm, a repeated tap nor a restart may send it again.
  service.plans.push({ pok: receipt.pok.toUpperCase() });
  const seventh = report([{ ...original, id: 7 }]);
  const held = await call('report', seventh, 200, second);
  assert.equal(held.status, 'review');
  assert.equal(held.attempts, 1);
  assert.equal(held.pok, undefined);
  assert.equal((await call('readiness', { register }, 200, second)).condition, 'review');
  await test.change({ SALON_GATE: 'closed' });
  await test.change({ SALON_GATE: activation(replacement) });
  assert.equal((await call('open', { join: false }, 200, second)).condition, 'review');
  assert.equal((await call('operations', { register }, 200, second)).review, true);
  await call('resume', { register, sequence: 7, attempts: 1 }, 409, second);
  assert.equal((await call('report', seventh, 200, second)).status, 'review');
  const preserved = await call('archive', { ...query, count: 7, revision: large.revision }, 200, second);
  const disputed = readArchive(JSON.stringify({ format: 'salon-journal-1', nonce, pages: [preserved.sealed] }),
    settings(stage, env));
  assert.equal(disputed.rows[0].evidence.pok, receipt.pok);
  assert.equal(disputed.rows[6].evidence.pok, '');
  await test.change({}, closedSigner());
  assert.equal((await call('readiness', { register }, 200, second)).condition, 'review');
  assert.equal(service.requests.length, sent + 2);
  console.log(stage + ' · protected register, signed receipts, alarm retry, corrections, review and replacement passed.');
} finally { await test.close(); }
