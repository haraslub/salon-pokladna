import { trial } from './mode.js';
import { back, box, button, form, h, heading, notice, reviewed, span, text, title } from './ui.js';
import { icon } from './icons.js';
import { OUTCOMES } from './model.js';

// A display preference belongs to this phone, outside sales and backups.
const sizeKey = (trial?.dbName ?? 'salon-practice') + ':large-text';
try {
  document.documentElement.classList.toggle('large-text', localStorage.getItem(sizeKey) === 'yes');
} catch { /* The control also works when storage is unavailable. */ }

function textSize() {
  const root = document.documentElement;
  const result = text('', 'hint');
  result.setAttribute('role', 'status');
  const control = button([span('tile-art', icon('type', 'drawing'), icon('check', 'size-check')), span('tile-name', 'Větší písmo')], () => {
    const large = root.classList.toggle('large-text');
    control.setAttribute('aria-pressed', String(large));
    try {
      localStorage.setItem(sizeKey, large ? 'yes' : 'no');
      result.textContent = '';
    } catch { result.textContent = 'Změna platí jen do zavření Salonu.'; }
    control.scrollIntoView({ block: 'nearest' });
  }, 'tile product size-option', { 'aria-pressed': String(root.classList.contains('large-text')) });
  return { control, result };
}

export function offlineNotice(offline) {
  if (!offline) return text('Pro práci bez internetu ještě není vše připravené.');
  if (offline === 'unavailable') return notice('Pro otevření Salonu teď potřebujete připojení.', 'attention');
  if (offline === 'update') {
    return notice('Nová verze je připravená. Zavřete všechny karty Salonu a znovu ho otevřete.', 'positive update');
  }
  return trial?.session?.readiness() ?? notice('Připraveno i bez internetu');
}

function connection(offline) {
  return offline !== null && h('div', { id: 'offline', role: 'status' }, offlineNotice(offline));
}

function practice({ go, offline }) {
  const size = textSize();
  const link = (art, label, page, style = '') => button([
    span('tile-art', icon(art, 'drawing'), icon('next', 'tile-action')), span('tile-name', label)
  ], () => go(page), 'tile ' + style);
  return [
    back(() => go('sale'), 'Zpět k prodeji'), title('Nastavení'),
    trial && trial.summary(true),
    trial?.cashier ? box('pair preferences', link('edit', 'Ceník', 'catalog'),
      link('star', 'Oblíbené položky', 'favourites', 'product'), size.control,
      link('book', 'Návod', 'guide', 'custom')) :
    box('pair preferences', link('edit', 'Ceník', 'catalog'), size.control,
      link('book', 'Návod', 'guide', 'custom'), link('gear', 'Správa', 'tools', 'admin')),
    trial?.cashier && !trial.salon && button('Další nastavení', () => go('tools')),
    size.result, trial?.session?.signOutButton?.(go),
    box('settings-warning', connection(offline))
  ];
}

function receiptSeller({ state, go, save }) {
  const seller = state.receiptSellers?.at(-1);
  return [
    back(() => go('tools')), title('Údaje na účtence'),
    text('Změny se projeví jen na nových účtenkách.'),
    form([
      h('label', { class: 'field' }, 'Jméno a příjmení nebo název firmy',
        h('textarea', { rows: 2, id: 'seller-name', name: 'name', value: seller?.name ?? '', maxLength: 120, required: true })),
      h('label', { class: 'field' }, 'IČO',
        h('input', { id: 'ico', name: 'ico', value: seller?.ico ?? '', inputMode: 'numeric', required: true }))
    ], 'Uložit', data => save({ type: 'saveSeller', name: data.get('name'), ico: data.get('ico') },
      'tools', { message: 'Údaje na účtence byly uloženy.' })),
    text('Jen na zkoušku. Použijte smyšlené údaje. Budou i ve sdíleném PDF a v záloze.', 'hint')
  ];
}

