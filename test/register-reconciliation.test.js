import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { change, samples } from '../app/model.js';
import { sqlite } from '../reporting/sqlite.js';
import { Conflict, InvalidSale } from '../reporting/ledger.js';
import { Cashbook } from '../register/journal.js';
import { Reconciliation } from '../register/reconciliation.js';
import { custody, EvidenceConflict } from '../cloudflare/register/custody.js';

const register = 'SAL-001122334455';
const at = Date.parse('2027-01-03T11:00:00Z');
const minute = 60000;
const purchase = { type: 'sale', id: 1, method: 'cash', corrects: null, status: 'saved', createdAt: at, savedAt: at,
  lines: [{ itemId: 1, name: 'Ošetření', qty: 1, price: 80000 }] };
const accepted = () => ({ status: 'accepted', pok: randomUUID() + '-01', received: new Date(at).toISOString(), warnings: [] });

function setup(t) {
  const db = sqlite(':memory:');
  const other = sqlite(':memory:');
  t.after(() => { db.close(); other.close(); });
  let time = at;
  const config = { stage: 'live', register, armed: true, scope: 'test', recoveryKey: randomBytes(32),
    iban: 'CZ3699990000190000000123' };
  const key = randomBytes(32).toString('hex');
  const privateStore = () => custody(other.sql, config, key);
  let lost = false;
  const requests = [];
  const send = async (sale, attempt) => {
    const store = privateStore();
    const previous = store.claim(sale, attempt, time);
    if (previous) return previous;
    requests.push(sale);
    const answer = store.confirm(sale, accepted());
    if (lost) throw new Error('test interruption between services');
    return answer;
  };
  const book = new Cashbook(db, config, { send }, () => time);
  const audit = () => new Reconciliation(book);
  audit();
  const advance = ms => { time += ms; };
  const compare = (rows, high) => privateStore().compare(rows, high);
  const insert = async (count = 1) => {
    for (let i = 0; i < count; i++) book.append([{ ...purchase, id: book.count() + 1 }]);
    await book.ledger.drain(count);
  };
  return { db, other, book, audit, advance, compare, insert, requests, privateStore,
    fail: () => { lost = true; }, alert: () => db.sql('SELECT code FROM pending_alert ORDER BY code').map(r => r.code) };
}

test('reconciliation independently balances split returns, rounding, corrections and exact QR haléře', async t => {
  const { book, advance, audit, compare, alert } = setup(t);
  const state = [
    { type: 'custom', name: 'Ošetření', price: '199,50' }, { type: 'method', method: 'cash' }, { type: 'confirm' },
    { type: 'refund', id: 1, amounts: [5049] }, { type: 'reverse', id: 1 },
    { type: 'add', id: 1 }, { type: 'method', method: 'qr' }, { type: 'confirm' },
    { type: 'correctPrice', id: 4, index: 0, price: '799,49' }
  ].reduce((value, action) => change(value, action, at), { ...samples(), register, cashRounding: true });
  for (const entry of state.entries.slice(0, 4)) book.append([entry]);
  book.append(state.entries.slice(4));
  await book.ledger.drain();
  advance(minute);
  await audit().scan(compare);
  assert.deepEqual(JSON.parse(audit().state().summary), {
    at: at + minute, through: 6, net: 79949, accepted: 6, confirmed: 79949, changed: false
  });
  assert.equal(audit().review(), false);
  assert.deepEqual(alert(), []);
});

test('stored QR receipts remain verifiable after a manual match and disabling new QR sales', async t => {
  const { book, advance, audit, compare, alert } = setup(t);
  const entry = { ...purchase, method: 'qr' };
  book.append([entry]);
  await book.ledger.drain();
  const { items, favourites, nextItem } = samples();
  book.saveBook({ count: 1, revision: 1, catalogue: { items, favourites, nextItem },
    paymentChecks: [{ id: 1, result: 'matched', at }] });
  book.config.iban = null;
  assert.equal(book.append([entry]), 1);
  assert.throws(() => book.append([{ ...entry, id: 2 }]), InvalidSale);
  advance(minute);
  await audit().scan(compare);
  assert.equal(audit().review(), false);
  assert.equal(JSON.parse(audit().state().summary).accepted, 1);
  assert.deepEqual(alert(), []);
});

