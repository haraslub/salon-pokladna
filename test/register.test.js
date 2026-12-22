import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, stat, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { readArchive, recover } from '../cloudflare/register/recovery.js';
import { samples, change } from '../app/model.js';
import { assetsFor } from '../scripts/assets.js';
import { sqlite } from '../reporting/sqlite.js';
import { AwaitingRecord, Conflict, InvalidSale } from '../reporting/ledger.js';
import { Cashbook, DifferentPhone, NotOpen } from '../register/journal.js';
import { settings, activation } from '../register/settings.js';
import { newYear } from '../register/period.js';

function setup() {
  const { items, favourites, nextItem } = samples();
  const privateValues = {
    stage: 'live', register: 'SAL-AA0011223344', unit: '12', eic: 'CZ00000000',
    iban: null, seller: { name: 'Fiktivní salon', address: 'Ukázková 1, Praha', ico: '00000000' }
  };
  const env = {
    SALON_HOST: 'pokladna-salon.example.invalid', ACCESS_USERS: 'test@example.invalid',
    ACCESS_TEAM: 'example-team', ACCESS_AUD: 'a'.repeat(64), REGISTER: JSON.stringify(privateValues),
    PRICES: JSON.stringify({ items, favourites, nextItem }), PHONE_GENERATION: '1',
    RECOVERY_KEY: randomBytes(32).toString('hex'), SIGNER_REF: 'a'.repeat(64)
  };
  return { ...env, SALON_GATE: activation(env) };
}

test('operator, private host, stage and settings must agree before the register opens', () => {
  const env = setup();
  assert.ok(settings('live', env).armed);
  for (const change of [{ SALON_HOST: 'trial.example.invalid' }, { SUPPORT_USER: 'helper@example.invalid' },
    { ACCESS_USERS: env.ACCESS_USERS + ',second@example.invalid' }, { RECOVERY_KEY: 'x' },
    { PHONE_GENERATION: '0' }, { REGISTER: '{}' }, { PRICES: '{"items":[]}' }]) {
    assert.throws(() => settings('live', { ...env, ...change }));
  }
  assert.throws(() => settings('rehearsal', env));
  for (const change of [{ SALON_GATE: 'closed' }, { PHONE_GENERATION: '2' }, { SIGNER_REF: 'b'.repeat(64) }]) {
    assert.equal(settings('live', { ...env, ...change }).armed, false);
  }
});

test('one encrypted receipt per number, exact replay, no changing amount, item or phone in place', t => {
  const db = sqlite(':memory:');
  t.after(() => db.close());
  const env = setup();
  const config = settings('live', env);
  let now = newYear + 500;
  const open = values => new Cashbook(db, settings('live', { ...env, ...values }), {}, () => now);
  const book = open();
  const token = randomBytes(32).toString('hex');
  book.pair(token, true);
  assert.throws(() => book.pair('0'.repeat(64), true), DifferentPhone);
  for (const mutation of [{ REGISTER: env.REGISTER.replace('"12"', '"13"') }, { ACCESS_USERS: 'second@example.invalid' },
    { RECOVERY_KEY: randomBytes(32).toString('hex') }]) assert.throws(() => open(mutation), Conflict);
  const state = [{ type: 'add', id: 1 }, { type: 'method', method: 'cash' }, { type: 'confirm' }]
    .reduce((state, action) => change(state, action, now), samples());
  const [entry] = state.entries;
  assert.throws(() => open({ SALON_GATE: 'closed' }).append([entry]), NotOpen);
  assert.throws(() => book.append([{ ...entry, id: 2 }]), AwaitingRecord);
  for (const mutation of [{ method: 'bank' }, { method: 'qr' }, { createdAt: newYear - 1, savedAt: newYear - 1 },
    { account: 'hidden' }, { lines: [{ ...entry.lines[0], note: 'hidden' }] }]) {
    assert.throws(() => book.append([{ ...entry, ...mutation }]), InvalidSale);
  }
  assert.equal(book.append([entry]), 1);
  assert.equal(book.append([entry]), 1);
  assert.equal(book.count(), 1);
  assert.throws(() => book.append([{ ...entry, lines: [{ ...entry.lines[0], name: 'Changed' }] }]), Conflict);
  const stored = JSON.stringify(db.sql('SELECT * FROM receipt'));
  assert.ok(!stored.includes(entry.lines[0].name) && !stored.includes(token));
  const later = open({ SIGNER_REF: 'c'.repeat(64) });
  assert.deepEqual(later.history(0).entries, [entry]);
  const { register } = config;
  assert.equal(later.ledger.find(register, 1).cents, 80000);
  now++;
  const reversed = change(state, { type: 'reverse', id: 1 }, now).entries[1];
  assert.throws(() => book.append([{ ...reversed, lines: [{ ...reversed.lines[0], name: 'Changed' }] }]), InvalidSale);
  assert.equal(book.append([reversed]), 2);
  db.sql('UPDATE receipt SET value=(SELECT value FROM receipt WHERE id=2) WHERE id=1');
  assert.throws(() => book.history(0));
});

