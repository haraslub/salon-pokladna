import test from 'node:test';
import assert from 'node:assert/strict';
import { change, samples } from '../app/model.js';
import { archive, emptyPhone, unpack } from '../app/archive.js';

function example() {
  let state = samples();
  const apply = action => { state = change(state, action); };
  apply({ type: 'add', id: 1 });
  apply({ type: 'discount', index: 0, amount: '25' });
  apply({ type: 'method', method: 'cash' });
  apply({ type: 'confirm' });
  apply({ type: 'refund', id: 1, amounts: [1000] });
  apply({ type: 'reverse', id: 1 });
  apply({ type: 'reenter', id: 1 });
  apply({ type: 'custom', name: 'Maska', price: '99,50' });
  return state;
}

test('round trip preserves discounts, refund allocations, corrections and draft', () => {
  const state = example();
  assert.ok(emptyPhone(samples()));
  assert.ok(emptyPhone(change(state, { type: 'reset' })));
  assert.equal(emptyPhone(state), false);
  assert.equal(emptyPhone(change(samples(), { type: 'deleteItem', id: 1 })), false);
  assert.deepEqual(unpack(archive(state, null), null).state, state);
});

test('reject mixed modes, corrupt files, unknown data or invented acknowledgements', () => {
  const source = archive(example(), null);
  for (const edit of [
    f => { f.profile = 'playground'; }, f => { f.format = 'future-2'; },
    f => { f.state.checked = [[]]; }, f => { f.state.items[0].icon = 'other'; },
    f => { f.state.items[0].id = 0; }, f => { f.saved = 'bad'; },
    f => { f.state.entries[0].lines[0].price = 1; }, f => { f.state.entries[1].lines[0].name = 'bad'; },
    f => { f.state.draft.lines[0].itemId = '1'; }, f => { f.state.items[0].extra = 'bad'; }
  ]) {
    const copy = JSON.parse(source);
    edit(copy);
    assert.throws(() => unpack(JSON.stringify(copy), null));
  }
  assert.throws(() => unpack('{', null));
  assert.throws(() => unpack(source, { valid: () => true }));
});

test('seller changes preserve past receipts and reject malformed history on restore', () => {
  const update = (s, name, ico = '00123456') => change(s, { type: 'saveSeller', name, ico });
  let state = update(samples(), 'Salon A');
  assert.equal(emptyPhone(state), false);
  assert.throws(() => update(state, 'Salon', '123'));
  assert.throws(() => update(state, '  '));
  state = update(state, 'Salon B');
  for (const action of [{ type: 'add', id: 1 }, { type: 'method', method: 'cash' }, { type: 'confirm' }]) {
    state = change(state, action);
  }
  state = update(state, 'Salon C');
  const json = archive(state, null);
  const history = unpack(json, null).state.receiptSellers;
  assert.deepEqual(history, [{ name: 'Salon B', ico: '00123456', from: 1 },
    { name: 'Salon C', ico: '00123456', from: 2 }]);
  for (const bad of [{ from: 1 }, { from: 3 }, { ico: 12345678 }, { name: '<test>' }, { extra: 'x' }]) {
    const file = JSON.parse(json);
    Object.assign(file.state.receiptSellers[1], bad);
    assert.throws(() => unpack(JSON.stringify(file), null));
  }
});
