// Bundled as a disposable, offline worker. No HTML, URL, or user-supplied
// document instructions. Editable names are always literal text.
import pdfMake from 'pdfmake/build/pdfmake.js';
import { money } from '../app/money.js';

pdfMake.addVirtualFileSystem({ 'normal.ttf': RECEIPT_REGULAR, 'bold.ttf': RECEIPT_BOLD });
pdfMake.setFonts({ Figtree: { normal: 'normal.ttf', bold: 'bold.ttf' } });

const plum = '#79264c';
const muted = '#685963';
const small = text => ({ text, color: muted, fontSize: 12 });
const right = text => ({ text, alignment: 'right', noWrap: true });
const pair = (label, amount) => ({ columns: [{ text: label }, { ...right(money(amount)), width: 'auto' }] });

function printable(value) {
  const name = value.normalize('NFC');
  for (const char of name) {
    if (!RECEIPT_GLYPHS.includes(char)) throw new Error('Use system print for this name');
  }
  return name;
}

function receipt(t) {
  const rows = t.items.map(item => [
    { stack: [
      { text: printable(item.name), bold: true },
      small(item.quantity),
      ...(item.discount ? [small(item.discount)] : [])
    ] },
    { ...right(money(item.amount)), bold: true }
  ]);
  if (t.rounding) rows.push([small('Zaokrouhlení'), right(money(t.rounding))]);
  return {
    pageSize: 'A5', pageMargins: [26, 54, 26, 44], language: 'cs-CZ', displayTitle: true,
    info: { title: [t.mark, t.title].filter(Boolean).join(' · '), author: 'Salon' },
    defaultStyle: { font: 'Figtree', fontSize: 14, lineHeight: 1.18, color: '#30232e' },
    header: () => ({
      margin: [26, 19, 26, 0], color: plum, bold: true,
      columns: [{ text: t.title, fontSize: 16 }, { ...right(t.mark), fontSize: 12 }]
    }),
    footer: (page, pages) => ({
      margin: [26, 10, 26, 0], fontSize: 10, color: muted,
      columns: [{ text: t.register || 'Salon' }, right(page + ' / ' + pages)]
    }),
    content: [
      ...t.seller.map(printable).map((value, i) => i ? small(value) : { text: value, bold: true, fontSize: 18 }),
      { ...small(t.date), margin: [0, 5, 0, 13] },
      ...(t.kind ? [{ text: t.kind, bold: true, color: plum }] : []),
      ...(t.link ? [{ ...small(t.link), margin: [0, 0, 0, 8] }] : []),
      {
        // A single unbroken product name must wrap inside its column.
        // Auto-sizing the table can otherwise push the price off the page.
        table: { widths: ['62%', '38%'], dontBreakRows: true, body: rows },
        layout: {
          hLineWidth: () => 0.75, hLineColor: () => '#ddcfd2', vLineWidth: () => 0,
          paddingTop: () => 8, paddingBottom: () => 8, paddingLeft: () => 0, paddingRight: () => 0
        }
      },
      { unbreakable: true, stack: [
        { ...pair('Celkem', t.total), bold: true, fontSize: 19, color: plum, margin: [0, 12, 0, 4] },
        { text: t.method, bold: true },
        ...(t.note ? [small(t.note)] : [])
      ] }
    ]
  };
}

self.onmessage = async ({ data }) => {
  try { self.postMessage(await pdfMake.createPdf(receipt(data)).getBlob()); }
  catch { self.postMessage(null); }
};
