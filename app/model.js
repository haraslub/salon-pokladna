import { adjustment, day, InputError, MAX_RECEIPT, priceFrom, total } from './money.js';
import { validChecks } from './transfers.js';

export const METHODS = { cash: 'Hotově', qr: 'QR', card: 'Kartou', bank: 'Převodem', other: 'Jiné' };
export const KINDS = { service: 'Služby', product: 'Produkty' };
export const OUTCOMES = { saved: 'Běžné uložení', pending: 'Čekání na odpověď', failed: 'Zamítnutí' };
export const MAX_FAVOURITES = 4;
export const MAX_QTY = 99;
export const VERSION = 1;

function emptyDraft() {
  return { lines: [], corrects: null, method: null };
}

export function samples() {
  return {
    version: VERSION, revision: 0,
    items: [
      { id: 1, kind: 'service', name: 'Ošetření', price: 80000, icon: 'face' },
      { id: 2, kind: 'service', name: 'Obočí', price: 15000, icon: 'brow' },
      { id: 3, kind: 'service', name: 'Masáž obličeje', price: 35000 },
      { id: 4, kind: 'service', name: 'Barvení řas', price: 18000 },
      { id: 5, kind: 'product', name: 'Krém', price: 25000, icon: 'jar' },
      { id: 6, kind: 'product', name: 'Sérum', price: 39000, icon: 'bottle' },
      { id: 7, kind: 'product', name: 'Čisticí mléko', price: 22000 },
      { id: 8, kind: 'product', name: 'Pleťová maska', price: 9500 }
    ],
    nextItem: 9, favourites: [1, 5, 2],
    draft: emptyDraft(), entries: [], simulation: 'saved'
  };
}

function requireInput(condition, message = 'Zkontrolujte výběr.', field) {
  if (!condition) throw new InputError(message, field);
}

const sellerName = value => typeof value === 'string' && value === value.trim() &&
  value.length >= 2 && value.length <= 120 && !/[\p{C}<>]/u.test(value);
const sellerIco = value => typeof value === 'string' && /^\d{8}$/.test(value);

export function validSellers({ receiptSellers, entries, cashRounding }) {
  if (receiptSellers === undefined) return true;
  return !cashRounding && Array.isArray(receiptSellers) && receiptSellers.every((seller, index) =>
    seller && Object.keys(seller).length === 3 && sellerName(seller.name) && sellerIco(seller.ico) &&
    Number.isSafeInteger(seller.from) && seller.from <= entries.length + 1 &&
    seller.from > (receiptSellers[index - 1]?.from ?? 0));
}

function saveSeller(state, action) {
  requireInput(!state.cashRounding);
  const name = action.name.trim();
  const ico = action.ico.trim();
  requireInput(sellerName(name), 'Zadejte jméno a příjmení nebo název firmy.', 'seller-name');
  requireInput(sellerIco(ico), 'IČO musí mít 8 číslic.', 'ico');
  // Keep the seller that was in effect when each receipt was issued.
  const from = state.entries.length + 1;
  const previous = state.receiptSellers?.filter(item => item.from < from) ?? [];
  return { ...state, receiptSellers: [...previous, { from, name, ico }] };
}

function cleanName(value) {
  const name = value.trim().replace(/\s+/gu, ' ');
  requireInput(name.length <= 60, 'Zkraťte název na 60 znaků.', 'name');
  return name;
}

export function itemById(state, id) {
  return state.items.find(item => item.id === id);
}

// A three-tile view can either fill vacancies or hide a fourth favourite.
// Only retain a preference for the other layout while their common prefix
// agrees and every referenced item still exists.
export function inheritedSelection(items, classic, visible) {
  if (!Array.isArray(classic) || !Array.isArray(visible) || classic.length > MAX_FAVOURITES ||
      visible.length !== Math.min(items.length, 3) || classic.length === visible.length) return false;
  const shorter = classic.length < visible.length ? classic : visible;
  const longer = shorter === classic ? visible : classic;
  return new Set(longer).size === longer.length && longer.every(id => items.some(item => item.id === id)) &&
    shorter.every((id, i) => longer[i] === id);
}

