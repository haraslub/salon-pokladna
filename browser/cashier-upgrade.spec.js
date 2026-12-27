import { readFile } from 'node:fs/promises';
import { AxeBuilder } from '@axe-core/playwright';
import { test, expect } from '@playwright/test';
import { change, samples } from '../app/model.js';
import { validSnapshot } from '../app/schema.js';
import { cashierPhone, phone } from './hosted.js';
import { controls, fits, quickRepeat } from './helpers.js';

const legacy = () => ({ ...samples(), register: 'PG-000000000001' });
const apply = (state, ...actions) => actions.reduce((s, action) =>
  ({ ...change(s, action, Date.now() - 60000), revision: s.revision + 1 }), state);
const sale = (method, id) => [{ type: 'add', id }, { type: 'method', method }, { type: 'confirm' }];
const check = (id, result) => ({ type: 'checkTransfer', id, result });
const read = page => page.evaluate(async () => (await import('./storage.js')).localData());

async function install(page, data) {
  expect(validSnapshot(data)).toBe(true);
  await page.evaluate(async state => {
    const { DB_NAME } = await import('./storage.js');
    const { trial } = await import('./mode.js');
    // Simulate records already verified against the trial journal.
    state.checked = state.entries.map(() => []);
    if (!trial.valid(state)) throw new Error('Invalid trial fixture');
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open(DB_NAME);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction('practice', 'readwrite');
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error);
        tx.objectStore('practice').put(state, 'salon');
      });
    } finally { db.close(); }
  }, data);
  await page.reload();
  await expect(page.locator('h1')).toBeAttached();
}

function keys(page) {
  const ui = controls(page);
  async function press(...names) {
    for (const name of names) {
      await ui.button(name).press('Enter');
      await expect(page.locator('main')).not.toHaveAttribute('aria-busy', 'true');
    }
  }
  return { ...ui, press };
}

async function abortNextWrite(page) {
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      IDBObjectStore.prototype.put = put;
      const request = put.apply(this, args);
      this.transaction.abort();
      return request;
    };
  });
}

for (const [label, old, price, sum] of [
  ['repriced', 250, 390, 640], ['discounted', 200, 250, 450], ['same net price after discount', 200, 200, 400]
]) {
  test('a ' + label + ' draft and a new product stay separate through payment and reload', async ({ page }) => {
    await cashierPhone(page, async (_, access) => {
      const { press, sum: expectSum, button, heading } = keys(page);
      const data = apply(legacy(), { type: 'add', id: 5 },
        ...(old === 200 ? [{ type: 'discount', index: 0, amount: '50' }] : []),
        { type: 'saveItem', id: 5, name: 'Krém', price: String(price), kind: 'product', favourite: true });
      await install(page, data);
      await expectSum(String(old));
      await press('Přidat další položku', /Krém/);
      await expect(page.locator('.product-panel .amount')).toHaveText(price + ' Kč');
      await press('Přidat 1 kus');
      await expectSum(String(sum));
      await press('Upravit');
      await expect(button(/Krém/)).toHaveCount(2);
      await expect(button(/položka 1/)).toContainText(old + ' Kč');
      await expect(button(/položka 2/)).toContainText(price + ' Kč');
      for (const row of await button(/Krém/).all()) expect((await row.innerText()).match(/Kč/g)).toHaveLength(1);
      if (old === 200) await expect(button(/položka 1/)).toContainText('po slevě');
      await fits(page);
      await press(/položka 1/, 'Více', 'Uložit 2 kusy');
      await expectSum(String(sum + old));
      await press('Upravit');
      await expect(button(/položka 1/)).toContainText('2 × ' + old + ' Kč');
      if (label === 'same net price after discount') {
        await expect(button(/položka 1/)).toHaveAccessibleName('Krém 2 × 200 Kč · po slevě 400 Kč položka 1');
        await expect(button(/položka 2/)).toHaveAccessibleName('Krém 200 Kč položka 2');
        expect((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id)).toEqual([]);
      }
      await press('Zpět');
      await press('Přidat další položku', /Krém/);
      await expect(button('Uložit 1 kus')).toBeVisible();
      await press('Zpět', 'Upravit', /položka 1/, 'Méně', 'Uložit 1 kus');
      await page.reload();
      await expectSum(String(sum));
      await press('Hotově');
      await quickRepeat(page, button('Převzala jsem ' + sum + ' Kč'));
      await heading('Prodej uložen');
      await expect.poll(() => access.accepted.map(row => row.cents)).toEqual([sum * 100]);
      await press('Účtenka č. 1');
      await expectSum(String(sum));
      await page.reload();
      await heading('Výběr položek');
      const state = await read(page);
      expect(state.entries).toHaveLength(1);
      expect(state.entries[0].lines).toEqual([data.draft.lines[0],
        { name: 'Krém', price: price * 100, qty: 1, itemId: 5 }]);
      expect(state.draft.lines).toEqual([]);
      expect(access.requests).toEqual(['/api/report']);
    });
  });
}

