import { test, expect, controls } from './helpers.js';

async function failWrites(page) {
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    window.enableSaving = () => { IDBObjectStore.prototype.put = put; };
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      this.transaction.abort();
      return request;
    };
  });
}
const allowWrites = page => page.evaluate(() => window.enableSaving());

test('a broken favourite shows a Czech retry and leaves the stored draft untouched', async ({ salon, page }) => {
  const { tap, button, heading } = salon;
  await tap(/Ošetření/);
  const inspect = changeFavourite => page.evaluate(async changeFavourite => {
    const { DB_NAME } = await import('/storage.js');
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('practice', changeFavourite ? 'readwrite' : 'readonly');
        const store = tx.objectStore('practice');
        const read = store.get('salon');
        read.onsuccess = () => {
          if (changeFavourite) {
            read.result.favourites = [990];
            store.put(read.result, 'salon');
          }
        };
        tx.oncomplete = () => { db.close(); resolve(read.result); };
        tx.onabort = () => reject(tx.error);
      };
    });
  }, changeFavourite);
  const original = await inspect(true);
  expect(original.draft.lines[0].name).toBe('Ošetření');
  await page.reload();
  await heading('Cvičení nelze otevřít');
  await expect(page.locator('#storage')).toContainText('Nic se nesmazalo.');
  await expect(button('Prodej')).toHaveCount(0);
  await expect(button('Nastavení')).toBeDisabled();
  await Promise.all([page.waitForEvent('load'), button('Zkusit načíst znovu').tap()]);
  await heading('Cvičení nelze otevřít');
  expect(await inspect(false)).toEqual(original);
});

test('an aborted write preserves the unsaved draft and never presents a false receipt', async ({ salon, page }) => {
  const { tap, heading, button, sum } = salon;
  await failWrites(page);
  await tap(/Ošetření/);
  await expect(page.locator('#storage')).toContainText('Neuloženo');
  await sum('800');
  await tap('Upravit');
  await tap('Více · Ošetření');
  await sum('1 600');
  await tap('Nastavení');
  await tap('Správa');
  await tap('Záloha a obnova');
  await tap('Stáhnout zálohu');
  await expect(page.getByText('Nejdřív uložte rozdělaný prodej. Nezavírejte Salon.')).toBeVisible();
  await tap('Prodej');
  await sum('1 600');
  await allowWrites(page);
  await tap('Zkusit uložit');
  await expect(page.locator('#storage')).toBeEmpty();
  await page.reload();
  await sum('1 600');
  await tap('Hotově');
  await failWrites(page);
  await tap('Potvrdit prodej');
  await heading('Je vše správně?');
  await expect(page.locator('#storage')).toContainText('Neuloženo');
  await expect(button(/Účtenka/)).toHaveCount(0);
  await sum('1 600');
  await allowWrites(page);
  await tap('Potvrdit prodej');
  await heading('Uloženo nanečisto');
  await tap('Účtenky');
  await sum('1 600');
  await expect(page.locator('.history-item')).toHaveCount(1);
});

test('blocked storage at startup allows a draft and explicit retry after storage returns', async ({ page, salon }) => {
  const { button, tap, heading, sum } = salon;
  await page.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    window.enableSaving = () => { IDBFactory.prototype.open = open; };
    IDBFactory.prototype.open = () => { throw new DOMException('Unavailable', 'SecurityError'); };
  });
  await page.reload();
  await expect(page.locator('#storage')).toContainText('Úložiště není dostupné');
  await tap(/Krém/);
  await sum('250');
  await tap('QR');
  await tap('Potvrdit prodej');
  await heading('Je vše správně?');
  await expect(button(/Účtenka/)).toHaveCount(0);
  await expect(page.locator('#storage')).toContainText('Neuloženo');
  await allowWrites(page);
  await tap('Zkusit uložit');
  await sum('250');
  await tap('Potvrdit prodej');
  await heading('Uloženo nanečisto');
});

test('a failed price change keeps the form and does not report success', async ({ page, salon }) => {
  const { tap, fill, heading, button } = salon;
  await tap('Nastavení');
  await tap('Ceník');
  await tap(/Krém.*Upravit/);
  await fill('Cena v Kč', '299,50');
  await failWrites(page);
  await tap('Uložit');
  await heading('Upravit produkt');
  await expect(page.locator('#price')).toHaveValue('299,50');
  await expect(page.locator('#storage')).toContainText('Neuloženo');
  await allowWrites(page);
  await tap('Uložit');
  await expect(button(/Krém.*Upravit/)).toContainText('299,50 Kč');
  await expect(page.locator('#storage')).toBeEmpty();
});

test('a second tab cannot silently submit the same restored checkout', async ({ page, context, salon }) => {
  await salon.tap(/Ošetření/);
  await salon.tap('Hotově');
  const second = await context.newPage();
  const other = controls(second);
  await second.goto('/');
  await other.heading('Je vše správně?');
  await salon.tap('Potvrdit prodej');
  await salon.heading('Uloženo nanečisto');
  await other.tap('Potvrdit prodej');
  await expect(second.locator('#storage')).toContainText('v jiném okně');
  await other.tap('Načíst poslední stav');
  await other.heading('Výběr položek');
  await other.tap('Účtenky');
  await other.sum('800');
  await expect(second.locator('.history-item')).toHaveCount(1);
  await page.reload();
  await salon.heading('Výběr položek');
  await expect(salon.button(/Prodej č. 1/)).toHaveCount(0);
  await salon.tap('Účtenky');
  await expect(salon.button(/Prodej č. 1/)).toBeVisible();
});
