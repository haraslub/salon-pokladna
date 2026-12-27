import { checksum } from './evidence.js';
import { validPeriod } from './period.js';

// Only after a failed IndexedDB commit. Save enough to rebuild the
// original request from the untouched draft or receipt. No new sale,
// item labels, identity, account details or automatic confirmation.
export function failedWrites(stage, change, storage = () => globalThis.localStorage, validAt = validPeriod,
    { allowRestricted = false } = {}) {
  const key = 'salon:' + stage + ':unsaved';
  let settled;
  function read() {
    try {
      const local = storage().getItem(key);
      return local === settled ? null : local;
    } catch (error) {
      // An inaccessible legacy store is different from an empty one.
      if (allowRestricted && error.name === 'SecurityError') return undefined;
      throw error;
    }
  }
  function restricted() { return read() === undefined; }
  function evidence(state, durable, databaseOnly) {
    const local = read();
    if (local === undefined && durable === undefined && !databaseOnly &&
        (state?.draft.method || state?.cashRefund || state?.entries.length)) {
      throw new Error('Payment history unavailable');
    }
    if (durable !== undefined && typeof durable !== 'string') throw new Error('Different payment');
    return [...new Set([local, durable].filter(value => value != null))];
  }
  function current(durable, state, databaseOnly) {
    const records = evidence(state, durable, databaseOnly);
    if (records.length > 1) throw new Error('Different payment');
    return records[0] ?? null;
  }
  function clear(marker) {
    try {
      if (marker && read() === marker) {
        // A read-only legacy store must not freeze the next sale. We
        // verified this exact marker here. Reopen verifies it afresh.
        settled = marker;
        storage().removeItem(key);
      }
    } catch { /* On reopening, compare against the committed receipts. */ }
  }

  function publish(marker) {
    try {
      const previous = read();
      if (previous !== null && previous !== marker) return;
      storage().setItem(key, marker);
      return marker;
    } catch { /* IndexedDB may still be available. */ }
  }

  async function keep(state, { action, next }, persist = publish) {
    let marker;
    try {
      const count = state.entries.length;
      const entries = next.entries.slice(count);
      const detail = { format: 1, register: state.register, generation: state.generation, revision: state.revision,
        count, at: entries[0].createdAt, action };
      marker = JSON.stringify({ detail, check: await checksum(detail, entries) });
      const previous = read();
      if (previous && previous !== marker) {
        // Leave an earlier release's exact marker intact on a second
        // failed save. Its checksum covers the original, untagged detail.
        const { format, ...legacy } = detail;
        const old = JSON.stringify({ detail: legacy, check: await checksum(legacy, entries) });
        return previous === old && read() === previous ? previous : undefined;
      }
    } catch { return; }
    // The caller must be able to distinguish a newer revision from
    // unavailable storage. Never turn a conflict into an in-memory retry.
    return persist(marker);
  }

  async function verify(state, marker) {
    const { detail, check } = JSON.parse(marker);
    const { register, generation, revision, count, at, action } = detail;
    if (detail.format !== undefined && detail.format !== 1) throw new Error('Review required');
    if (register !== state.register || generation !== state.generation ||
        !Number.isSafeInteger(count) || count < 0 || count > state.entries.length || !validAt(stage, at) ||
        !['confirm', 'reverse', 'correctPrice', 'refund'].includes(action.type)) throw new Error('Review required');

    // The browser may have closed after a successful retry but before
    // removal of the marker. Only identical saved rows settle that case.
    const end = count + (action.type === 'correctPrice' ? 2 : 1);
    if (state.entries.length > count) {
      if (check !== await checksum(detail, state.entries.slice(count, end))) throw new Error('Different receipt');
      return;
    }
    if (revision !== state.revision) throw new Error('Different draft');
    const next = change(state, action, at);
    if (next.entries.length !== end || check !== await checksum(detail, next.entries.slice(count))) {
      throw new Error('Different payment');
    }
    return { marker, action, next, page: 'result', params: { id: end } };
  }

  async function restore(state, durable, databaseOnly = false) {
    // Permission changes can leave an older local marker behind a
    // successful database-only retry. Verify each against its own rows
    // before comparing still-outstanding payments. Never guess a winner.
    const markers = evidence(state, durable, databaseOnly);
    const requests = [];
    for (const marker of markers) {
      const request = await verify(state, marker);
      if (request) requests.push(request);
    }
    if (requests.length > 1) throw new Error('Different payment');
    for (const marker of markers) if (marker !== requests[0]?.marker) clear(marker);
    return requests[0];
  }

  return { key, keep, restore, clear, current, publish, restricted };
}
