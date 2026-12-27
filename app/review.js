import { trial } from './mode.js';
import { exportsForReview } from './export.js';
import { balance, correctedLines, dayTotals, entryById, METHODS, quote, recentEntries, refundLines, refundQuote, signedAmount } from './model.js';
import { cashAmount, clock, day, InputError, money, priceFrom, total } from './money.js';
import { icon } from './icons.js';
import { receiptActions } from './share.js';
import { isTransfer, transferLabel } from './transfers.js';
import { back, box, button, form, h, heading, itemDetail, itemLines, itemRow, lineLabel, priceClass, priceField, reviewed, roundingRow, row, span, text, title } from './ui.js';

const labels = { sale: 'Prodej', reverse: 'Storno', refund: 'Vrácení' };
const signs = { pending: 'wait', failed: 'warning', saved: 'check' };
const status = { saved: 'Uloženo', pending: 'Čeká na odpověď', failed: 'Pokus zamítnut' };

function stamp(entry) {
  const time = entry.savedAt ?? entry.createdAt;
  return day(time) + ' · ' + clock(time);
}

function saleStatus(state, entry) {
  const { remaining } = balance(state, entry.id);
  if (!remaining) return 'Stornováno';
  return remaining < signedAmount(entry) ? 'Část vrácena' : status.saved;
}

export function entryButton({ state, go, route, readOnly }, entry, grouped = false) {
  const { id, type, method } = entry;
  const saved = entry.status === 'saved';
  const label = saved && type === 'sale' ? saleStatus(state, entry) : status[entry.status];
  const transfer = trial && !trial.cashier && isTransfer(entry);
  const check = transfer && state.paymentChecks?.findLast(c => c.id === id);
  const when = saved ? entry.savedAt : entry.createdAt;
  return button([
    span('grow',
      span(type === 'sale' ? 'sr' : 'history-title', labels[type] + ' č. ' + id),
      !grouped && span('history-date', day(when)),
      span('history-amount', clock(when), h('strong', { class: priceClass(signedAmount(entry)) }, money(signedAmount(entry)))),
      span('method', METHODS[method], type === 'sale' && span('receipt-id', ' · č. ' + id)),
      label !== status.saved && span('state-label', icon(saved ? 'undo' : signs[entry.status]), label),
      transfer && span(check && check.result !== 'pending' ? 'transfer-ok' : 'transfer-wait', transferLabel(entry, check)),
      trial && !readOnly && (!trial.cashier || route.technical) && trial.status(id),
      !saved && span('edit-link', 'Dokončit')
    ), icon('next')
  ], () => go(saved ? 'receipt' : 'result', { id, count: route.count }), 'history-item ' + entry.status);
}

function totals(state, at = Date.now(), label = 'Celkem') {
  const { net, methods } = dayTotals(state, at);
  return box('sheet summary', row(label, net, 'sum'),
    Object.keys(METHODS).filter(m => m === 'cash' || m === 'qr' || m in methods)
      .map(m => row(METHODS[m], methods[m] ?? 0)));
}

// A day is a view of already committed receipts. Nothing in this view can
// release, delay or batch a transmission.
function daily(ctx) {
  const { state, route, go } = ctx;
  const recent = recentEntries(state);
  const days = [...new Set(recent.map(entry => day(entry.savedAt)))];
  const date = route.date ?? days[0];
  const selected = recent.filter(entry => day(entry.savedAt) === date);
  const index = days.indexOf(date);
  const technical = route.technical;
  const reports = !trial.cashier || technical;
  return [
    back(() => go('tools'), technical ? 'Zpět na údržbu' : trial.cashier ? 'Zpět na přehledy' : 'Zpět do správy'),
    title(technical ? 'Hlášení za den' : 'Kontrola dne'), heading(date),
    totals(state, selected[0].savedAt), reports && trial.summary(false, date),
    reports && text(trial.salon ? 'Prodeje se odesílají hned. Tady zkontrolujete částky.' :
      'Každý prodej se posílá do testu hned. Tady jen kontrolujete částky.', 'hint'),
    index > 0 && button('Novější den', () => go('daily', { technical, date: days[index - 1] })),
    index + 1 < days.length && button('Starší den', () => go('daily', { technical, date: days[index + 1] })),
    heading('Záznamy za den · ' + selected.length),
    selected.map(entry => entryButton(ctx, entry, true)),
    button('Potřebuji pomoc', () => go('help'))
  ];
}

