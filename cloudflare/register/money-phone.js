// Real browser storage, installable client, packaged Worker and local
// authority. Exercise the boundary between the phone and the server.
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import jsQR from 'jsqr';
import { settings } from '../../register/settings.js';
import { readArchive } from './recovery.js';
import { paymentClock } from '../../register/payment-time.js';

export async function refuseNextWrite(page, both = false) {
  await page.evaluate(both => {
    if (both) {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key.endsWith(':unsaved')) {
          Storage.prototype.setItem = set;
          window.refusedFallback = true;
          throw new DOMException('Full', 'QuotaExceededError');
        }
        return set.call(this, key, value);
      };
    }
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      if (this.name === 'practice') {
        IDBObjectStore.prototype.put = put;
        this.transaction.abort();
      }
      return request;
    };
  }, both);
}

export async function decoded(page, expected) {
  const pixels = await page.locator('#qr-content canvas').evaluate(canvas => canvas.toDataURL().split(',')[1]);
  const { data, width, height } = PNG.sync.read(Buffer.from(pixels, 'base64'));
  const code = jsQR(new Uint8ClampedArray(data), width, height);
  assert.equal(code?.data, 'SPD*1.0*ACC:CZ3699990000190000000123*AM:' + expected + '*CC:CZK');
}

export async function moneyJourney({ suite, stage, tap, visible, confirmed, confirmedAfterRestart, confirmation, downloaded, inspect, printReceipt,
  getPage, reopen, secondTab, loseNextReply, disconnect }) {
  const { service } = suite;
  const live = stage === 'live';
  const qrConfirm = live ? 'Platba zadána' : 'Potvrdit zkoušku';
  const pending = 'EET čeká na spojení. Prodej neopakujte.';
  const unsaved = 'Neuloženo. Nezavírejte stránku. Zkuste to znovu.';
  const noRepeat = 'Prodej se neuložil. Peníze už nevybírejte.';
  const allDone = 'EET potvrzeno u všech záznamů.';
  const price = async text => getPage().locator('#price').fill(text);
  const twice = async name => {
    const button = getPage().getByRole('button', { name, exact: true });
    await button.tap({ trial: true });
    await button.evaluate(node => { node.click(); node.click(); });
  };
  const expected = ['800.00', '800.00', '-800.00', '799.00', '1260.02', '-230.02', '-1030.00', '1250.00',
    '199.00', '-100.00', '-99.00'];
  const checkThrough = count => {
    assert.equal(service.results.size, count);
    assert.deepEqual(service.requests.map(r => [r.sale.porad_cis, r.sale.celk_trzba]),
      expected.slice(0, count).map((text, i) => [String(i + 1), text]));
  };
  const checkCsv = async count => {
    const csv = (await downloaded('Stáhnout CSV')).toString('utf8');
    const rows = csv.split('\r\n').slice(1, -1);
    assert.equal(rows.length, count);
    const codes = [...service.results.values()];
    const rounding = { 4: '-0,49', 10: '-0,50', 11: '0,50' };
    for (const [i, line] of rows.entries()) {
      const fields = line.split(';');
      assert.equal(fields[3], String(i + 1));
      assert.equal(fields[7], expected[i].replace('.', ','));
      assert.equal(fields[8], fields[7]);
      assert.equal(fields[20], rounding[i + 1] ?? '0,00');
      assert.ok(fields[12].includes(confirmed));
      assert.equal(fields[16], '"' + codes[i] + '"');
    }
  };

  await tap('Otevřít pokladnu');
  await visible('Výběr položek');
  await getPage().waitForFunction(() => !!navigator.serviceWorker.controller);
  await tap(/Ošetření/);
  await visible('Hotově');
  await refuseNextWrite(getPage());
  await tap('Hotově');
  await visible(unsaved);
  assert.equal(await getPage().getByRole('button', { name: confirmation }).count(), 0,
    'No collection instructions until the basket and method are safely stored');
  await visible('Zatím nevybírejte peníze.');
  await tap('Zkusit uložit');
  await visible(confirmation);
  if (live) {
    // A restart while collecting cash must not implicitly ask for the
    // same payment twice. In this example no cash has changed hands.
    await reopen();
    await visible('Už zákaznice zaplatila?');
    assert.equal(await getPage().getByRole('button', { name: confirmation }).count(), 0);
    await inspect('cash-review-after-restart');
    await tap('Účtenky');
    await tap('Prodej');
    await visible('Už zákaznice zaplatila?');
    await tap('Pomoc');
    await tap('Zpět k prodeji');
    await visible('Už zákaznice zaplatila?');
    await reopen();
    await visible('Už zákaznice zaplatila?');
    checkThrough(0);
    await tap('Ještě nezaplatila');
    await visible(confirmation);
  }
  const paidAt = await getPage().evaluate(() => Date.now());
  await refuseNextWrite(getPage());
  await tap(confirmation);
  await visible(noRepeat);
  assert.equal(await getPage().getByText('Prodej uložen', { exact: true }).count(), 0);
  assert.equal(await getPage().getByText(confirmation).count(), 0);
  checkThrough(0);
  await inspect('cash-write-failed');
  await reopen();
  await visible(noRepeat);
  await visible('800 Kč');
  assert.equal(await getPage().getByRole('button', { name: confirmation }).count(), 0);
  checkThrough(0);
  loseNextReply();
  await getPage().clock.setFixedTime(new Date(paidAt + 5000));
  await twice('Zkusit uložit');
  await visible(pending);
  await visible('Účtenka č. 1');
  checkThrough(1);
  await disconnect(true);
  await reopen();
  await visible('Čeká na EET · 1. Prodeje neopakujte.');
  checkThrough(1);
  await disconnect(false);
  await confirmedAfterRestart();
  checkThrough(1);

  // A second customer can intentionally pay the same amount. Interrupt
  // the correction before the local commit, then after the server commit.
  await tap(/Ošetření/);
  await tap('Hotově');
  await twice(confirmation);
  await visible(confirmed);
  await tap('Účtenka č. 2');
  await tap('Další');
  await tap('Opravit cenu');
  await price('799,49');
  await tap('Zkontrolovat opravu');
  await visible('799,49 Kč');
  await visible('Zaokrouhlení');
  await visible('−0,49 Kč');
  await visible('799 Kč');
  await inspect('cash-correction');
  const idleTab = await secondTab();
  await idleTab.getByText('Výběr položek', { exact: true }).waitFor();
  await getPage().bringToFront();
  await refuseNextWrite(getPage());
  await tap('Potvrdit opravu');
  await visible('Oprava se neuložila. Peníze znovu nevracejte.');
  await idleTab.getByText('V jiném okně se nepodařilo uložit záznam.', { exact: true }).waitFor();
  await idleTab.close();
  await reopen();
  await visible('Oprava se neuložila. Peníze znovu nevracejte.');
  await visible('799 Kč');
  checkThrough(2);
  loseNextReply();
  await twice('Zkusit uložit');
  await visible('Oprava uložena');
  await visible('Účtenka č. 4');
  await getPage().getByRole('button', { name: 'Zkusit spojení znovu' }).waitFor();
  await reopen();
  await tap('Účtenky');
  await tap('Nastavení');
  await tap('Správa');
  await visible(allDone);
  await tap('Účtenky');
  await visible('1 599 Kč');
  checkThrough(4);
  await tap(/Prodej č. 4/);
  await visible('Účtenka č. 4');
  await printReceipt(4, 'Oprava prodeje č. 2', '799,49 Kč', 'Zaokrouhlení', '−0,49 Kč', '799 Kč');

  // Change the amount in another tab. The old code must disappear, and
  // neither rendering nor scanning either code may send anything.
  await tap('Prodej');
  await tap(/Ošetření/);
  await tap('Přidat další položku');
  await tap(/Krém/);
  await tap('Upravit');
  await tap('Více · Krém');
  await tap('QR');
  await decoded(getPage(), '1300.00');
  const second = await secondTab();
  await second.getByRole('button', { name: 'Upravit prodej' }).tap();
  await second.getByRole('button', { name: 'Sleva' }).tap();
  await second.getByRole('button', { name: /Krém/ }).tap();
  await second.locator('#price').fill('19,99');
  await second.getByRole('button', { name: 'Použít slevu' }).tap();
  await second.getByText('1 260,02 Kč', { exact: true }).first().waitFor();
  await second.close();
  await visible('Prodej se změnil. Zkontrolujte částku.');
  assert.equal(await getPage().locator('canvas').count(), 0);
  assert.equal(await getPage().locator('main button, nav button').count(), 0);
  assert.equal(await getPage().locator('#announcement').textContent(), '');
  assert.equal(await getPage().getByRole('button', { name: qrConfirm }).count(), 0);
  checkThrough(4);
  await tap('Obnovit stránku');
  await tap('QR');
  await decoded(getPage(), '1260.02');
  await inspect('discount-qr');
  if (live) {
    await reopen();
    await visible('Už zákaznice zadala platbu?');
    assert.equal(await getPage().locator('canvas').count(), 0);
    assert.equal(await getPage().getByRole('button', { name: qrConfirm }).count(), 0);
    await inspect('qr-review-after-restart');
    await tap('Účtenky');
    await getPage().goBack();
    await visible('Už zákaznice zadala platbu?');
    await tap('Účtenky');
    await tap('Prodej');
    await visible('Už zákaznice zadala platbu?');
    assert.equal(await getPage().locator('canvas').count(), 0);
    await tap('Platbu ještě nezadala');
    await decoded(getPage(), '1260.02');
  }
  checkThrough(4);

  await disconnect(true);
  await refuseNextWrite(getPage());
  await twice(qrConfirm);
  await visible(noRepeat);
  assert.equal(await getPage().locator('canvas').count(), 0);
  await reopen();
  await visible(noRepeat);
  await visible('1 260,02 Kč');
  assert.equal(await getPage().locator('canvas').count(), 0);
  checkThrough(4);
  await twice('Zkusit uložit');
  await visible(pending);
  await visible('Přijetí neověřeno');
  await tap('Kontrola převodu');
  await tap('Ano, přišly');
  await tap('Další');
  await tap('Kontrola');
  await visible('Přijetí ověřeno ručně');
  await tap('Zpět');
  await tap('Další');
  await tap('Vrátit část');
  await tap('Jiná částka · Krém');
  await price('460,03');
  await tap('Zkontrolovat');
  await visible('Tolik už vrátit nejde.');
  await price('230,02');
  await tap('Zkontrolovat');
  await visible('−230,02 Kč');
  await inspect('refund-review');
  await twice('Potvrdit vrácení');
  await visible('Vrácení uloženo');
  await visible('Vrácení neověřeno');
  await tap('Kontrola převodu');
  await tap('Ano, odešly');
  await tap('Další');
  await tap('Kontrola');
  await visible('Vrácení ověřeno ručně');
  await tap('Zpět');
  await tap('Původní prodej č. 5');
  await visible('Část vrácena');
  await tap('Další');
  await visible('1 030 Kč');
  await tap('Stornovat zbytek');
  await visible('−1 030 Kč');
  // Both storage mechanisms refuse the first save. Preserve one
  // actionable retry in the open window without repeating the reversal.
  await refuseNextWrite(getPage(), true);
  await twice('Potvrdit storno');
  await visible('Oprava se neuložila. Peníze znovu nevracejte.');
  assert.equal(await getPage().evaluate(() => window.refusedFallback), true);
  await twice('Zkusit uložit');
  await visible('Storno uloženo');
  await tap('Původní prodej č. 5');
  await visible('Už není co vrátit.');
  assert.equal(await getPage().getByText('Vrátit část').count(), 0);
  await tap('Zadat opravený prodej');
  await tap('Sleva');
  await tap(/Krém/);
  await price('25');
  await tap('Použít slevu');
  await tap('QR');
  await decoded(getPage(), '1250.00');
  await twice(qrConfirm);
  await visible('Oprava uložena');
  await visible(pending);
  checkThrough(4);
  await reopen();
  await tap('Účtenky');
  await visible('2 849 Kč');
  await visible('Převody ke kontrole · 2');
  await visible('Čeká na EET · 4. Prodeje neopakujte.');
  await inspect('offline-corrections');
  await tap('Nastavení');
  await tap('Správa');
  await tap('Export pro účetní');
  const waitingCsv = (await downloaded('Stáhnout CSV')).toString('utf8');
  assert.equal(waitingCsv.split('\r\n').length, 10);
  assert.equal(waitingCsv.split(pending).length - 1, 4);
  checkThrough(4);
  await tap('Účtenky');
  await disconnect(false);
  await tap('Nastavení');
  await tap('Správa');
  await visible(allDone);
  await tap('Účtenky');
  checkThrough(8);
  await visible('Převody ke kontrole · 2');
  await tap('Nastavení');
  await tap('Správa');
  await tap('Export pro účetní');
  await checkCsv(8);
  await tap('Nastavení');
  await tap('Správa');
  await tap('Záloha dat');
  const archive = await downloaded('Stáhnout zálohu');
  const restored = readArchive(archive, settings(stage, suite.env));
  assert.equal(restored.rows[0].entry.createdAt, paidAt);
  assert.equal(restored.all.net, 284900);
  assert.equal(restored.all.waiting, 2);
  assert.equal(restored.methods.get('cash').net, 159900);
  assert.equal(restored.methods.get('qr').net, 125000);
  assert.deepEqual(restored.history.map(r => [r.id, r.result]), [[5, 'matched'], [6, 'matched']]);
  assert.deepEqual(restored.rows.map(r => r.entry.refunds ?? r.entry.corrects), [null, null, 2, 2, null, 5, 5, 5]);
  assert.deepEqual(restored.rows.map(r => r.cents), [80000, 80000, -80000, 79900, 126002, -23002, -103000, 125000]);
  assert.equal(restored.rows[3].entry.rounding, -49);
  assert.deepEqual(restored.rows.map(r => r.evidence.pok), Array.from(service.results.values()));
  checkThrough(8);
  console.log('Eight receipts reconcile across interrupted cash and QR checkout, corrections, offline restart, CSV and backup.');

  // Two equal pieces at the half-crown boundary must not return 200 Kč
  // against the 199 Kč actually collected. Check the displayed amount too.
  await tap('Zpět k prodeji');
  await tap('Jiná částka');
  await getPage().locator('#name').fill('Maska');
  await price('99,50');
  await tap('Přidat k prodeji');
  await tap('Upravit');
  await tap('Více · Maska');
  await tap('Hotově');
  await visible('199 Kč');
  await tap(confirmation);
  await visible(confirmed);
  await tap('Účtenka č. 9');
  await tap('Další');
  await tap('Vrátit část');
  // A second window can be parked on the amount picker, before it
  // subscribes to an active review. Do not rely on tab notifications.
  const stale = live && await secondTab();
  if (stale) {
    const choose = name => stale.getByRole('button', { name }).tap();
    await choose('Účtenky');
    await choose(/Prodej č. 9/);
    await choose('Další');
    await choose('Vrátit část');
    await stale.getByRole('button', { name: /Vrátit 100 Kč/ }).waitFor();
    await getPage().bringToFront();
  }
  await tap('Vrátit 100 Kč · Maska');
  await visible('−100 Kč');
  if (live) await visible('V hotovosti vraťte 100 Kč.');
  else await visible('Zkouška s úřadem. Peníze nevracejte.');
  await inspect('cash-partial');
  if (live) {
    await stale.getByRole('button', { name: /Vrátit 100 Kč/ }).tap();
    await stale.locator('main h1, #storage [role=alert]').filter({ hasText: /Potvrdit vrácení|jiném okně/ }).first().waitFor();
    assert.equal(await stale.getByText('V hotovosti vraťte 100 Kč.').count(), 0, 'stale cash refund');
    await stale.close();
    // Simulate a phone call with the original document still in memory.
    await getPage().evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await visible('Už jste vrátila peníze?');
    assert.equal(await getPage().getByText('V hotovosti vraťte 100 Kč.').count(), 0);
    await reopen();
    await visible('Už jste vrátila peníze?');
    assert.equal(await getPage().getByText('V hotovosti vraťte 100 Kč.').count(), 0);
    checkThrough(9);
    await tap('Peníze jsem nevrátila');
    await tap('Další');
    await tap('Vrátit část');
    await tap('Vrátit 100 Kč · Maska');
    await visible('V hotovosti vraťte 100 Kč.');
    const payout = await getPage().evaluate(() => Date.now());
    await reopen();
    await visible('Už jste vrátila peníze?');
    await tap('Peníze jsem už vrátila');
    await visible('Kdy jste vrátila peníze?');
    await getPage().locator('#paid-time').fill(paymentClock(payout));
    await tap('Zkontrolovat');
    await visible('Zkontrolujte vrácení');
    assert.equal(await getPage().getByText('V hotovosti vraťte 100 Kč.').count(), 0);
    await inspect('refund-recovered');
  }
  await refuseNextWrite(getPage());
  await tap(live ? 'Uložit vrácení' : 'Potvrdit vrácení');
  await visible('Oprava se neuložila. Peníze znovu nevracejte.');
  await reopen();
  await visible('Oprava se neuložila. Peníze znovu nevracejte.');
  await visible('−100 Kč');
  checkThrough(9);
  await twice('Zkusit uložit');
  await visible(confirmed);
  await tap('Účtenka č. 10');
  await visible('Účtenka č. 10');
  await printReceipt(10, 'Vrácení', 'K prodeji č. 9', 'Maska', '−99,50 Kč', '−0,50 Kč', '−100 Kč');
  await tap('Původní prodej č. 9');
  await visible('Část vrácena');
  await tap('Další');
  await visible('99 Kč');
  await tap('Vrátit část');
  await tap('Jiná částka · Maska');
  await visible('Můžete vrátit nejvýše 99 Kč.');
  await price('99,50');
  await tap('Zkontrolovat');
  await visible('Napište celé koruny.');
  await price('100');
  await tap('Zkontrolovat');
  await visible('Tolik už vrátit nejde.');
  await price('99');
  await tap('Zkontrolovat');
  await visible('−99 Kč');
  await tap('Potvrdit vrácení');
  await visible(confirmed);
  await tap('Původní prodej č. 9');
  await visible('Už není co vrátit.');
  await tap('Účtenky');
  await visible('2 849 Kč');
  await tap('Nastavení');
  await tap('Správa');
  await tap('Export pro účetní');
  await checkCsv(11);
  checkThrough(11);
  console.log('Two cash refunds of 100 Kč and 99 Kč exactly exhaust a 199 Kč sale.');

  // The old sale is safely queued but its status poll loses the reply.
  // A new sale must still reach the journal on this first flush.
  await tap('Prodej');
  await tap(/Ošetření/);
  await tap('Hotově');
  await getPage().evaluate(async () => {
    const { answers } = await import('./connection.js');
    const { register } = answers.get(1);
    answers.set(1, { register, sequence: 1, status: 'retry', warnings: [], attempts: 1 });
    answers.set(2, { register, sequence: 2, status: 'retry', warnings: [], attempts: 1 });
    const send = window.fetch;
    window.order = [];
    window.fetch = (url, opts) => {
      if (url === './api/report') {
        const { id } = JSON.parse(opts.body).entries[0];
        window.order.push(id);
        if (id === 1) return Promise.resolve(new Response(null, { status: 503 }));
      }
      return send(url, opts);
    };
  });
  await tap(confirmation);
  await getPage().waitForFunction(() => window.order.length >= 1);
  assert.equal(await getPage().evaluate(() => window.order[0]), 12);
  await visible(confirmed);
  await getPage().waitForFunction(() => window.order.includes(1));
  await getPage().evaluate(async () => (await import('./report.js')).flush());
  const savedAnswers = await getPage().evaluateHandle(async () => (await import('./connection.js')).answers);
  await getPage().waitForFunction(map => map.get(2)?.status === 'accepted', savedAnswers);
  await savedAnswers.dispose();
  assert.equal(service.requests.length, 12);
  await reopen();
  await confirmedAfterRestart();

  // An old warning must not mask renewal. A later rejection needs its own
  // action immediately, even when the help screen is already open.
  await getPage().evaluate(async () => {
    const { answers, profile } = await import('./connection.js');
    const { paint } = await import('./report.js');
    profile.expires = Date.now() + 20 * 86400000;
    for (const result of answers.values()) result.warnings = [8];
    paint();
  });
  await getPage().getByText(/je třeba obnovit pokladnu/).first().waitFor();
  await tap('Pomoc');
  await visible('Ukázat další záznamy');
  await getPage().evaluate(async () => {
    const { answers } = await import('./connection.js');
    answers.set(12, { sequence: 12, status: 'rejected', code: 4, warnings: [] });
    (await import('./report.js')).paint();
  });
  await visible('Kód EET 4');
  assert.match(await getPage().locator('[data-help-list] h2').first().innerText(), /Číslo 12/);
  await tap('Ukázat další záznamy');
  assert.equal(await getPage().locator('[data-help-list] h2').count(), 12);
  await tap('Po opravě nastavení');
  await visible('Záznam č. 12');
  await reopen();
  await confirmedAfterRestart();
  assert.equal(service.requests.length, 12);

  // Same receipts, but the phone has gone back to an older transfer log.
  // The server's manual checks must never silently disappear from exports.
  await getPage().evaluate(async () => {
    const { localData } = await import('./storage.js');
    await localData({ ...await localData(), paymentChecks: [] });
  });
  await reopen();
  await visible('Pokladna potřebuje kontrolu.');
  assert.equal(service.requests.length, 12);
  console.log('New sale before stale poll, renewal, all help cases and divergent transfer history checked.');

}
