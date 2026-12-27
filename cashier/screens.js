import { itemById, MAX_QTY, METHODS, quote, signedAmount } from '../app/model.js';
import { clock, day, money, priceFrom } from '../app/money.js';
import { isTransfer, lastChecks, transferLabel, waitingForCheck } from '../app/transfers.js';
import { icon } from '../app/icons.js';
import { back, box, button, h, heading, itemLines, notice, priceClass, reviewed, roundingRow, row, span, text, title } from '../app/ui.js';

function panel(label, amount, method, art, style) {
  return box('sale-panel ' + style, icon(art), title(label),
    text(money(amount), 'amount ' + priceClass(amount)), text(method, 'bold'));
}

export function savedSale({ go }, entry) {
  const { id, method } = entry;
  return [
    panel(entry.corrects ? 'Oprava uložena' : 'Prodej uložen', signedAmount(entry), METHODS[method], 'check', 'positive'),
    method === 'qr' && text('Peníze znovu nevybírejte.', 'center bold'),
    button([icon('receipt'), 'Účtenka č. ' + id], () => go('receipt', { id })),
    reviewed([icon('plus'), 'Nový prodej'], () => go('sale'), 'primary next-sale')
  ];
}

const incomingQr = entry => entry.type === 'sale' && entry.method === 'qr';
const stamp = entry => day(entry.savedAt) + ' · ' + clock(entry.savedAt);
const transferType = entry => METHODS[entry.method] + ' · ' +
  ({ sale: 'Prodej', reverse: 'Storno', refund: 'Vrácení' })[entry.type];

function pendingTransfers(state, checks = lastChecks(state)) {
  return state.entries.filter(entry => waitingForCheck(entry, checks.get(entry.id)));
}

// Only show this reminder between sales, never in the receipt list or at checkout.
export function awaitingTransfers({ state, route, go }) {
  if (route.page !== 'sale' || state.draft.lines.length) return null;
  const pending = pendingTransfers(state);
  const label = pending.every(incomingQr) ? 'QR' : 'Převody';
  return pending.length > 0 && button([icon('wait'), span('grow', label + ' ke kontrole · ' + pending.length), icon('next')],
    () => go('qrChecks'), 'category qr-reminder');
}

function transferRow(entry, open, detail) {
  const amount = signedAmount(entry);
  return button([
    span('grow', span('history-date', stamp(entry)), detail && span('history-date', detail),
      span('history-amount', 'Č. ' + entry.id, h('strong', { class: priceClass(amount) }, money(amount)))),
    icon('next')], open, 'history-item');
}

