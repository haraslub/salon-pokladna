import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { cashierPhone, phone } from './hosted.js';
import { fits } from './helpers.js';
import { abortNextWrite, apply, check, install, keys, legacy, read, sale } from './cashier-fixtures.js';

for (const locks of [true, false]) {
  test('a failed write racing a second confirmation survives restart ' + (locks ? 'with' : 'without') +
    ' Web Locks', async ({ context, page }) => {
    if (!locks) await context.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }));
    await cashierPhone(page, async (_, access, server, switchLayout) => {
      const first = keys(page);
      await first.press(/Ošetření/, 'Hotově');
      const other = await context.newPage();
      try {
        await other.goto(page.url());
        const second = keys(other);
        await second.press('Ano, peníze mám');
        await abortNextWrite(page);
        // Pause after the first transaction aborts, before its recovery
        // marker exists. A second window still has the original request.
        await page.evaluate(async () => {
          const { trial } = await import('./mode.js');
          const keep = trial.failed.keep;
          trial.failed.keep = async (...args) => {
            window.failedAt = args[1].next.entries[0].createdAt;
            await new Promise(resolve => { window.release = resolve; });
            return keep(...args);
          };
        });
        await first.button(/Převzala jsem/).press('Enter');
        await page.waitForFunction(() => !!window.release);
        await second.button('Uložit bez další platby').press('Enter');
        if (locks) await expect(other.locator('main')).toHaveAttribute('aria-busy', 'true');
        else await expect(second.button('Načíst poslední stav')).toBeVisible();
        const failedAt = await page.evaluate(() => { window.release(); return window.failedAt; });
        await expect(first.button('Zkusit uložit')).toBeVisible();
        await expect(other.locator('main')).not.toHaveAttribute('aria-busy', 'true');
        expect((await read(page)).entries).toEqual([]);
        expect(access.requests).toEqual([]);
        await other.close();
        await page.reload();
        await first.press('Zkusit uložit');
        await expect.poll(() => access.accepted.length).toBe(1);
        expect(access.accepted[0].at).toBe(failedAt);
        await page.reload();
        await first.heading('Výběr položek');
        const reopened = await switchLayout(false);
        await keys(reopened).heading('Výběr položek');
        const current = await read(reopened);
        expect(current.entries).toHaveLength(1);
        expect(current.entries[0]).toMatchObject({ method: 'cash', savedAt: access.accepted[0].at });
        expect(current.draft.lines).toEqual([]);
        expect(access.accepted[0]).toMatchObject({ cents: 80000, sequence: 1 });
        expect(access.requests).toEqual(['/api/report']);
      } finally { if (!other.isClosed()) await other.close(); }
    });
  });
}

function restrictStorage() {
  Object.defineProperty(window, 'localStorage', {
    get() { throw new DOMException('Unavailable', 'SecurityError'); }
  });
}

test('online standard register can retry, reopen and restore a verified copy with only IndexedDB', async ({
  page, context, browser
}) => {
  await context.addInitScript(restrictStorage);
  await phone(page, async (_, access) => {
    const ui = keys(page);
    await ui.press(/Ošetření/, 'Hotově');
    await abortNextWrite(page);
    await ui.press('Potvrdit prodej');
    await expect(ui.button('Zkusit uložit')).toBeVisible();
    await page.reload();
    await expect(ui.button('Potvrdit prodej')).toHaveCount(0);
    await ui.press('Zkusit uložit');
    await expect(page.getByText('Test EET potvrzen', { exact: true })).toBeVisible();
    await expect(ui.button('Nastavení')).toBeEnabled();
    const saved = await read(page);
    expect(saved.entries).toHaveLength(1);
    for (let i = 0; i < 2; i++) {
      await page.reload();
      await ui.heading('Výběr položek');
      await ui.press('Nastavení', 'Správa', 'Záloha a obnova');
      await expect(ui.button('Stáhnout zálohu')).toBeEnabled();
    }
    const download = page.waitForEvent('download');
    await ui.press('Stáhnout zálohu');
    const buffer = await readFile(await (await download).path());
    expect(JSON.parse(buffer).state.checked).toBeUndefined();
    expect(access.requests).toEqual(['/api/report']);
    const replacement = await browser.newPage({ viewport: page.viewportSize(), hasTouch: true, isMobile: true });
    try {
      await replacement.addInitScript(restrictStorage);
      await replacement.goto(page.url());
      const target = keys(replacement);
      await target.press('Nastavení', 'Správa', 'Záloha a obnova');
      await replacement.locator('input[type=file]').setInputFiles({ name: 'copy.json', mimeType: 'application/json', buffer });
      await target.press('Obnovit ze zálohy');
      await target.heading('Záloha obnovena');
      await replacement.reload();
      await target.heading('Výběr položek');
      expect((await read(replacement)).entries).toEqual(saved.entries);
      expect(access.requests).toEqual(['/api/report', '/api/restore-check']);
    } finally { await replacement.close(); }
  });
});

