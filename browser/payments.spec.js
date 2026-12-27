import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { strFromU8, unzipSync } from 'fflate';
import { PNG } from 'pngjs';
import jsQR from 'jsqr';
import { phone } from './hosted.js';
import { controls, fits, quickRepeat } from './helpers.js';
import { disconnect } from '../scripts/interrupt-preview.js';

// Artificial destination. Decode pixels produced by the actual mobile
// layout in memory, independently of the QR writer.
const fictional = '19-123/9999';
const iban = 'CZ3699990000190000000123';


async function scan(page, account, amount) {
  const image = page.getByRole('img', { name: /Zkušební QR/ });
  const pixels = PNG.sync.read(await image.screenshot());
  const decoded = jsQR(new Uint8ClampedArray(pixels.data), pixels.width, pixels.height);
  expect(decoded?.data).toEqual('SPD*1.0*ACC:' + account + '*AM:' + amount + '*CC:CZK');
}

async function setup(page, { tap, fill }) {
  await tap('Nastavení');
  await tap('Správa');
  await tap('Účet pro QR platby');
  await fill('Číslo účtu nebo IBAN', '19-124/9999');
  await tap('Zkontrolovat účet');
  await expect(page.locator('#field-error')).toContainText('Zkontrolujte číslo účtu');
  await expect(page.locator('canvas')).toHaveCount(0);
  await fill('Číslo účtu nebo IBAN', fictional);
  await tap('Zkontrolovat účet');
  await expect(page.locator('canvas')).toHaveCount(0);
  await tap('Účet souhlasí');
  await tap('Vyzkoušet kód na 1 Kč');
  await scan(page, iban, '1.00');
  await expect(page.getByText('Jen zkouška. Platbu v bance neodesílejte.')).toBeVisible();
  await tap('Zpět');
  await tap('Prodej');
}

async function file(page, tap, label, extension) {
  const [download] = await Promise.all([page.waitForEvent('download'), tap(label)]);
  expect(download.suggestedFilename()).toMatch(extension === '.json' ? /^salon-zkouska-/ : /^salon-(zkouska-eet|nanecisto)-/);
  expect(download.suggestedFilename().endsWith(extension)).toBe(true);
  return readFile(await download.path());
}