test('a rehearsal outbox cannot run after midnight, even with its former activation settings', t => {
  const db = sqlite(':memory:');
  t.after(() => db.close());
  let now = newYear - 500;
  const env = setup();
  const cash = settings('live', env);
  const book = new Cashbook(db, { ...cash, stage: 'rehearsal', register: 'ZK-0123456789AB' }, {}, () => now);
  assert.ok(book.open());
  now = newYear;
  assert.ok(!book.open());
  assert.throws(() => book.append([]), NotOpen);
});

test('no browser build has a server sender, trust anchor, private key or runtime mode switch', () => {
  for (const register of ['live', 'rehearsal']) {
    assert.throws(() => assetsFor(true, { cloud: true, register }));
    assert.throws(() => assetsFor(false, { register }));
    const assets = assetsFor(false, { cloud: true, register });
    assert.equal(assets.get('/release.js'), 'export const stage = "' + register + '";');
    assert.match(assets.get('/sw.js'), new RegExp('salon-' + register + '-'));
    assert.ok(!assets.has('/lookup.js') && !assets.has('/worker.js') && !assets.has('/navod.pdf'));
    const files = [...assets].filter(([name]) => name.endsWith('.js')).map(([, data]) => String(data)).join('\n');
    assert.ok(!/trzbyeet\.gov|PRIVATE KEY|RECOVERY_KEY|SIGNING_KEY|CRLDistribution|ACCESS_USERS/.test(files));
    assert.ok(!files.includes('playground-v1'));
  }
  assert.throws(() => assetsFor(false, { register: 'training', cloud: true }));
  for (const assets of [assetsFor(false), assetsFor(true), assetsFor(true, { cloud: true })]) {
    assert.ok(!assets.has('/connection.js') && !assets.has('/release.js'));
    assert.ok(!String(assets.get('/mode.js')).includes('register-v1'));
  }
});

