import { test, expect } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { disconnect } from '../scripts/interrupt-preview.js';
import { controls, fits, quickRepeat } from './helpers.js';
import { cashierPhone, phone } from './hosted.js';

const confirm = 'Ano, odhlásit se';
const retry = 'Dokončit odhlášení';
const login = 'Přihlásit přes Google';

async function review({ tap, heading }) {
  await tap('Nastavení');
  await tap('Odhlásit se');
  await heading('Odhlásit se?');
}

async function locked(page, action) {
  const dialog = page.getByRole('dialog', { name: 'Zkouška EET' });
  await expect(dialog.getByRole('button', { name: action })).toBeVisible();
  await expect(page.getByRole('button')).toHaveCount(1);
  await expect(page.locator('main')).toBeHidden();
  await expect(page.locator('nav')).toBeHidden();
  await expect(dialog).toContainText(action === login ? 'Odhlášeno.' : 'Salon je zamčený.');
}

test('with local storage blocked the open tabs still lock and retry survives reload', async ({ page }) => {
  await page.context().addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() { throw new DOMException('Unavailable', 'SecurityError'); }
    });
  });
  await phone(page, async (ui, access) => {
    const other = await page.context().newPage();
    try {
      await other.goto(page.url());
      await controls(other).heading('Výběr položek');
      await review(ui);
      access.logoutError = 503;
      await ui.tap(confirm);
      await locked(page, retry);
      await locked(other, retry);
      await page.reload();
      await locked(page, retry);
      delete access.logoutError;
      await ui.tap(retry);
      await locked(page, login);
      await locked(other, login);
      await ui.tap(login);
      await ui.heading('Výběr položek');
      expect([access.signouts, access.signins]).toEqual([2, 1]);
    } finally { await other.close(); }
  });
});

test('a failed save warns before logout and cancelling keeps the unsaved draft', async ({ page }) => {
  await phone(page, async (ui, access) => {
    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) {
        const request = put.apply(this, args);
        this.transaction.abort();
        return request;
      };
    });
    await ui.tap(/Ošetření/);
    await review(ui);
    await expect(page.locator('main')).toContainText('Neuložené změny se ztratí.');
    await ui.tap('Zůstat v Salonu');
    await ui.tap('Zpět k prodeji');
    await ui.sum('800');
    expect(access.signouts).toBe(0);
  });
});

test('an unreadable register still lets the user sign out without touching its contents', async ({ page }) => {
  await phone(page, async (ui, access) => {
    await ui.tap(/Ošetření/);
    await page.addInitScript(() => {
      const get = IDBObjectStore.prototype.get;
      IDBObjectStore.prototype.get = function (...args) {
        const read = get.apply(this, args);
        read.addEventListener('success', () => { if (read.result) read.result.favourites = [990]; });
        return read;
      };
    });
    await page.reload();
    await ui.heading('Cvičení nelze otevřít');
    await ui.tap('Odhlásit se');
    await ui.tap(confirm);
    await locked(page, login);
    expect(access.requests).toEqual([]);
    const clean = await page.context().newPage();
    try {
      await clean.goto(page.url());
      await controls(clean).tap('Přihlásit znovu');
      await controls(clean).sum('800');
    } finally { await clean.close(); }
  });
});

