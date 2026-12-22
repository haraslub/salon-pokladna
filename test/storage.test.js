import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { DB_NAME, localData, Outdated, Unreadable } from '../app/storage.js';
import { change, samples } from '../app/model.js';
import { validSnapshot } from '../app/schema.js';

test('closed connections preserve the draft and do not repopulate empty lists', async () => {
  const db = new IDBFactory();
  let state = await localData(undefined, db);
  assert.deepEqual(state, samples());
  state = await localData(change(state, { type: 'add', id: 1 }), db);
  for (const { id } of state.items) state = await localData(change(state, { type: 'deleteItem', id }), db);
  const loaded = await localData(undefined, db);
  assert.deepEqual(loaded, state);
  assert.equal(loaded.items.length, 0);
  assert.equal(loaded.draft.lines[0].name, 'Ošetření');
});

test('stale writes cannot replace a sale, including after an explicit reset', async () => {
  const db = new IDBFactory();
  const draft = change(samples(), { type: 'add', id: 5 });
  const results = await Promise.allSettled([localData(draft, db), localData(draft, db)]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.ok(results.find(r => r.status === 'rejected').reason instanceof Outdated);
  const current = await localData(undefined, db);
  const cleared = await localData(change(current, { type: 'reset' }), db);
  await assert.rejects(localData(current, db), Outdated);
  assert.deepEqual(await localData(undefined, db), cleared);
});

test('transaction aborts report failure and leave the last committed draft intact', async t => {
  const db = new IDBFactory();
  const state = await localData(change(samples(), { type: 'add', id: 5 }), db);
  const review = change(state, { type: 'method', method: 'cash' });
  const put = IDBObjectStore.prototype.put;
  t.mock.method(IDBObjectStore.prototype, 'put', function (...args) {
    put.apply(this, args);
    this.transaction.abort();
  });
  await assert.rejects(localData(change(review, { type: 'confirm' }), db));
  assert.deepEqual(await localData(undefined, db), state);
});

async function seed(snapshot, version = 1) {
  const db = new IDBFactory();
  await new Promise((resolve, reject) => {
    const request = db.open(DB_NAME, version);
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = () => {
      if (snapshot) request.result.createObjectStore('practice').put(snapshot, 'salon');
    };
    request.onsuccess = () => {
      request.result.close();
      resolve();
    };
  });
  return db;
}

test('foreign versions, missing stores and invalid favourites are never reset implicitly', async () => {
  for (const db of [await seed({ ...samples(), version: 2 }), await seed(samples(), 2),
    await seed(), await seed({ ...samples(), favourites: [990] })]) {
    await assert.rejects(localData(undefined, db), Unreadable);
    await assert.rejects(localData(samples(), db), Unreadable);
    await assert.rejects(localData(undefined, db), Unreadable);
  }
});

test('invalid drafts cannot displace a saved basket', async () => {
  const db = new IDBFactory();
  const state = await localData(change(samples(), { type: 'add', id: 1 }), db);
  for (const damage of [
    copy => { copy.draft.lines[0].price = 0.5; },
    copy => { copy.draft.lines[0].qty = -1; },
    copy => { copy.draft.method = 'unknown'; },
    copy => { copy.items[0].name = null; },
    copy => { copy.nextItem = 1; },
    copy => { copy.favourites = [1, 1]; }
  ]) {
    const copy = structuredClone(state);
    damage(copy);
    await assert.rejects(localData(copy, db), Unreadable);
    assert.deepEqual(await localData(undefined, db), state);
  }
});

test('stored links and dates stay readable through partial refunds, corrections and recovery', () => {
  let state = samples();
  for (const action of [
    { type: 'add', id: 5 }, { type: 'method', method: 'cash' }, { type: 'confirm' },
    { type: 'deleteItem', id: 5 }, { type: 'refund', id: 1, amounts: [203] },
    { type: 'reverse', id: 1 }, { type: 'reenter', id: 1 }, { type: 'simulate', result: 'pending' },
    { type: 'method', method: 'qr' }, { type: 'confirm' }, { type: 'recover', id: 4 }
  ]) {
    state = change(state, action);
    assert.equal(validSnapshot(state), true, action.type);
  }
  for (const damage of [
    log => { log[0].savedAt = 'invalid'; },
    log => { log[0].id = 4; },
    log => { log[1].refunds = 4; },
    log => { log[1].lines[0].price++; },
    log => { log[2].lines[0].index = 1; },
    log => { log[3].corrects = 2; },
    log => { log[3].status = 'lost'; }
  ]) {
    const copy = structuredClone(state);
    damage(copy.entries);
    assert.equal(validSnapshot(copy), false);
  }
});