test('bounded transfer updates preserve the whole history beyond the old 512 KiB limit', t => {
  const db = sqlite(':memory:');
  t.after(() => db.close());
  const env = setup();
  env.REGISTER = JSON.stringify({ ...JSON.parse(env.REGISTER), iban: 'CZ3699990000190000000123' });
  env.SALON_GATE = activation(env);
  const config = settings('live', env);
  const book = new Cashbook(db, config, {}, () => newYear + 50000);
  const sale = [{ type: 'add', id: 1 }, { type: 'method', method: 'qr' }, { type: 'confirm' }]
    .reduce((state, action) => change(state, action, newYear + 5), samples()).entries[0];
  book.append([sale]);
  const checks = Array.from({ length: 12000 }, (_, i) =>
    ({ id: 1, at: newYear + 10 + i, result: i % 2 ? 'pending' : 'matched' }));
  assert.ok(Buffer.byteLength(JSON.stringify(checks)) > 512 * 1024);
  const base = { catalogue: config.prices, count: 1 };
  for (let offset = 0; offset < checks.length; offset += 1000) {
    const batch = { ...base, offset, revision: offset + 1000, paymentChecks: checks.slice(offset, offset + 1000) };
    book.saveBook(batch);
    if (offset === 1000) book.saveBook(batch); // Lost acknowledgement.
  }
  const last = { ...base, revision: 12001, offset: 12000, paymentChecks: [] };
  assert.throws(() => book.saveBook({ ...last, offset: 12001 }), Conflict);
  assert.throws(() => book.saveBook({ ...last, offset: 11999 }), Conflict);
  const nonce = randomUUID();
  const copy = book.archive({ nonce, after: 0, count: 1, revision: 12000 });
  const report = readArchive(JSON.stringify({ format: 'salon-journal-1', nonce, pages: [copy.sealed] }), config);
  assert.equal(report.history.length, checks.length);
  assert.equal(report.history.at(-1).result, 'pending');

  // A larger pre-paging book must survive a failed upgrade intact. The
  // archive and phone still receive a single ordered history afterwards.
  const legacy = sqlite(':memory:');
  t.after(() => legacy.close());
  const previous = new Cashbook(legacy, config, {}, () => newYear + 70000);
  previous.append([sale]);
  legacy.sql('INSERT INTO book VALUES (1,?,?)', checks.length,
    previous.vault.seal('book', { catalogue: base.catalogue, paymentChecks: checks }));
  legacy.sql("CREATE TEMP TRIGGER fail_book BEFORE INSERT ON book BEGIN SELECT RAISE(ABORT, 'no room'); END");
  assert.throws(() => previous.saveBook(last), /no room/);
  assert.equal(legacy.sql('SELECT count(*) AS n FROM transfer_page')[0].n, 0);
  assert.deepEqual(previous.book().paymentChecks, checks);
  legacy.sql('DROP TRIGGER fail_book');
  previous.saveBook(last);
  const first = legacy.sql('SELECT value FROM transfer_page WHERE id=0')[0].value;
  const extra = Array.from({ length: 48001 }, (_, i) =>
    ({ id: 1, at: newYear + 12010 + i, result: i % 2 ? 'pending' : 'matched' }));
  previous.saveBook({ ...last, revision: 60002, paymentChecks: extra });
  const reopened = new Cashbook(legacy, config, {}, () => newYear + 70000);
  assert.deepEqual(reopened.book().paymentChecks, checks.concat(extra));
  const pages = legacy.sql('SELECT value FROM transfer_page ORDER BY id');
  assert.equal(pages.length, 60);
  assert.equal(pages[0].value, first);
  assert.ok(pages.every(page => page.value.length < 100000));
  assert.ok(legacy.sql('SELECT length(value) AS n FROM book')[0].n < 100000);
  legacy.sql('DELETE FROM transfer_page WHERE id=1');
  assert.throws(() => reopened.book(), Conflict);
});

test('a report changing between backup pages invalidates the mixed copy', t => {
  const db = sqlite(':memory:');
  t.after(() => db.close());
  const config = settings('live', setup());
  const book = new Cashbook(db, config, {}, () => newYear + 500);
  const state = [{ type: 'add', id: 1 }, { type: 'method', method: 'cash' }, { type: 'confirm' }]
    .reduce((state, action) => change(state, action, newYear + 5), samples());
  for (let id = 1; id <= 40; id++) book.append([{ ...state.entries[0], id }]);
  const reversal = change(state, { type: 'reverse', id: 1 }, newYear + 10).entries[1];
  book.append([{ ...reversal, id: 41, refunds: 40 }]);
  const options = { nonce: randomUUID(), count: 41, revision: 0 };
  const first = book.archive({ ...options, after: 0 });
  for (const id of [40, 41]) {
    book.ledger.finish(book.ledger.claim(config.register, id), {
      status: 'accepted', pok: randomUUID() + '-00', received: new Date(newYear + 500).toISOString()
    });
  }
  const last = book.archive({ ...options, after: 40 });
  const read = page => readArchive(JSON.stringify({ format: 'salon-journal-1', nonce: options.nonce,
    pages: [page.sealed, last.sealed] }), config);
  assert.throws(() => read(first));
  const fresh = book.archive({ ...options, after: 0 });
  assert.notEqual(first.resultRevision, last.resultRevision);
  assert.equal(fresh.resultRevision, last.resultRevision);
  assert.equal(read(fresh).rows[39].report, 'EET potvrzeno');
});

