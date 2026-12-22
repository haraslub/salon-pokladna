// Trusted computer only. Read the encrypted backup and, optionally, the
// operator's own DIS+ CSV. No credentials, uploads or automatic corrections.
import { parse } from 'csv-parse/sync';
import { validPeriod } from '../../app/books.js';
import { money, MAX_RECEIPT } from '../../app/money.js';
import { MAX_ARCHIVE_BYTES } from '../../register/evidence.js';
import { paymentTime } from '../../register/payment-time.js';
import { stamp } from '../../reporting/soap.js';
import { SetupError } from '../access.js';
import { privateFile, validateKit } from './kit.js';
import { readArchive } from './recovery.js';

const invalid = 'Zkontrolujte CSV z DIS+. Potřebuji sloupce id_pokl, porad_cis, dat_trzby, celk_trzba a pok.';
const ensure = (ok, text = invalid) => { if (!ok) throw new SetupError(text); };
const maxCSV = 16 * 1024 * 1024;
const aliases = {
  register: ['idpokl', 'pokladna', 'oznacenipokladny', 'oznacenipokladnihozarizeni', 'idpokladny'],
  id: ['poradcis', 'poradovecislo', 'poradovecislouctenky', 'poradovecislotrzby'],
  time: ['dattrzby', 'datumacastrzby', 'datumacasprijetitrzby'],
  amount: ['celktrzba', 'celkovacastkatrzby', 'celkovacastkatrzbykc', 'castkatrzby', 'castkakc'],
  pok: ['pok', 'potvrzovacikod'],
  unit: ['idjednotky', 'cisloevidencnijednotky'],
  eic: ['eicpopl', 'eic', 'eicpoplatnika']
};

function table(input) {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(input);
    ensure(input.length <= maxCSV && text.trim() && !text.includes('\0'));
    const header = text.split(/\r?\n/, 1)[0];
    const separator = [';', ',', '\t'].filter(value => header.includes(value));
    ensure(separator.length === 1);
    const [names, ...rows] = parse(text, { delimiter: separator[0], trim: true,
      skip_empty_lines: true, max_record_size: 32768, relax_column_count: false });
    const indexes = {};
    for (const [i, label] of names.entries()) {
      const field = label.normalize('NFD').toLowerCase().replace(/\p{M}/gu, '').replace(/[\s_()/-]/g, '');
      const name = Object.keys(aliases).find(key => aliases[key].includes(field));
      if (!name) continue;
      ensure(!Object.hasOwn(indexes, name));
      indexes[name] = i;
    }
    ensure(['register', 'id', 'time', 'amount', 'pok'].every(key => Object.hasOwn(indexes, key)));
    return { rows, indexes };
  } catch { throw new SetupError(invalid); }
}

// Reject spreadsheet formulas, exponents, partial values and rounding.
export function signedCents(input) {
  const match = /^(-?)(\d{1,13})(?:[,.](\d{1,2}))?$/.exec(input);
  ensure(match, 'Částku zadejte v Kč bez mezer a nejvýše se dvěma desetinnými místy.');
  return (match[1] ? -1 : 1) * (Number(match[2]) * 100 + Number((match[3] ?? '').padEnd(2, '0')));
}

function localTime(value) {
  const czech = /^(\d\d?)\.(\d\d?)\.(\d{4}) (\d\d:\d\d:\d\d)$/.exec(value);
  if (czech) value = [czech[3], czech[2].padStart(2, '0'), czech[1].padStart(2, '0')].join('-') + 'T' + czech[4];
  value = value.replace(' ', 'T');
  ensure(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:Z|[+-]\d\d:\d\d)?$/.test(value));
  const day = value.slice(0, 10);
  ensure(validPeriod(day, day) && Number(value.slice(11, 13)) <= 23);
  // The repeated autumn hour requires an explicit offset. A wall clock
  // alone cannot distinguish the two possible instants.
  const at = value.length === 19 ? paymentTime(day, value.slice(11), 0, Date.UTC(2100, 0, 1)) : Date.parse(value);
  ensure(Number.isSafeInteger(at) && at >= Date.UTC(2026, 6, 1) && at < Date.UTC(2100, 0, 1));
  return stamp(at);
}

