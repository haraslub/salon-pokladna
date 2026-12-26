import { trial } from './mode.js';
import { itemById, KINDS, MAX_QTY, METHODS, quote, recentEntries } from './model.js';
import { money, priceFrom, priceInput, total } from './money.js';
import { icon } from './icons.js';
import { back, box, button, form, h, heading, itemLines, lineLabel, nameField, notice, priceClass, priceField, reduction, reviewed, roundingRow, row, span, text, title } from './ui.js';
import { entryButton } from './review.js';

const screenReaderTitle = value => h('h1', { class: 'sr', tabIndex: -1 }, value);

function tile({ name, price, icon: drawing, kind }, onclick) {
  return button([
    span('tile-art', icon(drawing ?? (kind === 'product' ? 'bottle' : 'lotus'), 'drawing'),
      icon(price ? 'plus' : 'next', 'tile-action')),
    span('tile-name', name), price && span('tile-price', money(price))
  ], onclick, 'tile ' + kind);
}

function selectItem({ state, go, save }, id) {
  if (trial?.cashier) {
    const index = state.draft.lines.findIndex(line => line.itemId === id && !line.originalPrice);
    if (index >= 0) return go('sale', { editing: true, index });
    if (itemById(state, id).kind === 'product') return go('units', { id });
  }
  return save({ type: 'add', id }, 'sale');
}

function picker(ctx) {
  const { go, state } = ctx;
  const adding = state.draft.lines.length > 0;
  const custom = tile({ name: 'Jiná částka', icon: 'calculator', kind: 'custom' }, () => go('custom'));
  const tiles = state.favourites.map(id => tile(itemById(state, id), () => selectItem(ctx, id)));
  if (trial?.cashier || tiles.length < 4) tiles.push(custom);
  const open = recentEntries(state).filter(entry => entry.status !== 'saved');
  return [
    adding && back(() => go('sale'), 'Zpět k prodeji'),
    adding ? title('Co ještě přidat?') : screenReaderTitle('Výběr položek'),
    !adding && open.length > 0 && entryButton(ctx, open[0]),
    !adding && open.length > 1 && button('Další nedokončené prodeje', () => go('overview')),
    box('pair tiles', tiles),
    !trial?.cashier && state.favourites.length === 4 && button([icon('calculator'), 'Jiná částka'], () => go('custom')),
    button([icon('book'), span('grow', 'Další služby a produkty'), icon('next')], () => go('list'), 'category'),
    adding && row('Celkem', total(state.draft.lines), 'sum'),
    !adding && trial && trial.awaitingTransfers(ctx),
    !adding && trial?.cashier && trial.lastSale(ctx)
  ];
}

function list(ctx) {
  const { state, go } = ctx;
  return [
    back(() => go(state.draft.lines.length ? 'pick' : 'sale')), screenReaderTitle('Služby a produkty'),
    Object.entries(KINDS).map(([kind, label]) => {
      const items = state.items.filter(i => i.kind === kind);
      return items.length > 0 && [heading(label), items.map(item =>
        button([span('line-name', item.name), span('cost', money(item.price)), icon('plus')],
          () => selectItem(ctx, item.id), 'select-row'))];
    }),
    !state.items.length && [text('Zatím tu nic není.'), !trial?.cashier && button('Otevřít ceník', () => go('catalog'))]
  ];
}

function custom({ go, save }) {
  const name = nameField(trial?.salon ? 'Název na účtenku' : 'Název (nepovinný)',
    { placeholder: 'Třeba masáž', required: !!trial?.salon });
  return [
    back(() => go('pick')), title('Jiná částka'),
    form([name, priceField('Kolik Kč?')], 'Přidat k prodeji', data =>
      save({ type: 'custom', name: data.get('name'), price: data.get('price') }, 'sale')),
    text('Jen pro tento prodej. Do ceníku se nic nepřidá.', 'hint')
  ];
}

