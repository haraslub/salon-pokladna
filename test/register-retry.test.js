import test from 'node:test';
import assert from 'node:assert/strict';
import { change, samples } from '../app/model.js';
import { checksum } from '../register/evidence.js';
import { failedWrites } from '../register/retry.js';

const when = Date.parse('2027-01-03T11:00:00Z');
const confirm = { type: 'confirm' };
const open = method => [{ type: 'custom', name: 'Fiktivní maska', price: '99,50' },
  { type: 'quantity', index: 0, qty: 2 }, { type: 'method', method }]
  .reduce((state, action) => change(state, action, when),
    { ...samples(), register: 'SAL-001122334455', cashRounding: true, generation: 1, revision: 3 });
function fixture() {
  const data = new Map();
  const local = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key) };
  const start = () => failedWrites('live', change, () => local);
  return { data, start, local };
}

test('a failed sale, correction, partial return or reversal reopens as one explicit retry at the original time', async () => {
  for (const method of ['cash', 'qr']) {
    const draft = open(method);
    const paid = change(draft, confirm, when);
    for (const action of [confirm, { type: 'correctPrice', id: 1, index: 0, price: '89,49' },
      { type: 'refund', id: 1, amounts: [9950] }, { type: 'reverse', id: 1 }]) {
      const { start, data } = fixture();
      const before = action === confirm ? draft : paid;
      const next = change(before, action, when + 30000);
      const marker = await start().keep(before, { action, next });
      assert.equal(data.size, 1);
      assert.ok(!marker.includes('Fiktivní maska'));
      const retry = await start().restore(structuredClone(before));
      assert.deepEqual(retry.next, next);
      assert.equal(retry.params.id, next.entries.length);
      assert.equal(retry.page, 'result');
      assert.equal(await start().keep(before, retry), marker);
      // Simulated interruption just after committing the original rows.
      assert.equal(await start().restore({ ...next, revision: before.revision + 1 }), undefined);
      assert.equal(data.size, 0);
    }
  }
});

test('a changed draft or a different receipt cannot absorb or overwrite a failed payment', async () => {
  const { start, data } = fixture();
  const before = open('cash');
  const next = change(before, confirm, when);
  const marker = await start().keep(before, { action: confirm, next });
  const other = open('qr');
  const otherNext = change(other, confirm, when);
  for (const state of [other, otherNext, { ...before, revision: 4 }, { ...before, generation: 2 },
    { ...before, register: 'SAL-998877665544' }]) await assert.rejects(start().restore(state));
  assert.equal(await start().keep(other, { action: confirm, next: otherNext }), undefined);
  start().clear('different');
  assert.equal(data.get(start().key), marker);
  data.set(start().key, marker.replace('confirm', 'reverse'));
  await assert.rejects(start().restore(before));
  data.set(start().key, '{');
  await assert.rejects(start().restore(before));
  start().clear(marker);
  assert.equal(data.size, 1);
});

test('the open retry is usable if the second store fills up, and a leftover marker never duplicates a sale', async () => {
  const { start, local } = fixture();
  const state = open('qr');
  const request = { action: confirm, next: change(state, confirm, when) };
  const write = local.setItem;
  local.setItem = () => { throw new Error('Full'); };
  assert.equal(await start().keep(state, request), undefined);
  assert.equal(await start().restore(state), undefined);
  assert.equal(request.next.entries.length, 1);
  local.setItem = write;
  const marker = await start().keep(state, request);
  local.removeItem = () => { throw new Error('Unavailable'); };
  start().clear(marker);
  assert.equal(await start().restore(request.next), undefined);
});

test('older retry markers stay recoverable and an unknown format stays untouched', async () => {
  const { start, data } = fixture();
  const state = open('qr');
  const next = change(state, confirm, when);
  const retry = start();
  const { detail } = JSON.parse(await retry.keep(state, { action: confirm, next }));
  assert.equal(detail.format, 1);
  delete detail.format;
  const legacy = JSON.stringify({ detail, check: await checksum(detail, next.entries) });
  data.set(retry.key, legacy);
  const restored = await retry.restore(state);
  assert.deepEqual(restored.next, next);
  assert.equal(await retry.keep(state, restored), legacy);
  assert.equal(data.get(retry.key), legacy);
  const future = { ...detail, format: 2 };
  const marker = JSON.stringify({ detail: future, check: await checksum(future, next.entries) });
  data.set(retry.key, marker);
  await assert.rejects(retry.restore(state), /Review required/);
  await assert.rejects(retry.restore(next), /Review required/);
  assert.equal(data.get(retry.key), marker);
});
