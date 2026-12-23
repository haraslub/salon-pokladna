import { test, expect } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { controls, fits } from './helpers.js';
import { disconnect } from '../scripts/interrupt-preview.js';
import { phone } from './hosted.js';

test('a cached phone with an expired sign-in protects the draft and offers one large action', async ({ page }) => {
  await phone(page, async ({ tap, sum }, access) => {
    await tap(/Ošetření/);
    await sum('800');
    access.status = 302;
    expect((await page.reload()).fromServiceWorker()).toBe(true);
    const dialog = page.getByRole('dialog', { name: 'Zkouška EET' });
    await expect(dialog).toContainText('účet Google');
    await expect(page.locator('main')).not.toContainText('800');
    await expect(dialog.getByRole('button')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    expect(access.signins).toBe(0);
    expect((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id)).toEqual([]);
    await page.evaluate(() => { document.documentElement.style.fontSize = '40px'; });
    await expect(dialog.getByText('Zkouška EET')).toBeInViewport();
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true);
    await tap('Přihlásit znovu');
    await sum('800');
    expect(access.signins).toBe(1);
    expect(access.accepted).toHaveLength(0);
  });
});

test('expiry while confirming leads back to one saved sale, never two', async ({ page }) => {
  await phone(page, async ({ tap, sum }, access) => {
    await tap(/Ošetření/);
    await tap('Hotově');
    access.status = 403;
    await tap('Potvrdit prodej');
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('button')).toHaveCount(1);
    await expect(page.locator('main')).toBeHidden();
    expect(access.accepted).toHaveLength(0);
    await tap('Přihlásit znovu');
    await tap('Účtenky');
    await tap('Nastavení');
    await tap('Správa');
    await expect(page.getByText('Test EET potvrzen u všech záznamů.')).toBeVisible();
    await tap('Účtenky');
    await sum('800');
    await page.reload();
    await tap('Účtenky');
    await sum('800');
    expect(access.accepted.map(row => [row.sequence, row.cents])).toEqual([[1, 80000]]);
  });
});

test('changing Google accounts never transfers the draft or queued entry between profiles', async ({ page }) => {
  await phone(page, async ({ tap, sum, heading }, access) => {
    await tap(/Ošetření/);
    await tap('Hotově');
    access.profile = 'helper';
    await tap('Potvrdit prodej');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('dialog').getByRole('button').tap();
    await heading('Výběr položek');
    await expect(page.locator('.last-sale')).toHaveCount(0);
    await tap(/Krém/);
    await sum('250');
    expect(access.accepted).toEqual([]);
    access.profile = 'operator';
    await page.reload();
    await tap('Účtenky');
    await sum('800');
    await tap('Nastavení');
    await tap('Správa');
    await expect(page.getByText('Test EET potvrzen u všech záznamů.')).toBeVisible();
    await tap('Účtenky');
    expect(access.accepted).toHaveLength(1);
    access.profile = 'helper';
    await page.reload();
    await sum('250');
  });
});

test('offline reopening is limited to the last verified session and denied logins clear it', async ({ page }) => {
  await phone(page, async ({ tap, sum }, access, server) => {
    await tap(/Ošetření/);
    const reopen = await disconnect(page, server);
    await page.reload();
    await sum('800');
    await page.clock.setFixedTime(new Date(Date.now() + 720000));
    await page.reload();
    await expect(page.getByRole('dialog')).toContainText('Připojte se k internetu');
    await page.clock.setFixedTime(new Date());
    await reopen();
    await tap('Zkusit znovu');
    await sum('800');
    access.status = 401;
    await page.reload();
    await expect(page.getByRole('dialog')).toContainText('Přihlásit znovu');
    const resume = await disconnect(page, server);
    await page.reload();
    await expect(page.getByRole('dialog')).toContainText('Připojte se k internetu');
    await resume();
  });
});

test('operator-only trial offers local help without sending a report', async ({ page }) => {
  await phone(page, async ({ tap, button }, access) => {
    access.helpAvailable = false;
    await page.reload();
    await tap('Pomoc');
    await tap('Sdílet hlášení');
    await expect(button('Odeslat hlášení')).toHaveCount(0);
    await expect(page.getByText(/Verze Salonu · [a-f0-9]{4} [a-f0-9]{4} [a-f0-9]{4}/)).toBeVisible();
    await fits(page);
    expect(access.requests).toEqual([]);
  });
});

test('expired help submission asks for sign-in and never shares a report automatically', async ({ page }) => {
  await phone(page, async ({ tap, heading }, access) => {
    await tap('Pomoc');
    await tap('Sdílet hlášení');
    access.status = 302;
    await tap('Odeslat hlášení');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('dialog').getByRole('button').tap();
    await heading('Výběr položek');
    expect(access.requests).toEqual([]);
    await tap('Pomoc');
    await tap('Sdílet hlášení');
    await tap('Odeslat hlášení');
    await expect(page.getByText('Hlášení odesláno')).toBeVisible();
    expect(access.requests).toEqual(['/api/help']);
  });
});

