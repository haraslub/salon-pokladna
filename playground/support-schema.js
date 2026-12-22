// The technical report accepts only these event names. No free text, URLs,
// browser identifiers, receipt numbers, input values or raw exceptions.
export const events = [
  'opened', 'sale', 'pick', 'list', 'custom', 'confirm', 'discount', 'catalog', 'edit', 'order',
  'overview', 'daily', 'receipt', 'refund', 'returnAmount', 'returnReview', 'correctPrice', 'checkPrice',
  'practice', 'guide', 'result', 'help', 'backup', 'clear', 'remove', 'restore',
  'qrAccount', 'qrPreview', 'qrError', 'transferList', 'checkTransfer', 'exportRecords', 'period', 'exportError',
  'stored', 'invalid', 'storage', 'conflict', 'unreadable', 'script', 'promise', 'online', 'offline',
  'sending', 'accepted', 'rejected', 'warning', 'blocked', 'retry', 'signin', 'waiting'
];
export const lifetime = 7 * 86400000;
export const maxEvents = 20;
function validFields(data, extra) {
  const keys = [extra, 'build', 'platform', 'browser', 'version', 'width', 'online', 'events'];
  if (!data || typeof data !== 'object' || Object.keys(data).length !== keys.length ||
      !keys.every(key => Object.hasOwn(data, key))) return false;
  const bounded = (n, limit) => Number.isInteger(n) && n >= 0 && n <= limit;
  return typeof data.build === 'string' && /^[a-f0-9]{12}$/.test(data.build) &&
    ['Android', 'iOS', 'other'].includes(data.platform) &&
    ['Chrome', 'Firefox', 'Safari', 'other'].includes(data.browser) &&
    bounded(data.version, 999) && bounded(data.width, 10000) &&
    typeof data.online === 'boolean' && Array.isArray(data.events) && data.events.length <= maxEvents &&
    data.events.every(e => Array.isArray(e) && e.length === 2 && bounded(e[0], 3600) && events.includes(e[1]));
}

export function validReport(data) {
  return validFields(data, 'request') && typeof data.request === 'string' && /^[a-f0-9]{32}$/.test(data.request);
}

export function validLookup(data) {
  return validFields(data, 'receivedAt') && typeof data.receivedAt === 'string' &&
    Number.isFinite(Date.parse(data.receivedAt)) && new Date(data.receivedAt).toISOString() === data.receivedAt;
}

export const labels = {
  opened: 'Otevření aplikace', sale: 'Prodej', pick: 'Výběr položky', list: 'Seznam položek',
  custom: 'Jiná částka', confirm: 'Kontrola prodeje', discount: 'Sleva', catalog: 'Ceník',
  edit: 'Úprava položky', order: 'Pořadí položek', overview: 'Přehled', daily: 'Kontrola dne',
  receipt: 'Doklad', refund: 'Vrácení', returnAmount: 'Částka k vrácení', returnReview: 'Kontrola vrácení',
  correctPrice: 'Oprava ceny', checkPrice: 'Kontrola opravy', practice: 'Nastavení', guide: 'Návod',
  result: 'Výsledek', help: 'Pomoc', backup: 'Záloha', clear: 'Zrušení prodeje', remove: 'Odebrání z ceníku',
  qrAccount: 'Nastavení QR', qrPreview: 'Náhled QR', qrError: 'QR kód se nezdařil',
  transferList: 'Seznam převodů', checkTransfer: 'Kontrola převodu', exportRecords: 'Export pro účetní',
  period: 'Výběr období', exportError: 'Soubor se nepodařilo vytvořit',
  restore: 'Obnova', stored: 'Uloženo', invalid: 'Chyba zadání', storage: 'Chyba úložiště',
  conflict: 'Změna v jiném okně', unreadable: 'Data nelze přečíst', script: 'Chyba aplikace',
  promise: 'Chyba na pozadí', online: 'Připojeno', offline: 'Bez internetu', sending: 'Odesílání do testu',
  accepted: 'Test EET potvrzen', rejected: 'Test EET odmítnut', warning: 'Test EET s upozorněním',
  blocked: 'Čeká na původní záznam', retry: 'Další pokus', signin: 'Nutné přihlášení', waiting: 'Čeká na test'
};
