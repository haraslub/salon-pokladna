import { backupNotice, operations } from './operations.js';
import { helpOptions } from './assistance.js';
import { stage } from './release.js';
import { MAX_ARCHIVE_BYTES } from './evidence.js';
import { trial } from './mode.js';
import { adoptAcceptance, adoptHold, answers, catalogue, live, post, profile, readiness, remember, rememberBook } from './connection.js';
import { InputError, MAX_RECEIPT, day, money, total } from './money.js';
import { signedAmount } from './model.js';
import { download } from './download.js';
import { diagnostics, trace } from './diagnostics.js';
import { validPeriod, newYear } from './period.js';
import { paymentDate } from './payment-time.js';
import { back, box, button, h, heading, notice, reviewed, span, text, title } from './ui.js';

let current;
let flushing;
let polling = false;
let pollAfter = 0;
let again = false;
let wake;
let loaded = false;
let bookDirty = false;
let bookError = false;
let failedUploads = 0;
let reportedUpload = false;
const helpViews = new WeakMap();
const paymentViews = new WeakMap();
const hour = 3600000;
const waiting = entry => answers.get(entry.id)?.status !== 'accepted';
const copied = entry => answers.get(entry.id)?.sequence === entry.id;
const stopped = entry => ['rejected', 'conflict', 'review'].includes(answers.get(entry.id)?.status);
const pending = entry => waiting(entry) && !stopped(entry);
// The journal can still protect earlier offline sales when signing is
// unavailable. A pause, a discrepancy or a closed period forbids submission.
const canUpload = () => validPeriod(stage, Date.now()) &&
  ['ready', 'connection', 'certificate'].includes(profile.condition);
const canRetry = () => canUpload() && current.entries.some(entry =>
  ['retry', 'waiting'].includes(answers.get(entry.id)?.status));
const attention = entry => stopped(entry) ||
  (waiting(entry) && Date.now() >= entry.createdAt + 24 * hour);

export function unavailable() {
  if (profile.condition === 'closed') return 'Pokladna je pozastavená. Zavolejte podpoře.';
  if (profile.condition === 'review') return 'Záznamy nesouhlasí. Prodej neopakujte. Zavolejte podpoře.';
  if (!validPeriod(stage, Date.now()) || profile.condition === 'period') {
    return live ? 'Prodej zatím není povolený.' : 'Zkouška skončila. Tady už neprodávejte.';
  }
  if (profile.condition === 'certificate' || profile.expires <= Date.now()) {
    return 'Pokladnu je potřeba obnovit. Zavolejte podpoře.';
  }
  return '';
}

// Keep the amount and the way back visible. Withdrawing the instructions
// and the button together also covers a pause while a review is open.
function checkPayment(node) {
  const issue = unavailable();
  if (!issue) return;
  delete node.dataset.paymentReview;
  node.style.visibility = '';
  node.setAttribute('role', 'alert');
  node.replaceChildren(notice(issue, 'danger'), text('Peníze nevybírejte ani nevracejte. Pokud už k platbě došlo, neopakujte ji.'));
}

export function paymentReview(...contents) {
  const node = box('stack', contents);
  node.dataset.paymentReview = '';
  // Keep the layout for overlapping-tap protection, but withhold the
  // instructions and controls until the paired register has been checked.
  node.style.visibility = 'hidden';
  const progress = h('span', { role: 'status' }, 'Ověřuji pokladnu…');
  progress.style.position = 'absolute';
  progress.style.visibility = 'visible';
  node.prepend(progress);
  const warning = notice('Bez spojení. Stav pokladny nelze ověřit.', 'attention');
  warning.hidden = true;
  node.prepend(warning);
  const active = () => node.isConnected && node.hasAttribute('data-payment-review') && !trial.session.locked();
  let timer;
  let version = 0;
  async function check(resuming = false) {
    if (!active()) return;
    clearTimeout(timer);
    const request = ++version;
    if (resuming || document.hidden) {
      // Withdraw collection instructions before the screen is restored.
      // An older poll cannot make the controls visible while away.
      node.style.visibility = 'hidden';
      node.prepend(progress);
    }
    if (document.hidden) return;
    const connected = await readiness();
    if (!active() || document.hidden || request !== version) return;
    checkPayment(node);
    if (!active()) return;
    progress.remove();
    warning.hidden = connected;
    node.style.visibility = '';
    timer = setTimeout(check, 5000);
  }
  paymentViews.set(node, check);
  checkPayment(node);
  queueMicrotask(check);
  return node;
}

