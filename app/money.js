// Store and sum integer haléře. An extra decimal place is an input error,
// never a reason to round the operator's entry without asking.
const CZK = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 0 });
export const MAX_PRICE = 99_999_999;
export const MAX_RECEIPT = 9_999_999_999;

export class InputError extends Error {
  constructor(message, field) {
    super(message);
    this.field = field;
  }
}

export function priceFrom(text) {
  const match = /^(\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[,.](\d{1,2}))?$/.exec(String(text).trim());
  if (!match) throw new InputError('Napište třeba 99,50.', 'price');
  const cents = Number(match[1].replace(/\s/gu, '')) * 100 + Number((match[2] || '').padEnd(2, '0'));
  if (!cents) throw new InputError('Zadejte víc než 0 Kč.', 'price');
  if (cents > MAX_PRICE) throw new InputError('Nejvýše 999 999,99 Kč.', 'price');
  return cents;
}

function fraction(amount) {
  return amount % 100 ? ',' + String(amount % 100).padStart(2, '0') : '';
}

export function priceInput(amount) {
  return Math.floor(amount / 100) + fraction(amount);
}

export function money(amount) {
  const value = Math.abs(amount);
  // Give enlarged text natural wrapping points between thousands groups
  // and before the currency, instead of breaking a decimal or the word Kč.
  const whole = CZK.format(Math.floor(value / 100)).replace(/\s/gu, ' ');
  return (amount < 0 ? '−' : '') + whole + fraction(value) + ' Kč';
}

export function total(lines) {
  return lines.reduce((sum, line) => sum + line.price * line.qty, 0);
}

// Czech cash is collected in whole crowns. Round the final basket once.
// For split returns, issue the change in the cumulative rounded amount
// so the last refund brings the actual cash balance exactly to zero.
const crowns = cents => Math.floor((cents + 50) / 100) * 100;
export function cashAmount(cents, returned = 0) {
  return crowns(returned + cents) - crowns(returned);
}

export function adjustment(method, amount, returned = 0) {
  return method === 'cash' ? Math.sign(amount) * (cashAmount(Math.abs(amount), returned) - Math.abs(amount)) : 0;
}

const zone = 'Europe/Prague';
const dayFormat = new Intl.DateTimeFormat('cs-CZ', { timeZone: zone, dateStyle: 'medium' });
const clockFormat = new Intl.DateTimeFormat('cs-CZ', { timeZone: zone, hour: '2-digit', minute: '2-digit' });
export const day = time => dayFormat.format(time);
export const clock = time => clockFormat.format(time);