test('quantity follows the timing of the taps even when the browser stalls or drains a queue', async ({ page }) => {
  await cashierPhone(page, async (_, access) => {
    const { press, button, sum } = keys(page);
    await press(/Krém/);
    const counts = await button('Více').evaluate(async plus => {
      const tap = () => new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 });
      const wait = () => new Promise(resolve => setTimeout(resolve, 260));
      const count = () => document.querySelector('.unit-count').textContent;
      // These events were created together, but the second one was queued.
      const first = tap(), second = tap();
      plus.dispatchEvent(first);
      await wait();
      plus.dispatchEvent(second);
      const afterBurst = count();
      // Two deliberate touches reach the same control in a single turn.
      const third = tap();
      await wait();
      const fourth = tap();
      plus.dispatchEvent(third);
      plus.dispatchEvent(fourth);
      return [afterBurst, count()];
    });
    expect(counts).toEqual(['2', '4']);
    await press('Přidat 4 kusy');
    await sum('1 000');
    await page.reload();
    expect((await read(page)).draft.lines[0]).toMatchObject({ qty: 4, price: 25000 });
    expect(access.requests).toEqual([]);
  });
});

test('adding or copying into catalogues of zero, one and two items fills only vacant tiles', async ({ page }) => {
  await cashierPhone(page, async (_, access) => {
    const { press, fill, button, heading } = keys(page);
    await install(page, { ...legacy(), items: [], favourites: [] });
    await expect(button('Jiná částka')).toBeVisible();
    await press('Nastavení', 'Oblíbené položky');
    await expect(button('Uložit')).toHaveCount(0);
    await press('Otevřít ceník');
    for (let i = 0; i < 4; i++) {
      if (i === 1) await press(/Služba 1/, 'Vytvořit kopii');
      else await press(i === 2 ? 'Přidat produkt' : 'Přidat službu');
      await fill('Název', 'Služba ' + (i + 1));
      await fill('Cena v Kč', '200');
      await press('Uložit');
      await heading('Ceník');
      await expect(page.locator('#storage')).toBeEmpty();
      await page.reload();
      await heading('Výběr položek');
      await expect(button('Jiná částka')).toHaveCount(1);
      await expect(page.locator('main .tile-name')).toHaveText(
        [...['Služba 1', 'Služba 2', 'Služba 3'].slice(0, i + 1), 'Jiná částka']);
      const state = await read(page);
      expect(state.items).toHaveLength(i + 1);
      expect(state.favourites).toEqual([9, 10, 11].slice(0, i + 1));
      if (i < 3) await press('Nastavení', 'Ceník');
    }
    await press('Nastavení', 'Oblíbené položky', /Služba 2/, /Služba 4/, 'Uložit');
    await page.reload();
    await heading('Výběr položek');
    expect((await read(page)).favourites).toEqual([9, 12, 11]);
    expect(access.requests).toEqual([]);
  });
});

