// Simulated orders are the input to both the application and an independent
// Python reconciliation. Only the application sees the receipt calculations.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import write from 'write-excel-file/universal-single-thread';
import { change, dayTotals, samples } from '../../app/model.js';
import { total } from '../../app/money.js';
import { validSnapshot } from '../../app/schema.js';
import { excelFile, paymentsCsv, registerReport } from '../../app/books.js';
import { paymentText } from '../../payments/qr.js';
import { sqlite } from '../../reporting/sqlite.js';
import { dataXml } from '../../reporting/soap.js';
import { Cashbook } from '../../register/journal.js';
import { readArchive } from '../../cloudflare/register/recovery.js';

export const register = 'SAL-001122334455';
export const iban = 'CZ3699990000190000000123';
const input = cents => (cents / 100).toFixed(2).replace('.', ',');
const names = ['Péče o oči', 'Krém „růže“', 'Sérum & maska', 'Obočí', 'Gel <jemný>', '=2+2'];
const line = (name, unit, qty = 1, off = 0) => ({ name, unit, qty, off });

// A fixed seed makes every failed basket reproducible. Dates include both
// occurrences of the repeated October hour and the first minute of 2028.
function* schedule(full) {
  const edges = ['2027-01-01T00:00:00+01:00', '2027-03-28T01:59:59+01:00', '2027-03-28T03:00:00+02:00',
    '2027-07-01T00:00:00+02:00', '2027-10-31T02:30:00+02:00', '2027-10-31T02:30:00+01:00',
    '2027-12-31T23:59:59+01:00', '2028-01-01T00:00:00+01:00', '2028-02-29T12:00:00+01:00'];
  const times = edges.map(Date.parse);
  for (let d = 0; d < 365; d++) {
    if (!full && d % 30) continue;
    for (let hour = 8; hour < 14; hour++) times.push(Date.UTC(2027, 0, d + 1, hour));
  }
  yield* times.sort((a, b) => a - b);
}

function archive(book, config) {
  const nonce = randomUUID();
  const pages = [];
  const count = book.count();
  const revision = book.book().revision;
  let after = 0;
  while (after < count) {
    const { sealed, next } = book.archive({ nonce, count, revision, after });
    assert.ok(next > after && next <= count);
    pages.push(sealed);
    after = next;
  }
  return readArchive(JSON.stringify({ format: 'salon-journal-1', nonce, pages }), config);
}

// The same local channel and independent accountant check both the long
// calendar exercise and the smaller, independently reproducible batches.
export function localChannel(transmissions, now) {
  return {
    send(sale, attempt) {
      transmissions.push(dataXml(sale, attempt, 'CZ00000000', '12'));
      if (sale.sequence % 29 === 0 && attempt.first) throw new Error('Simulated lost reply');
      const pok = '00000000-0000-4000-8000-' + String(sale.sequence).padStart(12, '0') + '-00';
      return { status: 'accepted', pok, received: new Date(now()).toISOString() };
    }
  };
}

export function reconciliationInput(db, state, report, data) {
  const daily = Object.fromEntries([...report.days.keys()].map(date => [date, dayTotals(state, Date.parse(date + 'T12:00Z'))]));
  const ledger = db.sql('SELECT sequence,kind,at,cents,parent,attempts FROM sale ORDER BY sequence');
  const attempts = db.sql('SELECT id,register,sequence,sent,status FROM attempt ORDER BY rowid');
  return { ...data, csv: paymentsCsv(report), daily, ledger, attempts };
}

