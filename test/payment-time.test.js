import test from 'node:test';
import assert from 'node:assert/strict';
import { change, samples } from '../app/model.js';
import { InputError } from '../app/money.js';
import { validSnapshot } from '../app/schema.js';
import { paymentTime } from '../register/payment-time.js';
import { failedWrites } from '../register/retry.js';

const start = Date.parse('2027-01-03T22:59:30.856Z');
const end = start + 120000;
const when = Date.parse('2027-01-03T22:59:42Z');
const draft = method => [{ type: 'add', id: 1 }, { type: 'method', method }]
  .reduce((state, action) => change(state, action, start), {
    ...samples(), register: 'SAL-001122334455', cashRounding: true, generation: 1
  });

test('recovered cash and QR orders keep their verified time across Prague midnight and a failed write', async () => {
  for (const method of ['cash', 'qr']) {
    const before = draft(method);
    assert.equal(before.draft.startedAt, start);
    assert.throws(() => change(before, { type: 'confirm' }, end), InputError, 'never move to the next day silently');
    assert.throws(() => change(before, { type: 'confirm' }, start - 1), InputError);
    const restarted = change(before, { type: 'method', method }, end);
    assert.equal(change(restarted, { type: 'confirm' }, end).entries[0].createdAt, end);
    const paidAt = paymentTime('2027-01-03', '235942', start, end);
    assert.equal(paidAt, when);
    const action = { type: 'confirm', paidAt };
    const next = change(before, action, end);
    assert.equal(next.entries[0].createdAt, when);
    assert.equal(next.entries[0].savedAt, when);
    assert.equal(next.entries[0].method, method);
    assert.deepEqual(next.draft, samples().draft);
    assert.ok(validSnapshot(next));
    assert.throws(() => change(next, action, end), InputError);
    let marker = null;
    const retry = failedWrites('live', change, () => ({
      getItem: () => marker, setItem: (_, value) => { marker = value; }, removeItem: () => { marker = null; }
    }));
    await retry.keep(before, { action, next });
    assert.deepEqual((await retry.restore(structuredClone(before))).next, next);
    assert.equal(await retry.restore(next), undefined);
    assert.equal(marker, null);
  }
});

test('a late refund confirmation including a failed retry preserves the actual payout second', async () => {
  const sale = change(draft('cash'), { type: 'confirm' }, start);
  const refund = { type: 'refund', id: 1, amounts: [12300] };
  const before = change(sale, { type: 'beginCashRefund', refund }, start + 100);
  const action = { ...refund, paidAt: when };
  const next = change(before, action, end);
  assert.equal(next.entries[1].createdAt, when);
  assert.equal(next.entries[1].savedAt, when);
  let marker = null;
  const retry = failedWrites('live', change, () => ({
    getItem: () => marker, setItem: (_, value) => { marker = value; }, removeItem: () => { marker = null; }
  }));
  await retry.keep(before, { action, next });
  assert.deepEqual((await retry.restore(structuredClone(before))).next, next);
  assert.equal(await retry.restore(next), undefined);
  assert.equal(marker, null);
});

test('never invent the payment time from an old draft, ambiguous input or a changed basket', () => {
  const state = draft('qr');
  for (const paidAt of [start - 1, end + 1, 0, 'bad', NaN, when + 0.1]) {
    assert.throws(() => change(state, { type: 'confirm', paidAt }, end), InputError);
  }
  const old = structuredClone(state);
  delete old.draft.startedAt;
  assert.ok(validSnapshot(old));
  assert.throws(() => change(old, { type: 'confirm', paidAt: when }, end), InputError);
  const edit = change(state, { type: 'quantity', index: 0, qty: 2 }, end);
  assert.equal(edit.draft.startedAt, undefined);
  assert.equal(change(state, { type: 'method', method: null }, end).draft.startedAt, undefined);
  assert.equal(validSnapshot({ ...edit, draft: { ...edit.draft, startedAt: start } }), false);
  assert.equal(validSnapshot({ ...state, draft: { ...state.draft, startedAt: 'bad' } }), false);
  for (const value of ['', '2359', '23:59:2', '23:59:60', '235929', '240000', 'ab59cd']) {
    assert.equal(paymentTime('2027-01-03', value, start, end), null);
  }
  assert.equal(paymentTime('2027-01-03', '23:59:30', start, end), start);
  assert.equal(paymentTime('2027-01-04', '00:00:30', start, end), Date.parse('2027-01-03T23:00:30Z'));
  assert.equal(paymentTime('2027-01-04', '00:01:31', start, end), null);
});

test('Prague spring gap and ambiguous autumn hour require review unless the window determines the instant', () => {
  const first = Date.parse('2027-10-31T02:30:00+02:00');
  const second = Date.parse('2027-10-31T02:30:00+01:00');
  const at = (date, start, end) => paymentTime(date, '023000', start, end);
  assert.equal(at('2027-10-31', first - 1, second + 1), null);
  assert.equal(at('2027-10-31', first - 1, first + 1), first);
  assert.equal(at('2027-10-31', second - 1, second + 1), second);
  assert.equal(at('2027-03-28', Date.parse('2027-03-27'), Date.parse('2027-03-29')), null);
  assert.equal(at('2027-02-29', Date.parse('2027-02-27'), Date.parse('2027-03-02')), null);
});