function qrChecks({ state, route, go, save, incident }) {
  const checks = lastChecks(state);
  const pending = pendingTransfers(state, checks);
  const toSale = () => go('sale');
  const mark = (id, result) => save({ type: 'checkTransfer', id, result }, 'qrChecks',
    result === 'pending' ? { reopened: id } : { checked: id });
  if (route.history) {
    const complete = state.entries.filter(entry => isTransfer(entry) && !waitingForCheck(entry, checks.get(entry.id)));
    const entry = complete.find(e => e.id === route.id);
    if (entry) return [
      back(() => go('qrChecks', { history: true }), 'Zpět na seznam'), title('Kontrola převodu'),
      box('sheet stack', row(transferType(entry) + ' č. ' + entry.id, signedAmount(entry), 'sum'),
        text(stamp(entry)), text(transferLabel(entry, checks.get(entry.id)), 'bold')),
      text('Změní se jen kontrola převodu. Účtenka zůstane stejná.'),
      reviewed('Vrátit ke kontrole', () => mark(entry.id, 'pending'), '')
    ];
    return [back(() => go('tools', { section: 'reports' }), 'Zpět na přehledy'), title('Zkontrolované převody'),
      complete.reverse().map(e => transferRow(e, () => go('qrChecks', { history: true, id: e.id }),
        transferType(e) + ' · ' + transferLabel(e, checks.get(e.id))))];
  }
  const selected = pending.find(entry => entry.id === route.id);
  if (selected) {
    const { id } = selected;
    const incoming = selected.type === 'sale';
    const amount = signedAmount(selected);
    const similar = state.entries.some(other => other.id !== id && isTransfer(other) &&
      day(other.savedAt) === day(selected.savedAt) && signedAmount(other) === amount);
    return [
      back(() => go('qrChecks'), 'Zpět na seznam'),
      title(incoming ? 'Vidíte platbu na účtu?' : 'Odešly peníze z účtu?'),
      box('sheet stack center', text(stamp(selected)), text(money(amount), 'amount ' + priceClass(amount)),
        text(selected.lines.map(line => line.name).join(', '), 'bold'),
        text((incomingQr(selected) ? 'Účtenka' : transferType(selected)) + ' č. ' + id, 'hint'),
        !incoming && text('K prodeji č. ' + selected.refunds)),
      similar && text('Stejná částka se ten den opakuje. Každý převod počítejte jen jednou.', 'bold'),
      text('Nanečisto · bez připojení k bance', 'center hint'),
      button('Zkontroluji později', () => {
        incident('deferred', id);
        if (pending.length > 1) go('qrChecks');
        else toSale();
      }),
      reviewed([icon('check'), incoming ? 'Ano, peníze přišly' : 'Ano, peníze odešly'], () => mark(id, 'matched')),
      h('details', {}, h('summary', {}, incoming ? 'Peníze nepřišly' : 'Peníze neodešly', icon('down')),
        text('Pokud na převod ještě čekáte, zvolte „Zkontroluji později“. Účtenka se nezmění.'),
        reviewed('Ukončit kontrolu bez převodu', () => mark(id, 'none'), ''))
    ];
  }
  const last = state.paymentChecks?.at(-1);
  const checked = last && last.result !== 'pending' && last.id === route.checked && state.entries[last.id - 1];
  const qrOnly = pending.every(incomingQr) && (!checked || incomingQr(checked));
  return [
    back(toSale, 'Zpět k prodeji'), title(qrOnly ? 'QR platby' : 'Převody'),
    checked && notice('Účtenka č. ' + last.id + ' · ' + (last.result === 'none' ?
      transferLabel(checked, last) : checked.type === 'sale' ? 'přijetí potvrzeno' : 'vrácení potvrzeno') + '.',
    last.result === 'none' ? 'attention' : 'positive'),
    !pending.length && [
      text(qrOnly ? 'Všechny QR platby jsou zkontrolované.' : 'Všechny převody jsou zkontrolované.'),
      button('Hotovo', toSale, 'primary')
    ],
    checked && button([icon('undo'), 'Vrátit ke kontrole'], () => mark(last.id, 'pending')),
    route.reopened && text('Účtenka č. ' + route.reopened + ' je zpět v seznamu.'),
    pending.length > 0 && [
      text('Až budete mít čas, porovnejte platby s výpisem z účtu.'),
      heading('Ke kontrole · ' + pending.length),
      pending.map(entry => transferRow(entry, () => go('qrChecks', { id: entry.id }),
        !qrOnly && transferType(entry)))
    ]
  ];
}

export function failurePanel({ next, marker }, retry) {
  const entry = next.entries.at(-1);
  return h('section', { class: 'stack', role: 'alert', tabIndex: -1 },
    panel('Prodej neuložen', signedAmount(entry), METHODS[entry.method], 'warning', 'unsaved'),
    text('Peníze znovu nevybírejte.', 'center bold'),
    text('Nechte Salon otevřený. Zkuste uložit stejný prodej znovu.', 'center'),
    !marker && notice('Prodej je jen v tomto okně.', 'attention'),
    reviewed([icon('undo'), 'Zkusit uložit'], retry),
    text('Pokud to nejde, uvolněte místo v telefonu. Data Salonu nemažte.', 'hint'));
}