export function reconcile(input, ...flags) {
  const script = fileURLToPath(new URL('./reconcile.py', import.meta.url));
  const result = spawnSync('python3', ['-I', script, ...flags], {
    input: JSON.stringify(input), encoding: 'utf8'
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

async function run(path, full) {
  let seed = 20261220;
  const pick = limit => {
    seed = Math.imul(1664525, seed) + 1013904223 >>> 0;
    return Math.floor((seed / 2 ** 32) * limit);
  };
  const { items, favourites, nextItem } = samples();
  const config = { stage: 'live', armed: true, register, iban, generation: 1, scope: 'local',
    prices: { items, favourites, nextItem }, recoveryKey: randomBytes(32) };
  const phone = randomBytes(32).toString('hex');
  let state = { ...samples(), register, generation: 1, cashRounding: true, paymentChecks: [] };
  let now, book, db;
  const orders = [], checks = [], transmissions = [], qr = {};
  const channel = localChannel(transmissions, () => now);
  function reopen() {
    db?.close();
    db = sqlite(path);
    book = new Cashbook(db, config, channel, () => now);
    book.pair(phone, !orders.length);
    assert.equal(book.count(), orders.length);
  }
  function apply(action) {
    state = change(state, action, now);
  }
  function save(...expected) {
    const entries = state.entries.slice(orders.length);
    assert.equal(entries.length, expected.length);
    for (const order of expected) orders.push({ ...order, at: now });
    book.append(entries);
    if (orders.length % 13 === 0 || entries.length === 2) book.append(structuredClone(entries));
    assert.equal(book.count(), orders.length);
  }
  function sell(method, lines) {
    for (const [index, { name, unit, qty, off }] of lines.entries()) {
      if (name === 'Ošetření') apply({ type: 'add', id: 1 });
      else apply({ type: 'custom', name, price: input(unit) });
      if (qty > 1) apply({ type: 'quantity', index, qty });
      if (off) {
        apply({ type: 'discount', index, amount: '0,01' });
        apply({ type: 'discount', index, amount: input(off) });
      }
    }
    apply({ type: 'method', method });
    if (method === 'qr') qr[orders.length + 1] = paymentText(iban, total(state.draft.lines));
    apply({ type: 'confirm' });
    save({ kind: 'sale', method, lines });
    return orders.length;
  }
  function check(id, result) {
    apply({ type: 'checkTransfer', id, result });
    checks.push({ id, result, at: now });
  }
  function copyBook() {
    assert.ok(validSnapshot(state));
    book.saveBook({ revision: orders.length, count: orders.length, catalogue: config.prices, paymentChecks: state.paymentChecks });
    assert.deepEqual(book.book().paymentChecks, checks);
  }
  try {
    let n = 0, last;
    for (const time of schedule(full)) {
      now = time;
      if (!db) reopen();
      if (last && time - last.at > 6 * 3600000 && n % 5 === 0 && !last.adjusted) {
        apply({ type: 'reverse', id: last.id });
        save({ kind: 'reverse', parent: last.id, method: last.method });
      }
      let method = pick(2) ? 'qr' : 'cash';
      const lines = Array.from({ length: 1 + pick(4) }, (_, index) => {
        if (index === 0 && n % 3 === 0) return line('Ošetření', 80000);
        const unit = 1000 + pick(90000);
        return line(names[index + n % 3], unit, 1 + pick(4), pick(3) ? 0 : 1 + pick(unit - 1));
      });
      // Some seeded discounts leave only a few haléře. Exercise rejection
      // before collection and keep the exact order as a QR sale instead.
      if (method === 'cash' && lines.reduce((s, l) => s + (l.unit - l.off) * l.qty, 0) < 50) {
        assert.throws(() => sell('cash', lines), /nejméně 1 Kč/);
        apply({ type: 'clear' });
        method = 'qr';
      }
      const id = sell(method, lines);
      last = { at: time, method, id, adjusted: n % 7 === 0 || n % 11 === 0 };
      if (method === 'qr' && n % 5) {
        if (n % 4 === 0) { check(id, 'none'); check(id, 'pending'); }
        check(id, 'matched');
      }
      if (n % 7 === 0) {
        const index = lines.length - 1;
        const unit = lines[index].unit + 1;
        apply({ type: 'correctPrice', id, index, price: input(unit) });
        const revised = lines.with(index, { ...lines[index], unit, off: 0 });
        save({ kind: 'reverse', method, parent: id }, { kind: 'corrected', method, parent: id, lines: revised });
      } else if (n % 11 === 0) {
        const amounts = lines.map(({ unit, qty, off }) => Math.ceil((unit - off) * qty / 2));
        apply({ type: 'refund', id, amounts });
        save({ kind: 'refund', method, parent: id, amounts });
        if (n % 2 && lines.some(({ unit, qty, off }) => (unit - off) * qty > 1)) {
          apply({ type: 'reverse', id });
          save({ kind: 'reverse', method, parent: id });
        }
      }
      if (n % 17 === 0) sell(method, lines); // another customer, same amount and millisecond
      await book.ledger.drain();
      if (++n % 71 === 0) {
        copyBook();
        reopen();
      }
    }
    copyBook();
    reopen();
    for (let i = 0; i < 3 && book.ledger.next(); i++) {
      now += 60000;
      await book.ledger.drain();
    }
    assert.equal(book.ledger.next(), undefined);
    const results = [];
    for (let i = 0; i < orders.length; i += 40) {
      const page = book.history(i);
      assert.deepEqual(page.entries, state.entries.slice(i, i + 40));
      results.push(...page.results);
    }
    assert.ok(results.every(row => row.status === 'accepted'));
    const recovered = archive(book, config);
    const trial = { salon: true, live: true, reportLabel: () => 'EET potvrzeno',
      evidence: id => ({ register, pok: results[id - 1].pok, received: results[id - 1].received, code: null, warnings: '' }) };
    const report = registerReport(state, trial);
    for (const key of ['rows', 'history', 'methods', 'days', 'all']) assert.deepEqual(recovered[key], report[key]);
    const year = registerReport(state, trial, { from: '2027-01-01', to: '2027-12-31' });
    const xlsx = Buffer.from(await (await excelFile(write, recovered)).arrayBuffer()).toString('base64');
    const data = { orders, checks, transmissions, qr, xlsx, year: paymentsCsv(year) };
    return reconcile(reconciliationInput(db, state, report, data));
  } finally { db?.close(); }
}

export async function accounting(full = false) {
  const directory = mkdtempSync(join(tmpdir(), 'salon-reconcile-'));
  try { return await run(join(directory, 'fixture.sqlite'), full); }
  finally { rmSync(directory, { recursive: true, force: true }); }
}

if (import.meta.main) console.log(await accounting(true));
