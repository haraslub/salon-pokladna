import { backup, restored } from './backup.js';
import { emptyPhone } from './archive.js';
import { trial } from './mode.js';
import { change, quote, samples, signedAmount } from './model.js';
import { InputError, day, money, total } from './money.js';
import { DB_NAME, localData, openCheckout, Outdated, reviewData, Unreadable, Unresolved, UnsavedElsewhere } from './storage.js';
import { icon } from './icons.js';
import { box, button, guardSecondTap, h, reviewed, span, title } from './ui.js';
import { selling } from './sell.js';
import { catalogue } from './catalog.js';
import { reviewing } from './review.js';
import { offlineNotice, training } from './practice.js';

const guarded = trial?.salon || trial?.cashier;
const screens = { ...selling, ...catalogue, ...reviewing,
  ...(trial?.salon ? { practice: training.practice, tools: training.tools } : { ...training, backup, restored }), ...trial?.screens };
const main = document.querySelector('main');
const nav = document.querySelector('nav');
const banner = document.querySelector('#storage');
const alert = document.querySelector('#alert');
const announcement = document.querySelector('#announcement');
const draftEdits = ['add', 'addUnits', 'custom', 'quantity', 'method', 'discount'];
const receiptWrites = ['confirm', 'correctPrice', 'reverse', 'refund'];
let state;
let route;
let busy = false;
let problem;
let dirty = false;
let interrupted;
let offline = '';
let renderedDay;
let previousTap;

function setHeadingFocus(node) {
  node.focus({ preventScroll: true });
  const rect = node.getBoundingClientRect();
  const top = document.querySelector('header').getBoundingClientRect().bottom;
  if (rect.top < top + 5 || rect.bottom > innerHeight - 8) {
    node.scrollIntoView({ block: rect.height > innerHeight - top - 12 ? 'start' : 'center' });
  }
}

function clearError() {
  alert.replaceChildren();
  document.querySelector('#field-error')?.remove();
  const field = document.querySelector('[aria-invalid]');
  field?.removeAttribute('aria-describedby');
  field?.removeAttribute('aria-invalid');
}

function revealError(field, hint) {
  field.focus();
  field.scrollIntoView({ block: 'center' });
  // Keep the text explanation beside its field when the keyboard reduces
  // the viewport. The sticky practice label must not obscure either one.
  const top = document.querySelector('header').getBoundingClientRect().bottom + 8;
  const input = field.getBoundingClientRect();
  const help = hint.getBoundingClientRect();
  const bottom = innerHeight - 8;
  if (help.bottom > bottom) scrollBy(0, Math.min(help.bottom - bottom, input.top - top));
  else if (help.top < top) scrollBy(0, Math.max(help.top - top, input.bottom - bottom));
}

function showError(error) {
  trial?.trace(error instanceof InputError ? 'invalid' : 'script');
  clearError();
  const field = error.field && document.getElementById(error.field);
  const message = error instanceof InputError ? error.message : 'Zkuste to prosím znovu.';
  if (field) {
    const hint = h('p', { class: 'field-error', role: 'alert', id: 'field-error' }, message);
    const label = field.closest('label');
    if (field.type === 'radio') label.before(hint);
    else label.after(hint);
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-describedby', hint.id);
    revealError(field, hint);
  } else {
    alert.append(box('notice danger', icon('warning'), message));
    alert.scrollIntoView({ block: 'start' });
  }
}

function home() {
  return state.draft.method ? 'confirm' : 'sale';
}

