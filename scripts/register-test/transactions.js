// Reproducible, bounded financial simulations. The expected orders come
// from the generated inputs, never from a receipt or the app's totals.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { balance, change, samples } from '../../app/model.js';
import { InputError, total } from '../../app/money.js';
import { validSnapshot } from '../../app/schema.js';
import { registerReport } from '../../app/books.js';
import { paymentText } from '../../payments/qr.js';
import { Cashbook } from '../../register/journal.js';
import { Reconciliation } from '../../register/reconciliation.js';
import { sqlite } from '../../reporting/sqlite.js';
import { iban, localChannel, reconcile, reconciliationInput, register } from './accounting.js';

const batches = 200;
const salesPerBatch = 500;
const names = ['Lifting', 'Krém', 'Maska', 'Obočí', 'Masáž', 'Sérum'];
const startTimes = ['2027-01-01T00:00:00+01:00', '2027-03-28T01:58:00+01:00',
  '2027-10-31T02:58:00+02:00', '2027-12-31T23:58:00+01:00', '2028-02-28T23:58:00+01:00'].map(Date.parse);
const price = n => Math.floor(n / 100) + ',' + String(n % 100).padStart(2, '0');

function random(seed) {
  return limit => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * limit);
  };
}

function basket(pick) {
  const offset = pick(names.length);
  return Array.from({ length: 1 + pick(5) }, (_, index) => {
    const fraction = [0, 1, 49, 50, 51, 99, pick(100)][pick(7)];
    const unit = 100 * (20 + pick(2500)) + fraction;
    const qty = pick(100) ? 1 + pick(5) : 99;
    // Leave enough for multiple non-zero returns in either method.
    const off = pick(3) ? 0 : 1 + pick(unit - 500);
    return { name: names[(offset + index) % names.length], unit, qty, off };
  });
}