test.describe('simplified checkout', () => {
  test('losing storage while signed in still locks both tabs and preserves the sign-out retry', async ({ page }) => {
    const blockStorage = () => {
      if (sessionStorage.getItem('test-storage-restored')) return;
      Object.defineProperty(window, 'localStorage', {
        get() { throw new DOMException('Unavailable', 'SecurityError'); }
      });
    };
    await cashierPhone(page, async (ui, access) => {
      const other = await page.context().newPage();
      try {
        await other.goto(page.url());
        await controls(other).heading('Výběr položek');
        // Opening the cashier needs storage to check for an interrupted sale.
        await page.context().addInitScript(blockStorage);
        await page.evaluate(blockStorage);
        await other.evaluate(blockStorage);
        await review(ui);
        access.logoutError = 503;
        await ui.tap(confirm);
        await locked(page, retry);
        await locked(other, retry);
        await page.reload();
        await locked(page, retry);
        delete access.logoutError;
        await ui.tap(retry);
        await locked(page, login);
        await locked(other, login);
        await ui.tap(login);
        await expect(page.getByRole('dialog')).toContainText('Pokladna potřebuje kontrolu.');
        await expect(page.locator('main')).toBeHidden();
        await page.evaluate(() => sessionStorage.setItem('test-storage-restored', 'yes'));
        await ui.tap('Zkusit znovu');
        await ui.heading('Výběr položek');
        expect([access.signouts, access.signins]).toEqual([2, 1]);
      } finally { await other.close(); }
    });
  });

  for (const profile of ['operator', 'helper']) {
    test(profile + ' protects an unsaved draft from sign-out', async ({ page }) => {
      await cashierPhone(page, async (ui, access) => {
        access.profile = profile;
        await page.reload();
        await ui.heading('Výběr položek');
        await page.evaluate(() => {
          const put = IDBObjectStore.prototype.put;
          IDBObjectStore.prototype.put = function (...args) {
            const request = put.apply(this, args);
            IDBObjectStore.prototype.put = put;
            this.transaction.abort();
            return request;
          };
        });
        await ui.tap(/Ošetření/);
        if (profile === 'operator') {
          await ui.heading('Nejdřív uložte rozdělaný prodej.');
          await expect(ui.button('Nastavení')).toBeHidden();
          await expect(ui.button('Odhlásit se')).toHaveCount(0);
          await ui.tap('Zkusit uložit');
        } else {
          await review(ui);
          await expect(page.locator('main')).toContainText('Neuložené změny se ztratí.');
          await ui.tap('Zůstat v Salonu');
          await ui.tap('Zpět k prodeji');
        }
        await ui.sum('800');
        expect(access.signouts).toBe(0);
      });
    });

    test(profile + ' keeps an unreadable register intact during recovery', async ({ page }) => {
      await cashierPhone(page, async (ui, access) => {
        access.profile = profile;
        await page.reload();
        await ui.heading('Výběr položek');
        await ui.tap(/Ošetření/);
        await page.addInitScript(() => {
          const get = IDBObjectStore.prototype.get;
          IDBObjectStore.prototype.get = function (...args) {
            const read = get.apply(this, args);
            read.addEventListener('success', () => { if (read.result) read.result.favourites = [990]; });
            return read;
          };
        });
        await page.reload();
        if (profile === 'operator') {
          await expect(page.getByRole('dialog')).toContainText('Uložené prodeje nejdou otevřít.');
          await expect(ui.button('Odhlásit se')).toHaveCount(0);
          expect(access.signouts).toBe(0);
        } else {
          await ui.heading('Cvičení nelze otevřít');
          await ui.tap('Odhlásit se');
          await ui.tap(confirm);
          await locked(page, login);
        }
        expect(access.requests).toEqual([]);
        const clean = await page.context().newPage();
        try {
          await clean.goto(page.url());
          if (profile === 'helper') await controls(clean).tap('Přihlásit znovu');
          await controls(clean).sum('800');
        } finally { await clean.close(); }
      });
    });
  }
});

