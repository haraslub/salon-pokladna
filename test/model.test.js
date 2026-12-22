import test from 'node:test';
import assert from 'node:assert/strict';
import { change, samples, balance, dayTotals, signedAmount, METHODS, recentEntries, refundLines } from '../app/model.js';
import { priceFrom, money, priceInput, InputError, total } from '../app/money.js';

const noon = Date.parse('2026-02-01T11:00:00Z');
const apply = (state, ...actions) => actions.reduce((s, action) => change(s, action, noon), state);
const cash = { type: 'method', method: 'cash' };
const qr = { type: 'method', method: 'qr' };
const confirm = { type: 'confirm' };
const treatment = { type: 'add', id: 1 };
const cream = { type: 'add', id: 5 };
const sale = (...items) => apply(samples(), ...items, cash, confirm);
const twoSales = () => apply(sale(treatment), treatment, cream, cream, qr, confirm);
const day = state => dayTotals(state, noon);

test('prices round-trip as integer haléře without binary fractional sums', () => {
  for (const [input, price] of [
    [' 99,50 ', 9950], ['0001.1', 110], ['0,01', 1], ['999999,99', 99999999],
    ['1 300', 130000], ['1\u00a0300,50', 130050], ['1\u202f300,50', 130050]
  ]) {
    assert.equal(priceFrom(input), price);
    assert.equal(priceFrom(priceInput(price)), price);
  }
  for (const invalid of ['', ' ', '0', '-1', '+1', '0.00', '1e2', '1,', '1,0.2', '.2', '1,005', '1 23', '1 Kč', '1000000']) {
    assert.throws(() => priceFrom(invalid), InputError);
  }
  const lines = sale({ type: 'custom', price: '0,1' }, { type: 'custom', price: '0.2' }).entries[0].lines;
  assert.equal(total(lines), 30);
  assert.equal(money(-103050), '−1 030,50 Kč');
  assert.equal(money(80000), '800 Kč');
});

test('one checkout per draft, separate customers can intentionally pay the same amount', () => {
  const state = sale(treatment);
  assert.equal(day(state).net, 80000);
  assert.throws(() => change(state, confirm), InputError);
  const two = apply(state, treatment, cash, confirm);
  assert.equal(day(two).net, 160000);
  assert.deepEqual(two.entries.map(e => e.id), [1, 2]);
  for (const method of Object.keys(METHODS)) {
    assert.equal(day(apply(samples(), cream, { type: 'method', method }, confirm)).methods[method], 25000);
  }
});

test('historical prices, item refunds and reversal of the balance follow the acceptance examples', () => {
  const sold = twoSales();
  assert.equal(signedAmount(sold.entries[1]), 130000);
  assert.deepEqual(day(sold), { net: 210000, methods: { cash: 80000, qr: 130000 } });
  const state = apply(sold,
    { type: 'saveItem', id: 5, name: 'Jiný krém', kind: 'product', favourite: true, price: '290' },
    { type: 'deleteItem', id: 5 });
  assert.equal(state.items.some(i => i.id === 5), false);
  assert.deepEqual(state.entries[1].lines[1], { itemId: 5, name: 'Krém', qty: 2, price: 25000 });
  const partial = apply(state, { type: 'refund', id: 2, amounts: [0, 25000] });
  assert.equal(day(partial).net, 185000);
  assert.equal(balance(partial, 2).remaining, 105000);
  const final = apply(partial, { type: 'reverse', id: 2 });
  assert.deepEqual(day(final), { net: 80000, methods: { cash: 80000, qr: 0 } });
  assert.deepEqual(balance(final, 2).linked.map(e => signedAmount(e)), [-25000, -105000]);
  assert.throws(() => change(final, { type: 'reverse', id: 2 }), InputError);
  assert.throws(() => change(final, { type: 'refund', id: 2, amounts: [1, 0] }), InputError);
  assert.throws(() => change(final, { type: 'reverse', id: 3 }), InputError);
  assert.deepEqual(final.entries.slice(0, 2), sold.entries);
});

test('arbitrary partial refunds stay within each line, including an odd haléř', () => {
  const state = sale(treatment, cream, cream);
  for (const amounts of [[], [0, 0], [1], [1, -2], [1, 50001], [NaN, 1], [0.1, 2]]) {
    assert.throws(() => refundLines(state, { id: 1, type: 'refund', amounts }), InputError);
  }
  const first = apply(state, { type: 'refund', id: 1, amounts: [1, 25505] });
  assert.deepEqual(balance(first, 1).left, [79999, 24495]);
  assert.equal(day(apply(first, { type: 'reverse', id: 1 })).net, 0);
});