test('a reversed unpaid sale stays resolved, with bank receipts and outgoing money checked independently', async ({ page }) => {
  await cashierPhone(page, async (_, access) => {
    const { press, heading, button } = keys(page);
    const old = apply(legacy(), ...sale('qr', 1), check(1, 'none'), { type: 'reverse', id: 1 },
      ...sale('bank', 2), ...sale('qr', 3), check(4, 'matched'));
    await install(page, old);
    await press('Převody ke kontrole · 2');
    await expect(page.locator('.history-item')).toHaveText([/Storno.*Č\. 2.*−800 Kč/, /Převodem.*Č\. 3.*150 Kč/]);
    await fits(page);
    await press(/Č\. 2/);
    await heading('Odešly peníze z účtu?');
    await expect(button('Ano, peníze přišly')).toHaveCount(0);
    await expect(page.getByText('K prodeji č. 1')).toBeVisible();
    await press('Zkontroluji později', /Č\. 2/);
    await page.locator('summary').press('Enter');
    await press('Ukončit kontrolu bez převodu');
    await expect(page.locator('.notice')).toContainText('Peníze neodešly');
    await press(/Č\. 3/);
    await heading('Vidíte platbu na účtu?');
    await press('Ano, peníze přišly');
    await expect(page.locator('main button:not(.back)')).toHaveText(['Hotovo', 'Vrátit ke kontrole']);
    await press('Vrátit ke kontrole', /Č\. 3/, 'Ano, peníze přišly', 'Hotovo');
    await page.reload();
    await heading('Výběr položek');
    await expect(button(/ke kontrole/)).toHaveCount(0);
    await press('Nastavení', 'Přehledy', 'Zkontrolované převody');
    await expect(button(/Č\. 1/)).toContainText('Peníze nepřišly');
    await expect(button(/Č\. 2/)).toContainText('Peníze neodešly');
    await press(/Č\. 2/, 'Vrátit ke kontrole', /Č\. 2/, 'Ano, peníze odešly', 'Hotovo');
    const final = await read(page);
    expect(final.entries).toEqual(old.entries);
    expect(final.paymentChecks.map(c => [c.id, c.result])).toEqual([[1, 'none'], [4, 'matched'],
      [2, 'none'], [3, 'matched'], [3, 'pending'], [3, 'matched'], [2, 'pending'], [2, 'matched']]);
    await press('Účtenky', /Prodej č\. 1/);
    await expect(button('Zadat opravený prodej')).toHaveCount(0);
    await expect(button('Potřebuji opravu')).toBeVisible();
    expect(access.requests).toEqual([]);
  });
});

test('a stale window cannot re-check a payment already reviewed elsewhere', async ({ page, context }) => {
  await cashierPhone(page, async (_, access) => {
    await install(page, apply(legacy(), ...sale('qr', 1), ...sale('qr', 1)));
    const other = await context.newPage();
    try {
      await other.goto(page.url());
      for (const p of [page, other]) {
        await keys(p).press('QR ke kontrole · 2', /Č\. 1/);
        await expect(p.getByText(/Stejná částka/)).toBeVisible();
      }
      await keys(page).press('Ano, peníze přišly');
      await expect(other.locator('#storage')).toContainText('v jiném okně');
      await expect(keys(other).button('Ano, peníze přišly')).toHaveCount(0);
      await keys(other).press('Načíst poslední stav', 'QR ke kontrole · 1');
      await expect(other.locator('.history-item')).toHaveText([/Č\. 2/]);
      expect((await read(page)).paymentChecks).toHaveLength(1);
      expect(access.requests).toEqual([]);
    } finally { await other.close(); }
  });
});

test('a manual copy can be verified and restored after a failed write without creating a sale retry', async ({ page, browser }) => {
  await cashierPhone(page, async (_, access) => {
    const { press } = keys(page);
    await press('Nastavení', 'Oblíbené položky', '5', 'Uložit', /Ošetření/, 'Hotově', /Převzala/);
    await expect.poll(() => access.accepted.length).toBe(1);
    await press('Nastavení', 'Pokladna', 'Záloha a obnova', 'Zpět');
    await keys(page).heading('Pokladna');
    await press('Záloha a obnova');
    const download = page.waitForEvent('download');
    await press('Stáhnout zálohu');
    const buffer = await readFile(await (await download).path());
    const copy = JSON.parse(buffer).state;
    expect(copy.checked).toBeUndefined();
    expect(copy.favourites).toHaveLength(5);
    const replacement = await browser.newPage({ viewport: page.viewportSize(), hasTouch: true, isMobile: true });
    try {
      await replacement.goto(page.url());
      const ui = keys(replacement);
      await ui.press('Nastavení', 'Pokladna', 'Záloha a obnova');
      const load = bytes => replacement.locator('input[type=file]').setInputFiles({
        name: 'copy.json', mimeType: 'application/json', buffer: bytes
      });
      const mismatched = JSON.parse(buffer);
      mismatched.state.entries[0].lines[0].price++;
      await load(Buffer.from(JSON.stringify(mismatched)));
      await ui.press('Obnovit ze zálohy');
      await expect(replacement.getByText(/Zálohu nelze ověřit/)).toBeVisible();
      expect((await read(replacement)).entries).toEqual([]);
      await load(buffer);
      await abortNextWrite(replacement);
      await ui.press('Obnovit ze zálohy');
      await expect(replacement.locator('#storage')).toContainText('Neuloženo');
      await expect(replacement.getByText('Prodej neuložen')).toHaveCount(0);
      expect(await replacement.evaluate(() => Object.keys(localStorage).some(k => k.endsWith(':unsaved')))).toBe(false);
      expect((await read(replacement)).entries).toEqual([]);
      await ui.press('Obnovit ze zálohy');
      await ui.heading('Záloha obnovena');
      await replacement.reload();
      await ui.heading('Výběr položek');
      const restored = await read(replacement);
      expect(restored.entries).toEqual(copy.entries);
      expect(restored.favourites).toEqual(copy.favourites);
      expect(access.requests).toEqual(['/api/report', '/api/restore-check', '/api/restore-check', '/api/restore-check']);
    } finally { await replacement.close(); }
  });
});