test('a failed edit can be abandoned without locking checkout or backup', async ({ page }) => {
  await cashierPhone(page, async (_, access) => {
    const { press, fill, button, heading } = keys(page);
    await press('Nastavení', 'Ceník', 'Přidat produkt');
    await fill('Název', 'Novinka');
    await fill('Cena v Kč', '25');
    await abortNextWrite(page);
    await press('Uložit');
    await expect(page.locator('#storage')).toContainText('Neuloženo');
    await expect(page.locator('#price')).toHaveValue('25');
    await press('Zrušit změny', 'Zpět na nastavení', 'Prodej');
    await heading('Výběr položek');
    await expect(page.locator('#storage')).toBeEmpty();
    await expect(button('Účtenky')).toBeVisible();
    await expect(button('Pomoc')).toBeVisible();
    await press('Nastavení', 'Pokladna', 'Záloha a obnova');
    const download = page.waitForEvent('download');
    await press('Stáhnout zálohu');
    const data = JSON.parse(await readFile(await (await download).path(), 'utf8'));
    expect(data.state.items).toEqual(legacy().items);
    expect(access.requests).toEqual([]);
  });
});

for (const [label, open] of [['simplified', cashierPhone], ['standard', phone]]) {
  test(label + ' stale draft retry withdraws all actions and reloads the winning basket', async ({ page, context }) => {
    await open(page, async (_, access) => {
      const { press, button, sum } = keys(page);
      const other = await context.newPage();
      try {
        await other.goto(page.url());
        await abortNextWrite(page);
        await press(/Ošetření/);
        await expect(button('Zkusit uložit')).toBeVisible();
        await keys(other).press(/Obočí/);
        await press('Zkusit uložit');
        await expect(button('Načíst poslední stav')).toBeVisible();
        await expect(page.locator('main button, nav button')).toHaveCount(0);
        await expect(page.locator('header button')).toBeDisabled();
        if (label === 'simplified') {
          const last = await page.evaluate(async () => {
            const { DB_NAME } = await import('./storage.js');
            return JSON.parse(localStorage.getItem(DB_NAME + ':events') ?? '[]').at(-1)?.code;
          });
          expect(last).toBe('conflict');
        }
        await press('Načíst poslední stav');
        await sum('150');
        expect((await read(page)).draft.lines.map(l => l.itemId)).toEqual([2]);
        expect(access.requests).toEqual([]);
      } finally { await other.close(); }
    });
  });
}

