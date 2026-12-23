// The same six records as docs/rehearsal.md, on an isolated local Worker.
// Either one-off items or the sample tiles. No bank app is needed.
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { DOMParser } from '@xmldom/xmldom';
import { strFromU8, unzipSync } from 'fflate';
import { settings } from '../../register/settings.js';
import { readArchive } from './recovery.js';
import { audit } from './audit.js';

const amounts = [800, 250, 150, 199, -150, -50];

export async function walkthroughJourney({ suite, stage, tap, visible, confirmed, confirmation,
  downloaded, getPage, reopen, secondTab, tiles, backupFailures, interruptBackup, interruptBook, disconnect }) {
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
  const { register } = JSON.parse(suite.env.REGISTER);
  const flag = 'salon:' + stage + ':' + register + ':backup-failed';
  const delivered = async count => {
    const deadline = Date.now() + 5000;
    while (backupFailures.length < count && Date.now() < deadline) await wait(50);
    assert.equal(backupFailures.length, count);
    await getPage().waitForFunction(key => localStorage.getItem(key) === null, flag);
  };
  if (tiles) {
    // Neither a changed snapshot nor a disconnected phone is evidence of
    // a broken server backup. Do not retain an incident for either case.
    for (const [status, message] of [[409, 'Stav EET se změnil. Stáhněte zálohu znovu.'],
      [0, 'Připojte se k internetu a stáhněte zálohu znovu.']]) {
      await getPage().evaluate(status => {
        const send = window.fetch;
        window.fetch = async (...args) => {
          if (args[0] !== './api/archive') return send(...args);
          window.fetch = send;
          if (!status) throw new TypeError('Simulated disconnection');
          return new Response(null, { status });
        };
      }, status);
      await tap('Stáhnout zálohu');
      await visible(message);
      assert.equal(await getPage().evaluate(key => localStorage.getItem(key), flag), null);
      assert.deepEqual(backupFailures, []);
    }
    // Break only the local archive endpoint. A telephone can report
    // the failure without forwarding the exception or touching sales.
    interruptBackup(true);
    await getPage().evaluate(() => {
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
      const send = window.fetch;
      window.fetch = async (...args) => {
        if (args[0] !== './api/backup-failed') return send(...args);
        window.fetch = send;
        throw new TypeError('Simulated lost notification');
      };
    });
    await tap('Stáhnout zálohu');
    await visible('Zálohu se nepodařilo stáhnout. Ověřte připojení.');
    // Observe the actual Worker exchange. WebKit may hide service worker
    // traffic from page events. Also check the browser cleared its retry flag.
    await getPage().waitForFunction(key => localStorage.getItem(key) === '1', flag);
    await getPage().evaluate(async () => (await import('./report.js')).flush());
    await delivered(1);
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
  if (tiles) {
    // Break only the catalogue upload. A backup must not report success
    // for the previous list when the edited item is still on the phone.
    interruptBook(true);
    await tap('Zpět k prodeji');
    await tap('Nastavení');
    await tap('Ceník');
    await tap('Přidat službu');
    await getPage().locator('#name').fill('Péče o oči');
    await price(330);
    await tap('Uložit');
    await visible('Uloženo');
    await tap('Zpět na nastavení');
    await tap('Správa');
    await tap('Záloha dat');
    await tap('Stáhnout zálohu');
    await visible('Změny ještě nejsou zálohované. Ověřte připojení a zkuste to znovu.');
    await delivered(2);
    assert.deepEqual(backupFailures[1], backupFailures[0]);
    // Repeated background attempts during the same failure are quiet.
    await getPage().evaluate(async () => {
      const { flush } = await import('./report.js');
      for (let i = 0; i < 3; i++) await flush();
    });
    assert.equal(backupFailures.length, 2);
    interruptBook(false);
    // A simultaneous auto-save and manual backup share the same upload.
    // Hold its acknowledgement until the download button has been pressed.
    await getPage().evaluate(async () => {
      const { flush } = await import('./report.js');
      const send = window.fetch;
      window.fetch = async (...args) => {
        if (args[0] !== './api/book') return send(...args);
        window.fetch = send;
        const response = await send(...args);
        await new Promise(resolve => { window.completeSave = resolve; });
        return response;
      };
      void flush();
    });
    await getPage().waitForFunction(() => Boolean(window.completeSave));
    const pending = downloaded('Stáhnout zálohu');
    await visible('Připravuji zálohu…');
    await getPage().evaluate(() => window.completeSave());
    const fresh = readArchive(await pending, config);
    assert.equal(fresh.catalogue.items.at(-1).name, 'Péče o oči');
    assert.deepEqual(fresh.all, restored.all);
    // A later failure without an attempted download also needs attention.
    interruptBook(true);
    await tap('Zpět k prodeji');
    await tap('Nastavení');
    await tap('Ceník');
    await tap(/Péče o oči.*Upravit/);
    await price(340);
    await tap('Uložit');
    await visible('Uloženo');
    await tap('Zpět na nastavení');
    await getPage().evaluate(async () => {
      const { flush } = await import('./report.js');
      for (let i = 0; i < 3; i++) await flush();
    });
    await visible('Změny ještě nejsou zálohované. Ověřte připojení.');
    await delivered(3);
    assert.deepEqual(backupFailures[2], backupFailures[0]);
    interruptBook(false);
    await getPage().evaluate(async () => (await import('./report.js')).flush());
    assert.equal(await getPage().getByText(/Změny ještě nejsou zálohované/).count(), 0);
  } else {
    await overlappingUpdates(getPage(), secondTab, stage, disconnect, suite);
    // Stay in a foreground tab throughout the stop. Diagnostics is the
    // only request that tells this phone about the administrator's pause.
    await tap('Nastavení');
    await tap('Správa');
    await suite.change({ SALON_GATE: 'closed' });
    await tap('Diagnostika');
    await visible('Obnovu teď nelze ověřit.');
    const key = 'salon:' + stage + ':settings';
    assert.equal(await getPage().evaluate(key => JSON.parse(localStorage.getItem(key)).condition, key), 'closed');
    const warning = 'Pokladna je pozastavená. Zavolejte podpoře.';
    await visible(warning);
    await disconnect(true);
    await getPage().reload();
    await visible(warning);
    await tap(/Ošetření/);
    await tap('Hotově');
    await visible(warning);
    assert.equal(await getPage().getByRole('button', { name: confirmation }).count(), 0);
  }
  assert.equal(service.requests.length, 6);
  console.log('Six rehearsal receipts matched acknowledgements, cash, CSV, Excel, backup and simulated DIS+ at 1 199 Kč.');
}

// Hold back the app's storage listener while a stale catalogue write and
// a real pause from a different tab cross in either order.
async function overlappingUpdates(page, secondTab, stage, disconnect, suite) {
  const key = 'salon:' + stage + ':settings';
  const stop = 'salon:' + stage + ':stop';
  const gate = suite.env.SALON_GATE;
  const revision = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).revision, key);
  const other = await secondTab();
  await other.getByText('Co přidat?').waitFor();
  try {
    await other.evaluate(({ key, stop }) => {
      addEventListener('storage', event => {
        if (event.key !== key && event.key !== stop) return;
        event.stopImmediatePropagation();
        if (event.key === stop) window.delayedStop = JSON.parse(event.newValue).id;
      }, true);
    }, { key, stop });
    await suite.change({ SALON_GATE: 'closed' });
    const result = await page.evaluate(async stop => {
      const client = await import('./connection.js');
      const saved = window.fetch;
      try {
        window.fetch = async (...args) => {
          const reply = await saved(...args);
          if (args[0] !== './api/open') return reply;
          // A catalogue upload finished after the server took its snapshot.
          const { catalogue, revision, paymentChecks } = client.profile;
          client.rememberBook({ ...catalogue, revision: revision + 1, paymentChecks });
          return reply;
        };
        const before = client.profile.revision;
        await client.refresh(true);
        return { condition: client.profile.condition, delta: client.profile.revision - before,
          id: JSON.parse(localStorage.getItem(stop)).id };
      } finally { window.fetch = saved; }
    }, stop);
    assert.equal(result.condition, 'closed');
    assert.equal(result.delta, 1);
    assert.ok(result.id);
    await other.evaluate(async () => {
      const client = await import('./connection.js');
      const { catalogue, revision, paymentChecks } = client.profile;
      client.rememberBook({ ...catalogue, revision, paymentChecks });
    });
    // WebKit can finish the older write before the new value is visible
    // in this process. Synchronise on delivery of this exact storage event,
    // never on the result being tested. The app has not handled the event.
    await other.waitForFunction(id => window.delayedStop === id, result.id);
    const later = await other.evaluate(async stop => {
      const client = await import('./connection.js');
      const { trial } = await import('./mode.js');
      return { issue: trial.unavailable(), condition: client.profile.condition,
        id: JSON.parse(localStorage.getItem(stop)).id };
    }, stop);
    assert.deepEqual(later, { issue: 'Pokladna je pozastavená. Zavolejte podpoře.',
      condition: 'closed', id: result.id });
  } finally { await other.close(); }
  // The synthetic catalogue acknowledgement never reached the journal.
  // Restore that one field before reopening the actual paired register.
  await page.evaluate(({ key, revision }) => {
    const data = JSON.parse(localStorage.getItem(key));
    localStorage.setItem(key, JSON.stringify({ ...data, revision }));
  }, { key, revision });
  await disconnect(true);
  await page.reload();
  await page.getByText('Pokladna je pozastavená. Zavolejte podpoře.').waitFor();
  await suite.change({ SALON_GATE: gate });
  await disconnect(false);
  await page.reload();
  await page.getByText('Co přidat?').waitFor();
  assert.equal(await page.evaluate(async () => (await import('./connection.js')).profile.condition), 'ready');
}