test('re-entry links once to a fully returned sale and never discards another draft', () => {
  const original = sale(treatment, cream);
  const correct = { type: 'reenter', id: 1 };
  assert.throws(() => change(original, correct), InputError);
  const reversed = apply(original, { type: 'reverse', id: 1 });
  assert.throws(() => apply(reversed, cream, correct), InputError);
  const edited = apply(reversed, correct, { type: 'quantity', index: 1, qty: 0 }, qr, confirm);
  assert.equal(edited.entries[0].lines.length, 2);
  assert.equal(edited.entries[2].corrects, 1);
  assert.deepEqual(day(edited), { net: 80000, methods: { cash: 0, qr: 80000 } });
  assert.throws(() => apply(edited, correct), InputError);
});

test('draft snapshots survive catalogue edits and changing quantities requires a new review', () => {
  const edited = apply(samples(), cream, qr,
    { type: 'saveItem', id: 5, name: 'Krém', kind: 'product', favourite: true, price: '290' }, cream);
  assert.equal(edited.draft.method, null);
  assert.equal(total(edited.draft.lines), 54000);
  assert.throws(() => change(edited, { type: 'quantity', index: 0, qty: 100 }), InputError);
  assert.throws(() => change(edited, confirm), InputError);
  assert.throws(() => change(edited, { type: 'method', method: 'unknown' }), InputError);
});

test('editing, ordering and removing favourites are independent from category ordering', () => {
  const create = { type: 'saveItem', name: '  Malá  masáž  ', kind: 'service', price: '99,50', favourite: true };
  const state = apply(samples(), create);
  assert.equal(state.items.at(-1).price, 9950);
  assert.equal(state.items.at(-1).name, 'Malá masáž');
  const moved = apply(state,
    { type: 'reorder', group: 'service', ids: [1, 2, 3, 9, 4] },
    { type: 'reorder', group: 'favourites', ids: [1, 5, 9, 2] });
  assert.deepEqual(moved.favourites, [1, 5, 9, 2]);
  assert.deepEqual(moved.items.filter(i => i.kind === 'service').map(i => i.id), [1, 2, 3, 9, 4]);
  assert.throws(() => apply(moved, create), InputError);
  assert.throws(() => apply(moved, { type: 'reorder', group: 'favourites', ids: [1, 5, 2, 2] }), InputError);
  assert.throws(() => apply(moved, { type: 'reorder', group: 'service', ids: [1, 2, 3, 4, 5] }), InputError);
  const replaced = apply(moved, { ...create, name: 'Maska', replace: 9 });
  assert.deepEqual(replaced.favourites, [1, 5, 10, 2]);
  assert.equal(replaced.items.length, 10);
  assert.throws(() => apply(samples(), { ...create, name: '   ' }), InputError);
  assert.throws(() => apply(samples(), { ...create, price: '-1' }), InputError);
  const empty = moved.items.reduce((s, item) => change(s, { type: 'deleteItem', id: item.id }), moved);
  assert.deepEqual(empty.items, []);
  assert.deepEqual(empty.favourites, []);
  assert.equal(apply(empty, create).items[0].id, 10);
  assert.deepEqual(change(empty, { type: 'reset' }), samples());
});

test('recovering an earlier attempt makes it the latest result without renumbering sales', () => {
  const pending = apply(samples(), { type: 'simulate', result: 'pending' }, cream, qr, confirm);
  const second = apply(pending, treatment, cash, confirm);
  const done = change(second, { type: 'recover', id: 1 }, noon + 1000);
  assert.equal(recentEntries(second)[0].id, 2);
  assert.equal(recentEntries(done)[0].id, 1);
  assert.deepEqual(done.entries.map(s => s.id), [1, 2]);
});

test('simulation is one-shot, survives interruption and counts only once on recovery in Prague', () => {
  const beforeMidnight = Date.parse('2026-06-01T21:59:59Z');
  const afterMidnight = beforeMidnight + 1000;
  for (const result of ['pending', 'failed']) {
    const draft = apply(samples(), { type: 'simulate', result }, cream, qr);
    const pending = change(draft, confirm, beforeMidnight);
    assert.equal(pending.simulation, 'saved');
    assert.equal(pending.entries[0].status, result);
    assert.equal(dayTotals(pending, beforeMidnight).net, 0);
    assert.throws(() => change(pending, { type: 'reverse', id: 1 }), InputError);
    const recover = { type: 'recover', id: 1 };
    const state = change(structuredClone(pending), recover, afterMidnight);
    assert.equal(state.entries.length, 1);
    assert.equal(state.entries[0].createdAt, beforeMidnight);
    assert.equal(state.entries[0].recoveredFrom, result);
    assert.equal(dayTotals(state, beforeMidnight).net, 0);
    assert.equal(dayTotals(state, afterMidnight).net, 25000);
    assert.throws(() => change(state, recover), InputError);
    const later = change(state, { type: 'reverse', id: 1 }, afterMidnight + 86400000);
    assert.equal(dayTotals(later, afterMidnight).net, 25000);
    assert.equal(dayTotals(later, afterMidnight + 86400000).net, -25000);
  }
});
