import { test } from 'node:test';
import assert from 'node:assert/strict';
import { archive, emptyPhone, unpack } from '../app/archive.js';
import { basketIndex, change, dayTotals, itemById, samples, signedAmount } from '../app/model.js';
import { priceInput, total } from '../app/money.js';
import { validSnapshot } from '../app/schema.js';
import { lastChecks, transferLabel, waitingForCheck } from '../app/transfers.js';
import { checkEvent } from '../cashier/events.js';
import { expand, pack } from '../cashier/hosted.js';
import { assetsFor } from '../scripts/assets.js';

const start = () => ({ ...samples(), register: 'PG-000000000001' });
const standard = { valid: state => state.register === start().register };
const cashier = { ...standard, cashier: true };
const at = Date.UTC(2026, 11, 25, 16);
const apply = (state, ...actions) => actions.reduce((s, action) => change(s, action, at), state);
const sale = (method, id) => [{ type: 'add', id }, { type: 'method', method }, { type: 'confirm' }];
const check = (id, result) => ({ type: 'checkTransfer', id, result });
const restored = state => expand(unpack(archive(state, cashier), cashier).state);
const pending = state => {
  const checks = lastChecks(state);
  return state.entries.filter(entry => waitingForCheck(entry, checks.get(entry.id))).map(entry => entry.id);
};

test('the simplified checkout is explicitly packaged only for hosted trials', () => {
  const regular = assetsFor(true, { cloud: true });
  const simple = assetsFor(true, { cloud: true, cashier: true });
  for (const name of ['hosted.js', 'events.js', 'screens.js', 'copies.js']) {
    assert.equal(regular.has('/' + name), false);
    assert.ok(simple.has('/' + name));
  }
  for (const name of ['retry.js', 'period.js', 'evidence.js']) {
    assert.ok(regular.has('/' + name));
    assert.deepEqual(regular.get('/' + name), simple.get('/' + name));
    assert.ok(!assetsFor(true).has('/' + name));
  }
  assert.doesNotMatch(regular.get('/mode.js').toString(), /enableCashier/);
  assert.match(simple.get('/mode.js'), /trial.enableCashier = enable/);
  assert.doesNotMatch(regular.get('/style.css'), /\.sale-panel/);
  assert.match(simple.get('/style.css'), /\.sale-panel/);
  assert.notEqual(regular.get('/sw.js'), simple.get('/sw.js'));
  for (const options of [{}, { cloud: true, register: 'live' }, { cloud: true, register: 'rehearsal' }]) {
    assert.throws(() => assetsFor(false, { ...options, cashier: true }));
  }
  assert.throws(() => assetsFor(true, { cashier: true }));
  assert.throws(() => assetsFor(true, { cloud: true, cashier: 'false' }));
});

test('old and discounted units remain independent across every quantity, even at the same net price', () => {
  for (const discount of [0, 1, 5000, 24999]) {
    for (const price of [1, 25000 - discount, 25000, 39000, 99999999]) {
      for (const name of ['Krém', 'Krém 2']) {
        const old = apply(start(), { type: 'add', id: 5 }, { type: 'quantity', index: 0, qty: 2 },
          ...(discount ? [{ type: 'discount', index: 0, amount: priceInput(discount) }] : []),
          { type: 'saveItem', id: 5, name, kind: 'product', favourite: true, price: priceInput(price) });
        const state = expand(old);
        const first = structuredClone(state.draft.lines[0]);
        const item = itemById(state, 5);
        const same = name === 'Krém' && price === 25000 && discount === 0;
        assert.equal(basketIndex(state.draft.lines, item), same ? 0 : -1);
        assert.equal(basketIndex(state.draft.lines, { ...item, id: 6 }), -1);
        const add = qty => change(state, { type: 'addUnits', id: 5, qty });
        if (same) {
          assert.throws(() => add(1));
          assert.equal(change(state, { type: 'add', id: 5 }).draft.lines[0].qty, 3);
          continue;
        }
        for (let qty = 1; qty <= 99; qty++) {
          const next = add(qty);
          assert.deepEqual(next.draft.lines, [first, { name, itemId: 5, price, qty }]);
          assert.equal(basketIndex(next.draft.lines, item), 1);
          const expected = 2 * (25000 - discount) + qty * price;
          assert.equal(total(next.draft.lines), expected);
          const confirmed = apply(next, { type: 'method', method: 'cash' }, { type: 'confirm' });
          assert.equal(signedAmount(confirmed.entries[0]), expected);
          assert.equal(dayTotals(confirmed, at).net, expected);
          assert.ok(validSnapshot(confirmed, { cashier: true }));
        }
        assert.deepEqual(state.draft.lines, [first]);
      }
    }
  }
});

