import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { accounting } from '../scripts/register-test/accounting.js';
import { change, balance, samples, signedAmount } from '../app/model.js';
import { priceFrom, money, priceInput, InputError } from '../app/money.js';
import { validSnapshot } from '../app/schema.js';
import { amountText } from '../reporting/soap.js';
import { sqlite } from '../reporting/sqlite.js';
import { Cashbook } from '../register/journal.js';
import { Conflict, InvalidSale } from '../reporting/ledger.js';

const now = Date.parse('2027-01-03T11:00:00Z');
const at = (state, ...actions) => actions.reduce((result, action) => change(result, action, now), state);
const cash = { type: 'method', method: 'cash' };
const qr = { type: 'method', method: 'qr' };
const confirm = { type: 'confirm' };
const register = 'SAL-001122334455';
const prepared = () => ({ ...samples(), register, cashRounding: true });
function setup(t) {
  const db = sqlite(':memory:');
  t.after(() => db.close());
  const config = { stage: 'live', register, armed: true, scope: 'test', recoveryKey: randomBytes(32),
    iban: 'CZ3699990000190000000123' };
  return new Cashbook(db, config, {}, () => now);
}

test('a saved cash refund can only be cancelled or completed for the reserved amount', () => {
  const item = { type: 'custom', name: 'Maska', price: '199,50' };
  const sale = at(prepared(), item, cash, confirm);
  const refund = { type: 'refund', id: 1, amounts: [10000] };
  const begin = { type: 'beginCashRefund', refund };
  const pending = structuredClone(at(sale, begin));
  assert.ok(validSnapshot(pending));
  assert.equal(pending.entries.length, 1);
  assert.throws(() => at(pending, item), InputError);
  assert.throws(() => at(pending, begin), InputError);
  assert.throws(() => at(pending, { ...refund, amounts: [11000] }), InputError);
  assert.throws(() => at(prepared(), item, qr, confirm, begin), InputError);
  for (const amounts of [null, [], [0], [20000], [10000, 0]]) {
    assert.equal(validSnapshot({ ...pending, cashRefund: { ...refund, amounts } }), false);
  }
  assert.deepEqual(at(pending, { type: 'cancelCashRefund' }), sale);
  const completed = at(pending, refund);
  assert.ok(validSnapshot(completed));
  assert.equal(completed.cashRefund, undefined);
  assert.equal(signedAmount(completed.entries[1]), -10000);
  assert.throws(() => at(completed, refund), InputError);
  const tomorrow = now + 24 * 3600000;
  assert.throws(() => change(pending, refund, tomorrow), InputError);
  for (const paidAt of [now - 1, tomorrow + 1, null, now + 0.1]) {
    assert.throws(() => change(pending, { ...refund, paidAt }, tomorrow), InputError);
  }
  const recovered = change(pending, { ...refund, paidAt: now + 30000 }, tomorrow);
  assert.equal(recovered.entries[1].createdAt, now + 30000);
  assert.ok(validSnapshot(recovered));
});

test('Czech input, display and reporting agree for every haléř across powers of ten', () => {
  for (const whole of [0, 1, 9, 10, 99, 100, 999, 1000, 9999, 10000, 99999, 100000, 999999]) {
    for (let fraction = 0; fraction < 100; fraction++) {
      if (!whole && !fraction) continue;
      const digits = String(fraction).padStart(2, '0');
      const cents = whole * 100 + fraction;
      const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
      const displayed = grouped + (fraction ? ',' + digits : '');
      assert.equal(priceFrom(grouped + ',' + digits), cents);
      assert.equal(priceFrom(whole + '.' + digits), cents);
      assert.equal(priceFrom(priceInput(cents)), cents);
      for (const sign of [-1, 1]) {
        assert.equal(amountText(sign * cents), (sign < 0 ? '-' : '') + whole + '.' + digits);
        assert.equal(money(sign * cents), (sign < 0 ? '−' : '') + displayed + ' Kč');
      }
    }
  }
  for (const cents of [0, -0, 1.1, 1e10, -1e10]) assert.throws(() => amountText(cents));
  assert.equal(amountText(-9999999999), '-99999999.99');
});

