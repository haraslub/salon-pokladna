import { stage } from './release.js';
import { trial } from './mode.js';
import { phoneHolds, restricted } from './holds.js';
import { validPeriod, validRegister } from './period.js';
import { checksum, validResult } from './evidence.js';
import { validSnapshot } from './schema.js';
import { samples, signedAmount } from './model.js';
import { cashAmount, MAX_RECEIPT, total } from './money.js';
import { box, button, h, heading, notice, text, title } from './ui.js';
import { icon } from './icons.js';

const prefix = 'salon:' + stage + ':';
const deviceKey = prefix + 'phone';
const profileKey = prefix + 'settings';
export const live = stage === 'live';
export const answers = new Map();
export let profile;
let token;
let fresh = false;
let holds;
let installPrompt;

window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
});
window.addEventListener('appinstalled', () => { installPrompt = null; });
export function installButton() {
  if (matchMedia('(display-mode: standalone)').matches) return null;
  const panel = box('stack');
  panel.append(button('Přidat na plochu', async () => {
    if (installPrompt) {
      const offer = installPrompt;
      installPrompt = null;
      try {
        await offer.prompt();
        if ((await offer.userChoice).outcome === 'accepted') {
          panel.replaceChildren(notice('Salon najdete na ploše.'));
          return;
        }
      } catch { /* Show the Chrome menu steps below. */ }
    }
    panel.replaceChildren(heading('Na ploše telefonu'),
      text('V Chromu klepněte nahoře na tři tečky. Pak na „Přidat na plochu“.'));
  }));
  return panel;
}

export function valid(state) {
  const { lines, method } = state.draft;
  if (lines.length > 100) return false;
  if (state.draft.startedAt !== undefined && !validPeriod(stage, state.draft.startedAt)) return false;
  if (state.cashRefund && (!live || !validPeriod(stage, state.cashRefund.startedAt))) return false;
  if (method === 'cash') {
    const amount = cashAmount(total(lines));
    if (!amount || amount > MAX_RECEIPT) return false;
  } else if (method !== null && (method !== 'qr' || !profile?.iban || total(lines) > 999_999_999)) return false;
  return state.register === profile?.register && state.generation === profile?.generation &&
    state.cashRounding === true && state.simulation === 'saved' && !state.checked && state.entries.every(entry =>
      entry.status === 'saved' && entry.createdAt === entry.savedAt &&
      ['cash', 'qr'].includes(entry.method) && validPeriod(stage, entry.createdAt));
}

export function init() {
  fresh = true;
  if (!profile?.catalogue) throw new Error('Online recovery required');
  return { ...samples(), ...profile.catalogue, register: profile.register, generation: profile.generation,
    cashRounding: true, revision: profile.revision, paymentChecks: [] };
}

function welcome() {
  const root = document.querySelector('main');
  return new Promise(resolve => {
    const next = button('Otevřít pokladnu', () => {
      next.disabled = true;
      next.textContent = 'Chvilku prosím…';
      navigator.storage?.persist?.().catch(() => {});
      resolve();
    }, 'primary');
    const step = (symbol, words) => box('intro-line', icon(symbol), words);
    root.replaceChildren(box('intro stack', box('flower', icon('lotus')), title('Vítejte v Salonu'),
      live ? text('Tento telefon bude vaše pokladna.', 'center') :
        notice('Zkouška s úřadem. Bez skutečných plateb.', 'attention'),
      next, box('sheet stack', step('jar', 'Vyberete položku.'), step('cash', 'Zvolíte platbu.'),
        step('check', 'Potvrdíte částku.'))));
    root.querySelector('h1').focus({ preventScroll: true });
  });
}

export async function post(url, body, timeout = 18000) {
  if (trial.session.locked() || !token) throw new Error('Locked');
  const response = await fetch(url, {
    method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'manual',
    signal: AbortSignal.timeout(timeout), headers: { 'Content-Type': 'application/json',
      'X-Salon': 'register-v1', 'X-Salon-Profile': 'operator', 'X-Salon-Device': token },
    body: JSON.stringify(body)
  });
  if (response.status === 401 || response.status === 403 || response.type === 'opaqueredirect') trial.session.lock();
  if (response.status === 423) trial.session.lock('phone');
  if (response.status === 412) trial.session.lock('register');
  return response;
}

const answerKey = id => prefix + profile.register + ':' + id;

// A hold received with a receipt must survive an offline restart just
// like one received during the pre-payment check.
function hold(condition, expires = profile.expires) {
  try {
    holds.record(profile, condition, expires);
    const cached = JSON.parse(localStorage.getItem(profileKey));
    if (cached?.register === profile.register && cached.generation === profile.generation) {
      localStorage.setItem(profileKey, JSON.stringify({ ...cached, condition: profile.condition, expires: profile.expires }));
    }
  } catch { trial.session.lock('storage'); }
}

