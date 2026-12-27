// Served as /mode.js exclusively by the dedicated developer build.
// IndexedDB receipts are the phone's outbox. Sending follows the commit.
// Replaying a receipt after a browser restart asks for the same server row.
import { contact } from './assistance.js';
import { guide } from './guide.js';
import { prepareQr, qrAccount, qrDisplayed, qrOption, qrPreview } from './qr.js';
import { awaitingTransfers, checkTransfer, paymentStatus, transferList } from './checks.js';
import { help, trace } from './help.js';
import { InputError, MAX_RECEIPT, day, total } from './money.js';
import { signedAmount } from './model.js';
import { box, button, span, text } from './ui.js';

const answers = new Map();
let current;
let running = false;
let again = false;
let wake;
let loaded = false;
const limit = 48 * 3600000;
const key = (register, id) => 'eet-test-ok:' + register + ':' + id;

function init(state) {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  const digits = [...bytes].map(value => value.toString(16).padStart(2, '0')).join('').toUpperCase();
  return { ...state, register: 'PG-' + digits };
}

function valid(state) {
  if (!/^PG-[A-F0-9]{12}$/.test(state.register) || state.simulation !== 'saved') return false;
  if (state.checked !== undefined && (!Array.isArray(state.checked) || state.checked.length > state.entries.length ||
      !state.checked.every(codes => Array.isArray(codes) && codes.every(Number.isSafeInteger)))) return false;
  return state.entries.every(entry => entry.status === 'saved' && entry.savedAt === entry.createdAt);
}

function transaction(entry, register = current.register) {
  return {
    register, sequence: entry.id, at: entry.createdAt, cents: signedAmount(entry),
    kind: entry.corrects ? 'corrected' : entry.type, parent: entry.refunds ?? entry.corrects ?? null
  };
}

function description(id) {
  const result = answers.get(id);
  const entry = current?.entries[id - 1];
  if (result?.status === 'accepted') {
    return result.warnings.length ? ['Test EET přijat s upozorněním', 'attention'] : ['Test EET potvrzen', 'positive'];
  }
  if (result?.status === 'rejected') return ['Test EET se nezdařil. Požádejte o pomoc.', 'danger'];
  if (entry && Date.now() >= entry.createdAt + limit) return ['Test EET čeká přes 48 hodin. Požádejte o pomoc.', 'danger'];
  if (result?.status === 'blocked') return ['Čeká na původní záznam', 'attention'];
  if (result?.status === 'signin') return ['Pro odeslání se znovu přihlaste.', 'attention'];
  if (result?.status === 'sending') return ['Odesílám do testu EET…', 'resumed'];
  return ['Test EET čeká. Prodej nezadávejte znovu.', 'attention'];
}

function updateStatus(node) {
  const id = Number(node.dataset.reportId);
  const [message, style] = description(id);
  node.hidden = node.hasAttribute('data-alerts-only') && style === 'positive';
  if (node.textContent !== message) node.textContent = message;
  node.className = 'notice ' + style;
}

function status(id, { alertsOnly = false } = {}) {
  const node = span('');
  if (alertsOnly) node.dataset.alertsOnly = '';
  node.dataset.reportId = id;
  updateStatus(node);
  return node;
}

function updateSummary(node) {
  if (!current) return;
  const date = node.dataset.reportDay;
  const entries = date ? current.entries.filter(e => day(e.savedAt) === date) : current.entries;
  const waiting = entries.filter(e => answers.get(e.id)?.status !== 'accepted');
  const attention = entries.some(e => answers.get(e.id)?.warnings?.length ||
    answers.get(e.id)?.status === 'rejected' ||
    (answers.get(e.id)?.status !== 'accepted' && Date.now() >= e.createdAt + limit));
  const message = attention ? 'Test EET potřebuje kontrolu.' :
    waiting.length ? 'Čeká na test EET · ' + waiting.length : 'Test EET potvrzen u všech záznamů.';
  node.hidden = !entries.length || (node.dataset.reportSummary === 'home' && !waiting.length && !attention);
  if (node.textContent !== message) node.textContent = message;
  node.className = 'notice ' + (waiting.length || attention ? 'attention' : 'positive');
}

function summary(home = false, date) {
  const node = box('');
  if (date) node.dataset.reportDay = date;
  node.dataset.reportSummary = home ? 'home' : 'all';
  node.setAttribute('role', 'status');
  updateSummary(node);
  return node;
}

