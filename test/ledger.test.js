import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Ledger, Conflict, InvalidSale, deadlineMs } from '../reporting/ledger.js';
import { sqlite } from '../reporting/sqlite.js';

const at = Date.parse('2026-12-19T13:30:00Z');
const sale = { register: 'PG-0123456789AB', sequence: 1, cents: 90000, kind: 'sale', parent: null, at };
const reversal = { ...sale, sequence: 2, at: at + 1000, kind: 'reverse', cents: -90000, parent: 1 };
const corrected = { ...sale, sequence: 3, at: at + 2000, kind: 'corrected', cents: 80000, parent: 1 };
const ok = { status: 'accepted', pok: 'fake-test-only' };

function setup(t, answer = () => ok, persistent = false) {
  let path = ':memory:';
  if (persistent) {
    const dir = mkdtempSync(join(tmpdir(), 'pg-salon-test-'));
    path = join(dir, 'test.sqlite');
    t.after(() => rmSync(dir, { recursive: true, force: true }));
  }
  const ctx = { requests: [], now: at + 3000 };
  const send = async (item, message) => {
    ctx.requests.push({ item, message });
    return answer(ctx.requests.length, item);
  };
  ctx.open = () => {
    ctx.db?.close();
    ctx.db = sqlite(path);
    ctx.ledger = new Ledger(ctx.db, send, () => ctx.now);
  };
  t.after(() => ctx.db.close());
  ctx.open();
  return ctx;
}

test('the first attempt is persisted before I/O, concurrent phone taps never duplicate it', async t => {
  const block = Promise.withResolvers();
  const c = setup(t, () => block.promise);
  const a = c.ledger.submit(sale);
  assert.equal(c.ledger.find(sale.register, 1).status, 'sending');
  assert.equal(c.db.sql('SELECT COUNT(*) AS n FROM attempt')[0].n, 1);
  assert.equal((await c.ledger.submit(sale)).status, 'sending');
  block.resolve(ok);
  assert.equal((await a).status, 'accepted');
  assert.equal((await c.ledger.submit(sale)).status, 'accepted');
  assert.equal(c.requests.length, 1);
  await assert.rejects(c.ledger.submit({ ...sale, cents: 80000 }), Conflict);
  await c.ledger.submit({ ...sale, sequence: 2 });
  assert.equal(c.requests.length, 2);
});

test('restart after loss of a reply retries unchanged sale with a new UUID and a repeat header', async t => {
  const c = setup(t, i => {
    if (i === 1) throw new Error('timeout');
    return ok;
  }, true);
  assert.equal((await c.ledger.submit(sale)).status, 'retry');
  c.open();
  await c.ledger.drain();
  assert.equal(c.requests.length, 1);
  c.now += 5000;
  await c.ledger.drain();
  assert.equal(c.ledger.state(sale.register, 1).status, 'accepted');
  const [a, b] = c.requests;
  assert.deepEqual(a.item, b.item);
  assert.notEqual(a.message.id, b.message.id);
  assert.equal(a.message.first, true);
  assert.equal(b.message.first, false);
  assert.equal(b.message.sent - a.message.sent, 5000);
  assert.equal(c.ledger.next(), undefined);
});

test('power loss after commit and before response can be recovered without a second sale', async t => {
  const c = setup(t, () => ok, true);
  c.ledger.append(sale);
  c.ledger.claim(sale.register, 1);
  c.open();
  c.now += 31000;
  await c.ledger.drain();
  assert.equal(c.requests[0].message.first, false);
  assert.equal(c.ledger.find(sale.register, 1).attempts, 2);
  assert.equal(c.db.sql("SELECT * FROM attempt WHERE status='interrupted'").length, 1);
});

test('corrections wait for the real outcome and never permit excess or duplicate returns', async t => {
  const c = setup(t, i => i === 1 ? { status: 'retry', code: -1 } : ok);
  await c.ledger.submit(sale);
  assert.equal((await c.ledger.submit(reversal)).status, 'blocked');
  assert.equal((await c.ledger.submit(corrected)).status, 'blocked');
  assert.equal(c.requests.length, 1);
  c.now += 5000;
  await c.ledger.drain();
  assert.deepEqual(c.requests.map(r => r.item.cents), [90000, 90000, -90000, 80000]);
  assert.equal(c.db.sql("SELECT SUM(cents) AS net FROM sale WHERE status='accepted'")[0].net, 80000);
  await assert.rejects(c.ledger.submit({ ...corrected, sequence: 4 }), InvalidSale);
  await assert.rejects(c.ledger.submit({ ...reversal, sequence: 4 }), InvalidSale);
  assert.equal(c.ledger.next(), undefined);
});

