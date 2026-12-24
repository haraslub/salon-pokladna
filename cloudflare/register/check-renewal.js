// Real bundled Workers and alarms. Every remote service is a local double.
import assert from 'node:assert/strict';
import { createHash, randomUUID, verify, X509Certificate } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { synthetic } from '../../scripts/register-test/simulator.js';
import { activation, settings, targets } from '../../register/settings.js';
import { closedSigner, signerValues } from '../../register/signing.js';
import { sandbox, simulated } from './sandbox.js';

const fixture = synthetic(simulated.live, { renewal: true });
const operations = [], messages = [];
const failures = [];
// A Worker may legitimately catch a transport failure. A failed
// assertion in a local service must still fail the test runner.
function observed(name, handler) {
  return async request => {
    try { return await handler(request); }
    catch {
      failures.push(name);
      return new Response(null, { status: 500 });
    }
  };
}
const reqId = randomUUID();
const original = new X509Certificate(Buffer.from(fixture.cash, 'base64'));
const alert = 'https://messages.example.invalid/private';
const test = await sandbox({
  fixture, signer: { automatic: true, alert },
  localAuthority: observed('certificate request', async request => {
    const prefix = 'https://ca.caeet.gov.cz/api/request/';
    const operation = request.url.split('/').at(-1);
    // Verify the exact method, endpoint, credential and protected claims.
    const bearer = request.headers.get('authorization');
    assert.ok(bearer?.startsWith('Bearer '));
    const [header, claims, proof] = bearer.slice(7).split('.');
    assert.ok(verify('RSA-SHA256', Buffer.from(header + '.' + claims), original.publicKey,
      Buffer.from(proof, 'base64url')));
    const digest = createHash('sha256').update(original.raw).digest('base64url');
    const parse = token => JSON.parse(Buffer.from(token, 'base64url'));
    assert.deepEqual(parse(header), { alg: 'RS256', typ: 'JWT', 'x5t#S256': digest });
    const { exp, iat } = parse(claims);
    assert.ok(exp - iat === 120 && iat <= test.now() / 1000 && exp > test.now() / 1000);
    assert.equal(request.method, operation === 'status' ? 'GET' : 'POST');
    assert.equal(request.url, prefix + (operation === 'renew' ? '' : reqId + '/') + operation);
    assert.ok(!(await request.text()));
    operations.push(operation);
    switch (operation) {
      case 'renew': return Response.json({ reqId }, { status: 201 });
      case 'status': return Response.json({ reqId, state: 'ISSUED' });
      case 'claim-download': return Response.json(fixture.replacement);
      case 'ack-download':
        await wait(350); // An observed request is not yet a durable acknowledgement.
        return new Response(null, { status: 204 });
      default: throw new Error('Unexpected request');
    }
  }),
  webhook: observed('notification', async request => {
    assert.equal(request.method, 'POST');
    assert.equal(request.headers.get('content-type'), 'application/json');
    assert.ok(!request.headers.has('authorization'));
    const body = await request.json();
    assert.deepEqual(Object.keys(body), ['text']);
    messages.push(body.text);
    return new Response(null, { status: 204 });
  })
});
const { request, env, service, now } = test;
async function call(path, body) {
  const response = await request('/api/' + path, body);
  assert.equal(response.status, 200);
  const text = await response.text();
  for (const secret of [alert, fixture.cashKey, fixture.renewedKey, fixture.replacement.password, reqId]) {
    assert.ok(!text.includes(secret));
  }
  return JSON.parse(text);
}
async function until(done, seconds = 22) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    assert.deepEqual(failures, [], 'Local service contract failed');
    if (await done()) return;
    await wait(200);
  }
  assert.fail('Timed out waiting for the local Worker transition');
}
try {
  assert.ok(!env.CERTIFICATE && !env.SIGNING_KEY && !env.VAULT_KEY && !env.ALERT_URL);
  const active = { ...test.privateEnv };
  const invalid = signerValues(settings('live', env), active.VAULT_KEY,
    { ...active, SIGNING_KEY: fixture.renewedKey }, { automatic: true, alert });
  const pair = async signer => {
    const values = { ...env, SIGNER_REF: signer.SIGNER_GATE };
    await test.change({ SIGNER_REF: values.SIGNER_REF, SALON_GATE: activation(values) }, signer);
  };
  // A mismatched initial pair must not poison future attempts to activate
  // the same certificate with its correct key, or start a renewal.
  await pair(invalid);
  assert.equal((await call('open', { join: true })).condition, 'certificate');
  await pair(active);
  const opened = await call('open', { join: false });
  assert.equal(opened.condition, 'ready');
  assert.equal(opened.renewal, 'automatic');
  assert.equal(opened.expires, Date.parse(original.validTo));
  const { register } = opened;
  const sale = id => {
    const at = now();
    return { id, method: 'cash', type: 'sale', corrects: null, status: 'saved', createdAt: at, savedAt: at,
      lines: [{ itemId: 1, name: 'Ošetření', qty: 1, price: 80000 }] };
  };
  const submit = entry => call('report', { register, entries: [entry] });
  const first = sale(1);
  assert.equal((await submit(first)).status, 'accepted');
  assert.deepEqual(service.signers, ['original']);
  // No phone traffic between the original payment and the final acknowledgement.
  await until(() => operations.includes('ack-download') && messages.length);
  await until(async () => (await call('operations', { register })).renewal === 'automatic');
  assert.deepEqual(operations, ['renew', 'status', 'claim-download', 'ack-download']);
  assert.equal(messages.length, 1);
  assert.match(messages[0], /^Salon · Administrator notifications are enabled/);
  const after = await call('readiness', { register });
  assert.ok(after.expires > opened.expires);
  await test.change({ SALON_GATE: 'closed' }, closedSigner());
  assert.equal((await call('open', { join: false })).condition, 'closed');
  await test.change({ SALON_GATE: activation(env) });
  assert.equal((await call('open', { join: false })).condition, 'certificate');
  await test.change({}, active);
  const restarted = await call('open', { join: false });
  assert.equal(restarted.expires, after.expires);
  assert.equal((await submit(first)).status, 'accepted');
  assert.equal((await submit(sale(2))).status, 'accepted');
  assert.deepEqual(service.signers, ['original', 'renewed']);
  assert.equal(service.results.size, 2);
  assert.equal(operations.length, 4);
  const alertAttempt = await request('/api/backup-failed', { register, text: 'forbidden' });
  assert.equal(alertAttempt.status, 422);
  await alertAttempt.body.cancel();
  // A stale archive must be retried without diagnosing a broken backup.
  const stale = await request('/api/archive', { register, count: 1, revision: 0, after: 0, nonce: randomUUID() });
  assert.equal(stale.status, 409);
  await stale.body.cancel();
  service.plans.push({ code: 4 });
  assert.equal((await submit(sale(3))).status, 'rejected');
  await until(() => messages.some(text => text.startsWith('Salon · Check pending')));
  assert.equal(messages.length, 2);
  await call('backup-failed', { register });
  await call('backup-failed', { register });
  await until(() => messages.length >= 3);
  assert.equal(messages.filter(s => s.startsWith('Salon · A backup')).length, 1);
  assert.equal(messages.filter(s => s.startsWith('Salon · Check pending')).length, 1);
  assert.ok(messages.every(s => !s.includes('forbidden') && !s.includes(register) && !s.includes('800')));
  assert.equal(messages.length, 3);
  assert.equal(operations.length, 4);
  let health;
  await until(async () => {
    health = await call('operations', { register });
    return health.checked?.through === 3 && !health.checked.changed && health.alerts === 'sent';
  });
  assert.equal(health.checked.through, 3);
  assert.equal(health.review, false);
  assert.equal(health.renewal, 'automatic');
  assert.equal(health.alerts, 'sent');
  assert.ok(!Object.hasOwn(health.checked, 'net'));
  assert.equal(messages.length, 3);
  // Exercise the private RPC itself. Even if a register retry overlaps
  // another request, only one authority call may be in flight per receipt.
  const signer = async () => {
    const namespace = await test.mf.getDurableObjectNamespace('KEYSTORE', targets.live.signer);
    return namespace.get(namespace.idFromName('signer'));
  };
  const office = await signer();
  const saleAt = now();
  const fourth = { register, sequence: 4, kind: 'sale', parent: null, cents: 80000, at: saleAt };
  const attempt = first => office.submit(env.SIGNER_REF, fourth, { sent: saleAt, id: randomUUID(), first, check: false });
  const total = service.requests.length;
  const gate = Promise.withResolvers();
  service.plans.push({ hold: gate.promise });
  const pending = attempt(true);
  try {
    await until(() => service.requests.length > total, 4);
    assert.equal(service.requests.length, total + 1);
    assert.equal((await attempt(false)).status, 'retry');
  } finally { gate.resolve(); }
  const answer = await pending;
  assert.equal(answer.status, 'accepted');
  assert.equal((await attempt(false)).pok, answer.pok);
  assert.equal(service.requests.length, total + 1);
  // Simulate reopening with a release unable to interpret the saved
  // renewal. Alerts and history must remain available without signing.
  // Read primitive values while this runtime's RPC handles are valid.
  const history = snapshot => Array.from(snapshot.history, row => [row.at, row.phase, row.expires]);
  const before = history(await office.monitor(env.SIGNER_REF));
  assert.ok(before.length);
  await test.futureRenewal(true);
  const blocked = await signer();
  const status = await blocked.readiness(env.SIGNER_REF);
  assert.equal(status.renewal, 'review');
  assert.equal(status.review, true);
  assert.equal(status.expires, 0);
  await until(() => messages.some(text => text.includes('Certificate renewal needs review')));
  const diagnostic = await blocked.monitor(env.SIGNER_REF);
  assert.equal(diagnostic.usable, false);
  assert.equal(diagnostic.next, null);
  assert.equal(diagnostic.renewal, 'review');
  assert.deepEqual(history(diagnostic), before);
  const codes = Array.from(diagnostic.deliveries, row => row.code);
  assert.ok(codes.includes('renewal'));
  assert.ok(!codes.includes('certificate'));
  assert.equal(operations.length, 4);
  assert.equal(service.requests.length, total + 1);
  await test.futureRenewal(false);
  const restored = await signer();
  assert.equal((await restored.readiness(env.SIGNER_REF)).condition, 'ready');
  console.log('Isolated signer · unattended renewal, durable switch, restart, delivery and original confirmation passed.');
} finally {
  await test.close();
  assert.deepEqual(failures, [], 'A simulated service rejected a request contract');
}
