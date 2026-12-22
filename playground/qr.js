// Only the hosted operator can remember a destination. The private
// local preview forgets it on reload. Never put it in a route or receipt.
import { trial } from './mode.js';
import { InputError, money, total } from './money.js';
import { exampleAccount, paymentGrid, receivingAccount } from './qr-tools.js';
import { back, box, button, form, h, heading, notice, priceClass, reviewed, text, title } from './ui.js';

const key = 'salon-operator-qr-v1';
let temporary = null;
const helper = () => trial.session?.profile === 'helper';
const remember = () => trial.session?.profile === 'operator' && isSecureContext;
const warning = () => notice('Jen zkouška. Platbu v bance neodesílejte.', 'attention');
const readable = domestic => domestic.replace(/([-\/])/g, ' $1 ');

function destination() {
  if (helper()) return null;
  const raw = remember() ? localStorage.getItem(key) : temporary;
  if (raw === null) return null;
  const account = receivingAccount(raw);
  if (!account || account.iban !== raw) throw new Error('Review QR destination');
  return account;
}

function saveAccount(iban) {
  if (helper() || trial.session?.locked()) throw new Error('Check sign-in');
  if (remember()) {
    if (iban) localStorage.setItem(key, iban);
    else localStorage.removeItem(key);
    if (localStorage.getItem(key) !== iban) throw new Error('Storage unavailable');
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

// Never continue showing a stale QR if another tab changes the account.
window.addEventListener('storage', event => {
  if (!remember() || (event.key !== null && event.key !== key)) return;
  const content = document.querySelector('#qr-content');
  if (content) content.replaceChildren(notice('Účet se změnil. Otevřete tuto stránku znovu.', 'attention'));
});

export function qrAccount({ route, go, showError }) {
  const fromSale = route.fromSale;
  const leave = () => go(fromSale ? 'confirm' : 'tools');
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
      go(fromSale ? 'confirm' : 'qrAccount', { message: value ? 'Účet byl uložen.' : 'Účet byl odebrán.' });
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
    try {
      changePage(heading('Souhlasí účet?'), accountText(account), warning(),
        text('Na druhém telefonu načtěte kód a zkontrolujte účet a 1 Kč. Pak platbu zrušte.'),
        picture(account.iban, 100),
        reviewed('Účet souhlasí', () => apply(account.iban)), button('Zadat znovu', edit));
    } catch {
      trial.trace('qrError');
      showError(new InputError('QR kód nelze zobrazit. Účet se nezměnil.'));
    }
  }
  function edit() {
    changePage(heading('Kam má platba přijít?'), text('Zadejte účet včetně lomítka a kódu banky. Můžete vložit i český IBAN.'),
      form(h('label', { class: 'field' }, 'Číslo účtu nebo IBAN',
        h('input', { id: 'account', name: 'account', type: 'text', maxLength: 40, required: true,
          autocomplete: 'off', spellcheck: false, autocapitalize: 'characters', enterKeyHint: 'done' })),
      'Zkontrolovat účet', preview));
  }
  function remove() {
    changePage(heading('Odebrat účet?'), text('QR kód bude opět jen pro ukázkový účet. Prodeje zůstanou uložené.'),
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
  const leave = () => sample ? go('qrAccount', { fromSale }) : go('confirm');
  const panel = box('stack');
  panel.id = 'qr-content';
  panel.setAttribute('aria-live', 'polite');
  async function show() {
    try {
      if (!sample && (state.draft.method !== 'qr' || !await current())) {
        panel.replaceChildren(notice('Prodej se změnil. Obnovte stránku a zkontrolujte částku.', 'attention'),
          button('Obnovit stránku', () => location.reload()));
        return;
      }
      const account = destination();
      panel.append(notice(account ? 'Platbu neodesílejte.' : 'Ukázkový účet. Neplaťte.', 'attention'),
        picture(account?.iban ?? exampleAccount, cents));
      if (account) panel.append(text('Účet ' + readable(account.domestic), 'bold center'));
      else if (!helper()) panel.append(button('Zadat vlastní účet', () => go('qrAccount', { fromSale: !sample || fromSale })));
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
    reviewed(sample ? 'Zpět k účtu' : 'Zpět ke kontrole', leave)
  ];
}
