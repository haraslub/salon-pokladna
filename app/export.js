import { trial } from './mode.js';
import { bookDay, paymentsCsv, registerReport, validPeriod } from './books.js';
import { download } from './download.js';
import { InputError } from './money.js';
import { back, box, button, form, h, heading, notice, row, text, title } from './ui.js';

function dateField(name, label, value) {
  return h('label', { class: 'field' }, label,
    h('input', { type: 'date', id: name, name, value, required: true }));
}

function period({ go, route, showError }) {
  const today = bookDay(Date.now());
  const year = Number(today.slice(0, 4));
  const from = route.period?.from ?? today.slice(0, 8) + '01';
  const to = route.period?.to ?? today;
  const choose = (from, to) => go('exportRecords', { period: { from, to } });
  return [
    back(() => go('exportRecords', { period: route.period })), title('Za jaké období?'),
    button('Všechny záznamy', () => go('exportRecords')),
    button('Rok ' + year, () => choose(year + '-01-01', year + '-12-31')),
    button('Rok ' + (year - 1), () => choose((year - 1) + '-01-01', (year - 1) + '-12-31')),
    heading('Vlastní období'),
    form([dateField('from', 'Od', from), dateField('to', 'Do', to)], 'Použít období', data => {
      const start = data.get('from');
      const end = data.get('to');
      if (!validPeriod(start, end)) {
        return showError(new InputError('Zadejte obě data. Začátek musí být nejpozději v den konce.', start ? 'to' : 'from'));
      }
      choose(start, end);
    }),
    text('Oba dny se započítají podle času v Česku.', 'hint')
  ];
}

// A whole year can take several seconds to format on a phone. Keep
// navigation responsive and discard unfinished files on leaving the page.
async function prepareExcel(report, message) {
  const worker = new Worker(new URL('./write-book.js', import.meta.url), { type: 'module' });
  let observer, timeout;
  try {
    return await new Promise((resolve, reject) => {
      const failed = () => reject(new Error('Workbook unavailable'));
      observer = new MutationObserver(() => {
        // Expiry hides the page behind the sign-in dialog without
        // removing its DOM. Release the worker in either case.
        if (!message.isConnected || trial?.session?.locked()) resolve(null);
      });
      observer.observe(document.body, { childList: true, subtree: true });
      timeout = setTimeout(failed, 120000);
      worker.onmessage = ({ data }) => data instanceof Blob && data.size ? resolve(data) : failed();
      worker.onerror = event => { event.preventDefault(); failed(); };
      worker.onmessageerror = failed;
      worker.postMessage(report);
    });
  } finally {
    clearTimeout(timeout);
    observer?.disconnect();
    worker.terminate();
  }
}

function exportRecords({ go, route, state, current }) {
  const { period } = route;
  const message = h('div', { role: 'status' });
  const preview = registerReport(state, trial, period);
  const { all } = preview;
  const excel = button('Stáhnout Excel', () => save('xlsx'), 'primary');
  const csv = button('Stáhnout CSV', () => save('csv'));
  async function save(format) {
    excel.disabled = csv.disabled = true;
    message.replaceChildren(text('Připravuji soubor… Zůstaňte prosím na této stránce.'));
    const changed = () => message.replaceChildren(
      notice('Záznamy se změnily. Obnovte stránku a zkuste to znovu.', 'attention'));
    try {
      if (!await current()) return changed();
      if (!message.isConnected) return;
      const report = registerReport(state, trial, period);
      const file = format === 'xlsx' ? await prepareExcel(report, message) :
        new Blob([paymentsCsv(report)], { type: 'text/csv;charset=utf-8' });
      if (!file || !message.isConnected) return;
      if (format === 'xlsx' && !await current()) return changed();
      if (!message.isConnected || trial?.session?.locked()) return;
      if (trial && report.rows.some(row => row.report !== trial.reportLabel(row.entry.id))) {
        message.replaceChildren(notice(trial.salon ? 'Stav EET se změnil. Stáhněte soubor znovu.' : 'Stav testu EET se změnil. Stáhněte soubor znovu.', 'attention'));
        return;
      }
      const range = period ? period.from + '_' + period.to : 'vse-' + bookDay(Date.now());
      download(file, 'salon-' + (trial?.live ? 'eet-' : trial ? 'zkouska-eet-' : 'nanecisto-') + range + '.' + format);
      message.replaceChildren(notice('Soubor najdete ve stažených souborech. Uložte ho v bezpečí.'));
    } catch {
      trial?.trace('exportError');
      message.replaceChildren(notice('Soubor nejde vytvořit. Zkuste kratší období nebo jiný formát.', 'danger'));
    } finally { excel.disabled = csv.disabled = false; }
  }
  return [
    back(() => go('tools'), trial?.cashier ? 'Zpět na přehledy' : 'Zpět do správy'),
    title('Export pro účetní'),
    text(trial?.live ? 'Podklady pro účetní. Salon daňové přiznání neodesílá.' : 'Jen cvičné údaje. Nepoužívejte k daňovému přiznání.', 'hint'),
    box('sheet summary', heading(preview.range), text('Počet záznamů · ' + all.count),
      all.count > 0 && row('Celkem', all.net, 'sum'),
      all.waiting > 0 && text('Převody ke kontrole · ' + all.waiting, 'bold'),
      button('Změnit období', () => go('period', { period }))),
    all.count ? [
      excel, message, text('Excel obsahuje součty, platby i jednotlivé položky.', 'hint'),
      csv, text('CSV obsahuje jeden řádek za každý záznam.', 'hint'),
      text('Součet vychází z uložených dokladů v tomto telefonu. Přijetí peněz ověřte v bance.', 'hint')
    ] : text('V tomto období nejsou žádné záznamy.')
  ];
}

export const exportsForReview = { exportRecords, period };