test('a cash-only register can adjust historical QR receipts without enabling new QR sales', async t => {
  const { book, advance, audit, compare, alert } = setup(t);
  const model = (...actions) => actions.reduce((state, action) => change(state, action, at),
    { ...samples(), register, cashRounding: true });
  const pay = method => [{ type: 'add', id: 1 }, { type: 'method', method }, { type: 'confirm' }];
  const { entries } = model(...pay('qr'), ...pay('qr'), ...pay('cash'),
    { type: 'refund', id: 1, amounts: [12345] }, { type: 'reverse', id: 1 },
    { type: 'correctPrice', id: 2, index: 0, price: '750,75' },
    { type: 'correctPrice', id: 3, index: 0, price: '750' });
  for (const entry of entries.slice(0, 3)) book.append([entry]);
  await book.ledger.drain();
  book.config.iban = null;
  for (const entry of entries.slice(3, 5)) book.append([entry]);
  assert.throws(() => book.append([{ ...entries[6], id: 6, corrects: 1 }]), InvalidSale);
  assert.equal(book.append(entries.slice(5, 7)), 6);
  assert.equal(book.append(entries.slice(5, 7)), 6);
  assert.throws(() => book.append([entries[7], { ...entries[8], method: 'qr' }]), InvalidSale);
  assert.equal(book.count(), 7);
  book.append(entries.slice(7));
  await book.ledger.drain();
  advance(minute);
  await audit().scan(compare);
  assert.deepEqual(book.history(0).entries, entries);
  assert.equal(audit().review(), false);
  assert.deepEqual(JSON.parse(audit().state().summary), {
    at: at + minute, through: 9, net: 150075, accepted: 9, confirmed: 150075, changed: false
  });
  assert.deepEqual(alert(), []);
});

test('a genuine rejection is consistent with the signer but still notifies the owner', async t => {
  const { book, privateStore, advance, audit, compare, alert } = setup(t);
  book.append([purchase]);
  const job = book.ledger.claim(register, 1);
  privateStore().claim(job.sale, job.attempt, at);
  book.ledger.finish(job, { status: 'rejected', code: 4 });
  advance(minute);
  await audit().scan(compare);
  assert.equal(book.state(1).status, 'rejected');
  assert.equal(audit().review(), false);
  assert.equal(JSON.parse(audit().state().summary).accepted, 0);
  assert.deepEqual(alert(), ['reporting']);
});

test('a reply lost between signer and register reuses the saved POK without another authority submission', async t => {
  const { insert, book, advance, audit, compare, requests, other, fail, privateStore } = setup(t);
  fail();
  await insert();
  assert.equal(book.state(1).status, 'retry');
  const storage = JSON.stringify(other.sql('SELECT * FROM confirmation'));
  const replay = privateStore().claim(requests[0], { id: randomUUID(), sent: at, first: false, check: false }, at);
  assert.ok(!storage.includes(replay.pok) && !storage.includes(replay.received) && !storage.includes(String(at)));
  advance(15000);
  await audit().scan(compare);
  assert.equal(JSON.parse(audit().state().summary).accepted, 0);
  assert.equal(audit().review(), false);
  advance(5000);
  await book.ledger.drain();
  assert.equal(book.state(1).pok, replay.pok);
  assert.equal(book.state(1).attempts, 2);
  assert.equal(requests.length, 1);
  advance(720 * minute);
  await audit().scan(compare);
  assert.equal(JSON.parse(audit().state().summary).accepted, 1);
  assert.deepEqual(privateStore().confirm(requests[0], { ...replay, pok: replay.pok.toUpperCase() }), replay);
  assert.equal(privateStore().review(), false);
});