function renderStorage(transient = false) {
  banner.replaceChildren();
  if (transient) {
    trial?.trace('storage');
    banner.append(h('section', { class: 'storage stack', role: 'alert', tabIndex: -1 },
      box('inline', icon('warning'), span('', 'Neuloženo. Zkuste to znovu.'))));
    return;
  }
  if (!problem) return;
  if (interrupted?.action.type === 'confirm' && trial?.cashier) {
    banner.append(trial.failurePanel(interrupted, () => commit(interrupted)));
    return;
  }
  trial?.trace(problem instanceof Outdated ? 'conflict' : problem instanceof Unreadable ? 'unreadable' : 'storage');
  document.querySelector('#offline')?.remove();
  let message = 'Neuloženo. Nezavírejte stránku. Zkuste to znovu.';
  let retry = dirty && button('Zkusit uložit', retryDraft);
  if (interrupted) {
    message = interrupted.action.type === 'confirm' ?
      'Prodej se neuložil. Peníze už nevybírejte.' : 'Oprava se neuložila. Peníze znovu nevracejte.';
    retry = button('Zkusit uložit', () => commit(interrupted), 'primary');
  } else if (problem instanceof UnsavedElsewhere) {
    message = 'Dokončete uložení v původním okně. Peníze znovu nevybírejte ani nevracejte.';
    retry = button('Načíst poslední stav', () => location.reload());
  } else if (problem instanceof Outdated) {
    const qr = registerQr() ? trial.changedQr : null;
    message = qr?.message ?? 'Prodej se změnil v jiném okně. Zde se nic neuložilo.';
    retry = button(qr?.reload ?? 'Načíst poslední stav', () => location.reload());
  } else if (problem instanceof Unreadable) {
    message = 'Uložená data nejdou přečíst. Nic se nesmazalo.';
    retry = button('Zkusit načíst znovu', () => location.reload());
  } else if (problem.initial) {
    message = trial?.salon ? 'Telefon teď nemůže ukládat. Prodej nezadávejte.' :
      'Úložiště není dostupné. Vidíte ukázkové ceny. Nic se neukládá.';
    retry = button('Zkusit načíst znovu', () => location.reload());
  }
  banner.append(h('section', { class: 'storage stack', role: 'alert', tabIndex: -1 },
    box('inline', icon('warning'), span('', message)), retry,
    interrupted && 'Nezavírejte Salon. Pokud to nepůjde, zavolejte podpoře.'));
}

function render(transition = {}) {
  // An amount belongs to one verified screen. Retire the old announcement
  // now, but publish the new one only when that screen actually mounts.
  announcement.replaceChildren();
  if (state.cashRefund && !['returnReview', 'help', 'contact', 'signout'].includes(route.page)) {
    route = { page: 'returnReview', action: state.cashRefund, resumed: true };
  }
  // A retry can have been recorded while this tab was reading a receipt
  // or getting help. Do not mount any payment or payout controls until
  // the view has passed a fresh check, even on Back or a cached launch.
  // Verify a QR preview as a whole. Its amount, canvas and Back button
  // must appear together, in their final positions, after the same read.
  if (!dirty && !problem && !interrupted && paymentReview(route)) {
    const waiting = h('p', { role: 'status' }, 'Ověřuji prodej…');
    main.replaceChildren(waiting);
    if (unseenQr()) {
      // The cashier may cancel before a code has ever been visible.
      // Leave the pending panel inert while that cancellation saves.
      const cancel = reviewed('Zpět', () => {
        if (busy || !waiting.isConnected || !unseenQr()) return;
        cancel.disabled = true;
        go('sale', { editPayment: true });
      });
      main.append(cancel);
    }
    nav.replaceChildren();
    document.querySelector('header button').disabled = true;
    reviewCurrent(route).then(valid => {
      if (valid && waiting.isConnected) present(transition);
    });
    return;
  }
  present(transition);
}

