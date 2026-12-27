import { expect } from '@playwright/test';
import { change, samples } from '../app/model.js';
import { validSnapshot } from '../app/schema.js';
import { controls } from './helpers.js';

const legacy = () => ({ ...samples(), register: 'PG-000000000001' });
const apply = (state, ...actions) => actions.reduce((s, action) =>
  ({ ...change(s, action, Date.now() - 60000), revision: s.revision + 1 }), state);
const sale = (method, id) => [{ type: 'add', id }, { type: 'method', method }, { type: 'confirm' }];
const check = (id, result) => ({ type: 'checkTransfer', id, result });
const read = page => page.evaluate(async () => (await import('./storage.js')).localData());

async function install(page, data) {
  expect(validSnapshot(data)).toBe(true);
  await page.evaluate(async state => {
    const { DB_NAME } = await import('./storage.js');
    const { trial } = await import('./mode.js');
    // Simulate records already verified against the trial journal.
    state.checked = state.entries.map(() => []);
    if (!trial.valid(state)) throw new Error('Invalid trial fixture');
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open(DB_NAME);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction('practice', 'readwrite');
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error);
        tx.objectStore('practice').put(state, 'salon');
      });
    } finally { db.close(); }
  }, data);
  await page.reload();
  await expect(page.locator('h1')).toBeAttached();
}

function keys(page) {
  const ui = controls(page);
  async function press(...names) {
    for (const name of names) {
      await ui.button(name).press('Enter');
      await expect(page.locator('main')).not.toHaveAttribute('aria-busy', 'true');
    }
  }
  return { ...ui, press };
}

async function abortNextWrite(page) {
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      IDBObjectStore.prototype.put = put;
      const request = put.apply(this, args);
      this.transaction.abort();
      return request;
    };
  });
}

export { legacy, apply, sale, check, read, install, keys, abortNextWrite };