test('conflicting private evidence survives restart, holds only that transmission and stays out of retries', async t => {
  const { book, advance, audit, compare, requests, other, privateStore, insert } = setup(t);
  await insert();
  const original = book.state(1).pok;
  book.append([{ ...purchase, id: 2 }]);
  const job = book.ledger.claim(register, 2);
  const { sale, attempt } = job;
  privateStore().claim(sale, attempt, at);
  const reply = { ...accepted(), pok: original.toUpperCase() };
  assert.throws(() => privateStore().confirm(sale, reply), EvidenceConflict);
  assert.equal(privateStore().review(), true);
  assert.ok(!JSON.stringify(other.sql('SELECT * FROM dispute')).toLowerCase().includes(original));
  assert.throws(() => privateStore().claim(sale, attempt, at), EvidenceConflict);
  assert.throws(() => privateStore().confirm(sale, accepted()), EvidenceConflict);
  book.ledger.finish(job, { status: 'review' });
  assert.equal(audit().review(), true);
  advance(720 * minute);
  await book.ledger.drain();
  await audit().scan(compare);
  assert.equal(audit().review(), true);
  assert.equal(book.state(1).pok, original);
  assert.equal(book.state(2).status, 'review');
  assert.equal(book.ledger.next(), undefined);
  assert.equal(requests.length, 1);
  await insert();
  assert.equal(book.state(3).status, 'accepted');
});

test('a late contradictory POK cannot replace the original or escape the next review', async t => {
  const { book, advance, audit, compare, requests, privateStore, insert } = setup(t);
  await insert();
  const original = book.state(1).pok;
  assert.throws(() => privateStore().confirm(requests[0], accepted()), EvidenceConflict);
  assert.equal(privateStore().review(), true);
  advance(minute);
  await audit().scan(compare);
  assert.equal(audit().review(), true);
  assert.equal(book.state(1).pok, original);
});

for (const [label, changeData] of [
  ['missing receipt in the middle', ({ db }) => db.sql('DELETE FROM receipt WHERE id=2')],
  ['two missing tails', ({ db }) => {
    db.sql('DELETE FROM receipt WHERE id=3');
    db.sql('DELETE FROM attempt WHERE sequence=3');
    db.sql('DELETE FROM sale WHERE sequence=3');
  }],
  ['restored earlier register including its original counter', ({ db }) => {
    db.sql('DELETE FROM receipt WHERE id=3');
    db.sql('DELETE FROM attempt WHERE sequence=3');
    db.sql('DELETE FROM sale WHERE sequence=3');
    db.sql('UPDATE issued SET last=2');
  }],
  ['equal and opposite discrepancies', ({ db }) => db.sql('UPDATE sale SET cents=cents+(CASE WHEN sequence=1 THEN 100 ELSE -100 END) WHERE sequence<=2')],
  ['missing attempt', ({ db }) => db.sql('DELETE FROM attempt WHERE sequence=2')],
  ['attempt and confirmation replaced by an apparently unsent record', ({ db }) => {
    db.sql('DELETE FROM attempt WHERE sequence=2');
    db.sql("UPDATE sale SET status='waiting',attempts=0,due=?,pok=NULL,received=NULL WHERE sequence=2", at);
  }],
  ['a confirmed entry given a new retry time', ({ db }) => db.sql('UPDATE sale SET due=? WHERE sequence=2', at)],
  ['a second service losing its submission record', ({ other }) => other.sql('DELETE FROM submitted WHERE sequence=2')],
  ['missing signer confirmation', ({ other }) => other.sql('DELETE FROM confirmation WHERE sequence=2')],
  ['a changed, plausible POK', ({ db }) => db.sql('UPDATE sale SET pok=? WHERE sequence=2', accepted().pok)],
  ['duplicated POK', ({ db }) => db.sql('UPDATE sale SET pok=(SELECT pok FROM sale WHERE sequence=1) WHERE sequence=2')],
  ['changed confirmation time', ({ db }) => db.sql('UPDATE sale SET received=? WHERE sequence=2', new Date(at + 1000).toISOString())],
  ['missing warning', ({ db }) => db.sql("UPDATE sale SET warnings='[1]' WHERE sequence=2")],
  ['invalid encrypted receipt', ({ db }) => db.sql("UPDATE receipt SET value='wrong' WHERE id=2")]
]) {
  test('review and preserve records on ' + label, async t => {
    const fixture = setup(t);
    const { insert, book, advance, audit, compare, alert, requests } = fixture;
    await insert(3);
    changeData(fixture);
    advance(minute);
    await audit().scan(compare);
    assert.ok(audit().review());
    assert.ok(alert().includes('reconciliation'));
    assert.equal(requests.length, 3);
    if (label === 'two missing tails') assert.throws(() => book.append([{ ...purchase, id: 3 }]), Conflict);
  });
}