test('only the helper sees a private lookup with no automatic transfer or persistence', async ({ page }) => {
  await phone(page, async ({ tap, button, heading }, access) => {
    await tap(/Ošetření/);
    await tap('Nastavení');
    await tap('Správa');
    await expect(button('Přečíst hlášení')).toHaveCount(0);
    await tap('Pomoc');
    await tap('Sdílet hlášení');
    await tap('Odeslat hlášení');
    await expect(page.getByText('123 456')).toBeVisible();
    access.profile = 'helper';
    await page.reload();
    await tap('Nastavení');
    await tap('Správa');
    await tap('Přečíst hlášení');
    await heading('Přečíst hlášení');
    const code = page.getByLabel('Kód hlášení');
    await expect(code).toHaveAttribute('inputmode', 'numeric');
    await code.fill('123');
    await tap('Načíst hlášení');
    await expect(code).toBeFocused();
    await expect(page.getByText('Zadejte šest číslic.')).toBeVisible();
    expect(access.requests).toEqual(['/api/help']);
    await code.fill('123 456');
    await code.press('Enter');
    await expect(page.getByRole('heading', { name: 'Hlášení', exact: true })).toBeFocused();
    await expect(page.getByText(/Přijato .*14:02/)).toBeVisible();
    await expect(page.getByRole('list')).toContainText('Otevření aplikace');
    await expect(page.getByRole('list')).toContainText('Pomoc');
    await expect(page.locator('main')).not.toContainText('800 Kč');
    expect(access.requests).toEqual(['/api/help', '/api/lookup']);
    expect((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id)).toEqual([]);
    await fits(page);
    await page.evaluate(() => { document.documentElement.style.fontSize = '40px'; });
    await fits(page);
    const retained = await page.evaluate(() =>
      JSON.stringify([location.href, history.state, localStorage, sessionStorage]));
    expect(retained).not.toMatch(/123 ?456|receivedAt/);
    await code.fill('999999');
    await expect(page.getByRole('list')).toHaveCount(0);
    await tap('Načíst hlášení');
    await expect(page.getByText('Kód je chybný nebo už vypršel.')).toBeVisible();
    // Future build tags can be all digits. A lucky break between
    // letters and numbers in the current tag must not mask wrapping.
    access.shared.build = '888888888888';
    await code.fill('123456');
    await tap('Načíst hlášení');
    await expect(page.getByText('Verze 8888 8888 8888')).toBeVisible();
    await fits(page);
    await tap('Zavřít hlášení');
    await page.goBack();
    await heading('Přečíst hlášení');
    await expect(code).toHaveValue('');
    await expect(page.getByRole('list')).toHaveCount(0);
    expect(access.requests.filter(path => path === '/api/lookup')).toHaveLength(3);
  });
});

test('the Back button cannot reopen a helper screen on the operator account', async ({ page }) => {
  await phone(page, async ({ tap, heading }, access) => {
    access.profile = 'helper';
    await page.reload();
    await tap('Nastavení');
    await tap('Správa');
    await tap('Přečíst hlášení');
    await tap('Zpět');
    access.profile = 'operator';
    await page.reload();
    await heading('Výběr položek');
    await page.goBack();
    await heading('Výběr položek');
    await expect(page.getByLabel('Kód hlášení')).toHaveCount(0);
    expect(access.requests).toEqual([]);
  });
});

test('switching in a second tab locks the first and preserves the new offline profile', async ({ page }) => {
  await phone(page, async ({ tap, sum }, access, server) => {
    await tap(/Ošetření/);
    await sum('800');
    const other = await page.context().newPage();
    try {
      access.profile = 'helper';
      await other.goto(page.url());
      await expect(other.locator('h1')).toHaveText('Výběr položek');
      await expect(page.getByRole('dialog')).toBeVisible();
      await expect(page.locator('main')).toBeHidden();
      await controls(other).tap(/Krém/);
      const reconnect = await disconnect(other, server);
      await other.reload();
      await controls(other).sum('250');
      await reconnect();
      await other.close();
      access.profile = 'operator';
      await tap('Přihlásit znovu');
      await sum('800');
      expect(access.requests).toEqual([]);
    } finally { if (!other.isClosed()) await other.close(); }
  });
});

test('an idle open phone rechecks at expiry and hides the previous screen', async ({ page }) => {
  await page.clock.install({ time: new Date() });
  await phone(page, async ({ tap, sum }, access) => {
    await tap(/Ošetření/);
    await sum('800');
    access.status = 401;
    await page.clock.fastForward(620000);
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('button')).toHaveCount(1);
    await expect(page.locator('main')).toBeHidden();
    await page.clock.setFixedTime(new Date());
    await tap('Přihlásit znovu');
    await sum('800');
    expect(access.requests).toEqual([]);
  });
});

test('settings use Prague time to explain how long offline opening will work', async ({ page }) => {
  await page.clock.install();
  await phone(page, async ({ tap }, access) => {
    await page.clock.setSystemTime(new Date('2026-12-19T22:56:00Z'));
    access.until = Date.parse('2026-12-19T23:06:00Z');
    await page.reload();
    await tap('Nastavení');
    await tap('Správa');
    await expect(page.locator('#offline')).toBeVisible();
    await expect(page.locator('#offline')).toContainText('Bez internetu otevřete Salon zítra do 00:06.');
    await page.evaluate(() => { document.documentElement.style.fontSize = '40px'; });
    await fits(page);
    await page.clock.fastForward(360000);
    await expect(page.locator('#offline')).toContainText('dnes do 00:06.');
  });
});

test('no promise of offline access when the browser cannot remember the verified session', async ({ page }) => {
  await page.addInitScript(() => {
    const put = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === 'salon-trial-offline') throw new DOMException('Full', 'QuotaExceededError');
      put.call(this, key, value);
    };
  });
  await phone(page, async ({ tap, sum }, access, server) => {
    await tap(/Ošetření/);
    await tap('Nastavení');
    await expect(page.locator('#offline')).toContainText('Pro otevření Salonu teď potřebujete připojení.');
    const reconnect = await disconnect(page, server);
    await page.reload();
    await expect(page.getByRole('dialog')).toContainText('Připojte se k internetu.');
    await reconnect();
    await tap('Zkusit znovu');
    await sum('800');
    expect(access.requests).toEqual([]);
  });
});