test('exhaustive small splits refund only the remaining units of the chosen line', () => {
  const initial = at(samples(), { type: 'custom', name: 'Gel', price: '0,09' },
    { type: 'quantity', index: 0, qty: 3 }, { type: 'discount', index: 0, amount: '0,02' },
    { type: 'custom', name: 'Gel', price: '0,03' }, cash, confirm);
  for (let a = 0; a <= 21; a++) {
    for (let b = 0; b <= 3; b++) {
      const first = { type: 'refund', id: 1, amounts: [a, b] };
      if (!(a || b)) { assert.throws(() => at(initial, first), InputError); continue; }
      const state = at(initial, first);
      assert.deepEqual(balance(state, 1).left, [21 - a, 3 - b]);
      for (let c = 0; c <= 22 - a; c++) {
        const second = { type: 'refund', id: 1, amounts: [c, 0] };
        if (!c || a + c > 21) { assert.throws(() => at(state, second), InputError); continue; }
        let next = at(state, second);
        if (a + b + c < 24) next = at(next, { type: 'reverse', id: 1 });
        assert.ok(validSnapshot(next));
        assert.equal(next.entries.map(signedAmount).reduce((x, y) => x + y), 0);
        assert.throws(() => at(next, first), InputError);
        assert.deepEqual(next.entries[0], initial.entries[0]);
      }
    }
  }
});

test('failed second receipt write rolls back both the reversal and replacement, then replay works once', t => {
  const book = setup(t);
  const original = at(prepared(), { type: 'add', id: 1 }, cash, confirm);
  const fixed = at(original, { type: 'correctPrice', id: 1, index: 0, price: '799,49' });
  const pair = fixed.entries.slice(1);
  book.append(original.entries);
  book.sql("CREATE TEMP TRIGGER simulate_full BEFORE INSERT ON receipt WHEN NEW.id=3 BEGIN SELECT RAISE(ABORT, 'no room'); END");
  assert.throws(() => book.append(pair), /no room/);
  assert.equal(book.count(), 1);
  assert.equal(book.readEntry(2), undefined);
  assert.equal(book.ledger.find(register, 2), undefined);
  book.sql('DROP TRIGGER simulate_full');
  book.append(pair);
  book.append(pair);
  assert.equal(book.count(), 3);
  assert.equal(book.sql('SELECT SUM(cents) AS net FROM sale')[0].net, 79900);
  assert.deepEqual(book.history(0).entries, fixed.entries);
});

test('a refund cannot consume a second line or exceed a partially returned line by one haléř', t => {
  const book = setup(t);
  const state = at(prepared(), { type: 'add', id: 1 }, { type: 'add', id: 5 }, qr, confirm,
    { type: 'refund', id: 1, amounts: [79999, 0] });
  for (const entry of state.entries) book.append([entry]);
  const next = at(state, { type: 'refund', id: 1, amounts: [1, 0] }).entries.at(-1);
  const line = next.lines[0];
  for (const edit of [{ price: 2 }, { index: 1 }, { name: 'Krém' }]) {
    assert.throws(() => book.append([{ ...next, lines: [{ ...line, ...edit }] }]), InvalidSale);
    assert.equal(book.count(), 2);
  }
  book.append([next]);
  assert.equal(book.sql('SELECT SUM(cents) AS net FROM sale')[0].net, 25000);
});

test('a different queued amount, time, payment method or missing receipt cannot leave the register', async t => {
  const { entries } = at(prepared(), { type: 'add', id: 1 }, cash, confirm);
  for (const edit of ['UPDATE sale SET cents=cents+100', 'UPDATE sale SET at=at-1',
    "UPDATE receipt SET method='qr'", 'DELETE FROM receipt']) {
    const book = setup(t);
    const sent = [];
    book.channel.send = sale => { sent.push(sale); return { status: 'retry' }; };
    book.append(entries);
    book.sql(edit);
    await book.ledger.drain();
    assert.deepEqual(sent, [], edit);
    assert.equal(book.ledger.find(register, 1).attempts, 0);
    assert.equal(book.ledger.next(), undefined);
    assert.throws(() => book.append(entries), Conflict);
    assert.throws(() => book.history(0), Conflict);
    assert.throws(() => book.archive({ nonce: randomUUID(), count: 1, revision: 0, after: 0 }), Conflict);
  }
});