export async function makeBatch(seed, index, sales = salesPerBatch) {
  const pick = random(seed ^ Math.imul(index + 1, 0x9e3779b1));
  const orders = [], checks = [], transmissions = [], qr = {};
  const config = { stage: 'live', armed: true, register, iban, generation: 1,
    scope: 'simulation', recoveryKey: randomBytes(32) };
  let now = startTimes[index % startTimes.length];
  const clock = () => now;
  const db = sqlite(':memory:');
  const book = new Cashbook(db, config, localChannel(transmissions, clock), clock);
  let state = { ...samples(), register, cashRounding: true, paymentChecks: [] };
  const apply = action => { state = change(state, action, now); };
  const commit = async (...expected) => {
    const entries = state.entries.slice(orders.length);
    assert.equal(entries.length, expected.length);
    const first = book.append(entries);
    for (const order of expected) orders.push({ ...order, at: now });
    if (expected.length === 2 || !pick(6)) {
      // A repeated request reaching the journal after the first commit.
      assert.equal(book.append(structuredClone(entries)), first);
    }
    assert.equal(book.count(), orders.length);
    await book.ledger.drain();
  };
  const check = (id, result) => {
    apply({ type: 'checkTransfer', id, result });
    checks.push({ id, result, at: now });
  };
  try {
    let last;
    for (let n = 0; n < sales; n++) {
      // Include different customers with an identical basket and timestamp.
      const repeat = last && !pick(20);
      if (!repeat) now += pick(120) * 1000;
      const lines = repeat ? last.lines : basket(pick);
      const method = repeat ? last.method : pick(2) ? 'cash' : 'qr';
      last = { lines, method };
      for (const [index, item] of lines.entries()) {
        apply({ type: 'custom', name: item.name, price: price(item.unit) });
        apply({ type: 'quantity', index, qty: item.qty });
        if (item.off) {
          apply({ type: 'discount', index, amount: '0,01' });
          apply({ type: 'discount', index, amount: price(item.off) });
        }
      }
      const id = orders.length + 1;
      apply({ type: 'method', method });
      if (method === 'qr') qr[id] = paymentText(iban, total(state.draft.lines));
      apply({ type: 'confirm' });
      await commit({ kind: 'sale', method, lines });
      assert.throws(() => change(state, { type: 'confirm' }, now), InputError);
      if (method === 'qr' && !pick(3)) {
        if (!pick(2)) { check(id, 'none'); check(id, 'pending'); }
        check(id, 'matched');
      }

      const line = pick(lines.length);
      const item = lines[line];
      const available = (item.unit - item.off) * item.qty;
      const amounts = value => lines.map((_, i) => i === line ? value : 0);
      assert.throws(() => change(state, { type: 'refund', id, amounts: amounts(available + 1) }, now), InputError);
      const reverse = { kind: 'reverse', method, parent: id };
      const path = pick(10);
      if (path === 0) {
        const unit = item.unit + 1 + pick(1000);
        apply({ type: 'correctPrice', id, index: line, price: price(unit) });
        await commit(reverse, { kind: 'corrected', method, parent: id,
          lines: lines.with(line, { ...item, unit, off: 0 }) });
      } else if (path <= 4) {
        if (path > 1) {
          const first = 100 + pick(available - 399);
          const parts = [first, 100 + pick(available - first - 199)];
          for (const value of parts) {
            const refund = { type: 'refund', id, amounts: amounts(value) };
            if (method === 'cash') {
              apply({ type: 'beginCashRefund', refund });
              if (!pick(7)) {
                apply({ type: 'cancelCashRefund' });
                apply({ type: 'beginCashRefund', refund });
              }
            }
            apply(refund);
            await commit({ kind: 'refund', method, parent: id, amounts: amounts(value) });
          }
          const excess = amounts(available - parts[0] - parts[1] + 1);
          assert.throws(() => change(state, { type: 'refund', id, amounts: excess }, now), InputError);
        }
        if (path !== 4) {
          apply({ type: 'reverse', id });
          await commit(reverse);
          assert.throws(() => change(state, { type: 'reverse', id }, now), InputError);
        }
      }
    }
    for (let i = 0; i < 10 && book.ledger.next(); i++) {
      now += 60000;
      await book.ledger.drain(100);
    }
    assert.equal(book.ledger.next(), undefined);
    assert.ok(validSnapshot(state));
    const balances = {};
    for (const entry of state.entries) {
      if (entry.type !== 'sale') continue;
      const { left, remaining, linked } = balance(state, entry.id);
      if (!linked.some(x => x.corrects)) balances[entry.id] = { left, remaining };
    }
    const report = registerReport(state, { salon: true, live: true, reportLabel: () => 'EET potvrzeno',
      evidence(id) {
        const result = book.state(id);
        assert.equal(result.status, 'accepted');
        return { register, pok: result.pok, received: result.received, code: null, warnings: '' };
      } });
    const audit = new Reconciliation(book);
    for (let i = 0; i < Math.ceil(orders.length / 60); i++) {
      now = audit.next();
      await audit.scan(rows => rows.every(({ sale, pok }) => {
        const row = report.rows[sale.sequence - 1];
        return row.cents === sale.cents && row.evidence.pok === pok;
      }));
      assert.equal(audit.review(), false);
    }
    const checked = JSON.parse(audit.state().summary);
    assert.equal(checked.accepted, orders.length);
    assert.equal(checked.confirmed, report.all.net);
    return reconciliationInput(db, state, report, { orders, checks, transmissions, qr, balances, totals: report.all });
  } finally { db.close(); }
}

async function main(args) {
  const seed = Number(args[0] ?? 20261222);
  const first = Number(args[1] ?? 0);
  const end = args.length > 1 ? first + 1 : batches;
  if (args.length > 2 || args.some(arg => !/^\d+$/.test(arg)) || seed > 0xffffffff || first >= batches) {
    throw new Error('Usage: npm run test:transactions -- [unsigned-32-bit-seed [batch-0-to-199]]');
  }
  const total = {};
  for (let index = first; index < end; index++) {
    try {
      const row = reconcile(await makeBatch(seed, index), '--transactions');
      for (const [key, count] of Object.entries(row)) total[key] = (total[key] ?? 0) + count;
    } catch (cause) {
      throw new Error('Reproduce with npm run test:transactions -- ' + seed + ' ' + index, { cause });
    }
    if ((index + 1) % 20 === 0) console.log(total.sales + ' sales checked');
  }
  assert.equal(total.sales, (end - first) * salesPerBatch);
  assert.ok(total.qr > 0 && total.qr < total.sales && total.corrections && total.refunds && total.retries);
  console.log({ seed, batches: end - first, ...total });
}

if (import.meta.main) await main(process.argv.slice(2));