test('verified history does not generate new QR or reconciliation incidents', async ({ page, browser }) => {
  await cashierPhone(page, async (_, access) => {
    const existing = apply(legacy(), ...sale('qr', 1), ...sale('qr', 2), check(1, 'matched'), check(2, 'none'));
    await install(page, existing);
    for (const entry of existing.entries) await access.seed({
      register: existing.register, sequence: entry.id, at: entry.createdAt, cents: entry.lines[0].price,
      kind: entry.type, parent: null
    });
    const ui = keys(page);
    await ui.press('Nastavení', 'Pokladna', 'Záloha a obnova');
    const download = page.waitForEvent('download');
    await ui.press('Stáhnout zálohu');
    const buffer = await readFile(await (await download).path());
    const replacement = await browser.newPage({ viewport: page.viewportSize(), hasTouch: true, isMobile: true });
    try {
      await replacement.goto(page.url());
      const log = p => p.evaluate(async () => {
        const { DB_NAME } = await import('./storage.js');
        return JSON.parse(localStorage.getItem(DB_NAME + ':events') ?? '[]').map(row => row.code);
      });
      const target = keys(replacement);
      await target.press('Nastavení', 'Pokladna', 'Záloha a obnova');
      await replacement.locator('input[type=file]').setInputFiles({ name: 'copy.json', mimeType: 'application/json', buffer });
      await target.press('Obnovit ze zálohy');
      await target.heading('Záloha obnovena');
      expect((await read(replacement)).paymentChecks).toEqual(existing.paymentChecks);
      expect((await log(replacement)).filter(code => ['qr', 'verified', 'absent'].includes(code))).toEqual([]);
      await replacement.reload();
      await target.press('Nastavení', 'Přehledy', 'Zkontrolované převody', /Č\. 1/, 'Vrátit ke kontrole');
      expect(await log(replacement)).toContain('reopened');
      expect(access.requests).toEqual(['/api/restore-check']);
    } finally { await replacement.close(); }
  });
});

async function changingStorage(page) {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('test-restrict')) {
      Object.defineProperty(window, 'localStorage', {
        get() { throw new DOMException('Unavailable', 'SecurityError'); }
      });
    }
  });
  return async restricted => {
    await page.evaluate(value => {
      if (value) sessionStorage.setItem('test-restrict', 'yes');
      else sessionStorage.removeItem('test-restrict');
    }, restricted);
    await page.reload();
  };
}

async function fillDatabase(page) {
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      this.transaction.abort();
      return request;
    };
  });
}

test('permission loss keeps existing receipts readable without opening payment or recovery actions', async ({ page }) => {
  const changeStorage = await changingStorage(page);
  await phone(page, async (_, access) => {
    const { press, button, heading, sum } = keys(page);
    await press(/Ošetření/, 'Hotově', 'Potvrdit prodej');
    await expect(page.getByText('Test EET potvrzen', { exact: true })).toBeVisible();
    const before = await read(page);
    await changeStorage(true);
    await heading('Účtenky');
    await expect(page.locator('#storage')).toContainText('Jen uložené účtenky');
    await expect(button('Nastavení')).toHaveCount(0);
    await expect(button('Prodej')).toHaveCount(0);
    await fits(page);
    await press(/Prodej č\. 1/);
    await heading('Účtenka č. 1');
    await sum('800');
    await expect(page.locator('main button')).toHaveText(['Zpět na účtenky']);
    await fits(page);
    await page.evaluate(() => dispatchEvent(new PopStateEvent('popstate', {
      state: { profile: 'operator', revision: history.state?.revision, route: { page: 'sale' } }
    })));
    await heading('Účtenka č. 1');
    await press('Zpět na účtenky', 'Odhlásit se', 'Zůstat v Salonu');
    await heading('Účtenky');
    expect(await read(page)).toEqual(before);
    expect(access.requests).toEqual(['/api/report']);
    await changeStorage(false);
    await heading('Výběr položek');
    await press('Účtenky', /Prodej č\. 1/);
    await expect(button('Další')).toBeVisible();
    expect(await read(page)).toEqual(before);
    expect(access.requests).toEqual(['/api/report']);
  });
});