test('check the original again before retry and keep independent receipts moving', async t => {
  const book = setup(t);
  const { entries } = at(prepared(), { type: 'add', id: 1 }, cash, confirm,
    { type: 'add', id: 5 }, qr, confirm);
  const sent = [];
  book.channel.send = (sale, attempt) => {
    sent.push([sale.sequence, sale.cents, attempt.first]);
    if (sale.sequence === 1) throw new Error('Simulated outage');
    return { status: 'accepted', pok: randomUUID() + '-00', received: new Date(now).toISOString() };
  };
  for (const entry of entries) book.append([entry]);
  await book.ledger.deliver(register, 1);
  book.sql('UPDATE sale SET cents=cents+1, due=at WHERE sequence=1');
  await book.ledger.drain();
  await book.ledger.drain();
  assert.deepEqual(sent, [[1, 80000, true], [2, 25000, true]]);
  assert.equal(book.ledger.find(register, 1).attempts, 1);
  assert.equal(book.ledger.find(register, 1).status, 'conflict');
  assert.equal(book.state(2).status, 'accepted');
  assert.equal(book.ledger.next(), undefined);
  assert.throws(() => book.pair('0'.repeat(64), true), Conflict);
  assert.throws(() => book.append([{ ...entries[0], id: 3 }]), Conflict);
  assert.equal(book.count(), 2);
});

test('recovery cannot present a damaged acknowledgement as an accepted sale', async t => {
  const book = setup(t);
  const { entries } = at(prepared(), { type: 'add', id: 1 }, cash, confirm);
  book.channel.send = () => ({ status: 'accepted', pok: randomUUID() + '-00', received: new Date(now).toISOString() });
  book.append(entries);
  await book.ledger.drain();
  assert.equal(book.history(0).results[0].status, 'accepted');
  book.sql("UPDATE sale SET pok='incomplete'");
  assert.throws(() => book.state(1), Conflict);
  assert.throws(() => book.history(0), Conflict);
  assert.throws(() => book.archive({ nonce: randomUUID(), count: 1, revision: 0, after: 0 }), Conflict);
  assert.equal(book.ledger.find(register, 1).attempts, 1);
});

test('a receipt with an acknowledgement cannot be resent by a stale retry marker', async t => {
  const book = setup(t);
  const { entries } = at(prepared(), { type: 'add', id: 1 }, cash, confirm);
  let attempts = 0;
  book.channel.send = () => {
    attempts++;
    return { status: 'accepted', pok: randomUUID() + '-00', received: new Date(now).toISOString() };
  };
  book.append(entries);
  await book.ledger.drain();
  const { pok } = book.state(1);
  book.sql("UPDATE sale SET status='retry',due=at");
  await book.ledger.drain();
  assert.equal(attempts, 1);
  assert.equal(book.ledger.find(register, 1).pok, pok);
  assert.equal(book.ledger.next(), undefined);
  assert.throws(() => book.state(1), Conflict);
});

test('independent reconstruction of encrypted receipts, QR, retries, Prague days, CSV and XLSX', async () => {
  assert.deepEqual(await accounting(), { receipts: 129, kinds: { sale: 93, reverse: 17, corrected: 13, refund: 6 },
    checks: 49, qr: 42, days: 19, rounded: 63, retries: 4, net: 19944703 });
});