test('encrypted multi-page backup is read only, complete and tied to the same recovery key', async t => {
  const db = sqlite(':memory:');
  const dir = await mkdtemp(join(tmpdir(), 'salon-test-'));
  t.after(async () => { db.close(); await rm(dir, { recursive: true, force: true }); });
  const env = setup();
  const config = settings('live', env);
  const data = { stage: 'live', register: JSON.parse(env.REGISTER), generation: 1, prices: config.prices,
    operator: env.ACCESS_USERS, site: { host: env.SALON_HOST, team: env.ACCESS_TEAM }, recovery: env.RECOVERY_KEY };
  const book = new Cashbook(db, config, {}, () => newYear + 500);
  const nonce = randomUUID();
  const options = { nonce, count: 0, after: 0, revision: 0 };
  const empty = { format: 'salon-journal-1', nonce, pages: [book.archive(options).sealed] };
  assert.equal(readArchive(JSON.stringify(empty), config).all.count, 0);
  assert.throws(() => book.archive({ ...options, nonce: '' }), InvalidSale);
  const [sale] = [{ type: 'add', id: 1 }, { type: 'method', method: 'cash' }, { type: 'confirm' }]
    .reduce((state, action) => change(state, action, newYear + 5), samples()).entries;
  for (let id = 1; id <= 41; id++) book.append([{ ...sale, id }]);
  assert.throws(() => book.archive(options), Conflict);
  const first = book.archive({ ...options, count: 41 });
  assert.equal(first.next, 40);
  const last = book.archive({ ...options, count: 41, after: first.next });
  assert.equal(last.next, 41);
  const pages = [first.sealed, last.sealed];
  const archive = { ...empty, pages };
  const body = JSON.stringify(archive);
  const report = readArchive(body, config);
  assert.equal(report.all.count, 41);
  assert.equal(report.all.net, 41 * 80000);
  assert.equal(report.rows[0].report, 'Čeká na EET');
  assert.deepEqual(report.catalogue, config.prices);
  // Even a well-formed file must not turn incomplete stored evidence
  // into a confirmation in the recovered workbook.
  const label = 'archive/' + nonce + '/0';
  const page = book.vault.read(label, first.sealed);
  const success = { ...page.results[0], status: 'accepted', attempts: 1,
    pok: randomUUID() + '-00', received: new Date(newYear + 500).toISOString() };
  const duplicate = { ...page, results: [success, { ...success, sequence: 2, pok: success.pok.toUpperCase() },
    ...page.results.slice(2)] };
  assert.throws(() => readArchive(JSON.stringify({ ...archive,
    pages: [book.vault.seal(label, duplicate), last.sealed] }), config));
  for (const edit of [{ pok: 'incomplete' }, { pok: randomUUID() + '-ff' }, { attempts: 0 },
    { received: '0' }, { warnings: [-1] }, { code: 4 }]) {
    page.results[0] = { ...success, ...edit };
    const invalid = { ...archive, pages: [book.vault.seal(label, page), last.sealed] };
    assert.throws(() => readArchive(JSON.stringify(invalid), config));
  }
  for (const raw of [config.register, env.RECOVERY_KEY, sale.lines[0].name, 'createdAt', 'paymentChecks']) {
    assert.ok(!body.includes(raw));
  }
  for (const bad of [{ nonce: randomUUID() }, { pages: [] }, { pages: pages.slice(0, 1) },
    { pages: [...pages].reverse() }, { pages: [...pages, last.sealed] },
    { pages: [first.sealed.slice(0, 60) + '!!' + first.sealed.slice(62), last.sealed] }]) {
    assert.throws(() => readArchive(JSON.stringify({ ...archive, ...bad }), config));
  }
  assert.throws(() => readArchive(body, settings('live', setup())));
  book.saveBook({ revision: 1, count: 41, paymentChecks: [], catalogue: config.prices });
  assert.throws(() => book.archive({ ...options, count: 41, after: 40 }), Conflict);
  const file = join(dir, 'copy.salon');
  await writeFile(file, body, { mode: 0o600 });
  const saved = join(dir, await recover(data, file, dir));
  assert.equal((await stat(saved)).mode & 0o777, 0o600);
  const sheets = unzipSync(await readFile(saved));
  const xml = Object.values(sheets).map(item => strFromU8(item)).join(' ');
  assert.ok(xml.includes('Ceník') && xml.includes('Čeká na EET') && xml.includes(sale.lines[0].name));
  assert.equal(book.count(), 41);
  assert.deepEqual(db.sql('SELECT * FROM attempt'), []);
});
