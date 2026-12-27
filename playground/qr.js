// Each hosted cashier can remember a separate destination. The private
// local preview forgets it on reload. Never put it in a route or receipt.
import { trial } from './mode.js';
import { InputError, money, total } from './money.js';
import { paymentGrid, receivingAccount } from './qr-tools.js';
import { back, box, button, form, h, heading, notice, priceClass, reviewed, text, title } from './ui.js';

const key = () => 'salon-' + trial.session.profile + '-qr-v1';
let temporary = null;
let prepared;
export const qrDisplayed = () => prepared?.displayed === true;
const helper = () => trial.session?.profile === 'helper';
const remember = () => ['operator', 'cashier'].includes(trial.session?.profile) && isSecureContext;
const warning = () => notice('Jen zkouška. Platbu v bance neodesílejte.', 'attention');
const readable = domestic => domestic.replace(/([-\/])/g, ' $1 ');

function destination() {
  if (helper()) return null;
  const raw = remember() ? localStorage.getItem(key()) : temporary;
  if (raw === null) return null;
  const account = receivingAccount(raw);
  if (!account || account.iban !== raw) throw new Error('Review QR destination');
  return account;
}

function saveAccount(iban) {
  if (helper() || trial.session?.locked()) throw new Error('Check sign-in');
  if (remember()) {
    if (iban) localStorage.setItem(key(), iban);
    else localStorage.removeItem(key());
    if (localStorage.getItem(key()) !== iban) throw new Error('Storage unavailable');
  } else temporary = iban;
}

function accountText({ domestic, iban }) {
  return box('sheet account-number', heading('Účet příjemce'),
    text(readable(domestic), 'bold'), text(iban.match(/.{4}/g).join(' '), 'hint'));
}

function picture(iban, cents) {
  const { size, cells, quietZone } = paymentGrid(iban, cents);
  const scale = 12;
  const width = (size + quietZone * 2) * scale;
  const code = h('canvas', { width, height: width, role: 'img', class: 'payment-code',
    'aria-label': 'Zkušební QR kód na ' + money(cents) });
  const ctx = code.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, width);
  ctx.fillStyle = '#000';
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (cells[y * size + x]) ctx.fillRect((x + quietZone) * scale, (y + quietZone) * scale, scale, scale);
    }
  }
  return code;
}

// On the simplified phone a saved QR method means a payment could be
// underway. Verify the destination and actually draw the code before
// reaching that boundary. The canvas stays in this window only.
export function prepareQr(state) {
  prepared = null;
  const cents = total(state.draft.lines);
  if (cents > 999_999_999) throw new InputError('Pro QR kód je částka příliš vysoká. Upravte prodej.');
  try {
    const account = destination();
    if (!account) return false;
    prepared = { account, cents, code: picture(account.iban, cents) };
    return true;
  } catch {
    trial.trace('qrError');
    throw new InputError('QR kód nejde zobrazit. Zkontrolujte účet v nastavení.');
  }
}

// Never continue showing a stale QR if another tab changes the account.
window.addEventListener('storage', event => {
  if (!remember() || (event.key !== null && event.key !== key())) return;
  const content = document.querySelector('#qr-content');
  if (content) content.replaceChildren(notice('Účet se změnil. Otevřete tuto stránku znovu.', 'attention'));
});

