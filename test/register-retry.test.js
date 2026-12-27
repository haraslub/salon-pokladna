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
  const reopened = start();
  assert.equal(await reopened.restore(request.next), undefined);
  assert.equal(reopened.current(), null);
  // A new window cannot inherit the first one's verification.
  assert.equal(start().current(), marker);
  local.setItem(reopened.key, 'different');
  assert.equal(reopened.current(), 'different');
});

test('durable retry markers work without Web Storage and never hide conflicting local evidence', async () => {
  const { local, start } = fixture();
  const state = open('cash');
  const request = { action: confirm, next: change(state, confirm, when) };
  const marker = await start().keep(state, request);
  const restricted = failedWrites('live', change, () => local, undefined, { allowRestricted: true });
  assert.deepEqual((await restricted.restore(state, marker)).next, request.next);
  local.setItem(restricted.key, 'unrelated');
  await assert.rejects(restricted.restore(state, marker));
  local.getItem = () => { throw new DOMException('Unavailable', 'SecurityError'); };
  await assert.rejects(start().restore(state, marker), /Unavailable/);
  await assert.rejects(restricted.restore(state), /history unavailable/);
  assert.equal(await restricted.restore(state, undefined, true), undefined);
  assert.deepEqual((await restricted.restore(state, marker)).next, request.next);
  assert.equal(await restricted.keep(state, request, async value => value), marker);
  assert.equal(await restricted.restore(request.next, marker), undefined);
  local.getItem = () => { throw new Error('other failure'); };
  await assert.rejects(restricted.restore(state, marker), /other failure/);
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

test('a stuck read-only marker cannot mask the next retriable sale or substitute a different one', async () => {
  const { local, start } = fixture();
  const draft = open('cash');
  const first = change(draft, confirm, when);
  const old = await start().keep(draft, { action: confirm, next: first });
  const second = change(change({ ...first, revision: 6 }, { type: 'add', id: 1 }, when + 1000),
    { type: 'method', method: 'cash' }, when + 2000);
  const next = change(second, confirm, when + 3000);
  const later = change(second, confirm, when + 4000);
  local.removeItem = local.setItem = () => { throw new Error('Read only'); };
  const writer = start();
  assert.equal(await writer.restore(first), undefined);
  const pending = await writer.keep(second, { action: confirm, next }, async value => value);
  const rival = await writer.keep(second, { action: confirm, next: later }, async value => value);
  assert.notEqual(pending, rival);
  const recovered = start();
  assert.deepEqual((await recovered.restore(second, pending)).next, next);
  assert.equal(recovered.current(pending), pending);
  assert.equal(local.getItem(writer.key), old);
  assert.equal(await start().restore(next, pending), undefined);
  await assert.rejects(start().restore(next, rival), /Different receipt/);
});