function present({ focusId, first, tap, message }) {
  renderedDay = day(Date.now());
  clearError();
  const { page } = route;
  trial?.trace(page);
  if (trial?.cashier && !problem && !dirty && !interrupted && page === 'confirm' && (route.resumed || route.paused)) {
    trial.incident(route.paused ? 'pause' : 'resume', state.entries.length + 1);
  }
  const locked = trial?.cashier && (state.draft.method || problem);
  const links = [['sale', 'Prodej', 'bag'], ['overview', 'Účtenky', 'receipt'], [trial ? 'help' : 'guide', 'Pomoc', 'help']];
  nav.replaceChildren(...links.filter(([name]) => name !== page && (!state.cashRefund || name !== 'overview')).map(([name, label, art]) =>
    button([icon(art), label], () => go(name), 'tab')));
  if (locked) nav.replaceChildren();
  renderStorage();
  document.querySelector('header button').disabled = !!interrupted || problem instanceof Unreadable ||
    problem instanceof Outdated || !!state.cashRefund;
  if (guarded || interrupted || problem instanceof Outdated) {
    const changed = problem instanceof Outdated || problem instanceof Unreadable;
    if (trial?.cashier) document.querySelector('header button').hidden = !!locked ||
      state.draft.lines.length > 0 || !['sale', 'result', 'overview'].includes(page);
    if (interrupted || changed) {
      nav.replaceChildren();
      if (interrupted?.action.type === 'confirm' && trial.cashier) {
        main.replaceChildren();
        scrollTo(0, 0);
        return;
      }
      main.replaceChildren(title(interrupted ? money(signedAmount(interrupted.next.entries.at(-1))) :
        'Zkontrolujte poslední prodej.'));
      return;
    }
  }
  if (problem instanceof Unreadable) {
    nav.replaceChildren();
    if (!trial || !['help', 'signout', 'contact'].includes(page)) {
      main.replaceChildren(title(trial?.salon ? 'Pokladnu nelze otevřít' : 'Cvičení nelze otevřít'));
      if (trial) main.append(button('Potřebuji pomoc', () => go('help')));
      if (trial?.session?.signOutButton) main.append(trial.session.signOutButton(go));
      return;
    }
  }
  if (trial?.cashier && dirty) {
    main.replaceChildren(title('Nejdřív uložte rozdělaný prodej.'));
    return;
  }
  const displayed = state;
  const view = route;
  async function current() {
    if (paymentReview(view)) return reviewCurrent(view);
    let stored;
    try { stored = await reviewData(); }
    catch (error) {
      if (error instanceof Outdated) return false;
      throw error;
    }
    return !busy && !problem && !trial?.session?.locked() && route === view && state === displayed &&
      stored.revision === displayed.revision;
  }
  const ctx = { state, route, go, save, showError, clearError, incident: trial?.incident, current, dirty, ready: !problem, offline: problem ? null : offline };
  const contents = screens[page](ctx);
  main.replaceChildren(...contents.flat(Infinity).filter(node => node instanceof Node));
  const focus = focusId && document.getElementById(focusId);
  if (focus && !focus.disabled) setHeadingFocus(focus);
  else {
    scrollTo(0, 0);
    if (!first) setHeadingFocus(main.querySelector('h1'));
  }
  announcement.textContent = message ?? route.message ?? '';
  if (tap && !trial?.cashier) protectOverlap(page, tap);
}

function navigate(page, params, focusId, replace = false, { first, message } = {}) {
  // Back and successful saves both return to the settings group that owns the editor.
  if (page === 'tools' && trial?.cashier && !trial.salon && !params?.section) {
    const section = {
      qrAccount: 'checkout', receiptSeller: 'checkout', contact: 'checkout',
      daily: route?.technical ? 'service' : 'reports', exportRecords: 'reports',
      backup: trial.automaticBackup || route?.technical ? 'service' : 'checkout', events: 'service', help: 'service'
    }[route?.page];
    if (section) params = { ...params, section };
  }
  route = { page, ...params };
  const snapshot = { route, revision: state.revision };
  if (trial?.session) snapshot.profile = trial.session.profile;
  if (trial?.cashier) snapshot.cashier = true;
  if (replace) history.replaceState(snapshot, '');
  else history.pushState(snapshot, '');
  const tap = previousTap;
  previousTap = null;
  render({ focusId, first, tap, message });
}

function protectOverlap(page, { x, y }) {
  // The result can lose a line when its reporting status changes.
  // Protect those moving controls as a group for the first touch
  // interval. Other screens need only protect the overlapping control.
  const controls = ['clear', 'result'].includes(page) ? document.querySelectorAll('main button, nav button') :
    main.querySelectorAll('[data-review]');
  for (const control of controls) {
    const rect = control.getBoundingClientRect();
    if ((page === 'result' && main.contains(control)) ||
        (x >= rect.left - 10 && x <= rect.right + 10 && y >= rect.top - 10 && y <= rect.bottom + 10)) {
      guardSecondTap(control, () => { previousTap = null; });
    }
  }
}

