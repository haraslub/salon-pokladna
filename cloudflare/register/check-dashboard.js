// Both browsers see only a disposable local Worker. Intercept every URL,
// including navigations, and never reach Google, Cloudflare or a tax service.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium, webkit } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { managed } from './admin-fixture.js';
import { paymentDate } from '../../register/payment-time.js';
import { stamp } from '../../reporting/stamp.js';
import { readArchive } from './recovery.js';
import { settings } from '../../register/settings.js';

const safari = process.argv.includes('--webkit');
const preview = process.argv.includes('--preview');
const t = await managed();
const browser = await (safari ? webkit : chromium).launch({ headless: !preview,
  ...(safari && process.env.SALON_WEBKIT && { executablePath: process.env.SALON_WEBKIT }) });
const errors = [], phoneCalls = [];
let paused = false;
let dropArchive = false;
let holdSession;
let decisions = 0;
async function session(operator = false) {
  const context = await browser.newContext({ viewport: { width: 360, height: 800 }, locale: 'cs-CZ',
    serviceWorkers: 'block', timezoneId: 'Europe/Prague', hasTouch: true });
  await context.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== t.origin) return route.abort();
    if (!operator && url.pathname.startsWith('/api/')) phoneCalls.push(url.pathname);
    if (url.pathname === '/admin/session' && holdSession) await holdSession.promise;
    if (url.pathname === '/api/decision') decisions++;
    if (url.pathname === '/cdn-cgi/access/logout') return route.fulfill({ status: 200, body: 'Signed out' });
    if (!operator && paused) return route.fulfill({ status: 403, body: '' });
    const headers = { ...operator ? t.login : t.manager };
    for (const [key, value] of Object.entries(req.headers())) {
      if (key.startsWith('x-salon') || ['origin', 'content-type'].includes(key)) headers[key] = value;
    }
    const reply = await t.mf.dispatchFetch(req.url(), { method: req.method(), body: req.postDataBuffer() ?? undefined,
      headers, redirect: 'manual' });
    if (url.pathname === '/admin/api/archive' && dropArchive) {
      dropArchive = false;
      await reply.arrayBuffer();
      return route.abort();
    }
    const output = Object.fromEntries(reply.headers);
    delete output['transfer-encoding'];
    delete output['content-encoding'];
    delete output['content-length'];
    await route.fulfill({ status: reply.status, headers: output, body: Buffer.from(await reply.arrayBuffer()) });
  });
  if (operator) await context.addInitScript(device => localStorage.setItem('salon:rehearsal:phone', device), t.device);
  const tab = await context.newPage();
  tab.setDefaultTimeout(11000);
  tab.on('pageerror', err => errors.push(err.message));
  await tab.clock.install({ time: new Date(t.now()) });
  await tab.goto(t.origin + (operator ? '/' : '/admin/'));
  return tab;
}

let page, phone;
const visible = (text, tab = page) => tab.getByText(text, { exact: true }).first().waitFor();
const tap = (name, tab = page) => tab.getByRole('button', { name, exact: typeof name === 'string' }).click();
const section = async id => {
  await page.getByLabel('Část správy').selectOption(id);
  await page.locator('main section').first().waitFor();
};
async function file(label) {
  const pending = page.waitForEvent('download');
  await tap(label);
  const result = await pending;
  return readFile(await result.path());
}
async function inspect(label) {
  await page.evaluate(() => document.fonts.ready);
  for (const [width, size] of [[320, 106], [320, 200], [390, 106]]) {
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate(size => { document.documentElement.style.fontSize = size + '%'; }, size);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), label + ' at ' + size);
  }
  if (process.argv.includes('--screens')) await page.screenshot({ path: '../../' + label + '.png', fullPage: true });
  if (!safari) {
    const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    assert.deepEqual(result.violations.map(v => [v.id, v.nodes[0].target]), [], label);
  }
}