function overview(ctx) {
  const { state, route, go, readOnly } = ctx;
  const recent = recentEntries(state);
  const open = recent.filter(e => e.status !== 'saved');
  const saved = recent.filter(e => e.status === 'saved');
  const today = day(Date.now());
  const todayCount = saved.filter(entry => day(entry.savedAt) === today).length;
  const count = route.count ?? (trial?.cashier ? 10 : Math.min(todayCount, 10));
  let group;
  const rows = saved.slice(0, count).map((entry, index) => {
    const date = day(entry.savedAt);
    const start = date !== group;
    group = date;
    const link = entryButton(ctx, entry, true);
    link.id = 'older-' + index;
    return [start && heading(date === today ? 'Dnes' : date), link];
  });
  return [
    !readOnly && back(() => go('sale'), 'Zpět k prodeji'), title('Účtenky'),
    !trial?.cashier && totals(state, Date.now(), 'Dnes'),
    trial && !readOnly && trial.summary(true),
    trial && !readOnly && trial.awaitingTransfers(ctx),
    open.length > 0 && [heading('Ještě nezapočítáno'), open.map(e => entryButton(ctx, e))],
    (trial?.cashier ? !saved.length : !todayCount) && text('Dnes zatím žádné účtenky.', 'hint'),
    rows,
    saved.length > count && button('Starší účtenky', () => go('overview', { count: count + 10 }, 'older-' + count))
  ];
}

function receiptMenu(ctx, entry, remaining = 0) {
  const { go } = ctx;
  const { id, lines } = entry;
  const transfer = trial && isTransfer(entry);
  if (!transfer && !remaining) return null;
  const partial = remaining < signedAmount(entry);
  const choices = box('sheet stack',
    transfer && button('Kontrola', () => go('checkTransfer', { id })),
    remaining > 0 && [
      partial && row('Zbývá', remaining, 'bold'),
      !partial && button('Opravit cenu', () =>
        go('correctPrice', { id, index: lines.length === 1 ? 0 : undefined })),
      button('Vrátit část', () => go('refund', { id })),
      button(partial ? 'Stornovat zbytek' : 'Stornovat prodej',
        () => go('returnReview', { action: { type: 'reverse', id } }), 'danger')
    ]);
  choices.hidden = true;
  choices.id = 'corrections';
  const toggle = button(['Další', icon('down')], () => {
    choices.hidden = !choices.hidden;
    toggle.setAttribute('aria-expanded', String(!choices.hidden));
    if (!choices.hidden) choices.scrollIntoView({ block: 'nearest' });
  }, 'correction-toggle', { 'aria-expanded': 'false', 'aria-controls': choices.id });
  return [toggle, choices];
}