test('adding a renamed service and a full-price product preserves all old lines through correction and refund', () => {
  const old = apply(start(), { type: 'add', id: 1 }, { type: 'add', id: 5 },
    { type: 'discount', index: 1, amount: '50' },
    { type: 'saveItem', id: 1, kind: 'service', name: 'Nové', price: '800', favourite: true });
  const state = expand(old);
  assert.equal(basketIndex(state.draft.lines, itemById(state, 1)), -1);
  assert.throws(() => change(state, { type: 'addUnits', id: 1, qty: 1 }));
  const saved = apply(state, { type: 'add', id: 1 }, { type: 'addUnits', id: 5, qty: 2 },
    { type: 'method', method: 'qr' }, { type: 'confirm' });
  assert.equal(signedAmount(saved.entries[0]), 230000);
  const reopened = restored(saved);
  assert.deepEqual(reopened.entries[0].lines.map(l => [l.name, l.price, l.qty]),
    [['Ošetření', 80000, 1], ['Krém', 20000, 1], ['Nové', 80000, 1], ['Krém', 25000, 2]]);
  const refunded = apply(pack(reopened), { type: 'refund', id: 1, amounts: [0, 0, 0, 25000] },
    { type: 'reverse', id: 1 }, { type: 'reenter', id: 1 });
  assert.equal(dayTotals(refunded, at).net, 0);
  assert.ok(validSnapshot(refunded));
  assert.deepEqual(expand(refunded).draft.lines, saved.entries[0].lines);
});

test('growing any short catalogue fills only vacant favourites and preserves storage and archive invariants', () => {
  for (let count = 0; count <= 8; count++) {
    for (let selected = 0; selected <= Math.min(4, count); selected++) {
      const items = start().items.slice(0, count);
      const favourites = items.map(i => i.id).reverse().slice(0, selected);
      const legacy = { ...start(), items, favourites };
      let state = expand(legacy);
      assert.ok(validSnapshot(legacy));
      assert.ok(validSnapshot(state, { cashier: true }));
      assert.deepEqual(state.favourites.slice(0, selected), favourites.slice(0, state.favouriteSlots));
      for (let n = 0; n < 6; n++) {
        const existing = state.favourites;
        const id = state.nextItem;
        state = change(state, { type: 'saveItem', kind: n % 2 ? 'service' : 'product',
          name: 'Kopie', price: '250', favourite: false });
        assert.deepEqual(state.favourites, existing.length < state.favouriteSlots ? [...existing, id] : existing);
        assert.ok(validSnapshot(state, { cashier: true }));
        assert.ok(validSnapshot(pack(state)));
        assert.deepEqual(expand(pack(state)), state);
        assert.deepEqual(restored(state), state);
      }
    }
  }
  const ordinary = change({ ...start(), items: [], favourites: [] },
    { type: 'saveItem', kind: 'service', name: 'Nová', price: '200', favourite: false });
  assert.deepEqual(ordinary.favourites, []);
});

test('manual copies cross both trial layouts with five favourites and preserve the ledger', () => {
  const state = apply(expand(start()), { type: 'setFavourites', ids: [7, 1, 5, 6, 8] },
    ...sale('qr', 1), check(1, 'none'), { type: 'reverse', id: 1 }, ...sale('bank', 5));
  const file = archive(state, cashier);
  const original = unpack(file, standard).state;
  assert.ok(validSnapshot(original));
  assert.deepEqual(original, pack(state));
  assert.deepEqual(expand(unpack(archive(original, standard), cashier).state), state);
  assert.throws(() => unpack(file, null));
  for (const broken of [[1], [1, 2, 3, 4], [1, 2, 3, 4, 4], [1, 2, 3, 4, 999]]) {
    const data = JSON.parse(file);
    data.state.favourites = broken;
    for (const mode of [standard, cashier]) assert.throws(() => unpack(JSON.stringify(data), mode));
  }
  const removed = change(original, { type: 'deleteItem', id: 8 });
  const reloaded = unpack(archive(removed, standard), standard).state;
  assert.ok(validSnapshot(reloaded));
  assert.deepEqual(reloaded.entries, state.entries);
  assert.ok(!expand(reloaded).favourites.includes(8));
});

