// One row per local record, even when the network had to retry. The
// receipt date selects the period. Checking a transfer never moves it.
import { METHODS, signedAmount } from './model.js';
import { isTransfer, lastChecks, transferLabel, waitingForCheck } from './transfers.js';

const date = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit'
});
const time = new Intl.DateTimeFormat('cs-CZ', {
  timeZone: 'Europe/Prague', hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit'
});
export const bookDay = at => date.format(at);
export const czechDate = iso => iso.split('-').reverse().join('.');
const stamp = at => czechDate(bookDay(at)) + ' ' + time.format(at);
const type = entry => entry.corrects ? 'Opravený prodej' :
  ({ sale: 'Prodej', reverse: 'Storno', refund: 'Vrácení' })[entry.type];
const storage = { saved: 'Uloženo', pending: 'Čeká', failed: 'Zamítnuto' };

export function validPeriod(from, to) {
  const valid = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
  return valid(from) && valid(to) && from <= to;
}

function totals() {
  return { count: 0, sales: 0, refund: 0, reverse: 0, net: 0, waiting: 0 };
}

function add(group, entry, cents, waiting) {
  group.count++;
  if (waiting) group.waiting++;
  if (entry.status !== 'saved') return;
  group[entry.type === 'sale' ? 'sales' : entry.type] += cents;
  group.net += cents;
  if (![group.net, group.sales, group.reverse, group.refund].every(Number.isSafeInteger)) {
    throw new RangeError('Select a shorter period');
  }
}

export function registerReport(state, trial, period) {
  if (period && !validPeriod(period.from, period.to)) throw new RangeError('Invalid period');
  const all = totals();
  const methods = new Map();
  const days = new Map();
  const rows = [];
  const checks = lastChecks(state);
  const mode = trial?.salon ? (trial.live ? 'EET' : 'ZKOUŠKA S ÚŘADEM') : trial ? 'ZKOUŠKA EET' : 'NANEČISTO';
  const ids = new Set();
  for (const entry of state.entries) {
    const at = entry.savedAt ?? entry.createdAt;
    const day = bookDay(at);
    if (period && (day < period.from || day > period.to)) continue;
    const cents = signedAmount(entry);
    const transfer = trial && isTransfer(entry);
    const check = transfer && checks.get(entry.id);
    const waiting = trial && waitingForCheck(entry, check);
    if (!methods.has(entry.method)) methods.set(entry.method, totals());
    if (!days.has(day)) days.set(day, totals());
    for (const group of [all, methods.get(entry.method), days.get(day)]) add(group, entry, cents, waiting);
    ids.add(entry.id);
    rows.push({ entry, day, at, cents, kind: type(entry), method: METHODS[entry.method],
      status: storage[entry.status], counted: entry.status === 'saved' ? cents : 0,
      transfer: transfer ? transferLabel(entry, check) : 'Nesledováno',
      ...(trial?.salon && { evidence: trial.evidence(entry.id) }),
      checked: check ? stamp(check.at) : '', report: trial ? trial.reportLabel(entry.id) : 'Bez odeslání' });
  }
  const history = (state.paymentChecks ?? []).filter(check => ids.has(check.id)).map(check => ({
    ...check, label: transferLabel(state.entries[check.id - 1], check)
  }));
  return { mode, all, rows, history, methods, days,
    range: period ? czechDate(period.from) + ' – ' + czechDate(period.to) : 'Všechny záznamy' };
}