export function audit(report, config, day, csv) {
  ensure(!day || validPeriod(day, day), 'Zadejte platné datum ve tvaru RRRR-MM-DD.');
  const local = new Map();
  let net = 0, confirmed = 0, pending = 0, warnings = 0;
  for (const row of report.rows) {
    if (day && row.day !== day) continue;
    net += row.cents;
    if (row.evidence.pok) confirmed += row.cents;
    else pending++;
    if (row.evidence.warnings) warnings++;
    ensure(Number.isSafeInteger(net) && Number.isSafeInteger(confirmed));
    local.set(row.entry.id, row);
  }
  const summary = { count: local.size, net, confirmed, pending, warnings };
  if (!csv) return summary;
  ensure(day, 'Pro porovnání s DIS+ vyberte den.');
  const { rows, indexes } = table(csv);
  const seen = new Set(), confirmations = new Set();
  let external = 0, count = 0, extra = 0, duplicates = 0, differences = 0;
  for (const row of rows) {
    const field = name => row[indexes[name]]?.trim();
    ensure(field('register'));
    if (field('register') !== config.register) continue;
    const time = localTime(field('time'));
    if (time.slice(0, 10) !== day) continue;
    if (indexes.unit !== undefined) ensure(field('unit') === config.unit, 'Nesouhlasí evidenční jednotka v CSV.');
    if (indexes.eic !== undefined) ensure(field('eic') === config.eic, 'Nesouhlasí EIČ v CSV.');
    const id = Number(field('id'));
    const cents = signedCents(field('amount'));
    const pok = field('pok').toLowerCase();
    ensure(/^[1-9]\d*$/.test(field('id')) && Number.isSafeInteger(id) && cents && Math.abs(cents) <= MAX_RECEIPT &&
      /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}-(?!ff)[a-f0-9]{2}$/.test(pok));
    count++;
    ensure(Number.isSafeInteger(external += cents));
    if (seen.has(id) || confirmations.has(pok)) duplicates++;
    seen.add(id);
    confirmations.add(pok);
    const saved = local.get(id);
    if (!saved) extra++;
    else if (saved.cents !== cents || saved.evidence.pok.toLowerCase() !== pok ||
        stamp(saved.at) !== time) differences++;
  }
  const missing = [...local.keys()].filter(id => !seen.has(id)).length;
  const matches = local.size > 0 && local.size === count && net === external &&
    !(missing || extra || duplicates || differences || pending);
  return { ...summary, comparison: { matches, count, external, missing, extra, duplicates, differences } };
}

export async function inspectBackup(data, ask, info, read = privateFile) {
  const config = validateKit(data, data.stage);
  const archive = await read(await ask('Celá cesta ke stažené záloze .salon'), MAX_ARCHIVE_BYTES);
  const report = readArchive(archive, config);
  const day = await ask('Datum v Praze ve tvaru RRRR-MM-DD, nebo Enter pro celou zálohu');
  const path = day && await ask('Celá cesta k CSV z DIS+, nebo Enter pouze pro kontrolu zálohy');
  const summary = audit(report, config, day, path && await read(path, maxCSV));
  const { count, net, confirmed, pending, warnings, comparison } = summary;
  info('Salon · záznamů ' + count + ' · celkem ' + money(net) + ' · potvrzeno ' + money(confirmed));
  info('Bez potvrzení ' + pending + ' · s upozorněním ' + warnings);
  if (!comparison) {
    info('Ověřena pouze vnitřní shoda zálohy. Porovnejte také součty v DIS+.');
  } else {
    info('DIS+ · záznamů ' + comparison.count + ' · celkem ' + money(comparison.external));
    info('V CSV chybí ' + comparison.missing + ' · navíc ' + comparison.extra +
      ' · duplicity ' + comparison.duplicates + ' · jiné údaje ' + comparison.differences);
    info(comparison.matches ? 'Záznamy v záloze a v CSV souhlasí.' :
      'Shoda nepotvrzena. Ověřte rozsah, pokladnu a čas aktualizace v DIS+.');
  }
  if (pending || warnings || (comparison && !comparison.matches)) {
    throw new SetupError('Zkontrolujte původní záznamy. Neopakujte prodej. Soubory zůstaly beze změny.');
  }
}
