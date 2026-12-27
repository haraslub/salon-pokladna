import { AxeBuilder } from '@axe-core/playwright';
import { test, expect, fits } from './helpers.js';
import { cashierPhone as phone } from './hosted.js';

test('an unconfigured trial can edit the device-only contact through Pokladna', async ({ page }) => {
  await phone(page, async ({ tap, button, heading, fill }, access) => {
    access.helpAvailable = false;
    await page.reload();
    await tap('Nastavení');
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
    await tap('Pokladna');
    await heading('Pokladna');
    await expect(page.locator('#offline')).toBeHidden();
    await expect(button('Účet pro QR platby')).toBeVisible();
    await fits(page);
    await button('Telefon na podporu').press('Enter');
    await fill('Telefonní číslo', '123*#');
    await button('Uložit číslo').press('Enter');
    await expect(page.getByText(/Zadejte 9 číslic/)).toBeVisible();
    await fill('Telefonní číslo', '+420 000 000 000');
    await button('Uložit číslo').press('Enter');
    await expect(page.getByText('Číslo uloženo.').first()).toBeVisible();
    await page.reload();
    await tap('Pomoc');
    const dial = page.getByRole('link', { name: 'Zavolat pro pomoc' });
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
    await expect(page.locator('.preferences .tile-name')).toHaveText(['Ceník', 'Větší písmo', 'Návod', 'Správa']);
    await tap('Správa');
    await expect(button('Telefon na podporu')).toHaveCount(0);
    access.profile = 'operator';
    await page.reload();
    await tap('Nastavení');
    await tap('Pokladna');
    await button('Telefon na podporu').press('Enter');
    await button('Odebrat číslo').press('Enter');
    await tap('Pomoc');
    await expect(dial).toHaveCount(0);
    await tap('Zavolat pro pomoc');
    await expect(page.locator('#telephone')).toHaveValue('');
    expect(access.requests).toEqual([]);
  });
});

test('preview before sharing, private contents, cancelled chooser and clipboard fallback', async ({ page }) => {
  await phone(page, async ({ tap, button }, access) => {
    access.helpAvailable = false;
    await page.reload();
    await page.addInitScript(() => {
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
    await button('Přidat k prodeji').press('Enter');
    await button('Hotově').press('Enter');
    await button(/Převzala/).press('Enter');
    await expect.poll(() => access.accepted.length).toBe(1);
    await tap('Pomoc');
    await expect(button('Sdílet hlášení')).toHaveCount(0);
    await button('Zavolat pro pomoc').press('Enter');
    await page.locator('#telephone').fill('+420000000000');
    await button('Uložit číslo').press('Enter');
    await expect(page.getByText('Číslo uloženo.').first()).toBeVisible();
    await page.goto(new URL('/?udrzba', page.url()).href);
    await button('Diagnostika').press('Enter');
    const preview = await page.locator('.details-copy').textContent();
    expect(preview).not.toMatch(/Soukromá|9327|9\s327|420000000000|https?:|@|Kč/);
    expect(preview).toContain('Verze Salonu');
    expect(await page.evaluate(() => window.shares)).toEqual([]);
    await page.evaluate(() => { document.documentElement.style.fontSize = '40px'; });
    await fits(page);
    await tap('Vybrat příjemce');
    await expect(page.getByText('Sdílení zrušeno.')).toBeVisible();
    expect(await page.evaluate(() => window.shares)).toEqual([{ text: preview }]);
    await button('Kopírovat údaje').press('Enter');
    expect(await page.evaluate(() => window.copied)).toBe(preview);
    expect(access.requests).toEqual(['/api/report']);
  });
});

test('daily totals open through Přehledy and each day appears once in receipts', async ({ page }) => {
  await phone(page, async ({ tap, button, sum, heading }, access) => {
    await page.clock.setFixedTime(new Date(Date.now() - 86400000));
    await tap(/Ošetření/);
    await tap('Hotově');
    await button(/Převzala/).press('Enter');
    await expect(page.getByText('Prodej uložen', { exact: true })).toBeVisible();
    await tap('Účtenky');
    await expect(page.locator('main h2')).toHaveText(['Dnes']);
    await expect(page.locator('main .summary')).toHaveCount(0);
    await expect(button('Export pro účetní')).toHaveCount(0);
    await expect(page.locator('.history-item .notice.positive')).toBeHidden();
    await expect(button('Starší účtenky')).toHaveCount(0);
    await page.clock.setFixedTime(new Date());
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.locator('main h2')).toHaveCount(1);
    await expect(page.locator('main h2')).not.toHaveText('Dnes');
    await expect(page.locator('.history-item')).toHaveCount(1);
    await tap(/Prodej č. 1/);
    await expect(page.getByText('Test EET potvrzen', { exact: true })).toBeHidden();
    await expect(button('Stornovat prodej')).toBeHidden();
    await expect(button('Potřebuji opravu')).toBeVisible();
    await tap('Zpět na účtenky');
    await expect(button(/Prodej č. 1/)).toBeVisible();
    await tap('Nastavení');
    await tap('Přehledy');
    await expect(button('Export pro účetní')).toBeVisible();
    await button('Kontrola dne').press('Enter');
    await sum('800');
    await expect(page.locator('.summary .row')).toHaveCount(3);
    await tap('Zpět na přehledy');
    await heading('Přehledy');
    await button('Zpět na nastavení').press('Enter');
    await heading('Nastavení');
    expect(access.accepted).toHaveLength(1);
  });
});

test('blocked contact storage offers a safe fallback and never starts a call', async ({ page }) => {
  await phone(page, async ({ tap, button, heading }, access) => {
    await page.evaluate(() => {
      const put = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (key.endsWith(':support-phone')) throw new DOMException('Full', 'QuotaExceededError');
        put.call(this, key, value);
      };
    });
    await tap('Pomoc');
    await tap('Zavolat pro pomoc');
    await page.locator('#telephone').fill('999 000 000');
    await button('Uložit číslo').press('Enter');
    await expect(page.getByText(/Číslo se nepodařilo uložit/)).toBeVisible();
    await tap('Zpět');
    await heading('Potřebujete pomoc?');
    await expect(page.locator('a[href^="tel:"]')).toHaveCount(0);
    expect(access.requests).toEqual([]);
  });
});

test('a fresh Enter or Space on a focused control works during the touch guard', async ({ page }) => {
  await page.clock.install({ time: new Date() });
  await phone(page, async ({ tap, button, heading }, access) => {
    await tap('Nastavení');
    await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1000)));
    for (const key of ['Enter', 'Space']) {
      await button('Přehledy').press('Enter');
      await heading('Přehledy');
      const back = button('Zpět na nastavení');
      await back.evaluate(async node => {
        // A newly opened dialog can focus its action before the observer
        // marks it as overlapping the original button.
        const { indicateTapDelay } = await import('./ui.js');
        node.focus();
        indicateTapDelay(node, 450);
        node.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat: true }));
        node.click();
      });
      await heading('Přehledy');
      await expect(back).toBeDisabled();
      await back.press(key);
      await heading('Nastavení');
    }
    await page.clock.resume();
    expect(access.requests).toEqual([]);
  });
});
