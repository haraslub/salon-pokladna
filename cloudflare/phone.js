// Hosted clients only. Access handles Google sign-in outside the application.
// The cached shell must check the service before opening a local register.
import { icon } from './icons.js';
import { box, button, h, notice, reviewed, text, title } from './ui.js';
import { clock, day } from './money.js';
import { change } from './model.js';
import { failedWrites } from './retry.js';
import { post, trial } from './mode.js';


const key = trial.salon ? 'salon-' + trial.stage + '-offline' : 'salon-trial-offline';
const pending = 'signout';
const tabKey = trial.salon ? key + '-signout' : 'salon-trial-signout';
let active;
let checking;
let prompt;
let timer;
let signingOut = false;
let tabs;

function usable(value) {
  return (!trial.salon || (value?.profile === 'operator' && value.stage === trial.stage)) &&
    ['operator', 'helper'].includes(value?.profile) && Number.isSafeInteger(value.expiresAt) &&
    value.expiresAt > Date.now() && value.expiresAt <= Date.now() + 86400000;
}

function offline() {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

// The worker can see suspended checkout windows that cannot reply to a
// broadcast. Exchange only a local drawer key and an availability bit.
async function otherWindowsReady(drawer) {
  if (!navigator.serviceWorker) return false;
  const { port1, port2 } = new MessageChannel();
  return new Promise(resolve => {
    const timer = setTimeout(() => finish(false), 4000);
    function finish(ok) {
      clearTimeout(timer);
      port1.close();
      resolve(ok);
    }
    port1.onmessage = event => finish(event.data === true);
    navigator.serviceWorker.ready.then(({ active }) => {
      active.postMessage({ type: 'check-windows', drawer }, [port2]);
    }).catch(() => finish(false));
  });
}

function remember(value) {
  try {
    if (value) localStorage.setItem(key, JSON.stringify(value));
    else localStorage.removeItem(key);
  } catch {
    // A phone with no space may still have the same valid, shorter
    // session. Deleting it would lock the window holding an unsaved
    // payment. Never retain a different profile or extend its deadline.
    const saved = offline();
    if (value && usable(saved) && saved.profile === value.profile && saved.expiresAt <= value.expiresAt) return;
    try { localStorage.removeItem(key); } catch { /* Online only. */ }
  }
}

function readiness() {
  const saved = offline();
  const ready = usable(saved) && saved.profile === active.profile;
  const when = ready && (day(saved.expiresAt) === day(Date.now()) ? 'dnes' : 'zítra');
  const message = ready ? notice('Bez internetu otevřete Salon ' + when + ' do ' + clock(saved.expiresAt) + '.') :
    notice('Pro otevření Salonu teď potřebujete připojení.', 'attention');
  message.dataset.sessionTime = '';
  return message;
}

function refreshReadiness() {
  const message = document.querySelector('[data-session-time]');
  if (!message) return;
  const updated = readiness();
  if (updated.textContent !== message.textContent) message.replaceWith(updated);
}

function showLock(message, label, onClick, hint = 'Prodeje se nesmažou.') {
  clearTimeout(timer);
  if (!prompt) {
    // The dialog always returns through a fresh navigation. Keep an old
    // receipt or report and its background actions out of reach until then.
    for (const element of document.body.children) element.hidden = true;
    prompt = h('dialog', { class: 'session', 'aria-labelledby': 'auth-heading', 'aria-describedby': 'auth-info auth-hint' });
    prompt.oncancel = event => event.preventDefault();
    prompt.onkeydown = event => { if (event.repeat && event.key === 'Enter') event.preventDefault(); };
    document.body.append(prompt);
  }
  const action = label && button(label, onClick, 'primary');
  prompt.replaceChildren(box('stack',
    h('h2', { id: 'auth-heading', class: 'logo' }, icon('lotus'), trial.label ?? 'Zkouška EET'),
    h('p', { id: 'auth-info', role: 'status' }, message), action, h('p', { id: 'auth-hint', class: 'hint' }, hint)));
  if (!prompt.open) prompt.showModal();
  prompt.scrollTop = 0;
  action?.focus({ preventScroll: true });
}

async function signIn() {
  // Keep the Czech recovery screen if connectivity was lost after logout.
  // A browser's offline hint alone is not proof the service is unreachable.
  if (!navigator.onLine) {
    try { await request('./session'); }
    catch { return showLock('Připojte se k internetu.', 'Přihlásit přes Google', signIn); }
  }
  location.replace('./signin');
}

function lock(reason = 'signin') {
  if (prompt) return;
  if (reason === 'unsaved') {
    return showLock('V jiném okně se nepodařilo uložit záznam.', 'Načíst poslední stav', () => location.reload(),
      'Peníze znovu nevybírejte ani nevracejte.');
  }
  if (reason === 'otherWindow') {
    return showLock('V jiném okně může být rozdělaná platba.', 'Načíst poslední stav', () => location.reload(),
      'Vraťte se k původnímu prodeji. Peníze znovu nevybírejte ani nevracejte.');
  }
  if (reason === 'phone' || reason === 'storage' || reason === 'register' || reason === 'clock') {
    remember(null);
    const reasonText = {
      phone: 'Salon je nastavený pro jiný telefon.',
      storage: 'Uložené prodeje nejdou otevřít.',
      register: 'Pokladna potřebuje kontrolu.',
      clock: 'Zapněte v telefonu automatický čas.'
    };
    const hint = reason === 'register' ? 'Prodej neopakujte. Zavolejte podpoře. Žádné prodeje nemažte.' :
      'Zavolejte podpoře. Žádné prodeje nemažte.';
    return showLock(reasonText[reason], 'Zkusit znovu', () => location.reload(), hint);
  }
  if (reason === 'unavailable') {
    return showLock('Připojte se k internetu.', 'Zkusit znovu', () => location.reload());
  }
  if (!active || offline()?.profile === active.profile) remember(null);
  showLock('Vyberte svůj účet Google.', 'Přihlásit znovu', signIn);
}

function signOutButton(go) {
  return button([icon('logout'), 'Odhlásit se'], () => go('signout'), trial.cashier ? '' : 'plain', { id: 'signout' });
}

function confirmSignOut({ go, dirty }) {
  return [
    title('Odhlásit se?'),
    dirty ? notice('Neuložené změny se ztratí.', 'attention') :
      text('Prodeje zůstanou v telefonu, i ten rozdělaný.'),
    text('Odhlásíte se i z dalších aplikací tohoto týmu Cloudflare. Účet Google zůstane přihlášený.'),
    reviewed('Ano, odhlásit se', signOut),
    reviewed('Zůstat v Salonu', () => go('practice', {}, 'signout'), '')
  ];
}

function request(path) {
  return fetch(path, {
    cache: 'no-store', credentials: 'same-origin', redirect: 'manual', signal: AbortSignal.timeout(5000)
  });
}

function retrySignOut() {
  showLock('Salon je zamčený.', 'Dokončit odhlášení', signOut, 'Ověřte připojení k internetu.');
}

function signedOut() {
  try { sessionStorage.removeItem(tabKey); } catch { /* No tab storage. */ }
  showLock('Odhlášeno.', 'Přihlásit přes Google', signIn);
}

// Some browsers allow an online session but refuse localStorage writes.
// In that case retain the lock across a tab reload and alert other open tabs.
function markTab() {
  try { sessionStorage.setItem(tabKey, pending); } catch { /* In-memory lock only. */ }
}

function unfinished() {
  if (offline() === pending) return true;
  try { return sessionStorage.getItem(tabKey) === pending; } catch { return false; }
}

try {
  tabs = new BroadcastChannel(key);
  tabs.onmessage = ({ data }) => {
    if (data === pending) {
      markTab();
      retrySignOut();
    } else if (data === 'closed') signedOut();
  };
} catch { /* Storage events remain available in most browsers. */ }

async function revoke() {
  const result = await request('/cdn-cgi/access/logout');
  if (!result.ok && result.type !== 'opaqueredirect') return false;
  // Access can return HTML. Check the protected endpoint separately
  // without following its redirect into a new Google sign-in.
  const session = await request('./session');
  return [401, 403].includes(session.status) || session.type === 'opaqueredirect';
}

async function signOut() {
  if (signingOut) return;
  signingOut = true;
  // Replace offline access before any network I/O. A closed tab or a
  // dropped connection must not silently reopen a still-valid session.
  remember(pending);
  showLock('Odhlašuji…');
  if (offline() !== pending) {
    markTab();
    tabs?.postMessage(pending);
  }
  // A second tap must not start another Google sign-in.
  const guard = new Promise(resolve => setTimeout(resolve, 400));
  const closed = await revoke().catch(() => false);
  await guard;
  signingOut = false;
  if (!closed) return retrySignOut();
  if (offline() === pending) remember(null);
  else tabs?.postMessage('closed');
  signedOut();
}

function locked() {
  if (!prompt && unfinished()) retrySignOut();
  if (!prompt && trial.salon && active && !usable(active)) lock();
  return Boolean(prompt);
}

async function openSession() {
  let current;
  let response;
  try {
    response = await request('./session');
  } catch { /* The phone may be offline. */ }
  if (locked()) return;
  if (!response || response.status >= 500) {
    // This local marker contains no Google identity or credential. It
    // cannot authorise API calls. Only a previously opened phone can
    // resume offline, for the remaining lifetime of its Access session.
    current = active ?? offline();
    if (!usable(current)) return lock('unavailable');
  } else {
    if (response.status !== 200 || !response.headers.get('content-type')?.includes('application/json')) return lock();
    current = await response.json().catch(() => null);
    if (locked()) return;
    if (!usable(current)) return lock();
    if (active && current.profile !== active.profile) return lock();
    const { profile, expiresAt } = current;
    if (!trial.salon || active) remember({ profile, expiresAt, ...(trial.salon && { stage: trial.stage }) });
  }
  clearTimeout(timer);
  timer = setTimeout(check, Math.max(1, current.expiresAt - Date.now()));
  const first = !active;
  active = current;
  if (first) {
    trial.session = { profile: active.profile, readiness, lock, locked, signOutButton, otherWindowsReady,
      get helpAvailable() { return active.helpAvailable === true; } };
    trial.enableCashier?.(trial);
    // The two hosted trial layouts use the same local drawer. Switching
    // layouts cannot be an instruction to offer a payment a second time.
    if (!trial.salon && ['operator', 'cashier'].includes(active.profile)) {
      trial.failed = failedWrites(trial.dbName + '-' + active.profile, change, undefined,
        (_, at) => Number.isSafeInteger(at) && at > 0, { allowRestricted: !trial.cashier });
    }
    trial.screens.signout = confirmSignOut;
    if (active.profile === 'helper') {
      const { lookup } = await import('./lookup.js');
      trial.screens.lookup = ctx => lookup(ctx, post);
    }
    if (trial.salon && !await trial.prepare(response?.status === 200)) return;
    if (trial.salon && response?.status === 200 && !locked()) {
      remember({ profile: active.profile, expiresAt: active.expiresAt, stage: trial.stage });
    }
    if (!locked()) await import('./app.js');
  } else {
    refreshReadiness();
    if (trial.salon) await trial.refresh(response?.status === 200);
  }
}

function check() {
  if (!locked() && !checking) {
    checking = openSession().catch(() => lock('unavailable')).finally(() => { checking = null; });
  }
}

window.addEventListener('online', check);
window.addEventListener('pageshow', event => { if (event.persisted) check(); });
window.addEventListener('storage', event => {
  if (trial.failed && event.key === trial.failed.key && event.newValue) return lock('unsaved');
  if (event.key !== key && event.key !== null) return;
  if (event.newValue === JSON.stringify(pending)) return retrySignOut();
  if (event.oldValue === JSON.stringify(pending) && event.newValue === null) return signedOut();
  // A second tab can sign in as the other person or lose its session.
  // Lock the first tab without invalidating the newly verified profile.
  if (!active || prompt) return;
  const saved = offline();
  if (!usable(saved) || saved.profile !== active.profile) lock();
  else refreshReadiness();
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
check();