test('a discounted QR code survives reload, one confirmation and a separate manual transfer check', async ({ page }) => {
  const payloads = [];
  page.on('request', request => {
    if (request.method() === 'POST') payloads.push(request.postData());
  });
  await phone(page, async (actions, access) => {
    const { tap, fill, sum, button } = actions;
    await setup(page, actions);
    await tap(/Ošetření/);
    await tap('Přidat další položku');
    await tap(/Krém/);
    await tap('Upravit');
    await tap('Více · Krém');
    await tap('Sleva');
    await tap(/Krém/);
    await fill('Sleva na jeden kus v Kč', '20,25');
    await tap('Použít slevu');
    await sum('1 259,50');
    await tap('QR');
    await scan(page, iban, '1259.50');
    await expect(button('Potvrdit prodej')).toHaveCount(0);
    expect(payloads).toEqual([]);
    await page.reload();
    await expect(button('Ukázat QR kód')).toBeVisible();
    await expect(page.locator('canvas')).toHaveCount(0);
    await tap('Ukázat QR kód');
    await scan(page, iban, '1259.50');
    await fits(page);
    expect(await page.evaluate(() => JSON.stringify(history.state))).not.toContain(iban);
    expect(payloads).toEqual([]);
    await tap('Zpět');
    await tap('Potvrdit prodej');
    await expect(page.getByText('Test EET potvrzen', { exact: true })).toBeVisible();
    await expect(page.getByText('Přijetí neověřeno')).toBeVisible();
    await tap('Účtenky');
    await tap('Převody ke kontrole · 1');
    await tap(/Prodej č. 1/);
    await expect(page.locator('.ticket-lines')).toContainText('Ošetření');
    await expect(page.locator('.ticket-lines')).toContainText('Krém');
    await expect(page.locator('.ticket-lines')).toContainText('2 × 229,75 Kč');
    await expect(page.locator('.ticket-lines')).toContainText('Sleva 40,50 Kč');
    await tap('Ano, přišly');
    await expect(page.getByText('Hotovo. Další převody tu nejsou.')).toBeVisible();
    await page.reload();
    await tap('Účtenky');
    await expect(button(/Převody ke kontrole/)).toHaveCount(0);
    await sum('1 259,50');
    await tap(/Prodej č. 1/);
    await tap('Další');
    await tap('Kontrola');
    await expect(page.getByText('Přijetí ověřeno ručně')).toBeVisible();
    await tap('Vrátit ke kontrole');
    await tap('Účtenky');
    await expect(button('Převody ke kontrole · 1')).toBeVisible();
    await tap('Nastavení');
    await tap('Správa');
    await tap('Export pro účetní');
    const csv = (await file(page, tap, 'Stáhnout CSV', '.csv')).toString('utf8');
    expect(csv).toContain(';1259,50;1259,50;');
    expect(csv).toContain('Přijetí neověřeno');
    expect(csv).not.toContain(iban);
    const files = unzipSync(await file(page, tap, 'Stáhnout Excel', '.xlsx'));
    expect(files['xl/worksheets/sheet5.xml']).toBeTruthy();
    const xml = Object.values(files).map(v => strFromU8(v)).join('');
    expect(xml).toContain('ZKOUŠKA EET');
    expect(xml).toContain('Krém');
    expect(xml).toContain('Přijetí ověřeno ručně');
    expect(xml).toContain('<v>1259.5</v>');
    expect(xml).not.toContain(iban);
    await tap('Nastavení');
    await tap('Správa');
    await tap('Záloha a obnova');
    const backup = (await file(page, tap, 'Stáhnout zálohu', '.json')).toString('utf8');
    expect(backup).not.toContain(iban);
    expect(JSON.parse(backup).state.paymentChecks.map(c => c.result)).toEqual(['matched', 'pending']);
    await tap('Pomoc');
    await tap('Sdílet hlášení');
    await tap('Odeslat hlášení');
    await expect(page.getByText('123 456')).toBeVisible();
    expect(access.shared.events.some(([, name]) => name === 'exportRecords')).toBe(true);
    expect(access.accepted).toHaveLength(1);
    expect(access.accepted[0].cents).toBe(125950);
    expect(payloads).toHaveLength(2);
    for (const payload of [JSON.stringify(payloads), csv, xml, backup]) {
      expect(payload).not.toContain(iban);
      expect(payload).not.toContain(fictional);
    }
  });
});

test('manual transfer notes stay inside the check, including after a reversal', async ({ page }) => {
  await phone(page, async ({ tap, button, heading }, access) => {
    await tap(/Ošetření/);
    await tap('QR');
    await tap('Zpět');
    await tap('Potvrdit prodej');
    await expect(page.getByText('Test EET potvrzen', { exact: true })).toBeVisible();
    await tap('Účtenka č. 1');
    await expect(page.getByText('Test EET potvrzen', { exact: true })).toBeHidden();
    await expect(button('Kontrola')).toBeHidden();
    await tap('Další');
    await tap('Kontrola');
    await tap('Ne, nepřišly');
    await heading('Účtenka č. 1');
    const reminder = page.getByText(/Pokud prodej neproběhl/);
    await expect(page.getByText('Peníze nepřišly')).toBeHidden();
    await expect(reminder).toBeHidden();
    await tap('Další');
    await tap('Kontrola');
    await expect(page.getByText('Peníze nepřišly')).toBeVisible();
    await expect(reminder).toBeVisible();
    await expect(page.getByText('Poslední kontrola').locator('..')).toContainText(/· \d+:\d{2}/);
    await fits(page);
    expect(access.accepted).toHaveLength(1);
    await tap('Zpět');
    await tap('Další');
    await tap('Stornovat prodej');
    await tap('Potvrdit storno');
    await tap('Účtenka č. 2');
    await tap('Další');
    await expect(button('Vrátit část')).toHaveCount(0);
    await tap('Kontrola');
    await heading('Peníze odešly?');
    await tap('Zpět');
    await tap('Původní prodej č. 1');
    await tap('Další');
    await expect(button('Stornovat prodej')).toHaveCount(0);
    await tap('Kontrola');
    await expect(page.getByText('Peníze nepřišly')).toBeVisible();
  });
});

