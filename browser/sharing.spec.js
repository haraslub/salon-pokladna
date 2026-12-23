import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { test, expect, fits } from './helpers.js';
import { phone } from './hosted.js';

const share = 'Sdílet účtenku';
const save = 'Uložit účtenku jako PDF';

async function openReceipt({ tap }) {
  for (const step of [/Ošetření/, 'Hotově', 'Potvrdit prodej', 'Účtenka č. 1']) await tap(step);
}

function checkPdf(pdf, inspect) {
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  const read = spawnSync('pdftotext', ['-layout', '-', '-'], { input: pdf, encoding: 'utf8' });
  if (read.error?.code === 'ENOENT') return console.log('Poppler unavailable. PDF text check skipped.');
  expect(read.status).toBe(0);
  inspect(read.stdout.normalize('NFC'));
}

test('sharing uses one deliberate tap, keeps cancellation local and allows a second attempt', async ({ salon, page }) => {
  const downloads = [];
  page.on('download', file => downloads.push(file.suggestedFilename()));
  await page.evaluate(() => {
    window.calls = [];
    Object.defineProperty(navigator, 'canShare', { value: data =>
      data.files.length === 1 && data.files[0] instanceof File && data.files[0].type === 'application/pdf' });
    Object.defineProperty(navigator, 'share', { value: data => {
      window.calls.push([navigator.userActivation.isActive, Object.keys(data), data.files[0].name]);
      window.attachment = data.files[0];
      return new Promise((resolve, reject) => {
        window.complete = name => name ? reject(new DOMException('', name)) : resolve();
      });
    } });
  });
  await openReceipt(salon);
  const control = salon.button(share);
  await expect(control).toBeEnabled();
  await fits(page);
  expect(await page.evaluate(() => window.calls)).toEqual([]);
  await salon.tap(share);
  await expect(control).toBeDisabled();
  await control.evaluate(button => button.click());
  expect(await page.evaluate(() => window.calls)).toEqual([[true, ['files'], 'zkouska-uctenka-1.pdf']]);
  await page.evaluate(() => window.complete('AbortError'));
  await expect(page.getByText('Sdílení zrušeno.')).toBeVisible();
  await salon.tap(share);
  await page.evaluate(() => window.complete());
  await expect(control).toBeEnabled();
  await expect(page.locator('.share-status')).toBeEmpty();
  const pdf = await page.evaluate(async () => Array.from(new Uint8Array(await window.attachment.arrayBuffer())));
  checkPdf(Buffer.from(pdf), raw => {
    expect(raw).toMatch(/NANEČISTO/);
    expect(raw).toContain('Cvičná účtenka. Nepotvrzuje platbu.');
    expect(raw).toContain('Ošetření');
    expect(raw).toContain('800 Kč');
    expect(raw).not.toContain('Krém');
  });
  await salon.tap(share);
  await page.evaluate(() => window.complete('NotAllowedError'));
  await expect(salon.button(save)).toBeEnabled();
  await expect(page.getByText(/Sdílení se nezdařilo/)).toBeVisible();
  expect(downloads).toEqual([]);
  await salon.tap(save);
  await expect.poll(() => downloads).toEqual(['zkouska-uctenka-1.pdf']);
  await salon.tap('Účtenky');
  await salon.sum('800');
  await expect(page.locator('.history-item')).toHaveCount(1);
});

test('phone without PDF sharing can save a discounted receipt offline and still print', async ({ salon, page }) => {
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.context().setOffline(true);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'canShare', { value: () => false });
    Object.defineProperty(navigator, 'share', { value: () => { window.sent = true; } });
    window.print = () => { window.printed = true; };
  });
  await openReceipt(salon);
  await salon.tap('Prodej');
  await salon.tap(/Krém/);
  await salon.tap('Upravit');
  await salon.tap('Více · Krém');
  await salon.tap('Sleva');
  await salon.fill('Sleva na jeden kus v Kč', '20,25');
  for (const step of ['Použít slevu', 'Hotově', 'Potvrdit prodej', 'Účtenka č. 2']) await salon.tap(step);
  await expect(salon.button(save)).toBeEnabled();
  await fits(page);
  const [file] = await Promise.all([page.waitForEvent('download'), salon.tap(save)]);
  expect(file.suggestedFilename()).toBe('zkouska-uctenka-2.pdf');
  checkPdf(await readFile(await file.path()), raw => {
    for (const name of ['Účtenka č. 2', 'Krém', '2 × 229,75 Kč', 'Sleva 40,50 Kč', '459,50 Kč']) expect(raw).toContain(name);
    expect(raw).not.toMatch(/Ošetření|Účtenka č. 1|800 Kč/);
  });
  await salon.tap('Vytisknout');
  expect(await page.evaluate(() => [!!window.printed, !!window.sent])).toEqual([true, false]);
});