test('partial returns, then cancellation of only the remaining amount', async t => {
  const { ledger } = setup(t);
  await ledger.submit(sale);
  await ledger.submit({ ...reversal, kind: 'refund', cents: -10000 });
  await assert.rejects(ledger.submit({ ...reversal, sequence: 3 }), InvalidSale);
  await ledger.submit({ ...reversal, sequence: 3, cents: -80000 });
  await ledger.submit({ ...corrected, sequence: 4 });
  await assert.rejects(ledger.submit({ ...sale, sequence: 5, label: 'extra' }), InvalidSale);
  await assert.rejects(ledger.submit({ ...sale, sequence: 5, cents: -100 }), InvalidSale);
  await assert.rejects(ledger.submit({ ...sale, sequence: 5, at: at + 1000000 }), InvalidSale);
});

test('critical rejection needs help, warnings remain accepted, 48 h is an escalation not an expiry', async t => {
  const c = setup(t, i => i === 1 ? { status: 'rejected', code: 4 } : { ...ok, warnings: [6] });
  const result = await c.ledger.submit(sale);
  assert.equal(result.status, 'rejected');
  assert.equal(result.code, 4);
  c.now += deadlineMs;
  await c.ledger.drain();
  assert.equal(c.requests.length, 1);
  assert.equal(c.ledger.state(sale.register, 1).overdue, true);
  const another = await c.ledger.submit({ ...sale, sequence: 2 });
  assert.deepEqual(another.warnings, [6]);
  assert.equal(another.status, 'accepted');
  assert.equal(another.overdue, false);
});

test('one-tap correction persists both legs before sending and finishes after restart', async t => {
  const c = setup(t, () => ok, true);
  await c.ledger.submit(sale);
  await assert.rejects(c.ledger.submit([reversal, corrected]), InvalidSale);
  assert.equal(c.db.sql('SELECT * FROM sale').length, 1);
  const pair = [reversal, { ...corrected, at: reversal.at }];
  await c.ledger.submit(pair);
  assert.equal(c.ledger.find(sale.register, 3).status, 'waiting');
  c.open();
  await c.ledger.drain();
  await c.ledger.submit(pair);
  assert.deepEqual(c.requests.map(s => s.item.cents), [90000, -90000, 80000]);
  assert.equal(c.ledger.find(sale.register, 3).status, 'accepted');
});

test('restore only compares exact accepted history and never submits a new record', async t => {
  const c = setup(t, () => ({ ...ok, warnings: [4] }));
  const test = records => c.ledger.checkBackup({ count: records.length, records });
  assert.throws(() => test([sale]), Conflict);
  c.ledger.append(sale);
  assert.throws(() => test([sale]), Conflict);
  await c.ledger.drain();
  assert.throws(() => test([{ ...sale, cents: 80000 }]), Conflict);
  assert.throws(() => test([{ ...sale, name: 'Fictional' }]), InvalidSale);
  assert.deepEqual(test([sale]).warnings, [[4]]);
  await c.ledger.submit(reversal);
  assert.throws(() => test([sale]), Conflict);
  assert.throws(() => test([reversal, sale]), Conflict);
  assert.deepEqual(test([sale, reversal]).warnings, [[4], [4]]);
  assert.equal(c.requests.length, 2);
});

test('a missing earlier post defers a correction without registering or rejecting it', async t => {
  const c = setup(t);
  const { action } = await import('../reporting/api.js');
  const pair = [reversal, { ...corrected, at: reversal.at }];
  const send = record => action(c.ledger, '/api/report', JSON.stringify(record));
  assert.equal((await send(pair)).status, 425);
  assert.equal((await send(pair[1])).status, 425);
  assert.equal(c.requests.length, 0);
  assert.equal((await send(sale)).status, 200);
  assert.equal((await send(pair[1])).status, 425);
  assert.equal((await send(pair)).status, 200);
  await c.ledger.drain();
  assert.deepEqual(c.requests.map(item => item.item.cents), [90000, -90000, 80000]);
});

test('private operator status distinguishes attention, deadline and queue without sale details', async t => {
  const { journalStatus } = await import('../reporting/journal-status.js');
  const c = setup(t, count => count === 1 ? { ...ok, warnings: [4] } :
    count === 2 ? { status: 'rejected', code: 4 } : { status: 'retry' });
  assert.equal(journalStatus(c.db.sql, c.now).oldestUnconfirmed, null);
  for (const sequence of [1, 2, 3]) await c.ledger.submit({ ...sale, sequence });
  const result = journalStatus(c.db.sql, c.now + deadlineMs);
  assert.deepEqual([result.records, result.confirmed, result.rejected, result.queued,
    result.warnings, result.overdue], [3, 1, 1, 1, 1, 2]);
  assert.equal(result.oldestUnconfirmed, new Date(at).toISOString());
  assert.deepEqual(result.recentAttempts.map(item => item.status), ['retry', 'rejected', 'accepted']);
  for (const name of [sale.register, 'sequence', 'cents', 'fake-test-only', 'trace', '90000']) {
    assert.equal(JSON.stringify(result).includes(name), false);
  }
  assert.equal(c.requests.length, 3);
});