test('waiting and sending must preserve a retry time and a valid transmission lease', async t => {
  const { db, book, advance, audit, compare } = setup(t);
  book.append([purchase]);
  advance(minute);
  await audit().scan(compare);
  assert.equal(JSON.parse(audit().state().summary).accepted, 0);
  db.sql('UPDATE sale SET due=NULL');
  advance(720 * minute);
  await audit().scan(compare);
  assert.equal(audit().review(), true);
  db.sql('UPDATE sale SET due=?', at);
  const job = book.ledger.claim(register, 1);
  advance(5 * minute);
  await audit().scan(compare);
  assert.equal(audit().review(), false);
  db.sql('UPDATE sale SET active=?', randomUUID());
  advance(720 * minute);
  await audit().scan(compare);
  assert.equal(audit().review(), true);
  db.sql('UPDATE sale SET active=?', job.attempt.id);
  await book.ledger.drain();
  advance(5 * minute);
  await audit().scan(compare);
  assert.equal(audit().review(), false);
  assert.equal(JSON.parse(audit().state().summary).accepted, 1);
});

test('a concurrent service claim retries the comparison without a mismatch or a repeated sale', async t => {
  const { book, advance, audit, compare, requests, alert } = setup(t);
  book.append([purchase]);
  advance(minute);
  await audit().scan(async (rows, high) => {
    await book.ledger.drain();
    return compare(rows, high);
  });
  assert.equal(audit().review(), false);
  assert.deepEqual(alert(), []);
  advance(minute);
  await audit().scan(compare);
  assert.equal(JSON.parse(audit().state().summary).accepted, 1);
  assert.equal(requests.length, 1);
});

test('a large scan resumes by page, prioritises payment progress and revisits a changing snapshot', async t => {
  const { insert, book, advance, audit, compare, alert } = setup(t);
  await insert(125);
  advance(minute);
  await audit().scan(compare);
  assert.equal(JSON.parse(audit().state().progress).after, 60);
  await insert();
  advance(1000);
  await audit().scan(compare);
  assert.equal(JSON.parse(audit().state().progress).after, 120);
  advance(1000);
  await audit().scan(compare);
  assert.equal(JSON.parse(audit().state().summary).changed, true);
  advance(5 * minute);
  for (let i = 0; i < 3; i++) { await audit().scan(compare); advance(1000); }
  const done = JSON.parse(audit().state().summary);
  assert.equal(done.through, 126);
  assert.equal(done.confirmed, 126 * 80000);
  assert.equal(done.changed, false);
  assert.deepEqual(alert(), []);
  assert.equal(book.count(), 126);
});

test('transport trouble or concurrent sales do not masquerade as an accounting mismatch', async t => {
  const { advance, insert, compare, audit, alert } = setup(t);
  await insert(1);
  advance(minute);
  await audit().scan(async () => { await insert(1); return false; });
  assert.equal(audit().review(), false);
  assert.deepEqual(alert(), []);
  advance(minute);
  await audit().scan(async () => { throw new Error('test service outage'); });
  assert.equal(audit().review(), false);
  assert.deepEqual(alert(), []);
  advance(minute);
  await audit().scan(compare);
  assert.equal(JSON.parse(audit().state().summary).through, 2);
});

test('an interrupted comparison is retried and only sustained uncertainty is escalated', async t => {
  const { insert, advance, audit, compare, alert } = setup(t);
  await insert();
  for (let i = 1; i <= 3; i++) {
    advance(minute);
    await audit().scan(() => { throw new Error('Simulated RPC outage'); });
    assert.equal(audit().review(), false);
    assert.deepEqual(alert(), i < 3 ? [] : ['reconciliation']);
    assert.equal(JSON.parse(audit().state().progress).retries, i);
  }
  advance(minute);
  await audit().scan(compare);
  assert.equal(JSON.parse(audit().state().summary).accepted, 1);
});