function units({ route, state, go, save }) {
  const { index, id } = route;
  const adding = index === undefined;
  const line = adding ? itemById(state, id) : state.draft.lines[index];
  const art = itemById(state, line.itemId ?? id)?.icon || (line.itemId === null ? 'calculator' : 'lotus');
  let qty = line.qty ?? 1;
  const count = h('output', { class: 'unit-count', 'aria-label': 'Počet kusů' });
  const sum = h('strong');
  const accept = reviewed('', () => save(adding ? { type: 'addUnits', id, qty } :
    { type: 'quantity', index, qty }, 'sale'));
  const step = (delta, label) => button(icon(delta === 1 ? 'plus' : 'minus'), () => {
    qty += delta;
    update();
  }, 'step' + (delta === 1 ? ' primary' : ''), { 'aria-label': label });
  const minus = step(-1, 'Méně');
  const plus = step(1, 'Více');
  function update() {
    count.textContent = qty;
    sum.textContent = money(qty * line.price);
    sum.className = priceClass(qty * line.price);
    minus.disabled = qty <= 1;
    plus.disabled = qty >= MAX_QTY;
    const suffix = qty === 1 ? 'kus' : qty <= 4 ? 'kusy' : 'kusů';
    accept.replaceChildren(icon('check'), (adding ? 'Přidat ' : 'Uložit ') + qty + ' ' + suffix);
  }
  update();
  return [
    title('Kolik kusů?'),
    box('sale-panel product-panel positive', icon(art), heading(line.name),
      text(money(line.price), 'amount ' + priceClass(line.price)), text('za kus')),
    box('unit-controls', minus, count, plus),
    box('sheet row sum', 'Celkem', sum), accept,
    back(() => go(adding && state.draft.lines.length ? 'pick' : 'sale')),
    !adding && button([icon('minus'), 'Odebrat položku'], () =>
      save({ type: 'quantity', index, qty: 0 }, 'sale'), 'danger')
  ];
}

export function editBasket(ctx) {
  if (ctx.route.index !== undefined) return units(ctx);
  const { lines } = ctx.state.draft;
  return [title('Co chcete upravit?'),
    lines.map((line, index) => {
      const amount = money(line.qty * line.price);
      const detail = [line.qty > 1 && line.qty + ' × ' + money(line.price),
        line.originalPrice && 'po slevě'].filter(Boolean).join(' · ');
      // Keep the entire visible label in reading order. An ordinal also
      // distinguishes identical rows in the screen reader's controls list.
      return button([span('line-name', line.name, detail && span('history-date', detail)),
        span('cost', amount), icon('edit'), span('sr', 'položka ' + (index + 1))],
      () => ctx.go('sale', { editing: true, index }), 'select-row');
    }),
    back(() => ctx.go('sale'))];
}

function favourites({ state, go, save }) {
  if (state.items.length <= 3) return [
    title('Oblíbené položky'),
    text('První tři položky se zobrazí automaticky. Vlastní částku můžete zadat vždy.'),
    button('Otevřít ceník', () => go('catalog')), back(() => go('practice'))
  ];
  let ids = state.favourites.slice();
  let slots = ids.length;
  const preview = box('pair favourite-preview');
  const choice = n => button(String(n), () => {
    slots = n;
    for (const item of state.items.toSorted((a, b) => Number(b.kind === 'product') - Number(a.kind === 'product'))) {
      if (ids.length >= slots) break;
      if (!ids.includes(item.id)) ids.push(item.id);
    }
    paint();
  }, '', { disabled: state.items.length < n });
  const three = choice(3);
  const five = choice(5);
  const options = box('stack');
  options.hidden = true;
  function paint() {
    const canReplace = state.items.length > slots;
    three.setAttribute('aria-pressed', slots === 3);
    five.setAttribute('aria-pressed', slots === 5);
    preview.replaceChildren(...ids.slice(0, slots).map((id, i) => {
      const item = itemById(state, id);
      const contents = [icon(item.icon ?? (item.kind === 'product' ? 'bottle' : 'lotus')), item.name];
      if (!canReplace) return box('favourite-choice ' + item.kind, contents);
      return button([...contents, icon('edit')], () => {
        options.hidden = false;
        options.replaceChildren(heading('Místo položky „' + item.name + '“'),
          ...state.items.filter(it => !ids.slice(0, slots).includes(it.id)).map(it =>
            button([span('grow', it.name), money(it.price)], () => {
              ids = ids.slice(0, slots);
              ids[i] = it.id;
              paint();
              preview.children[i].focus();
            }, 'select-row')), button('Zrušit', paint));
        options.scrollIntoView({ block: 'nearest' });
      }, 'favourite-choice ' + item.kind);
    }), box('favourite-choice custom', icon('calculator'), 'Jiná částka'));
    hint.hidden = !canReplace;
    options.hidden = true;
  }
  const hint = text('Klepnutím můžete položku vyměnit.', 'hint');
  paint();
  return [title('Oblíbené položky'), text('Kolik oblíbených chcete zobrazit?'),
    box('pair slot-count', three, five),
    state.items.length < 5 && text('Pro pět oblíbených doplňte ceník.', 'hint'),
    hint, preview, options,
    reviewed('Uložit', () => save({ type: 'setFavourites', ids: ids.slice(0, slots) }, 'sale')),
    back(() => go('practice'))];
}