function go(page, params = {}, focusId) {
  if (busy || interrupted || (trial?.cashier && (dirty || trial.session.locked()))) return;
  if (trial?.cashier && state.draft.method && page === 'sale' && !params.editPayment) {
    return navigate('confirm', { resumed: true });
  }
  if (state.cashRefund && page === 'sale') return navigate('returnReview', { action: state.cashRefund, resumed: true });
  if (page === 'sale' && state.draft.method) {
    if (trial?.live && !params.editPayment) return navigate('confirm', { resumed: true });
    return save({ type: 'method', method: null }, 'sale');
  }
  navigate(page, params, focusId, route.page === 'order' && page === 'order');
}

// A user may have both a Chrome tab and an installed window open.
// Never keep inviting collection or a refund against a stale revision.
let changes;
function interruptPayout() {
  if (!state?.cashRefund || route?.page !== 'returnReview' || route.resumed ||
      busy || interrupted || trial?.session?.locked()) return;
  route = { page: 'returnReview', action: state.cashRefund, resumed: true };
  render();
}
function paymentReview(view) {
  if (view.page === 'qrPreview') return !view.sample && !view.setup;
  return (guarded || trial?.failed) &&
    ['qrChecks', 'confirm', 'checkPrice', 'returnReview', 'checkTransfer'].includes(view.page);
}

function newConfirmation() {
  return route?.page === 'confirm' && !route.resumed && !route.paused && !route.paid;
}

function registerQr() {
  return trial?.salon && newConfirmation() && state?.draft.method === 'qr';
}

function unseenQr() {
  return trial?.cashier && route?.page === 'qrPreview' && !route.sample && !route.setup &&
    state?.draft.method === 'qr' && trial.qrDisplayed?.() === false;
}

// Check both before showing a payment and before leaving a QR preview.
// A stale view must lose all actions, even if tab messaging was unavailable.
async function reviewCurrent(view) {
  const same = () => route === view && !busy && !problem && !interrupted && !trial?.session?.locked();
  try {
    const stored = await reviewData();
    if (!same()) return false;
    if (stored.revision === state.revision) return true;
    problem = new Outdated();
  } catch (error) {
    if (!same()) return false;
    problem = error instanceof Outdated ? error : new Unreadable();
  }
  render();
  setHeadingFocus(banner.firstChild);
  return false;
}

function recheckReview() {
  if (!route || busy || interrupted || problem || trial?.session?.locked() || !paymentReview(route)) return;
  if (route.page === 'qrPreview' || registerQr()) return render();
  return reviewCurrent(route);
}
if (trial) {
  try {
    changes = new BroadcastChannel(DB_NAME);
    changes.onmessage = event => {
      if (event.data === 'unsaved' && trial.failed && !busy && !interrupted) return trial.session.lock('unsaved');
      recheckReview();
    };
  } catch {
    // Two windows can be visible side by side. Without tab messages,
    // withdraw stale requests even if neither window loses focus.
    let checking = false;
    setInterval(async () => {
      if (checking || document.hidden || !route || !paymentReview(route) || problem || busy ||
          interrupted || trial.session?.locked()) return;
      checking = true;
      try { await reviewCurrent(route); }
      finally { checking = false; }
    }, 1000);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) interruptPayout();
    // A call for help, an explicit pause and an existing recovery prompt
    // are already safe places to resume. Never abandon them on screen sleep.
    const active = (route?.page === 'qrPreview' && !route.sample && !route.setup) || newConfirmation();
    if (document.hidden && active && trial.cashier && state?.draft.method && !busy && !interrupted &&
        !problem && !trial.session?.locked()) {
      if (unseenQr()) return go('sale', { editPayment: true });
      navigate('confirm', { resumed: true }, null, true);
    }
    if (!document.hidden) recheckReview();
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) {
      interruptPayout();
      recheckReview();
    }
  });
}