function description(id) {
  const result = answers.get(id);
  const entry = current?.entries[id - 1];
  if (result?.status === 'accepted') {
    if (result.warnings.length) return ['EET potvrzeno s upozorněním. Zavolejte podpoře.', 'attention'];
    return [live ? 'EET potvrzeno' : 'Zkouška potvrzena úřadem', 'positive'];
  }
  if (result?.status === 'conflict' || result?.status === 'review') {
    return ['Záznam nesouhlasí. Prodej neopakujte. Zavolejte podpoře.', 'danger'];
  }
  if (result?.status === 'rejected') return ['EET odmítnuto. Prodej neopakujte. Zavolejte podpoře.', 'danger'];
  if (result?.hold === 'certificate') return ['EET čeká na obnovu pokladny. Zavolejte podpoře.', 'danger'];
  if (entry && Date.now() >= entry.createdAt + 48 * hour) return ['EET čeká přes 48 hodin. Hned volejte podpoře.', 'danger'];
  if (entry && attention(entry)) return ['EET stále čeká. Hned volejte podpoře.', 'danger'];
  if (result?.status === 'blocked') return ['Oprava čeká na původní záznam.', 'attention'];
  if (result?.status === 'sending') return ['Odesílám do EET…', 'resumed'];
  if (entry && copied(entry)) return ['EET zatím nepotvrzeno. Pokladna zkusí odeslání znovu.', 'attention'];
  return ['EET čeká na spojení. Prodej neopakujte.', 'attention'];
}

function updateStatus(node) {
  const [message, style] = description(Number(node.dataset.reportId));
  if (node.textContent !== message) node.textContent = message;
  node.className = 'notice ' + style;
}

export function status(id) {
  const node = span('');
  node.dataset.reportId = id;
  updateStatus(node);
  return node;
}

function updateSummary(node) {
  const date = node.dataset.reportDay;
  const entries = date ? current.entries.filter(e => day(e.savedAt) === date) : current.entries;
  const home = node.dataset.reportSummary === 'home';
  const warning = home && unavailable();
  const urgent = entries.some(attention);
  const pendingCount = entries.filter(waiting).length;
  const noticed = entries.some(e => answers.get(e.id)?.warnings?.length);
  const automatic = ['automatic', 'working'].includes(profile.renewal);
  const expiring = home && profile.expires - Date.now() < (automatic ? 14 : 30) * 24 * hour;
  const status = warning || (urgent ? 'EET potřebuje pomoc. Zavolejte podpoře.' :
    pendingCount ? 'Čeká na EET · ' + pendingCount + '. Prodeje neopakujte.' :
    noticed ? 'EET je potvrzené s upozorněním. Zavolejte podpoře.' :
    home ? '' : 'EET potvrzeno u všech záznamů.');
  const message = [status, home && bookError && 'Záloha se nezdařila. Zavolejte podpoře.',
    home && !bookError && reportedUpload && 'Změny ještě nejsou zálohované. Ověřte připojení.',
    !warning && home && profile.renewal === 'review' && 'Obnovu pokladny musí prověřit podpora. Zavolejte jí.',
    expiring && !warning && profile.renewal !== 'review' &&
      'Do ' + day(profile.expires) + ' je třeba obnovit pokladnu. Ozvěte se podpoře.']
    .filter(Boolean).join(' ');
  node.hidden = !message || (!home && !entries.length);
  if (node.textContent !== message) node.textContent = message;
  node.className = 'notice ' + (warning || urgent || (home && bookError) ? 'danger' :
    noticed || pendingCount || expiring || (home && (reportedUpload || profile.renewal === 'review')) ? 'attention' : 'positive');
}

export function summary(home = false, date) {
  const node = box('');
  if (date) node.dataset.reportDay = date;
  node.dataset.reportSummary = home ? 'home' : 'all';
  node.setAttribute('role', 'status');
  updateSummary(node);
  return node;
}