// A lost settings acknowledgement must never leave the old QR destination
// available for offline payments. Only an online opening releases the hold.
export function changingSettings() {
  hold('closed');
  if (trial.session.locked()) throw new Error('Storage unavailable');
}

// Other tabs can stop checkout. Only a fresh full opening can release it.
export function adoptHold(key = holds.key) {
  if (key !== profileKey && key !== holds.key) return false;
  try {
    const saved = JSON.parse(localStorage.getItem(profileKey));
    if (saved?.settingsVersion > (profile?.settingsVersion ?? 0)) trial.session.lock('register');
    return holds.restore(profile);
  }
  catch { trial.session.lock('storage'); return false; }
}

export async function remember(entry, result) {
  if (!validResult(profile.register, entry.id, result)) throw new Error('Reply mismatch');
  if (answers.get(entry.id)?.status === 'accepted' && result.status !== 'accepted') return;
  profile.count = Math.max(profile.count, entry.id);
  if (result.status === 'review' || result.hold === 'certificate') {
    hold(result.status === 'review' ? 'review' : 'certificate');
  }
  // A cache miss triggers read-only reconciliation on the next opening.
  // Never infer acceptance from a downloaded file or a bank check.
  try {
    localStorage.setItem(prefix + 'last', String(profile.count));
    const check = await checksum(entry, result);
    if (answers.get(entry.id)?.status === 'accepted' && result.status !== 'accepted') return;
    localStorage.setItem(answerKey(entry.id), JSON.stringify({ check, result }));
  } catch { /* The phone outbox and the journal are authoritative. */ }
  answers.set(entry.id, result);
}

async function cached(entry, online) {
  let data;
  try {
    data = JSON.parse(localStorage.getItem(answerKey(entry.id)));
  } catch { return; }
  if (!validResult(profile.register, entry.id, data?.result)) return;
  if (online && entry.id > profile.count) throw new Error('Review previous journal');
  if (data.check === await checksum(entry, data.result)) return data.result;
  // Online, reconcile with the read-only history. Offline, do not sell
  // against a potentially divergent copy until it can be checked.
  if (!online) throw new Error('Receipt needs review');
}

// Another window may have resolved a rejection without changing the sale
// or its IndexedDB revision. Only adopt a verified, final acknowledgement
// for the identical local entry. Never write the event back to storage.
export async function adoptAcceptance(state, key) {
  const start = answerKey('');
  if (!key?.startsWith(start)) return false;
  const id = Number(key.slice(start.length));
  const entry = state.entries[id - 1];
  if (!entry || key !== answerKey(id) || answers.get(id)?.status === 'accepted') return false;
  const result = await cached(entry, false);
  if (result?.status !== 'accepted' || trial.session.locked()) return false;
  answers.set(id, result);
  profile.count = Math.max(profile.count, id);
  return true;
}

function checkProfile(next) {
  return next?.stage === stage && validRegister(stage, next.register) && next.seller?.name &&
    Number.isSafeInteger(next.generation) && Number.isSafeInteger(next.count) && next.count >= 0 &&
    Number.isSafeInteger(next.revision) && next.revision >= 0 &&
    Number.isSafeInteger(next.expires) &&
    ['ready', 'closed', 'period', 'certificate', 'connection', 'review'].includes(next.condition);
}

// A draft edit increments the phone revision even when it doesn't change
// the book. Never let a restored older copy undo a confirmed transfer.
export function catalogue({ items, favourites, nextItem }) {
  return { items, favourites, nextItem };
}

function checkBook(state, remote) {
  const checks = state.paymentChecks ?? [];
  if (state.revision < remote.revision || checks.length < (remote.checkCount ?? 0)) throw new Error('Older phone copy');
  if (!remote.catalogue) return; // Offline settings omit the catalogue and checks.
  if (remote.paymentChecks.length > checks.length ||
      remote.paymentChecks.some((check, i) => JSON.stringify(check) !== JSON.stringify(checks[i])) ||
      (state.revision === remote.revision && (remote.paymentChecks.length !== checks.length ||
        JSON.stringify(catalogue(state)) !== JSON.stringify(catalogue(remote.catalogue))))) {
    throw new Error('Different book');
  }
}

function cacheSettings({ catalogue, paymentChecks, ...small }) {
  const previous = JSON.parse(localStorage.getItem(profileKey));
  if ((previous?.settingsVersion ?? 0) > (small.settingsVersion ?? 0)) throw new Error('Older settings');
  localStorage.setItem(profileKey, JSON.stringify({ ...small, checkCount: paymentChecks.length }));
}