function discount({ state, route, go, save }) {
  const { lines } = state.draft;
  const { index } = route;
  const leave = back(() => go('sale'), 'Zpět k prodeji');
  if (index === undefined) {
    return [leave, title('Na co dát slevu?'),
      lines.map((line, i) => button([span('line-name', line.name), money(line.price * line.qty)],
        () => go('discount', { index: i }), 'select-row'))];
  }
  const line = lines[index];
  const original = line.originalPrice ?? line.price;
  const existing = original - line.price;
  const field = priceField(line.qty > 1 ? 'Sleva na jeden kus v Kč' : 'Sleva v Kč', existing ? priceInput(existing) : '');
  const output = h('output', { class: 'bold' });
  const input = field.querySelector('input');
  function preview() {
    try {
      const amount = input.value.trim() ? priceFrom(input.value) : 0;
      output.textContent = amount < original ? 'Po slevě ' + money((original - amount) * line.qty) : '';
    } catch { output.textContent = ''; }
  }
  input.addEventListener('input', preview);
  preview();
  return [
    leave, title('Sleva'),
    box('sheet', row(line.name, original * line.qty),
      line.qty > 1 && text(line.qty + ' × ' + money(original) + ' před slevou', 'hint')),
    form([field, output], 'Použít slevu', data =>
      save({ type: 'discount', index, amount: data.get('price') }, 'sale')),
    existing > 0 && button('Zrušit slevu', () => save({ type: 'discount', index, amount: null }, 'sale')),
    text('Cena v ceníku zůstane stejná.', 'hint')
  ];
}

function basketLine({ save, state }, line, index) {
  const { name, price, qty } = line;
  const less = qty === 1 ? 'Odebrat' : 'Méně';
  const adjust = (delta, label) => {
    const id = 'line-' + index + '-' + delta;
    const next = qty + delta;
    const keepFocus = delta > 0 ? next < MAX_QTY : next > 1;
    const control = button([icon(delta > 0 ? 'plus' : 'minus'), label],
      () => save({ type: 'quantity', index, qty: next }, 'sale', { editing: true }, keepFocus ? id : null),
      'quantity', { 'aria-label': label + ' · ' + lineLabel(state.draft.lines, index), id, 'aria-describedby': 'qty-' + index,
        disabled: delta > 0 && qty === MAX_QTY });
    // At one unit this control deletes a line. A second tap in the same
    // spot must not remove another item as the basket reflows.
    if (!next) control.dataset.review = '';
    return control;
  };
  return box('basket-line',
    row(name, qty * price, 'bold'),
    reduction(line),
    qty > 1 && text(qty + ' × ' + money(price), 'hint'),
    box('quantities', adjust(-1, less), h('strong', { id: 'qty-' + index }, qty + '×'), adjust(1, 'Více')));
}

function payment({ save }, method) {
  const primary = ['cash', 'qr'].includes(method);
  // A fresh tap can open the trial code. Reopening a draft still starts at review.
  const next = method === 'qr' && trial?.screens.qrPreview ? 'qrPreview' : 'confirm';
  return reviewed([primary && icon(method), METHODS[method]],
    () => save({ type: 'method', method }, next), primary ? 'primary payment ' + method : '');
}

function basket(ctx) {
  const { state, go, route } = ctx;
  const { lines, corrects } = state.draft;
  const amount = total(lines);
  if (trial?.cashier && route.editing) return trial.editBasket(ctx);
  return [
    route.resumed && box('notice resumed', icon('bag'), 'Rozdělaný prodej'),
    corrects && text('Oprava prodeje č. ' + corrects, 'bold'),
    box('sheet checkout-total',
      !route.editing && lines.map(line => {
        const name = (line.qty > 1 ? line.qty + ' × ' : '') + line.name;
        return [lines.length === 1 ? text(name, 'bold') : row(name, line.qty * line.price), reduction(line)];
      }),
      h('h1', { class: 'row sum', tabIndex: -1 }, 'Celkem',
        h('strong', { class: priceClass(amount) }, money(amount)))),
    box('pair payments', payment(ctx, 'cash'), (!trial?.salon || trial.hasQr) && payment(ctx, 'qr')),
    !trial?.salon && h('details', { class: 'other-payments' },
      h('summary', {}, 'Další způsoby platby', icon('down')),
      box('stack', ['card', 'bank', 'other'].map(method => payment(ctx, method)))),
    box('stack order-actions',
      route.editing ? box('sheet', lines.map((line, i) => basketLine(ctx, line, i)).reverse()) :
        button([icon('plus'), 'Přidat další položku'], () => go('pick')),
      trial?.cashier ? button([icon('edit'), 'Upravit'], () =>
        go('sale', { editing: true, index: lines.length === 1 ? 0 : undefined })) :
      box('pair',
        route.editing ? button([icon('check'), 'Hotovo'], () => go('sale')) :
          button([icon('edit'), 'Upravit'], () => go('sale', { editing: true })),
        button([icon('percent'), 'Sleva'], () => go('discount', lines.length === 1 ? { index: 0 } : {}))),
      button([icon('close'), 'Zrušit prodej'], () => go('clear'), 'danger cancel-sale'))
  ];
}