function result(ctx) {
  const { state, route, go, save } = ctx;
  const entry = entryById(state, route.id);
  const { id, method, type } = entry;
  const saved = entry.status === 'saved';
  const pending = entry.status === 'pending';
  if (trial?.cashier && saved && type === 'sale') return trial.savedSale(ctx, entry);
  const success = trial?.salon ? { sale: 'Prodej uložen', refund: 'Vrácení uloženo', reverse: 'Storno uloženo' } :
    { sale: 'Uloženo nanečisto', refund: 'Vráceno nanečisto', reverse: 'Stornováno nanečisto' };
  return [
    box('result ' + entry.status,
      icon(signs[entry.status], 'result-icon'),
      title(saved ? (entry.corrects ? (trial?.salon ? 'Oprava uložena' : 'Opraveno nanečisto') : success[type]) : status[entry.status]),
      text(money(signedAmount(entry)), 'amount ' + priceClass(signedAmount(entry))),
      text(METHODS[method] + ' · č. ' + id, 'bold'),
      text(stamp(entry), 'hint')),
    saved ? [
      trial ? h('div', { role: 'status' }, trial.status(id)) : text('Nic se neodeslalo.', 'center hint'),
      trial?.salon && trial.localNotice(id),
      trial && trial.reconnect(),
      trial && trial.paymentStatus(ctx, entry),
      reviewed(state.draft.lines.length ? 'Zpět k prodeji' : 'Nový prodej', () => go('sale')),
      button([icon('receipt'), 'Účtenka č. ' + id], () => go('receipt', { id })),
      entry.corrects && button('Původní prodej č. ' + entry.corrects, () => go('receipt', { id: entry.corrects })),
      entry.refunds && button('Původní prodej č. ' + entry.refunds, () => go('receipt', { id: entry.refunds }))
    ] : [
      text('Jen zkouška. Prodej se zatím nepočítá.'),
      box('sheet', itemLines(entry.lines)),
      reviewed(pending ? 'Obnovit odpověď' : 'Zkusit znovu',
        () => save({ type: 'recover', id }, 'result', { id }), 'primary'),
      button('Dokončit později', () => go('sale'))
    ]
  ];
}

function receipt(ctx) {
  const { state, go, route, save } = ctx;
  const entry = entryById(state, route.id);
  const { id, method, lines, type, refunds, corrects } = entry;
  const sale = type === 'sale';
  const source = refunds ?? corrects;
  const info = sale ? balance(state, id) : null;
  const seller = state.receiptSellers?.findLast(item => item.from <= id);
  const link = refunds ? 'K prodeji č. ' + refunds : corrects && 'Oprava prodeje č. ' + corrects;
  // Only these customer-facing fields may leave the receipt view. Never pass
  // the profile, report status, bank details or the rest of the journal.
  const ticket = {
    id, title: 'Účtenka č. ' + id, date: stamp(entry),
    mark: trial?.live ? '' : trial?.salon ? 'ZKOUŠKA · NEPLATNÉ' : 'NANEČISTO',
    seller: trial?.salon ? trial.sellerDetails(id) : seller ? [seller.name, 'IČO ' + seller.ico] : [],
    register: trial?.salon && 'Pokladna ' + state.register,
    kind: !sale && labels[type], link,
    items: lines.map(line => itemDetail(line, sale ? 1 : -1)),
    rounding: entry.rounding, total: signedAmount(entry), method: METHODS[method],
    note: trial?.salon ? !trial.cashier && method === 'qr' && 'Převod ověřte v bance.' : 'Cvičná účtenka. Nepotvrzuje platbu.'
  };
  return [
    back(() => go('overview', { count: route.count }), 'Zpět na účtenky'),
    h('article', { class: 'sheet ticket stack' },
      ticket.mark && span('stamp', ticket.mark),
      ticket.seller.length > 0 && box('seller', ticket.seller.map((line, i) => text(line, i ? '' : 'bold'))),
      title(ticket.title),
      text(ticket.date, 'hint'),
      ticket.kind && heading(ticket.kind),
      link && text(link),
      box('ticket-lines', ticket.items.map(itemRow)),
      roundingRow(ticket.rounding),
      row('Celkem', ticket.total, 'sum'),
      text(ticket.method, 'bold'),
      ticket.register && text(ticket.register, 'hint'),
      ticket.note && text(ticket.note, 'hint')),
    !ctx.readOnly && (trial?.receiptActions ? trial.receiptActions(ticket) : receiptActions(ticket)),
    trial && !ctx.readOnly && !trial.cashier && trial.status(id, { alertsOnly: true }),
    source && button('Původní prodej č. ' + source, () => go('receipt', { id: source })),
    sale && info.remaining < signedAmount(entry) && heading(saleStatus(state, entry)),
    !ctx.readOnly && (trial?.cashier ? button([icon('phone'), 'Potřebuji opravu'], () => {
      trial.incident('correction', id);
      go('help');
    }) :
      receiptMenu(ctx, entry, info?.remaining)),
    sale && [
      !info.remaining && [
        text('Už není co vrátit.', 'hint'),
        !ctx.readOnly && !trial?.cashier && !info.linked.some(e => e.corrects === id) &&
          button('Zadat opravený prodej', () => save({ type: 'reenter', id }, 'sale'), 'primary')
      ],
      info.linked.length > 0 && [heading('Související záznamy'), info.linked.map(e => entryButton(ctx, e))]
    ]
  ];
}