function priceReview({ state, route, go, save }) {
  const { action } = route;
  const item = itemById(state, action.id);
  const price = priceFrom(action.price);
  const delta = Math.round(Math.abs(price - item.price) * 100 / item.price);
  return [title('Změna ceny'),
    box('sheet stack', heading(item.name), action.name.trim() !== item.name && text('Nový název: ' + action.name.trim()),
      row('Původní cena', item.price, 'bold'), row('Nová cena', price, 'bold')),
    delta >= 30 && notice('Cena je o ' + delta + ' % ' + (price < item.price ? 'nižší.' : 'vyšší.'), 'attention'),
    text('Změna platí až pro další prodeje.', 'center'),
    button('Ponechat ' + money(item.price), () => go('catalog', {}, 'item-' + item.id), 'primary'),
    reviewed('Uložit cenu ' + money(price), () => save(action, 'catalog', { savedId: item.id }, 'item-' + item.id), '')];
}

export function callForHelp(onCall) {
  const hint = text('', 'hint center');
  hint.setAttribute('role', 'status');
  return [button([icon('phone'), 'Zavolat pro pomoc'], () => {
    hint.textContent = 'Nanečisto · telefonní hovor se nespustí.';
    onCall();
  }, 'call'), hint];
}

function confirm({ state, route, go, save, incident, hosted }) {
  const { lines, method } = state.draft;
  const { amount, rounding } = quote(state, method, lines);
  const qr = method === 'qr';
  const transfer = qr || method === 'bank';
  const review = box('sheet stack', (route.resumed || route.paid) && heading(METHODS[method]),
    itemLines(lines), roundingRow(rounding), row('Celkem', amount, 'sum'));
  const finish = () => save({ type: 'confirm' }, 'result', { id: state.entries.length + 1 });
  const ask = () => go('confirm', { resumed: true });
  const question = transfer ? 'Potvrdila zákaznice, že platbu odeslala?' :
    method === 'cash' ? 'Máte už peníze?' : 'Proběhla platba?';
  const pause = () => button('Nevím · pozastavit', () => go('confirm', { paused: true }), route.resumed ? 'call' : '');
  if (route.paused) return [
    panel('Prodej pozastaven', amount, METHODS[method], 'wait', 'attention'),
    text('Peníze znovu nevybírejte.', 'bold center'),
    text(transfer ? 'Zeptejte se zákaznice, zda platbu odeslala.' : 'Ověřte, zda už máte peníze.', 'center'),
    hosted ? button('Zavolat pro pomoc', () => go('help'), 'call') : callForHelp(() => incident('help')),
    button('Zpět ke kontrole', ask)
  ];
  if (route.paid) return [title('Zkontrolujte prodej'), review, notice('Peníze znovu nevybírejte.', 'attention'),
    reviewed('Uložit bez další platby', finish), back(ask)];
  if (route.resumed) return [title('Rozdělaný prodej'), review,
    heading(question), pause(),
    reviewed(transfer ? 'Ano, odeslala' : method === 'cash' ? 'Ano, peníze mám' : 'Ano, proběhla',
      () => go('confirm', { paid: true }), ''),
    reviewed(transfer ? 'Ještě neodeslala' : 'Ještě nezaplatila',
      () => save({ type: 'method', method: null }, 'sale'), '')];
  return [title(METHODS[method]), review,
    hosted ? text('Zkouška EET · neplatit', 'center hint') : qr && box('practice-code', icon('qr'), 'Zkouška · neplatit'),
    text(question, 'bold center'),
    reviewed([icon('check'), qr ? 'Ano, odeslala' : 'Převzala jsem ' + money(amount)], finish),
    qr && pause(),
    back(() => go('sale', { editPayment: true }), 'Upravit prodej')];
}

export const screens = { qrChecks, units, favourites, priceReview, confirm };