export function rememberBook(state) {
  if (profile.revision > state.revision) return;
  Object.assign(profile, { revision: state.revision, catalogue: catalogue(state), paymentChecks: state.paymentChecks ?? [] });
  // Only update book metadata. Another window may have received a newer
  // pause, expiry or renewal notice while this upload was in flight.
  try {
    holds.restore(profile);
    const cached = JSON.parse(localStorage.getItem(profileKey));
    if (cached?.register !== profile.register || cached.generation !== profile.generation ||
        cached.revision > profile.revision) return;
    localStorage.setItem(profileKey, JSON.stringify({ ...cached, revision: profile.revision,
      count: Math.max(cached.count, profile.count), checkCount: profile.paymentChecks.length }));
  } catch { trial.session.lock('storage'); }
}

class Disconnected extends Error {}

async function readOnly(url, body, timeout) {
  let response;
  try { response = await post(url, body, timeout); }
  catch { throw new Disconnected(); }
  if (response.status >= 500) throw new Disconnected();
  return response;
}

// Only a transport outage can use the existing time-limited offline
// permission. A server pause, changed pairing or invalid reply fails closed.
async function readStatus(path, timeout) {
  const start = profile;
  try {
    const response = await readOnly(path, { register: start.register }, timeout);
    if (!response.ok) throw new Error();
    const result = await response.json();
    const { register, generation, condition, expires, now } = result;
    if (register !== start.register || generation !== start.generation || result.settingsVersion !== start.settingsVersion ||
        !checkProfile({ ...start, condition, expires })) throw new Error();
    if (!Number.isSafeInteger(now) || Math.abs(Date.now() - now) > 120000) {
      trial.session.lock('clock');
      return false;
    }
    if (trial.session.locked()) return false;
    // A concurrent full refresh can supersede this request. A late
    // positive reply must never undo a pause or certificate warning.
    if (restricted(condition)) hold(condition, expires);
    return result;
  } catch (error) {
    if (!(error instanceof Disconnected) && !trial.session.locked()) trial.session.lock('register');
    return false;
  }
}

export const readiness = async () => Boolean(await readStatus('./api/readiness', 3000));
export const operationStatus = () => readStatus('./api/operations', 6000);

async function obtain(join, opening = false) {
  const response = await readOnly('./api/open', { join });
  if (response.status === 409) trial.session.lock('register');
  if (!response.ok) throw new Error('Register unavailable');
  const next = await response.json();
  if (!checkProfile(next) || !next.catalogue || !Array.isArray(next.paymentChecks)) throw new Error('Invalid settings');
  if (!Number.isSafeInteger(next.now) || Math.abs(Date.now() - next.now) > 120000) {
    trial.session.lock('clock');
    throw new Error('Clock');
  }
  if (profile && (next.register !== profile.register || next.generation !== profile.generation ||
      ((profile.iban !== next.iban || profile.settingsVersion !== next.settingsVersion) &&
        !(opening && next.managed && next.settingsVersion > (profile.settingsVersion ?? 0))))) {
    trial.session.lock('register');
    throw new Error('Changed register');
  }
  return next;
}

async function verifyAccepted(state, end) {
  for (let after = 0; after < end; after += 500) {
    const through = Math.min(end, after + 500);
    const reply = await readOnly('./api/confirmations', { register: profile.register, after, through });
    if (!reply.ok) throw new Error('Review previous journal');
    const rows = await reply.json();
    if (!Array.isArray(rows) || rows.length !== through - after) throw new Error('Incomplete confirmations');
    rows.forEach((row, i) => {
      const entry = state.entries[after + i];
      const result = answers.get(entry.id);
      if (row.sequence !== entry.id || row.at !== entry.createdAt || row.cents !== signedAmount(entry) ||
          row.pok !== result.pok || row.received !== result.received) throw new Error('Different confirmation');
    });
  }
}

