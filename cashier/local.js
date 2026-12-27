// Offline review adapter. Never built into a register or a reporting client.
import { IDBFactory } from 'fake-indexeddb';
import { change, dayTotals, METHODS, signedAmount } from '../app/model.js';
import { money, InputError } from '../app/money.js';
import { back, box, button, h, heading, notice, row, text, title } from '../app/ui.js';
import { lastChecks, transferLabel, waitingForCheck } from '../app/transfers.js';
import { icon } from '../app/icons.js';
import { failedWrites } from '../register/retry.js';
import { checkEvent, events, protectTaps } from './events.js';
import { callForHelp, screens, awaitingTransfers, savedSale, failurePanel, editBasket } from './screens.js';

const dbName = 'salon-local-review-v1';
// The private reader is an isolated document without a storage origin.
// Only this explicit training build may use an in-memory database.
const sessionOnly = globalThis.origin === 'null' && location.protocol !== 'file:';
const memory = new Map();
const temporary = { getItem: k => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v),
  removeItem: k => memory.delete(k) };
let storage;
try { if (!sessionOnly) storage = localStorage; } catch { /* Report temporary diagnostics. */ }
const scratch = sessionOnly ? temporary : storage;
let api, page = 'start', failNext = false, delayNext = false, locked = false;
const log = events(storage, dbName + ':events', () => ({ page, revision: api?.getState().revision }));
const incident = log.record;
protectTaps(incident);
for (const name of ['online', 'offline']) addEventListener(name, () => incident(name));
addEventListener('error', () => incident('script'));
addEventListener('unhandledrejection', () => incident('promise'));

