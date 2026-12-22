import test from 'node:test';
import assert from 'node:assert/strict';
import { samples, change, balance, dayTotals, signedAmount } from '../app/model.js';
import { validSnapshot } from '../app/schema.js';

const add = (name, price) => ({ type: 'custom', name, price });
const discount = amount => ({ type: 'discount', index: 0, amount });
const checkout = [{ type: 'method', method: 'cash' }, { type: 'confirm' }];
const apply = (...actions) => actions.reduce((state, action) => change(state, action), samples());

test('quick names and discounts remain local, replace previous discount and bound total refunds', () => {
  const sale = apply(add('  Masáž   rukou  ', '350'), discount('20'), discount('30,50'),
    add('Maska', '319,50'), add('Masáž rukou', '319,50'), ...checkout);
  const lines = sale.entries[0].lines;
  assert.equal(lines.length, 3);
  assert.equal(lines[0].name, 'Masáž rukou');
  assert.equal(lines[0].price, 31950);
  assert.equal(lines[0].originalPrice, 35000);
  assert.equal(lines[2].originalPrice, undefined);
  assert.throws(() => change(sale, { type: 'refund', id: 1, amounts: [35000, 0, 0] }));
  assert.equal(validSnapshot(sale), true);
  assert.deepEqual(sale.items, samples().items);
  assert.throws(() => apply(add('x'.repeat(61), '10')));
  assert.throws(() => apply(add('Masáž', '30'), discount('30')));
  assert.throws(() => apply(add('Masáž', '30'), discount('31')));
  const blank = apply(add('  ', '700'), discount('100'), discount(null));
  assert.equal(blank.draft.lines[0].name, 'Jiná částka');
  assert.equal(blank.draft.lines[0].price, 70000);
});

test('a price correction preserves another draft, and partial refunds rule out a second full correction', () => {
  const sale = apply(add('Služba', '900'), { type: 'add', id: 5 }, ...checkout, add('Další', '150'));
  const fix = { type: 'correctPrice', id: 1, index: 0, price: '800' };
  const result = change(sale, fix);
  assert.equal(validSnapshot(result), true);
  assert.deepEqual(result.entries.map(signedAmount), [115000, -115000, 105000]);
  assert.deepEqual(result.draft, sale.draft);
  assert.equal(balance(result, 1).remaining, 0);
  assert.equal(dayTotals(result).net, 105000);
  assert.throws(() => change(result, fix));
  const partial = change(sale, { type: 'refund', id: 1, amounts: [1, 0] });
  assert.throws(() => change(partial, fix));
});
