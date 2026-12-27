import { changes } from './proposal.js';
import { contact } from './assistance.js';
import { stage } from './release.js';
import { change } from './model.js';
import { failedWrites } from './retry.js';
import { live, init, prepare, refresh, valid, installButton, profile, post } from './connection.js';
import { checkNewEntries, guard, unavailable, paymentReview } from './checkout.js';
import { reportLabel, status, summary, reconnect, sync, help, resume, evidence,
  paint, flush, backup, localNotice } from './report.js';
import { awaitingTransfers, checkTransfer, paymentStatus, transferList } from './checks.js';
import { receivingAccount, paymentGrid } from './qr-tools.js';
import { money, total } from './money.js';
import { back, box, button, h, heading, notice, reviewed, text, title } from './ui.js';
import { icon } from './icons.js';
import { trace } from './diagnostics.js';
import { recoverPayment, recoverRefund } from './recover-payment.js';

export { post };
const label = live ? 'Pokladna' : 'Zkouška EET';
function picture(iban, cents) {
  const { size, cells, quietZone } = paymentGrid(iban, cents);
  const scale = 12;
  const width = (size + quietZone * 2) * scale;
  const code = h('canvas', { width, height: width, role: 'img', class: 'payment-code',
    'aria-label': 'QR kód na ' + money(cents) });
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

// A change can arrive while preparing the code or after it was shown.
// Both paths must withdraw the amount and offer the same recovery action.
const changedQr = { message: 'Prodej se změnil. Zkontrolujte částku.', reload: 'Obnovit stránku' };

function qrOption({ current, state, save }) {
  const panel = box('stack');
  panel.id = 'qr-content';
  panel.setAttribute('aria-live', 'polite');
  const cents = total(state.draft.lines);
  const instruction = live ? 'Potvrďte, až zákaznice zadá platbu v bance.' : 'Zkouška. Platbu v bance zrušte.';
  async function show() {
    try {
      if (unavailable()) return panel.replaceChildren(notice(unavailable(), 'danger'));
      if (!await current() || state.draft.method !== 'qr') {
        return panel.replaceChildren(notice(changedQr.message, 'attention'),
          button(changedQr.reload, () => location.reload()));
      }
      const account = receivingAccount(profile.iban);
      const confirm = reviewed([icon('check'), live ? 'Platba zadána' : 'Potvrdit zkoušku'],
        () => save({ type: 'confirm' }, 'result', { id: state.entries.length + 1 }));
      // QR rendering is asynchronous, beyond the normal overlapping-tap check.
      confirm.disabled = true;
      setTimeout(() => { confirm.disabled = false; }, 450);
      panel.replaceChildren(...(live ? [] : [notice(instruction, 'attention')]),
        picture(account.iban, cents), text('Účet ' + account.domestic, 'hint center'),
        ...(live ? [text(instruction)] : []), confirm);
    } catch { panel.replaceChildren(notice('QR kód nejde zobrazit. Zavolejte podpoře.', 'danger')); }
  }
  show();
  return panel;
}

function guide({ go, route }) {
  const step = (title, ...lines) => h('section', { class: 'sheet stack' }, heading(title), ...lines.map(line => text(line)));
  return [
    back(() => go(route.fromHelp ? 'help' : 'practice')),
    h('article', { class: 'guide register-guide stack' },
      box('guide-logo', icon('lotus'), live ? 'Salon' : 'Salon · zkouška bez plateb'),
      title('Jak na prodej'),
      step('1. Vyberte položku', 'Klepněte na službu nebo výrobek. Chybí v ceníku? Zvolte „Jiná částka“ a napište název a cenu.'),
      step('2. Zkontrolujte částku', 'Zvolte „Přidat další položku“, „Upravit“ pro změnu množství nebo „Sleva“ pro snížení ceny.'),
      live ? step('3. Zvolte platbu a potvrďte jen jednou',
        'Hotově · Vezměte peníze. Pak klepněte na „Peníze jsem převzala“.',
        ...(profile.iban ? ['QR · Ukažte kód. Až zákaznice zadá platbu v bance, klepněte na „Platba zadána“.'] : [])) :
        step('3. Vyzkoušejte prodej', 'Vyberte způsob platby. Nepřijímejte peníze. Klepněte na „Potvrdit zkoušku“.'),
      live && profile.iban && step('Přišly peníze?', '„EET potvrzeno“ znamená, že úřad prodej přijal. Příchozí platbu ověřte ve své bance.'),
      live && step('Zákaznice chce účtenku', 'Otevřete účtenku. Zvolte „Sdílet účtenku“ a ověřte příjemce. Na papír zvolte „Vytisknout“.'),
      step('Když se spletete', 'V části „Účtenky“ vyberte prodej. Zvolte „Další“.'),
      notice('Když EET čeká, prodej neopakujte. Připojte telefon k internetu a otevřete Salon. ' +
        'Když čeká dál, zavolejte podpoře. Dole klepněte na „Pomoc“.', 'attention')),
    button('Zpět k prodeji', () => go('sale'), 'primary'),
    button([icon('print'), 'Vytisknout návod'], () => window.print())
  ];
}

function setup({ state, go }) {
  if (profile.condition !== 'closed' || state.entries.length || state.draft.lines.length) return null;
  return [
    title('Příprava pokladny'), notice('Ještě neprodávejte. Pokladnu spustí správce.', 'attention'),
    text(state.items.length ? 'Společně zkontrolujte ceny a údaje na účtence.' : 'Začněte službou, kterou děláte nejčastěji.'),
    button(state.items.length ? 'Zkontrolovat ceník' : 'Přidat první službu',
      () => state.items.length ? go('catalog') : go('edit', { kind: 'service' }), 'primary'),
    button('Údaje na účtence', () => go('seller')),
    profile.managed && button('Změny od správce', () => go('changes', { fromSetup: true })),
    installButton(),
    button('Znovu otevřít pokladnu', () => location.reload())
  ];
}

function tools({ go }) {
  return [
    !live && notice('Zkouška s úřadem. Bez skutečných plateb.', 'attention'),
    button('Údaje na účtence', () => go('seller')),
    profile.iban && button('Účet pro QR platby', () => go('inspectQr')),
    profile.managed && button('Změny od správce', () => go('changes')),
    button('Telefon na podporu', () => go('contact')),
    installButton()
  ];
}

function sellerDetails(id) {
  const { name, address, ico } = profile.formerSellers?.find(item => id <= item.through)?.seller ?? profile.seller;
  return [name, address, 'IČO ' + ico];
}
function seller({ go, state }) {
  const account = receivingAccount(profile.iban);
  return [back(() => go(profile.condition === 'closed' && !state.entries.length ? 'sale' : 'tools')), title('Údaje na účtence'),
    box('sheet seller', sellerDetails().map((line, i) => text(line, i ? '' : 'bold'))),
    account && [heading('Účet pro QR platby'), text(account.domestic, 'bold'),
      button('Zkontrolovat QR kód', () => go('inspectQr'))],
    text('Pokud něco nesouhlasí, zavolejte podpoře.')];
}
function inspectQr({ go }) {
  return [back(() => go('seller')), title('Kontrola účtu'),
    notice('V bance porovnejte účet a 1 Kč. Pak platbu zrušte.', 'attention'),
    text(receivingAccount(profile.iban).domestic, 'bold center'),
    picture(profile.iban, 100), button('Zpět', () => go('seller'))];
}
async function recheck(online) {
  await refresh(online);
  paint();
  if (online) flush();
}

export const trial = {
  failed: failedWrites(stage, change),
  dbName: 'salon-' + stage + '-v1',
  salon: true, stage, live, label, init, prepare, refresh: recheck, valid, sync, status, summary, tools, setup,
  guard, checkNewEntries, unavailable, reconnect, reportLabel, evidence, localNotice,
  trace, get hasQr() { return !!profile?.iban; }, qrOption, changedQr, sellerDetails, paymentReview, recoverPayment, recoverRefund,
  awaitingTransfers, paymentStatus, screens: { changes, guide, contact, seller, inspectQr, help, resume, backup, transferList, checkTransfer }
};
