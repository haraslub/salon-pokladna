import { AxeBuilder } from '@axe-core/playwright';
import { test, expect, fits } from './helpers.js';
import { phone } from './hosted.js';

test('four settings tiles and a device-only contact with an editable, validated number', async ({ page }) => {
  await phone(page, async ({ tap, button, heading, fill }, access) => {
    access.helpAvailable = false;
    await page.reload();
    await tap('Nastavení');
    await expect(page.locator('.preferences .tile-name')).toHaveText(['Ceník', 'Větší písmo', 'Návod', 'Správa']);
    await expect(button('Účet pro QR platby')).toHaveCount(0);
    await expect(page.locator('#offline')).toBeHidden();
    await expect(button('Odhlásit se')).toBeInViewport();
    await fits(page);
    await tap('Větší písmo');
    await fits(page);
    await tap('Návod');
    await heading('Jak na prodej');
    await tap('Zpět');
    await heading('Nastavení');
    await tap('Správa');
    await expect(page.locator('#offline')).toBeVisible();
    await expect(button('Účet pro QR platby')).toBeVisible();
    await fits(page);
    await tap('Telefon na podporu');
    await fill('Telefonní číslo', '123*#');
    await tap('Uložit číslo');
    await expect(page.getByText(/Zadejte 9 číslic/)).toBeVisible();
    await fill('Telefonní číslo', '+420 000 000 000');
    await tap('Uložit číslo');
    await expect(page.getByText('Číslo uloženo.').first()).toBeVisible();
    await page.reload();
    await tap('Pomoc');
    const dial = page.getByRole('link', { name: 'Zavolat podpoře' });
    await expect(dial).toHaveAttribute('href', 'tel:+420000000000');
    await fits(page);
    expect((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id)).toEqual([]);
    await tap('Jak na prodej');
    await tap('Zpět');
    await expect(dial).toBeVisible();
    access.profile = 'helper';
    await page.reload();
    await tap('Pomoc');
    await expect(page.locator('a[href^="tel:"]')).toHaveCount(0);
    await tap('Nastavení');
    await tap('Správa');
    await expect(button('Telefon na podporu')).toHaveCount(0);
    access.profile = 'operator';
    await page.reload();
    await tap('Nastavení');
    await tap('Správa');
    await tap('Telefon na podporu');
    await tap('Odebrat číslo');
    await tap('Pomoc');
    await expect(dial).toHaveCount(0);
    await tap('Zavolat podpoře');
    await expect(page.locator('#telephone')).toHaveValue('');
    expect(access.requests).toEqual([]);
  });
});

test('preview before sharing, private contents, cancelled chooser and clipboard fallback', async ({ page }) => {
  await phone(page, async ({ tap }, access) => {
    access.helpAvailable = false;
    await page.reload();
    await page.evaluate(() => {
      window.shares = [];
      Object.defineProperty(navigator, 'share', { value: async content => {
        window.shares.push(content);
        throw new DOMException('Cancel', 'AbortError');
      } });
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async s => { window.copied = s; } } });
    });
    await tap('Jiná částka');
    await page.locator('#name').fill('Soukromá služba');
    await page.locator('#price').fill('9327');
    await tap('Přidat k prodeji');
    await tap('Pomoc');
    await tap('Zavolat podpoře');
    await page.locator('#telephone').fill('+420000000000');
    await tap('Uložit číslo');
    await tap('Sdílet hlášení');
    const preview = await page.locator('.details-copy').textContent();
    expect(preview).not.toMatch(/Soukromá|9327|9\s327|420000000000|https?:|@|Kč/);
    expect(preview).toContain('Verze Salonu');
    expect(await page.evaluate(() => window.shares)).toEqual([]);
    await page.evaluate(() => { document.documentElement.style.fontSize = '40px'; });
    await fits(page);
    await tap('Vybrat příjemce');
    await expect(page.getByText('Sdílení zrušeno.')).toBeVisible();
    expect(await page.evaluate(() => window.shares)).toEqual([{ text: preview }]);
    await tap('Kopírovat údaje');
    expect(await page.evaluate(() => window.copied)).toBe(preview);
    expect(access.requests).toEqual([]);
  });
});

test('receipts separate the daily total from history, routine confirmations and corrections', async ({ page }) => {
  await phone(page, async ({ tap, button, sum }, access) => {
    await page.clock.setFixedTime(new Date(Date.now() - 86400000));
    await tap(/Ošetření/);
    await tap('Hotově');
    await tap('Potvrdit prodej');
    await expect(page.getByText('Test EET potvrzen', { exact: true })).toBeVisible();
    await tap('Účtenky');
    await sum('800');
    await expect(page.locator('.summary .row')).toHaveCount(3);
    await expect(button('Export pro účetní')).toHaveCount(0);
    await expect(page.locator('.history-item .notice.positive')).toBeHidden();
    await expect(button('Starší účtenky')).toHaveCount(0);
    await page.clock.setFixedTime(new Date());
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await sum('0');
    await expect(page.locator('.history-item')).toHaveCount(0);
    await tap('Starší účtenky');
    await expect(button(/Prodej č. 1/)).toBeFocused();
    await tap(/Prodej č. 1/);
    await expect(page.getByText('Test EET potvrzen', { exact: true })).toBeHidden();
    await expect(button('Stornovat prodej')).toBeHidden();
    await tap('Další');
    await expect(button('Kontrola')).toHaveCount(0);
    await expect(button('Stornovat prodej')).toBeVisible();
    await tap('Další');
    await tap('Zpět na účtenky');
    await expect(button(/Prodej č. 1/)).toBeVisible();
    expect(access.accepted).toHaveLength(1);
  });
});

test('blocked contact storage offers a safe fallback and never starts a call', async ({ page }) => {
  await phone(page, async ({ tap, heading }, access) => {
    await page.evaluate(() => {
      const put = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (key.endsWith(':support-phone')) throw new DOMException('Full', 'QuotaExceededError');
        put.call(this, key, value);
      };
    });
    await tap('Pomoc');
    await tap('Zavolat podpoře');
    await page.locator('#telephone').fill('999 000 000');
    await tap('Uložit číslo');
    await expect(page.getByText(/Číslo se nepodařilo uložit/)).toBeVisible();
    await tap('Zpět');
    await heading('Potřebujete pomoc?');
    await expect(page.locator('a[href^="tel:"]')).toHaveCount(0);
    expect(access.requests).toEqual([]);
  });
});