function tools(ctx) {
  const { state, save, go, offline, route } = ctx;
  return [
    back(() => go('practice'), 'Zpět na nastavení'), title('Správa'),
    route.message && notice(route.message),
    !trial?.salon && trial?.session?.profile !== 'helper' && button('Údaje na účtence', () => go('receiptSeller')),
    trial && trial.tools(ctx),
    state.entries.length > 0 && button('Export pro účetní', () => go('exportRecords')),
    button(trial?.salon ? 'Záloha dat' : 'Záloha a obnova', () => go('backup')),
    trial && [
      heading('Stav EET'), trial.summary(),
      !state.entries.length && text('Zatím žádné prodeje.'),
      trial.reconnect(),
      state.entries.length > 0 && button('Kontrola dne', () => go('daily')),
      button('Diagnostika', () => go('help', { technical: true })),
      trial.screens.lookup && button('Přečíst hlášení', () => go('lookup'))
    ],
    heading('Připojení'), connection(offline),
    !trial && [
      heading('Nanečisto'),
      text('Vše zůstává v tomto prohlížeči. Nic nejde do banky ani na finanční úřad.'),
      heading('Zkusit potíže'),
      text('Vyberte, co se stane při příštím prodeji.'),
      box('stack', Object.entries(OUTCOMES).map(([result, label]) => {
        const selected = state.simulation === result;
        return button([selected && icon('check'), label],
          () => save({ type: 'simulate', result }, 'tools', {}, 'simulate-' + result),
          selected ? 'chosen' : '', { id: 'simulate-' + result, 'aria-pressed': String(selected) });
      })),
      heading('Začít od začátku'),
      button('Smazat celý trénink', () => go('reset'), 'danger')
    ]
  ];
}

function guide({ go }) {
  const label = value => h('strong', {}, value.endsWith('Kč') ? value.replaceAll(' ', '\u00a0') : value);
  const step = (...parts) => h('li', {}, parts);
  return [
    back(() => go('sale'), 'Zpět k prodeji'),
    h('article', { class: 'guide stack' },
      box('guide-logo', icon('lotus'), 'Salon nanečisto'),
      title('Jak na prodej'),
      text('Zkuste si dva prodeje s ukázkovými cenami. Nic se neodesílá.'),
      h('section', { class: 'sheet stack' },
        heading('Ošetření za hotové'),
        h('ol', {},
          step('Klepněte na ', label('Ošetření'), '.'),
          step('Vyberte ', label('Hotově'), '.'),
          step('Sedí ', label('800 Kč'), '? Klepněte na ', label('Potvrdit prodej'), '.')),
        box('notice positive', icon('check'), span('', 'Až uvidíte ', label('Uloženo nanečisto'), ', je hotovo.'))),
      h('section', { class: 'sheet stack' },
        heading('Ošetření a dva krémy'),
        h('ol', {},
          step('Klepněte na ', label('Nový prodej'), ' a pak na ', label('Ošetření'), '.'),
          step('Přes ', label('Přidat další položku'), ' vyberte ', label('Krém'), '.'),
          step('Zvolte ', label('Upravit'), '. U krému klepněte na ', label('Více'), '.'),
          step('Vidíte ', label('1 300 Kč'), '? Zvolte ', label('QR'), ' a pak ', label('Potvrdit prodej'), '.')),
        h('p', {}, 'Oba prodeje najdete v části ', label('Účtenky'), '. Dohromady je to ', label('2 100 Kč'), '.')),
      h('section', { class: 'stack' },
        heading('Když se spletete'),
        h('p', {}, 'Před potvrzením zvolte ', label('Upravit prodej'), '.'),
        h('p', {}, 'Po uložení otevřete ', label('Účtenky'), ' a vyberte prodej. Zvolte ', label('Další'), '.'))),
    button('Vyzkoušet prodej', () => go('sale'), 'primary'),
    button([icon('print'), 'Vytisknout návod'], () => window.print())
  ];
}

function reset({ save, go }) {
  return [
    title('Smazat celý trénink?'),
    text('Zmizí všechny prodeje i změny v ceníku. Vrátí se ukázkové ceny.'),
    text('Toto nejde vzít zpět.', 'bold'),
    button('Všechno ponechat', () => go('practice'), 'primary'),
    reviewed('Ano, vše smazat', () => save({ type: 'reset' }, 'sale'), 'danger')
  ];
}

export const training = { practice, tools, guide, reset, receiptSeller };