function trace(event) {
  if (['invalid', 'script', 'conflict', 'storage', 'unreadable'].includes(event)) incident(event);
  else if (event !== 'stored') page = event;
}
function help({ go }) {
  return [title('Pomoc'), callForHelp(() => incident('help')), back(() => go('sale'))];
}
function guide({ go }) {
  return [title('Jak na prodej'), text('Zvolte službu nebo produkt. U produktu nastavte počet pomocí plus a minus.'),
    text('Pro jinou cenu vyberte „Jiná částka“. Ceník tím nezměníte.'),
    text('Zkontrolujte celkovou částku. U hotovosti potvrďte až po převzetí peněz.'),
    text('U QR se zeptejte zákaznice, zda platbu odeslala. Po uložení už v účtenkách nic nepotvrzujete.'),
    text('Po práci otevřete „QR ke kontrole“. Přijetí potvrďte, až platbu uvidíte na účtu. Pokud si nejste jistá, zvolte „Zkontroluji později“.'),
    text('Pokud si nejste jistá platbou, prodej pozastavte. Nevybírejte peníze znovu.'),
    back(() => go('practice'))];
}
// Only simulated reporting. Bank checks never follow a reporting acknowledgement.
const delays = new Map();
function schedule(id, expires) {
  delays.set(id, expires);
  const persist = () => {
    try { scratch?.setItem(dbName + ':delays', JSON.stringify([...delays])); }
    catch { incident('storage'); }
  };
  persist();
  setTimeout(() => {
    delays.delete(id);
    persist();
    incident('sent', id);
    if (dialog.open) paint();
  }, Math.max(0, expires - Date.now()));
}
let seen, seenChecks;
function sync(state) {
  if (seen === undefined) {
    seen = state.entries.length;
    seenChecks = state.paymentChecks.length;
    try {
      const delayed = JSON.parse(scratch?.getItem(dbName + ':delays') || '[]');
      for (const [id, at] of delayed) {
        if (state.entries[id - 1] && Number.isSafeInteger(at)) schedule(id, at);
      }
    } catch { incident('storage'); }
  }
  for (const check of state.paymentChecks.slice(seenChecks)) {
    incident(checkEvent(state.entries[check.id - 1], check.result), check.id);
  }
  seenChecks = state.paymentChecks.length;
  for (const entry of state.entries.slice(seen)) {
    if (entry.method === 'qr') incident('qr', entry.id);
    if (delayNext) {
      delayNext = false;
      incident('pending', entry.id);
      schedule(entry.id, Date.now() + 30000);
    }
  }
  seen = state.entries.length;
}
const dialog = h('dialog', { 'aria-label': 'Přehled zkoušky' });
const close = () => dialog.close();
function paint() {
  const state = api?.getState();
  const lines = log.lines();
  const today = state && dayTotals(state);
  const checks = state && lastChecks(state);
  const report = entry =>
    box('sheet stack', heading('Č. ' + entry.id + ' · ' + money(signedAmount(entry))),
      text(METHODS[entry.method] + ' · ' + new Date(entry.savedAt).toLocaleString('cs-CZ'), 'hint'),
      text(delays.has(entry.id) ? 'EET čeká · automatický pokus do 30 s' : 'EET potvrzeno · simulace',
        'notice ' + (delays.has(entry.id) ? 'attention' : 'positive')),
      entry.method === 'qr' && text(waitingForCheck(entry, checks.get(entry.id)) ?
        'Čeká na ruční kontrolu.' : transferLabel(entry, checks.get(entry.id)) + '.'));
  const toggle = (label, active, fn) => button([active && icon('check'), label], () => { fn(); paint(); },
    active ? 'chosen' : '', { 'aria-pressed': String(active) });
  dialog.replaceChildren(box('stack', button('Zpět do pokladny', close, 'primary'),
    heading('Přehled zkoušky'), text('Pouze ukázka. Nic se neodesílá.', 'hint'),
    log.temporary() && notice('Po zavření náhledu se historie nezachová.', 'attention'),
    today && box('sheet summary', row('Dnešní prodeje', today.net, 'sum'),
      row('Hotově', today.methods.cash ?? 0), row('QR', today.methods.qr ?? 0)),
    state && !api.interrupted() && [
      toggle('Příští uložení selže', failNext, () => { failNext = !failNext; }),
      toggle('Příští hlášení se opozdí', delayNext, () => { delayNext = !delayNext; }),
      state.draft.method && button('Přerušit platbu', () => { close(); api.go('confirm', { resumed: true }); })
    ],
    heading('Záznam potíží'), lines.length ? h('pre', { class: 'events' }, lines.join('\n\n')) : text('Zatím bez potíží.'),
    state?.entries.length > 0 && [heading('Uložené prodeje'), state.entries.slice().reverse().map(report)],
    !state?.entries.length && text('Zatím žádné prodeje.'),
    button('Zavřít', close)));
}
function mount(context) {
  api = context;
  const open = button([icon('stats'), 'Přehled zkoušky'], () => { paint(); dialog.showModal(); }, 'review-link');
  document.body.append(box('review-tools', open,
    sessionOnly && text('Jen v tomto okně · po obnovení se smaže', 'hint')), dialog);
}
const session = {
  profile: 'review', locked: () => locked,
  lock(code) {
    locked = true;
    incident(code);
    document.querySelector('nav').replaceChildren();
    document.querySelector('main').replaceChildren(title('Pokladna je pozastavená'),
      notice('Data nelze ověřit. Peníze znovu nevybírejte.', 'attention'),
      button('Zkusit načíst znovu', () => location.reload()));
    if (!api) mount();
  }
};

export const trial = {
  dbName, session, factory: sessionOnly ? new IDBFactory() : undefined,
  salon: true, cashier: true, label: 'Nanečisto', hasQr: true,
  init: state => ({ ...state, favouriteSlots: 3, register: 'TEST', generation: 1, cashRounding: true, paymentChecks: [] }),
  valid: state => state.register === 'TEST',
  failed: failedWrites('local-review', change, () => scratch),
  guard(state, action) {
    if (['discount', 'reverse', 'correctPrice', 'refund', 'reenter'].includes(action.type) ||
        (state.draft.lines.length && ['saveItem', 'reorder', 'deleteItem', 'setFavourites', 'checkTransfer'].includes(action.type)) ||
        (state.draft.method && !['confirm', 'method'].includes(action.type))) {
      throw new InputError('Nejdřív dokončete prodej.');
    }
  },
  beforeWrite(next) {
    if (failNext && next && next.entries.length > api.getState().entries.length) {
      failNext = false;
      throw new DOMException('Simulated storage error', 'QuotaExceededError');
    }
  },
  checkNewEntries() {}, summary: () => null, awaitingTransfers, status: () => null, sellerDetails: () => [],
  receiptActions: () => sessionOnly ? text('Tisk je dostupný v místní kopii.', 'hint') :
    button([icon('print'), 'Vytisknout'], () => window.print()),
  screens: { ...screens, guide, help },
  incident, trace, mount, sync, savedSale, failurePanel, editBasket
};