test('a pending transfer shows the sale, date and amount separately on one line', async ({ page }) => {
  await phone(page, async ({ tap, button, heading }) => {
    await tap(/Ošetření/);
    await tap('Přidat další položku');
    await tap(/Krém/);
    await tap('QR');
    await tap('Zpět');
    await tap('Potvrdit prodej');
    await expect(button('Kontrola převodu')).toBeVisible();
    await tap('Nový prodej');
    await tap('Převody ke kontrole · 1');
    const transfer = button(/Prodej č. 1/);
    await expect(transfer).toHaveAccessibleName(/^Prodej č\. 1 \d+\.\d+\.\d{4} \d+:\d{2} 1 050 Kč$/);
    await page.evaluate(() => document.fonts.ready);
    const fields = await transfer.evaluate(el => [...el.children].map(field => field.getBoundingClientRect()));
    expect(fields).toHaveLength(3);
    for (const [left, right] of [[fields[0], fields[1]], [fields[1], fields[2]]]) {
      expect(right.left - left.right).toBeGreaterThanOrEqual(5);
      expect(Math.abs((left.top + left.height / 2) - (right.top + right.height / 2))).toBeLessThan(1);
    }
    await page.evaluate(() => { document.documentElement.style.fontSize = '40px'; });
    await fits(page);
    await tap(/Prodej č. 1/);
    await heading('Peníze přišly?');
  });
});

test('checking one of two equal QR payments leaves the other pending after reopening', async ({ page }) => {
  await phone(page, async ({ tap, button, sum }) => {
    for (let i = 0; i < 2; i++) {
      await tap(/Ošetření/);
      await tap('QR');
      await tap('Zpět');
      await quickRepeat(page, button('Potvrdit prodej'));
      await expect(page.getByText('Test EET potvrzen', { exact: true })).toBeVisible();
      await expect(button('Kontrola převodu')).toBeVisible();
      await tap('Nový prodej');
    }
    await tap('Účtenky');
    await tap('Převody ke kontrole · 2');
    await tap(/Prodej č. 1/);
    await tap('Ano, přišly');
    await expect(button(/Prodej č. 2/)).toBeVisible();
    await page.reload();
    await tap('Účtenky');
    await sum('1 600');
    await expect(button('Převody ke kontrole · 1')).toBeVisible();
    await expect(button(/Prodej č. 1/)).toContainText('Přijetí ověřeno ručně');
    await expect(button(/Prodej č. 2/)).toContainText('Přijetí neověřeno');
  });
});

test('QR display, pending transfer and export work offline at twice the text size', async ({ page }) => {
  await phone(page, async ({ tap, heading, button }, access, server) => {
    await page.evaluate(() => { document.documentElement.style.fontSize = '40px'; });
    await tap('Nastavení');
    await tap('Správa');
    await tap('Účet pro QR platby');
    await fits(page);
    await page.locator('#account').fill(fictional);
    await tap('Zkontrolovat účet');
    await tap('Účet souhlasí');
    await fits(page);
    await tap('Prodej');
    const reconnect = await disconnect(page, server);
    await tap(/Ošetření/);
    await tap('QR');
    await scan(page, iban, '800.00');
    await fits(page);
    await tap('Zpět');
    await tap('Potvrdit prodej');
    await expect(page.getByText(/Test EET čeká/)).toBeVisible();
    await tap('Kontrola převodu');
    await fits(page);
    await tap('Nechat na později');
    await tap('Účtenky');
    await tap('Nastavení');
    await tap('Správa');
    await tap('Export pro účetní');
    await fits(page);
    await tap('Změnit období');
    await fits(page);
    await page.locator('#from').fill('2025-02-11');
    await page.locator('#to').fill('2025-02-10');
    await tap('Použít období');
    await expect(page.locator('#field-error')).toBeVisible();
    await page.locator('#to').fill('2025-02-11');
    await tap('Použít období');
    await expect(button('Stáhnout Excel')).toHaveCount(0);
    await expect(page.getByText(/V tomto období/)).toBeVisible();
    await tap('Změnit období');
    await tap('Všechny záznamy');
    await heading('Export pro účetní');
    const files = unzipSync(await file(page, tap, 'Stáhnout Excel', '.xlsx'));
    expect(strFromU8(files['xl/sharedStrings.xml'])).toContain('Test EET čeká');
    expect(access.accepted).toEqual([]);
    await reconnect();
    await tap('Účtenky');
    await tap('Nastavení');
    await tap('Správa');
    await expect(page.getByText('Test EET potvrzen u všech záznamů.')).toBeVisible();
    await tap('Účtenky');
    expect(access.accepted).toHaveLength(1);
  });
});