test('restoring Web Storage re-enables fallback even if both database writes then fail', async ({ page }) => {
  const changeStorage = await changingStorage(page);
  await phone(page, async (_, access) => {
    const { press, button, heading } = keys(page);
    await changeStorage(true);
    await press(/Ošetření/, 'Hotově');
    await changeStorage(false);
    await expect(button('Potvrdit prodej')).toBeVisible();
    await fillDatabase(page);
    await press('Potvrdit prodej');
    await expect(button('Zkusit uložit')).toBeVisible();
    const marker = await page.evaluate(async () => {
      const { trial } = await import('./mode.js');
      return JSON.parse(localStorage.getItem(trial.failed.key));
    });
    expect(marker?.detail.action.type).toBe('confirm');
    await page.reload();
    await expect(button('Zkusit uložit')).toBeVisible();
    await expect(button('Potvrdit prodej')).toHaveCount(0);
    await press('Zkusit uložit');
    await expect(page.getByText('Test EET potvrzen', { exact: true })).toBeVisible();
    await page.reload();
    await heading('Výběr položek');
    expect((await read(page)).entries.map(row => row.createdAt)).toEqual([marker.detail.at]);
    expect(access.accepted.map(row => row.at)).toEqual([marker.detail.at]);
  });
});

test('an inaccessible legacy retry cannot be confirmed a second time at a new timestamp', async ({ page }) => {
  const changeStorage = await changingStorage(page);
  await phone(page, async (_, access) => {
    const { press, button, heading } = keys(page);
    await press(/Ošetření/, 'Hotově');
    // Simulate an older local-only retry by filling the database for
    // both writes. Leave the secondary store readable until restart.
    await fillDatabase(page);
    await press('Potvrdit prodej');
    await expect(button('Zkusit uložit')).toBeVisible();
    const at = await page.evaluate(async () => {
      const { trial } = await import('./mode.js');
      return JSON.parse(localStorage.getItem(trial.failed.key)).detail.at;
    });
    await changeStorage(true);
    await expect(page.locator('dialog #auth-info')).toContainText('Pokladna potřebuje kontrolu');
    await expect(button(/Potvrdit prodej|Ukázat QR/)).toHaveCount(0);
    expect(access.requests).toEqual([]);
    await changeStorage(false);
    await press('Zkusit uložit');
    await expect(page.getByText('Test EET potvrzen', { exact: true })).toBeVisible();
    await page.reload();
    await heading('Výběr položek');
    expect((await read(page)).entries.map(row => row.createdAt)).toEqual([at]);
    expect(access.accepted.map(row => row.at)).toEqual([at]);
  });
});

test('older local evidence is reconciled independently of a later database-only retry', async ({ page }) => {
  const changeStorage = await changingStorage(page);
  await phone(page, async (_, access) => {
    const { press, heading, button } = keys(page);
    await press(/Ošetření/, 'Hotově');
    await abortNextWrite(page);
    await press('Potvrdit prodej');
    await expect(button('Zkusit uložit')).toBeVisible();
    await changeStorage(true);
    await press('Zkusit uložit');
    await expect(page.getByText('Test EET potvrzen', { exact: true })).toBeVisible();
    await press('Nový prodej', /Obočí/, 'Hotově');
    await page.reload();
    await expect(button('Potvrdit prodej')).toBeVisible();
    await abortNextWrite(page);
    await press('Potvrdit prodej');
    await expect(button('Zkusit uložit')).toBeVisible();
    await changeStorage(false);
    await expect(button('Zkusit uložit')).toBeVisible();
    await expect(button('Potvrdit prodej')).toHaveCount(0);
    expect((await read(page)).entries).toHaveLength(1);
    await press('Zkusit uložit');
    await expect(page.getByText('Test EET potvrzen', { exact: true })).toBeVisible();
    await page.reload();
    await heading('Výběr položek');
    const saved = await read(page);
    expect(saved.entries.map(entry => entry.id)).toEqual([1, 2]);
    expect(access.accepted.map(tx => [tx.sequence, tx.at, tx.cents])).toEqual([
      [1, saved.entries[0].createdAt, 80000], [2, saved.entries[1].createdAt, 15000]
    ]);
  });
});