export function paint() {
  if (!current) return;
  document.querySelectorAll('[data-report-id]').forEach(updateStatus);
  document.querySelectorAll('[data-resume-id]').forEach(node => {
    node.hidden = answers.get(Number(node.dataset.resumeId))?.status !== 'rejected';
  });
  document.querySelectorAll('[data-report-summary]').forEach(updateSummary);
  document.querySelectorAll('[data-reconnect]').forEach(node => {
    node.hidden = !canRetry();
  });
  document.querySelectorAll('[data-copy]').forEach(node => {
    const message = bookError ? 'Zálohu nelze dokončit. Zavolejte podpoře.' :
      !canUpload() && current.entries.some(entry => !copied(entry)) ?
      'Některé prodeje jsou jen v telefonu. Zavolejte podpoře. Nic nemažte.' :
      current.entries.some(entry => !copied(entry)) || bookDirty ?
      'Některé údaje čekají na zálohu. Připojte telefon k internetu.' :
      'Prodeje i ceník jsou uložené také na serveru.';
    if (node.textContent !== message) node.textContent = message;
  });
  document.querySelectorAll('[data-local-sale]').forEach(updateLocal);
  document.querySelectorAll('[data-payment-review]').forEach(checkPayment);
  const help = document.querySelector('[data-help-list]');
  if (help) helpViews.get(help)?.();
}

function updateLocal(node) {
  const entry = current.entries[Number(node.dataset.localSale) - 1];
  node.hidden = !entry || copied(entry) || ['sending', 'conflict'].includes(answers.get(entry.id)?.status);
  const message = canUpload() ?
    'Připojte telefon k internetu. Nechte Salon otevřený, dokud se prodej neuloží i na serveru.' :
    'Prodej je jen v telefonu. Zavolejte podpoře. Nic nemažte.';
  if (node.textContent !== message) node.textContent = message;
}

export function localNotice(id) {
  const node = text('');
  node.dataset.localSale = id;
  updateLocal(node);
  return node;
}

export function reconnect() {
  const control = button('Zkusit spojení znovu', flush);
  control.dataset.reconnect = '';
  control.hidden = !canRetry();
  return control;
}

async function send(entry) {
  const next = current.entries[entry.id];
  const pair = entry.type === 'reverse' && next?.corrects === entry.refunds && next.createdAt === entry.createdAt;
  const previous = answers.get(entry.id);
  if (!previous) answers.set(entry.id, { status: 'sending' });
  if (!previous) trace('sending');
  paint();
  try {
    const response = await post('./api/report', { register: profile.register, entries: pair ? [entry, next] : [entry] });
    if (response.status === 409 || response.status === 422) {
      answers.set(entry.id, { status: 'conflict' });
      trace('conflict');
      // Another number cannot close a gap or resolve a different receipt.
      // Keep the saved phone copy for reconciliation on the next opening.
      trial.session.lock('register');
      return false;
    }
    if (!response.ok) throw new Error();
    await remember(entry, await response.json());
    const result = answers.get(entry.id);
    if (result.status !== previous?.status) trace(result.warnings?.length ? 'warning' : result.status);
    return true;
  } catch {
    if (answers.get(entry.id)?.status === 'accepted') return true;
    if (previous?.status !== 'retry') trace('retry');
    answers.set(entry.id, { ...previous, status: 'retry' });
    return false;
  } finally { paint(); }
}

function reportUploadFailure() {
  if (reportedUpload) return;
  reportedUpload = true;
  void backupNotice(true);
}

async function copyBook(state) {
  const { register, revision, paymentChecks = [] } = state;
  // Every manual check consumed its own revision. A large offline backlog
  // can therefore advance one bounded prefix at a time, even after a restart.
  let offset = profile.paymentChecks?.length ?? profile.checkCount ?? 0;
  do {
    const end = Math.min(offset + 1000, paymentChecks.length);
    const through = revision - (paymentChecks.length - end);
    const response = await post('./api/book', { register, revision: through, catalogue: catalogue(state),
      offset, paymentChecks: paymentChecks.slice(offset, end), count: state.entries.length });
    if ([409, 413, 422].includes(response.status)) {
      if (current === state) {
        bookError = true;
        reportUploadFailure();
      }
      return;
    }
    if (!response.ok || (await response.json()).revision !== through) throw new Error('Unconfirmed upload');
    rememberBook({ ...state, revision: through, paymentChecks: paymentChecks.slice(0, end) });
    if (current !== state) return;
    offset = end;
  } while (offset < paymentChecks.length);
  bookDirty = false;
  failedUploads = 0;
  reportedUpload = false;
}

