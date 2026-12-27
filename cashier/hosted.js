// Adapt the hosted developer trial after phone.js has established a profile.
// Keep its original database, QR setup, receipt export and reporting outbox.
import { packFavourites as pack } from '../app/archive.js';
import { inheritedSelection } from '../app/model.js';
import { validSnapshot } from '../app/schema.js';
import { InputError } from '../app/money.js';
import { back, h, heading, text, title } from '../app/ui.js';
import { automaticCopies } from './copies.js';
import { checkEvent, events, protectTaps } from './events.js';
import { screens, awaitingTransfers, savedSale, failurePanel, editBasket } from './screens.js';

// Preserve the previous build's four-slot storage format for rollback.
// A fifth selection is optional and never replaces an existing product.
export function expand(state) {
  if (state.favouriteSlots !== undefined || !validSnapshot(state)) return state;
  const { fifthFavourite, cashierFavourites, ...base } = state;
  const paymentChecks = state.paymentChecks ?? [];
  if (inheritedSelection(base.items, base.favourites, cashierFavourites)) {
    return { ...base, favourites: cashierFavourites, classicFavourites: base.favourites, favouriteSlots: 3, paymentChecks };
  }
  const ids = [...base.favourites];
  const slots = ids.length === 4 && base.items.length >= 5 ? 5 : 3;
  if (slots === 5 && base.items.some(i => i.id === fifthFavourite) && !ids.includes(fifthFavourite)) {
    ids.push(fifthFavourite);
  }
  for (const item of base.items) {
    if (ids.length >= slots) break;
    if (!ids.includes(item.id)) ids.push(item.id);
  }
  const favourites = ids.slice(0, slots);
  return { ...base, favourites, favouriteSlots: slots, paymentChecks,
    ...(slots === 3 && favourites.length !== base.favourites.length && { classicFavourites: base.favourites }) };
}

export { pack };

export function enable(trial) {
  const profile = trial.session.profile;
  if (!['operator', 'cashier'].includes(profile)) return;
  let storage, page = 'start', revision, seen, checked, register;
  try { storage = localStorage; } catch { /* Diagnostics remain in memory. */ }
  const key = trial.dbName + '-' + profile;
  const log = events(storage, key + ':events', () => ({ page, revision }));
  const incident = log.record;
  const backup = trial.automaticBackup && automaticCopies(trial, incident);
  protectTaps(incident);
  for (const name of ['online','offline']) addEventListener(name, () => incident(name));
  addEventListener('error', () => incident('script'));
  addEventListener('unhandledrejection', () => incident('promise'));
  const { summary, trace, sync, screens: original } = trial;
  Object.assign(trial, {
    cashier: true, label: 'Zkouška EET', expand, pack, incident, awaitingTransfers, savedSale, failurePanel, editBasket,
    guard(state, action) {
      if (['discount', 'reverse', 'correctPrice', 'refund', 'reenter'].includes(action.type)) {
        throw new InputError('Tato úprava není v jednoduché pokladně dostupná.');
      }
      if (state.draft.method && !['confirm', 'method'].includes(action.type) ||
          state.draft.lines.length && ['saveItem','reorder','deleteItem','setFavourites','checkTransfer'].includes(action.type)) {
        throw new InputError('Nejdřív dokončete prodej.');
      }
    },
    summary: (home, date) => home ? null : summary(home, date),
    trace(event) {
      trace(event);
      if (['invalid','script','conflict','storage','unreadable','qrError'].includes(event)) incident(event);
      else if (event !== 'stored') page = event;
    },
    sync(state) {
      revision = state.revision;
      const checks = state.paymentChecks ?? [];
      // Restoring an existing register establishes a baseline. Historical
      // payments and checks are not events that just happened on this phone.
      if (register !== state.register) {
        register = state.register;
        seen = state.entries.length;
        checked = checks.length;
      }
      for (const entry of state.entries.slice(seen)) {
        if (entry.method === 'qr') incident('qr', entry.id);
      }
      for (const check of checks.slice(checked)) {
        incident(checkEvent(state.entries[check.id - 1], check.result), check.id);
      }
      seen = state.entries.length;
      checked = checks.length;
      sync(state);
      if (backup) backup(state);
    },
    screens: {
      ...original, ...screens,
      confirm: ctx => screens.confirm({ ...ctx, hosted: true }),
      events: ({ go }) => [back(() => go('tools')), title('Záznam potíží'),
        log.temporary() && text('Historie se v telefonu neukládá.'),
        h('pre', { class: 'events' }, log.lines().join('\n\n') || 'Zatím bez potíží.')],
      guide: ({ go, route }) => [back(() => go(route.fromHelp ? 'help' : 'practice')), title('Jak na prodej'),
        text('Jen zkouška. Platbu neodesílejte. Uložené prodeje se hlásí do testu EET.'),
        text('Vyberte položku a způsob platby. Počet kusů změníte tlačítky plus a minus.'),
        heading('QR platby'), text('Po prodeji už v účtenkách nic nepotvrzujete. Až budete mít čas, otevřete „QR ke kontrole“.'),
        text('Když si nejste jistá, zvolte „Zkontroluji později“. Peníze znovu nevybírejte.')]
    }
  });
}
