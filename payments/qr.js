// Bundled locally for Zkouška EET only. No account lookup or payment API.
import { composeIBAN, isValidIBAN } from 'ibantools';
import QRCode from 'qrcode/lib/core/qrcode.js';

// Reserved for demonstrating the layout. Never accept it as a destination.
export const exampleAccount = composeIBAN({ countryCode: 'CZ', bban: '0'.repeat(20) });

// CNB 169/2011, annex. Check prefix and base independently, including
// combinations where there is no possible final check digit.
function domesticPart(digits) {
  let sum = 0;
  for (const digit of digits) sum = (2 * sum + Number(digit)) % 11;
  return sum === 0;
}

export function receivingAccount(input) {
  if (typeof input !== 'string') return null;
  const value = input.toUpperCase().replace(/[ \u00a0\u202f]/g, '');
  const domestic = /^(?:(\d{1,6})-)?(\d{2,10})\/(\d{4})$/.exec(value);
  let iban = value;
  if (domestic) {
    const [, prefix = '', number, bank] = domestic;
    const bban = bank + prefix.padStart(6, '0') + number.padStart(10, '0');
    iban = composeIBAN({ countryCode: 'CZ', bban });
  }
  if (!/^CZ\d{22}$/.test(iban) || !isValidIBAN(iban)) return null;
  const bank = iban.slice(4, 8);
  const prefix = iban.slice(8, 14);
  const number = iban.slice(14);
  if (bank === '0000' || !/[1-9].*[1-9]/.test(number) ||
      !domesticPart(prefix) || !domesticPart(number)) return null;
  const first = prefix.replace(/^0+/, '');
  return { iban, domestic: (first ? first + '-' : '') + number.replace(/^0+/, '') + '/' + bank };
}

export function paymentText(account, cents) {
  if (typeof account !== 'string') throw new TypeError('Expected a Czech IBAN');
  const code = account.toUpperCase().replaceAll(' ', '');
  const iban = code === exampleAccount ? code : receivingAccount(code)?.iban;
  if (!iban) throw new TypeError('Invalid Czech IBAN');
  if (!Number.isSafeInteger(cents) || cents < 1 || cents > 999_999_999) throw new RangeError('Invalid CZK amount');
  const amount = Math.floor(cents / 100) + '.' + String(cents % 100).padStart(2, '0');
  return 'SPD*1.0*ACC:' + iban + '*AM:' + amount + '*CC:CZK';
}

// Return only the black/white grid. No network request, bank API, receipt,
// local settlement or automatic report is triggered by rendering it.
export function paymentGrid(account, cents) {
  const { modules } = QRCode.create(paymentText(account, cents), { errorCorrectionLevel: 'M' });
  return { size: modules.size, cells: modules.data, quietZone: 4 };
}
