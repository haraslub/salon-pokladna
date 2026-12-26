import { trial } from './mode.js';
import { back, box, button, form, h, heading, notice, reviewed, span, text, title } from './ui.js';
import { icon } from './icons.js';
import { change, OUTCOMES } from './model.js';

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

function receiptSeller({ state, go, save, showError, clearError }) {
  const seller = state.receiptSellers?.at(-1);
  const panel = box('stack');
  const edit = form([
    h('label', { class: 'field' }, 'Jméno a příjmení nebo název firmy',
      h('textarea', { rows: 2, id: 'seller-name', name: 'name', value: seller?.name ?? '', maxLength: 120, required: true })),
    h('label', { class: 'field' }, 'IČO',
      h('input', { id: 'ico', name: 'ico', value: seller?.ico ?? '', inputMode: 'numeric', required: true }))
  ], trial?.cashier ? 'Zkontrolovat údaje' : 'Uložit', data => {
    const action = { type: 'saveSeller', name: data.get('name'), ico: data.get('ico') };
    const commit = () => save(action, 'tools', { message: 'Údaje na účtence byly uloženy.' });
    if (!trial?.cashier) return commit();
    // Validate without writing the draft to storage or browser history.
    let preview;
    try { preview = change(state, action).receiptSellers.at(-1); }
    catch (error) { return showError(error); }
    clearError();
    const question = heading('Souhlasí údaje?');
    question.tabIndex = -1;
    panel.replaceChildren(question, box('sheet stack', text(preview.name, 'bold'), text('IČO ' + preview.ico)),
      reviewed('Uložit údaje', commit), button('Upravit', () => {
        panel.replaceChildren(edit);
        edit.elements.name.focus();
      }));
    question.focus();
    question.scrollIntoView({ block: 'center' });
  });
  panel.append(edit);
  return [
    back(() => go('tools')), title('Údaje na účtence'),
    text('Změny se projeví jen na nových účtenkách.'), panel,
    text('Jen na zkoušku. Použijte smyšlené údaje. Budou i ve sdíleném PDF a v záloze.', 'hint')
  ];
}

function cashierSettings({ state, go, offline, route }) {
  const start = label => [back(() => go('tools'), 'Zpět na další nastavení'), title(label),
    route.message && notice(route.message)];
  if (route.section === 'checkout') return [
    ...start('Pokladna'),
    button('Údaje na účtence', () => go('receiptSeller')),
    button('Účet pro QR platby', () => go('qrAccount')),
    !trial.supportPhone && button('Telefon na podporu', () => go('contact'))
  ];
  if (route.section === 'reports') return [
    ...start('Přehledy'),
    state.entries.length ? [
      button('Kontrola dne', () => go('daily')),
      button('Export pro účetní', () => go('exportRecords'))
    ] : text('Zatím žádné prodeje.')
  ];
  if (route.section === 'service') return [
    back(() => go('sale'), 'Zpět k prodeji'), title('Údržba telefonu'),
    button('Záloha a obnova', () => go('backup')),
    button('Záznam potíží', () => go('events')),
    button('Diagnostika', () => go('help', { technical: true })),
    trial.session.profile === 'operator' && [
      heading('Stav EET'), trial.summary(),
      state.entries.length ? button('Hlášení za den', () => go('daily', { technical: true })) : text('Zatím žádné prodeje.'),
      trial.reconnect(),
      text('Jen ukázkové prodeje. Částka, čas a čísla záznamu jdou do testu Finanční správy.', 'hint')
    ],
    heading('Připojení'), connection(offline)
  ];
  const group = (section, art, label, description) => button([
    icon(art), span('grow', label, span('hint', description)), icon('next')
  ], () => go('tools', { section }), 'history-item settings-group');
  return [
    back(() => go('practice'), 'Zpět na nastavení'), title('Další nastavení'),
    group('checkout', 'receipt', 'Pokladna', trial.supportPhone ?
      'Údaje na účtence a účet pro QR platby' : 'Údaje na účtence, účet pro QR platby a telefon pro pomoc'),
    group('reports', 'stats', 'Přehledy', 'Kontrola dne a export pro účetní')
  ];
}

function tools(ctx) {
  if (trial?.cashier && !trial.salon) return cashierSettings(ctx);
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