test('a failed QR sale resumes the exact payment once, without showing another code or changing the time', async ({ page }) => {
  await cashierPhone(page, async (_, access) => {
    const { press, fill, button, heading } = keys(page);
    await press(/Ošetření/, 'QR', 'Nastavit účet');
    await fill('Číslo účtu nebo IBAN', '19-123/9999');
    await press('Zkontrolovat účet', 'Účet souhlasí');
    await expect(page.locator('canvas')).toHaveCount(1);
    await press('Zpět');
    await abortNextWrite(page);
    await quickRepeat(page, button('Ano, odeslala'));
    await expect(page.locator('#storage')).toContainText('Prodej neuložen');
    expect((await read(page)).entries).toEqual([]);
    expect(access.requests).toEqual([]);
    const marker = await page.evaluate(() => JSON.parse(localStorage.getItem(
      Object.keys(localStorage).find(key => key.endsWith(':unsaved')))));
    expect(marker.detail.action).toEqual({ type: 'confirm' });
    expect(JSON.stringify(marker)).not.toMatch(/Ošetření|9999/);
    await page.reload();
    await expect(button('Zkusit uložit')).toBeVisible();
    await expect(page.locator('canvas')).toHaveCount(0);
    await expect(button('Ano, odeslala')).toHaveCount(0);
    await abortNextWrite(page);
    await press('Zkusit uložit');
    await expect(button('Zkusit uložit')).toBeVisible();
    expect((await read(page)).entries).toEqual([]);
    await quickRepeat(page, button('Zkusit uložit'));
    await heading('Prodej uložen');
    await expect.poll(() => access.accepted.length).toBe(1);
    const saved = await read(page);
    expect(saved.entries).toHaveLength(1);
    expect(saved.entries[0]).toMatchObject({ id: 1, method: 'qr', savedAt: marker.detail.at });
    expect(access.accepted[0]).toMatchObject({ sequence: 1, at: marker.detail.at, cents: 80000 });
    expect(await page.evaluate(() => Object.keys(localStorage).some(k => k.endsWith(':unsaved')))).toBe(false);
    await page.reload();
    await expect(button('QR ke kontrole · 1')).toBeVisible();
    expect((await read(page)).paymentChecks).toEqual([]);
    expect(access.requests).toEqual(['/api/report']);
  });
});

for (const [from, open] of [['simplified', cashierPhone], ['standard', phone]]) {
  test('an interrupted payment survives switching from ' + from + ' checkout and back', async ({ page }) => {
    await open(page, async (_, access, server, switchLayout) => {
      const simple = from === 'simplified';
      const ui = keys(page);
      await ui.press(/Ošetření/);
      if (simple) {
        await ui.press('QR', 'Nastavit účet');
        await ui.fill('Číslo účtu nebo IBAN', '19-123/9999');
        await ui.press('Zkontrolovat účet', 'Účet souhlasí');
        await expect(page.locator('canvas')).toHaveCount(1);
        await ui.press('Zpět');
      } else {
        await ui.press('Hotově');
      }
      await abortNextWrite(page);
      await ui.press(simple ? 'Ano, odeslala' : 'Potvrdit prodej');
      await expect(ui.button('Zkusit uložit')).toBeVisible();
      const marker = p => p.evaluate(async () => {
        const { trial } = await import('./mode.js');
        return JSON.parse(localStorage.getItem(trial.failed.key));
      });
      const original = await marker(page);
      expect(original.detail.action.type).toBe('confirm');
      const second = await switchLayout(!simple);
      const retry = keys(second);
      await expect(retry.button('Zkusit uložit')).toBeVisible();
      await expect(retry.button(/Ukázat QR|Potvrdit prodej|Převzala jsem/)).toHaveCount(0);
      await expect(second.locator('canvas')).toHaveCount(0);
      await abortNextWrite(second);
      await retry.press('Zkusit uložit');
      expect(await marker(second)).toEqual(original);
      expect((await read(second)).entries).toEqual([]);
      expect(access.requests).toEqual([]);
      await second.reload();
      await quickRepeat(second, retry.button('Zkusit uložit'));
      await expect.poll(() => access.accepted.length).toBe(1);
      expect(await marker(second)).toBeNull();
      const back = await switchLayout(simple);
      const result = await read(back);
      expect(result.entries).toHaveLength(1);
      expect(result.entries[0]).toMatchObject({ method: simple ? 'qr' : 'cash', savedAt: original.detail.at });
      expect(result.paymentChecks ?? []).toEqual([]);
      expect(access.accepted[0]).toMatchObject({ sequence: 1, at: original.detail.at, cents: 80000 });
      expect(access.requests).toEqual(['/api/report']);
    });
  });
}

