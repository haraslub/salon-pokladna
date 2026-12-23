import { bookDay, validPeriod, paymentsCsv, excelFile } from '../app/books.js';
import { download } from '../app/download.js';
import { audit, maxCSV } from '../cloudflare/register/compare.js';
import { api, journal } from './api.js';
import { action, actions, box, button, card, details, field, h, input, labels, money, note,
  notice, problem, row, select, span, text, when } from './ui.js';

function attempts(sequence) {
  const panel = box('list');
  let before = Number.MAX_SAFE_INTEGER;
  const more = action('Zobrazit pokusy o odeslání', async () => {
    const rows = await api('attempts', { sequence, before });
    if (!rows.length) panel.append(note('Bez pokusů o odeslání.'));
    for (const item of rows) {
      panel.append(row(when(item.sent) + ' · č. ' + item.sequence, (labels[item.status] ?? 'Přerušeno') +
        (item.code == null ? '' : ' · E' + item.code)));
      before = item.position;
    }
    more.textContent = 'Starší pokusy';
    more.hidden = rows.length < 100;
  });
  return box('stack', panel, more);
}

function receipt(record, result) {
  const { entry, kind, evidence, cents, method, transfer, checked, at, report } = record;
  const parent = entry.refunds ?? entry.corrects;
  return details(box('summary', box('', text(kind + ' č. ' + entry.id), note(when(at) + ' · ' + method)),
    box('right', text(money(cents)), span(result.pok && !evidence.warnings ? 'ok' : 'issue', report))),
  parent && row('Původní účtenka', parent),
  entry.lines.map(line => row(line.qty + ' × ' + line.name, money(line.qty * line.price))),
  entry.rounding ? row('Zaokrouhlení', money(entry.rounding)) : null,
  entry.method === 'qr' && row('Kontrola v bance', [transfer, ' ', checked]),
  row('Potvrzení POK', evidence.pok || 'Zatím chybí'),
  result.received && row('Přijetí úřadem', when(result.received)),
  evidence.code != null && row('Chyba', 'E' + evidence.code),
  evidence.warnings && row('Upozornění', evidence.warnings),
  result.overdue && notice('Po lhůtě. Neprodleně zkontrolujte evidenci.'),
  result.status === 'retry' && result.due && row('Další pokus nejdříve', when(result.due)),
  row('Počet pokusů', result.attempts), attempts(entry.id));
}

export async function sales(s, tax = false) {
  const { report, results } = await journal(s);
  const rows = report().rows.reverse();
  const search = input('', 'search');
  const filter = select({ all: 'Všechny záznamy', attention: 'K prověření', accepted: 'EET potvrzeno',
    rejected: 'EET odmítnuto', pending: 'Čeká na EET', changes: 'Opravy a vrácení', cash: 'Hotově', qr: 'QR platba' });
  if (tax && rows.some(r => !r.evidence.pok || r.evidence.warnings)) filter.value = 'attention';
  const list = box('list');
  const more = button('Další záznamy', () => render(limit + 30));
  const status = h('p', { role: 'status' });
  let limit;
  function render(size = 30) {
    limit = size;
    const q = search.value.toLowerCase().trim();
    const found = rows.filter(({ entry: e, day, evidence }) => {
      const match = filter.value;
      const result = results[e.id - 1];
      if (q && ![String(e.id), day, evidence.pok, ...e.lines.map(l => l.name)].some(t => t.toLowerCase().includes(q))) return false;
      return match === 'all' || match === e.method || match === result.status ||
        (match === 'attention' && (!result.pok || evidence.warnings)) ||
        (match === 'pending' && !result.pok && result.status !== 'rejected') ||
        (match === 'changes' && (e.type !== 'sale' || e.corrects));
    });
    status.textContent = 'Nalezeno · ' + found.length;
    list.replaceChildren(...found.slice(0, limit).map(r => receipt(r, results[r.entry.id - 1])));
    more.hidden = limit >= found.length;
  }
  search.oninput = filter.onchange = () => render();
  render();
  return [tax && card('Odesílání do EET', s.statuses.map(item => row(labels[item.status] ?? 'Prověřit', item.count)),
    row('Kontrola evidence', when(s.summary?.at)), s.review && notice('Záznamy nesouhlasí. Uchovejte zálohu.'),
    note('Další pokusy řídí pokladna. V případě chyby prodej neopakujte.'), attempts(0)),
  card('Záznamy pouze ke čtení', actions(field('Číslo, položka, datum nebo POK', search), field('Filtr', filter)),
    status, list, more)];
}