function confirm(ctx) {
  const { state, go, save, route } = ctx;
  const { lines, method, corrects } = state.draft;
  if (trial?.salon) {
    if (ctx.dirty) return [title('Zatím nevybírejte peníze.'), row('Celkem', total(lines), 'sum')];
    const qr = method === 'qr';
    const { amount, rounding } = quote(state, method, lines);
    if (route.resumed && trial.live) return trial.recoverPayment(ctx, amount, rounding);
    return [
      route.resumed && notice('Tento prodej ještě není potvrzený.', 'attention'),
      !qr && !trial.live && notice('Zkouška s úřadem. Bez platby.', 'attention'),
      qr ? h('h1', { class: 'row sum', tabIndex: -1 }, 'QR',
        h('strong', { class: priceClass(total(lines)) }, money(total(lines)))) : title('Hotově'),
      corrects && text('Oprava prodeje č. ' + corrects),
      !qr && box('sheet', itemLines(lines), roundingRow(rounding), row('Celkem', amount, 'sum')),
      trial.paymentReview(qr ? trial.qrOption(ctx) : [
        trial.live && text('Potvrďte po převzetí peněz.'),
        reviewed([icon('check'), trial.live ? 'Peníze jsem převzala' : 'Potvrdit zkoušku'],
          () => save({ type: 'confirm' }, 'result', { id: state.entries.length + 1 }), 'primary')
      ]),
      back(() => go('sale', { editPayment: true }), 'Upravit prodej'),
      qr && h('details', {}, h('summary', {}, 'Ukázat položky', icon('down')), box('sheet', itemLines(lines)))
    ];
  }
  return [
    route.resumed && box('notice resumed', icon('bag'), 'Prodej ještě není potvrzený.'),
    title('Je vše správně?'),
    corrects && text('Oprava prodeje č. ' + corrects),
    box('sheet', itemLines(lines), row('Celkem', total(lines), 'sum'),
      box('pay-label', ['cash', 'qr'].includes(method) && icon(method), METHODS[method])),
    trial && method === 'qr' && trial.qrOption(ctx),
    trial ? text(method === 'qr' ? 'Částku odešleme do testu EET. QR kód nepotvrzuje přijetí peněz.' :
      'Částku odešleme do testu EET. Peníze se neposílají.', 'hint') :
      text(method === 'qr' ? 'Jen nanečisto. QR kód se nevytvoří a peníze se nepošlou.' : 'Jen nanečisto. Nic se neodesílá.', 'hint'),
    reviewed([icon('check'), 'Potvrdit prodej'], () => save({ type: 'confirm' }, 'result',
      { id: state.entries.length + 1 }), 'primary'),
    back(() => go('sale'), 'Upravit prodej')
  ];
}

function clear({ state, go, save }) {
  return [
    title('Zrušit celý prodej?'),
    text('Rozdělaný prodej za ' + money(total(state.draft.lines)) + ' se smaže.'),
    button('Pokračovat v prodeji', () => go('sale'), 'primary'),
    reviewed('Ano, zrušit prodej', () => save({ type: 'clear' }, 'sale'), 'danger')
  ];
}

function home(ctx) {
  const { state, go, save } = ctx;
  const { lines, corrects } = state.draft;
  const setup = trial?.setup?.(ctx);
  if (setup) return setup;
  return [
    trial?.salon && !trial.live && !trial.cashier && notice('Zkouška s úřadem. Bez plateb.', 'attention'),
    trial && (!lines.length || trial.salon) && trial.summary(true),
    state.simulation !== 'saved' && button([icon('warning'),
      state.simulation === 'pending' ? 'Zkouška čekání' : 'Zkouška zamítnutí', icon('next')],
    () => go('tools'), 'attention'),
    !lines.length && corrects && [notice('Oprava prodeje č. ' + corrects, 'attention'),
      button('Zrušit opravu', () => save({ type: 'clear' }, 'sale'))],
    lines.length ? basket(ctx) : picker(ctx)
  ];
}

export const selling = { sale: home, pick: picker, list, custom, discount, confirm, clear };
