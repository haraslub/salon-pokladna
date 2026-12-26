import { archive, emptyPhone } from '../app/archive.js';
import { samples } from '../app/model.js';

// IndexedDB is the durable retry source. Reopening or reconnecting also
// covers a phone that went to sleep before its last upload completed.
export function automaticCopies(trial, incident, send = fetch) {
  let latest, timer, busy = false, delay = 5000, failed = false;
  function schedule(ms = 0) {
    clearTimeout(timer);
    if (latest && !busy && !trial.session.locked()) timer = setTimeout(upload, ms);
  }
  async function upload() {
    if (busy || !latest || trial.session.locked()) return;
    busy = true;
    const state = latest;
    try {
      // An interrupted payment belongs on its original device. Restoring
      // an old basket must never invite collecting the same money twice.
      const body = archive({ ...state, draft: samples().draft }, trial);
      const reply = await send('./api/phone-backup', {
        method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
        signal: AbortSignal.timeout(20000), body,
        headers: { 'Content-Type': 'application/json', 'X-Salon': 'playground-v1',
          'X-Salon-Profile': trial.session.profile }
      });
      const result = reply.ok && await reply.json();
      if (result?.revision !== state.revision || result.register !== state.register) throw new Error();
      if (latest === state) latest = null;
      if (failed) incident('copySaved');
      failed = false;
      delay = 5000;
    } catch {
      if (!failed) incident('copyFailed');
      failed = true;
    } finally {
      busy = false;
      schedule(failed && latest === state ? delay : 0);
      if (failed) delay = Math.min(delay * 2, 300000);
    }
  }
  const retry = () => schedule();
  window.addEventListener('online', retry);
  window.addEventListener('pageshow', retry);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) retry(); });
  let first = true;
  return state => {
    // No sample downloads after a browser reset. Skip basket taps, but
    // catch up with the last completed sale on startup even mid-basket.
    const opening = first;
    first = false;
    if (!state.revision || (state.draft.lines.length && !opening) ||
        (!state.entries.length && emptyPhone({ ...state, draft: samples().draft }))) return;
    latest = state;
    schedule();
  };
}