const custom = price => ({ type: 'custom', name: 'Gel', price });
test('the 81,60 Kč example in the EET guide records 82 Kč in cash and an exact QR amount', t => {
  const book = setup(t);
  const state = at(prepared(), custom('81,60'), cash, confirm, custom('81,60'), qr, confirm);
  for (const entry of state.entries) book.append([entry]);
  assert.deepEqual(book.sql('SELECT cents FROM sale ORDER BY sequence').map(r => r.cents), [8200, 8160]);
  assert.deepEqual(state.entries.map(e => e.rounding), [40, undefined]);
  assert.deepEqual(state.entries.map(e => e.lines[0].price), [8160, 8160]);
  for (const example of [samples(), { ...samples(), register: 'PG-0123456789AB' }]) {
    assert.equal(signedAmount(at(example, custom('81,60'), cash, confirm).entries[0]), 8160);
  }
  for (const price of ['0,01', '0,49']) {
    assert.throws(() => at(prepared(), custom(price), cash), /1 Kč/);
    assert.equal(signedAmount(at(prepared(), custom(price), qr, confirm).entries[0]), priceFrom(price));
  }
  // 99 × 999 999,99 + 999 999,99 + 0,99 would round past the reporting limit.
  const large = at(prepared(), custom('999999,99'), { type: 'quantity', index: 0, qty: 99 },
    { type: 'custom', name: 'Sada', price: '999999,99' }, custom('0,99'));
  assert.throws(() => at(large, cash), /příliš vysoká/);
});

test('round the discounted basket once, reconcile every split and reject incorrect cash adjustments', t => {
  const book = setup(t);
  const state = at(prepared(), custom('109,50'), custom('109,50'),
    { type: 'discount', index: 0, amount: '10' }, cash, confirm,
    { type: 'refund', id: 1, amounts: [9950] }, { type: 'reverse', id: 1 });
  assert.deepEqual(state.entries.map(signedAmount), [19900, -10000, -9900]);
  assert.deepEqual(state.entries.map(e => e.rounding), [undefined, -50, 50]);
  assert.equal(balance(state, 1).remaining, 0);
  assert.ok(validSnapshot(state));
  for (const entry of state.entries) {
    // Even the other whole-crown amount is wrong for this return.
    for (const change of [undefined, 1, -1, 50, -50, 100]) {
      if (change === entry.rounding) continue;
      const altered = { ...entry, rounding: change };
      assert.equal(validSnapshot({ ...state, entries: state.entries.with(entry.id - 1, altered) }), false);
      assert.throws(() => book.append([altered]), InvalidSale);
    }
    book.append([entry]);
  }
  assert.equal(book.sql('SELECT SUM(cents) AS net FROM sale')[0].net, 0);
  assert.throws(() => at(state, { type: 'reverse', id: 1 }), InputError);
  const again = at(state, { type: 'reenter', id: 1 }, { type: 'quantity', index: 0, qty: 1 }, qr, confirm);
  book.append(again.entries.slice(-1));
  assert.equal(book.ledger.find(register, 4).cents, 9950);
  assert.ok(validSnapshot(again));
});

test('every cash fraction and every first partial refund reconcile, including zero and tiny balances', () => {
  for (let price = 100; price < 200; price++) {
    const original = at(prepared(), custom(priceInput(price)), cash, confirm);
    const paid = price < 150 ? 100 : 200;
    assert.equal(signedAmount(original.entries[0]), paid);
    for (let first = 1; first <= price; first++) {
      const action = { type: 'refund', id: 1, amounts: [first] };
      if (first < 50) {
        assert.throws(() => at(original, action), InputError);
        continue;
      }
      const state = at(original, action);
      assert.ok(validSnapshot(state));
      const remaining = paid - (first < 150 ? 100 : 200);
      assert.equal(balance(state, 1).remaining, remaining);
      const reverse = { type: 'reverse', id: 1 };
      if (remaining === 0) {
        assert.throws(() => at(state, reverse), InputError);
        assert.ok(validSnapshot(at(state, { type: 'reenter', id: 1 })));
      } else {
        const closed = at(state, reverse);
        assert.ok(validSnapshot(closed));
        assert.equal(closed.entries.map(signedAmount).reduce((a, b) => a + b), 0);
      }
    }
  }
});
