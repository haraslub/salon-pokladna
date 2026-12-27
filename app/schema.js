import { KINDS, MAX_FAVOURITES, MAX_QTY, METHODS, OUTCOMES, VERSION, inheritedSelection, refundQuote, validSellers } from './model.js';
import { adjustment, MAX_PRICE, MAX_RECEIPT, total } from './money.js';
import { validChecks } from './transfers.js';

const positive = n => Number.isSafeInteger(n) && n > 0;
const time = n => Number.isSafeInteger(n) && Number.isFinite(new Date(n).getTime());
const known = (choices, value) => typeof value === 'string' && Object.hasOwn(choices, value);
const priced = item => typeof item?.name === 'string' && item.name.trim().length > 0 && item.name.length <= 60 &&
  positive(item.price) && item.price <= MAX_PRICE;

function validLines(lines) {
  if (!Array.isArray(lines)) return false;
  for (const line of lines) {
    if (!priced(line) || !positive(line.qty) || line.qty > MAX_QTY) return false;
    if (line.originalPrice !== undefined && (!positive(line.originalPrice) ||
        line.originalPrice <= line.price || line.originalPrice > MAX_PRICE)) return false;
  }
  return true;
}

// A draft or receipt can refer to an item that has since been deleted.
// Only the favourites must match today's catalogue.
export function validSnapshot(state, { cashier = false } = {}) {
  if (state?.version !== VERSION || !Number.isSafeInteger(state.revision) || state.revision < 0 ||
      !positive(state.nextItem) || !known(OUTCOMES, state.simulation)) return false;
  const { items, favourites, draft, entries } = state;
  if (!Array.isArray(items) || !Array.isArray(favourites) || !Array.isArray(entries)) return false;
  if (!validSellers(state)) return false;
  const ids = new Set();
  for (const item of items) {
    if (!priced(item) || !known(KINDS, item.kind) || !positive(item.id) ||
        item.id >= state.nextItem || ids.has(item.id)) return false;
    ids.add(item.id);
  }
  if (cashier) {
    if (![3, 5].includes(state.favouriteSlots) || (state.favouriteSlots === 5 && items.length < 5) ||
        favourites.length !== Math.min(items.length, state.favouriteSlots)) return false;
    if (state.classicFavourites !== undefined && (state.favouriteSlots !== 3 ||
        !inheritedSelection(items, state.classicFavourites, favourites))) return false;
  } else if (state.favouriteSlots !== undefined || state.classicFavourites !== undefined ||
      favourites.length > MAX_FAVOURITES) return false;
  if (new Set(favourites).size !== favourites.length) return false;
  for (const id of favourites) if (!ids.has(id)) return false;
  if (!validLines(draft?.lines) || (draft.method !== null &&
      (!draft.lines.length || !known(METHODS, draft.method)))) return false;
  if (draft.startedAt !== undefined && (!state.cashRounding || !draft.method ||
      !positive(draft.startedAt) || !time(draft.startedAt))) return false;

  // Walk the log in order. A refund or correction needs an earlier, saved
  // original. Never offer more money back because a link was lost.
  const remaining = new Map();
  const canCorrect = id => remaining.get(id)?.paid === 0;
  for (const [index, entry] of entries.entries()) {
    if (entry?.id !== index + 1 || !known(METHODS, entry.method) || !known(OUTCOMES, entry.status) ||
        !validLines(entry.lines) || !entry.lines.length || !time(entry.createdAt)) return false;
    const saved = entry.status === 'saved';
    if (saved ? !time(entry.savedAt) : entry.savedAt !== null) return false;
    const raw = total(entry.lines);
    const sale = entry.type === 'sale';
    const source = sale ? null : remaining.get(entry.refunds);
    const rounding = state.cashRounding ? adjustment(entry.method, sale ? raw : -raw, source?.returned) : 0;
    if (entry.rounding !== (rounding || undefined)) return false;
    const amount = raw + (sale ? rounding : -rounding);
    if (!positive(amount) || (state.cashRounding && amount > MAX_RECEIPT)) return false;
    if (entry.type === 'sale') {
      if (entry.corrects !== null) {
        if (!canCorrect(entry.corrects)) return false;
        remaining.delete(entry.corrects);
      }
      if (saved) remaining.set(entry.id, { left: entry.lines.map(line => line.price * line.qty), paid: amount, returned: 0 });
    } else {
      if (!saved || !['refund', 'reverse'].includes(entry.type) || !source || amount > source.paid ||
          entry.method !== entries[entry.refunds - 1].method) return false;
      const { left } = source;
      for (const line of entry.lines) {
        if (!Number.isInteger(line.index) || line.index < 0 || line.index >= left.length) return false;
        left[line.index] -= line.price * line.qty;
        if (left[line.index] < 0) return false;
      }
      source.returned += raw;
      source.paid -= amount;
      if (entry.type === 'reverse' && left.some(Boolean)) return false;
    }
  }
  if (state.cashRefund !== undefined) {
    const intent = state.cashRefund;
    if (!state.cashRounding || intent?.type !== 'refund' || !positive(intent.id) ||
        !Array.isArray(intent.amounts) || entries[intent.id - 1]?.method !== 'cash' ||
        !time(intent.startedAt) || intent.startedAt < entries[intent.id - 1].createdAt) return false;
    try { refundQuote(state, intent); } catch { return false; }
  }
  return (draft.corrects === null || canCorrect(draft.corrects)) && validChecks(state);
}