test('derived tiles never replace classic favourites during a sale, backup, rollback or catalogue growth', () => {
  const similar = expand({ ...start(), favourites: [1, 5] });
  assert.deepEqual(similar.favourites, start().favourites);
  assert.equal(emptyPhone(similar), false);
  assert.equal(emptyPhone(expand(start())), true);
  for (let count = 0; count <= 8; count++) {
    const items = start().items.slice(0, count);
    for (let selected = 0; selected <= Math.min(count, 4); selected++) {
      const favourites = items.map(i => i.id).reverse().slice(0, selected);
      const before = { ...start(), items, favourites };
      const sold = apply(expand(before), { type: 'custom', name: 'Služba', price: '395,50' },
        { type: 'method', method: 'cash' }, { type: 'confirm' });
      for (const simple of [sold, apply(sold, { type: 'saveItem', name: 'Další', kind: 'product', price: '5' })]) {
        const disk = pack(simple);
        assert.deepEqual(disk.favourites, favourites);
        assert.deepEqual(expand(disk), simple);
        assert.deepEqual(unpack(archive(simple, cashier), standard).state, disk);
        assert.deepEqual(expand(unpack(archive(disk, standard), cashier).state), simple);
        assert.equal(dayTotals(disk, at).net, 39550);
      }
    }
  }
  const four = expand({ ...start(), items: start().items.slice(0, 4), favourites: [4, 3, 2, 1] });
  assert.deepEqual(four.favourites, [4, 3, 2]);
  const removed = change(four, { type: 'deleteItem', id: 1 });
  assert.deepEqual(pack(removed).favourites, [4, 3, 2]);
  assert.deepEqual(expand(pack(removed)), removed);
  const selected = change(four, { type: 'setFavourites', ids: [3, 1, 2] });
  assert.deepEqual(pack(selected).favourites, [3, 1, 2]);
  assert.equal(selected.classicFavourites, undefined);
  for (const broken of [[4, 3, 2, 4], [4, 3, 2, 9], [1, 3], [4, 3, 2], null, '4']) {
    const copy = JSON.parse(archive(four, cashier));
    copy.state.classicFavourites = broken;
    for (const target of [cashier, standard]) assert.throws(() => unpack(JSON.stringify(copy), target));
  }
});

test('removing the last automatic tiles leaves receipts unchanged, and the empty catalogue can grow again', () => {
  let state = apply(expand({ ...start(), items: start().items.slice(0, 3), favourites: [2] }), ...sale('qr', 2));
  const entries = structuredClone(state.entries);
  for (const id of [1, 2, 3]) {
    state = change(state, { type: 'deleteItem', id });
    assert.ok(validSnapshot(state, { cashier: true }));
    assert.deepEqual(state.entries, entries);
    assert.deepEqual(restored(state), state);
    assert.deepEqual(expand(pack(state)), state);
    assert.deepEqual(pack(state).favourites, id === 1 ? [2] : []);
  }
  const added = change(state, { type: 'saveItem', name: 'Další', kind: 'service', price: '150' });
  assert.deepEqual(added.favourites, [state.nextItem]);
  assert.deepEqual(restored(added), added);
});

test('manual observations stay per movement through partial returns, reversal, correction, undo and backup', () => {
  const old = apply(start(), ...sale('qr', 1), check(1, 'none'), { type: 'reverse', id: 1 },
    ...sale('bank', 2), ...sale('qr', 3), check(4, 'matched'), ...sale('cash', 2),
    { type: 'refund', id: 3, amounts: [5000] }, ...sale('bank', 3),
    { type: 'correctPrice', id: 7, index: 0, price: '250' });
  const state = expand(old);
  assert.deepEqual(pending(state), [2, 3, 6, 7, 8, 9]);
  const signed = state.entries.map(signedAmount);
  assert.deepEqual(signed, [80000, -80000, 15000, 35000, 15000, -5000, 35000, -35000, 25000]);
  assert.equal(checkEvent(old.entries[1], 'matched'), 'returned');
  assert.equal(checkEvent(old.entries[0], 'none'), 'absent');
  assert.equal(checkEvent(old.entries[2], 'pending'), 'reopenedTransfer');
  assert.equal(transferLabel(old.entries[1], { result: 'none' }), 'Peníze neodešly');
  const resolved = apply(state, check(2, 'none'), check(3, 'matched'), check(6, 'matched'),
    check(7, 'none'), check(8, 'none'), check(9, 'matched'));
  assert.deepEqual(pending(resolved), []);
  const again = restored(apply(resolved, check(1, 'pending'), check(2, 'pending'), check(4, 'pending')));
  assert.deepEqual(pending(again), [1, 2, 4]);
  assert.deepEqual(again.entries, old.entries);
  assert.deepEqual(again.paymentChecks.slice(0, old.paymentChecks.length), old.paymentChecks);
  assert.deepEqual(dayTotals(again, at), dayTotals(old, at));
  assert.throws(() => apply(again, check(1, 'pending')));
  assert.throws(() => apply(again, check(5, 'matched')));
});