async function accountingChecks({ sale, register, entry, csv }) {
  const report = async (data, expected = 'accepted') => {
    const at = t.now();
    const response = await t.request('/api/report', { register,
      entries: [{ ...data, createdAt: at, savedAt: at }] });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).status, expected);
  };
  await section('accounts');
  await page.locator('[type=file]').setInputFiles({ name: 'one.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await tap('Porovnat s DIS+');
  await visible('Záznamy souhlasí.');
  await report({ ...sale, id: 2, lines: [{ ...sale.lines[0], price: 9950 }], rounding: 50 });
  let downloads = 0;
  page.on('download', () => downloads++);
  for (const action of ['Stáhnout CSV', 'Stáhnout Excel', 'Porovnat s DIS+']) {
    const request = page.waitForResponse(r => r.url().endsWith('/admin/api/fresh'));
    await tap(action);
    assert.equal((await request).status(), 409);
    await visible('Záznamy se změnily. Obnovte stránku a zkontrolujte údaje.');
    assert.equal(await page.getByText('Záznamy souhlasí.').count(), 0);
  }
  assert.equal(downloads, 0);
  await tap('Obnovit');
  assert.equal((await file('Stáhnout CSV')).toString().trim().split('\n').length, 3);
  await section('prices');
  await tap(/Ošetření/);
  await page.getByLabel('Cena v Kč').fill('950');
  await tap('Uložit do návrhu');
  await report({ id: 3, type: 'refund', refunds: 2, method: 'cash', status: 'saved',
    lines: [{ index: 0, name: 'Ošetření', qty: 1, price: 9950 }], rounding: -50 });
  await tap('Poslat návrh do telefonu');
  await tap('Potvrdit');
  await visible('Ošetření · 950 Kč');
  await section('sales');
  await page.locator('summary').first().click();
  const refund = await page.locator('details').first().innerText();
  for (const amount of ['−100 Kč', '−99,50 Kč', '−0,50 Kč']) assert.ok(refund.includes(amount), refund);
  t.service.plans.push({ pok: entry.pok });
  await report({ ...sale, id: 4 }, 'review');
  await section('reports');
  await visible('Nalezeno · 1');
  await page.getByLabel('Filtr').selectOption('pending');
  await visible('Nalezeno · 0');
  await section('overview');
  await visible('Vyžaduje kontrolu EET · 1');
}

try {
  const opened = await (await t.request('/api/open', { join: true })).json();
  const { register } = opened;
  const at = t.now();
  const sale = { id: 1, method: 'cash', type: 'sale', status: 'saved', corrects: null, createdAt: at, savedAt: at,
    lines: [{ itemId: 1, name: 'Ošetření', qty: 1, price: 80000 }] };
  const entry = await (await t.request('/api/report', { register, entries: [sale] })).json();
  assert.equal(entry.status, 'accepted');
  holdSession = Promise.withResolvers();
  page = await session();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  holdSession.resolve();
  holdSession = null;
  if (preview) {
    await page.setViewportSize({ width: 1230, height: 880 });
    await page.waitForEvent('close', { timeout: 0 });
  } else {
    await visible('Dnešní tržby');
    await inspect('dashboard');
    await page.setViewportSize({ width: 1280, height: 900 });
    if (process.argv.includes('--screens')) await page.screenshot({ path: '../../desktop.png' });
    await page.getByRole('link', { name: 'Ukázat pokladnu' }).click();
    await visible('Výběr položek');
    if (process.argv.includes('--screens')) await page.screenshot({ path: '../../presentation.png' });
    await tap(/Ošetření/);
    await tap(/Hotově/);
    await tap('Potvrdit prodej');
    await visible('Uloženo nanečisto');
    await page.getByRole('link', { name: /Zpět do správy/ }).click();
    await visible('Dnešní tržby');
    assert.deepEqual(phoneCalls, []);
    assert.equal(t.service.requests.length, 1);
    await page.setViewportSize({ width: 360, height: 800 });
    await section('sales');
    await page.locator('summary').first().click();
    await visible(entry.pok);
    await tap('Zobrazit pokusy o odeslání');
    await inspect('sales');
    await section('reports');
    await visible('Odesílání do EET');
    await section('accounts');
    await inspect('accounts');
    assert.ok((await file('Stáhnout CSV')).toString().includes(entry.pok));
    assert.equal((await file('Stáhnout Excel')).subarray(0, 2).toString(), 'PK');
    const csv = 'id_pokl;porad_cis;dat_trzby;celk_trzba;pok\n' + [register, 1, stamp(at), '800', entry.pok].join(';');
    await page.getByLabel('Den v Praze').fill(paymentDate(at));
    await page.locator('[type=file]').setInputFiles({ name: 'check.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await tap('Porovnat s DIS+');
    await visible('Záznamy souhlasí.');
    await section('backup');
    dropArchive = true;
    await tap('Stáhnout šifrovanou zálohu');
    await visible('Záloha není ověřená.');
    await section('overview');
    await visible('Připravte aktuální zálohu.');
    await section('backup');
    await page.evaluate(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (key.endsWith(':last-file')) throw new Error('Storage unavailable');
        return set.call(this, key, value);
      };
    });
    const backup = await file('Stáhnout šifrovanou zálohu');
    const choose = buffer => page.locator('[type=file]').setInputFiles({
      name: 'copy.salon', mimeType: 'application/octet-stream', buffer
    });
    await choose(backup.subarray(1));
    await tap('Ověřit soubor');
    await visible('Soubor se neshoduje.');
    assert.equal((await (await t.admin('overview')).json()).backup.verified, undefined);
    assert.equal(readArchive(backup, settings('rehearsal', t.env)).all.net, 80000);
    await page.locator('[type=file]').setInputFiles({ name: 'backup.salon', mimeType: 'application/octet-stream', buffer: backup });
    await tap('Ověřit soubor');
    await visible('Soubor je shodný s připravenou zálohou.');
    await inspect('backup');
    await section('overview');
    await visible('Bez aktuálních upozornění');
    await section('certificate');
    await visible('Platnost certifikátu');
    await section('diagnostics');
    await visible('Hlášení z telefonu');
    await inspect('diagnostics');
    await section('prices');
    await tap(/Ošetření/);
    await page.getByLabel('Cena v Kč').fill('900');
    await tap('Uložit do návrhu');
    const submit = async () => {
      await tap('Poslat návrh do telefonu');
      await tap('Potvrdit');
      await visible('V telefonu otevřete Nastavení → Správa → Změny od správce a zkontrolujte návrh.');
    };
    await submit();
    await visible('Návrh');
    await tap('Stáhnout návrh zpět');
    await tap('Potvrdit');
    await visible('Přidat položku');
    // Reorder only, without changing the set of favourites.
    await page.getByRole('button', { name: 'Výš' }).first().click();
    await submit();
    phone = await session(true);
    await tap('Otevřít pokladnu', phone);
    const openProposal = async () => {
      await tap('Nastavení', phone);
      await tap('Správa', phone);
      await tap('Změny od správce', phone);
      await visible('Pokračovat', phone);
    };
    await openProposal();
    const [before, after] = await phone.locator('main .sheet').allInnerTexts();
    assert.match(before, /1\. Ošetření/);
    assert.match(after, /1\. Krém/);
    await tap('Odmítnout návrh', phone);
    await tap('Potvrdit odmítnutí', phone);
    await visible('Výběr položek', phone);
    await tap('Obnovit');
    await visible('Přidat položku');
    await tap(/Ošetření/);
    await page.getByLabel('Cena v Kč').fill('900');
    await tap('Uložit do návrhu');
    await submit();
    const approve = async () => {
      await openProposal();
      const next = phone.getByRole('button', { name: 'Pokračovat' });
      await next.scrollIntoViewIfNeeded();
      const rect = await next.boundingBox();
      const touch = () => phone.touchscreen.tap(Math.round(rect.x + rect.width / 2), Math.round(rect.y + rect.height / 2));
      const prior = decisions;
      await touch();
      await phone.waitForTimeout(140);
      await touch();
      await phone.waitForTimeout(420);
      assert.equal(decisions, prior);
      // A repeated tap may have returned to the proposal.
      if (await next.isVisible()) await tap('Pokračovat', phone);
      await tap('Potvrdit změnu', phone);
      await visible('Výběr položek', phone);
    };
    const synced = phone.waitForResponse(r => r.url().endsWith('/api/book') && r.ok());
    await Promise.all([approve(), synced]);
    await phone.getByRole('button', { name: /Ošetření.*900/ }).waitFor();
    await section('settings');
    await page.getByLabel('Jméno nebo firma').fill('Salon po změně');
    await page.getByLabel('Český účet nebo IBAN').fill('');
    await submit();
    await approve();
    const profile = await (await t.request('/api/open', { join: false })).json();
    assert.equal(profile.seller.name, 'Salon po změně');
    assert.equal(profile.iban, null);
    await tap('Pomoc', phone);
    await tap('Sdílet hlášení', phone);
    await tap('Poslat kroky správci', phone);
    await visible('Kroky odeslány správci.', phone);
    await section('diagnostics');
    await visible('Hlášení z telefonu');
    assert.match(await page.locator('section').first().innerText(), /otevření/);
    assert.equal(profile.formerSellers[0].seller.name, opened.seller.name);
    await accountingChecks({ sale, register, entry, csv });
    await section('access');
    await tap('Pozastavit prodej');
    await tap('Potvrdit');
    await visible('Uvolnit pokladnu');
    await inspect('access');
    const second = await page.context().newPage();
    second.setDefaultTimeout(11000);
    await second.clock.install({ time: new Date(t.now()) });
    await second.goto(t.origin + '/admin/');
    await visible('Dnešní tržby', second);
    await page.bringToFront();
    await page.getByRole('link', { name: 'Odhlásit se' }).click();
    await second.bringToFront();
    await visible('Přihlásit se znovu', second);
    assert.equal(await second.locator('main').count(), 0);
    await second.close();
    page = await session();
    await visible('Dnešní tržby');
    await page.clock.fastForward(13 * 3600000);
    await visible('Přihlásit se znovu');
    page = await session();
    await visible('Dnešní tržby');
    paused = true;
    await tap('Obnovit');
    await visible('Přihlásit se znovu');
    assert.deepEqual(errors, []);
    console.log((safari ? 'WebKit' : 'Chromium') + ' · dashboard, isolated demo, files and paired approval passed.');
  }
} catch (error) {
  for (const tab of [page, phone]) if (tab && !tab.isClosed()) console.error((await tab.locator('body').innerText()).slice(0, 750));
  console.error(errors);
  throw error;
} finally { await browser.close(); await t.close(); }
