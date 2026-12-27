import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { IDBFactory } from 'fake-indexeddb';
import { samples } from '../app/model.js';
import { localData, Outdated } from '../app/storage.js';
import { automaticCopies } from '../cashier/copies.js';

test('phone recovery advances the saved revision without bypassing the local stale-tab check', async () => {
  const factory = new IDBFactory();
  const original = await localData(undefined, factory);
  assert.equal((await localData(original, factory, 31)).revision, 32);
  await assert.rejects(localData(original, factory, 41), Outdated);
});

test('quiet copies skip samples, retry online, exclude the open basket and coalesce later saves', async t => {
  globalThis.window = new EventTarget();
  globalThis.document = new EventTarget();
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  let locked = false;
  const trial = { cashier: true, session: { profile: 'cashier', locked: () => locked }, valid: () => true };
  const writes = [], errors = [];
  async function until(predicate) {
    for (let i = 0; i < 200 && !predicate(); i++) await wait(5);
    assert.ok(predicate());
  }
  let release;
  const backup = automaticCopies(trial, code => errors.push(code), async (path, req) => {
    const file = JSON.parse(req.body);
    writes.push({ path, file, profile: req.headers['X-Salon-Profile'] });
    if (writes.length === 1) throw new Error('offline');
    if (writes.length === 2) await new Promise(resolve => { release = resolve; });
    return Response.json({ revision: file.state.revision, register: file.state.register });
  });
  const state = { ...samples(), register: 'PG-0123456789AB', favouriteSlots: 3, checked: [] };
  backup(state);
  await wait(10);
  assert.equal(writes.length, 0);
  const updated = { ...state, revision: 1, favourites: [2,1,5] };
  backup(updated);
  await until(() => errors.length);
  assert.deepEqual(errors,['copyFailed']);
  window.dispatchEvent(new Event('online'));
  await until(() => release);
  assert.equal(writes.length, 2);
  backup({ ...updated, revision: 2 });
  backup({ ...updated, revision: 3 });
  release();
  await until(() => writes.length === 3);
  assert.deepEqual(writes.map(item => item.file.state.revision), [1,1,3]);
  assert.deepEqual(errors,['copyFailed','copySaved']);
  assert.ok(writes.every(({ file, profile, path }) => !('checked' in file.state) &&
    profile === 'cashier' && path === './api/phone-backup'));
  const opened = automaticCopies(trial, () => {}, async (path, req) => {
    const file = JSON.parse(req.body);
    writes.push({file});
    return Response.json(file.state);
  });
  opened({ ...updated, revision: 4, draft: { lines: [{ name: 'unfinished' }] } });
  await until(() => writes.length === 4);
  assert.deepEqual(writes.at(-1).file.state.draft, samples().draft);
  locked = true;
  backup({ ...updated, revision: 5 });
  await wait(20);
  assert.equal(writes.length, 4);
});
