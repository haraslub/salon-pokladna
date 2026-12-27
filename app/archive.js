import { inheritedSelection, MAX_FAVOURITES, samples } from './model.js';
import { validSnapshot } from './schema.js';

export const maxBytes = 5 * 1024 * 1024;
const format = 'salon-backup-1';
const kind = trial => trial ? 'playground' : 'practice';
const names = (obj, allowed) => obj && typeof obj === 'object' && !Array.isArray(obj) &&
  Object.keys(obj).every(k => allowed.includes(k));
const saleKeys = ['id', 'type', 'lines', 'method', 'createdAt', 'savedAt', 'status'];
const itemKeys = ['name', 'price', 'qty'];

// Both hosted layouts share a database. Keep its original four-item
// format on disk. A derived display must not overwrite an operator's
// previous choice just because they made a sale or downloaded a copy.
export function packFavourites({ favouriteSlots, favourites, classicFavourites, ...base }) {
  if (classicFavourites) return { ...base, favourites: classicFavourites, cashierFavourites: favourites };
  return { ...base, favourites: favourites.slice(0, MAX_FAVOURITES),
    ...(favouriteSlots === 5 && favourites.length === 5 && { fifthFavourite: favourites[4] }) };
}

export function emptyPhone(state) {
  const start = samples();
  return !state.receiptSellers?.length && state.classicFavourites === undefined &&
    Object.keys(start).every(key => key === 'revision' ||
    JSON.stringify(state[key]) === JSON.stringify(start[key]));
}

// Treat files as untrusted. Ordinary schema checks verify the financial
// relationships. An import also has a closed set of names at every level.
function safeArchive(state, trial) {
  const keys = ['items', 'draft', 'nextItem', 'favourites', 'version', 'revision', 'simulation', 'entries', 'receiptSellers'];
  if (trial) keys.push('register', 'paymentChecks');
  if (trial) keys.push('favouriteSlots', 'classicFavourites');
  if (!names(state, keys) || !validSnapshot(state, { cashier: state.favouriteSlots !== undefined }) ||
      (trial && !trial.valid(state))) return false;
  if (state.nextItem >= Number.MAX_SAFE_INTEGER || !names(state.draft, ['lines', 'corrects', 'method'])) return false;
  if (!state.items.every(item => names(item, ['name', 'price', 'id', 'icon', 'kind']) &&
    (item.icon === undefined || ['face', 'brow', 'jar', 'bottle'].includes(item.icon)))) return false;
  const regular = line => names(line, [...itemKeys, 'itemId', 'originalPrice']) &&
    (line.itemId === null || (Number.isSafeInteger(line.itemId) && line.itemId > 0 && line.itemId < state.nextItem));
  if (!state.draft.lines.every(regular)) return false;
  return state.entries.every(entry => {
    if (entry.type === 'sale') {
      return names(entry, [...saleKeys, 'corrects', 'recoveredFrom']) &&
        (entry.recoveredFrom === undefined || ['pending', 'failed'].includes(entry.recoveredFrom)) &&
        entry.lines.every(regular);
    }
    const original = state.entries[entry.refunds - 1];
    return names(entry, [...saleKeys, 'refunds']) && entry.lines.every(line => {
      const first = original.lines[line.index];
      return names(line, [...itemKeys, 'index', 'partial']) && line.name === first.name &&
        (line.partial === true ? line.qty === 1 && line.price < first.price :
          line.partial === undefined && line.price === first.price);
    });
  });
}

export function archive(state, trial, saved = Date.now()) {
  // A file must never carry an authorisation to treat a tax report as accepted.
  const { checked, ...copy } = state;
  if (trial && !trial.cashier && copy.cashierFavourites !== undefined) {
    const visible = copy.cashierFavourites;
    delete copy.cashierFavourites;
    if (inheritedSelection(copy.items, copy.favourites, visible)) {
      copy.favouriteSlots = 3;
      copy.classicFavourites = copy.favourites;
      copy.favourites = visible;
    }
  }
  if (trial && !trial.cashier && copy.fifthFavourite !== undefined) {
    // The operator may have removed or replaced the fifth item after
    // switching back. Carry it only while it is still a valid selection.
    const id = copy.fifthFavourite;
    delete copy.fifthFavourite;
    if (copy.favourites.length === MAX_FAVOURITES && !copy.favourites.includes(id) &&
        copy.items.some(item => item.id === id)) {
      copy.favouriteSlots = 5;
      copy.favourites = [...copy.favourites, id];
    }
  }
  if (!safeArchive(copy, trial)) throw new Error('Invalid snapshot');
  const data = JSON.stringify({ format, profile: kind(trial), saved, state: copy });
  if (new Blob([data]).size > maxBytes) throw new Error('Backup too large');
  return data;
}

export function unpack(data, trial) {
  if (typeof data !== 'string' || new Blob([data]).size > maxBytes) throw new Error('Invalid size');
  const file = JSON.parse(data);
  if (!names(file, ['format', 'profile', 'saved', 'state']) || file.format !== format ||
      file.profile !== kind(trial) || !Number.isSafeInteger(file.saved) ||
      !Number.isFinite(new Date(file.saved).getTime()) || !safeArchive(file.state, trial)) {
    throw new Error('Invalid backup');
  }
  if (trial && !trial.cashier && file.state.favouriteSlots !== undefined) {
    file.state = packFavourites(file.state);
  }
  return file;
}
