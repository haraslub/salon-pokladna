import { disconnect } from '../scripts/interrupt-preview.js';
import { once } from 'node:events';
import { test, expect } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { controls, fits, quickRepeat } from './helpers.js';
import { sqlite } from '../reporting/sqlite.js';
import { Ledger } from '../reporting/ledger.js';
import { testServer } from '../reporting/server.js';

// Offline CI exercises the identical UI and journal using test doubles only.
async function withTrial(page, send, fn) {
  const storage = sqlite(':memory:');
  const ledger = new Ledger(storage, send);
  const allow = [];
  const server = testServer(ledger, allow).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  allow.push(origin);
  const errors = [];
  page.on('pageerror', e => errors.push(e.name));
  try {
    await page.goto(origin);
    await expect(page.getByRole('button', { name: 'Nastavení' })).toBeVisible();
    await fn(controls(page), storage, origin, server);
    expect(errors).toEqual([]);
  } finally {
    await page.close();
    server.close();
    server.closeAllConnections();
    storage.close();
  }
}

test('only signed-channel outcomes count, no customer text goes to the test API', async ({ page }) => {
  const ok = { status: 'accepted', pok: 'fixture' };
  const events = [];
  page.on('request', req => {
    if (req.method() === 'POST' && req.url().endsWith('/api/report')) events.push(req.postDataJSON());
  });
  await withTrial(page, async () => ok, async ({ tap, button, sum }, db, origin) => {
    await tap('Jiná částka');
    await page.locator('#price').fill('99,50');
    await tap('Přidat k prodeji');
    await tap('QR');
    await expect(page.getByText('Chybí účet pro QR platby.')).toBeVisible();
    await expect(page.locator('canvas')).toHaveCount(0);
    expect(events).toHaveLength(0);
    await tap('Zpět');
    await expect(page.getByText(/odešleme do testu/)).toBeVisible();
    await quickRepeat(page, button('Potvrdit prodej'));
    await expect(page.getByText('Test EET potvrzen', { exact: true })).toBeVisible();
    expect(events).toHaveLength(1);
    expect(Object.keys(events[0]).sort()).toEqual(['at', 'cents', 'kind', 'parent', 'register', 'sequence']);
    expect(events[0].cents).toBe(9950);
    await page.reload();
    await tap('Účtenky');
    await sum('99,50');
    await tap('Nastavení');
    await tap('Správa');
    await expect(page.getByText('Test EET potvrzen u všech záznamů.')).toBeVisible();
    await tap('Účtenky');
    expect(db.sql('SELECT * FROM attempt')).toHaveLength(1);
    await tap(/Prodej č. 1/);
    await tap('Další');
    await tap('Stornovat prodej');
    await tap('Potvrdit storno');
    await expect(page.getByText('Test EET potvrzen', { exact: true })).toBeVisible();
    expect(events[1]).toMatchObject({ sequence: 2, cents: -9950, kind: 'reverse', parent: 1 });
    const direct = await page.request.post(origin + '/api/report', { data: events[0] });
    expect(direct.status()).toBe(403);
    for (const path of ['/reporting/fixtures.js', '/local-data/playground/journal.sqlite', '/api/report', '/.env']) {
      const result = await page.request.get(origin + path);
      expect([403, 404]).toContain(result.status());
    }
  });
});

test('connection returns after reopening a committed offline sale', async ({ page }) => {
  await withTrial(page, async () => ({ status: 'accepted', pok: 'test' }), async ({ tap }, db, origin, server) => {
    await tap(/Ošetření/);
    await tap('Hotově');
    const reconnect = await disconnect(page, server);
    await tap('Potvrdit prodej');
    await expect(page.getByText(/Test EET čeká/)).toBeVisible();
    const reload = await page.reload();
    expect(reload.fromServiceWorker()).toBe(true);
    await expect(page.getByText(/Čeká na test EET/)).toBeVisible();
    await tap('Účtenky');
    await expect(page.getByText(/Test EET čeká/)).toBeVisible();
    expect(db.sql('SELECT * FROM sale')).toHaveLength(0);
    await reconnect();
    await expect(page.locator('.history-item .notice.positive')).toHaveCount(1);
    expect(db.sql('SELECT * FROM sale')).toHaveLength(1);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await tap('Účtenky');
    await expect(page.locator('.history-item .notice.positive')).toHaveCount(1);
    expect(db.sql('SELECT * FROM attempt')).toHaveLength(1);
  });
});

