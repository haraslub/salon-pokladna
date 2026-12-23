import { day, InputError } from './money.js';
import { paymentClock, paymentDate, paymentTime } from './payment-time.js';
import { paymentReview } from './checkout.js';
import { back, box, form, h, itemLines, notice, reviewed, roundingRow, row, text, title } from './ui.js';

// A method is on disk before the collection instruction or code appears.
// Reopening proves neither payment nor non-payment. Never use the time of
// the draft, a reload or a retry as evidence of when money changed hands.
export function recoverPayment({ state, route, go, save, showError }, amount, rounding) {
  const { lines, startedAt, method, corrects } = state.draft;
  const qr = method === 'qr';
  const review = box('sheet', corrects && text('Oprava prodeje č. ' + corrects),
    itemLines(lines), roundingRow(rounding), row(qr ? 'QR platba' : 'Hotově', amount, 'sum'));
  const start = () => go('confirm', { resumed: true });
  const enterTime = () => go('confirm', { resumed: true, recovery: true });
  if (!route.recovery || !startedAt) {
    return [
      title('Rozdělaný prodej'), review,
      notice(qr ? 'Už zákaznice zadala platbu?' : 'Už zákaznice zaplatila?', 'attention'),
      text(startedAt ? 'Pokud si nejste jistá, peníze znovu nevybírejte. Zavolejte podpoře.' :
        'Pokud ano nebo si nejste jistá, peníze znovu nevybírejte. Zavolejte podpoře.'),
      startedAt && reviewed(qr ? 'Ano, platbu zadala' : 'Ano, peníze mám', enterTime, ''),
      reviewed(qr ? 'Platbu ještě nezadala' : 'Ještě nezaplatila',
        () => save({ type: 'method', method }, 'confirm'), ''),
      back(() => go('sale', { editPayment: true }), 'Upravit prodej')
    ];
  }
  const { paidAt } = route;
  if (paidAt !== undefined) {
    return [
      title('Zkontrolujte prodej'), review, text(day(paidAt) + ' · ' + paymentClock(paidAt), 'bold'),
      notice('Peníze znovu nevybírejte. Pokud už jste prodej zaevidovala jinde, neukládejte ho.', 'attention'),
      paymentReview(reviewed('Uložit bez další platby', () => save({ type: 'confirm', paidAt }, 'result',
        { id: state.entries.length + 1 }))),
      back(enterTime, 'Opravit čas'), back(start, 'Zpět k prodeji')
    ];
  }
  return timeForm(qr ? 'Kdy zákaznice zadala platbu?' : 'Kdy jste převzala peníze?',
    startedAt, showError, start, at => go('confirm', { resumed: true, recovery: true, paidAt: at }));
}

export function recoverRefund({ state, route, go, save, showError }, review, cancel) {
  const { id, amounts, startedAt } = state.cashRefund;
  const action = { type: 'refund', id, amounts };
  const start = () => go('returnReview', { action, resumed: true });
  const enterTime = () => go('returnReview', { action, resumed: true, recovery: true });
  const { paidAt } = route;
  if (!route.recovery) return [
    title('Už jste vrátila peníze?'), text('Z prodeje č. ' + id), review,
    text('Peníze znovu nevracejte. Pokud si nejste jistá, zavolejte podpoře.'),
    reviewed('Peníze jsem už vrátila', enterTime, ''), reviewed('Peníze jsem nevrátila', cancel, '')
  ];
  if (paidAt !== undefined) return [
    title('Zkontrolujte vrácení'), text('Z prodeje č. ' + id), review,
    text(day(paidAt) + ' · ' + paymentClock(paidAt), 'bold'),
    notice('Peníze znovu nevracejte. Pokud už jste vrácení zaevidovala jinde, neukládejte ho.', 'attention'),
    paymentReview(reviewed('Uložit vrácení', () => save({ ...action, paidAt }, 'result',
      { id: state.entries.length + 1 }))),
    back(enterTime, 'Opravit čas'), back(start, 'Zpět k vrácení')
  ];
  return timeForm('Kdy jste vrátila peníze?', startedAt, showError, start,
    at => go('returnReview', { action, resumed: true, recovery: true, paidAt: at }));
}

// A restart across midnight usually leaves only two possible days. Use
// large Czech choices independent of the phone's date input format.
function dateField(first, last) {
  const start = Date.parse(first);
  const end = Date.parse(last);
  const oneDay = 86400000;
  if (end < start || end - start > 2 * oneDay) {
    return h('label', { class: 'field' }, 'Datum platby', h('input', {
      type: 'date', min: first, max: last, id: 'paid-day', name: 'day', required: true
    }));
  }
  const dates = [];
  for (let at = start; at <= end; at += oneDay) {
    dates.push(h('label', { class: 'checkbox' }, h('input', {
      type: 'radio', id: at === start ? 'paid-day' : undefined,
      name: 'day', value: paymentDate(at), required: true
    }), day(at)));
  }
  return h('fieldset', { class: 'sheet' }, h('legend', {}, 'Datum platby'), dates);
}

function timeForm(question, startedAt, showError, start, accept) {
  const first = paymentDate(startedAt);
  const last = paymentDate(Date.now());
  return [
    title(question),
    text('Pokud přesný čas neznáte, nehádejte. Zavolejte podpoře.'),
    form([
      first === last ? text(day(startedAt), 'bold') : dateField(first, last),
      h('label', { class: 'field' }, 'Čas platby v Praze',
        h('input', { type: 'text', id: 'paid-time', name: 'time', inputMode: 'numeric', autocomplete: 'off',
          enterKeyHint: 'done', required: true, 'aria-describedby': 'time-hint' })),
      h('p', { class: 'hint', id: 'time-hint' }, 'Hodiny, minuty a sekundy. Pro 14:30:05 napište 143005.')
    ], 'Zkontrolovat', data => {
      const date = first === last ? first : data.get('day');
      if (!date || date < first || date > last) {
        return showError(new InputError('Vyberte den této platby.', 'paid-day'));
      }
      const at = paymentTime(date, data.get('time').trim(), startedAt, Date.now());
      if (at === null) {
        return showError(new InputError('Čas nesouhlasí s prodejem. Zkontrolujte ho nebo zavolejte podpoře.', 'paid-time'));
      }
      accept(at);
    }),
    back(start)
  ];
}