test('only one forward leases an alert and a concurrent distinct alert survives a failed reply', async t => {
  const { audit, advance, alert } = setup(t);
  const gate = Promise.withResolvers();
  const sent = [];
  const notify = async code => { sent.push(code); return gate.promise; };
  audit().alert('backup');
  const first = audit().forward(notify);
  await audit().forward(notify);
  audit().alert('reporting');
  gate.reject(new Error('Simulated failure'));
  await first;
  assert.deepEqual(sent, ['backup']);
  assert.deepEqual(alert(), ['backup', 'reporting']);
  await audit().forward(code => code === 'reporting');
  assert.deepEqual(alert(), ['backup']);
  advance(minute);
  await audit().forward(code => code === 'backup');
  assert.deepEqual(alert(), []);
});

test('activity on other pages cannot hide a missing confirmation near the end of the book', async t => {
  const { other, advance, insert, compare, audit, alert } = setup(t);
  await insert(61);
  other.sql('DELETE FROM confirmation WHERE sequence=61');
  advance(minute);
  await audit().scan(compare);
  await insert();
  advance(1000);
  await audit().scan(compare);
  assert.equal(audit().review(), true);
  assert.deepEqual(alert(), ['reconciliation']);
});

test('a concurrent transmission on another page cannot mask a mismatch in the page being checked', async t => {
  const { book, other, advance, insert, compare, audit } = setup(t);
  await insert(60);
  book.append([{ ...purchase, id: 61 }]);
  other.sql('DELETE FROM confirmation WHERE sequence=1');
  advance(minute);
  await audit().scan(async (rows, high) => {
    await book.ledger.drain();
    return compare(rows, high);
  });
  assert.equal(book.state(61).status, 'accepted');
  assert.equal(audit().review(), true);
});

test('a changing scan must not clear an outstanding review until a stable pass succeeds', async t => {
  const { advance, insert, compare, audit } = setup(t);
  await insert(61);
  advance(minute);
  await audit().scan(() => false);
  assert.equal(audit().review(), true);
  advance(5 * minute);
  await audit().scan(compare);
  await insert();
  advance(1000);
  await audit().scan(compare);
  assert.equal(JSON.parse(audit().state().summary).changed, true);
  assert.equal(audit().review(), true);
  advance(5 * minute);
  await audit().scan(compare);
  advance(1000);
  await audit().scan(compare);
  assert.equal(audit().review(), false);
});

test('a page that loses contact or races a new sale retries from its own cursor, with bounded escalation', async t => {
  const { advance, insert, compare, audit, alert } = setup(t);
  await insert(61);
  advance(minute);
  await audit().scan(compare);
  for (let i = 0; i < 3; i++) {
    advance(minute);
    await audit().scan(async () => { await insert(); return false; });
    assert.equal(JSON.parse(audit().state().progress)?.after, 60);
    assert.equal(audit().review(), false);
    assert.deepEqual(alert(), i < 2 ? [] : ['reconciliation']);
  }
  advance(minute);
  await audit().scan(() => null);
  assert.equal(JSON.parse(audit().state().progress).after, 60);
  advance(minute);
  await audit().scan(compare);
  const done = JSON.parse(audit().state().summary);
  assert.equal(done.through, 61);
  assert.equal(done.net, 61 * 80000);
  assert.equal(done.changed, true);
  assert.equal(audit().review(), false);
});

test('late and rejected receipts trigger fixed alerts, retained across failed delivery and service restart', async t => {
  const { book, db, audit, alert, advance } = setup(t);
  book.append([purchase]);
  const check = () => audit().urgent();
  check();
  assert.deepEqual(alert(), []);
  advance(15 * minute);
  check();
  assert.deepEqual(alert(), ['reporting']);
  await audit().forward(async () => false);
  assert.deepEqual(alert(), ['reporting']);
  advance(minute);
  await audit().forward(async code => code === 'reporting');
  assert.deepEqual(alert(), []);
  db.sql("UPDATE sale SET status='rejected',at=?,due=NULL", at + 16 * minute);
  check();
  audit().alert('backup');
  audit().alert('arbitrary text');
  check();
  assert.deepEqual(alert(), ['backup', 'reporting']);
});

