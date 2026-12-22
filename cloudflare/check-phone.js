// Two disposable Chromium contexts, the actual bundled Worker and its
// SQLite journal. Only the Access sign-in boundary is simulated here.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { chromium } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { PNG } from 'pngjs';
import jsQR from 'jsqr';

export async function checkPhone(mf, origin, operator, helper, qr = false) {
  const access = new Map();
  const errors = [];
  let renew = false;
  let renewals = 0;
  let address;
  const server = createServer(async (req, res) => {
    try {
      const identity = access.get(req.headers.cookie);
      if (!identity || req.headers.host !== new URL(address).host || !req.url.startsWith('/')) {
        return res.writeHead(403).end();
      }
      if (renew && identity === operator) {
        if (req.url !== '/signin') return res.writeHead(302, { location: '/signin' }).end();
        renew = false;
        renewals++;
      }
      // Translate loopback to the Worker's test origin. Pass the phone's
      // API headers through untouched, including its selected profile.
      const headers = { 'cf-access-jwt-assertion': identity['cf-access-jwt-assertion'] };
      for (const key of ['content-type', 'x-salon', 'x-salon-profile']) {
        if (req.headers[key]) headers[key] = req.headers[key];
      }
      if (req.headers.origin === address) headers.origin = origin;
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const reply = await mf.dispatchFetch(origin + req.url, {
        method: req.method, headers, redirect: 'manual', body: chunks.length ? Buffer.concat(chunks) : undefined
      });
      const fields = Object.fromEntries(reply.headers);
      if (fields.location) {
        assert.equal(fields.location, origin + '/');
        fields.location = '/';
      }
      const bytes = Buffer.from(await reply.arrayBuffer());
      delete fields['transfer-encoding'];
      delete fields['content-encoding'];
      res.writeHead(reply.status, { ...fields, 'content-length': bytes.length }).end(bytes);
    } catch (error) {
      errors.push(error.name);
      res.writeHead(500).end();
    }
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  address = 'http://127.0.0.1:' + server.address().port;
  let browser;
  async function phone(identity) {
    const value = randomBytes(16).toString('hex');
    access.set('trial=' + value, identity);
    const page = await browser.newPage({
      viewport: { width: 360, height: 740 }, locale: 'cs-CZ', isMobile: true, hasTouch: true
    });
    await page.context().addCookies([{ name: 'trial', value, url: address, httpOnly: true }]);
    page.on('pageerror', error => errors.push(error.name));
    page.setDefaultTimeout(18000);
    await page.goto(address);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    const tap = name => page.getByRole('button', { name, exact: typeof name === 'string' }).tap();
    return { page, tap };
  }
  try {
    browser = await chromium.launch();
    const { page, tap } = await phone(operator);
    if (qr) {
      await tap('Nastavení');
      await tap('Správa');
      await tap('Účet pro QR platby');
      await page.getByLabel('Číslo účtu nebo IBAN').fill('19-123/9999');
      await tap('Zkontrolovat účet');
      await tap('Účet souhlasí');
      await tap('Prodej');
    }
    await tap(/Ošetření/);
    await tap(qr ? 'QR platba' : 'Hotově');
    if (qr) {
      const pixels = PNG.sync.read(await page.locator('canvas').screenshot());
      const decoded = jsQR(new Uint8ClampedArray(pixels.data), pixels.width, pixels.height);
      assert.equal(decoded?.data, 'SPD*1.0*ACC:CZ3699990000190000000123*AM:800.00*CC:CZK');
      await tap('Zpět ke kontrole');
    }
    renew = true;
    await tap('Potvrdit prodej');
    await page.getByRole('dialog').waitFor();
    const [accepted] = await Promise.all([
      page.waitForResponse(reply => reply.url() === address + '/api/report' && reply.status() === 200),
      tap('Přihlásit znovu')
    ]);
    assert.equal(renewals, 1);
    const sale = accepted.request().postDataJSON();
    assert.deepEqual(Object.keys(sale).sort(), ['at', 'cents', 'kind', 'parent', 'register', 'sequence']);
    assert.equal(sale.cents, 80000);
    assert.equal(sale.sequence, 1);
    await tap('Účtenky');
    await tap('Nastavení');
    await tap('Správa');
    await page.getByText('Test EET potvrzen u všech záznamů.').waitFor();
    await tap('Účtenky');
    assert.equal(await page.locator('.sum strong').textContent(), '800 Kč');
    if (qr) {
      await tap('Převody ke kontrole · 1');
      await tap(/Prodej č. 1/);
      await tap('Ano, přišly');
      await page.getByText('Hotovo. Další převody tu nejsou.').waitFor();
      await tap('Účtenky');
      await tap('Nastavení');
      await tap('Správa');
      await tap('Export pro účetní');
      const [file] = await Promise.all([page.waitForEvent('download'), tap('Stáhnout Excel')]);
      const sheets = unzipSync(await readFile(await file.path()));
      assert.ok(sheets['xl/worksheets/sheet5.xml']);
      const strings = strFromU8(sheets['xl/sharedStrings.xml']);
      assert.match(strings, /Přijetí ověřeno ručně/);
      assert.match(strings, /Test EET potvrzen/);
      assert.doesNotMatch(strings, /CZ\d{22}|19-123\/9999/);
      console.log('The decoded test QR, receipt and five-sheet export agree. No bank contact.');
    }
    await tap('Nastavení');
    await tap('Správa');
    assert.equal(await page.getByText('Přečíst hlášení').count(), 0);
    await tap('Pomoc');
    await tap('Sdílet hlášení');
    await tap('Odeslat hlášení');
    const code = await page.locator('.amount').textContent();
    const other = await phone(helper);
    await other.tap('Nastavení');
    await other.tap('Správa');
    await other.tap('Přečíst hlášení');
    await other.page.getByLabel('Kód hlášení').fill(code);
    await other.tap('Načíst hlášení');
    await other.page.getByRole('list').getByText('Test EET potvrzen', { exact: true }).waitFor();
    await other.tap('Zavřít hlášení');
    assert.deepEqual(errors, []);
    console.log('Mobile sign-in resumed one sale. The separate helper opened its voluntary report.');
    return { sale, res: new Response(await accepted.body(), { status: accepted.status() }) };
  } finally {
    await browser?.close();
    server.close();
    server.closeAllConnections();
  }
}
