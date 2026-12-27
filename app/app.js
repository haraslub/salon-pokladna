import { backup, restored } from './backup.js';
import { emptyPhone } from './archive.js';
import { trial } from './mode.js';
import { change, quote, samples, signedAmount } from './model.js';
import { InputError, day, money, total } from './money.js';
import { DB_NAME, localData, Outdated, Unreadable } from './storage.js';
import { icon } from './icons.js';
import { box, button, guardSecondTap, h, span, title } from './ui.js';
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

function renderStorage() {
  banner.replaceChildren();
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
  } else if (problem instanceof Outdated) {
    message = 'Prodej se změnil v jiném okně. Zde se nic neuložilo.';
    retry = button('Načíst poslední stav', () => location.reload());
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

function render(focusId, first = false) {
  if (state.cashRefund && !['returnReview', 'help', 'contact', 'signout'].includes(route.page)) {
    route = { page: 'returnReview', action: state.cashRefund, resumed: true };
  }
  renderedDay = day(Date.now());
  clearError();
  const { page } = route;
  trial?.trace(page);
  if (trial?.cashier && page === 'confirm' && (route.resumed || route.paused)) {
    trial.incident(route.paused ? 'pause' : 'resume', state.entries.length + 1);
  }
  const locked = trial?.cashier && (state.draft.method || problem);
  const links = [['sale', 'Prodej', 'bag'], ['overview', 'Účtenky', 'receipt'], [trial ? 'help' : 'guide', 'Pomoc', 'help']];
  nav.replaceChildren(...links.filter(([name]) => name !== page && (!state.cashRefund || name !== 'overview')).map(([name, label, art]) =>
    button([icon(art), label], () => go(name), 'tab')));
  if (locked) nav.replaceChildren();
  renderStorage();
  if (guarded || interrupted || (trial?.failed && problem instanceof Outdated)) {
    const changed = problem instanceof Outdated || problem instanceof Unreadable;
    if (trial.cashier) document.querySelector('header button').hidden = !!locked ||
      state.draft.lines.length > 0 || !['sale', 'result', 'overview'].includes(page);
    document.querySelector('header button').disabled = !!interrupted || changed || !!state.cashRefund;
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
  async function current() {
    const stored = await localData();
    return !busy && !problem && !trial?.session?.locked() && state === displayed &&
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
  announcement.textContent = route.message ?? '';
}

function navigate(page, params, focusId, replace = false, first = false) {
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
  render(focusId, first);
  // If a confirmation opens under the finger, a second touch must not
  // accept it. Only delay that overlapping button, never compare amounts.
  if (previousTap && !trial?.cashier) {
    const { x, y } = previousTap;
    // The short cancellation screen can put a navigation tab where the
    // cancel button was, especially after scrolling a long order.
    const controls = page === 'clear' ? document.querySelectorAll('main button, nav button') :
      main.querySelectorAll('[data-review]');
    for (const control of controls) {
      const rect = control.getBoundingClientRect();
      if (x >= rect.left - 10 && x <= rect.right + 10 && y >= rect.top - 10 && y <= rect.bottom + 10) {
        guardSecondTap(control, () => { previousTap = null; });
      }
    }
    previousTap = null;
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
async function recheckReview() {
  if (!route || busy || interrupted || trial?.session?.locked()) return;
  if ((route.page === 'qrPreview' && !route.sample) ||
      (trial?.salon && route.page === 'confirm' && !route.resumed && state.draft.method === 'qr')) {
    // Hide the old QR immediately. Rendering the code checks the revision.
    return render();
  }
  if (!guarded || !['qrChecks', 'confirm', 'checkPrice', 'returnReview', 'checkTransfer'].includes(route.page)) return;
  const view = route;
  const same = () => route === view && !busy && !interrupted && !trial.session.locked();
  try {
    const stored = await localData();
    if (!same() || stored.revision === state.revision) return;
    problem = new Outdated();
    render();
    setHeadingFocus(banner.firstChild);
  } catch {
    if (same()) trial.session.lock('storage');
  }
}
if (trial) {
  try {
    changes = new BroadcastChannel(DB_NAME);
    changes.onmessage = recheckReview;
  } catch { /* Recheck on return if the browser blocks tab messages. */ }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) interruptPayout();
    if (document.hidden && trial.cashier && state?.draft.method && !busy && !interrupted && !problem) {
      navigate('confirm', { resumed: true }, null, true);
    }
    if (!document.hidden && (guarded || document.querySelector('#qr-content canvas'))) recheckReview();
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) {
      interruptPayout();
      recheckReview();
    }
  });
}

async function store(next, restoredRevision) {
  const saved = await localData(next, undefined, restoredRevision);
  try { changes?.postMessage(null); } catch { /* The local commit already succeeded. */ }
  return saved;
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
    navigate(route.page, route, null, true);
    announcement.textContent = 'Rozdělaný prodej je uložený.';
  } catch (error) {
    problem = error;
    trial?.incident?.('write', undefined, error.name);
    renderStorage();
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
    }
  } catch (error) {
    return showError(error);
  }
  return commit({ action, next, page, params, focusId });
}