test('the local preview keeps an account only until reload', async ({ page }) => {
  await phone(page, async (actions, access) => {
    await setup(page, actions);
    const { tap } = actions;
    await tap(/Krém/);
    await tap('QR');
    await scan(page, iban, '250.00');
    expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, history.state]))).not.toContain(iban);
    await page.reload();
    await tap('Ukázat QR kód');
    await expect(page.getByText('Chybí účet pro QR platby.')).toBeVisible();
    await expect(page.locator('canvas')).toHaveCount(0);
    expect(access.requests).toEqual([]);
  }, false);
});

test('the helper never sees the operator account and removing it closes an open preview', async ({ page }) => {
  await phone(page, async (actions, access) => {
    const { tap, button } = actions;
    await setup(page, actions);
    await tap(/Krém/);
    await tap('QR');
    await scan(page, iban, '250.00');
    const other = await page.context().newPage();
    try {
      await other.goto(page.url());
      const { tap: use } = controls(other);
      await use('Nastavení');
      await use('Správa');
      await use('Účet pro QR platby');
      await use('Odebrat účet');
      await use('Ano, odebrat');
      await expect(page.locator('canvas')).toHaveCount(0);
      await expect(page.getByText(/Účet se změnil/)).toBeVisible();
    } finally { await other.close(); }
    await setup(page, actions);
    access.profile = 'helper';
    await page.reload();
    await tap('Nastavení');
    await expect(button('Účet pro QR platby')).toHaveCount(0);
    await tap('Prodej');
    await tap(/Krém/);
    await tap('QR');
    await expect(page.getByText('Chybí účet pro QR platby.')).toBeVisible();
    await expect(page.locator('canvas')).toHaveCount(0);
    await expect(button('Nastavit účet')).toHaveCount(0);
    expect(access.requests).toEqual([]);
  });
});

