import { api, lock } from './api.js';
import { overview, warnings } from './overview.js';
import { accounts, sales } from './journal.js';
import { access, prices, settings } from './manage.js';
import { backup, certificate, diagnostics } from './operations.js';
import { actions, box, button, h, icon, link, message, note, report, select, span, when } from './ui.js';

const pages = {
  overview: ['Přehled', 'stats', overview],
  sales: ['Účtenky', 'receipt', sales],
  reports: ['Evidence EET', 'check', s => sales(s, true)],
  accounts: ['Účetnictví', 'calculator', accounts],
  prices: ['Ceník', 'book', prices],
  settings: ['Údaje a platby', 'gear', settings],
  diagnostics: ['Diagnostika', 'help', diagnostics],
  certificate: ['Certifikát', 'star', certificate],
  backup: ['Zálohy', 'undo', backup],
  access: ['Přístupy', 'phone', access]
};
const links = Object.entries(pages).map(([id, [label, symbol]]) => link([icon(symbol), label], '#' + id, 'tab'));
const menu = select(Object.fromEntries(Object.entries(pages).map(([id, [label]]) => [id, label])));
menu.setAttribute('aria-label', 'Část správy');
menu.onchange = () => { location.hash = menu.value; };
const navigation = h('nav', { 'aria-label': 'Správa' }, links);
const header = h('h1', { tabIndex: -1 });
const content = box('stack');
const timestamp = note('');
const attention = link('', '#overview', 'count');
const refresh = button('Obnovit', () => show(false));
const mode = span('mode');
const brand = box('brand', icon('lotus'), 'Salon', mode);
const switcher = link([icon('phone'), 'Ukázat pokladnu'], 'demo/', 'primary button');
const logout = link([icon('logout'), 'Odhlásit se'], '/cdn-cgi/access/logout', 'logout');
const bar = h('header', {}, brand, actions(switcher, logout));
const main = h('main', {}, box('top', header, actions(attention, refresh)), timestamp, message, content);
// Close other dashboard tabs as soon as the user requests logout.
const exitKey = 'salon:admin:logout';
logout.addEventListener('click', () => {
  try { localStorage.setItem(exitKey, crypto.randomUUID()); } catch { /* Session checks remain active. */ }
  lock();
});
addEventListener('storage', event => { if (event.key === exitKey) lock(); });
let epoch = 0;
let active = '';
function page() {
  const name = location.hash.slice(1);
  return Object.hasOwn(pages, name) ? name : 'overview';
}

async function show(focus, quiet = false) {
  const id = page();
  const ticket = ++epoch;
  if (!quiet) {
    active = id;
    menu.value = id;
    links.forEach(tab => tab.setAttribute('aria-current', tab.hash === '#' + id ? 'page' : 'false'));
    header.textContent = pages[id][0];
    document.title = header.textContent + ' · Správa Salonu';
    message.replaceChildren();
    content.replaceChildren(note('Načítám…'));
    timestamp.textContent = '';
    if (focus) { header.focus(); window.scrollTo(0, 0); }
  }
  refresh.disabled = true;
  try {
    const s = await api('overview');
    if (ticket !== epoch) return;
    const count = warnings(s).length;
    attention.textContent = 'Upozornění · ' + count;
    attention.hidden = !count || id === 'overview';
    if (quiet && id !== 'overview') return;
    const parts = await pages[id][2](s);
    if (ticket !== epoch) return;
    content.replaceChildren(...parts.filter(Boolean));
    timestamp.textContent = 'Stav k ' + when(s.now) + ' · Praha';
    message.replaceChildren();
  } catch (error) {
    if (ticket !== epoch) return;
    if (!quiet) content.replaceChildren();
    report(error);
  } finally { if (ticket === epoch) refresh.disabled = false; }
}

let expires = 0;
addEventListener('pagehide', lock);
addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
addEventListener('offline', lock);
addEventListener('hashchange', () => show(true));
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && Date.now() >= expires) lock();
});
async function open() {
  const session = await api('session');
  expires = session.expiresAt;
  if (session.profile !== 'admin' || !Number.isSafeInteger(expires) || expires <= Date.now()) return lock();
  setTimeout(lock, expires - Date.now());
  mode.textContent = session.stage === 'live' ? 'Správa' : 'Správa · Zkouška';
  document.body.replaceChildren(bar, box('layout', navigation, menu, main));
  await show(false);
  setInterval(() => {
    if (!document.hidden && !refresh.disabled && active === page()) show(false, true);
  }, 60000);
}
open().catch(lock);