function chooseFavourites({ classicFavourites, cashierFavourites, ...state }, favourites) {
  return { ...state, favourites };
}

export function mustReplaceFavourite(state, id) {
  return state.favouriteSlots && state.items.length > 3 && state.favourites.includes(id);
}

function saveItem(state, action) {
  const { id, kind } = action;
  const old = itemById(state, id);
  requireInput((!id || old?.kind === kind) && Object.hasOwn(KINDS, kind));
  const name = cleanName(action.name);
  requireInput(name.length > 0, 'Doplňte název.', 'name');
  const price = priceFrom(action.price);
  const item = { id: old?.id ?? state.nextItem, name, kind, price };
  if (old?.icon && old.name === name) item.icon = old.icon;
  let favourites = state.favourites;
  // A short cashier catalogue has a tile for every item. Fill vacant
  // positions on creation, keeping the operator's existing order.
  const fill = !old && state.favouriteSlots && favourites.length < state.favouriteSlots;
  const favourite = action.favourite || fill;
  if (state.favouriteSlots && !favourite && favourites.includes(id)) {
    throw new InputError('Nejdřív vyberte jinou oblíbenou položku.');
  }
  if (!favourite) favourites = favourites.filter(key => key !== item.id);
  else if (!favourites.includes(item.id) && favourites.length === (state.favouriteSlots ?? MAX_FAVOURITES)) {
    requireInput(favourites.includes(action.replace), 'Vyberte, co nahradit.', 'replace');
    favourites = favourites.map(key => key === action.replace ? item.id : key);
  } else if (!favourites.includes(item.id)) {
    favourites = [...favourites, item.id];
  }
  const next = {
    ...state, favourites,
    items: old ? state.items.map(i => i.id === id ? item : i) : [...state.items, item],
    nextItem: old ? state.nextItem : state.nextItem + 1
  };
  if (fill) return { ...next, classicFavourites: state.classicFavourites ?? state.favourites };
  return favourites.length === state.favourites.length && favourites.every((id, i) => state.favourites[i] === id) ?
    next : chooseFavourites(next, favourites);
}

export function groupIds(state, group) {
  if (group === 'favourites') return state.favourites;
  requireInput(Object.hasOwn(KINDS, group));
  return state.items.filter(i => i.kind === group).map(i => i.id);
}

function reorder(state, { group, ids }) {
  const original = groupIds(state, group);
  const selected = new Set(ids);
  requireInput(ids.length === original.length && selected.size === ids.length && original.every(id => selected.has(id)));
  if (group === 'favourites') return chooseFavourites(state, ids.slice());
  const byId = new Map(state.items.map(item => [item.id, item]));
  let index = 0;
  const items = state.items.map(item => item.kind === group ? byId.get(ids[index++]) : item);
  return { ...state, items };
}

function updateLines(state, lines) {
  requireInput(lines.every(l => l.qty <= MAX_QTY), 'Nejvýše 99 kusů jedné položky.');
  return { ...state, draft: { lines, corrects: state.draft.corrects, method: null } };
}

// A draft keeps the name and price at selection time, even across a
// catalogue change. A discounted line is never a full-price selection.
export function basketIndex(lines, { id, name, price }) {
  return lines.findIndex(line => line.itemId === id && line.name === name &&
    line.price === price && line.originalPrice === undefined);
}

function addItem(state, action) {
  const item = action.type === 'custom'
    ? { id: null, name: cleanName(action.name ?? '') || 'Jiná částka', price: priceFrom(action.price) }
    : itemById(state, action.id);
  requireInput(item);
  const { id, name, price } = item;
  const lines = state.draft.lines.slice();
  const index = basketIndex(lines, item);
  const counted = action.type === 'addUnits';
  if (counted) {
    requireInput(state.favouriteSlots && item.kind === 'product' && index === -1 &&
      Number.isSafeInteger(action.qty) && action.qty > 0);
  }
  if (index >= 0) lines[index] = { ...lines[index], qty: lines[index].qty + 1 };
  else lines.push({ itemId: id, name, price, qty: counted ? action.qty : 1 });
  return updateLines(state, lines);
}

