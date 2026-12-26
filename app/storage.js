import { trial } from './mode.js';
import { samples } from './model.js';
import { validSnapshot } from './schema.js';

const baseName = trial?.dbName ?? (globalThis.document?.body?.dataset?.demo ? 'salon-presentation' : 'salon-nanecisto');
export const DB_NAME = trial?.session ? baseName + '-' + trial.session.profile : baseName;
const STORE = 'practice';
const KEY = 'salon';

export class Outdated extends Error {}
export class Unreadable extends Error {}

// Keep each receipt, draft change and its revision in the same transaction.
// A stale tab must reload before it can change a more recent snapshot.
function snapshot(db, next, restoredRevision) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, next ? 'readwrite' : 'readonly');
    const store = tx.objectStore(STORE);
    const read = store.get(KEY);
    let result;
    let problem;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(problem ?? tx.error ?? new Error('Storage unavailable'));
    read.onsuccess = () => {
      try {
        result = read.result === undefined ? (trial ? trial.init(samples()) : samples()) : read.result;
        if (trial?.expand) result = trial.expand(result);
        if (!validSnapshot(result, { cashier: !!trial?.cashier }) || (trial && !trial.valid(result))) throw new Unreadable();
        if (!next) return;
        if (result.revision !== next.revision) throw new Outdated();
        result = { ...next, revision: Math.max(next.revision, restoredRevision) + 1 };
        if (!validSnapshot(result, { cashier: !!trial?.cashier }) || (trial && !trial.valid(result))) throw new Unreadable();
        store.put(trial?.pack ? trial.pack(result) : result, KEY);
      } catch (error) {
        problem = error;
        tx.abort();
      }
    };
  });
}

function open(factory) {
  return new Promise((resolve, reject) => {
    const request = factory.open(DB_NAME, 1);
    let blocked = false;
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onerror = () => reject(request.error.name === 'VersionError' ? new Unreadable() : request.error);
    request.onblocked = () => {
      blocked = true;
      reject(new Outdated());
    };
    request.onsuccess = () => {
      if (blocked) request.result.close();
      else resolve(request.result);
    };
  });
}

export async function localData(next, factory = trial?.factory ?? globalThis.indexedDB, restoredRevision = 0) {
  trial?.beforeWrite?.(next);
  const db = await open(factory);
  try {
    if (!db.objectStoreNames.contains(STORE)) throw new Unreadable();
    return await snapshot(db, next, restoredRevision);
  } finally {
    db.close();
  }
}