test('rejection stays separate from a saved exercise, warning does not resubmit it', async ({ page }) => {
  await withTrial(page, async tx => tx.sequence === 1 ? { status: 'rejected', code: 4 } :
    { status: 'accepted', warnings: [4], pok: 'fixture' }, async ({ tap }, db) => {
    for (const message of [/Test EET se nezdařil/, /Test EET přijat s upozorněním/]) {
      await tap(/Ošetření/);
      await tap('Hotově');
      await tap('Potvrdit prodej');
      await expect(page.getByText(message)).toBeVisible();
      await tap('Nový prodej');
    }
    await tap('Účtenky');
    await expect(page.getByText(/potřebuje kontrolu/)).toBeVisible();
    await expect(page.locator('.history-item')).toHaveCount(2);
    for (const [id, message] of [[1, /Test EET se nezdařil/], [2, /Test EET přijat s upozorněním/]]) {
      await tap(new RegExp('Prodej č. ' + id));
      await expect(page.getByText(message)).toBeVisible();
      await tap('Zpět na účtenky');
    }
    expect(db.sql('SELECT * FROM attempt')).toHaveLength(2);
    const result = await new AxeBuilder({ page }).analyze();
    expect(result.violations.map(v => v.id)).toEqual([]);
  });
});

test('help requires a deliberate tap, excludes labels and prices, and works after reconnection', async ({ page }) => {
  const reports = [];
  page.on('response', reply => {
    if (reply.ok() && reply.url().endsWith('/api/help')) reports.push(reply.request().postDataJSON());
  });
  await withTrial(page, async () => { throw new Error(); }, async ({ tap }, db, origin, server) => {
    await tap('Jiná částka');
    await page.locator('#name').fill('Neodesílat');
    await page.locator('#price').fill('9327');
    await tap('Přidat k prodeji');
    await tap('Pomoc');
    await tap('Sdílet hlášení');
    const reconnect = await disconnect(page, server);
    await tap('Odeslat hlášení');
    await expect(page.getByText(/Jste bez internetu/)).toBeVisible();
    await reconnect();
    expect(reports).toEqual([]);
    expect(db.sql('SELECT * FROM support')).toHaveLength(0);
    await tap('Odeslat hlášení');
    await expect(page.getByText('Hlášení odesláno')).toBeVisible();
    const [row] = db.sql('SELECT * FROM support');
    await expect(page.locator('.amount')).toHaveText(row.code.slice(0, 3) + ' ' + row.code.slice(3));
    expect(reports).toHaveLength(1);
    expect(row.report).not.toContain('Neodesílat');
    expect(reports[0].events.some(([, name]) => name === 'custom')).toBe(true);
    expect(Object.keys(reports[0]).sort()).toEqual(['browser', 'build', 'events', 'online', 'platform', 'request', 'version', 'width']);
    expect((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id)).toEqual([]);
    await tap('Zpět k prodeji');
    await expect(page.getByText('Neodesílat')).toBeVisible();
  });
});