for (const messaging of [true, false]) {
  test('a database-only retry withdraws the other payment code and prevents an obsolete backup ' +
    (messaging ? 'with' : 'without') + ' tab messages', async ({ page, context }) => {
    if (!messaging) await context.addInitScript(() => { window.BroadcastChannel = undefined; });
    await phone(page, async (_, access) => {
      const { press, fill, button } = keys(page);
      await press(/Ošetření/, 'QR', 'Nastavit účet');
      await fill('Číslo účtu nebo IBAN', '19-123/9999');
      await press('Zkontrolovat účet', 'Účet souhlasí');
      await expect(page.locator('canvas')).toBeVisible();
      await press('Zpět');
      const qr = await context.newPage();
      const backup = await context.newPage();
      let downloads = 0;
      try {
        await qr.goto(page.url());
        await keys(qr).press('Ukázat QR kód');
        await expect(qr.locator('canvas')).toBeVisible();
        await backup.goto(page.url());
        backup.on('download', () => downloads++);
        const copy = keys(backup);
        // The header exists before the interrupted payment has been
        // verified. A keyboard press on a disabled button does nothing.
        await expect(copy.button('Nastavení')).toBeEnabled();
        await copy.press('Nastavení', 'Správa', 'Záloha a obnova');
        await page.evaluate(() => {
          const set = Storage.prototype.setItem;
          Storage.prototype.setItem = function (key, value) {
            if (key.endsWith(':unsaved')) throw new DOMException('Full', 'QuotaExceededError');
            return set.call(this, key, value);
          };
        });
        await abortNextWrite(page);
        await press('Potvrdit prodej');
        await expect(button('Zkusit uložit')).toBeVisible();
        expect(await page.evaluate(() => Object.keys(localStorage).some(k => k.endsWith(':unsaved')))).toBe(false);
        await qr.bringToFront();
        await expect(qr.locator('canvas')).toHaveCount(0);
        await expect(keys(qr).button('Načíst poslední stav')).toBeVisible();
        await copy.press('Stáhnout zálohu');
        await expect(backup.getByText(/Záznamy se změnily/)).toBeVisible();
        expect(downloads).toBe(0);
        expect(access.requests).toEqual([]);
        await qr.reload();
        await expect(keys(qr).button('Zkusit uložit')).toBeVisible();
        await expect(qr.locator('canvas')).toHaveCount(0);
        await keys(qr).press('Zkusit uložit');
        await expect(qr.getByText('Test EET potvrzen', { exact: true })).toBeVisible();
        await press('Zkusit uložit');
        await expect(button('Načíst poslední stav')).toBeVisible();
        expect((await read(page)).entries).toHaveLength(1);
        expect(access.requests).toEqual(['/api/report']);
      } finally {
        await qr.close();
        await backup.close();
      }
    });
  });
}

for (const [label, open] of [['simplified', cashierPhone], ['standard', phone]]) {
  test(label + ' Back cannot reopen a deleted line while a basket write is unsaved', async ({ page }) => {
    await open(page, async (_, access) => {
      const { press, sum } = keys(page);
      const simple = label === 'simplified';
      await press(/Ošetření/, 'Přidat další položku', /Obočí/);
      await press(simple ? 'Upravit' : 'Sleva', /Obočí/);
      const old = await page.evaluate(() => history.state);
      expect(old.route.index).toBe(1);
      if (!simple) await press('Zpět k prodeji', 'Upravit');
      await abortNextWrite(page);
      await press(simple ? 'Odebrat položku' : 'Odebrat · Obočí');
      await expect(keys(page).button('Zkusit uložit')).toBeVisible();
      await page.evaluate(state => dispatchEvent(new PopStateEvent('popstate', { state })), old);
      await press('Zkusit uložit');
      // The total already reflects the unsaved edit. Wait for the retry to commit.
      await expect(page.locator('#announcement')).toHaveText('Rozdělaný prodej je uložený.');
      await sum('800');
      expect((await read(page)).draft.lines.map(line => line.itemId)).toEqual([1]);
      await page.reload();
      await sum('800');
      expect(access.requests).toEqual([]);
    });
  });
}

