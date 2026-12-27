import { groupIds, itemById, KINDS, MAX_FAVOURITES, mustReplaceFavourite } from './model.js';
import { money, priceFrom, priceInput } from './money.js';
import { icon } from './icons.js';
import { trial } from './mode.js';
import { back, box, button, form, h, heading, nameField, notice, priceField, reviewed, span, text, title } from './ui.js';

const addLabel = { service: 'Přidat službu', product: 'Přidat produkt' };
const editLabel = { service: 'Upravit službu', product: 'Upravit produkt' };
const groupLabel = { ...KINDS, favourites: 'Oblíbené' };

function catalog({ state, go, route }) {
  return [
    back(() => go('practice'), 'Zpět na nastavení'), title('Ceník'),
    route.message && !route.savedId && notice(route.message),
    box('pair', Object.keys(KINDS).map(kind =>
      button([icon('plus'), span('', addLabel[kind])], () => go('edit', { kind }), 'primary'))),
    state.favourites.length > 1 && button([icon('sort'), 'Pořadí oblíbených'],
      () => go('order', { group: 'favourites' })),
    Object.entries(KINDS).map(([kind, label]) => {
      const items = state.items.filter(item => item.kind === kind);
      return [
        box('row', heading(label), items.length > 1 && button([icon('sort'), 'Seřadit'],
          () => go('order', { group: kind }), 'plain', { 'aria-label': 'Seřadit · ' + label })),
        items.length ? box('catalog-list', items.map(({ name, price, id }) =>
          button([span('grow',
            route.savedId === id && span('state-label', icon('check'), 'Uloženo'),
            span('line-name', name), span('catalog-price', money(price),
            state.favourites.includes(id) && span('favourite', icon('star'), span('sr', 'Oblíbené')))),
          span('edit-link', 'Upravit')], () => go('edit', { id, kind }),
          'catalog-item', { id: 'item-' + id }))) : text('Zatím tu nic není.', 'hint')
      ];
    })
  ];
}

function favouriteChoices(state, id) {
  const checked = state.favourites.includes(id) || Boolean(trial?.salon && !id && !state.items.length);
  const full = !checked && state.favourites.length === MAX_FAVOURITES;
  const choices = full && h('fieldset', { hidden: true, class: 'sheet' },
    h('legend', {}, 'Co nahradit v oblíbených?'),
    text('V ceníku zůstane všechno.', 'hint'),
    state.favourites.map((key, index) => h('label', { class: 'checkbox' },
      h('input', { type: 'radio', name: 'replace', id: index === 0 ? 'replace' : null, value: String(key) }),
      itemById(state, key).name)));
  const option = h('label', { class: 'checkbox' },
    h('input', { id: 'favourite', name: 'favourite', type: 'checkbox', checked,
      onchange(event) { if (choices) choices.hidden = !event.target.checked; } }),
    span('', 'Mezi oblíbené', span('hint', 'Na první obrazovku')));
  return [option, choices];
}

function edit({ state, go, save, route }) {
  const { id, kind } = route;
  const item = itemById(state, id);
  const copy = route.copy && itemById(state, route.copy);
  const source = item || copy;
  function submit(data) {
    const action = { type: 'saveItem', id, kind, name: data.get('name'), price: data.get('price'),
      favourite: trial?.cashier ? state.favourites.includes(id) : data.has('favourite'),
      replace: Number(data.get('replace')) };
    if (trial?.cashier && item) {
      let price;
      try { price = priceFrom(action.price); } catch { /* Let the normal field validation explain. */ }
      if (price && price !== item.price && action.name.trim()) return go('priceReview', { action });
    }
    return save(action, 'catalog', { message: 'Uloženo v ceníku', savedId: id ?? state.nextItem },
      'item-' + (id ?? state.nextItem));
  }
  const close = () => go('catalog', {}, item ? 'item-' + id : '');
  return [
    back(close, 'Zpět do ceníku'),
    title(copy ? (kind === 'product' ? 'Kopie produktu' : 'Kopie služby') : item ? editLabel[kind] : addLabel[kind]),
    copy && text('Upravte název nebo cenu. Původní položka zůstane.', 'hint'),
    item && state.draft.lines.some(line => line.itemId === id)
      && text('V rozdělaném prodeji zůstane původní název i cena.', 'hint'),
    form([
      nameField('Název', { value: source?.name ?? '', required: true }),
      priceField('Cena v Kč', source ? priceInput(source.price) : ''),
      !trial?.cashier && favouriteChoices(state, id)
    ], trial?.cashier && item ? 'Zkontrolovat změny' : 'Uložit', submit),
    button('Zrušit změny', close, 'plain'),
    item && button([icon('plus'), 'Vytvořit kopii'], () => go('edit', { copy: id, kind })),
    item && mustReplaceFavourite(state, id) ?
      text('Před smazáním změňte výběr v oblíbených.', 'hint') :
    item && button([icon('trash'), 'Smazat z ceníku'], () => go('remove', { id, kind }), 'danger')
  ];
}

function remove({ state, go, route, save }) {
  const { id, kind } = route;
  const item = itemById(state, id);
  return [
    title('Smazat z ceníku?'),
    box('sheet', heading(item.name), text(money(item.price))),
    text('Starší účtenky zůstanou stejné.'),
    button('Ponechat v ceníku', () => go('edit', { id, kind }), 'primary'),
    reviewed('Ano, smazat', () => save({ type: 'deleteItem', id }, 'catalog', { message: 'Smazáno z ceníku' }), 'danger')
  ];
}

function order({ state, go, route, save }) {
  const { group, ids = groupIds(state, route.group) } = route;
  function move(index, direction) {
    const id = ids[index];
    const target = index + direction;
    const label = direction === -1 ? 'Výš' : 'Níž';
    return button([icon(direction === -1 ? 'up' : 'down'), label], () => {
      const next = ids.slice();
      [next[index], next[target]] = [next[target], next[index]];
      go('order', { group, ids: next }, 'order-' + id);
    }, '', { disabled: target < 0 || target >= ids.length, 'aria-label': label + ' · ' + itemById(state, id).name });
  }
  return [
    back(() => go('catalog'), 'Zpět do ceníku'),
    title(groupLabel[group]),
    ids.map((id, index) => h('section', { class: 'sheet stack', tabIndex: -1, id: 'order-' + id },
      heading((index + 1) + '. ' + itemById(state, id).name),
      box('pair', move(index, -1), move(index, 1)))),
    button('Uložit pořadí', () => save({ type: 'reorder', group, ids }, 'catalog', { message: 'Pořadí uloženo' }), 'primary'),
    button('Zrušit změny', () => go('catalog'), 'plain')
  ];
}

export const catalogue = { catalog, edit, remove, order };
