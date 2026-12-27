import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';

const browser = await chromium.launch();
const errors = [];
const folder = 'dist/checks/';
mkdirSync(folder, { recursive: true });

async function run(width, large, reader) {
  const name = width + (large ? '-200' : '') + (reader ? '-reader' : '');
  const p = await browser.newPage({ viewport: { width, height: width === 320 ? 640 : 740 },
    hasTouch: true, isMobile: true, locale: 'cs-CZ' });
  p.setDefaultTimeout(4000);
  p.on('pageerror', err => errors.push(err.message));
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 130)); });
  const button = arg => p.getByRole('button', { name: arg, exact: typeof arg === 'string' });
  const tap = async arg => {
    await button(arg).tap();
    await p.waitForTimeout(475);
  };
  const screen = async label => {
    await p.evaluate(() => document.fonts.ready);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), name + label);
    if (width === 360 || large && width === 320) {
      await p.screenshot({ path: folder + name + '-' + label + '.png', fullPage: true });
    }
  };
  const input = await p.context().newCDPSession(p);
  // Only the receipt calendar is simulated. Playwright's page clock
  // replaces event.timeStamp with handler time, hiding touch queue delays.
  const setSaleTime = date => p.evaluate(at => { Date.now = () => at; }, Date.parse(date));
  const burst = async (label, n = 6, delivery = 75) => {
    await button(label).scrollIntoViewIfNeeded();
    const box = await button(label).boundingBox();
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    // Chromium uses epoch seconds for touch timestamps. Record taps 75 ms
    // apart even if the device or test runner takes longer to deliver them.
    const start = await p.evaluate(() => (performance.timeOrigin + performance.now()) / 1000);
    for (let i = 0; i < n; i++) {
      if (i) await p.waitForTimeout(delivery);
      const timestamp = start + i * 0.075;
      await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point], timestamp: timestamp - 0.025 });
      await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], timestamp });
    }
    await p.waitForTimeout(500);
  };
  const visible = word => p.getByText(word, { exact: true }).first().waitFor();
  const no = async word => assert.equal(await p.getByText(word, { exact: true }).count(), 0, name + word);
  const checkLater = async id => {
    const reminder = 'QR ke kontrole · 1';
    const payment = new RegExp('Č. ' + id + '.*800 Kč');
    await tap('Prodej');
    if (!reader) await p.reload();
    await visible(reminder);
    await no('Poslední prodej');
    await screen('reminder');
    await tap(reminder);
    await visible('Ke kontrole · 1');
    await no('Hotovo');
    await no('Zkontrolovat');
    await screen('checks');
    await tap(payment);
    assert.equal((await p.locator('main').innerText()).match(/800 Kč/g)?.length, 1);
    await screen('bank');
    await tap('Zkontroluji později');
    await visible(reminder);
    await tap(reminder);
    await tap(payment);
    await burst('Ano, peníze přišly', 3);
    await visible('Všechny QR platby jsou zkontrolované.');
    const done = await button('Hotovo').boundingBox();
    const undo = await button('Vrátit ke kontrole').boundingBox();
    assert.ok(done.y + done.height <= undo.y, name + ' Hotovo above undo');
    await screen('checked');
    await tap('Vrátit ke kontrole');
    await visible('Ke kontrole · 1');
    await tap(payment);
    await tap('Ano, peníze přišly');
    await tap('Hotovo');
    if (!reader) await p.reload();
    await visible('Jiná částka');
    await no(reminder);
  };
  if (reader) {
    await p.route('**/*', r => {
      if (r.request().url() !== 'https://salon.invalid/local') {
        errors.push('Unexpected request');
        return r.abort();
      }
      return r.fulfill({ path: 'dist/salon-local.html', contentType: 'text/html',
        headers: { 'Content-Security-Policy': "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; media-src data:; font-src data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'" } });
    });
    await p.goto('https://salon.invalid/local');
  } else await p.goto(new URL('../dist/salon-local.html', import.meta.url).href);
  await visible('Jiná částka');
  if (large) await p.addStyleTag({ content: ':root{font-size:250% !important}' });
  await screen('home');
  if (reader) await setSaleTime('2026-12-25T16:30:00Z');
  await tap(/Ošetření/);
  await tap('Hotově');
  await burst(/Převzala/, 3);
  assert.equal((await p.locator('.sale-panel').innerText()).replace(/\s+/gu, ' '), 'Prodej uložen 800 Kč Hotově');
  await visible('Účtenka č. 1');
  await no('EET potvrzeno');
  await screen('saved');
  if (reader) await setSaleTime('2026-12-26T08:15:00Z');
  await burst('Nový prodej');
  await visible('Jiná částka');
  await no('Hotově');
  await no('Poslední prodej');
  await tap('Účtenky');
  assert.equal(await p.locator('main .history-item').count(), 1);
  assert.equal(await p.locator('main .summary').count(), 0);
  assert.deepEqual(await p.locator('main h2').allTextContents(), [reader ? '25. 12. 2026' : 'Dnes']);
  await screen('history');
  await tap('Zpět k prodeji');
  await tap(/Krém/);
  await burst('Více', 3, 280);
  assert.equal(await p.locator('output').innerText(), '2');
  await tap('Méně');
  for (let i = 0; i < 9; i++) {
    await button('Více').tap();
    await p.waitForTimeout(240);
  }
  assert.equal(await p.locator('output').innerText(), '10');
  assert.equal(await p.locator('main input').count(), 0);
  await screen('ten');
  await tap('Přidat 10 kusů');
  await visible('2 500 Kč');
  await tap('Upravit');
  await tap('Méně');
  await tap('Uložit 9 kusů');
  await visible('2 250 Kč');
  await tap('Zrušit prodej');
  await tap('Ano, zrušit prodej');
  await tap('Nastavení');
  await tap('Oblíbené položky');
  await tap('5');
  await screen('slots');
  await tap('Uložit');
  if (!reader) await p.reload();
  await visible('Jiná částka');
  assert.equal(await p.locator('.tiles .tile').count(), 6);
  await screen('six');
  if (width !== 360 || large) {
    await tap(/Ošetření/);
    await tap('QR');
    await screen('question');
    await tap('Nevím · pozastavit');
    await visible('Prodej pozastaven');
    await tap('Zpět ke kontrole');
    await tap('Ano, odeslala');
    await tap('Uložit bez další platby');
    await visible('Účtenka č. 2');
    await no('QR ke kontrole · 1');
    await no('Ano, peníze přišly');
    await screen('qr');
    await tap('Účtenky');
    assert.deepEqual(await p.locator('main h2').allTextContents(), ['Dnes', '25. 12. 2026']);
    await screen('receipts');
    await tap('Přehled zkoušky');
    await visible('Čeká na ruční kontrolu.');
    await visible('EET potvrzeno · simulace');
    await tap('Zpět do pokladny');
    await checkLater(2);
  }
  if (width === 360 && !large) {
    await tap('Jiná částka');
    await p.locator('#name').fill('Test');
    await p.locator('#price').fill('90');
    await tap('Přidat k prodeji');
    await tap('Zrušit prodej');
    await tap('Ano, zrušit prodej');
    await tap('Další služby a produkty');
    await no('Upravit');
    await no('Test');
    await tap('Zpět');
    await tap('Nastavení');
    await tap('Ceník');
    await tap(/Krém/);
    await p.locator('#price').fill('25');
    await tap('Zkontrolovat změny');
    await visible('Cena je o 90 % nižší.');
    await screen('review');
    await tap('Ponechat 250 Kč');
    await tap(/Krém/);
    await p.locator('#price').fill('290');
    await tap('Zkontrolovat změny');
    await tap('Uložit cenu 290 Kč');
    await tap('Prodej');
    await visible('290 Kč');
    await tap('Přehled zkoušky');
    await tap('Příští uložení selže');
    await tap('Zpět do pokladny');
    await tap(/Ošetření/);
    await tap('Hotově');
    await tap(/Převzala/);
    await visible('Prodej neuložen');
    await no('Zavolat pro pomoc');
    await no('Nový prodej');
    await screen('failed');
    if (!reader) { await p.reload(); await visible('Prodej neuložen'); }
    await burst('Zkusit uložit', 3);
    await visible('Účtenka č. 2');
    await tap('Přehled zkoušky');
    assert.match(await p.locator('.events').innerText(), /Původní prodej znovu uložen/);
    assert.match(await p.locator('.events').innerText(), /QuotaExceededError/);
    assert.equal(await p.locator('dialog .sheet:not(.summary)').count(), 2);
    if (reader) await setSaleTime('2026-12-26T10:50:00Z');
    await tap('Příští hlášení se opozdí');
    await tap('Zpět do pokladny');
    await tap('Nový prodej');
    await tap(/Ošetření/);
    await tap('QR');
    await tap('Přehled zkoušky');
    await tap('Přerušit platbu');
    await tap('Nevím · pozastavit');
    await visible('Prodej pozastaven');
    await screen('paused');
    await tap('Zavolat pro pomoc');
    await visible('Nanečisto · telefonní hovor se nespustí.');
    await tap('Zpět ke kontrole');
    await burst('Ještě neodeslala');
    await visible('QR');
    await no('Platba neověřena');
    await tap('QR');
    await visible('Nevím · pozastavit');
    await screen('question');
    await burst('Ano, odeslala', 3);
    await visible('Účtenka č. 3');
    assert.equal((await p.locator('.sale-panel').innerText()).replace(/\s+/gu, ' '), 'Prodej uložen 800 Kč QR');
    await no('Platba neověřena');
    await no('QR ke kontrole · 1');
    await no('Ano, peníze přišly');
    await screen('qr');
    await tap('Nový prodej');
    await visible('Jiná částka');
    assert.doesNotMatch(await p.locator('main').innerText(), /Neověřené platby/);
    await tap('Účtenky');
    assert.deepEqual(await p.locator('main h2').allTextContents(), reader ? ['Dnes', '25. 12. 2026'] : ['Dnes']);
    assert.deepEqual(await p.locator('main .receipt-id').allTextContents(), [' · č. 3', ' · č. 2', ' · č. 1']);
    assert.doesNotMatch(await p.locator('main').innerText(), /ověřen|kontrol|bank/i);
    await screen('receipts');
    await p.locator('main .history-item').first().tap();
    await visible('Účtenka č. 3');
    assert.doesNotMatch(await p.locator('main').innerText(), /ověř|kontrol|bank/i);
    await tap('Zpět na účtenky');
    await tap('Přehled zkoušky');
    await visible('EET čeká · automatický pokus do 30 s');
    await screen('log');
    await visible('Čeká na ruční kontrolu.');
    await no('Ověřit přijetí');
    await tap('Zpět do pokladny');
    await checkLater(3);
    await tap('Přehled zkoušky');
    await visible('Přijetí ověřeno ručně.');
    assert.match(await p.locator('.events').innerText(), /QR vráceno ke kontrole/);
    await tap('Zpět do pokladny');
    await tap('Účtenky');
    assert.equal(await p.locator('main .history-item').count(), 3);
    await tap('Pomoc');
    await tap('Zavolat pro pomoc');
    await visible('Nanečisto · telefonní hovor se nespustí.');
    await tap('Prodej');
    await tap('Nastavení');
    await tap('Oblíbené položky');
    await tap('3');
    await tap('Uložit');
    assert.equal(await p.locator('.tiles .tile').count(), 4);
  }
  if (!reader) {
    // Abort the actual IndexedDB write twice. A restart must recover the same
    // request, including the original timestamp, with no second collection.
    await tap(/Ošetření/);
    await tap('Hotově');
    await p.evaluate(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) {
        const req = put.apply(this, args);
        this.transaction.abort();
        return req;
      };
    });
    await tap(/Převzala/);
    await visible('Prodej neuložen');
    const original = await p.evaluate(() => localStorage.getItem('salon:local-review:unsaved'));
    assert.equal(JSON.parse(original).detail.count, 3);
    await tap('Zkusit uložit');
    await visible('Prodej neuložen');
    assert.equal(await p.evaluate(() => localStorage.getItem('salon:local-review:unsaved')), original);
    await p.reload();
    await visible('Prodej neuložen');
    await burst('Zkusit uložit');
    await visible('Účtenka č. 4');
    const rows = await p.evaluate(async () => {
      const db = await new Promise(resolve => {
        const req = indexedDB.open('salon-local-review-v1-review');
        req.onsuccess = () => resolve(req.result);
      });
      const result = await new Promise(resolve => {
        const req = db.transaction('practice').objectStore('practice').get('salon');
        req.onsuccess = () => resolve(req.result);
      });
      db.close();
      return result.entries;
    });
    assert.equal(rows.length, 4);
    assert.equal(rows.at(-1).createdAt, JSON.parse(original).detail.at);
    assert.equal(await p.evaluate(() => localStorage.getItem('salon:local-review:unsaved')), null);
    await tap('Přehled zkoušky');
    await p.getByText('EET čeká · automatický pokus do 30 s').waitFor({ state: 'hidden', timeout: 35000 });
    assert.match(await p.locator('.events').innerText(), /Zpoždění EET vyřešeno/);
  }
  console.log('PASS', name);
  await p.close();
}
try {
  const cases = [[360, false, true], [360, false, false], [320, false, true], [412, false, true],
    [320, true, true], [360, true, true], [412, true, true]];
  const results = await Promise.allSettled(cases.filter(([w]) => !process.argv[2] || w === +process.argv[2])
    .map(args => run(...args)));
  for (const r of results) if (r.status === 'rejected') console.error(r.reason);
  assert.ok(results.length && results.every(r => r.status === 'fulfilled'));
} finally {
  await browser.close();
  assert.deepEqual(errors, []);
}