test('a lost report reply replays the original request but delivers only once', async ({ page }) => {
  await cashierPhone(page, async (_, access) => {
    const reply = Promise.withResolvers();
    access.holdReply = reply.promise;
    let before;
    try {
      await keys(page).press(/Ošetření/, 'Hotově', /Převzala jsem/);
      await expect.poll(() => access.accepted.length).toBe(1);
      before = await read(page);
      expect(before.entries).toHaveLength(1);
      // Navigate away *after* the journal commit but *before* the first
      // page can see it. Only the next page can receive a response.
      access.holdReply = null;
      await page.goto(new URL('/?udrzba', page.url()).href);
    } finally { reply.resolve(); }
    await expect(page.getByText('Test EET potvrzen u všech záznamů.')).toBeVisible();
    const [original] = access.accepted;
    expect(original).toEqual({ register: before.register, sequence: 1, at: before.entries[0].createdAt,
      cents: 80000, kind: 'sale', parent: null });
    expect(access.reports).toEqual([original, original]);
    expect(access.accepted).toEqual([original]);
    await page.reload();
    await keys(page).heading('Výběr položek');
    expect((await read(page)).entries).toEqual(before.entries);
    expect(access.reports).toHaveLength(2);
  });
});

test('two windows reuse the in-flight acknowledgement even before Web Storage propagates', async ({ page, context }) => {
  await cashierPhone(page, async (_, access) => {
    const reply = Promise.withResolvers();
    access.holdReply = reply.promise;
    const other = await context.newPage();
    try {
      await other.addInitScript(() => {
        // A second WebKit process may still see the previous value in
        // Web Storage when the sender releases its Web Lock.
        const get = Storage.prototype.getItem;
        Storage.prototype.getItem = function (key) {
          if (this === localStorage && key.startsWith('eet-test-ok:')) return null;
          return get.call(this, key);
        };
        const send = window.fetch;
        window.fetch = (...args) => {
          if (String(args[0]).endsWith('/api/report')) window.startedReport = true;
          return send(...args);
        };
      });
      await keys(page).press(/Ošetření/, 'Hotově', /Převzala jsem/);
      await expect.poll(() => access.accepted.length).toBe(1);
      await other.goto(new URL('/?udrzba', page.url()).href);
      await expect(other.getByText('Čeká na test EET · 1')).toBeVisible();
      // Keep the first response in flight until the other page has
      // actually started its flush. Avoid a test based on a fixed sleep.
      await other.waitForFunction(async () => window.startedReport || (await navigator.locks.query()).pending.length);
      reply.resolve();
      await expect(other.getByText('Test EET potvrzen u všech záznamů.')).toBeVisible();
      expect(access.accepted).toHaveLength(1);
      expect(access.reports).toHaveLength(1);
      expect(access.accepted).toEqual(access.reports);
      expect(await read(other)).toEqual(await read(page));
    } finally {
      reply.resolve();
      await other.close();
    }
  });
});