for (const [mode, openPhone] of [['standard', phone], ['simplified', cashierPhone]]) {
  test.describe(mode, () => {
    const simplified = openPhone === cashierPhone;

    test('sign-out is deliberate, easy to cancel and keeps the receipt and unfinished sale', async ({ page }) => {
      await openPhone(page, async ({ tap, button, sum, heading }, access) => {
        await expect(button('Odhlásit se')).toHaveCount(0);
        await tap(/Ošetření/);
        await tap('Hotově');
        if (simplified) {
          await button(/Převzala/).press('Enter');
          await expect(page.getByText('Prodej uložen', { exact: true })).toBeVisible();
          await expect.poll(() => access.accepted.length).toBe(1);
          await tap('Nový prodej');
          await tap('Nastavení');
          // A draft hides settings on that phone. Another open window can still sign out.
          const other = await page.context().newPage();
          try {
            await other.goto(page.url());
            const draft = controls(other);
            await draft.tap(/Krém/);
            await draft.button('Přidat 1 kus').press('Enter');
            await expect(draft.button('Hotově')).toBeVisible();
            await expect(draft.button('Nastavení')).toBeHidden();
          } finally { await other.close(); }
        } else {
          await tap('Potvrdit prodej');
          await expect(page.getByText('Test EET potvrzen', { exact: true })).toBeVisible();
          await tap('Nový prodej');
          await tap(/Krém/);
          await tap('Nastavení');
        }
        await quickRepeat(page, button('Odhlásit se'));
        await heading('Odhlásit se?');
        await expect(page.locator('main')).toContainText('Cloudflare');
        await expect(page.locator('main')).toContainText('Google');
        expect(access.signouts).toBe(0);
        if (simplified) await button('Zůstat v Salonu').press('Enter');
        else await tap('Zůstat v Salonu');
        await heading('Nastavení');
        await expect(button('Odhlásit se')).toBeFocused();
        expect(access.signouts).toBe(0);
        await button('Odhlásit se').press('Enter');
        await heading('Odhlásit se?');
        await expect(page.locator('h1')).toBeFocused();
        await quickRepeat(page, button(confirm));
        await locked(page, login);
        await page.keyboard.press('Escape');
        await page.goBack();
        await locked(page, login);
        expect(await page.evaluate(() => localStorage.getItem('salon-trial-offline'))).toBeNull();
        expect([access.signouts, access.signins]).toEqual([1, 0]);
        await tap(login);
        await sum('250');
        await tap('Účtenky');
        if (simplified) await expect(page.locator('main .history-item')).toHaveText(/800\s*Kč/);
        else await sum('800');
        expect([access.signouts, access.signins]).toEqual([1, 1]);
        expect(access.accepted.map(row => [row.sequence, row.cents])).toEqual([[1, 80000]]);
      });
    });

    test('an offline logout locks both tabs, survives a restart and pauses the outbox until sign-in', async ({ page }) => {
      await openPhone(page, async (ui, access, server) => {
        const other = await page.context().newPage();
        try {
          await ui.tap(/Ošetření/);
          await other.goto(page.url());
          await controls(other).sum('800');
          const reconnect = await disconnect(page, server);
          await ui.tap('Hotově');
          if (simplified) {
            await ui.button(/Převzala/).press('Enter');
            await expect(page.getByText('Prodej uložen', { exact: true })).toBeVisible();
          } else await ui.tap('Potvrdit prodej');
          await review(ui);
          await ui.tap(confirm);
          await locked(page, retry);
          await locked(other, retry);
          expect((await page.reload()).fromServiceWorker()).toBe(true);
          await locked(page, retry);
          await reconnect();
          await page.reload();
          await locked(page, retry);
          expect(access.requests).toEqual([]);
          await ui.tap(retry);
          await locked(page, login);
          await locked(other, login);
          expect([access.signouts, access.signins]).toEqual([1, 0]);
          expect(access.requests).toEqual([]);
          const resume = await disconnect(page, server);
          await ui.tap(login);
          await expect(page.getByRole('dialog')).toContainText('Připojte se k internetu.');
          await expect(page.locator('main')).toBeHidden();
          expect(access.signins).toBe(0);
          await resume();
          await ui.tap(login);
          if (simplified) {
            await ui.heading('Výběr položek');
            await page.goto(new URL('/?udrzba', page.url()).href);
          } else {
            await ui.tap('Účtenky');
            await ui.tap('Nastavení');
            await ui.tap('Správa');
          }
          await expect(page.getByText('Test EET potvrzen u všech záznamů.')).toBeVisible();
          await ui.tap('Účtenky');
          if (simplified) await expect(page.locator('main .history-item')).toHaveText(/800\s*Kč/);
          else await ui.sum('800');
          expect(access.accepted.map(row => [row.sequence, row.cents])).toEqual([[1, 80000]]);
          await locked(other, login);
        } finally { await other.close(); }
      });
    });

    test('no false success for a failed logout, a still-open session or an inconclusive check', async ({ page }) => {
      await openPhone(page, async (ui, access) => {
        await review(ui);
        access.logoutError = 503;
        await ui.tap(confirm);
        await locked(page, retry);
        delete access.logoutError;
        for (const status of [200, 503]) {
          access.afterLogout = status;
          await ui.tap(retry);
          await locked(page, retry);
        }
        expect([access.signouts, access.signins]).toEqual([3, 0]);
        access.afterLogout = 403;
        await ui.tap(retry);
        await locked(page, login);
        expect(access.signouts).toBe(4);
        await page.reload();
        await expect(ui.button('Přihlásit znovu')).toBeVisible();
        await expect(page.locator('main')).toBeHidden();
      });
    });

    test('a late successful session check cannot restore offline access after logout', async ({ page }) => {
      await openPhone(page, async (ui, access, server) => {
        await review(ui);
        await page.evaluate(() => {
          const send = window.fetch;
          let pause = true;
          window.fetch = async (...args) => {
            if (!pause || args[0] !== './session') return send(...args);
            pause = false;
            const earlier = await send(...args);
            await new Promise(resolve => { window.releaseCheck = resolve; });
            return earlier;
          };
          window.dispatchEvent(new Event('online'));
        });
        await page.waitForFunction(() => !!window.releaseCheck);
        await ui.tap(confirm);
        await locked(page, login);
        await page.evaluate(() => window.releaseCheck());
        const reconnect = await disconnect(page, server);
        await page.reload();
        await expect(page.getByRole('dialog')).toContainText('Připojte se k internetu.');
        await expect(page.locator('main')).toBeHidden();
        await reconnect();
        expect(access.signins).toBe(0);
      });
    });

    test('an overlapping second touch cannot confirm or remove the next keyboard stop', async ({ page }) => {
      await page.clock.install({ time: new Date() });
      await openPhone(page, async (ui, access) => {
        await review(ui);
        const control = ui.button(confirm);
        const box = await control.boundingBox();
        const x = Math.round(box.x + box.width / 2);
        const y = Math.round(box.y + box.height / 2);
        await ui.tap('Zůstat v Salonu');
        await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1000)));
        // Place the initiating touch over the next button on every viewport.
        // Keep the 400 ms guard active even on a slow browser or screen reader.
        await ui.button('Odhlásit se').dispatchEvent('click', { detail: 1, clientX: x, clientY: y });
        await ui.heading('Odhlásit se?');
        await expect(control).toBeDisabled();
        // Assistive activation without touch coordinates still has to
        // respect the disabled state until focus or the timer releases it.
        await control.evaluate(node => node.click());
        await ui.heading('Odhlásit se?');
        expect(access.signouts).toBe(0);
        await page.keyboard.press('Tab');
        await expect(control).toBeFocused();
        await expect(control).toBeInViewport();
        await expect(control).toBeEnabled();
        expect(await control.evaluate((button, [x, y]) =>
          button.contains(document.elementFromPoint(x, y)), [x, y])).toBe(true);
        await page.touchscreen.tap(x, y);
        await ui.heading('Odhlásit se?');
        expect(access.signouts).toBe(0);
        await page.clock.runFor(450);
        await page.clock.resume();
        await expect(control).toBeEnabled();
        await control.press('Enter');
        await locked(page, login);
        expect(access.signouts).toBe(1);
      });
    });

    test('the helper can sign out with large text and keyboard focus stays visible', async ({ page }) => {
      await openPhone(page, async (ui, access) => {
        access.profile = 'helper';
        await page.reload();
        await page.evaluate(() => { document.documentElement.style.fontSize = '40px'; });
        await ui.tap('Nastavení');
        await fits(page);
        await ui.tap('Zpět k prodeji');
        await review(ui);
        await fits(page);
        expect((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id)).toEqual([]);
        await page.keyboard.press('Tab');
        await expect(ui.button(confirm)).toBeFocused();
        await expect(ui.button(confirm)).toBeInViewport();
        await page.keyboard.press('Enter');
        await locked(page, login);
        await expect(ui.button(login)).toBeFocused();
        await expect(ui.button(login)).toBeInViewport();
        const dialog = page.getByRole('dialog');
        expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true);
        expect((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id)).toEqual([]);
      });
    });
  });
}

test('the independent local trial has no Google logout control', async ({ page }) => {
  await phone(page, async ({ tap, button }) => {
    await tap('Nastavení');
    await expect(button('Odhlásit se')).toHaveCount(0);
    await expect(button('Zpět k prodeji')).toBeVisible();
  }, false);
});
