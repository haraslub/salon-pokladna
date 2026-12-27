import { test, expect } from '@playwright/test';
import { cashierPhone, phone } from './hosted.js';
import { abortNextWrite, apply, install, keys, legacy, read } from './cashier-fixtures.js';

const account = '19-123/9999';

async function switchApps(page) {
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

const incidents = page => page.evaluate(async () => {
  const { DB_NAME } = await import('./storage.js');
  return JSON.parse(localStorage.getItem(DB_NAME + ':events') ?? '[]').map(row => row.code);
});

async function setup(page) {
  const ui = keys(page);
  await ui.press(/Ošetření/, 'QR', 'Nastavit účet');
  await ui.fill('Číslo účtu nebo IBAN', account);
  await ui.press('Zkontrolovat účet', 'Účet souhlasí');
  await expect(page.locator('#qr-content canvas')).toBeVisible();
}

test('back, reload and switching apps during QR setup cannot turn a missing code into a payment', async ({ page }) => {
  await cashierPhone(page, async (_, access) => {
    const { press, fill, sum, button } = keys(page);
    await press(/Ošetření/, 'QR');
    await expect(page.getByText('Chybí účet pro QR platby.')).toBeVisible();
    expect((await read(page)).draft.method).toBeNull();
    await press('Zpět');
    await sum('800');
    await expect(button('Ano, odeslala')).toHaveCount(0);
    await press('QR', 'Nastavit účet');
    await fill('Číslo účtu nebo IBAN', account);
    await switchApps(page);
    await expect(page.locator('#account')).toHaveValue(account);
    await press('Zpět');
    await sum('800');
    await press('QR', 'Nastavit účet');
    await page.reload();
    await sum('800');
    await expect(button('Hotově')).toBeVisible();
    await expect(button('Ano, odeslala')).toHaveCount(0);
    expect((await read(page)).draft.method).toBeNull();
    expect(access.requests).toEqual([]);
  });
});

test('a QR that cannot be drawn or encoded keeps the basket unpaid', async ({ page }) => {
  await cashierPhone(page, async (_, access) => {
    const { press, button, sum } = keys(page);
    const large = apply(legacy(), { type: 'custom', name: 'Služba', price: '999999,99' },
      { type: 'quantity', index: 0, qty: 11 });
    await install(page, large);
    await press('QR');
    await expect(page.locator('#alert')).toContainText('Pro QR kód je částka příliš vysoká');
    expect((await read(page)).draft).toEqual(large.draft);
    await press('Zrušit prodej', 'Ano, zrušit prodej');
    await press('Nastavení', 'Pokladna', 'Účet pro QR platby');
    await keys(page).fill('Číslo účtu nebo IBAN', account);
    await press('Zkontrolovat účet', 'Účet souhlasí');
    await page.reload();
    await page.evaluate(() => { HTMLCanvasElement.prototype.getContext = () => null; });
    await press(/Ošetření/, 'QR');
    await expect(page.locator('#alert')).toContainText('QR kód nejde zobrazit');
    expect(await incidents(page)).toContain('qrError');
    await expect(button('Ano, odeslala')).toHaveCount(0);
    expect((await read(page)).draft.method).toBeNull();
    await page.reload();
    await sum('800');
    await expect(button('Hotově')).toBeVisible();
    expect(access.requests).toEqual([]);
  });
});

for (const messaging of [true, false]) {
  test('a stale QR preview locks before confirmation ' + (messaging ? 'with' : 'without') +
    ' tab messages', async ({ page, context }) => {
    if (!messaging) await context.addInitScript(() => { window.BroadcastChannel = undefined; });
    await cashierPhone(page, async (_, access) => {
      await setup(page);
      const other = await context.newPage();
      try {
        await other.goto(page.url());
        await keys(other).press('Ještě neodeslala', 'Upravit', 'Více', 'Uložit 2 kusy');
        await keys(other).sum('1 600');
        const { press, button, sum } = keys(page);
        // A periodic check can withdraw Back between two browser calls.
        // Attempt it in one task, then require the lock in either order.
        if (!messaging) await button('Zpět').evaluateAll(nodes => nodes[0]?.click());
        await expect(button('Načíst poslední stav')).toBeVisible();
        await expect(page.locator('canvas, main button, nav button')).toHaveCount(0);
        await expect(button('Ano, odeslala')).toHaveCount(0);
        await press('Načíst poslední stav');
        await sum('1 600');
        expect((await read(page)).draft.method).toBeNull();
        expect(access.requests).toEqual([]);
      } finally { await other.close(); }
    });
  });
}

test('a second tap landing on a just-rendered cash confirmation is blocked even after a slow write', async ({ page }) => {
  await cashierPhone(page, async (_, access) => {
    const { press, button } = keys(page);
    await press(/Ošetření/);
    // Let the real write commit, but delay the browser's completion
    // notification. This also covers a client without Web Locks.
    await page.evaluate(async () => {
      const prototype = IDBTransaction.prototype;
      const completed = Object.getOwnPropertyDescriptor(prototype, 'oncomplete');
      Object.defineProperty(prototype, 'oncomplete', {
        ...completed,
        set(callback) {
          if (this.mode !== 'readwrite') return completed.set.call(this, callback);
          Object.defineProperty(prototype, 'oncomplete', completed);
          completed.set.call(this, event => setTimeout(() => callback.call(this, event), 600));
        }
      });
    });
    const text = 'Převzala jsem 800 Kč';
    await button('Hotově').evaluate((cash, label) => {
      // Model scroll and keyboard layouts where both buttons occupy the
      // same spot. Use the same coordinates for both clicks.
      const place = { position: 'fixed', top: '35%', left: '10%', width: '80%', height: '6rem' };
      Object.assign(cash.style, place);
      const { x, y, width, height } = cash.getBoundingClientRect();
      const options = { detail: 1, bubbles: true, cancelable: true, clientX: x + width / 2, clientY: y + height / 2 };
      const start = performance.now();
      const observer = new MutationObserver(() => {
        const confirm = [...document.querySelectorAll('main button')].find(el =>
          el.textContent.replace(/\s+/g, ' ').trim() === label);
        if (!confirm) return;
        observer.disconnect();
        Object.assign(confirm.style, place);
        const rect = confirm.getBoundingClientRect();
        window.elapsed = performance.now() - start;
        window.overlap = options.clientX > rect.left && options.clientX < rect.right &&
          options.clientY > rect.top && options.clientY < rect.bottom;
        confirm.dispatchEvent(new MouseEvent('click', options));
        confirm.removeAttribute('style');
      });
      observer.observe(document.querySelector('main'), { childList: true });
      cash.dispatchEvent(new MouseEvent('click', options));
    }, text);
    await page.waitForFunction(() => window.overlap !== undefined);
    expect(await page.evaluate(() => window.elapsed)).toBeGreaterThan(500);
    expect(await page.evaluate(() => window.overlap)).toBe(true);
    await expect(page.locator('main')).not.toHaveAttribute('aria-busy', 'true');
    await expect(button(text)).toBeVisible();
    expect((await read(page)).entries).toEqual([]);
    expect(access.requests).toEqual([]);
    expect(await incidents(page)).toContain('blocked');
    await press(text);
    await expect.poll(() => access.accepted.length).toBe(1);
  });
});

test('a two-item catalogue can shrink to just the custom amount and grow again', async ({ page }) => {
  await cashierPhone(page, async (_, access) => {
    const { press, button, fill } = keys(page);
    await install(page, { ...legacy(), items: legacy().items.slice(0, 2), favourites: [2] });
    await press('Nastavení', 'Ceník');
    for (const name of [/Ošetření.*Upravit/, /Obočí.*Upravit/]) {
      await press(name, 'Smazat z ceníku', 'Ano, smazat');
      await expect(button(name)).toHaveCount(0);
    }
    await page.reload();
    await expect(page.locator('.tiles button')).toHaveCount(1);
    await expect(button('Jiná částka')).toBeVisible();
    await press('Nastavení', 'Ceník', 'Přidat službu');
    await fill('Název', 'Nová služba');
    await fill('Cena v Kč', '255');
    await press('Uložit');
    await page.reload();
    await expect(button(/Nová služba/)).toBeVisible();
    await expect(button('Jiná částka')).toBeVisible();
    expect(access.requests).toEqual([]);
  });
});

test('Back during an unsaved QR selection keeps the original preview as the retry target', async ({ page }) => {
  await cashierPhone(page, async (_, access) => {
    const { press, button, heading } = keys(page);
    await setup(page);
    await press('Zpět', 'Upravit prodej');
    await press('Přidat další položku', 'Zpět k prodeji');
    await abortNextWrite(page);
    await press('QR');
    await heading('Nejdřív uložte rozdělaný prodej.');
    await expect(page.locator('canvas')).toHaveCount(0);
    expect((await read(page)).draft.method).toBeNull();
    await page.goBack();
    await press('Zkusit uložit');
    await expect(page.locator('#qr-content canvas')).toBeVisible();
    await expect(button('Ano, odeslala')).toHaveCount(0);
    expect(await incidents(page)).not.toContain('resume');
    expect((await read(page)).draft.method).toBe('qr');
    expect(access.requests).toEqual([]);
  });
});

test('app switching keeps a paused payment and help in place, but withdraws an active QR', async ({ page }) => {
  await cashierPhone(page, async (_, access) => {
    const { press, heading, button } = keys(page);
    await setup(page);
    await switchApps(page);
    await heading('Rozdělaný prodej');
    await expect(page.locator('canvas')).toHaveCount(0);
    await switchApps(page);
    expect((await incidents(page)).filter(code => code === 'resume')).toHaveLength(1);
    await press('Nevím · pozastavit');
    await switchApps(page);
    await heading('Prodej pozastaven');
    await press('Zavolat pro pomoc');
    const before = await page.evaluate(() => history.state.route);
    expect(before.page).toBe('help');
    await switchApps(page);
    expect(await page.evaluate(() => history.state.route)).toEqual(before);
    await expect(button('Zpět k prodeji')).toBeVisible();
    expect((await incidents(page)).filter(code => ['resume', 'pause'].includes(code))).toEqual(['resume', 'pause']);
    await press('Zpět k prodeji', 'Ano, odeslala');
    await heading('Zkontrolujte prodej');
    const confirmedAt = await incidents(page);
    await switchApps(page);
    await heading('Zkontrolujte prodej');
    await expect(button('Uložit bez další platby')).toBeVisible();
    expect(await incidents(page)).toEqual(confirmedAt);
    expect((await read(page)).entries).toEqual([]);
    expect(access.requests).toEqual([]);
  });
});

test('backgrounding a locked confirmation cannot restart the payment question', async ({ page }) => {
  await cashierPhone(page, async (_, access) => {
    await keys(page).press(/Ošetření/, 'Hotově');
    const route = await page.evaluate(async () => {
      const { trial } = await import('./mode.js');
      trial.session.lock();
      return history.state.route;
    });
    await switchApps(page);
    await expect(page.locator('dialog')).toBeVisible();
    expect(await page.evaluate(() => history.state.route)).toEqual(route);
    expect(await incidents(page)).not.toContain('resume');
    expect(access.requests).toEqual([]);
  });
});

for (const back of [true, false]) {
  test((back ? 'Back' : 'Switching apps') + ' before a prepared QR appears leaves the basket unpaid', async ({ page }) => {
    await cashierPhone(page, async (_, access) => {
      const { press, sum, button } = keys(page);
      await setup(page);
      await press('Zpět', 'Upravit prodej', 'Přidat další položku', 'Zpět k prodeji');
      await page.evaluate(async () => {
        const { trial } = await import('./mode.js');
        const prepare = trial.prepareQr;
        trial.prepareQr = state => {
          const ready = prepare(state);
          // Simulate another window removing the account after validation
          // and before the committed method can be rendered.
          localStorage.removeItem('salon-' + trial.session.profile + '-qr-v1');
          return ready;
        };
      });
      await press('QR');
      await expect(page.getByText('Účet se změnil. Zkontrolujte prodej.')).toBeVisible();
      await expect(page.locator('canvas')).toHaveCount(0);
      if (back) await page.goBack();
      else await switchApps(page);
      await expect(button('Hotově')).toBeVisible();
      await sum('800');
      await expect(button('Ano, odeslala')).toHaveCount(0);
      const state = await read(page);
      expect(state.draft.method).toBeNull();
      expect(state.entries).toEqual([]);
      expect(await incidents(page)).not.toContain('resume');
      expect(access.requests).toEqual([]);
    });
  });
}

async function holdNextRead(page) {
  await page.evaluate(() => {
    const proto = IDBTransaction.prototype;
    const complete = Object.getOwnPropertyDescriptor(proto, 'oncomplete');
    Object.defineProperty(proto, 'oncomplete', {
      ...complete,
      set(callback) {
        if (this.mode !== 'readonly') return complete.set.call(this, callback);
        Object.defineProperty(proto, 'oncomplete', complete);
        complete.set.call(this, event => {
          window.finishRead = () => callback.call(this, event);
        });
      }
    });
  });
}

for (const [layout, open] of [['simplified', cashierPhone], ['standard', phone]]) {
  test(layout + ' announces the payment total only once the current review is visible', async ({ page }) => {
    await open(page, async (_, access) => {
      const { press, button } = keys(page);
      const announcement = page.locator('#announcement');
      await press(/Ošetření/);
      await expect(announcement).toHaveText('Celkem 800 Kč');
      await holdNextRead(page);
      await press('Hotově');
      await page.waitForFunction(() => !!window.finishRead);
      await expect(button('Upravit prodej')).toHaveCount(0);
      const waiting = await announcement.textContent();
      await page.evaluate(() => window.finishRead());
      await expect(button('Upravit prodej')).toBeVisible();
      await expect(announcement).toHaveText('Celkem 800 Kč');
      expect(waiting).toBe('');
      // This is a one-screen announcement. History must not replay it.
      expect(await page.evaluate(() => history.state.route.message)).toBeUndefined();
      await press('Upravit prodej');
      await expect(button('Hotově')).toBeVisible();
      expect(access.requests).toEqual([]);
    });
  });
}

test('in-app Back cancels a pending QR read before it can flash a code or ask for payment', async ({ page }) => {
  await cashierPhone(page, async (_, access) => {
    const { button, press, sum } = keys(page);
    await setup(page);
    await press('Zpět', 'Upravit prodej');
    await holdNextRead(page);
    await page.evaluate(() => {
      window.drewCode = false;
      window.falseConflict = false;
      new MutationObserver(() => {
        if (document.querySelector('#qr-content canvas')) window.drewCode = true;
        if (document.querySelector('main').textContent.includes('Prodej se změnil')) window.falseConflict = true;
      }).observe(document.querySelector('main'), { childList: true, subtree: true });
    });
    await press('QR');
    await page.waitForFunction(() => !!window.finishRead);
    await expect(page.locator('canvas')).toHaveCount(0);
    // Finish the read just after Back was pressed. The earlier draw
    // must not win while the navigation handler is waiting for storage.
    await button('Zpět').evaluate(node => {
      node.addEventListener('click', () => window.finishRead(), { once: true });
      node.click();
    });
    await expect(button('Hotově')).toBeVisible();
    await sum('800');
    expect(await page.evaluate(() => window.drewCode)).toBe(false);
    expect(await page.evaluate(() => window.falseConflict)).toBe(false);
    expect((await read(page)).draft.method).toBeNull();
    expect(access.requests).toEqual([]);
  });
});

for (const [layout, open] of [['simplified', cashierPhone], ['standard', phone]]) {
  test(layout + ' verifies the QR amount before showing it and guards Back in its final position', async ({ page }) => {
    await open(page, async (_, access) => {
      const { press, button } = keys(page);
      // Keep the entire code visible at all three widths. Use a point
      // near the edge of Back, far from the centre of this wide button.
      await page.setViewportSize({ width: page.viewportSize().width, height: 1100 });
      await setup(page);
      await page.evaluate(() => document.fonts.ready);
      const rect = await button('Zpět').boundingBox();
      const point = { clientX: rect.x + rect.width - 22, clientY: rect.y + rect.height / 2 };
      await press('Zpět', 'Upravit prodej');
      await holdNextRead(page);
      await button('QR').dispatchEvent('click', { ...point, detail: 1 });
      await page.waitForFunction(() => !!window.finishRead);
      const waiting = await page.evaluate(() => ({
        heading: document.querySelector('main h1')?.textContent ?? '',
        live: document.querySelector('#announcement').textContent,
        code: !!document.querySelector('canvas')
      }));
      // A late draw must protect the button at its final location,
      // including when the storage delay exceeds the initial tap guard.
      await page.waitForTimeout(550);
      const repeated = await page.evaluate(point => new Promise(resolve => {
        const observer = new MutationObserver(() => {
          if (!document.querySelector('#qr-content canvas')) return;
          observer.disconnect();
          queueMicrotask(() => {
            const target = document.elementFromPoint(point.clientX, point.clientY)?.closest('button');
            const attempt = x => target && !target.dispatchEvent(new MouseEvent('click',
              { ...point, clientX: x, detail: 1, bubbles: true, cancelable: true }));
            resolve({ label: target?.textContent, disabled: target?.getAttribute('aria-disabled'),
              otherEdge: attempt(point.clientX - 100), blocked: attempt(point.clientX) });
          });
        });
        observer.observe(document.querySelector('main'), { childList: true, subtree: true });
        window.finishRead();
      }), point);
      expect(waiting).toEqual({ heading: '', live: '', code: false });
      expect(repeated).toEqual({ label: 'Zpět', disabled: 'true', blocked: true, otherEdge: true });
      await expect(page.locator('#announcement')).toHaveText('Celkem 800 Kč');
      await expect(page.locator('#qr-content canvas')).toBeVisible();
      await expect(button('Zpět')).toBeEnabled();
      await press('Zpět');
      await expect(button('Upravit prodej')).toBeVisible();
      expect(access.requests).toEqual([]);
    });
  });
}

test('browser Back never focuses an obsolete QR total after the other window changes the basket', async ({ page, context }) => {
  await phone(page, async (_, access) => {
    const { press, button, sum } = keys(page);
    await setup(page);
    await press('Účtenky');
    await expect(page.locator('canvas')).toHaveCount(0);
    const other = await context.newPage();
    try {
      await other.goto(page.url());
      await keys(other).press('Upravit prodej', 'Upravit', 'Více · Ošetření');
      await keys(other).sum('1 600');
    } finally { await other.close(); }
    await page.bringToFront();
    await holdNextRead(page);
    await page.evaluate(() => {
      // Focus can reach a heading faster than an assertion polling the DOM.
      window.staleAmount = false;
      const inspect = () => {
        if (document.querySelector('canvas') ||
            document.querySelector('main h1')?.textContent.includes('800') ||
            document.querySelector('#announcement').textContent.includes('800')) window.staleAmount = true;
      };
      new MutationObserver(inspect).observe(document.body, { childList: true, subtree: true });
      document.addEventListener('focusin', inspect);
    });
    await page.goBack();
    await page.waitForFunction(() => !!window.finishRead);
    await page.evaluate(() => window.finishRead());
    await expect(button('Načíst poslední stav')).toBeVisible();
    await expect(page.locator('canvas, main button, nav button')).toHaveCount(0);
    expect(await page.evaluate(() => window.staleAmount)).toBe(false);
    await press('Načíst poslední stav');
    await sum('1 600');
    expect((await read(page)).entries).toEqual([]);
    expect(access.requests).toEqual([]);
  });
});