test('changing a sale in another window withdraws its open QR immediately', async ({ page }) => {
  await phone(page, async ({ tap, sum }, access) => {
    await setup(page, controls(page));
    await tap(/Krém/);
    await tap('QR');
    await scan(page, iban, '250.00');
    const other = await page.context().newPage();
    try {
      await other.goto(page.url());
      const { tap: edit } = controls(other);
      await edit('Upravit prodej');
      await edit('Upravit');
      await edit('Více · Krém');
      await edit('QR');
      await expect(page.locator('canvas')).toHaveCount(0);
      await expect(page.getByText(/Prodej se změnil/)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Zpět', exact: true })).toHaveCount(0);
      await tap('Načíst poslední stav');
      await sum('500');
      await tap('Ukázat QR kód');
      await scan(page, iban, '500.00');
      expect(access.requests).toEqual([]);
    } finally { await other.close(); }
  });
});

test('returning to the code checks the price even when browser tab messages are unavailable', async ({ page }) => {
  await page.addInitScript(() => { window.BroadcastChannel = undefined; });
  await phone(page, async ({ tap }, access) => {
    await setup(page, controls(page));
    await tap(/Krém/);
    await tap('QR');
    await scan(page, iban, '250.00');
    const other = await page.context().newPage();
    try {
      await other.goto(page.url());
      await controls(other).tap('Upravit prodej');
      await controls(other).tap('Upravit');
      await controls(other).tap('Více · Krém');
      await controls(other).sum('500');
      await page.bringToFront();
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await expect(page.locator('canvas')).toHaveCount(0);
      await expect(page.getByText(/Prodej se změnil/)).toBeVisible();
      expect(access.requests).toEqual([]);
    } finally { await other.close(); }
  });
});

test('QR display and bookkeeping pass the accessibility checks and stale export is blocked', async ({ page }) => {
  await phone(page, async ({ tap }) => {
    const axe = async () => expect((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id)).toEqual([]);
    await setup(page, controls(page));
    await tap(/Ošetření/);
    await tap('QR');
    await scan(page, iban, '800.00');
    await axe();
    await tap('Zpět');
    await tap('Potvrdit prodej');
    await tap('Kontrola převodu');
    await axe();
    await tap('Účtenky');
    await tap('Nastavení');
    await tap('Správa');
    await tap('Export pro účetní');
    await axe();
    await tap('Změnit období');
    await axe();
    await tap('Všechny záznamy');
    const other = await page.context().newPage();
    try {
      await other.goto(page.url());
      await controls(other).tap(/Krém/);
      await controls(other).sum('250');
      await tap('Stáhnout CSV');
      await expect(page.getByText(/Záznamy se změnily/)).toBeVisible();
    } finally { await other.close(); }
  });
});

async function holdWorkbook(page) {
  // Hold each real browser worker at the same point, without relying
  // on device speed or a particular number of receipts.
  await page.evaluate(() => {
    window.stopped = 0;
    window.Worker = class extends Worker {
      postMessage(input) {
        window.finishBook = () => super.postMessage(input);
        window.failBook = () => this.dispatchEvent(new MessageEvent('message', { data: null }));
      }
      terminate() {
        window.stopped++;
        delete window.finishBook;
        delete window.failBook;
        super.terminate();
      }
    };
  });
}

test('a slow workbook can be left, retried after failure and never downloads stale receipts', async ({ page }) => {
  const downloads = [];
  page.on('download', file => downloads.push(file.suggestedFilename()));
  await phone(page, async ({ tap, button }) => {
    await tap(/Ošetření/);
    await tap('Hotově');
    await tap('Potvrdit prodej');
    await expect(page.getByText('Test EET potvrzen', { exact: true })).toBeVisible();
    await tap('Účtenky');
    await tap('Nastavení');
    await tap('Správa');
    await tap('Export pro účetní');
    await holdWorkbook(page);
    const start = async () => {
      await tap('Stáhnout Excel');
      await page.waitForFunction(() => !!window.finishBook);
      await expect(page.getByText(/Připravuji soubor/)).toBeVisible();
      await expect(button('Stáhnout Excel')).toBeDisabled();
      await expect(button('Stáhnout CSV')).toBeDisabled();
    };
    await start();
    await tap('Zpět do správy');
    await page.waitForFunction(() => window.stopped === 1);
    await tap('Export pro účetní');
    await start();
    await page.evaluate(() => window.failBook());
    await expect(page.getByText(/Soubor nejde vytvořit/)).toBeVisible();
    await expect(button('Stáhnout CSV')).toBeEnabled();
    await start();
    const other = await page.context().newPage();
    try {
      await other.goto(page.url());
      await controls(other).tap(/Krém/);
      await controls(other).sum('250');
      await page.evaluate(() => window.finishBook());
      await expect(page.getByText(/Záznamy se změnily/)).toBeVisible();
      expect(await page.evaluate(() => window.stopped)).toBe(3);
      expect(downloads).toEqual([]);
    } finally { await other.close(); }
  });
});

test('a new EET result or an expired sign-in stops the unfinished spreadsheet', async ({ page }) => {
  const downloads = [];
  page.on('download', file => downloads.push(file.suggestedFilename()));
  await phone(page, async ({ tap }, access, server) => {
    const reconnect = await disconnect(page, server);
    await tap(/Ošetření/);
    await tap('QR');
    await tap('Zpět');
    await tap('Potvrdit prodej');
    await expect(page.getByText(/Test EET čeká/)).toBeVisible();
    await tap('Účtenky');
    await tap('Nastavení');
    await tap('Správa');
    await tap('Export pro účetní');
    await holdWorkbook(page);
    await tap('Stáhnout Excel');
    await page.waitForFunction(() => !!window.finishBook);
    await reconnect();
    await expect.poll(() => page.evaluate(async () => (await import('./mode.js')).trial.reportLabel(1)))
      .toBe('Test EET potvrzen');
    await page.evaluate(() => window.finishBook());
    await expect(page.getByText(/Stav testu EET se změnil/)).toBeVisible();
    await tap('Stáhnout Excel');
    await page.waitForFunction(() => !!window.finishBook);
    access.status = 403;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.waitForFunction(() => window.stopped === 2);
    expect(downloads).toEqual([]);
    expect(access.accepted).toHaveLength(1);
  });
});

test('no QR until a valid account is saved, with inline setup and visible destination', async ({ page }) => {
  await phone(page, async ({ tap, fill }) => {
    await tap(/Ošetření/);
    await tap('QR');
    await expect(page.getByText('Chybí účet pro QR platby.')).toBeVisible();
    await expect(page.locator('canvas')).toHaveCount(0);
    await tap('Nastavit účet');
    await fill('Číslo účtu nebo IBAN', fictional);
    await tap('Zkontrolovat účet');
    await expect(page.locator('canvas')).toHaveCount(0);
    await tap('Účet souhlasí');
    await scan(page, iban, '800.00');
    await expect(page.locator('.account-number')).toContainText(fictional);
    await tap('Zpět');
    await expect(page.locator('canvas')).toHaveCount(0);
  });
});