// Retry a failed final write with the original time, number and amounts.
// Never ask the customer to pay a second time or display the QR again.
async function commit(request) {
  if (busy || !request || trial?.session?.locked()) return;
  const { action, next, page, params, focusId } = request;
  if (interrupted) trial?.incident?.('retry', next.entries.length);
  busy = true;
  main.setAttribute('aria-busy', 'true');
  try {
    // Keep cloud backup revisions increasing across a verified phone replacement.
    const restoredRevision = trial?.automaticBackup && action.type === 'restore' ? action.state.revision : 0;
    state = await store(next, restoredRevision);
    trial?.trace('stored');
    if (action.type === 'saveItem' && action.id) trial?.incident?.('price');
    if (interrupted) {
      trial.failed.clear(interrupted.marker);
      trial?.incident?.('recovered', next.entries.length);
    }
    interrupted = null;
    problem = null;
    dirty = false;
  } catch (error) {
    problem = error;
    const changed = error instanceof Outdated || error instanceof Unreadable;
    // A restore imports receipts but never records a new payment. Its
    // contents must not be copied to the failed-payment retry marker.
    const recording = receiptWrites.includes(action.type);
    trial?.incident?.(changed ? 'conflict' : 'write', recording ? next.entries.length : undefined, error.name);
    if (trial?.failed && (changed || recording)) {
      interrupted = changed ? null : request;
      if (interrupted) {
        interrupted.marker = await trial.failed.keep(state, request);
        if (!interrupted.marker) trial.incident?.('volatile', next.entries.length);
      }
      render();
      setHeadingFocus(banner.firstChild);
      return;
    }
    // Keep an unsaved basket usable in memory. Never show a receipt, a reset
    // or a changed catalogue on a failed transaction. Preserve form inputs.
    if (draftEdits.includes(action.type) && !(error instanceof Outdated || error instanceof Unreadable)) {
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
  navigate(page, params, focusId, action.type !== 'method' || !action.method);
  if (draftEdits.includes(action.type)) {
    const { method, lines } = state.draft;
    const amount = method ? quote(state, method, lines).amount : total(lines);
    const changed = action.type !== 'quantity' ? '' : action.qty ?
      lines[action.index].name + ' · ' + action.qty + '×. ' : 'Položka odebrána. ';
    announcement.textContent = changed + 'Celkem ' + money(amount);
  }
}

document.addEventListener('click', event => {
  previousTap = event.detail ? { x: event.clientX, y: event.clientY } : null;
}, true);

main.addEventListener('change', event => {
  if (document.querySelector('#replace[aria-invalid]') &&
      (event.target.type === 'radio' || event.target.type === 'checkbox')) clearError();
});

window.addEventListener('popstate', event => {
  if (!state || busy || interrupted || trial?.session?.locked()) return;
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
  if (trial?.live && route?.page === 'confirm' && !busy && !interrupted && !trial.session.locked()) {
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

async function start() {
  prepareOffline().catch(() => setOffline('unavailable'));
  try {
    state = await localData();
  } catch (error) {
    problem = error instanceof Unreadable || error instanceof Outdated ? error : { initial: true };
    if (guarded) return trial.session.lock('storage');
    state = trial ? trial.init(samples()) : samples();
  }
  if (trial?.failed && !problem) {
    try {
      interrupted = await trial.failed.restore(state);
      if (interrupted) {
        problem = new Error('Payment not saved');
        trial.incident?.('restored', interrupted.next.entries.length);
      }
    } catch (error) {
      // The standard trial also works without localStorage on a fresh
      // phone. Never ignore an unreadable marker or a possible payment.
      const empty = !state.draft.method && !state.entries.length;
      if (guarded || !empty || error.name !== 'SecurityError') return trial.session.lock('register');
    }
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
    return navigate('tools', { section: 'service' }, null, true, true);
  }
  navigate(home(), { resumed: state.draft.lines.length > 0 }, null, true, true);
}
start();