test('two windows confirming a single draft create one receipt and one journal record', async ({ page, context }) => {
  await cashierPhone(page, async (_, access) => {
    const first = keys(page);
    await first.press(/Ošetření/, 'Hotově');
    const other = await context.newPage();
    try {
      await other.goto(page.url());
      const second = keys(other);
      await second.heading('Rozdělaný prodej');
      await second.press('Ano, peníze mám');
      await expect(second.button('Uložit bez další platby')).toBeVisible();
      // Leave both windows on the same revision even if the notification
      // would normally stop the second one before it tried to commit.
      await Promise.all([page, other].map(p => p.evaluate(async () => {
        const { DB_NAME } = await import('./storage.js');
        const send = BroadcastChannel.prototype.postMessage;
        BroadcastChannel.prototype.postMessage = function (data) {
          if (this.name !== DB_NAME) send.call(this, data);
        };
      })));
      await Promise.all([first.press(/Převzala jsem/), second.press('Uložit bez další platby')]);
      await expect.poll(() => access.accepted.length).toBe(1);
      const prompts = await Promise.all([page, other].map(async p => {
        await expect(p.locator('main h1')).toHaveText(/Prodej uložen|Zkontrolujte poslední prodej/);
        return p.locator('main h1').textContent();
      }));
      expect(prompts.sort()).toEqual(['Prodej uložen', 'Zkontrolujte poslední prodej.']);
      const current = await read(page);
      expect(current.entries).toHaveLength(1);
      expect(current.draft.lines).toEqual([]);
      expect(access.requests).toEqual(['/api/report']);
    } finally { await other.close(); }
  });
});

test('an unfinished bank transfer retains its method, pending verification and original amount', async ({ page }) => {
  await cashierPhone(page, async (_, access) => {
    const { press, heading, button } = keys(page);
    await install(page, apply(legacy(), { type: 'add', id: 5 }, { type: 'method', method: 'bank' }));
    await heading('Rozdělaný prodej');
    await expect(page.locator('main')).toContainText('Převodem');
    await expect(button('Ano, peníze mám')).toHaveCount(0);
    await press('Nevím · pozastavit', 'Zpět ke kontrole', 'Ano, odeslala');
    await heading('Zkontrolujte prodej');
    expect(access.requests).toEqual([]);
    await press('Uložit bez další platby');
    await heading('Prodej uložen');
    await expect(page.locator('.sale-panel')).toContainText('Převodem');
    await press('Nový prodej', 'Převody ke kontrole · 1');
    await expect(page.locator('.history-item')).toHaveText([/Převodem.*Č\. 1.*250 Kč/]);
    const state = await read(page);
    expect(state.entries[0].method).toEqual('bank');
    expect(state.paymentChecks).toEqual([]);
    expect(access.accepted.map(row => row.cents)).toEqual([25000]);
  });
});

test('the trial refuses a basket above its receipt limit before asking for payment', async ({ page }) => {
  await cashierPhone(page, async (_, access) => {
    const { press, button } = keys(page);
    const data = apply(legacy(), { type: 'custom', name: 'Jedna', price: '999999,99' },
      { type: 'quantity', index: 0, qty: 99 }, { type: 'custom', name: 'Druhá', price: '999999,99' },
      { type: 'quantity', index: 1, qty: 2 });
    await install(page, data);
    for (const method of ['Hotově', 'QR']) {
      await press(method);
      await expect(page.locator('#alert')).toContainText('Částka je pro test příliš vysoká');
      await expect(button(/Převzala jsem/)).toHaveCount(0);
      await expect(page.locator('canvas')).toHaveCount(0);
      expect((await read(page)).draft).toEqual(data.draft);
    }
    expect(access.requests).toEqual([]);
  });
});
