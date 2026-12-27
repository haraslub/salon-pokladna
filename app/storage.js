import { trial } from './mode.js';
import { samples } from './model.js';
import { validSnapshot } from './schema.js';

const baseName = trial?.dbName ?? (globalThis.document?.body?.dataset?.demo ? 'salon-presentation' : 'salon-nanecisto');
export const DB_NAME = trial?.session ? baseName + '-' + trial.session.profile : baseName;
const STORE = 'practice';
const KEY = 'salon';
const RETRY = 'unsaved';
const databaseOnly = new WeakSet();

export class Outdated extends Error {}
export class UnsavedElsewhere extends Outdated {}
export class Unreadable extends Error {}
export class Unresolved extends Error {}

// Keep each receipt, draft change and its revision in the same transaction.
// A stale tab must reload before it can change a more recent snapshot.
function snapshot(db, { next, restoredRevision, opening, claim, retry, settled, review, release }) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, next || claim || settled || release ? 'readwrite' : 'readonly');
    const store = tx.objectStore(STORE);
    // Both reads belong to this transaction. Neither the receipt nor the
    // right to finish it can change between the checks and the write.
    const pending = trial?.failed && (opening || next || claim || settled || review || release) ? store.get(RETRY) : null;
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
        const raw = pending?.result;
        const only = raw?.databaseOnly === true && raw.revision === result.revision && raw.register === result.register;
        if (only) databaseOnly.add(result);
        const marker = only ? undefined : raw;
        if (opening) opening.marker = marker;
        if (release) {
          if (result.revision !== release.revision || result.register !== release.register || marker !== undefined) {
            throw new Outdated();
          }
          if (only) store.delete(RETRY);
          return;
        }
        if (settled) {
          if (marker === settled) store.delete(RETRY);
          return;
        }
        if (!next && !claim && !review) return;
        if (pending) {
          let current;
          try { current = trial.failed.current(marker, result, only); }
          catch { throw new Unreadable(); }
          if (current !== null && current !== (claim?.marker ?? retry)) throw new Outdated();
        }
        if (review) return;
        if (claim) {
          if (result.revision !== claim.before.revision || result.register !== claim.before.register ||
              result.generation !== claim.before.generation) throw new Outdated();
          // Keep the earlier release's fallback if the database is out of
          // space. A restricted browser can use just the IndexedDB record.
          if (!only) claim.local = trial.failed.publish(claim.marker);
          store.put(claim.marker, RETRY);
          return;
        }
        if (result.revision !== next.revision) throw new Outdated();
        result = { ...next, revision: Math.max(next.revision, restoredRevision) + 1 };
        if (!validSnapshot(result, { cashier: !!trial?.cashier }) || (trial && !trial.valid(result))) throw new Unreadable();
        // The retry record and the receipt either both change or neither
        // does. The receipt is the last operation even on a failed retry.
        // A restricted browser may continue from this exact revision
        // without guessing whether an older local-only retry exists.
        // Never allow a local-only fallback against a revision so marked.
        if (pending && trial.failed.restricted()) {
          databaseOnly.add(result);
          store.put({ databaseOnly: true, register: result.register, revision: result.revision }, RETRY);
        } else if (raw !== undefined) store.delete(RETRY);
        store.put(trial?.pack ? trial.pack(result) : result, KEY);
      } catch (error) {
        problem = error;
        try { tx.abort(); }
        catch (abortError) { if (abortError.name !== 'InvalidStateError') throw abortError; }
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

async function access(factory, options) {
  const db = await open(factory);
  try {
    if (!db.objectStoreNames.contains(STORE)) throw new Unreadable();
    return await snapshot(db, options);
  } finally {
    db.close();
  }
}

// Optional acknowledgement cache for the hosted test journal. It shares
// the profile's database, but never changes a receipt, revision or backup.
// Always compare the entire reported transaction before trusting a hit.
export async function reportCache(keys, value) {
  const db = await open(globalThis.indexedDB);
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, value === undefined ? 'readonly' : 'readwrite');
      const store = tx.objectStore(STORE);
      const requests = keys.map(key => value === undefined ? store.get('report:' + key) : store.put(value, 'report:' + key));
      tx.oncomplete = () => resolve(requests.map(request => request.result));
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

// If neither store can take even the retry marker, only the window
// holding the original request can safely continue. Keep that claim
// for the life of the unsaved request, independently of short writes.
const memoryKey = DB_NAME + ':in-memory-payment';
const locks = () => trial?.failed && !trial.factory && globalThis.navigator?.locks;
let owner;
let writingReceipt = false;

if (trial?.session?.otherWindowsReady) {
  navigator.serviceWorker?.addEventListener('message', event => {
    if (event.data?.type !== 'payment-in-progress') return;
    event.ports[0]?.postMessage(event.data.drawer !== DB_NAME || (!writingReceipt && !owner));
  });
  // A second tab can be visible to the worker before it has opened
  // its checkout. Ask for any outstanding questions again now that
  // this window can answer them, including during a slow first load.
  navigator.serviceWorker?.ready.then(({ active }) => {
    active?.postMessage({ type: 'checkout-ready' });
  }).catch(() => { /* An unanswered check still blocks the other window. */ });
}

async function checkOwner() {
  if (owner || !trial?.failed) return;
  if (!locks()) {
    const check = trial.session?.otherWindowsReady;
    if (check && !await check(DB_NAME)) throw new UnsavedElsewhere();
    return;
  }
  await locks().request(memoryKey, { mode: 'shared', ifAvailable: true }, lock => {
    if (!lock) throw new UnsavedElsewhere();
  });
}

// The write lock (or the in-flight response above) stays in effect
// through creation of the longer-lived reservation.
function reserve(request) {
  if (owner) return;
  if (!locks()) {
    owner = { request };
    return;
  }
  return new Promise((resolve, reject) => {
    locks().request(memoryKey, () => new Promise(release => {
      owner = { request, release };
      resolve();
    })).catch(reject);
  });
}

function release(request) {
  if (owner && owner.request === request) {
    owner.release?.();
    owner = undefined;
  }
}

// Hold the write through creation or removal of the fallback, including
// asynchronous checksum work. Where Web Locks are unavailable, the
// readwrite transaction still checks ownership and revision on each claim.
async function exclusive(run) {
  if (!locks()) {
    await checkOwner();
    return run(false);
  }
  return locks().request(DB_NAME + ':write', async () => {
    await checkOwner();
    return run(true);
  });
}

// On returning to normal storage, retire the restriction before the next
// payment. A failed receipt and failed marker write can then safely fall
// back to Web Storage. An older window must not clear a newer retry.
async function restoreFallback(factory, state) {
  if (!databaseOnly.has(state) || trial.failed.restricted()) return;
  await access(factory, { release: state });
  databaseOnly.delete(state);
}

export async function openCheckout() {
  return exclusive(async () => {
    const factory = trial?.factory ?? globalThis.indexedDB;
    const opening = {};
    const state = await access(factory, { opening });
    if (!trial?.failed) return { state };
    try {
      if (state.entries.length && opening.marker === undefined && !databaseOnly.has(state) && trial.failed.restricted()) {
        return { state, readOnly: true };
      }
      const interrupted = await trial.failed.restore(state, opening.marker, databaseOnly.has(state));
      await restoreFallback(factory, state);
      if (opening.marker !== undefined && interrupted?.marker !== opening.marker) {
        // A previous client may already have saved these exact receipts.
        await access(factory, { settled: opening.marker });
        if (!interrupted && trial.failed.restricted()) return { state, readOnly: true };
      }
      return { state, interrupted };
    } catch { throw new Unresolved(); }
  });
}

async function remember(factory, before, request, locked) {
  return trial.failed.keep(before, request, async marker => {
    const claim = { before, marker };
    try {
      await access(factory, { claim });
      return marker;
    } catch (error) {
      if (error instanceof Outdated || error instanceof Unreadable) throw error;
      // An inaccessible database permits the secondary store only if no
      // other window could have committed while preparing this marker.
      return claim.local || (locked && !databaseOnly.has(before) ? trial.failed.publish(marker) : undefined);
    }
  });
}

// A retry claim can appear without advancing the receipt revision.
// The UI must see that claim before displaying a QR or exporting a draft.
export async function reviewData() {
  await checkOwner();
  return access(trial?.factory ?? globalThis.indexedDB, { review: true });
}

export async function localData(next, factory = trial?.factory ?? globalThis.indexedDB, restoredRevision = 0, receipt) {
  if (!next) return access(factory, {});
  return exclusive(async locked => {
    const retry = receipt?.request.marker;
    if (receipt) writingReceipt = true;
    try {
      if (receipt) await restoreFallback(factory, receipt.before);
      trial?.beforeWrite?.(next);
      const result = await access(factory, { next, restoredRevision, retry });
      if (retry) trial.failed.clear(retry);
      if (receipt) release(receipt.request);
      return result;
    } catch (error) {
      if (receipt && !retry && !(error instanceof Outdated || error instanceof Unreadable)) {
        receipt.request.marker = await remember(factory, receipt.before, receipt.request, locked);
        if (receipt.request.marker) release(receipt.request);
        else await reserve(receipt.request);
      }
      throw error;
    } finally {
      if (receipt) writingReceipt = false;
    }
  });
}
