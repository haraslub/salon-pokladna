// A disposable offline phone with 250 working days. The year's data is
// seeded locally. Only the last sale is made through the touch interface.
import assert from 'node:assert/strict';
import { strFromU8, unzipSync } from 'fflate';

export async function volumeJourney({ suite, getPage, tap, visible, confirmed, confirmation, downloaded,
  disconnect, reopen }) {
  await tap('Otevřít pokladnu');
  await visible('Výběr položek');
  await getPage().waitForFunction(() => !!navigator.serviceWorker.controller);
  await disconnect(true);
  await getPage().evaluate(async () => {
    const { localData } = await import('./storage.js');
    const { change } = await import('./model.js');
    const { remember } = await import('./connection.js');
    const state = await localData();
    const example = (method, item) => [item, { type: 'method', method }, { type: 'confirm' }]
      .reduce((state, action) => change(state, action), state).entries[0];
    const cash = example('cash', { type: 'add', id: 1 });
    const qr = example('qr', { type: 'custom', name: 'Maska', price: '99,50' });
    let start = Date.parse('2027-01-04T07:00:00Z');
    for (let day = 0; day < 250; day++) {
      if (day && day % 5 === 0) start += 2 * 86400000;
      const saved = [];
      for (let i = 0; i < 12; i++) {
        const id = day * 12 + i + 1;
        const at = start + i * 2400000;
        const entry = { ...(id % 3 ? cash : qr), id, createdAt: at, savedAt: at };
        state.entries.push(entry);
        if (id % 3 === 0 && day < 249) state.paymentChecks.push({ id, at: at + 10000, result: 'matched' });
        saved.push(remember(entry, { register: state.register, sequence: id, status: 'accepted', attempts: 1,
          warnings: [], code: null, pok: crypto.randomUUID() + '-00', received: new Date(at + 2000).toISOString() }));
      }
      await Promise.all(saved);
      start += 86400000;
    }
    await localData(state);
  });
  const start = Date.now();
  await reopen();
  await visible('Výběr položek');
  const answers = await getPage().evaluateHandle(async () => (await import('./connection.js')).answers);
  await getPage().waitForFunction(map => map.get(3000)?.status === 'accepted', answers);
  await answers.dispose();
  const ready = Date.now();
  await tap(/Ošetření/);
  await tap('Hotově');
  const approve = getPage().getByRole('button', { name: confirmation, exact: true });
  await approve.tap({ trial: true });
  await approve.evaluate(node => { node.click(); node.click(); });
  await visible('Hotově · č. 3001');
  await visible('EET čeká na spojení. Prodej neopakujte.');
  const saved = Date.now();
  await reopen();
  await visible('Výběr položek');
  await tap('Účtenky');
  await visible('Čeká na EET · 1. Prodeje neopakujte.');
  await visible('Převody ke kontrole · 4');
  const receipts = getPage().locator('.history-item');
  assert.equal(await receipts.count(), 1);
  for (const count of [11, 21]) {
    await tap('Starší účtenky');
    assert.equal(await receipts.count(), count);
    assert.equal(await getPage().locator('.history-item:focus').getAttribute('id'), 'older-' + (count - 10));
  }
  await tap(/Prodej č. 2981/);
  await visible('Účtenka č. 2981');
  await tap('Zpět na účtenky');
  assert.equal(await receipts.count(), 21);
  await visible('Čeká na EET · 1. Prodeje neopakujte.');
  await tap('Nastavení');
  await tap('Správa');
  await tap('Kontrola dne');
  await visible('Záznamy za den · 1');
  await visible('800 Kč');
  await tap('Starší den');
  await visible('Záznamy za den · 12');
  await visible('6 798 Kč');
  await tap('Zpět do správy');
  await tap('Nastavení');
  await tap('Správa');
  await tap('Export pro účetní');
  await tap('Změnit období');
  await tap('Rok 2027');
  await visible('Počet záznamů · 3001');
  await visible('1 700 300 Kč');
  const csv = (await downloaded('Stáhnout CSV')).toString('utf8');
  const rows = csv.split('\r\n').slice(1, -1);
  assert.equal(rows.length, 3001);
  for (const [i, line] of rows.entries()) {
    const fields = line.split(';');
    assert.equal(fields[3], String(i + 1));
    assert.equal(fields[7], i % 3 === 2 ? '99,50' : '800,00');
    assert.equal(fields[7], fields[8]);
    assert.equal(fields[12].includes(confirmed), i < 3000);
    assert.equal(fields[16].includes('-00'), i < 3000);
  }
  const exportStart = Date.now();
  const sheets = unzipSync(await downloaded('Stáhnout Excel'));
  const lines = n => strFromU8(sheets['xl/worksheets/sheet' + n + '.xml']).match(/<row\b/g).length - 1;
  assert.deepEqual([2, 3, 4, 5].map(lines), [3001, 3001, 251, 996]);
  assert.equal(suite.service.requests.length, 0);
  console.log('Offline year, two restarts, one new receipt, daily totals, 3,001 CSV rows and Excel sheets passed.');
  console.log('Local elapsed milliseconds', { reopen: ready - start, checkout: saved - ready, excel: Date.now() - exportStart });
}
