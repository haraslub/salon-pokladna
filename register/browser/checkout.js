// Pre-payment checks and limits for the hosted register. New checkout
// actions and previously saved receipts have different availability rules.
import { stage } from './release.js';
import { trial } from './mode.js';
import { adoptHold, live, profile, readiness } from './connection.js';
import { InputError, MAX_RECEIPT, total } from './money.js';
import { signedAmount } from './model.js';
import { validPeriod } from './period.js';
import { box, h, notice, text } from './ui.js';

const paymentViews = new WeakMap();

export function unavailable() {
  // Storage events can arrive after a tap or an offline readiness check.
  // Read the stop synchronously before showing or accepting a payment.
  adoptHold();
  if (trial.session.locked()) return 'Pokladna je uzamčená.';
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

export function updatePayments(resuming = false) {
  document.querySelectorAll('[data-payment-review]').forEach(node => {
    if (resuming) paymentViews.get(node)?.(true);
    else checkPayment(node);
  });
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
