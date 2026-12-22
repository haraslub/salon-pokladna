// Separate integer arithmetic for the backup reader and the register's
// scheduled comparison. Do not copy the checkout's rounded or signed total.
import { MAX_RECEIPT } from '../app/money.js';
import { Conflict } from '../reporting/ledger.js';
import { validateReturns } from './records.js';

const ensure = ok => { if (!ok) throw new Conflict(); };
const raw = receipt => receipt.lines.reduce((sum, line) => sum + line.qty * line.price, 0);
const crowns = amount => amount - amount % 100 + (amount % 100 >= 50 ? 100 : 0);

export function recount(entry, original, earlier = []) {
  const sale = entry.type === 'sale';
  const base = raw(entry);
  let prior = 0;
  if (!sale || entry.corrects) {
    ensure(original?.type === 'sale' && original.id === (sale ? entry.corrects : entry.refunds) &&
      original.id < entry.id && original.createdAt <= entry.createdAt);
    for (const receipt of earlier) {
      ensure(receipt.refunds === original.id && receipt.id < entry.id);
      prior += raw(receipt);
    }
    if (sale) {
      const expected = original.method === 'cash' ? crowns(raw(original)) : raw(original);
      ensure((original.method === 'cash' ? crowns(prior) : prior) === expected);
    } else validateReturns(entry, original, earlier);
  }
  const collected = sale ? 0 : prior;
  const amount = entry.method === 'cash' ? crowns(collected + base) - crowns(collected) : base;
  const sign = sale ? 1 : -1;
  ensure(Number.isSafeInteger(amount) && amount > 0 && amount <= MAX_RECEIPT &&
    (entry.rounding ?? 0) === sign * (amount - base));
  return sign * amount;
}
