import assert from 'node:assert/strict';
import { synthetic } from '../../scripts/register-test/simulator.js';
import { simulated } from './sandbox.js';
import { managed, administrator } from './admin-fixture.js';
import { readArchive } from './recovery.js';
import { settings } from '../../register/settings.js';
import { randomUUID } from 'node:crypto';

const fixture = synthetic(simulated.rehearsal);
const t = await managed('rehearsal', { fixture });
const { admin, mf, origin, request, login, manager, now } = t;
async function ok(reply, step) {
  const r = await reply;
  assert.equal(r.status, 200, step + ' returned ' + r.status);
  assert.match(r.headers.get('cache-control'), /no-store/);
  return r.json();
}
const office = (action, data) => ok(admin(action, data), action);
const operator = (path, data) => ok(request('/api/' + path, data), path);
const get = (path, headers) => mf.dispatchFetch(origin + path, { headers, redirect: 'manual' });

try {
  assert.equal((await get('/', manager)).status, 303);
  for (const path of ['/admin/', '/admin/session', '/admin/demo/', '/admin/app.js']) {
    assert.equal((await get(path, login)).status, 403);
    assert.equal((await get(path, manager)).status, 200, path);
  }
  for (const extra of [login, { origin: 'https://other.invalid' }, { 'x-salon': 'register-v1' }]) {
    assert.equal((await admin('overview', {}, extra)).status, 403);
  }
  for (const path of ['open', 'report', 'decision', 'resume', 'book']) {
    assert.equal((await request('/api/' + path, {}, manager)).status, 403);
  }
  assert.equal((await office('overview')).paired, false);
  const opened = await operator('open', { join: true });
  assert.equal(opened.managed, true);
  assert.ok(!JSON.stringify(opened).includes(administrator));
  const { register, seller, catalogue, iban } = opened;
  const data = { register };
  const createdAt = now();
  const sale = { id: 1, method: 'cash', type: 'sale', corrects: null, status: 'saved', createdAt, savedAt: createdAt,
    lines: [{ itemId: 1, name: 'Ošetření', qty: 1, price: 80000 }] };
  const initial = await office('overview');
  assert.equal(initial.paired, true);
  assert.ok(initial.signing?.usable, JSON.stringify(initial.signing));
  const pause = { generation: 1, version: 0, paused: true };
  await office('pause', pause);
  assert.equal((await admin('pause', pause)).status, 409);
  assert.equal((await operator('readiness', data)).condition, 'closed');
  assert.notEqual((await request('/api/report', { register, entries: [sale] })).status, 200);
  await office('pause', { ...pause, version: 1, paused: false });
  await operator('report', { register, entries: [sale] });
  const { version, totals, statuses } = await office('overview');
  assert.equal(totals[0].net, 80000);
  assert.equal(statuses[0].status, 'accepted');
  assert.equal((await admin('book', { version: initial.version })).status, 409);
  assert.equal((await office('access')).administrator, administrator);
  assert.deepEqual((await office('history', { version, after: 0 })).entries, [sale]);
  const attempts = await office('attempts', { sequence: 1, before: 99 });
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].trace, undefined);
  const nonce = randomUUID();
  const page = await office('archive', { version, nonce, after: 0 });
  const backup = Buffer.from(JSON.stringify({ format: 'salon-journal-1', nonce, pages: [page.sealed] }));
  assert.equal(readArchive(backup, settings('rehearsal', t.env)).all.net, 80000);
  assert.equal((await office('overview')).backup.verified, undefined);
  assert.equal((await admin('verify-backup', { version, nonce: randomUUID() })).status, 409);
  await office('verify-backup', { version, nonce });
  assert.ok((await office('overview')).backup.verified);
  assert.equal((await admin('fresh', { version: initial.version })).status, 409);
  await office('fresh', { version });
  // A new receipt does not change the catalogue.
  const { catalogueTag } = await office('book', { version });
  // Syncing a draft advances the phone revision with unchanged prices.
  await operator('book', { register, count: 1, revision: 2, catalogue, paymentChecks: [] });
  assert.equal((await admin('fresh', { version })).status, 409);
  const propose = { version: { ...initial.version, catalogueTag }, kind: 'prices', after: { ...catalogue, favourites: [] } };
  assert.equal((await admin('propose', { ...propose,
    version: { ...propose.version, generation: 2 } })).status, 409);
  await office('propose', propose);
  assert.equal((await admin('propose', propose)).status, 409);
  const offer = (await operator('proposal', data)).offer;
  const decision = { register, id: offer.id, accept: true, count: 1 };
  assert.deepEqual(await office('pending', { id: offer.id }), offer);
  assert.equal((await request('/api/decision', { ...decision, count: 2 })).status, 409);
  assert.deepEqual((await operator('decision', decision)).after, propose.after);
  assert.equal((await admin('withdraw', { id: offer.id })).status, 409);
  assert.equal((await request('/api/decision', { ...decision, accept: false })).status, 409);
  // A lost approval reply can be recovered on the paired phone.
  assert.deepEqual((await operator('decision', decision)).after, propose.after);
  const upload = { register, count: 1, revision: 3, catalogue: propose.after, paymentChecks: [] };
  await t.failBookSync(true);
  assert.equal((await request('/api/book', upload)).status, 503);
  await t.failBookSync(false);
  const reopened = await operator('open', { join: false });
  assert.equal(reopened.revision, 2);
  assert.deepEqual(reopened.catalogue, catalogue);
  assert.deepEqual((await operator('proposal', data)).offer, { ...offer, applying: true });
  await operator('book', upload);
  await operator('book', upload);
  assert.equal((await operator('proposal', data)).offer, null);
  const history = await office('events', { before: 100 });
  assert.equal(history.filter(row => row.event === 'prices.saved').length, 1);
  const latest = (await office('overview')).version;
  assert.equal((await admin('propose', propose)).status, 409);
  assert.equal((await admin('verify-backup', { version, nonce })).status, 409);
  const settingsChange = { kind: 'settings', version: latest, after: { seller: { ...seller, name: 'Nový salon' }, iban: null } };
  assert.equal((await admin('propose', { ...settingsChange, after: { seller: { ...seller, ico: '11111111' }, iban } })).status, 422);
  await office('propose', settingsChange);
  const pending = (await office('overview')).pending;
  await office('withdraw', { id: pending.id });
  assert.equal((await request('/api/decision', { ...decision, id: pending.id })).status, 409);
  await office('propose', settingsChange);
  const next = (await office('overview')).pending;
  assert.equal((await admin('withdraw', { id: pending.id })).status, 409);
  await operator('decision', { register, id: next.id, accept: false, count: 2 });
  await office('propose', settingsChange);
  assert.equal((await operator('open', { join: false })).iban, iban);
  assert.equal((await request('/api/decision', decision)).status, 409);
  const change = (await operator('proposal', data)).offer;
  await operator('decision', { ...decision, id: change.id });
  const current = await operator('open', { join: false });
  assert.equal(current.iban, null);
  assert.equal(current.settingsVersion, 1);
  assert.deepEqual(current.formerSellers, [{ through: 1, seller }]);
  assert.equal((await request('/api/support', { register, events: ['private text'] })).status, 422);
  await operator('support', { register, events: ['opened', 'offline'] });
  assert.deepEqual((await office('overview')).report.events, ['opened', 'offline']);
  assert.ok((await office('events', { before: 100 })).length > 2);
  assert.equal((await admin('propose', settingsChange)).status, 409);
  assert.equal(t.service.requests.length, 1);
  t.service.lists.cashIssuer = fixture.cashRevoked;
  await t.change({});
  assert.equal((await operator('operations', data)).condition, 'certificate');
  await t.change({});
  const { signing } = await office('overview');
  assert.equal(signing.usable, false);
  assert.equal(signing.condition, 'certificate');
  assert.ok(signing.history.length && signing.checked);
  console.log('Dashboard · role isolation, pause, snapshots, archive, approvals, support and history passed.');
} finally { await t.close(); }

// A lost initial renewal response stops scheduling until owner review.
const stopped = await managed('live', {
  fixture: synthetic(simulated.live, { renewal: true }), signer: { automatic: true },
  localAuthority: async () => new Response(null, { status: 503 })
});
try {
  await ok(stopped.request('/api/open', { join: true }), 'open');
  let signing;
  for (let i = 0; i < 50; i++) {
    signing = (await ok(stopped.admin('overview'), 'overview')).signing;
    if (signing?.phase === 'uncertain') break;
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  assert.equal(signing.phase, 'uncertain');
  assert.equal(signing.next, null);
  assert.equal(signing.renewal, 'review');
} finally { await stopped.close(); }
