import { test } from 'node:test';
import assert from 'node:assert/strict';
import { samples, change } from '../app/model.js';
import { validSnapshot } from '../app/schema.js';
import { events } from '../cashier/events.js';

const base = () => ({ ...samples(), favouriteSlots: 3 });
const select = (state, ids) => change(state, { type: 'setFavourites', ids });

test('cashier favourites are exactly three or five real items, separate from the custom amount', () => {
  const state = base();
  const five = select(state, [1, 5, 2, 6, 8]);
  assert.ok(validSnapshot(five, { cashier: true }));
  assert.ok(!validSnapshot(five));
  for (const ids of [[1, 2], [1, 2, 3, 4], [1, 1, 5], [1, 2, 400]]) {
    assert.throws(() => select(state, ids));
  }
  assert.throws(() => select(samples(), [1, 2, 3]));
  assert.throws(() => change(five, { type: 'deleteItem', id: 8 }));
  assert.throws(() => select(change(five, { type: 'add', id: 1 }), [1, 5, 2]));
  assert.deepEqual(select(five, [1, 5, 2]), state);
});

test('one reviewed product count commits once within the existing quantity limit', () => {
  const state = base();
  const add = (s, qty) => change(s, { type: 'addUnits', id: 5, qty });
  const result = add(state, 10);
  assert.equal(result.draft.lines[0].qty, 10);
  assert.equal(state.draft.lines.length, 0);
  assert.equal(add(state, 99).draft.lines[0].qty, 99);
  for (const qty of [NaN, 0, -1, 1.5, '2', 100]) assert.throws(() => add(state, qty));
  assert.throws(() => add(result, 10));
});

test('diagnostics bound the history, omit arbitrary error text and survive a storage failure in memory', () => {
  const store = new Map();
  const storage = { getItem: key => store.get(key), setItem: (key, value) => store.set(key, value) };
  const make = () => events(storage, 'test', () => ({ page: 'confirm', revision: 7 }));
  const log = make();
  for (let i = 1; i <= 105; i++) log.record('write', i, 'never include raw text');
  log.record('unrecognised', 400);
  const reopened = make();
  assert.equal(reopened.lines().length, 100);
  assert.match(reopened.lines()[0], /105/);
  assert.doesNotMatch(store.get('test'), /never include|unrecognised/);
  storage.setItem = () => { throw new Error(); };
  reopened.record('retry', 105);
  assert.ok(reopened.temporary());
  assert.match(reopened.lines()[0], /Další pokus/);
});