test('an opening window answers an ownership check after sign-in without Web Locks', async ({ context, page }) => {
  await context.addInitScript(() => {
    window.BroadcastChannel = undefined;
    Object.defineProperty(navigator, 'locks', { value: undefined });
  });
  await cashierPhone(page, async (_, access) => {
    const first = keys(page);
    await first.press(/Ošetření/);
    // Let the new window read the basket before the first window writes
    // its payment method. Neither Web Locks nor tab messages order them.
    await page.evaluate(async () => {
      const { trial } = await import('./mode.js');
      const ask = trial.session.otherWindowsReady;
      trial.session.otherWindowsReady = async (...args) => {
        trial.session.otherWindowsReady = ask;
        const answer = await ask(...args);
        window.available = answer;
        await new Promise(resolve => { window.continueWrite = resolve; });
        return answer;
      };
    });
    const other = await context.newPage();
    try {
      await other.addInitScript(() => {
        // The worker can see this window before the checkout is ready.
        // Finish sign-in only after the first question has gone unanswered.
        let resume;
        const asked = new Promise(resolve => { resume = resolve; });
        window.questions = 0;
        navigator.serviceWorker.addEventListener('message', event => {
          if (event.data?.type !== 'payment-in-progress') return;
          window.questions++;
          resume();
        });
        const send = window.fetch;
        window.fetch = async (...args) => {
          if (String(args[0]).endsWith('/session')) {
            window.signingIn = true;
            await asked;
          }
          return send(...args);
        };
      });
      await other.goto(page.url());
      await other.waitForFunction(() => window.signingIn);
      await first.button('Hotově').press('Enter');
      await page.waitForFunction(() => !!window.continueWrite);
      expect(await page.evaluate(() => window.available)).toBe(true);
      expect(await other.evaluate(() => window.questions)).toBeGreaterThan(1);
      const second = keys(other);
      await expect(second.button('Hotově')).toBeVisible();
      expect((await read(other)).draft.method).toBeNull();
      await page.evaluate(() => window.continueWrite());
      await expect(first.button(/Převzala jsem/)).toBeVisible();
      // The second window must reject the stale choice, then recover the
      // first choice without inviting another collection or saving a sale.
      await second.press('Hotově');
      await expect(second.button(/Převzala jsem/)).toBeHidden();
      await second.press('Načíst poslední stav');
      await expect(second.button('Ano, peníze mám')).toBeVisible();
      expect((await read(other)).draft.method).toBe('cash');
      expect((await read(page)).entries).toEqual([]);
      expect(access.requests).toEqual([]);
    } finally { await other.close(); }
  });
});

for (const missing of ['neither', 'tab messages', 'Web Locks', 'both with a suspended owner']) {
  test('an in-memory sale keeps the other window out until the original retry, missing ' +
    missing, async ({ context, page }) => {
    const suspended = missing.startsWith('both');
    if (missing === 'tab messages' || suspended) await context.addInitScript(() => { window.BroadcastChannel = undefined; });
    if (missing === 'Web Locks' || suspended) {
      await context.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }));
    }
    await cashierPhone(page, async (_, access) => {
      const first = keys(page);
      await first.press(/Ošetření/, 'Hotově');
      const other = await context.newPage();
      const warns = () => page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
      try {
        await other.goto(page.url());
        const second = keys(other);
        await second.press('Ano, peníze mám');
        await expect(second.button('Uložit bez další platby')).toBeVisible();
        await page.evaluate(async () => {
          const { trial } = await import('./mode.js');
          const set = Storage.prototype.setItem;
          const keep = trial.failed.keep;
          const put = IDBObjectStore.prototype.put;
          Storage.prototype.setItem = function (key, value) {
            if (this === localStorage) throw new DOMException('Full', 'QuotaExceededError');
            return set.call(this, key, value);
          };
          trial.failed.keep = (...args) => {
            window.failedAt ??= args[1].next.entries[0].createdAt;
            return keep(...args);
          };
          window.spaceAvailable = () => {
            Storage.prototype.setItem = set;
            IDBObjectStore.prototype.put = put;
            return window.failedAt;
          };
        });
        await fillDatabase(page);
        await first.press(/Převzala jsem/);
        await expect(page.getByText('Prodej je jen v tomto okně.')).toBeVisible();
        await other.bringToFront();
        await expect(second.button('Uložit bez další platby')).toBeHidden();
        expect(await warns()).toBe(true);
        // A fresh tab checks the same account. If it cannot update the
        // offline deadline, it must not eject the sole in-memory copy.
        await other.addInitScript(() => {
          const set = Storage.prototype.setItem;
          Storage.prototype.setItem = function (...args) {
            if (this === localStorage) throw new DOMException('Full', 'QuotaExceededError');
            return set.apply(this, args);
          };
        });
        await other.reload();
        await expect(other.locator('dialog #auth-info')).toContainText('V jiném okně');
        await expect(second.button('Ano, peníze mám')).toBeHidden();
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await expect(first.button('Zkusit uložit')).toBeVisible();
        await first.press('Zkusit uložit');
        expect(await warns()).toBe(true);
        expect((await read(page)).entries).toEqual([]);
        expect(access.reports).toEqual([]);
        const failedAt = await page.evaluate(() => window.spaceAvailable());
        if (suspended) {
          await page.evaluate(() => {
            const stop = event => {
              if (event.data?.type === 'payment-in-progress') event.stopImmediatePropagation();
            };
            navigator.serviceWorker.addEventListener('message', stop, true);
            window.wake = () => navigator.serviceWorker.removeEventListener('message', stop, true);
          });
        }
        const fresh = await context.newPage();
        try {
          await fresh.addInitScript(() => {
            window.offered = false;
            new MutationObserver(() => {
              if (document.querySelector('main [data-review]')) window.offered = true;
            }).observe(document, { subtree: true, childList: true });
          });
          await fresh.goto(page.url());
          await expect(fresh.locator('dialog #auth-info')).toContainText('V jiném okně');
          await expect(keys(fresh).button('Ano, peníze mám')).toBeHidden();
          expect(await fresh.evaluate(() => window.offered)).toBe(false);
        } finally { await fresh.close(); }
        if (suspended) await page.evaluate(() => window.wake());
        await first.press('Zkusit uložit');
        expect(await warns()).toBe(false);
        await expect.poll(() => access.accepted.length).toBe(1);
        await second.press('Načíst poslední stav');
        await second.heading('Výběr položek');
        expect((await read(other)).entries.map(row => row.createdAt)).toEqual([failedAt]);
        expect(access.accepted.map(row => [row.sequence, row.at, row.cents])).toEqual([[1, failedAt, 80000]]);
      } finally { await other.close(); }
    });
  });
}