export async function accounts(s) {
  const { report, config } = await journal(s);
  const today = bookDay(s.now);
  const start = input(today.slice(0, 8) + '01', 'date');
  const end = input(today, 'date');
  const summary = box('list');
  const range = () => ({ from: start.value, to: end.value });
  const selected = () => {
    if (!validPeriod(start.value, end.value)) throw problem('Zkontrolujte začátek a konec období.');
    return report(range());
  };
  function render() {
    if (!validPeriod(start.value, end.value)) return summary.replaceChildren(notice('Zkontrolujte období.'));
    const { all } = selected();
    summary.replaceChildren(row('Záznamy', all.count), row('Prodeje', money(all.sales)),
      row('Storna a vrácení', money(all.reverse + all.refund)), row('Celkem', money(all.net)),
      row('Převody ke kontrole', all.waiting));
  }
  const preset = (name, from) => button(name, () => { start.value = from; end.value = today; render(); });
  start.onchange = end.onchange = render;
  render();
  const file = (label, format) => action(label, async () => {
    const data = selected();
    const name = 'salon-' + s.stage + '-' + start.value + '-' + end.value + '.' + format;
    const blob = format === 'csv' ? new Blob([paymentsCsv(data)], { type: 'text/csv;charset=utf-8' }) :
      await excelFile((await import(new URL('demo/excel.js', document.baseURI).href)).default, data);
    download(blob, name);
  });
  const day = input(today, 'date');
  const csv = h('input', { type: 'file', accept: '.csv,text/csv' });
  const result = h('div', { role: 'status' });
  csv.onchange = day.onchange = () => result.replaceChildren();
  const compare = action('Porovnat s DIS+', async () => {
    result.replaceChildren();
    const data = csv.files[0];
    const date = day.value;
    if (!data || !date || data.size > maxCSV) throw problem('Zvolte den a CSV do 16 MB.');
    const bytes = new Uint8Array(await data.arrayBuffer());
    if (day.value !== date || csv.files[0] !== data) return;
    try {
      const { count, net, comparison: c, pending, warnings } = audit(report(), config, date, bytes);
      result.replaceChildren(notice(c.matches ? 'Záznamy souhlasí.' : 'Shoda nepotvrzena. Ověřte rozsah a čas aktualizace v DIS+.', c.matches),
        row('Salon · ' + count, money(net)), row('DIS+ · ' + c.count, money(c.external)),
        row('Chybí v CSV', c.missing), row('Navíc v CSV', c.extra), row('Duplicity', c.duplicates),
        row('Rozdíly', c.differences), row('Bez potvrzení', pending), row('Upozornění', warnings));
    } catch { result.replaceChildren(notice('Nelze porovnat. Ověřte jednotku, data a sloupce CSV z DIS+.')); }
  });
  return [card('Období výkazu', actions(preset('Dnes', today), preset('Tento měsíc', today.slice(0, 8) + '01'),
    preset('Tento rok', today.slice(0, 4) + '-01-01'), preset('Vše', '2026-07-01')),
    actions(field('Od', start), field('Do', end)), summary, actions(file('Stáhnout Excel', 'xlsx'), file('Stáhnout CSV', 'csv'))),
  card('Kontrola proti DIS+', note('Soubor se porovná pouze zde v prohlížeči. Nic se neodešle ani neopraví.'),
    field('Den v Praze', day), field('CSV z DIS+ v UTF-8', csv), compare, result)];
}