// Each column has a label, an Excel width and an optional format. Amounts
// stay in integer haléře up to the final Excel or Czech CSV conversion.
const payments = [
  ['Režim', 19], ['Datum', 15, 'date'], ['Čas v Praze', 16], ['Číslo', 11], ['Druh', 22],
  ['Původní číslo', 18], ['Způsob platby', 19], ['Částka Kč', 19, 'money'], ['Započteno Kč', 19, 'money'],
  ['Uložení', 15], ['Kontrola převodu', 28], ['Kontrola v Praze', 24], ['Test EET', 46],
  ['Vytvořeno UTC', 32], ['Uloženo UTC', 32]
];
function columns(mode) {
  if (!['EET', 'ZKOUŠKA S ÚŘADEM'].includes(mode)) return payments;
  const fields = payments.map(field => field[0] === 'Test EET' ? ['Stav EET', 46] : field);
  return [...fields, ['Pokladna', 23], ['POK', 46], ['Přijato EET', 32], ['Kód chyby', 15], ['Upozornění', 24],
    ['Zaokrouhlení Kč', 22, 'money']];
}
function paymentRow(mode, row) {
  const e = row.entry;
  const list = [mode, row.day, time.format(row.at), e.id, row.kind, e.refunds ?? e.corrects ?? null,
    row.method, row.cents, row.counted, row.status, row.transfer, row.checked, row.report,
    new Date(e.createdAt).toISOString(), e.savedAt === null ? null : new Date(e.savedAt).toISOString()];
  const data = row.evidence;
  return data ? [...list, data.register, data.pok, data.received, data.code, data.warnings, e.rounding ?? 0] : list;
}

function csvCell(value, format) {
  if (value === null) return '';
  if (format === 'money') {
    const n = Math.abs(value);
    return (value < 0 ? '-' : '') + Math.floor(n / 100) + ',' + String(n % 100).padStart(2, '0');
  }
  if (format === 'date') return czechDate(value);
  if (typeof value === 'number') return String(value);
  // Keep spreadsheet readers from evaluating labels as expressions.
  const label = String(value).replace(/[\r\n\t]/g, ' ').replace(/^\s*[=+@-]/u, match => "'" + match);
  return '"' + label.replaceAll('"', '""') + '"';
}

export function paymentsCsv({ mode, rows }) {
  const fields = columns(mode);
  const lines = [fields.map(([name]) => csvCell(name)).join(';')];
  for (const row of rows) {
    lines.push(paymentRow(mode, row).map((cell, index) => csvCell(cell, fields[index][2])).join(';'));
  }
  return '\ufeff' + lines.join('\r\n') + '\r\n';
}

const header = value => ({ value, fontWeight: 'bold', color: '#ffffff', backgroundColor: '#79264c',
  height: 26, alignVertical: 'center' });
const totalFields = [['Doklady', 14], ['Prodeje Kč', 19, 'money'], ['Vrácení Kč', 19, 'money'],
  ['Storna Kč', 19, 'money'], ['Celkem Kč', 19, 'money'], ['Ke kontrole', 18]];
const amounts = t => [t.count, t.sales, t.refund, t.reverse, t.net, t.waiting];

function cells(fields, line, index) {
  return line.map((value, i) => {
    const format = fields[i][2];
    const style = { backgroundColor: index % 2 ? '#f9f0f3' : '#ffffff', height: 21, alignVertical: 'center' };
    if (value === null) return null;
    if (format === 'money') return { ...style, value: value / 100, format: '#,##0.00;[Red]-#,##0.00;0.00' };
    if (format === 'date') return { ...style, value: Date.parse(value) / 86400000 + 25569, format: 'dd.mm.yyyy' };
    if (typeof value === 'string') {
      // Editable names are always literal text, including leading "=".
      const clean = value.replace(/[\u0000-\u001f\ufffe\uffff]/g, ' ');
      return { ...style, value: clean, type: String, wrap: true, height: clean.length > fields[i][1] ? 40 : 21 };
    }
    return { ...style, value };
  });
}

function sheet(name, fields, lines) {
  return {
    sheet: name, orientation: 'landscape', stickyRowsCount: 1, stickyColumnsCount: 1,
    autoFilter: name !== 'Souhrn' && lines.length > 0 &&
      { from: { row: 1, column: 1 }, to: { row: lines.length + 1, column: fields.length } },
    columns: fields.map(([, width]) => ({ width })),
    data: [fields.map(([name]) => header(name)), ...lines.map((row, i) => cells(fields, row, i))]
  };
}

