import { chromium } from '@playwright/test';
import { test, expect, controls, quickRepeat } from './helpers.js';

test('a browser that denies offline caching still opens and saves the draft locally', async ({ salon, page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'serviceWorker', {
      get() { throw new DOMException('Disabled', 'SecurityError'); }
    });
  });
  await page.reload();
  await salon.tap('Nastavení');
  await expect(page.locator('#offline')).toContainText('potřebujete připojení');
  await salon.tap('Zpět k prodeji');
  await salon.tap(/Krém/);
  await salon.sum('250');
  await page.reload();
  await expect(page.getByText('Rozdělaný prodej')).toBeVisible();
  await salon.sum('250');
});

test('Back and explicit edits leave an editable basket, a previous confirmation cannot be replayed', async ({ salon, page }) => {
  const { tap, sum, heading, button } = salon;
  await quickRepeat(page, button(/Ošetření/));
  await sum('800');
  await expect(button('Hotově')).toBeVisible();
  await tap('Hotově');
  await heading('Je vše správně?');
  await page.goBack();
  await expect(button('Hotově')).toBeVisible();
  await page.reload();
  await expect(button('Hotově')).toBeVisible();
  await tap('QR platba');
  await tap('Upravit prodej');
  await page.reload();
  await expect(button('Hotově')).toBeVisible();
  await tap('Hotově');
  await tap('Potvrdit prodej');
  await heading('Uloženo nanečisto');
  await page.goBack();
  await heading('Co přidat?');
  await expect(button('Potvrdit prodej')).toHaveCount(0);
  await tap('Účtenky');
  await sum('800');
});

test('close Chromium, reopen offline after a long break, recover a pending sale once', async ({ baseURL }, testInfo) => {
  test.setTimeout(60_000);
  const profile = testInfo.outputPath('practice-profile');
  async function visit(offline, at, run) {
    const context = await chromium.launchPersistentContext(profile, {
      offline, viewport: { width: 360, height: 740 }, locale: 'cs-CZ', timezoneId: 'Europe/Prague',
      isMobile: true, hasTouch: true
    });
    try {
      const page = context.pages()[0];
      await page.clock.setFixedTime(new Date(at));
      const response = await page.goto(baseURL);
      if (offline) {
        expect(response.fromServiceWorker()).toBe(true);
        expect(await page.evaluate(() => navigator.onLine)).toBe(false);
      }
      await run(controls(page), page);
    } finally {
      await context.close();
    }
  }

  await visit(false, '2026-03-19T13:00Z', async ({ tap, fill, sum }, page) => {
    await tap('Nastavení');
    await tap('Správa');
    await expect(page.getByText('Připraveno i bez internetu')).toBeVisible();
    await tap('Čekání na odpověď');
    await tap('Zpět na nastavení');
    await tap('Ceník');
    await tap(/Krém.*Upravit/);
    await fill('Cena v Kč', '290');
    await tap('Uložit');
    await tap('Prodej');
    await tap(/Krém/);
    await sum('290');
  });

  await visit(true, '2026-06-11T13:00Z', async ({ tap, sum, heading }, page) => {
    await expect(page.getByText('Rozdělaný prodej')).toBeVisible();
    await sum('290');
    await tap('Přidat položku');
    await tap(/Ošetření/);
    await sum('1 090');
    await tap('QR platba');
    await tap('Potvrdit prodej');
    await heading('Čeká na odpověď');
    await tap('Účtenky');
    await sum('0');
    await expect(page.locator('.history-item.pending')).toHaveCount(1);
  });

  await visit(true, '2026-06-12T13:00Z', async ({ button, tap, sum, heading }, page) => {
    await expect(button(/Krém.*290/)).toBeVisible();
    await tap(/Prodej č. 1.*Čeká na odpověď/);
    await quickRepeat(page, button('Obnovit odpověď'));
    await heading('Uloženo nanečisto');
    await page.reload();
    await tap('Účtenky');
    await sum('1 090');
    await expect(page.locator('.history-item')).toHaveCount(1);
    await expect(page.locator('.history-item.pending')).toHaveCount(0);
    await tap(/Prodej č. 1/);
    await expect(page.locator('.ticket')).toContainText('12. 6. 2026');
    await tap('Nastavení');
    await tap('Správa');
    await expect(page.getByText('Připraveno i bez internetu')).toBeVisible();
    await tap('Zpět na nastavení');
    await tap('Návod');
    await expect(page.locator('.guide')).toContainText('2 100 Kč');
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.guide-logo')).toBeVisible();
    await expect(page.locator('header')).toBeHidden();
    await expect(page.locator('main button:visible')).toHaveCount(0);
  });
});

test('a rejected practice attempt can wait while another sale is recorded', async ({ page, salon }) => {
  const { tap, button, heading, sum } = salon;
  await tap('Nastavení');
  await tap('Správa');
  await tap('Zamítnutí');
  await tap('Prodej');
  await tap(/Ošetření/);
  await tap('Hotově');
  await tap('Potvrdit prodej');
  await heading('Pokus zamítnut');
  await tap('Dokončit později');
  await tap(/Krém/);
  await tap('QR platba');
  await tap('Potvrdit prodej');
  await heading('Uloženo nanečisto');
  await page.reload();
  await expect(button(/Pokus zamítnut/)).toBeVisible();
  await tap('Účtenky');
  await sum('250');
  await tap(/Prodej č. 1.*Pokus zamítnut/);
  await tap('Zkusit znovu');
  await heading('Uloženo nanečisto');
  await tap('Účtenky');
  await sum('1 050');
  await expect(page.locator('.history-item')).toHaveCount(2);
  await expect(page.locator('.history-item.failed')).toHaveCount(0);
});

test('the Prague day changes while a phone with an open overview is put away', async ({ page, salon }) => {
  const { tap, sum } = salon;
  await page.clock.setFixedTime(new Date('2026-06-19T21:59:58Z'));
  await tap(/Krém/);
  await tap('Hotově');
  await tap('Potvrdit prodej');
  await tap('Účtenky');
  await sum('250');
  await page.clock.setFixedTime(new Date('2026-06-19T22:00:01Z'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await sum('0');
  await tap('Starší účtenky');
  await tap(/Prodej č. 1/);
  await tap('Opravit nebo zrušit');
  await tap('Stornovat prodej');
  await tap('Potvrdit storno');
  await tap('Účtenky');
  await sum('−250');
});
