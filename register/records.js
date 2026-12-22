import { signedAmount, MAX_QTY } from '../app/model.js';
import { adjustment, MAX_PRICE, total } from '../app/money.js';
import { validSnapshot } from '../app/schema.js';
import { InvalidSale } from '../reporting/ledger.js';

const only = (item, allowed) => item && typeof item === 'object' && !Array.isArray(item) &&
  Object.keys(item).every(key => allowed.includes(key));
const positive = value => Number.isSafeInteger(value) && value > 0;
const label = name => typeof name === 'string' && name.trim() && name.length <= 60 && !/[\p{C}]/u.test(name);
export function validCatalogue(data) {
  return only(data, ['items', 'favourites', 'nextItem']) && Array.isArray(data.items) && data.items.length <= 500 &&
    data.items.every(item => only(item, ['kind', 'id', 'name', 'price', 'icon']) && label(item.name) &&
      (item.icon === undefined || ['face', 'brow', 'jar', 'bottle'].includes(item.icon))) &&
    validSnapshot({ ...data, draft: { lines: [], corrects: null, method: null },
      version: 1, revision: 0, entries: [], simulation: 'saved' });
}

// The journal derives its amount from the receipt. The following projection
// is the only data forwarded to the reporting queue. No buyer fields exist.
export function record(entry, register) {
  const sale = entry?.type === 'sale';
  const ref = sale ? 'corrects' : 'refunds';
  const parent = entry?.[ref];
  const regular = ['itemId', 'name', 'qty', 'price', 'originalPrice'];
  const returned = ['index', 'name', 'qty', 'price', 'partial'];
  if (!only(entry, ['type', 'method', 'id', 'status', 'lines', 'createdAt', 'savedAt', 'rounding', ref]) ||
      !['sale', 'refund', 'reverse'].includes(entry.type) || !(positive(parent) || (sale && parent === null)) ||
      !['cash', 'qr'].includes(entry.method) || entry.status !== 'saved' || entry.createdAt !== entry.savedAt ||
      !positive(entry.id) || !positive(entry.createdAt) || !Array.isArray(entry.lines) ||
      !entry.lines.length || entry.lines.length > (sale ? 100 : 200) ||
      !entry.lines.every(line => only(line, sale ? regular : returned) && label(line.name) &&
        positive(line.qty) && line.qty <= MAX_QTY && positive(line.price) && line.price <= MAX_PRICE &&
        (sale ? (line.itemId === null || positive(line.itemId)) &&
          (line.originalPrice === undefined || (positive(line.originalPrice) &&
            line.originalPrice <= MAX_PRICE && line.originalPrice > line.price)) :
          Number.isSafeInteger(line.index) && line.index >= 0 &&
          (line.partial === undefined || (line.partial === true && line.qty === 1))))) throw new InvalidSale();
  if (entry.rounding !== undefined && (entry.method !== 'cash' || !Number.isInteger(entry.rounding) ||
      !entry.rounding || Math.abs(entry.rounding) > 99)) throw new InvalidSale();
  const cents = signedAmount(entry);
  if ((entry.method === 'cash' && cents % 100 !== 0) || (sale ? cents <= 0 : cents >= 0) ||
      (sale && (entry.rounding ?? 0) !== adjustment(entry.method, total(entry.lines)))) throw new InvalidSale();
  return { register, sequence: entry.id, at: entry.createdAt, cents,
    kind: entry.corrects ? 'corrected' : entry.type, parent };
}

export function validateReturns(entry, original, previous) {
  if (!original || original.type !== 'sale' || original.method !== entry.method) throw new InvalidSale();
  const left = original.lines.map(item => item.price * item.qty);
  let returned = 0;
  for (const receipt of [...previous, entry]) {
    const amount = total(receipt.lines);
    if ((receipt.rounding ?? 0) !== adjustment(original.method, -amount, returned)) throw new InvalidSale();
    returned += amount;
    for (const line of receipt.lines) {
      const first = original.lines[line.index];
      if (!first || first.name !== line.name || (line.partial ? line.price >= first.price : line.price !== first.price)) {
        throw new InvalidSale();
      }
      left[line.index] -= line.price * line.qty;
      if (left[line.index] < 0) throw new InvalidSale();
    }
    if (receipt.type === 'reverse' && left.some(Boolean)) throw new InvalidSale();
  }
}