async function store(next, restoredRevision, receipt) {
  let saved;
  try {
    saved = await localData(next, undefined, restoredRevision, receipt);
    return saved;
  } finally {
    if (saved || receipt?.request.marker) {
      try { changes?.postMessage(null); } catch { /* Local evidence is already committed. */ }
    }
  }
}

async function retryDraft() {
  if (busy || trial?.session?.locked()) return;
  busy = true;
  try {
    state = await store(state);
    dirty = false;
    trial?.incident?.('draftRecovered');
    problem = null;
    if (guarded) trial.sync(state);
    navigate(route.page, route, null, true, { message: 'Rozdělaný prodej je uložený.' });
  } catch (error) {
    problem = error;
    if (error instanceof Outdated || error instanceof Unreadable) render();
    else {
      trial?.incident?.('write', undefined, error.name);
      renderStorage();
    }
    setHeadingFocus(banner.firstChild);
  } finally {
    busy = false;
  }
}

async function save(action, page, params = {}, focusId) {
  if (busy || interrupted || trial?.session?.locked()) return;
  clearError();
  let next;
  try {
    if (guarded) trial.guard(state, action);
    if (trial?.failed && dirty && (receiptWrites.includes(action.type) || (action.type === 'method' && action.method))) {
      throw new InputError('Nejdřív uložte rozdělaný prodej.');
    }
    if (action.type === 'restore') {
      if (!emptyPhone(state)) throw new InputError('Tady už máte vlastní data.');
      next = { ...(trial?.expand ? trial.expand(action.state) : action.state), revision: state.revision };
    } else {
      next = change(state, action);
      trial?.checkNewEntries(state, next);
      if (trial?.cashier && trial.prepareQr && action.type === 'method' && action.method === 'qr' &&
          !trial.prepareQr(next)) return navigate('qrPreview', { setup: true });
    }
  } catch (error) {
    return showError(error);
  }
  return commit({ action, next, page, params, focusId });
}

// The browser may still evict a page. Ask for its leave warning only
// while this window holds the sole copy of a payment confirmation.
function keepOpen(event) {
  event.preventDefault();
  event.returnValue = true;
}

// Retry a failed final write with the original time, number and amounts.
// Never ask the customer to pay a second time or display the QR again.
async function commit(request) {
  if (busy || !request || trial?.session?.locked()) return;
  const { action, next, page, params, focusId } = request;
  // An import contains receipts but never records a new payment.
  const recording = receiptWrites.includes(action.type);
  if (interrupted) trial?.incident?.('retry', next.entries.length);
  busy = true;
  main.setAttribute('aria-busy', 'true');
  try {
    // Keep cloud backup revisions increasing across a verified phone replacement.
    const restoredRevision = trial?.automaticBackup && action.type === 'restore' ? action.state.revision : 0;
    const receipt = trial?.failed && recording ? { before: state, request } : undefined;
    state = await store(next, restoredRevision, receipt);
    trial?.trace('stored');
    if (action.type === 'saveItem' && action.id) trial?.incident?.('price');
    if (interrupted) {
      window.removeEventListener('beforeunload', keepOpen);
      trial?.incident?.('recovered', next.entries.length);
    }
    interrupted = null;
    problem = null;
    dirty = false;
  } catch (error) {
    const changed = error instanceof Outdated || error instanceof Unreadable;
    if (!changed) trial?.incident?.('write', recording ? next.entries.length : undefined, error.name);
    // A rejected edit has no pending transaction. Keep the form and its
    // warning together, without poisoning other screens or blocking a copy.
    if (!changed && !recording && !dirty && !problem && !draftEdits.includes(action.type)) {
      renderStorage(true);
      setHeadingFocus(banner.firstChild);
      return;
    }
    problem = error;
    if (trial?.failed && (changed || recording)) {
      interrupted = changed ? null : request;
      if (interrupted && !interrupted.marker) {
        trial.incident?.('volatile', next.entries.length);
        window.addEventListener('beforeunload', keepOpen);
        try { changes?.postMessage('unsaved'); } catch { /* Ownership also guards competing writes. */ }
      } else window.removeEventListener('beforeunload', keepOpen);
      render();
      setHeadingFocus(banner.firstChild);
      return;
    }
    // Keep an unsaved basket usable in memory. Never show a receipt, a reset
    // or a changed catalogue on a failed transaction. Preserve form inputs.
    if (draftEdits.includes(action.type) && !changed) {
      dirty = true;
      state = next;
      navigate(page, params, null, true);
    } else {
      renderStorage();
    }
    setHeadingFocus(banner.firstChild);
    return;
  } finally {
    busy = false;
    main.removeAttribute('aria-busy');
  }
  if (guarded || (trial && (receiptWrites.includes(action.type) || action.type === 'restore'))) {
    trial.sync(state);
  }
  if (trial?.cashier && action.type === 'restore' && state.draft.method) {
    return navigate('confirm', { resumed: true }, null, true);
  }
  let message;
  if (draftEdits.includes(action.type)) {
    const { method, lines } = state.draft;
    const amount = method ? quote(state, method, lines).amount : total(lines);
    const changed = action.type !== 'quantity' ? '' : action.qty ?
      lines[action.index].name + ' · ' + action.qty + '×. ' : 'Položka odebrána. ';
    message = changed + 'Celkem ' + money(amount);
  }
  navigate(page, params, focusId, action.type !== 'method' || !action.method, { message });
}