// An older receipt already in the server queue only needs a status
// refresh. A slow or lost reply here must not hold up the next customer.
async function poll(entries) {
  if (polling) return;
  polling = true;
  try {
    // Keep retries bounded during an outage. Start after a failed poll
    // next time so one missing response cannot starve the rest.
    const start = Math.max(0, entries.findIndex(entry => entry.id > pollAfter));
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[(start + i) % entries.length];
      if (trial.session.locked() || !canUpload()) break;
      if (!pending(entry)) continue;
      pollAfter = entry.id;
      if (!await send(entry)) break;
    }
  } finally {
    polling = false;
  }
}

// Only the first missing receipt can close a gap. Stop on a disconnected
// phone, then resume immediately on returning or when the network returns.
async function upload() {
  void backupNotice();
  const refresh = [];
  if (canUpload()) {
    for (const entry of current.entries.filter(pending)) {
      if (copied(entry)) refresh.push(entry);
      else if (trial.session.locked() || !canUpload() || !await send(entry)) break;
    }
  }
  if (refresh.length) void poll(refresh);
  if (bookDirty && !bookError && !trial.session.locked() && profile.count === current.entries.length) {
    try { await copyBook(current); }
    catch {
      // A brief outage can recover in the next sync. Keep retrying and
      // report a sustained failure just once until the upload succeeds.
      if (!trial.session.locked() && ++failedUploads >= 3) reportUploadFailure();
    }
  }
}

// Backups wait for the in-flight write and any newer changes that arrived
// during it. A status poll never holds up a new sale or a backup.
export function flush() {
  if (!current || trial.session.locked()) return;
  if (flushing) { again = true; return flushing; }
  clearTimeout(wake);
  flushing = Promise.resolve().then(async () => {
    try {
      do {
        again = false;
        await upload();
      } while (again && !trial.session.locked());
    } finally {
      flushing = null;
      paint();
      const needsBook = bookDirty && !bookError && profile.count === current.entries.length;
      if (!trial.session.locked() && (needsBook || (canUpload() && current.entries.some(pending)))) {
        wake = setTimeout(flush, profile.condition === 'certificate' ? 60000 : 10000);
      }
    }
  });
  return flushing;
}

export function sync(state) {
  const first = !current;
  const changed = !first && (current.items !== state.items || current.favourites !== state.favourites ||
    current.paymentChecks !== state.paymentChecks);
  if (first) bookDirty = state.revision > profile.revision &&
    (!profile.catalogue || JSON.stringify(catalogue(state)) !== JSON.stringify(catalogue(profile.catalogue)) ||
      JSON.stringify(state.paymentChecks) !== JSON.stringify(profile.paymentChecks));
  else if (changed) bookDirty = true;
  const added = first || current.entries.length < state.entries.length;
  current = state;
  if (!loaded) {
    loaded = true;
    addEventListener('storage', async event => {
      if (trial.session.locked() || !event.newValue) return;
      try {
        if (adoptHold(event.key) || await adoptAcceptance(current, event.key)) paint();
      } catch { trial.session.lock('register'); }
    });
    addEventListener('online', flush);
    document.addEventListener('visibilitychange', () => {
      document.querySelectorAll('[data-payment-review]').forEach(node => paymentViews.get(node)?.(true));
      if (!document.hidden) { paint(); flush(); }
    });
    function tick() {
      paint();
      if (!document.hidden) void backupNotice();
      const until = Math.min(profile.expires, live ? Infinity : newYear) - Date.now();
      setTimeout(tick, until > 0 ? Math.min(60000, until) : 60000);
    }
    tick();
  }
  if (added || changed) flush();
}

function checkAmount(cents) {
  if (Math.abs(cents) > MAX_RECEIPT) throw new InputError('Částka je příliš vysoká. Upravte prodej.');
}

function checkClock(state, parent, at) {
  if (parent && at < state.entries[parent - 1].createdAt) {
    throw new InputError('Zkontrolujte čas v telefonu. Zavolejte podpoře.');
  }
}