function correctPrice({ state, route, go, showError }) {
  const { id, index } = route;
  const sale = entryById(state, id);
  const leave = back(() => go('receipt', { id }), 'Zpět na účtenku');
  if (index === undefined) {
    return [leave, title('Co chcete opravit?'),
      sale.lines.map((line, i) => button([span('line-name', line.name), money(line.price * line.qty)],
        () => go('correctPrice', { id, index: i }), 'select-row'))];
  }
  const line = sale.lines[index];
  return [
    leave, title('Opravit cenu'), heading(line.name),
    row(line.qty > 1 ? 'Dříve za kus' : 'Původní cena', line.price),
    form(priceField(line.qty > 1 ? 'Správná cena za kus v Kč' : 'Správná cena v Kč', route.price),
      'Zkontrolovat opravu', data => {
        const action = { type: 'correctPrice', id, index, price: data.get('price') };
        try {
          correctedLines(state, action);
          go('checkPrice', { action });
        } catch (error) { showError(error); }
      }),
    text('Cena v ceníku zůstane stejná.', 'hint')
  ];
}

function correctionReview(...contents) {
  return trial?.salon ? trial.paymentReview(...contents) : contents;
}

function checkPrice({ state, route, save, go }) {
  const { action } = route;
  const sale = entryById(state, action.id);
  const lines = correctedLines(state, action);
  const { amount, rounding } = quote(state, sale.method, lines);
  return [
    title('Je oprava správně?'),
    text('Prodej č. ' + sale.id + ' · ' + METHODS[sale.method]),
    box('sheet', itemLines(lines), roundingRow(rounding), row('Původně', signedAmount(sale)), row('Nově', amount, 'sum')),
    correctionReview(
      text('Původní prodej stornujeme a uložíme nový. Peníze se nepřevádějí.'),
      trial && text(trial.salon ? 'Do EET odešleme storno i novou cenu.' : 'Obě částky odešleme do testu EET.', 'hint'),
      reviewed('Potvrdit opravu', () => save(action, 'result', { id: state.entries.length + 2 }))),
    back(() => go('correctPrice', action), 'Změnit cenu'),
    button('Nechat beze změny', () => go('receipt', { id: action.id }), 'plain')
  ];
}

function chooseRefund(ctx, index, amount) {
  const { go, route, state } = ctx;
  const amounts = entryById(state, route.id).lines.map((_, i) => index === i ? amount : 0);
  const action = { type: 'refund', id: route.id, amounts };
  refundLines(state, action);
  if (trial?.live && entryById(state, route.id).method === 'cash' && !trial.unavailable()) {
    return ctx.save({ type: 'beginCashRefund', refund: action }, 'returnReview', { action });
  }
  go('returnReview', { action });
}