document.addEventListener('click', event => {
  previousTap = event.detail ? { x: event.clientX, y: event.clientY } : null;
}, true);

main.addEventListener('change', event => {
  if (document.querySelector('#replace[aria-invalid]') &&
      (event.target.type === 'radio' || event.target.type === 'checkbox')) clearError();
});

window.addEventListener('popstate', event => {
  // An in-memory edit still carries the old revision. Its history may
  // refer to deleted lines or a payment that has never been displayed.
  if (!state || busy || dirty || interrupted || problem instanceof Outdated ||
      problem instanceof Unreadable || trial?.session?.locked()) return;
  if (unseenQr()) return go('sale', { editPayment: true });
  if (state.cashRefund) return navigate('returnReview', { action: state.cashRefund, resumed: true }, null, true);
  const saved = event.state;
  // Two profiles can have the same revision. A prior history entry
  // must never reopen a review or helper screen from another profile.
  const same = saved?.revision === state.revision && saved.profile === trial?.session?.profile &&
    Boolean(saved.cashier) === Boolean(trial?.cashier);
  route = same && Object.hasOwn(screens, saved.route?.page) ? saved.route : { page: 'sale' };
  // Looking up a receipt or asking for help is not an answer to the
  // interrupted-payment question. Back must never redisplay a payable QR.
  if (trial?.cashier && state.draft.method) return navigate('confirm', { resumed: true }, null, true);
  if (trial?.live && state.draft.method && ['sale', 'confirm'].includes(route.page)) {
    return navigate('confirm', { resumed: true }, null, true);
  }
  if (route.page === 'sale' && state.draft.method) return go('sale');
  render();
});

function refreshDay() {
  if (document.hidden || day(Date.now()) === renderedDay) return;
  if (state?.cashRefund && route?.page === 'returnReview' && !busy && !interrupted && !trial?.session?.locked()) {
    route.resumed = true;
    return render();
  }
  if (trial?.live && newConfirmation() && !busy && !interrupted && !trial.session.locked()) {
    route.resumed = true;
    return render();
  }
  if (route?.page === 'overview') render();
  if (['practice', 'tools'].includes(route?.page) && trial?.session) {
    // Keep "today" and "tomorrow" correct without moving keyboard focus.
    renderedDay = day(Date.now());
    document.querySelector('#offline')?.replaceChildren(offlineNotice(offline));
  }
}
document.addEventListener('visibilitychange', refreshDay);
setInterval(refreshDay, 30000);

function setOffline(status) {
  if (status === offline) return;
  offline = status;
  document.querySelector('#offline')?.replaceChildren(offlineNotice(status));
}