test('interrupted claims back off, notify and leave independent receipts and late confirmations usable', async t => {
  const { db, book, advance, audit, alert, requests } = setup(t);
  book.append([purchase]);
  const claim = () => book.ledger.claim(register, 1);
  const first = claim();
  for (const [i, seconds] of [30, 60, 120, 240, 300, 300].entries()) {
    assert.equal(book.ledger.find(register, 1).due, book.now() + seconds * 1000);
    assert.deepEqual(alert(), i < 3 ? [] : ['reporting']);
    assert.equal(audit().review(), false);
    advance(seconds * 1000 - 1);
    assert.equal(claim(), null);
    advance(1);
    if (i === 0) book.append([{ ...purchase, id: 2 }]);
    assert.equal(claim().attempt.first, false);
    if (i === 1) {
      assert.equal(book.ledger.next().sequence, 2);
      await book.ledger.drain(1);
      assert.equal(book.state(2).status, 'accepted');
    }
  }
  assert.equal(db.sql("SELECT COUNT(*) AS n FROM attempt WHERE status='interrupted'")[0].n, 6);
  await audit().forward(code => code === 'reporting');
  assert.deepEqual(alert(), []);
  book.ledger.finish(first, accepted());
  assert.equal(book.state(1).status, 'accepted');
  assert.equal(book.ledger.next(), undefined);
  assert.equal(requests.length, 1);
});

test('an untagged scan resumes on its next page and upgrades on write', async t => {
  const { db, advance, insert, compare, audit, requests } = setup(t);
  await insert(121);
  advance(minute);
  await audit().scan(compare);
  const old = JSON.parse(audit().state().progress);
  assert.equal(old.format, 1);
  delete old.format;
  db.sql('UPDATE reconciliation SET progress=?', JSON.stringify(old));
  advance(1000);
  await audit().scan((rows, count) => {
    assert.equal(rows[0].sale.sequence, 61);
    return compare(rows, count);
  });
  const current = JSON.parse(audit().state().progress);
  assert.equal(current.format, 1);
  assert.equal(current.after, 120);
  advance(1000);
  await audit().scan(compare);
  assert.equal(JSON.parse(audit().state().summary).accepted, 121);
  assert.equal(requests.length, 121);
});

test('a newer scan format stays intact for review and cannot clear an earlier problem', async t => {
  const { db, advance, audit, alert } = setup(t);
  const future = JSON.stringify({ format: 2, cursor: 'unknown' });
  db.sql('UPDATE reconciliation SET progress=?,problem=1', future);
  let calls = 0;
  for (let i = 0; i < 2; i++) {
    if (i === 1) db.sql('UPDATE issued SET last=1');
    advance(5 * minute);
    await audit().scan(() => { calls++; return true; });
    assert.equal(audit().state().progress, future);
    assert.equal(audit().review(), true);
  }
  assert.equal(calls, 0);
  assert.deepEqual(alert(), ['reconciliation']);
});

test('an invalid cursor cannot skip receipts or publish totals', async t => {
  const { db, advance, insert, audit, compare } = setup(t);
  await insert(61);
  advance(minute);
  await audit().scan(compare);
  const cursor = JSON.parse(audit().state().progress);
  db.sql('UPDATE reconciliation SET progress=?', JSON.stringify({ ...cursor, after: 61 }));
  advance(1000);
  await audit().scan(compare);
  assert.equal(audit().review(), true);
  assert.equal(audit().state().summary, null);
  advance(5 * minute);
  await audit().scan(compare);
  assert.equal(JSON.parse(audit().state().progress).after, 60);
  assert.equal(audit().review(), true);
});

test('a saved cursor cannot finish a whole page without consulting the signer', async t => {
  const { db, advance, insert, audit, compare } = setup(t);
  await insert(60);
  const completed = { format: 1, through: 60, after: 60, net: 4800000, accepted: 60, confirmed: 4800000,
    version: audit().revision(), retries: 0 };
  db.sql('UPDATE reconciliation SET progress=?,problem=1', JSON.stringify(completed));
  advance(minute);
  await audit().scan(compare);
  assert.equal(audit().review(), true);
  assert.equal(audit().state().summary, null);
  advance(5 * minute);
  await audit().scan(compare);
  assert.equal(audit().review(), false);
  assert.equal(JSON.parse(audit().state().summary).accepted, 60);
});