function refund(ctx) {
  const { route, state, go } = ctx;
  const { id } = route;
  const { left, returned } = balance(state, id);
  const cash = state.cashRounding && entryById(state, id).method === 'cash';
  return [
    back(() => go('receipt', { id }), 'Zpět na účtenku'),
    title('Co vrátit?'), text('Z prodeje č. ' + id, 'hint'),
    entryById(state, id).lines.map(({ price }, index, lines) => {
      const name = lineLabel(lines, index);
      const amount = Math.min(price, left[index]);
      if (!amount) return null;
      const available = cash ? cashAmount(left[index], returned) : left[index];
      const payout = cash ? cashAmount(amount, returned) : amount;
      if (!available) return null;
      const piece = (amount === price ? '1 × ' : 'Zbytek · ') + money(amount);
      const label = payout === amount ? piece : 'Vrátit ' + money(payout);
      return box('sheet stack',
        heading(name),
        left[index] > price && row('Zbývá', available),
        payout !== amount && text(piece, 'hint'),
        payout > 0 && button(label, () => {
          try { chooseRefund(ctx, index, amount); } catch (error) { ctx.showError(error); }
        }, 'primary', { 'aria-label': label + ' · ' + name }),
        button('Jiná částka', () => go('returnAmount', { id, index }), '', { 'aria-label': 'Jiná částka · ' + name }));
    })
  ];
}

function returnAmount(ctx) {
  const { route, state, go, showError } = ctx;
  const { id, index } = route;
  const { left, returned } = balance(state, id);
  const cash = state.cashRounding && entryById(state, id).method === 'cash';
  const limit = cash ? cashAmount(left[index], returned) : left[index];
  return [
    back(() => go('refund', { id })), title(entryById(state, id).lines[index].name),
    text('Můžete vrátit nejvýše ' + money(limit) + '.'),
    form(priceField(cash ? 'Kolik celých Kč vrátit?' : 'Kolik Kč vrátit?'), 'Zkontrolovat', data => {
      try {
        const amount = priceFrom(data.get('price'));
        if (cash && amount % 100) throw new InputError('Napište celé koruny.', 'price');
        if (amount > limit) throw new InputError('Tolik už vrátit nejde.', 'price');
        chooseRefund(ctx, index, amount === limit ? left[index] : amount);
      } catch (error) {
        showError(error);
      }
    })
  ];
}

function returnReview(ctx) {
  const { state, go, route, save } = ctx;
  const { action } = route;
  const { id } = action;
  const { lines, rounding = 0 } = refundQuote(state, action);
  const reverse = action.type === 'reverse';
  const cash = state.cashRounding && entryById(state, id).method === 'cash';
  const payout = total(lines) - rounding;
  const cancel = () => state.cashRefund ?
    save({ type: 'cancelCashRefund' }, 'receipt', { id }) : go('receipt', { id });
  const confirm = () => save(action, 'result', { id: state.entries.length + 1 });
  if (state.cashRefund && route.resumed) return trial.recoverRefund(ctx,
    box('sheet', itemLines(lines, -1), roundingRow(rounding), row('Hotově', payout, 'sum')), cancel);
  return [
    title(reverse ? 'Potvrdit storno?' : 'Potvrdit vrácení?'),
    text('Z prodeje č. ' + id),
    box('sheet', itemLines(lines, -1), roundingRow(rounding), row('Celkem', -payout, 'sum')),
    text('Původní účtenka zůstane. Vznikne nový záznam.', 'hint'),
    correctionReview(
      trial?.live && cash && !reverse && state.cashRefund && text('V hotovosti vraťte ' + money(payout) + '.', 'bold'),
      trial && text(trial.salon ? (trial.live ? 'Oprava se odešle do EET. Peníze se samy nevrátí.' :
        'Zkouška s úřadem. Peníze nevracejte.') : 'Opravu odešleme do testu EET. Peníze se nevrátí.', 'hint'),
      reviewed(reverse ? 'Potvrdit storno' : 'Potvrdit vrácení', confirm, 'danger solid')),
    state.cashRefund ? reviewed('Peníze jsem nevrátila', cancel, '') : button('Nechat beze změny', cancel)
  ];
}

export const reviewing = { overview, ...(trial && { daily }), ...exportsForReview,
  result, receipt, correctPrice, checkPrice, refund, returnAmount, returnReview };