test('leaving a slow receipt drops its worker and a broken generator keeps system print', async ({ salon, page }) => {
  await page.evaluate(() => {
    window.stops = 0;
    window.Worker = class {
      postMessage() { window.fail = () => this.onmessage({ data: null }); }
      terminate() { window.stops++; }
    };
    window.print = () => { window.printed = true; };
  });
  await openReceipt(salon);
  await expect(salon.button('Připravuji PDF…')).toBeDisabled();
  await salon.tap('Účtenky');
  await page.waitForFunction(() => window.stops === 1);
  await salon.tap(/Prodej č. 1/);
  await page.evaluate(() => window.fail());
  await expect(page.getByText(/PDF se nepodařilo/)).toBeVisible();
  await expect(salon.button(share)).toHaveCount(0);
  await salon.tap('Tisk nebo uložit PDF');
  expect(await page.evaluate(() => [window.stops, window.printed])).toEqual([2, true]);
});

test('a locked hosted trial cannot share its open receipt', async ({ page }) => {
  await phone(page, async (actions, access) => {
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'canShare', { value: () => true });
      Object.defineProperty(navigator, 'share', { value: () => { window.sent = true; } });
    });
    await openReceipt(actions);
    const control = actions.button(share);
    await expect(control).toBeEnabled();
    await control.evaluate(button => { window.oldButton = button; });
    access.status = 403;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(await page.evaluate(() => { window.oldButton.click(); return !!window.sent; })).toBe(false);
    expect(access.accepted).toHaveLength(1);
  });
});

test('multi-page practice PDFs repeat the warning and keep every item and the correct total', async ({ salon, page }) => {
  await page.evaluate(async () => {
    const { change } = await import('./model.js');
    const { localData } = await import('./storage.js');
    let state = await localData();
    for (let i = 1; i <= 99; i++) {
      const label = String(i).padStart(3, '0') + ' Příliš žluťoučký kůň & <krém>';
      state = change(state, { type: 'custom', name: label, price: '99,50' });
    }
    // A wide, unbroken label used to push the entire amount column off the page.
    state = change(state, { type: 'custom', name: 'W'.repeat(60), price: '999999,99' });
    state = change(state, { type: 'quantity', index: 99, qty: 99 });
    await localData(change(change(state, { type: 'method', method: 'cash' }), { type: 'confirm' }));
  });
  await page.reload();
  await salon.tap('Účtenky');
  await salon.tap(/Prodej č. 1/);
  const [file] = await Promise.all([page.waitForEvent('download'), salon.tap(save)]);
  checkPdf(await readFile(await file.path()), raw => {
    const pages = raw.split('\f').filter(s => s.trim());
    expect(pages.length).toBeGreaterThan(1);
    for (const part of pages) {
      expect(part).toContain('NANEČISTO');
      expect(part).toContain('Účtenka č. 1');
    }
    const names = [...raw.matchAll(/(\d{3}) Příliš žluťoučký kůň & <krém>/g)].map(m => Number(m[1]));
    expect(names).toEqual(Array.from({ length: 99 }, (_, i) => i + 1));
    expect(raw.match(/W/g)).toHaveLength(60);
    expect(raw).toContain('98 999 999,01 Kč');
    expect(pages.at(-1)).toMatch(/Celkem\s+99 009 849,51 Kč/);
  });
});

test('a name outside the embedded font keeps the original text for system printing', async ({ salon, page }) => {
  await salon.tap('Jiná částka');
  await page.locator('#name').fill('Maska 🌸');
  await page.locator('#price').fill('120');
  await page.locator('#price').press('Enter');
  for (const step of ['Hotově', 'Potvrdit prodej', 'Účtenka č. 1']) await salon.tap(step);
  await expect(salon.button('Tisk nebo uložit PDF')).toBeVisible();
  await expect(salon.button(share)).toHaveCount(0);
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.ticket')).toContainText('Maska 🌸');
});

test('trial seller details are editable, printed and shared only on the intended receipts', async ({ page }) => {
  await phone(page, async ({ tap, fill, button }, access) => {
    const edit = async (name, ico) => {
      await tap('Nastavení');
      await tap('Správa');
      await tap('Údaje na účtence');
      await fill('Jméno a příjmení nebo název firmy', name);
      await fill('IČO', '12');
      await tap('Uložit');
      await expect(page.locator('#field-error')).toContainText('8 číslic');
      await fill('IČO', ico);
      await tap('Uložit');
      await tap('Prodej');
    };
    await edit('Zkušební salon A', '00123456');
    await page.reload();
    await openReceipt({ tap });
    const details = page.locator('.ticket .seller');
    await expect(details).toContainText('Zkušební salon A');
    await expect(details).toContainText('IČO 00123456');
    await page.emulateMedia({ media: 'print' });
    await expect(details).toBeVisible();
    await page.emulateMedia({ media: 'screen' });
    const [file] = await Promise.all([page.waitForEvent('download'), tap(save)]);
    checkPdf(await readFile(await file.path()), raw => {
      expect(raw).toContain('Zkušební salon A');
      expect(raw).toContain('IČO 00123456');
      expect(raw).toContain('NANEČISTO');
    });
    await edit('Salon B', '00987654');
    await expect(button(/Prodej č. 1/)).toHaveCount(0);
    for (const step of [/Krém/, 'Hotově', 'Potvrdit prodej', 'Účtenka č. 2']) await tap(step);
    await expect(details).toContainText('Salon B');
    await tap('Účtenky');
    await tap(/Prodej č. 1/);
    await expect(details).toContainText('IČO 00123456');
    expect(JSON.stringify(access.accepted)).not.toMatch(/salon|00123456|00987654/i);
  });
});
