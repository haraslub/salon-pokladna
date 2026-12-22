// Manual integration pass. All values are invented. The hosted signing client
// receives no browser profile contents or service names.
import { strict as assert } from 'node:assert';
import { disconnect } from './interrupt-preview.js';
import { once } from 'node:events';
import { chromium } from '@playwright/test';
import { testServer } from '../reporting/server.js';
import { playgroundCredentials } from '../reporting/fixtures.js';
import { playgroundChannel } from '../reporting/channel.js';
import { Ledger } from '../reporting/ledger.js';
import { sqlite } from '../reporting/sqlite.js';

const storage = sqlite(':memory:');
const allowed = [];
const ledger = new Ledger(storage, playgroundChannel(await playgroundCredentials()));
const server = testServer(ledger, allowed).listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
allowed.push(origin);
let browser;
try {
  browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 360, height: 740 }, locale: 'cs-CZ', isMobile: true, hasTouch: true
  });
  const errors = [];
  const page = await context.newPage();
  page.setDefaultTimeout(18000);
  page.on('pageerror', e => errors.push(e.name));
  const tap = name => page.getByRole('button', { name, exact: typeof name === 'string' }).tap();
  const confirmed = async () => {
    await page.getByText('Test EET potvrzen', { exact: true }).waitFor();
    assert.equal(errors.length, 0);
  };
  await page.goto(origin);
  await page.getByRole('button', { name: 'Nastavení' }).waitFor();
  await tap('Jiná částka');
  await page.locator('#price').fill('900');
  await tap('Přidat k prodeji');
  await tap('Hotově');
  await tap('Potvrdit prodej');
  await confirmed();
  console.log('Mobile sale saved, confirmed by the official Playground.');
  await tap('Účtenka č. 1');
  await tap('Opravit nebo zrušit');
  await tap('Stornovat prodej');
  await tap('Potvrdit storno');
  await confirmed();
  console.log('Mobile reversal confirmed.');
  await tap('Původní prodej č. 1');
  await tap('Zadat opravený prodej');
  await tap('Upravit nebo dát slevu');
  await tap(/Odebrat · Jiná částka/);
  await tap(/Ošetření.*800/);
  await tap('Hotově');
  const reconnect = await disconnect(page, server);
  await tap('Potvrdit prodej');
  await page.getByText(/Test EET čeká/).waitFor();
  const cached = await page.reload();
  assert.ok(cached.fromServiceWorker());
  await page.getByText(/Test EET čeká/).waitFor();
  await page.getByText(/Čeká na test EET/).waitFor();
  assert.equal(storage.sql('SELECT * FROM sale').length, 2);
  await reconnect();
  await tap('Účtenky');
  await tap('Nastavení');
  await tap('Správa');
  await page.getByText('Test EET potvrzen u všech záznamů.').waitFor();
  await tap('Účtenky');
  assert.equal(await page.locator('.sum strong').textContent(), '800 Kč');
  assert.equal(errors.length, 0);
  const records = storage.sql('SELECT * FROM sale ORDER BY sequence');
  assert.deepEqual(records.map(r => [r.cents, r.kind, r.parent]),
    [[90000, 'sale', null], [-90000, 'reverse', 1], [80000, 'corrected', 1]]);
  assert.ok(records.every(row => row.status === 'accepted' && row.pok.endsWith('-ff') && row.warnings === '[]'));
  assert.equal(storage.sql('SELECT COUNT(*) AS n FROM attempt').at(0).n, 3);
  console.log('Offline corrected sale recovered on reload. Three signed acknowledgements. Net 800 CZK.');
} finally {
  await browser?.close();
  server.close();
  server.closeAllConnections();
  storage.close();
}
