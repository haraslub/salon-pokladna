import { itemById, MAX_QTY, METHODS, quote, signedAmount } from '../app/model.js';
import { clock, money, priceFrom } from '../app/money.js';
import { icon } from '../app/icons.js';
import { back, box, button, h, heading, itemLines, notice, priceClass, reviewed, roundingRow, row, span, text, title } from '../app/ui.js';

function panel(label, amount, method, art, style) {
  return box('sale-panel ' + style, icon(art), title(label),
    text(money(amount), 'amount ' + priceClass(amount)), text(method, 'bold'));
}

export function savedSale({ state, go }, entry) {
  const { id, method } = entry;
  const waiting = method === 'qr' && state.paymentChecks.findLast(check => check.id === id)?.result !== 'matched';
  return [
    waiting ? panel('Platba neověřena', signedAmount(entry), 'QR', 'wait', 'attention') :
      panel('Prodej uložen', signedAmount(entry), METHODS[method], 'check', 'positive'),
    waiting && text('Prodej uložen. Peníze znovu nevybírejte.', 'center bold'),
    button([icon('receipt'), 'Účtenka č. ' + id], () => go('receipt', { id })),
    reviewed([icon('plus'), 'Nový prodej'], () => go('sale'), 'primary next-sale')
  ];
}

export function lastSale({ state }) {
  const last = state.entries.at(-1);
  return last && box('recent-sale', row('Poslední prodej', signedAmount(last), 'bold'),
    box('row', span('', METHODS[last.method] + ' · ' + clock(last.savedAt)), span('', 'Účtenka č. ' + last.id)));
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
  return [title('Co chcete upravit?'),
    ctx.state.draft.lines.map((line, index) =>
      button([span('grow', line.qty + ' × ' + line.name), money(line.qty * line.price), icon('edit')],
        () => ctx.go('sale', { editing: true, index }), 'select-row')),
    back(() => ctx.go('sale'))];
}

function favourites({ state, go, save }) {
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
    three.setAttribute('aria-pressed', slots === 3);
    five.setAttribute('aria-pressed', slots === 5);
    preview.replaceChildren(...ids.slice(0, slots).map((id, i) => {
      const item = itemById(state, id);
      return button([icon(item.icon ?? (item.kind === 'product' ? 'bottle' : 'lotus')), item.name, icon('edit')], () => {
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
    options.hidden = true;
  }
  paint();
  return [title('Oblíbené položky'), text('Kolik oblíbených chcete zobrazit?'),
    box('pair slot-count', three, five),
    state.items.length < 5 && text('Pro pět oblíbených doplňte ceník.', 'hint'),
    text('Klepnutím můžete položku vyměnit.', 'hint'), preview, options,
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

function confirm({ state, route, go, save, incident }) {
  const { lines, method } = state.draft;
  const { amount, rounding } = quote(state, method, lines);
  const qr = method === 'qr';
  const review = box('sheet stack', itemLines(lines), roundingRow(rounding), row('Celkem', amount, 'sum'));
  const finish = () => save({ type: 'confirm' }, 'result', { id: state.entries.length + 1 });
  const ask = () => go('confirm', { resumed: true });
  if (route.paused) return [
    panel('Prodej pozastaven', amount, METHODS[method], 'wait', 'attention'),
    text('Peníze znovu nevybírejte.', 'bold center'),
    text(qr ? 'Ověřte platbu v bance.' : 'Ověřte, zda už máte peníze.', 'center'),
    callForHelp(() => incident('help')),
    button('Zpět ke kontrole', ask)
  ];
  if (route.paid) return [title('Zkontrolujte prodej'), review, notice('Peníze znovu nevybírejte.', 'attention'),
    reviewed('Uložit bez další platby', finish), back(ask)];
  if (route.resumed) return [title('Rozdělaný prodej'), review,
    heading(qr ? 'Zadala zákaznice platbu?' : 'Máte už peníze?'),
    button('Nevím · pozastavit', () => go('confirm', { paused: true }), 'call'),
    reviewed(qr ? 'Ano, zadala' : 'Ano, peníze mám', () => go('confirm', { paid: true }), ''),
    reviewed(qr ? 'Ještě nezadala' : 'Ještě nezaplatila',
      () => save({ type: 'method', method: null }, 'sale'), '')];
  return [title(METHODS[method]), review,
    qr && box('practice-code', icon('qr'), 'Zkouška · neplatit'),
    text(qr ? 'Zadala zákaznice platbu?' : 'Máte už peníze?', 'bold center'),
    reviewed([icon('check'), qr ? 'Platba zadána' : 'Převzala jsem ' + money(amount)], finish),
    back(() => go('sale', { editPayment: true }), 'Upravit prodej')];
}

export const screens = { units, favourites, priceReview, confirm };