// Discounts change only this basket line. Keep its original unit price so
// another edit replaces the discount instead of accidentally stacking it.
function discount(state, { index, amount }) {
  const lines = state.draft.lines.slice();
  const line = lines[index];
  requireInput(line);
  const { originalPrice = line.price, ...base } = line;
  const reduction = amount === null ? 0 : priceFrom(amount);
  requireInput(reduction < originalPrice, 'Sleva musí být menší než cena.', 'price');
  lines[index] = reduction
    ? { ...base, originalPrice, price: originalPrice - reduction }
    : { ...base, price: originalPrice };
  return updateLines(state, lines);
}

export function entryById(state, id) {
  return state.entries[id - 1];
}

export function recentEntries(state) {
  const time = entry => entry.savedAt ?? entry.createdAt;
  return state.entries.slice().sort((a, b) => time(b) - time(a) || b.id - a.id);
}

// Practice and Playground keep exact exercise amounts. The separate
// register stores any cash difference on the receipt, never on a product.
export function quote(state, method, lines, sign = 1, returned = 0) {
  const raw = sign * total(lines);
  const rounding = state.cashRounding ? adjustment(method, raw, returned) : 0;
  const amount = raw + rounding;
  if (state.cashRounding) {
    requireInput(amount !== 0, sign === 1 ? 'Hotově lze zaplatit nejméně 1 Kč.' :
      'Po zaokrouhlení vychází 0 Kč. Vyberte jinou částku.', sign === 1 ? undefined : 'price');
    requireInput(Math.abs(amount) <= MAX_RECEIPT, 'Částka je příliš vysoká. Upravte prodej.');
  }
  return { amount, rounding };
}

function pricedLines(state, method, lines, sign = 1, returned = 0) {
  const { rounding } = quote(state, method, lines, sign, returned);
  return rounding ? { lines, rounding } : { lines };
}

function confirmSale(state, now) {
  const { lines, method, corrects } = state.draft;
  requireInput(lines.length && Object.hasOwn(METHODS, method), 'Zvolte, jak zaplatit.');
  const entry = {
    id: state.entries.length + 1, type: 'sale', method, ...pricedLines(state, method, lines), corrects,
    status: state.simulation, createdAt: now, savedAt: state.simulation === 'saved' ? now : null
  };
  return { ...state, entries: [...state.entries, entry], draft: emptyDraft(), simulation: 'saved' };
}

export function signedAmount(entry) {
  return (entry.type === 'sale' ? 1 : -1) * total(entry.lines) + (entry.rounding ?? 0);
}

export function dayTotals(state, now = Date.now()) {
  const today = day(now);
  const methods = {};
  let net = 0;
  for (const entry of state.entries) {
    if (entry.status !== 'saved' || day(entry.savedAt) !== today) continue;
    const amount = signedAmount(entry);
    net += amount;
    methods[entry.method] = (methods[entry.method] || 0) + amount;
  }
  return { net, methods };
}

export function balance(state, id) {
  const sale = entryById(state, id);
  requireInput(sale?.type === 'sale' && sale.status === 'saved', 'Vyberte uložený prodej.');
  const left = sale.lines.map(line => line.price * line.qty);
  const linked = state.entries.filter(e => e.refunds === id || e.corrects === id);
  let remaining = signedAmount(sale);
  let returned = 0;
  for (const entry of linked) {
    if (entry.refunds !== id) continue;
    remaining += signedAmount(entry);
    returned += total(entry.lines);
    for (const line of entry.lines) left[line.index] -= line.price * line.qty;
  }
  return { linked, left, remaining, returned };
}