function refresh() {
  document.querySelectorAll('[data-reconnect]').forEach(updateReconnect);
  document.querySelectorAll('[data-report-id]').forEach(updateStatus);
  document.querySelectorAll('[data-report-summary]').forEach(updateSummary);
}

// A small per-receipt cache saves an extra round trip on reopening. Failure
// to cache is safe because the next lookup is idempotent on the server.
async function remember(entry, result) {
  trace(result.warnings?.length ? 'warning' : result.status);
  answers.set(entry.id, result);
  if (result.status !== 'accepted') return;
  const id = key(current.register, entry.id);
  const saved = JSON.stringify(transaction(entry)) + '|' + result.warnings.join(',');
  // Keep the synchronous hint for offline starts and older builds.
  // Web Storage can reach another process after the Web Lock changes
  // hands. Commit the acknowledgement in the shared phone database
  // before releasing that lock, even when the synchronous write worked.
  try { localStorage.setItem(id, saved); }
  catch { /* The phone database is independent of Web Storage. */ }
  try { await (await import('./storage.js')).reportCache([id], saved); }
  catch { /* The journal remains authoritative on a retry. */ }
}

function cached(entry, saved) {
  if (typeof saved !== 'string') return;
  const [data, codes, extra] = saved.split('|');
  if (data !== JSON.stringify(transaction(entry)) || extra !== undefined ||
      typeof codes !== 'string' || (codes && !/^-?\d+(,-?\d+)*$/.test(codes))) return;
  const warnings = codes ? codes.split(',').map(Number) : [];
  if (warnings.every(Number.isSafeInteger)) answers.set(entry.id, { status: 'accepted', warnings });
}

function restore(entry) {
  const checked = current.checked?.[entry.id - 1];
  if (checked) {
    answers.set(entry.id, { status: 'accepted', warnings: checked });
    return;
  }
  try { cached(entry, localStorage.getItem(key(current.register, entry.id))); }
  catch { /* Also try the phone's database before resending. */ }
}

async function restoreReports({ register, entries }) {
  const missing = entries.filter(pending);
  if (!missing.length) return;
  try {
    const { reportCache } = await import('./storage.js');
    const values = await reportCache(missing.map(entry => key(register, entry.id)));
    if (current.register === register) missing.forEach((entry, i) => cached(entry, values[i]));
  } catch { /* Reconcile any missing evidence with the journal. */ }
}

export async function post(url, data) {
  const headers = { 'Content-Type': 'application/json', 'X-Salon': 'playground-v1' };
  if (trial.session) {
    if (trial.session.locked()) return new Response(null, { status: 401 });
    headers['X-Salon-Profile'] = trial.session.profile;
  }
  const response = await fetch(url, {
    method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'manual',
    signal: AbortSignal.timeout(14000),
    headers, body: JSON.stringify(data)
  });
  if (response.status === 401 || response.status === 403 || response.type === 'opaqueredirect') {
    trial.session?.lock();
  }
  return response;
}

async function send(entry) {
  trace('sending');
  answers.set(entry.id, { status: 'sending' });
  refresh();
  try {
    const tx = transaction(entry);
    const next = current.entries[entry.id];
    const pair = entry.type === 'reverse' && next?.corrects === entry.refunds && next.createdAt === tx.at;
    const response = await post('./api/report', pair ? [tx, transaction(next)] : tx);
    if (response.status === 401 || response.status === 403 || response.type === 'opaqueredirect') {
      remember(entry, { status: 'signin' });
      return;
    }
    if (response.status === 425) {
      remember(entry, { status: 'blocked' });
      return;
    }
    if (response.status === 409 || response.status === 422) {
      remember(entry, { status: 'rejected' });
      return;
    }
    if (!response.ok) throw new Error();
    const result = await response.json();
    if (result.register !== tx.register || result.sequence !== tx.sequence ||
        !Array.isArray(result.warnings) || !['blocked', 'waiting', 'sending', 'accepted', 'rejected', 'retry'].includes(result.status)) {
      throw new Error();
    }
    await remember(entry, result);
  } catch {
    remember(entry, { status: 'retry' });
  } finally { refresh(); }
}

function pending(entry) {
  return !['accepted', 'rejected', 'signin'].includes(answers.get(entry.id)?.status);
}