async function prepareOffline() {
  if (document.body.dataset.demo) return;
  const workers = navigator.serviceWorker;
  if (!workers) return setOffline('unavailable');
  // An existing worker can still be ready when there's no network for an
  // update. Refresh just the notice, without moving focus or reloading a sale.
  const registration = await workers.register('./sw.js').catch(() => workers.getRegistration());
  if (!registration) return setOffline('unavailable');
  function refresh() {
    if (registration.active) setOffline(registration.waiting ? 'update' : 'ready');
    else if (!registration.installing && !registration.waiting) setOffline('unavailable');
  }
  function watchInstall() {
    registration.installing?.addEventListener('statechange', refresh);
    refresh();
  }
  registration.addEventListener('updatefound', watchInstall);
  watchInstall();
  await workers.ready;
  refresh();
}

function brand() {
  const mode = trial?.label ?? (trial ? 'Zkouška EET' : 'Nanečisto');
  return box('logo', icon('lotus'), box('brand-name', span('brand-title', 'Salon'), span('mode', mode)));
}

// The receipt book is readable but an earlier recovery record might be
// hidden by browser permissions. Leave checkout, editing, downloads and
// background jobs unmounted. No route from history can start a payment.
function showHistory(records) {
  function show(page = 'overview', params = {}, focusId) {
    if (trial.session.locked()) return;
    if (!['overview', 'receipt', 'signout'].includes(page)) page = 'overview';
    const route = { page, count: 10, ...params };
    const contents = screens[page]({ state: records, route, go: show, readOnly: true });
    main.replaceChildren(...contents.flat(Infinity).filter(node => node instanceof Node));
    nav.replaceChildren(...(page === 'signout' ? [] : [trial.session.signOutButton(show)]));
    scrollTo(0, 0);
    setHeadingFocus(document.getElementById(focusId) ?? main.querySelector('h1'));
  }
  document.querySelector('header').replaceChildren(brand());
  banner.replaceChildren(h('section', { class: 'storage stack', role: 'alert' },
    span('', 'Jen uložené účtenky. Poslední platbu nelze ověřit. Peníze znovu nevybírejte ani nevracejte.'),
    span('', 'Obnovte přístup k úložišti. Nic nemažte.'),
    button('Zkusit znovu', () => location.reload())));
  show();
}

async function start() {
  prepareOffline().catch(() => setOffline('unavailable'));
  try {
    const opened = await openCheckout();
    if (opened.readOnly) return showHistory(opened.state);
    ({ state, interrupted } = opened);
  } catch (error) {
    if (error instanceof UnsavedElsewhere) return trial.session.lock('otherWindow');
    if (error instanceof Unresolved) {
      trial.incident?.('register');
      return trial.session.lock('register');
    }
    problem = error instanceof Unreadable || error instanceof Outdated ? error : { initial: true };
    if (guarded) return trial.session.lock('storage');
    state = trial ? trial.init(samples()) : samples();
  }
  if (interrupted) {
    problem = new Error('Payment not saved');
    trial.incident?.('restored', interrupted.next.entries.length);
  }
  if (trial && (!problem || interrupted)) trial.sync(state);
  trial?.mount?.({ getState: () => state, go, save, interrupted: () => !!interrupted || !!problem });
  const mode = trial?.label ?? (trial ? 'Zkouška EET' : 'Nanečisto');
  document.querySelector('header').replaceChildren(
    box('logo', icon('lotus'), box('brand-name', span('brand-title', 'Salon'), span('mode', mode))),
    button([icon('gear'), 'Nastavení'], () => go('practice'), 'settings', { disabled: problem instanceof Unreadable }));
  if (trial?.cashier && !trial.salon && !problem && !state.draft.lines.length &&
      new URL(location.href).searchParams.has('udrzba')) {
    history.replaceState(null, '', location.pathname);
    return navigate('tools', { section: 'service' }, null, true, { first: true });
  }
  navigate(home(), { resumed: state.draft.lines.length > 0 }, null, true, { first: true });
}
start();