test('fresh phone checks backup, rejects tampering, reloads without replaying and continues numbering', async ({ page, browser }) => {
  const outgoing = [];
  await withTrial(page, async sale => {
    outgoing.push(sale);
    return { status: 'accepted', pok: 'fixture' };
  }, async ({ tap }, db, origin) => {
    await tap(/Ošetření/);
    await tap('Hotově');
    await tap('Potvrdit prodej');
    await expect(page.getByText('Test EET potvrzen', { exact: true })).toBeVisible();
    await tap('Nastavení');
    await tap('Správa');
    await tap('Záloha a obnova');
    const event = page.waitForEvent('download');
    await tap('Stáhnout zálohu');
    const backup = await (await event).path();
    const other = await browser.newPage({ isMobile: true, hasTouch: true, viewport: { width: 320, height: 568 } });
    try {
      const { tap: use, sum } = controls(other);
      const posts = [];
      other.on('request', req => {
        if (req.method() === 'POST') posts.push(new URL(req.url()).pathname);
      });
      await other.goto(origin);
      await use('Nastavení');
      await use('Správa');
      await use('Záloha a obnova');
      const file = other.locator('input[type=file]');
      const { readFile } = await import('node:fs/promises');
      const changed = JSON.parse(await readFile(backup, 'utf8'));
      changed.state.entries[0].lines[0].price += 1000;
      await file.setInputFiles({ name: 'changed.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(changed)) });
      await use('Obnovit ze zálohy');
      await expect(other.getByText(/nelze ověřit/)).toBeVisible();
      await file.setInputFiles(backup);
      await use('Obnovit ze zálohy');
      await expect(other.getByText('Záloha obnovena')).toBeVisible();
      await other.evaluate(() => localStorage.clear());
      await other.reload();
      await use('Účtenky');
      await sum('800');
      await use('Nastavení');
      await use('Správa');
      await expect(other.getByText('Test EET potvrzen u všech záznamů.')).toBeVisible();
      await use('Účtenky');
      expect(posts).toEqual(['/api/restore-check', '/api/restore-check']);
      expect(outgoing).toHaveLength(1);
      await use('Prodej');
      await use(/Krém/);
      await use('QR');
      await use('Zpět');
      await use('Potvrdit prodej');
      await expect(other.getByText('Test EET potvrzen', { exact: true })).toBeVisible();
      expect(outgoing[1]).toMatchObject({ register: outgoing[0].register, sequence: 2, cents: 25000 });
      expect(db.sql('SELECT * FROM attempt')).toHaveLength(2);
    } finally { await other.close(); }
  });
});

test('a dropped first sale and immediate correction reconcile as three linked records', async ({ page }) => {
  let offline = true;
  const sent = [];
  await page.route('**/api/report', route => {
    const data = route.request().postDataJSON();
    return offline && data.sequence === 1 ? route.abort('failed') : route.continue();
  });
  await withTrial(page, async sale => {
    sent.push(sale);
    return { status: 'accepted', pok: 'fixture' };
  }, async ({ tap, sum }, db) => {
    await tap('Jiná částka');
    await page.locator('#price').fill('900');
    await tap('Přidat k prodeji');
    await tap('Hotově');
    await tap('Potvrdit prodej');
    await expect(page.getByText(/Test EET čeká/)).toBeVisible();
    await tap('Účtenka č. 1');
    await expect(page.getByText(/Test EET čeká/)).toBeVisible();
    await tap('Další');
    await tap('Opravit cenu');
    await page.locator('#price').fill('800');
    await tap('Zkontrolovat opravu');
    await tap('Potvrdit opravu');
    await expect(page.getByText('Čeká na původní záznam')).toBeVisible();
    expect(db.sql('SELECT * FROM sale')).toHaveLength(0);
    offline = false;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await tap('Účtenky');
    await tap('Nastavení');
    await tap('Správa');
    await expect(page.getByText('Test EET potvrzen u všech záznamů.')).toBeVisible();
    await tap('Účtenky');
    await sum('800');
    expect(sent.map(s => [s.cents, s.parent])).toEqual([[90000, null], [-90000, 1], [80000, 1]]);
    expect(db.sql('SELECT * FROM attempt')).toHaveLength(3);
  });
});

test('day review separates Prague dates and never initiates a batch', async ({ page }) => {
  const posts = [];
  page.on('request', req => { if (req.method() === 'POST') posts.push(req.url()); });
  const start = new Date(Date.now() - 86400000);
  await page.clock.setFixedTime(start);
  await withTrial(page, async () => ({ status: 'accepted', pok: 'fixture' }), async ({ tap, sum }, db) => {
    for (const [product, payment] of [[/Ošetření/, 'Hotově'], [/Krém/, 'QR']]) {
      await tap(product);
      await tap(payment);
      if (payment === 'QR') await tap('Zpět');
      await tap('Potvrdit prodej');
      await expect(page.getByText('Test EET potvrzen', { exact: true })).toBeVisible();
      await tap('Nový prodej');
      await page.clock.setFixedTime(new Date());
    }
    await tap('Účtenky');
    await tap('Nastavení');
    await tap('Správa');
    await tap('Kontrola dne');
    await sum('250');
    await expect(page.locator('.history-item')).toHaveCount(1);
    await tap('Starší den');
    await sum('800');
    await expect(page.locator('.history-item')).toHaveCount(1);
    await expect(page.getByText('Test EET potvrzen u všech záznamů.')).toBeVisible();
    await tap('Novější den');
    await sum('250');
    expect((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id)).toEqual([]);
    expect(db.sql('SELECT * FROM attempt')).toHaveLength(2);
    expect(posts).toHaveLength(2);
  });
});

test('expired sign-in offers a fresh login and recovers the original committed sale', async ({ page }) => {
  await page.route('**/api/report', route => route.fulfill({ status: 403, body: '' }), { times: 1 });
  await page.route('**/signin', route => route.fulfill({ status: 303, headers: { location: '/' } }));
  await withTrial(page, async () => ({ status: 'accepted', pok: 'fixture' }), async ({ tap, sum }, db) => {
    await tap(/Ošetření/);
    await tap('Hotově');
    await tap('Potvrdit prodej');
    await expect(page.getByText(/znovu přihlaste/)).toBeVisible();
    expect(db.sql('SELECT * FROM sale')).toHaveLength(0);
    await tap('Přihlásit znovu');
    await tap('Účtenky');
    await expect(page.locator('.history-item .notice.positive')).toHaveCount(1);
    await sum('800');
    expect(db.sql('SELECT * FROM attempt')).toHaveLength(1);
  });
});

test('enlarged test checkout, day, backup and help stay readable on a narrow phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await withTrial(page, async () => ({ status: 'accepted', pok: 'fixture' }), async ({ tap }) => {
    await page.evaluate(() => { document.documentElement.style.fontSize = '40px'; });
    await fits(page);
    await tap(/Ošetření/);
    await fits(page);
    await tap('Hotově');
    await fits(page);
    await tap('Potvrdit prodej');
    await expect(page.getByText('Test EET potvrzen', { exact: true })).toBeVisible();
    await fits(page);
    for (const label of ['Účtenky', 'Nastavení', 'Správa', 'Kontrola dne', 'Nastavení', 'Správa', 'Záloha a obnova', 'Zpět', 'Pomoc', 'Sdílet hlášení', 'Odeslat hlášení']) {
      await tap(label);
      await fits(page);
    }
  });
});