// A reopened phone and a still-open tab share one journal. Read the
// acknowledgement *after* obtaining the turn to send, including when
// localStorage was blocked in the other window. This lock never delays
// saving a receipt. A lost reply still needs an idempotent journal retry.
async function drain(snapshot) {
  const active = () => current.register === snapshot.register && !trial.session?.locked();
  if (!active()) return;
  snapshot.entries.filter(pending).forEach(restore);
  await restoreReports(snapshot);
  for (const entry of snapshot.entries.filter(pending)) {
    if (!active()) break;
    // A VPN or private network can reach our server while the browser's
    // generic Internet hint says offline. Always try the actual service.
    await send(entry);
    if (answers.get(entry.id)?.status === 'signin') break;
  }
}

async function flush() {
  if (!current || trial.session?.locked()) return;
  if (running) { again = true; return; }
  clearTimeout(wake);
  running = true;
  try {
    const snapshot = current;
    if (!snapshot.entries.some(pending)) return;
    if (navigator.locks) {
      await navigator.locks.request('salon:reports:' + snapshot.register, () => drain(snapshot));
    } else await drain(snapshot);
  } finally {
    running = false;
    refresh();
    if (again) {
      again = false;
      wake = setTimeout(flush, 0);
    } else if (current.entries.some(pending)) {
      wake = setTimeout(flush, 10000);
    }
  }
}

function sync(state) {
  const changed = current?.register !== state.register;
  current = state;
  if (changed) {
    answers.clear();
    state.entries.forEach(restore);
  }
  if (!loaded) {
    loaded = true;
    window.addEventListener('online', flush);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) flush(); });
  }
  flush();
}

function checkNewEntries(before, after) {
  // Stop before showing a payment request that cannot be recorded.
  if (after.draft.method && total(after.draft.lines) > MAX_RECEIPT) {
    throw new InputError('Částka je pro test příliš vysoká. Upravte prodej.');
  }
  for (const entry of after.entries.slice(before.entries.length)) {
    if (Math.abs(signedAmount(entry)) > MAX_RECEIPT) {
      throw new InputError('Částka je pro test příliš vysoká. Upravte prodej.');
    }
  }
}

function allAccepted(state) {
  return state.entries.every(entry => answers.get(entry.id)?.status === 'accepted');
}

// A backup cannot grant itself an acknowledgement. Verify small batches
// against the same journal before allowing any local write. An empty
// archive gets a fresh test register, since it has no earlier sale links.
async function checkBackup(copy) {
  if (!copy.entries.length) {
    copy.register = init({}).register;
    return;
  }
  const checked = [];
  for (let offset = 0; offset < copy.entries.length; offset += 5) {
    const records = copy.entries.slice(offset, offset + 5).map(entry => transaction(entry, copy.register));
    const reply = await post('./api/restore-check', { count: copy.entries.length, records });
    if (!reply.ok) throw new Error();
    const result = await reply.json();
    if (result.register !== copy.register || result.start !== offset + 1 ||
        !Array.isArray(result.warnings) || result.warnings.length !== records.length ||
        !result.warnings.every(codes => Array.isArray(codes) && codes.every(Number.isSafeInteger))) throw new Error();
    checked.push(...result.warnings);
  }
  copy.checked = checked;
}

function updateReconnect(node) {
  const auth = [...answers.values()].some(reply => reply.status === 'signin');
  const retry = current?.entries.some(entry => ['retry', 'waiting'].includes(answers.get(entry.id)?.status));
  node.hidden = !auth && !retry;
  const label = auth ? 'Přihlásit znovu' : 'Zkusit spojení znovu';
  if (node.textContent !== label) node.textContent = label;
  node.onclick = auth ? () => location.assign('./signin') : flush;
}

function reconnect() {
  const control = button('', null);
  control.dataset.reconnect = '';
  updateReconnect(control);
  return control;
}

function tools({ go }) {
  return [
    text('Jen ukázkové prodeje. Částka, čas a čísla záznamu jdou do testu Finanční správy.'),
    trial.session?.profile !== 'helper' && [
      button('Účet pro QR platby', () => go('qrAccount')),
      !trial.supportPhone && button('Telefon na podporu', () => go('contact'))
    ]
  ];
}

export const trial = {
  dbName: 'salon-eet-playground-v1',
  init, valid, sync, status, summary, tools, reconnect, trace, checkNewEntries, allAccepted, checkBackup,
  prepareQr, qrDisplayed, qrOption, awaitingTransfers, paymentStatus, reportLabel: id => description(id)[0],
  screens: { guide, contact, qrAccount, qrPreview, transferList, checkTransfer,
    help: ctx => help(ctx, !trial.session || trial.session.helpAvailable ? post : null) }
};
