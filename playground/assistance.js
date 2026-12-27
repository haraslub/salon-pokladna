import { trial } from './mode.js';
import { InputError } from './money.js';
import { icon } from './icons.js';
import { back, box, button, form, h, heading, notice, reviewed, text, title } from './ui.js';

// Keep the support number on the operator's device, separate from the
// register, backups, history state and diagnostic messages.
const key = () => trial.dbName + ':support-phone';
const operator = () => trial.session?.profile !== 'helper' && !trial.session?.locked();
const valid = value => /^(?:[1-9]\d{8}|\+[1-9]\d{7,14})$/.test(value);
function number() {
  if (!operator()) return '';
  if (trial.supportPhone) return trial.supportPhone;
  const saved = localStorage.getItem(key());
  return saved && valid(saved) ? saved : '';
}

export function contact({ route, go, showError }) {
  const leave = () => go(route.fromHelp ? 'help' : 'tools');
  if (trial.supportPhone) return [back(leave), title('Pomoc'), call(go)];
  const start = [back(leave), title('Telefon na podporu')];
  let saved;
  try { saved = number(); }
  catch { return [...start, notice('Telefon nemůže načíst číslo. Použijte Kontakty.', 'attention')]; }
  if (!operator()) return start;
  function set(value) {
    if (!operator()) return;
    try {
      if (value) localStorage.setItem(key(), value);
      else localStorage.removeItem(key());
      if (number() !== value) throw new Error();
      go(route.fromHelp ? 'help' : 'tools', { message: value ? 'Číslo uloženo.' : 'Číslo odebráno.' });
    } catch { showError(new InputError('Číslo se nepodařilo uložit. Použijte Kontakty.')); }
  }
  return [...start,
    text('Číslo zůstane jen v tomto prohlížeči.'),
    form(h('label', { class: 'field' }, 'Telefonní číslo',
      h('input', { id: 'telephone', name: 'telephone', type: 'tel', value: saved, autocomplete: 'off', maxLength: 24 })),
    'Uložit číslo', data => {
      const value = data.get('telephone').replace(/\s/g, '');
      if (!valid(value)) return showError(new InputError('Zadejte 9 číslic nebo celé číslo s předvolbou +.', 'telephone'));
      set(value);
    }),
    saved && reviewed('Odebrat číslo', () => set(''), 'plain danger')];
}

function call(go) {
  let phone;
  try { phone = number(); } catch { /* The setup screen explains unavailable storage. */ }
  const label = [icon('phone'), trial.cashier ? 'Zavolat pro pomoc' : 'Zavolat podpoře'];
  const setup = () => go('contact', { fromHelp: true });
  if (!phone && trial.supportPhone) return null;
  if (!phone) return [button(label, setup, 'primary'), text('Nejdřív doplňte číslo na podporu.', 'hint center')];
  return h('a', { class: 'call', href: 'tel:' + phone, onclick(event) {
    try { if (number() === phone) return; } catch { /* A changed or unavailable number needs review. */ }
    event.preventDefault();
    if (!trial.supportPhone) setup();
  } }, label);
}

export function helpOptions({ go, route }, preview) {
  const report = box('stack');
  report.id = 'support-preview';
  report.hidden = !route.technical;
  const open = button([icon('share'), 'Sdílet hlášení'], () => {
    report.hidden = !report.hidden;
    open.setAttribute('aria-expanded', String(!report.hidden));
    if (report.hidden) return;
    if (!report.childElementCount) {
      report.append(...preview());
      // Scrolling can put a send or copy action under a second tap.
      for (const action of report.querySelectorAll('button')) {
        action.disabled = true;
        setTimeout(() => { action.disabled = false; }, 400);
      }
    }
    const first = report.querySelector('h2');
    first.tabIndex = -1;
    first.focus();
    first.scrollIntoView({ block: 'center' });
  }, '', { 'aria-expanded': 'false', 'aria-controls': report.id });
  if (route.technical) report.append(...preview());
  return [
    route.technical ? back(() => go('tools')) : back(() => go('sale'), 'Zpět k prodeji'),
    title(route.technical ? 'Diagnostika' : 'Potřebujete pomoc?'),
    route.message && notice(route.message),
    !route.technical && [operator() && call(go),
      button([icon('book'), 'Jak na prodej'], () => go('guide', { fromHelp: true })), !trial.cashier && open],
    report
  ];
}

// The system chooser owns delivery. Opening it or dismissing it is not proof of sending.
export function shareReport(content) {
  const message = h('div', { role: 'status' });
  const control = button('Kopírovat údaje', async () => {
    if (trial.session?.locked()) return;
    try {
      await navigator.clipboard.writeText(content);
      message.replaceChildren(text('Zkopírováno. Zprávu můžete vložit do chatu s podporou.'));
    } catch { message.replaceChildren(text('Kopírování se nezdařilo. Údaje můžete přečíst podpoře.')); }
  });
  const share = reviewed('Vybrat příjemce', async () => {
    if (trial.session?.locked() || share.disabled) return;
    share.disabled = true;
    try {
      await navigator.share({ text: content });
      message.replaceChildren();
    } catch (error) {
      message.replaceChildren(text(error?.name === 'AbortError' ? 'Sdílení zrušeno.' : 'Zkuste zkopírovat údaje.'));
    } finally { share.disabled = false; }
  });
  const available = typeof navigator.share === 'function';
  return [heading('Údaje pro podporu'), text('Bez jmen, cen a účtenek.'),
    text(content, 'details-copy'), ...(available ? [text('Před odesláním vyberte správného příjemce.'), share] : []),
    control, message];
}
