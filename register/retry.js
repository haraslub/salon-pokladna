import { checksum } from './evidence.js';
import { validPeriod } from './period.js';

// Only after a failed IndexedDB commit. Save enough to rebuild the
// original request from the untouched draft or receipt. No new sale,
// item labels, identity, account details or automatic confirmation.
export function failedWrites(stage, change, storage = () => globalThis.localStorage, validAt = validPeriod) {
  const key = 'salon:' + stage + ':unsaved';
  const read = () => storage().getItem(key);
  function clear(marker) {
    try {
      if (marker && read() === marker) storage().removeItem(key);
    } catch { /* On reopening, compare against the committed receipts. */ }
  }

  async function keep(state, { action, next }) {
    try {
      const count = state.entries.length;
      const entries = next.entries.slice(count);
      const detail = { format: 1, register: state.register, generation: state.generation, revision: state.revision,
        count, at: entries[0].createdAt, action };
      const marker = JSON.stringify({ detail, check: await checksum(detail, entries) });
      const previous = read();
      if (previous && previous !== marker) {
        // Leave an earlier release's exact marker intact on a second
        // failed save. Its checksum covers the original, untagged detail.
        const { format, ...legacy } = detail;
        const old = JSON.stringify({ detail: legacy, check: await checksum(legacy, entries) });
        return previous === old && read() === previous ? previous : undefined;
      }
      storage().setItem(key, marker);
      return marker;
    } catch { /* Keep the retry on the open page if both stores fail. */ }
  }

  async function restore(state) {
    const marker = read();
    if (marker === null) return;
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
      clear(marker);
      return;
    }
    if (revision !== state.revision) throw new Error('Different draft');
    const next = change(state, action, at);
    if (next.entries.length !== end || check !== await checksum(detail, next.entries.slice(count))) {
      throw new Error('Different payment');
    }
    return { marker, action, next, page: 'result', params: { id: end } };
  }

  return { key, keep, restore, clear };
}
