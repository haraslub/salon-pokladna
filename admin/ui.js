import { h, box, span, text, heading, button, guardSecondTap } from '../app/ui.js';
import { icon } from '../app/icons.js';
import { money } from '../app/money.js';
export { h, box, span, text, heading, button, icon, money };
export const card = (name, ...parts) => h('section', { class: 'card' }, name && heading(name), parts);
export const note = value => text(value, 'muted');
export const row = (key, value) => box('row', span('', key), h('strong', {}, value));
export const actions = (...parts) => box('actions', parts);
export const link = (label, href, style = 'link') => h('a', { href, class: style }, label);
export const field = (name, element) => h('label', {}, name, element);
export const notice = (value, ok = false) => box(ok ? 'good' : 'warn', icon(ok ? 'check' : 'warning'), span('', value));
export const details = (summary, ...parts) => h('details', {}, h('summary', {}, summary), parts);
export const input = (value = '', type = 'text') => h('input', { type, value });
export const select = items => h('select', {}, Object.entries(items).map(([value, name]) =>
  h('option', { value }, name)));
const date = new Intl.DateTimeFormat('cs-CZ', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Prague' });
export const when = at => at ? date.format(new Date(at)) : 'Zatím bez údajů';
export const labels = { accepted: 'Potvrzeno', rejected: 'Odmítnuto', waiting: 'Čeká', review: 'Prověřit',
  retry: 'Další pokus', blocked: 'Čeká na původní', sending: 'Odesílání', conflict: 'Nesoulad' };
export const message = h('div', { role: 'alert' });
export function report(error) {
  message.replaceChildren(notice(error.public ?? 'Data nelze ověřit. Zkontrolujte připojení a obnovte stránku.'));
  message.scrollIntoView({ block: 'nearest' });
}
export function problem(value) { return Object.assign(new Error(), { public: value }); }
export function action(label, run, style = '') {
  return button(label, async event => {
    const target = event.currentTarget;
    target.disabled = true;
    message.replaceChildren();
    try { await run(); } catch (error) { report(error); }
    finally { target.disabled = false; }
  }, style);
}
export function confirm(label, explanation, run, style = 'primary') {
  const panel = box('confirm');
  const begin = () => panel.replaceChildren(button(label, () => {
    panel.replaceChildren(notice(explanation), actions(action('Potvrdit', run, style), button('Zpět', begin)));
    const control = panel.querySelector('button');
    guardSecondTap(control);
    control.focus();
  }, style));
  begin();
  return panel;
}
export function copy(value) {
  const status = h('span', { role: 'status' });
  return actions(action('Kopírovat', async () => {
    try { await navigator.clipboard.writeText(value); status.textContent = 'Zkopírováno'; }
    catch { status.textContent = 'Označte a zkopírujte text ručně.'; }
  }), status);
}
export function command(stage, verb) {
  const line = 'npm run register -- ' + stage + ' ' + verb;
  return box('command', h('code', {}, line), copy(line));
}
