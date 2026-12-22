// The same six records as docs/rehearsal.md, on an isolated local Worker.
// Either one-off items or the sample tiles. No bank app is needed.
import assert from 'node:assert/strict';
import { DOMParser } from '@xmldom/xmldom';
import { strFromU8, unzipSync } from 'fflate';
import { settings } from '../../register/settings.js';
import { readArchive } from './recovery.js';
import { audit } from './audit.js';

const amounts = [800, 250, 150, 199, -150, -50];

export async function walkthroughJourney({ suite, stage, tap, visible, confirmed, confirmation,
  downloaded, getPage, reopen, tiles, backupFailures, interruptBackup }) {
  assert.equal(stage, 'rehearsal');
  const { service } = suite;
  const price = value => getPage().locator('#price').fill(String(value));
  const check = async n => {
    await visible(confirmed);
    assert.deepEqual(service.requests.map(r => [r.sale.porad_cis, r.sale.celk_trzba]),
      amounts.slice(0, n).map((amount, i) => [String(i + 1), amount.toFixed(2)]));
    assert.equal(service.results.size, n);
    assert.equal(await getPage().locator('canvas').count(), 0);
  };
  await tap('Otevřít pokladnu');
  await visible('Co přidat?');
  await getPage().waitForFunction(() => !!navigator.serviceWorker.controller);
  for (const [i, name] of ['Ošetření', 'Krém', 'Obočí', 'Maska'].entries()) {
    if (i) await tap('Nový prodej');
    if (tiles && i < 3) await tap(new RegExp(name));
    else {
      await tap('Jiná částka');
      await getPage().locator('#name').fill(name);
      await price(i === 3 ? 249 : amounts[i]);
      await tap('Přidat k prodeji');
    }
    if (tiles) assert.equal(await getPage().getByText('QR platba').count(), 0);
    if (i === 3) {
      await tap('Upravit nebo dát slevu');
      await tap('Sleva');
      await visible('Sleva v Kč');
      await price(50);
      await tap('Použít slevu');
    }
    await tap('Hotově');
    await visible('Zkouška s úřadem. Bez platby.');
    await visible(amounts[i] + ' Kč');
    await tap(confirmation);
    await check(i + 1);
  }
  await tap('Účtenky');
  await tap(/Prodej č\. 3\b/);
  await tap('Opravit nebo zrušit');
  await tap('Stornovat prodej');
  await visible('−150 Kč');
  await tap('Potvrdit storno');
  await check(5);
  await tap('Účtenky');
  await tap(/Prodej č\. 2\b/);
  await tap('Opravit nebo zrušit');
  await tap('Vrátit část');
  await tap('Jiná částka · Krém');
  await price(50);
  await tap('Zkontrolovat');
  await visible('−50 Kč');
  await tap('Potvrdit vrácení');
  await check(6);
  await reopen();
  await tap('Účtenky');
  await visible('1 199 Kč');
  await tap('Nastavení');
  await tap('Správa');
  await tap('Export pro účetní');
  const csv = (await downloaded('Stáhnout CSV')).toString('utf8');
  const rows = csv.split('\r\n').slice(1, -1).map(row => row.split(';'));
  const codes = [...service.results.values()];
  assert.equal(rows.length, 6);
  assert.equal(new Set(codes).size, 6);
  for (const [i, row] of rows.entries()) {
    assert.equal(row[0], '"ZKOUŠKA S ÚŘADEM"');
    assert.equal(row[3], String(i + 1));
    assert.equal(row[6], '"Hotově"');
    assert.equal(row[7], amounts[i] + ',00');
    assert.equal(row[8], row[7]);
    assert.ok(row[12].includes(confirmed));
    assert.equal(row[16], '"' + codes[i] + '"');
  }
  const files = unzipSync(await downloaded('Stáhnout Excel'));
  const xml = Object.values(files).map(buffer => strFromU8(buffer)).join(' ');
  for (const code of codes) assert.ok(xml.includes(code));
  assert.ok(xml.includes('ZKOUŠKA S ÚŘADEM'));
  const summary = new DOMParser().parseFromString(strFromU8(files['xl/worksheets/sheet1.xml']), 'application/xml');
  const values = Array.from(summary.getElementsByTagName('row'), row =>
    Array.from(row.getElementsByTagName('c')).slice(1).map(cell => Number(cell.textContent)));
  // Cash and overall total must each contain count, sales, returns,
  // reversals, net and unresolved transfers, in that order.
  assert.deepEqual(values.slice(3, 5), Array(2).fill([6, 1399, -50, -150, 1199, 0]));
  await tap('Nastavení');
  await tap('Správa');
  await tap('Záloha dat');
  if (tiles) {
    // Break only the local archive endpoint. A telephone can report
    // the failure without forwarding the exception or touching sales.
    interruptBackup(true);
    await getPage().evaluate(() => {
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    });
    await tap('Stáhnout zálohu');
    await visible('Zálohu se nepodařilo stáhnout. Ověřte připojení.');
    // Observe the actual Worker exchange. WebKit may hide service worker
    // traffic from page events. Also check the browser cleared its retry flag.
    const { register } = JSON.parse(suite.env.REGISTER);
    await getPage().waitForFunction(key => localStorage.getItem(key) === null,
      'salon:' + stage + ':' + register + ':backup-failed');
    assert.deepEqual(backupFailures, [{ body: { register }, status: 200, reply: { recorded: true } }]);
    await getPage().evaluate(() => { delete navigator.onLine; });
    interruptBackup(false);
  }
  const archive = await downloaded('Stáhnout zálohu');
  const config = settings(stage, suite.env);
  const restored = readArchive(archive, config);
  assert.deepEqual(restored.rows.map(row => row.cents), amounts.map(n => n * 100));
  assert.deepEqual(restored.rows.map(row => row.evidence.pok), codes);
  assert.deepEqual(restored.rows.map(row => row.entry.refunds ?? null), [null, null, null, null, 3, 2]);
  assert.deepEqual(restored.all, { count: 6, sales: 139900, refund: -5000, reverse: -15000, net: 119900, waiting: 0 });
  assert.equal(service.requests.length, 6);
  // Build an independent, normalised CSV from the authority double.
  const records = service.requests.map(({ sale }, i) => [sale.id_pokl, sale.porad_cis, sale.dat_trzby,
    sale.celk_trzba, codes[i], sale.id_jednotky, sale.eic_popl].join(';'));
  const csvCopy = Buffer.from(['id_pokl;porad_cis;dat_trzby;celk_trzba;pok;id_jednotky;eic_popl', ...records].join('\n'));
  const comparison = audit(restored, config, restored.rows[0].day, csvCopy).comparison;
  assert.ok(comparison.matches);
  assert.equal(comparison.external, 119900);
  console.log('Six rehearsal receipts matched acknowledgements, cash, CSV, Excel, backup and simulated DIS+ at 1 199 Kč.');
}