test('a stale offline hint cannot suppress a reachable report or voluntary help', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', { get: () => false }));
  await withTrial(page, async () => ({ status: 'accepted', pok: 'fixture' }), async ({ tap }, db) => {
    await tap(/Ošetření/);
    await tap('Hotově');
    await tap('Potvrdit prodej');
    await expect(page.getByText('Test EET potvrzen', { exact: true })).toBeVisible();
    await tap('Pomoc');
    await tap('Sdílet hlášení');
    await tap('Odeslat hlášení');
    await expect(page.getByText('Hlášení odesláno')).toBeVisible();
    expect(db.sql('SELECT * FROM attempt')).toHaveLength(1);
    expect(db.sql('SELECT * FROM support')).toHaveLength(1);
  });
});

test('the trial guide explains immediate transmission and corrections at double size and in print', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await withTrial(page, async () => { throw new Error(); }, async ({ tap }, db, origin) => {
    await tap('Nastavení');
    await tap('Návod');
    await expect(page.locator('.guide')).toContainText('Test EET potvrzen');
    await expect(page.locator('.guide')).toContainText('Opravit cenu');
    await expect(page.locator('.guide')).toContainText('Každý prodej se posílá hned.');
    await page.evaluate(() => { document.documentElement.style.fontSize = '40px'; });
    await fits(page);
    const audit = await new AxeBuilder({ page }).analyze();
    expect(audit.violations.map(v => v.id)).toEqual([]);
    await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.guide-logo')).toBeVisible();
    await expect(page.locator('main button:visible')).toHaveCount(0);
    const pdf = await page.request.get(origin + '/navod.pdf');
    expect(pdf.headers()['content-type']).toBe('application/pdf');
    expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');
    expect(db.sql('SELECT * FROM sale')).toHaveLength(0);
  });
});