// Each amount is allocated to a specific original line. A part of a single
// service can be returned as well as a whole product or the entire remainder.
export function refundQuote(state, action) {
  const { left, remaining, returned } = balance(state, action.id);
  requireInput(remaining > 0, 'Už není co vrátit.');
  const sale = entryById(state, action.id);
  const amounts = action.type === 'reverse' ? left : action.amounts;
  requireInput(amounts.length === left.length && amounts.some(Boolean), 'Vyberte, co vrátit.');
  const lines = [];
  for (const [index, available] of left.entries()) {
    const amount = amounts[index];
    requireInput(Number.isSafeInteger(amount) && amount >= 0 && amount <= available,
      'Tolik už vrátit nejde.', 'price');
    const { name, price } = sale.lines[index];
    const qty = Math.floor(amount / price);
    if (qty) lines.push({ index, name, price, qty });
    if (amount % price) lines.push({ index, name, price: amount % price, qty: 1, partial: true });
  }
  return pricedLines(state, sale.method, lines, -1, returned);
}

export function refundLines(state, action) {
  return refundQuote(state, action).lines;
}

function refund(state, action, now) {
  const prices = refundQuote(state, action);
  const entry = {
    id: state.entries.length + 1, type: action.type, method: entryById(state, action.id).method,
    ...prices, refunds: action.id, status: 'saved', createdAt: now, savedAt: now
  };
  return { ...state, entries: [...state.entries, entry] };
}

function reenter(state, id) {
  const { remaining, linked } = balance(state, id);
  requireInput(!remaining && !linked.some(e => e.corrects === id), 'Tento prodej už nelze opravit.');
  requireInput(!state.draft.lines.length && !state.draft.corrects, 'Nejdřív dokončete rozdělaný prodej.');
  return { ...state, draft: { ...emptyDraft(), lines: entryById(state, id).lines, corrects: id } };
}

// A correction is an accounting adjustment. Do not edit the sale in place
// or make the operator start another sale from scratch after reversing it.
export function correctedLines(state, { id, index, price }) {
  const sale = entryById(state, id);
  const { remaining } = balance(state, id);
  requireInput(remaining === signedAmount(sale) && Number.isInteger(index) && sale.lines[index]);
  const cents = priceFrom(price);
  requireInput(cents !== sale.lines[index].price, 'Zadejte jinou cenu.', 'price');
  const lines = sale.lines.map((line, i) => {
    if (i !== index) return line;
    const { originalPrice, ...base } = line;
    return { ...base, price: cents };
  });
  quote(state, sale.method, lines);
  return lines;
}

function correctPrice(state, action, now) {
  const lines = correctedLines(state, action);
  const original = entryById(state, action.id);
  const reversed = refund(state, { type: 'reverse', id: original.id }, now);
  const correction = {
    id: reversed.entries.length + 1, type: 'sale', method: original.method, ...pricedLines(state, original.method, lines),
    corrects: original.id, status: 'saved', createdAt: now, savedAt: now
  };
  return { ...reversed, entries: [...reversed.entries, correction] };
}

function paymentInstant(started, paidAt, now) {
  if (started === undefined && paidAt === undefined) return now;
  requireInput(Number.isSafeInteger(started) && started <= now, 'Zkontrolujte čas v telefonu. Zavolejte podpoře.');
  if (paidAt === undefined) {
    requireInput(day(started) === day(now), 'Změnil se den. Otevřete Salon znovu a zkontrolujte datum platby.');
    return now;
  }
  requireInput(Number.isSafeInteger(paidAt) && paidAt >= started && paidAt <= now,
    'Zkontrolujte čas platby. Pokud si nejste jistá, zavolejte podpoře.');
  return paidAt;
}