export function guard(state, action) {
  if (action.type === 'beginCashRefund') checkClock(state, action.refund.id, Date.now());
  if (['recover', 'simulate', 'reset', 'restore'].includes(action.type)) throw new InputError('To zde nelze provést.');
  if (action.type === 'custom' && !action.name?.trim()) throw new InputError('Doplňte název na účtenku.', 'name');
  if (['saveItem', 'custom'].includes(action.type) && /\p{C}/u.test(action.name)) {
    throw new InputError('Použijte běžné znaky.', 'name');
  }
  if (action.type === 'saveItem' && !action.id && state.items.length >= 500) throw new InputError('Ceník je plný.');
  if (action.type === 'method' && action.method && (!['cash', 'qr'].includes(action.method) ||
      (action.method === 'qr' && !profile.iban))) throw new InputError('Vyberte hotovost.');
  if (action.type === 'method' && action.method === 'qr' && total(state.draft.lines) > 999_999_999) {
    throw new InputError('Částka je pro QR platbu příliš vysoká. Zkontrolujte prodej.');
  }
  if (action.type === 'method' && action.method) {
    checkAmount(total(state.draft.lines));
    checkClock(state, state.draft.corrects, Date.now());
  }
  if (['confirm', 'reverse', 'refund', 'correctPrice'].includes(action.type) ||
      (action.type === 'method' && action.method)) {
    const issue = unavailable();
    if (issue) throw new InputError(issue);
  }
}

export function checkNewEntries(before, after) {
  if (after.draft.lines.length > 100) throw new InputError('V jednom prodeji může být nejvýše 100 položek.');
  for (const entry of after.entries.slice(before.entries.length)) {
    checkAmount(signedAmount(entry));
    checkClock(before, entry.refunds ?? entry.corrects, entry.createdAt);
  }
}

export const reportLabel = id => description(id)[0];
export const evidence = id => {
  const result = answers.get(id);
  return { register: profile.register, pok: result?.pok ?? '', received: result?.received ?? '',
    code: result?.code ?? null, warnings: result?.warnings?.join(', ') ?? '' };
};

export function help(ctx) {
  const { state, go, route } = ctx;
  const copy = text('', 'hint');
  copy.dataset.copy = '';
  const list = box('stack');
  list.dataset.helpList = '';
  const intro = text('');
  const done = box('stack', summary());
  let limit = 8;
  const more = button('Ukázat další záznamy', () => {
    const previous = list.childElementCount;
    limit += 8;
    update();
    list.children[previous]?.firstChild.focus();
  });
  const rank = entry => answers.get(entry.id)?.status === 'rejected' ? 0 : attention(entry) ? 1 :
    waiting(entry) ? 2 : 3;
  let last;
  function update() {
    const entries = state.entries.filter(e => waiting(e) || answers.get(e.id)?.warnings?.length)
      .sort((a, b) => rank(a) - rank(b));
    const visible = entries.slice(0, limit);
    const key = JSON.stringify([entries.length, ...visible.map(({ id }) => {
      const { status, code, warnings } = answers.get(id) ?? {};
      return [id, status, code, warnings];
    })]);
    if (key === last) return;
    last = key;
    const focused = list.contains(document.activeElement) ? document.activeElement.id : '';
    const lostMore = document.activeElement === more && entries.length <= limit;
    intro.textContent = entries.length ? 'Přečtěte podpoře číslo a stav prodeje.' : 'Řekněte podpoře, co se stalo.';
    done.hidden = !!entries.length || !state.entries.length;
    list.hidden = !entries.length;
    more.hidden = entries.length <= limit;
    list.replaceChildren(...visible.map(entry => {
      const { id } = entry;
      const result = answers.get(id);
      const label = heading('Číslo ' + id + ' · ' + money(signedAmount(entry)));
      label.tabIndex = -1;
      label.id = 'report-' + id;
      return box('sheet stack', label, status(id), result?.code != null && text('Kód EET ' + result.code),
        result?.warnings?.length > 0 && text('Upozornění ' + result.warnings.join(', ')),
        result?.status === 'rejected' && button('Po opravě nastavení', () => go('resume', { id }), '',
          { id: 'resume-' + id, 'aria-describedby': 'report-' + id }));
    }));
    if (focused || lostMore) (document.getElementById(focused) || list.firstChild?.firstChild || (route.technical ? copy : document.querySelector('h1'))).focus();
  }
  copy.tabIndex = -1;
  update();
  helpViews.set(list, update);
  queueMicrotask(paint);
  return [
    ...helpOptions(ctx, () => diagnostics(profile.condition, answers.values())),
    route.technical && intro,
    !route.technical && unavailable() && notice(unavailable(), 'danger'),
    route.technical && done, reconnect(), list, more,
    route.technical && [copy, operations(unavailable)]
  ];
}