// Supply the standard named style expected by accountant importers.
// The pinned writer otherwise emits only individual cell formats.
const normalStyle = {
  files: { transform: { 'xl/styles.xml': { transform(xml) {
    if (xml.includes('<cellStyleXfs') || xml.includes('<cellStyles')) return xml;
    return xml.replace('<cellXfs', '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs')
      .replace('</cellXfs>', '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>');
  } } } }
};

export function excelFile(write, report) {
  return write(workbook(report), { features: [normalStyle] }).toBlob();
}

export function workbook({ mode, range, all, methods, days, rows, history, catalogue }) {
  const summaryFields = [['Způsob platby', 23], ...totalFields];
  const summary = sheet('Souhrn', summaryFields, [
    ...[...methods].map(([key, t]) => [METHODS[key], ...amounts(t)]),
    ['Celkem', ...amounts(all)]
  ]);
  const last = summary.data.at(-1);
  for (const cell of last) Object.assign(cell, { backgroundColor: '#e1f3ea', fontWeight: 'bold', height: 27 });
  const banner = (value, color, backgroundColor) =>
    [{ value, columnSpan: summaryFields.length, fontWeight: 'bold', fontSize: 13, height: 30,
      alignVertical: 'center', color, backgroundColor }, ...Array(summaryFields.length - 1).fill(null)];
  summary.data.unshift(banner('Salon · ' + mode + ' · ' + range, '#ffffff', '#57213d'),
    mode === 'EET' ? banner('Podklady pro účetní. Neuzavřené záznamy zkontrolujte ve sloupci Stav EET.', '#155347', '#e1f3ea') :
      banner('Pouze zkušební data. Nepoužívejte k daňovému přiznání.', '#813116', '#ffeddc'));
  summary.stickyRowsCount = 3;
  summary.data.push(
    banner('Celkem = uložené prodeje včetně oprav + záporná vrácení a storna.', '#30232e', '#f9f0f3'),
    banner('Období podle dokladu v Praze. Kontrola převodu je ruční, příjem peněz ověřte v bance.', '#30232e', '#f9f0f3'));
  const lines = [];
  for (const { entry, day, kind } of rows) {
    const sign = entry.type === 'sale' ? 1 : -1;
    for (const line of entry.lines) {
      const amount = sign * line.price * line.qty;
      lines.push([mode, day, entry.id, kind, line.name, line.partial ? 'Část' : 'Celá',
        line.qty, line.price, ((line.originalPrice ?? line.price) - line.price) * line.qty,
        amount, entry.status === 'saved' ? amount : 0]);
    }
    if (entry.rounding) {
      lines.push([mode, day, entry.id, kind, 'Zaokrouhlení hotovosti', 'Úprava',
        null, null, null, entry.rounding, entry.rounding]);
    }
  }
  const result = [
    summary,
    sheet('Platby', columns(mode), rows.map(row => paymentRow(mode, row))),
    sheet('Položky', [['Režim', 19], ['Datum', 15, 'date'], ['Číslo', 11], ['Druh', 22], ['Název', 42],
      ['Položka', 13], ['Počet', 10], ['Za kus Kč', 19, 'money'], ['Sleva Kč', 16, 'money'],
      ['Částka Kč', 19, 'money'], ['Započteno Kč', 19, 'money']], lines),
    sheet('Dny', [['Režim', 19], ['Datum', 15, 'date'], ...totalFields],
      [...days.keys()].sort().map(key => [mode, key, ...amounts(days.get(key))]))
  ];
  if (history.length) result.push(sheet('Kontroly převodů',
    [['Režim', 19], ['Číslo', 11], ['Datum', 15, 'date'], ['Čas v Praze', 16], ['Ruční kontrola', 30], ['Čas UTC', 32]],
    history.map(check => [mode, check.id, bookDay(check.at), time.format(check.at), check.label,
      new Date(check.at).toISOString()])));
  if (catalogue) result.push(sheet('Ceník', [['Druh', 18], ['Název', 42], ['Cena Kč', 19, 'money'], ['Oblíbené', 16]],
    catalogue.items.map(item => [item.kind === 'service' ? 'Služba' : 'Produkt', item.name, item.price,
      catalogue.favourites.includes(item.id) ? 'Ano' : 'Ne'])));
  return result;
}