export function change(state, action, now = Date.now()) {
  const { id, index, type } = action;
  // Reserve a live cash payout in the same revisioned store as receipts.
  // A retry or restart must resolve exactly this return before other edits.
  if (state.cashRefund) {
    const { cashRefund, ...base } = state;
    if (type === 'cancelCashRefund') return base;
    requireInput(type === 'refund' && id === cashRefund.id &&
      JSON.stringify(action.amounts) === JSON.stringify(cashRefund.amounts));
    return refund(base, cashRefund, paymentInstant(cashRefund.startedAt, action.paidAt, now));
  }
  switch (type) {
    case 'beginCashRefund':
      requireInput(state.cashRounding && action.refund?.type === 'refund' &&
        entryById(state, action.refund.id)?.method === 'cash');
      refundQuote(state, action.refund);
      return { ...state, cashRefund: { ...action.refund, startedAt: now } };
    case 'saveSeller': return saveSeller(state, action);
    case 'setFavourites': {
      const ids = action.ids;
      requireInput(state.favouriteSlots && !state.draft.lines.length && Array.isArray(ids) &&
        [3, 5].includes(ids.length) && new Set(ids).size === ids.length && ids.every(key => itemById(state, key)),
      'Vyberte různé položky.');
      return chooseFavourites({ ...state, favouriteSlots: ids.length }, ids.slice());
    }
    case 'saveItem': return saveItem(state, action);
    case 'reorder': return reorder(state, action);
    case 'deleteItem': {
      requireInput(!mustReplaceFavourite(state, id),
        'Nejdřív vyberte jinou oblíbenou položku.');
      requireInput(itemById(state, id));
      const { classicFavourites, cashierFavourites, ...base } = state;
      const items = state.items.filter(i => i.id !== id);
      const favourites = state.favourites.filter(key => key !== id);
      const classic = classicFavourites?.filter(key => key !== id);
      return { ...base, items, favourites,
        ...(inheritedSelection(items, classic, favourites) && { classicFavourites: classic }),
        ...(inheritedSelection(items, favourites, cashierFavourites) && { cashierFavourites }) };
    }
    case 'addUnits':
    case 'add':
    case 'custom': return addItem(state, action);
    case 'discount': return discount(state, action);
    case 'quantity': {
      const lines = state.draft.lines.slice();
      requireInput(lines[index] && Number.isInteger(action.qty) && action.qty >= 0);
      if (action.qty === 0) lines.splice(index, 1);
      else lines[index] = { ...lines[index], qty: action.qty };
      return updateLines(state, lines);
    }
    case 'clear': return { ...state, draft: emptyDraft() };
    case 'method':
      requireInput(state.draft.lines.length && (action.method === null || Object.hasOwn(METHODS, action.method)));
      if (action.method) quote(state, action.method, state.draft.lines);
      // Only a dedicated register can recover an interrupted payment.
      // Opening the payment screen is never evidence that money moved.
      return { ...state, draft: { lines: state.draft.lines, corrects: state.draft.corrects,
        method: action.method, ...(state.cashRounding && action.method && { startedAt: now }) } };
    case 'confirm':
      requireInput(action.paidAt === undefined || state.cashRounding);
      return confirmSale(state, paymentInstant(state.draft.startedAt, action.paidAt, now));
    case 'checkTransfer': {
      const next = { ...state, paymentChecks: [...(state.paymentChecks ?? []), { id, at: now, result: action.result }] };
      requireInput(validChecks(next), 'Zkontrolujte platbu a čas v telefonu.');
      return next;
    }
    case 'correctPrice': return correctPrice(state, action, now);
    case 'refund':
    case 'reverse': return refund(state, action, now);
    case 'reenter': return reenter(state, id);
    case 'simulate':
      requireInput(Object.hasOwn(OUTCOMES, action.result));
      return { ...state, simulation: action.result };
    case 'recover': {
      const attempt = entryById(state, id);
      requireInput(attempt && attempt.status !== 'saved', 'Tento prodej už je uložený.');
      const saved = { ...attempt, recoveredFrom: attempt.status, status: 'saved', savedAt: now };
      return { ...state, entries: state.entries.map(e => e.id === id ? saved : e) };
    }
    case 'reset': return { ...samples(), revision: state.revision };
    default: throw new Error('Unknown practice action');
  }
}