export function backup({ state, go, current: unchanged }) {
  const message = h('div', { role: 'status' });
  const save = button('Stáhnout zálohu', async () => {
    if (save.disabled) return;
    save.disabled = true;
    message.replaceChildren(text('Připravuji zálohu…'));
    const changed = () => message.replaceChildren(notice('Stav EET se změnil. Stáhněte zálohu znovu.', 'attention'));
    try {
      const missing = () => bookDirty || profile.count !== state.entries.length || state.entries.some(e => !copied(e));
      if (missing()) {
        await flush();
        if (!save.isConnected || trial.session.locked()) return;
        if (bookError) {
          message.replaceChildren(notice('Zálohu nelze dokončit. Zavolejte podpoře.', 'danger'));
          return;
        }
        if (missing()) {
          if (!canUpload() && profile.count !== state.entries.length) {
            message.replaceChildren(notice('Některé prodeje jsou jen v telefonu. Zavolejte podpoře. Nic nemažte.', 'danger'));
            return;
          }
          if (failedUploads) {
            reportUploadFailure();
            message.replaceChildren(notice('Změny ještě nejsou zálohované. Ověřte připojení a zkuste to znovu.', 'attention'));
            return;
          }
          message.replaceChildren(notice('Čekám na uložení všech údajů. Zkuste to znovu za chvíli.', 'attention'));
          return;
        }
      }
      const { count, register, revision } = profile;
      const nonce = crypto.randomUUID();
      const pages = [];
      let after = 0;
      let version;
      do {
        let reply;
        try { reply = await post('./api/archive', { count, revision, register, after, nonce }); }
        catch {
          message.replaceChildren(notice('Připojte se k internetu a stáhněte zálohu znovu.', 'attention'));
          return;
        }
        if (reply.status === 409) return changed();
        if (!reply.ok) throw new Error();
        const { sealed, next, resultRevision } = await reply.json();
        if (!Number.isSafeInteger(resultRevision) || resultRevision < 0) throw new Error();
        version ??= resultRevision;
        if (version !== resultRevision) return changed();
        if (!sealed || !Number.isSafeInteger(next) || next > count || (next <= after && count)) throw new Error();
        pages.push(sealed);
        after = next;
      } while (after < count);
      if (!save.isConnected || !await unchanged()) return changed();
      const file = new Blob([JSON.stringify({ format: 'salon-journal-1', nonce, pages })],
        { type: 'application/octet-stream' });
      if (file.size > MAX_ARCHIVE_BYTES) {
        void backupNotice(true);
        message.replaceChildren(notice('Záloha je příliš velká. Zavolejte podpoře.', 'danger'));
        return;
      }
      download(file,
        (live ? 'salon-' : 'zkouska-') + paymentDate(Date.now()) + '.salon');
      message.replaceChildren(notice('Záloha je připravená. Najdete ji ve stažených souborech.'));
    } catch {
      if (save.isConnected) void backupNotice(true);
      message.replaceChildren(notice('Zálohu se nepodařilo stáhnout. Ověřte připojení.', 'attention'));
    }
    finally { save.disabled = false; }
  }, 'primary');
  return [back(() => go('tools')), title('Záloha dat'),
    text('Stáhnete zamčenou kopii prodejů a ceníku. Otevře ji jen ten, kdo má klíč.'),
    text('Potřebujete připojení k internetu.', 'hint'), save, message,
    button('Zpět k prodeji', () => go('sale'))];
}

export function resume({ route, go }) {
  const { id } = route;
  const message = h('div', { role: 'status' });
  const approve = reviewed('Zkusit stejný záznam znovu', async () => {
    const answer = answers.get(id);
    if (approve.disabled || answer?.status !== 'rejected') return;
    approve.disabled = true;
    try {
      const response = await post('./api/resume', { register: profile.register, sequence: id, attempts: answer.attempts });
      if (!response.ok) throw new Error();
      await remember(current.entries[id - 1], await response.json());
      flush();
      go('help', { technical: true });
    } catch { message.replaceChildren(notice('Zkontrolujte spojení a otevřete Salon znovu.', 'attention')); }
  });
  const retry = box('stack', text('Pokračujte až po domluvě s podporou. Částka se nezmění.'), approve, message);
  retry.dataset.resumeId = id;
  retry.hidden = answers.get(id)?.status !== 'rejected';
  const result = status(id);
  result.setAttribute('role', 'status');
  return [title('Záznam č. ' + id), result, button('Zpět', () => go('help')), retry];
}