async function failWithoutStorageEvent(page) {
  await page.evaluate(async () => {
    const { trial } = await import('./mode.js');
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === trial.failed.key) throw new DOMException('Full', 'QuotaExceededError');
      return set.call(this, key, value);
    };
  });
  await abortNextWrite(page);
}

for (const refund of [true, false]) {
  const subject = refund ? 'reversal from an older receipt' : 'cash confirmation after returning from help';
  test('an unresolved write blocks entry to ' + subject, async ({ context, page }) => {
    const open = refund ? phone : cashierPhone;
    await open(page, async (_, access) => {
      const first = keys(page);
      await first.press(/Ošetření/, 'Hotově');
      if (refund) {
        await first.press('Potvrdit prodej');
        await expect(page.getByText('Test EET potvrzen', { exact: true })).toBeVisible();
        await first.press('Účtenka č. 1', 'Další', 'Stornovat prodej');
      }
      const other = await context.newPage();
      try {
        const second = keys(other);
        await other.goto(page.url());
        if (refund) await second.press('Účtenky', /Prodej č\. 1/, 'Další');
        else await second.press('Nevím · pozastavit', 'Zavolat pro pomoc');
        await failWithoutStorageEvent(page);
        await first.press(refund ? 'Potvrdit storno' : /Převzala jsem/);
        await expect(first.button('Zkusit uložit')).toBeVisible();
        const forbidden = refund ? 'Potvrdit storno' : 'Ano, peníze mám';
        await other.evaluate(text => {
          window.offered = false;
          const observer = new MutationObserver(() => {
            if ([...document.querySelectorAll('main button')].some(control =>
              control.textContent.trim() === text && !control.disabled)) window.offered = true;
          });
          observer.observe(document.querySelector('main'), { childList: true, subtree: true });
        }, forbidden);
        await second.press(refund ? 'Stornovat prodej' : 'Zpět k prodeji');
        await expect(second.button('Načíst poslední stav')).toBeVisible();
        await expect(second.button(forbidden)).toHaveCount(0);
        expect(await other.evaluate(() => window.offered)).toBe(false);
        expect(access.accepted).toHaveLength(Number(refund));
        await first.press('Zkusit uložit');
        await expect.poll(() => access.accepted.map(row => row.cents)).toEqual(refund ? [80000, -80000] : [80000]);
        expect((await read(page)).entries).toHaveLength(refund ? 2 : 1);
      } finally { await other.close(); }
    });
  });
}