async function reconcile(state, online) {
  const count = profile.count;
  const last = Number(localStorage.getItem(prefix + 'last'));
  if (online && count < last) throw new Error('Reconcile server before continuing');
  if (!fresh) checkBook(state, profile);
  // Even offline, never reuse a number known to exist on the server.
  if (!fresh && (state.entries.length < count || state.entries.length < last)) {
    throw new Error('Incomplete local record');
  }
  let after = 0;
  for (let start = 0; start < state.entries.length; start += 40) {
    const entries = state.entries.slice(start, start + 40);
    const batch = await Promise.all(entries.map(entry => cached(entry, online)));
    for (const [i, result] of batch.entries()) {
      if (!result) continue;
      const { id } = entries[i];
      answers.set(id, result);
      if (id === after + 1 && result.status === 'accepted') after++;
    }
  }
  if (!online) return;
  await verifyAccepted(state, after);
  // New or replaced phone, or a cache miss. This API never submits.
  while (after < count) {
    const response = await readOnly('./api/history', { register: profile.register, after });
    if (!response.ok) throw new Error('Unavailable');
    const page = await response.json();
    if (page.register !== profile.register || page.after !== after || page.count !== count ||
        !page.entries.length || page.results.length !== page.entries.length) throw new Error('Unexpected page');
    for (const entry of page.entries) {
      if (entry.id !== ++after) throw new Error('Receipt number mismatch');
      if (fresh) state.entries.push(entry);
      else if (JSON.stringify(entry) !== JSON.stringify(state.entries[entry.id - 1])) throw new Error('Different receipt');
    }
    for (const [i, entry] of page.entries.entries()) {
      const previous = answers.get(entry.id);
      if (previous?.status === 'accepted' && (page.results[i]?.pok !== previous.pok ||
          page.results[i]?.received !== previous.received)) throw new Error('Different confirmation');
    }
    await Promise.all(page.entries.map((entry, i) => remember(entry, page.results[i])));
  }
  localStorage.setItem(prefix + 'last', String(count));
}

export async function prepare(online) {
  document.body.classList.add('register', stage);
  let join = false;
  try {
    holds = phoneHolds(localStorage, prefix);
    token = localStorage.getItem(deviceKey);
    const cachedSettings = JSON.parse(localStorage.getItem(profileKey));
    if (!token || !checkProfile(cachedSettings)) {
      if (!online) return trial.session.lock('unavailable');
      await welcome();
      if (trial.session.locked()) return false;
      join = true;
      token = localStorage.getItem(deviceKey) ??
        [...crypto.getRandomValues(new Uint8Array(32))].map(n => n.toString(16).padStart(2, '0')).join('');
      localStorage.setItem(deviceKey, token);
    }
    if (!/^[a-f0-9]{64}$/.test(token) || localStorage.getItem(deviceKey) !== token) throw new Error();
    profile = cachedSettings;
    if (profile) holds.restore(profile);
  } catch { return trial.session.lock('storage'); }
  try {
    if (online) {
      const observed = holds.observe(profile);
      const next = await obtain(join, true);
      if (profile && next.revision < profile.revision) throw new Error('Older server copy');
      profile = next;
      // Remember a pause even if fetching the paged history later fails.
      holds.apply(profile, observed);
      cacheSettings(profile);
    }
    if (!checkProfile(profile) || trial.session.locked()) return false;
    const { localData } = await import('./storage.js');
    const state = await localData();
    await reconcile(state, online);
    if (fresh) {
      state.paymentChecks = profile.paymentChecks;
      if (!validSnapshot(state) || !valid(state)) throw new Error('Invalid history');
      await localData(state);
      fresh = false;
    }
    return true;
  } catch (error) {
    if (!trial.session.locked()) {
      const storage = error?.name === 'QuotaExceededError' || error?.name === 'SecurityError';
      trial.session.lock(storage ? 'storage' : !online || error instanceof Disconnected ? 'unavailable' : 'register');
    }
    return false;
  }
}

export async function refresh(online) {
  if (!online || !profile || trial.session.locked()) return;
  let observed;
  try { observed = holds.observe(profile); } catch { return trial.session.lock('storage'); }
  const { count, revision } = profile;
  let next;
  try {
    next = await obtain(false);
  } catch (error) {
    // Only a connection failure can retain the verified local session.
    if (!(error instanceof Disconnected) && !trial.session.locked()) trial.session.lock('register');
    return;
  }
  if (trial.session.locked()) return;
  // A slow snapshot can be behind a just-finished catalogue upload.
  // Its stop still applies independently of the book revision.
  if (restricted(next.condition)) hold(next.condition, next.expires);
  if (next.renewal === 'review') profile.renewal = 'review';
  if (next.count < count || next.revision < revision) return trial.session.lock('register');
  if (next.count > count || next.revision > revision || !profile.catalogue) {
    // A reply may have been lost, or another window may have saved the
    // next receipt. Compare against the latest committed phone data.
    let state;
    try {
      const { localData } = await import('./storage.js');
      state = await localData();
    } catch { return trial.session.lock('storage'); }
    if (state.entries.length < next.count) return trial.session.lock('register');
    try { checkBook(state, next); }
    catch { return trial.session.lock('register'); }
  }
  if (next.count < profile.count || next.revision < profile.revision) return;
  try {
    if (!restricted(next.condition)) holds.apply(next, observed);
    profile = next;
    cacheSettings(next);
  } catch { trial.session.lock('storage'); }
}