export function qrAccount({ route, go, save, state, showError }) {
  const fromSale = route.fromSale;
  const settingUp = fromSale && !state.draft.method;
  const leave = () => go(settingUp ? 'sale' : fromSale ? 'confirm' : 'tools');
  if (helper()) return [title('Zkušební účet'), back(leave)];
  const panel = box('stack');
  panel.id = 'qr-content';
  let saved;
  let error;
  try { saved = destination(); }
  catch {
    trial.trace('storage');
    error = notice('Účet nejde načíst. Zkontrolujte úložiště telefonu.', 'danger');
  }

  function apply(value) {
    try {
      saveAccount(value);
      if (settingUp) return value ? save({ type: 'method', method: 'qr' }, 'qrPreview') : leave();
      go(fromSale ? (value ? 'qrPreview' : 'confirm') : 'qrAccount',
        { message: value ? 'Účet byl uložen.' : 'Účet byl odebrán.' });
    } catch {
      trial.trace('storage');
      showError(new InputError('Účet se nepodařilo změnit. Zkontrolujte úložiště telefonu.'));
    }
  }
  function changePage(...children) {
    panel.replaceChildren(...children);
    const first = panel.querySelector('h2');
    first.tabIndex = -1;
    first.focus();
    first.scrollIntoView({ block: 'center' });
  }
  function preview(data) {
    const account = receivingAccount(data.get('account'));
    if (!account) return showError(new InputError('Zkontrolujte číslo účtu i kód banky nebo český IBAN.', 'account'));
    changePage(heading('Souhlasí účet?'), accountText(account),
      text('Porovnejte číslo účtu s údaji ve své bance.'),
      reviewed('Účet souhlasí', () => apply(account.iban)), button('Zadat znovu', edit));
  }
  function edit() {
    changePage(heading('Kam má platba přijít?'), text('Zadejte účet včetně lomítka a kódu banky. Můžete vložit i český IBAN.'),
      form(h('label', { class: 'field' }, 'Číslo účtu nebo IBAN',
        h('input', { id: 'account', name: 'account', type: 'text', maxLength: 40, required: true,
          autocomplete: 'off', spellcheck: false, autocapitalize: 'characters', enterKeyHint: 'done' })),
      'Zkontrolovat účet', preview));
  }
  function remove() {
    changePage(heading('Odebrat účet?'), text('Bez účtu se QR kód nezobrazí. Prodeje zůstanou uložené.'),
      button('Ponechat účet', () => go('qrAccount', { fromSale }), 'primary'),
      reviewed('Ano, odebrat', () => apply(null), 'danger'));
  }
  if (saved) {
    panel.append(accountText(saved), button('Vyzkoušet kód na 1 Kč', () => go('qrPreview', { sample: true, fromSale })),
      button('Změnit účet', edit), button('Odebrat účet', remove, 'plain danger'));
  } else edit();
  return [
    back(leave), title('Účet pro QR platby'),
    route.message && notice(route.message), error,
    text(remember() ? 'Účet uložíme jen v tomto prohlížeči. Do zálohy se nepřenese.' :
      'Účet vydrží jen do zavření nebo obnovení této stránky.'),
    panel, text('Salon nemá přístup do vaší banky.', 'hint')
  ];
}

function qrWarning({ state, ready }) {
  if (!ready) return notice('Nejdřív uložte prodej do telefonu.', 'attention');
  if (total(state.draft.lines) > 999_999_999) return notice('Pro QR kód je částka příliš vysoká.', 'attention');
}

export function qrOption(ctx) {
  return qrWarning(ctx) ?? button('Ukázat QR kód', () => ctx.go('qrPreview'));
}

export function qrPreview(ctx) {
  const { go, route, state, current } = ctx;
  const { sample, fromSale } = route;
  const cents = sample ? 100 : total(state.draft.lines);
  const settingUp = route.setup && !state.draft.method;
  let shown = false;
  const leave = async () => {
    if (sample) return go('qrAccount', { fromSale });
    if (settingUp) return go('sale');
    // Account changes and drawing failures can still leave the cashier
    // without a code, even after the basket has passed its revision check.
    if (trial.cashier && !qrDisplayed()) return go('sale', { editPayment: true });
    if (!await current()) return;
    if (trial.cashier && !shown) return go('confirm', { resumed: true });
    go('confirm');
  };
  const panel = box('stack');
  panel.id = 'qr-content';
  panel.setAttribute('aria-live', 'polite');
  const backButton = reviewed('Zpět', leave);
  const missing = () => {
    panel.append(notice('Chybí účet pro QR platby.', 'attention'));
    if (!helper()) panel.append(button('Nastavit účet', () => go('qrAccount', { fromSale: !sample || fromSale })));
  };
  // The screen is mounted only after its revision and any pending write
  // have been checked. Draw synchronously so the button never shifts down
  // under the user's finger after it has become actionable.
  function show() {
    try {
      if (settingUp) return missing();
      if (!sample && state.draft.method !== 'qr') {
        backButton.disabled = true;
        panel.replaceChildren(notice('Prodej se změnil. Obnovte stránku a zkontrolujte částku.', 'attention'),
          button('Obnovit stránku', () => location.reload()));
        return;
      }
      const account = destination();
      const checkout = trial.cashier && !sample;
      if (checkout && (!account || prepared?.account.iban !== account.iban || prepared.cents !== cents)) {
        panel.append(notice('Účet se změnil. Zkontrolujte prodej.', 'attention'));
        return;
      }
      if (!account) return missing();
      panel.append(sample ? warning() : notice('Platbu neodesílejte.', 'attention'),
        checkout ? prepared.code : picture(account.iban, cents),
        box('account-number center', text('Účet příjemce', 'hint'), text(account.domestic, 'bold')));
      shown = true;
      if (checkout) prepared.displayed = true;
    } catch {
      trial.trace('qrError');
      panel.replaceChildren(notice('QR kód nejde zobrazit. Zkontrolujte účet v nastavení.', 'danger'));
    }
  }
  const blocked = !sample && qrWarning(ctx);
  if (blocked) panel.append(blocked);
  else show();
  return [
    h('h1', { class: 'row sum', tabIndex: -1 }, 'QR kód',
      h('strong', { class: priceClass(cents) }, money(cents))), panel,
    backButton
  ];
}
