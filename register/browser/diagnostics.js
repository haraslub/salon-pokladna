// Local, in-memory troubleshooting. Only fixed event names and small
// numeric codes can enter the text that the operator sees before copying.
import { shareReport } from './assistance.js';
import { stage } from './release.js';

const recent = [];
const phrases = {
  opened: 'otevření', sale: 'prodej', pick: 'výběr', list: 'seznam', custom: 'jiná částka',
  confirm: 'potvrzení', discount: 'sleva', catalog: 'ceník', edit: 'úprava', order: 'řazení',
  overview: 'přehled', daily: 'kontrola dne', receipt: 'účtenka', refund: 'vrácení', returnAmount: 'částka vrácení',
  returnReview: 'kontrola vrácení', correctPrice: 'oprava ceny', checkPrice: 'kontrola ceny',
  practice: 'nastavení', guide: 'návod', result: 'výsledek', help: 'pomoc', backup: 'záloha',
  clear: 'zrušení', remove: 'odebrání', seller: 'údaje prodejce', inspectQr: 'kontrola QR',
  transferList: 'převody', checkTransfer: 'kontrola převodu', exportRecords: 'export',
  period: 'období', exportError: 'chyba exportu', stored: 'uloženo', invalid: 'chybný vstup',
  storage: 'chyba uložení', conflict: 'nesoulad', unreadable: 'nelze načíst', script: 'chyba aplikace',
  promise: 'nedokončeno', online: 'připojeno', offline: 'bez připojení', sending: 'odesílání',
  accepted: 'přijato', rejected: 'odmítnuto', warning: 'upozornění', blocked: 'čeká na původní',
  retry: 'další pokus', waiting: 'čekání', resume: 'obnovení', review: 'nesoulad evidence'
};
export function trace(event) {
  if (!Object.hasOwn(phrases, event)) return;
  recent.push({ at: Date.now(), event: phrases[event] });
  if (recent.length > 20) recent.shift();
}
trace('opened');
for (const name of ['online', 'offline']) addEventListener(name, () => trace(name));
addEventListener('error', () => trace('script'));
addEventListener('unhandledrejection', () => trace('promise'));

function details(condition, results) {
  const now = Date.now();
  const codes = new Set();
  for (const result of results) {
    if (Number.isSafeInteger(result.code) && Math.abs(result.code) <= 999) codes.add('E' + result.code);
    for (const warning of result.warnings ?? []) {
      if (Number.isSafeInteger(warning) && warning >= 1 && warning <= 999) codes.add('W' + warning);
    }
  }
  return [
    (stage === 'live' ? 'Pokladna' : 'Zkouška EET') + ' · SALON_BUILD_TAG',
    navigator.onLine ? phrases.online : phrases.offline,
    ({ closed: 'pozastaveno', period: 'mimo období', certificate: 'certifikát', connection: 'spojení s úřadem',
      review: 'nesoulad evidence' })[condition],
    [...codes].slice(0, 10).join(' '),
    recent.filter(({ at }) => at <= now && now - at <= 3600000).map(({ event }) => event).join(' → ')
  ].filter(Boolean).join('\n');
}

export function diagnostics(condition, results) {
  return shareReport(details(condition, results));
}
