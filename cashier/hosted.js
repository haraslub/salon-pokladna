// Adapt the hosted developer trial after phone.js has established a profile.
// Keep its original database, QR setup, receipt export and reporting outbox.
import { change } from '../app/model.js';
import { validSnapshot } from '../app/schema.js';
import { InputError } from '../app/money.js';
import { back, h, heading, text, title } from '../app/ui.js';
import { failedWrites } from '../register/retry.js';
import { automaticCopies } from './copies.js';
import { events, protectTaps } from './events.js';
import { screens, awaitingTransfers, savedSale, failurePanel, editBasket } from './screens.js';

// Preserve the previous build's four-slot storage format for rollback.
// A fifth selection is optional and never replaces an existing product.
export function expand(state) {
  if (state.favouriteSlots !== undefined || !validSnapshot(state)) return state;
  const { fifthFavourite, ...base } = state;
  const ids = [...base.favourites];
  const slots = ids.length === 4 && base.items.length >= 5 ? 5 : 3;
  if (slots === 5 && base.items.some(i => i.id === fifthFavourite) && !ids.includes(fifthFavourite)) {
    ids.push(fifthFavourite);
  }
  for (const item of base.items) {
    if (ids.length >= slots) break;
    if (!ids.includes(item.id)) ids.push(item.id);
  }
  return { ...base, favourites: ids.slice(0, slots), favouriteSlots: slots, paymentChecks: state.paymentChecks ?? [] };
}

export function pack({ favouriteSlots, favourites, ...base }) {
  return { ...base, favourites: favourites.slice(0, 4), ...(favouriteSlots === 5 && { fifthFavourite: favourites[4] }) };
}

export function enable(trial) {
  const profile = trial.session.profile;
  if (!['operator', 'cashier'].includes(profile)) return;
  let storage, page = 'start', revision, seen, checked;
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
    failed: failedWrites(key, change, () => storage, (_, at) => Number.isSafeInteger(at) && at > 0),
    guard(state, action) {
      if (state.draft.method && !['confirm', 'method'].includes(action.type) ||
          state.draft.lines.length && ['saveItem','reorder','deleteItem','setFavourites','checkTransfer'].includes(action.type)) {
        throw new InputError('Nejdřív dokončete prodej.');
      }
    },
    summary: (home, date) => home ? null : summary(home, date),
    trace(event) {
      trace(event);
      if (['invalid','script','conflict','storage','unreadable'].includes(event)) incident(event);
      else if (event !== 'stored') page = event;
    },
    sync(state) {
      revision = state.revision;
      for (const entry of state.entries.slice(seen ?? state.entries.length)) {
        if (entry.method === 'qr') incident('qr', entry.id);
      }
      const checks = state.paymentChecks ?? [];
      for (const check of checks.slice(checked ?? checks.length)) {
        incident(check.result === 'matched' ? 'verified' : 'reopened', check.id);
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
