// Playwright on loopback. Real installable assets and Worker, isolated
// SQLite database, fake Google and authority. No public traffic.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { strFromU8, unzipSync } from 'fflate';
import { PNG } from 'pngjs';
import jsQR from 'jsqr';
import { sandbox, token } from './sandbox.js';
import { activation, settings } from '../../register/settings.js';
import { closedSigner } from '../../register/signing.js';
import { readArchive } from './recovery.js';
import { moneyJourney } from './money-phone.js';
import { limitJourney } from './limit-phone.js';
import { volumeJourney } from './volume-phone.js';
import { afterMidnight, interruptionJourney } from './interruption-phone.js';
import { walkthroughJourney } from './walkthrough-phone.js';

const stage = process.argv.includes('--rehearsal') ? 'rehearsal' : 'live';
const engine = process.argv.includes('--webkit') ? 'webkit' : 'chromium';
const live = stage === 'live';
const journeys = new Map([
  ['--volume', volumeJourney], ['--interruption', interruptionJourney], ['--walkthrough', walkthroughJourney],
  ['--tiles', walkthroughJourney],
  ['--money', moneyJourney], ['--limits', limitJourney], ['--cash-only', null]
]);
const flags = process.argv.slice(2).filter(flag => !['--rehearsal', '--webkit', '--screens'].includes(flag));
if (flags.length > 1 || (flags.length && !journeys.has(flags[0]))) throw new Error('Choose one known journey');
const run = journeys.get(flags[0]);
const tiles = flags[0] === '--tiles';
const volume = run === volumeJourney;
const interruption = run === interruptionJourney;
if (!live && (interruption || volume)) throw new Error('This journey requires the January build.');
if (live && run === walkthroughJourney) throw new Error('The walkthrough requires --rehearsal.');
const suite = await sandbox({ stage, ...(volume && { at: Date.parse('2027-12-31T12:00:00Z') }),
  ...(interruption && { at: afterMidnight }) });
const { mf, origin, login, now, service } = suite;
const key = 'fixture=' + token();
let online = true;
let address;
const errors = [];
let loggedIn = true;
let loseReply = false;
let failOpen = false;
let failBackup = false;
let failBook = false;
const backupFailures = [];
const server = createServer(async (req, res) => {
  try {
    if (!address || req.headers.host !== new URL(address).host || !req.url.startsWith('/') ||
        req.headers.cookie !== key) return res.writeHead(403).end();
    if (req.url === '/cdn-cgi/access/logout') {
      loggedIn = false;
      return res.writeHead(200).end();
    }
    if (req.url === '/signin') loggedIn = true;
    if (!online || (failOpen && req.url === '/api/open')) return res.writeHead(503).end();
    if (failBackup && req.url === '/api/archive') return res.writeHead(503).end();
    if (failBook && req.url === '/api/book') return res.writeHead(503).end();
    const headers = loggedIn ? { ...login } : {};
    for (const name of ['x-salon', 'x-salon-profile', 'x-salon-device', 'content-type']) {
      if (req.headers[name]) headers[name] = req.headers[name];
    }
    if (req.headers.origin === address) headers.origin = origin;
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const reply = await mf.dispatchFetch(origin + req.url, { headers, method: req.method,
      body: chunks.length ? Buffer.concat(chunks) : undefined, redirect: 'manual' });
    const output = Object.fromEntries(reply.headers);
    if (output.location) {
      assert.equal(output.location, origin + '/');
      output.location = '/';
    }
    const bytes = Buffer.from(await reply.arrayBuffer());
    if (tiles && req.url === '/api/backup-failed') {
      backupFailures.push({ body: JSON.parse(Buffer.concat(chunks)), status: reply.status, reply: JSON.parse(bytes) });
    }
    // Break only the final hop, after the real local Worker has committed
    // and read the authority reply. The phone cannot know the outcome.
    if (loseReply && req.url === '/api/report' && reply.status === 200) {
      loseReply = false;
      return res.writeHead(503).end();
    }
    delete output['transfer-encoding'];
    delete output['content-encoding'];
    res.writeHead(reply.status, { ...output, 'content-length': bytes.length }).end(bytes);
  } catch (error) {
    errors.push(error.name);
    res.writeHead(500).end();
  }
}).listen(0, '127.0.0.1');
await once(server, 'listening');
address = 'http://127.0.0.1:' + server.address().port;
const temp = fileURLToPath(new URL('../../.cache/', import.meta.url));
const options = engine === 'webkit' && process.env.SALON_WEBKIT ?
  { executablePath: process.env.SALON_WEBKIT } : {};
let browser;
let page;
const tap = name => page.getByRole('button', { name, exact: typeof name === 'string' }).tap();
const visible = text => page.getByText(text, { exact: true }).first().waitFor({ state: 'visible' });
const confirmed = live ? 'EET potvrzeno' : 'Zkouška potvrzena úřadem';
const confirmation = live ? 'Peníze jsem převzala' : 'Potvrdit zkoušku';
// The home screen shows exceptions only. Verify saved confirmations via Správa.
async function confirmedAfterRestart() {
  await visible('Výběr položek');
  await tap('Nastavení');
  await tap('Správa');
  await visible('EET potvrzeno u všech záznamů.');
  await tap('Prodej');
}
async function inspect(name, axe = true) {
  const shot = process.argv.includes('--screens');
  const normal = { width: 360, height: 740 };
  await page.evaluate(() => document.fonts.ready);
  for (const [width, size] of [[320, 125], [360, 125], [412, 125], [320, 250]]) {
    await page.setViewportSize({ width, height: 740 });
    await page.evaluate(size => { document.documentElement.style.fontSize = size + '%'; }, size);
    const problems = await page.evaluate(() => {
      const bad = Array.from(document.querySelectorAll('button, input, summary, h1:not(.sr), .notice, .amount, .payment-code'))
        .filter(el => el.getClientRects().length && (el.getBoundingClientRect().right > innerWidth + 1 ||
          el.getBoundingClientRect().left < -1 || el.scrollWidth > el.clientWidth + 2))
        .map(el => el.tagName + '.' + el.className);
      if (document.documentElement.scrollWidth > innerWidth) bad.push('page width');
      if (/(?:^|\s)(false|undefined|null)(?:$|\s)/.test(document.body.innerText)) bad.push('template leak');
      if (document.body.classList.contains('live') && /nanečisto|zkouška|cvičné|testu EET/i.test(document.body.innerText)) {
        bad.push('trial labels');
      }
      return bad;
    });
    if (shot || problems.length) {
      await page.evaluate(() => scrollTo(0, 0));
      await page.screenshot({ fullPage: true, path: temp + [stage, engine, name, width, size].join('-') + '.png' });
    }
    assert.deepEqual(problems, [], name + ' at ' + width + '/' + size + ' ' + problems.join(' '));
  }
  await page.setViewportSize(normal);
  await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
  if (axe && engine === 'chromium') {
    const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    assert.deepEqual(result.violations.map(v => v.id + ' ' + v.nodes.map(n => n.target.join(' ')).join(',')), [], name);
  }
  console.log(engine + ' · ' + stage + ' · ' + name);
}

async function newPhone() {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, locale: 'cs-CZ',
    timezoneId: 'Europe/Prague', isMobile: true, hasTouch: true });
  // Capture the exact file destined for the system picker, never deliver it.
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'canShare', { value: data =>
      data.files.length === 1 && data.files[0] instanceof File && data.files[0].type === 'application/pdf' });
    Object.defineProperty(navigator, 'share', { value: async data => {
      if (Object.keys(data).join() !== 'files' || !navigator.canShare(data) || window.sharedReceipt) {
        throw new Error('Expected only one PDF');
      }
      window.sharedReceipt = data.files[0];
    } });
  });
  await context.addCookies([{ name: 'fixture', value: key.slice(key.indexOf('=') + 1), url: address, httpOnly: true }]);
  await openTab(context);
}

async function openTab(context) {
  page = await context.newPage();
  page.on('pageerror', error => errors.push(error.name + ' ' + error.message.slice(0, 120)));
  page.setDefaultTimeout(volume ? 130000 : 13000);
  await page.clock.setFixedTime(new Date(now()));
  await page.goto(address);
}

async function downloaded(label) {
  const event = page.waitForEvent('download');
  await tap(label);
  const download = await event;
  const bytes = await readFile(await download.path());
  await download.delete();
  return bytes;
}

// Check both rendering paths independently, including shared files from WebKit.
async function printReceipt(number, ...expected) {
  const compact = text => text.normalize('NFC').replace(/\s/gu, '').replaceAll('−', '-');
  const required = ['Fiktivní salon', 'Ukázková 1, Praha', 'IČO 00000000', 'Účtenka č. ' + number,
    live ? '3. 1. 2027' : '22. 12. 2026', 'Celkem', 'Pokladna ' + JSON.parse(suite.env.REGISTER).register, ...expected];
  const check = text => {
    for (const field of required) assert.ok(compact(text).includes(compact(field)), 'Missing ticket field ' + field);
    assert.equal(compact(text).includes('ZKOUŠKA·NEPLATNÉ'), !live);
    for (const field of ['Opravit cenu', 'Sdílet účtenku', 'Vytisknout', 'Uloženo', 'Účtenky', 'CZ369999',
      'example.invalid', 'Přijetí ověřeno ručně', 'Kontrola', 'Další', confirmed, ...service.results.values()]) {
      assert.ok(!compact(text).includes(compact(field)), 'An internal control or private detail was printed');
    }
  };
  const checkPdf = (pdf, label) => {
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
    const text = spawnSync('pdftotext', ['-layout', '-', '-'], { input: pdf, encoding: 'utf8' });
    if (text.error?.code === 'ENOENT') return console.log('Poppler unavailable. PDF text check skipped.');
    assert.equal(text.status, 0, 'Cannot read test PDF');
    check(text.stdout);
    assert.equal(text.stdout.split('\f').filter(part => part.trim()).length, 1);
    console.log(label + ' PDF checked for receipt ' + number + '.');
  };
  await tap('Sdílet účtenku');
  const shared = await page.evaluate(async () => {
    const file = window.sharedReceipt;
    delete window.sharedReceipt;
    return { name: file.name, bytes: Array.from(new Uint8Array(await file.arrayBuffer())) };
  });
  assert.equal(shared.name, (live ? '' : 'zkouska-') + 'uctenka-' + number + '.pdf');
  const bytes = Buffer.from(shared.bytes);
  if (process.argv.includes('--screens')) {
    await writeFile(temp + stage + '-' + engine + '-receipt-' + number + '.pdf', bytes);
  }
  checkPdf(bytes, 'Shared');
  await page.emulateMedia({ media: 'print' });
  try {
    check(await page.locator('body').innerText());
    assert.equal(await page.locator('button:visible').count(), 0);
    if (engine === 'chromium') {
      const pdf = await page.pdf({ format: 'A4', tagged: true, printBackground: true });
      checkPdf(pdf, 'Print');
    }
  } finally { await page.emulateMedia({ media: 'screen' }); }
}

async function offlineBacklog(active) {
  // The key service stops while the phone is away. Existing receipts
  // should still reach the journal, but there must be no new checkout.
  const signer = { ...suite.privateEnv };
  online = false;
  await page.context().setOffline(true);
  for (let i = 0; i < 3; i++) {
    await tap('Nový prodej');
    await tap(/Péče o oči/);
    await tap('Hotově');
    await tap(confirmation);
    await visible('EET čeká na spojení. Prodej neopakujte.');
  }
  assert.equal(service.requests.length, 1);
  await suite.change({}, closedSigner());
  online = true;
  await page.context().setOffline(false);
  await page.evaluate(async () => {
    window.phoneTest = await import('./connection.js');
    await (await import('./report.js')).flush();
  });
  await page.waitForFunction(() => window.phoneTest.profile.count === 4);
  assert.equal(await page.evaluate(() => window.phoneTest.profile.condition), 'certificate');
  assert.equal(service.requests.length, 1);
  await tap('Nový prodej');
  await visible('Pokladnu je potřeba obnovit. Zavolejte podpoře.');
  await tap('Nastavení');
  await tap('Správa');
  await tap('Záloha dat');
  const copy = readArchive(await downloaded('Stáhnout zálohu'), settings(stage, active));
  assert.equal(copy.all.count, 4);
  assert.equal(copy.all.waiting, 0); // No bank transfers are awaiting a manual check.
  assert.deepEqual(copy.rows.map(row => row.report), ['EET potvrzeno', ...Array(3).fill('Čeká na EET')]);
  assert.ok(copy.rows.slice(1).every(row => !row.evidence.pok && !row.evidence.received));
  assert.equal(copy.all.net, 128000);
  assert.equal(service.requests.length, 1);
  await suite.change({}, signer);
  await page.reload();
  await visible('Výběr položek');
  await page.evaluate(async () => { window.phoneTest = await import('./connection.js'); });
  await page.waitForFunction(() => {
    const { answers } = window.phoneTest;
    return answers.size === 4 && [...answers.values()].every(answer => answer.status === 'accepted');
  });
  assert.deepEqual(service.requests.map(r => r.sale.porad_cis).sort(), ['1', '2', '3', '4']);
}

async function cashOnly(active) {
  await tap('Přidat první službu');
  await page.locator('#name').fill('Péče o oči');
  await page.locator('#price').fill('320');
  assert.ok(await page.locator('#favourite').isChecked());
  const saved = page.waitForResponse(r => r.url().endsWith('/api/book') && r.ok());
  await tap('Uložit');
  await saved;
  await tap('Prodej');
  await tap('Údaje na účtence');
  await visible('Fiktivní salon');
  assert.equal(await page.getByText('Zkontrolovat QR kód').count(), 0);
  assert.equal(service.requests.length, 0);
  await suite.change(active);
  await page.reload();
  await visible('Výběr položek');
  assert.equal(await page.getByText('Ošetření').count(), 0);
  await inspect('cash-only');
  await tap(/Péče o oči/);
  assert.equal(await page.getByText('QR').count(), 0);
  assert.ok(await page.locator('.payments .cash').evaluate(button =>
    button.offsetWidth === button.parentElement.clientWidth));
  await tap('Hotově');
  await tap(confirmation);
  await visible(confirmed);
  assert.equal(service.requests.length, 1);
  assert.equal(service.requests[0].sale.celk_trzba, '320.00');
  await offlineBacklog(active);
  // Two real-looking sales, one conflicting issuer code. Do not offer
  // the rejection retry, infer settlement or ask for another payment.
  const [firstCode] = service.results.values();
  service.plans.push({ pok: firstCode.toUpperCase() });
  await tap(/Péče o oči/);
  await tap('Hotově');
  await tap(confirmation);
  await visible('Záznam nesouhlasí. Prodej neopakujte. Zavolejte podpoře.');
  await tap('Pomoc');
  await visible('Záznamy nesouhlasí. Prodej neopakujte. Zavolejte podpoře.');
  assert.equal(await page.getByText('Po opravě nastavení').count(), 0);
  assert.equal(await page.getByText('Zkusit spojení znovu').isVisible(), false);
  await inspect('confirmation-review');
  await page.reload();
  await visible('Záznamy nesouhlasí. Prodej neopakujte. Zavolejte podpoře.');
  assert.equal(service.requests.length, 5);
  assert.deepEqual(errors, []);
  console.log('Empty register, first service, automatic favourite and cash-only checkout passed.');
}

async function journey() {
  const active = { ...suite.env };
  const empty = process.argv.includes('--cash-only');
  if (empty) {
    active.REGISTER = JSON.stringify({ ...JSON.parse(active.REGISTER), iban: null });
    active.PRICES = JSON.stringify({ items: [], favourites: [], nextItem: 1 });
    active.SALON_GATE = activation(active);
  }
  await suite.change({ ...active, SALON_GATE: 'closed' });
  await newPhone();
  await visible('Vítejte v Salonu');
  await inspect('welcome');
  await tap('Otevřít pokladnu');
  await visible('Příprava pokladny');
  await inspect(empty ? 'empty' : 'preparation');
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  if (empty) return cashOnly(active);
  await tap('Údaje na účtence');
  await visible('Fiktivní salon');
  await tap('Zkontrolovat QR kód');
  await visible('V bance porovnejte účet a 1 Kč. Pak platbu zrušte.');
  await inspect('check-account');
  await suite.change(active);
  await page.reload();
  await visible('Výběr položek');
  await inspect('home');
  await visible(live ? 'Pokladna' : 'Zkouška EET');
  await visible('Pomoc');
  assert.equal(await page.getByText('Správa').count(), 0);
  assert.equal(service.requests.length, 0);
  await tap(/Ošetření/);
  await inspect('basket');
  await tap('Hotově');
  await inspect('cash');
  await tap(confirmation);
  await visible(confirmed);
  assert.equal(service.requests.length, 1);
  await inspect('saved');
  await tap('Účtenka č. 1');
  await visible('Fiktivní salon');
  await visible('Sdílet účtenku');
  await inspect('receipt');
  await printReceipt(1, 'Ošetření', '800 Kč', 'Hotově');
  await tap('Prodej');
  await tap(/Ošetření/);
  await tap('Přidat další položku');
  await tap(/Krém/);
  await tap('Upravit');
  await tap('Více · Krém');
  await tap('QR');
  const pixelData = await page.locator('canvas').evaluate(canvas => canvas.toDataURL().split(',')[1]);
  const image = PNG.sync.read(Buffer.from(pixelData, 'base64'));
  const decoded = jsQR(new Uint8ClampedArray(image.data), image.width, image.height);
  assert.equal(decoded?.data, 'SPD*1.0*ACC:CZ3699990000190000000123*AM:1300.00*CC:CZK');
  await inspect('qr');
  assert.equal(service.requests.length, 1);
  await tap(live ? 'Platba zadána' : 'Potvrdit zkoušku');
  await visible(confirmed);
  await visible('Přijetí neověřeno');
  await inspect('transfer-result');
  await tap('Kontrola převodu');
  await inspect('bank');
  await tap('Ano, přišly');
  await tap('Další');
  await tap('Kontrola');
  await visible('Přijetí ověřeno ručně');
  await tap('Zpět');
  await printReceipt(2, 'Ošetření', 'Krém', '1 300 Kč', 'QR', 'Převod ověřte v bance.');
  assert.equal(service.requests.length, 2);
  await tap('Účtenky');
  await visible('2 100 Kč');
  await inspect('overview');
  await tap('Nastavení');
  assert.equal(await page.getByText('Export pro účetní').count(), 0);
  await tap('Správa');
  await inspect('tools');
  await tap('Nastavení');
  await tap('Správa');
  await tap('Export pro účetní');
  await inspect('export');
  const csv = (await downloaded('Stáhnout CSV')).toString('utf8');
  assert.ok(csv.includes(live ? '"EET"' : '"ZKOUŠKA S ÚŘADEM"'));
  for (const pok of service.results.values()) assert.ok(csv.includes(pok));
  assert.ok(csv.includes('1300,00') && csv.includes('Přijetí ověřeno ručně') && !csv.includes('CZ3699'));
  const excel = unzipSync(await downloaded('Stáhnout Excel'));
  const xml = Object.values(excel).map(data => strFromU8(data)).join(' ');
  for (const pok of service.results.values()) assert.ok(xml.includes(pok));
  assert.ok(xml.includes('Ošetření') && !xml.includes('CZ3699'));
  await tap('Prodej');
  await tap('Jiná částka');
  await page.locator('#name').fill('Péče o pleť');
  await page.locator('#price').fill('99,50');
  await page.locator('#price').press('Enter');
  const announced = async amount => {
    await page.waitForFunction(value =>
      document.querySelector('#announcement').textContent.replaceAll('\u00a0', ' ') === 'Celkem ' + value + ' Kč', amount);
  };
  await announced('99,50');
  await tap('Hotově');
  await visible('Zaokrouhlení');
  await visible('0,50 Kč');
  await visible('100 Kč');
  await announced('100');
  await tap('Upravit prodej');
  await announced('99,50');
  await tap('QR');
  await announced('99,50');
  await tap('Upravit prodej');
  await tap('Hotově');
  await announced('100');
  await inspect('cash-rounded');
  online = false;
  await page.context().setOffline(true);
  await tap(confirmation);
  await visible('EET čeká na spojení. Prodej neopakujte.');
  await visible('Připojte telefon k internetu. Nechte Salon otevřený, dokud se prodej neuloží i na serveru.');
  assert.equal(service.requests.length, 2);
  await inspect('pending', false);
  await tap('Účtenka č. 3');
  await printReceipt(3, 'Péče o pleť', '99,50 Kč', 'Zaokrouhlení', '0,50 Kč', '100 Kč', 'Hotově');
  assert.equal(service.requests.length, 2);
  await page.reload();
  await visible('Výběr položek');
  await visible('Čeká na EET · 1. Prodeje neopakujte.');
  online = true;
  await page.context().setOffline(false);
  await confirmedAfterRestart();
  await tap('Účtenky');
  assert.equal(service.requests.length, 3);
  assert.equal(service.requests[2].sale.celk_trzba, '100.00');
  await tap(/Prodej č. 3/);
  await visible('Zaokrouhlení');
  await visible('100 Kč');
  await inspect('rounded-receipt');
  await printReceipt(3, 'Péče o pleť', '99,50 Kč', 'Zaokrouhlení', '0,50 Kč', '100 Kč', 'Hotově');
  await tap('Nastavení');
  await inspect('settings');
  await tap('Návod');
  await inspect('guide');
  if (process.argv.includes('--print-guide') && engine === 'chromium' && live) {
    await page.emulateMedia({ media: 'print' });
    await page.pdf({ path: temp + 'salon-pokladna.pdf', format: 'A4', printBackground: true, tagged: true,
      margin: { top: '12mm', right: '16mm', bottom: '12mm', left: '16mm' } });
    await page.emulateMedia({ media: 'screen' });
  }
  await tap('Zpět k prodeji');
  await tap('Nastavení');
  await tap('Správa');
  await tap('Diagnostika');
  await visible('Kontrola evidence');
  await visible('Certifikát obnovuje správce.');
  await visible('Zprávy správci jsou vypnuté.');
  const preview = await page.locator('#support-preview').innerText();
  assert.ok(!preview.includes('Kontrola evidence') && !preview.includes('Zprávy správci'));
  await inspect('operations');
  await tap('Zpět');
  await tap('Záloha dat');
  await inspect('archive');
  const copy = await downloaded('Stáhnout zálohu');
  const report = readArchive(copy, settings(stage, suite.env));
  assert.equal(report.all.net, 220000);
  assert.equal(report.rows[2].entry.rounding, 50);
  assert.equal(report.all.waiting, 0);
  assert.equal(report.rows.length, 3);
  assert.equal(report.history[0].result, 'matched');
  for (const pok of service.results.values()) assert.ok(report.rows.some(row => row.evidence.pok === pok));
  assert.ok(!copy.includes('Ošetření') && !copy.includes('CZ3699') && !copy.includes(suite.env.RECOVERY_KEY));
  await tap('Zpět k prodeji');
  await tap('Nastavení');
  await tap('Odhlásit se');
  await tap('Ano, odhlásit se');
  await visible('Odhlášeno.');
  await tap('Přihlásit přes Google');
  await confirmedAfterRestart();
  await tap('Účtenky');
  await visible('2 200 Kč');
  await suite.change({ SALON_GATE: 'closed' });
  await page.reload();
  await visible('Pokladna je pozastavená. Zavolejte podpoře.');
  await inspect('paused');
  const old = page;
  await newPhone();
  await tap('Otevřít pokladnu');
  await visible('Salon je nastavený pro jiný telefon.');
  await page.context().close();
  const next = { ...active, PHONE_GENERATION: '2' };
  await suite.change({ PHONE_GENERATION: '2' });
  await newPhone();
  await tap('Otevřít pokladnu');
  await visible('Pokladna je pozastavená. Zavolejte podpoře.');
  await tap('Účtenky');
  await visible('2 200 Kč');
  await tap('Nastavení');
  assert.equal(await page.getByText('Export pro účetní').count(), 0);
  await tap('Správa');
  await inspect('tools');
  await tap('Nastavení');
  await tap('Správa');
  await tap('Export pro účetní');
  const recoveredCsv = (await downloaded('Stáhnout CSV')).toString('utf8');
  assert.ok(recoveredCsv.includes('Přijetí ověřeno ručně'));
  for (const pok of service.results.values()) assert.ok(recoveredCsv.includes(pok));
  await suite.change({ ...next, SALON_GATE: activation(next) });
  await page.reload();
  await visible('Výběr položek');
  await tap(/Ošetření/);
  await tap('Hotově');
  await tap(confirmation);
  await visible(confirmed);
  await visible('Účtenka č. 4');
  // The phone commits #5 just as Access stops authorising requests. A
  // Google sign-in must resume that exact record with no second tap.
  await tap('Nový prodej');
  await tap(/Obočí/);
  await tap('Hotově');
  await visible(confirmation);
  loggedIn = false;
  await tap(confirmation);
  await visible('Vyberte svůj účet Google.');
  assert.equal(service.requests.length, 4);
  await tap('Přihlásit znovu');
  await confirmedAfterRestart();
  assert.equal(service.requests.length, 5);
  assert.equal(service.requests.at(-1).sale.porad_cis, '5');
  assert.equal(service.requests.at(-1).sale.celk_trzba, '150.00');
  service.plans.push({ code: 4 });
  await tap(/Ošetření/);
  await tap('Hotově');
  await tap(confirmation);
  await visible('EET odmítnuto. Prodej neopakujte. Zavolejte podpoře.');
  await tap('Pomoc');
  await visible('Kód EET 4');
  await inspect('help');
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async value => { window.copiedForTest = value; }
    } });
  });
  await tap('Sdílet hlášení');
  await page.locator('.details-copy').filter({ hasText: /E4/ }).waitFor();
  await tap('Kopírovat údaje');
  const support = await page.evaluate(() => window.copiedForTest);
  assert.match(support, /(?:Pokladna|Zkouška EET) · [a-f0-9]{12}/);
  assert.match(support, /E4/);
  assert.match(support, /odmítnuto/);
  for (const privateValue of ['Ošetření', '800 Kč', 'Obočí', 'Fiktivní', 'CZ3699', 'https:', '@',
    JSON.parse(suite.env.REGISTER).register, ...service.results.values()]) assert.ok(!support.includes(privateValue));
  await inspect('diagnostics');
  await tap('Po opravě nastavení');
  await inspect('resume');
  const resolving = page;
  await openTab(resolving.context());
  const watching = page;
  // Resolve the import once. A Promise is truthy even when it resolves to false.
  const answers = await watching.evaluateHandle(async () => (await import('./connection.js')).answers);
  await watching.waitForFunction(map => map.get(6)?.status === 'rejected', answers);
  await tap('Pomoc');
  await tap('Po opravě nastavení');
  await visible('Zkusit stejný záznam znovu');
  page = resolving;
  await page.bringToFront();
  await tap('Zkusit stejný záznam znovu');
  await visible('EET potvrzeno u všech záznamů.');
  await watching.bringToFront();
  await watching.waitForFunction(map => !!map.get(6)?.pok, answers);
  await answers.dispose();
  await watching.getByRole('status').filter({ hasText: confirmed }).first().waitFor();
  assert.equal(await watching.getByRole('button', { name: 'Zkusit stejný záznam znovu' }).isVisible(), false);
  await watching.close();
  assert.deepEqual(service.requests.at(-1).sale, service.requests.at(-2).sale);
  assert.equal(service.results.size, 6);
  await page.context().close();
  page = old;
  await page.reload();
  await visible('Salon je nastavený pro jiný telefon.');
  assert.equal(service.requests.length, 7);
  assert.deepEqual(errors, []);
  console.log('Onboarding, receipts, QR, sign-out, offline retry, exports, backup and replacement passed.');
}

try {
  browser = await (engine === 'webkit' ? webkit : chromium).launch(options);
  if (run) {
    if (tiles) {
      const active = { ...suite.env, REGISTER: JSON.stringify({ ...JSON.parse(suite.env.REGISTER), iban: null }) };
      await suite.change({ REGISTER: active.REGISTER, SALON_GATE: activation(active) });
    }
    await newPhone();
    await run({
      suite, stage, tap, visible, confirmed, confirmedAfterRestart, confirmation, downloaded, inspect, printReceipt,
      tiles, backupFailures, interruptBackup(value) { failBackup = value; },
      interruptBook(value) { failBook = value; },
      getPage: () => page,
      async reopen() {
        const context = page.context();
        await page.close();
        await openTab(context);
      },
      async secondTab() {
        const first = page;
        await openTab(first.context());
        const second = page;
        page = first;
        return second;
      },
      loseNextReply() { loseReply = true; },
      interruptOpening(value) { failOpen = value; },
      async disconnect(value) {
        online = !value;
        await page.context().setOffline(value);
      }
    });
    assert.deepEqual(errors, []);
    assert.equal(loseReply, false);
  } else await journey();
} catch (error) {
  if (page) {
    console.error((await page.locator('body').innerText()).slice(0, 680), errors);
    await page.screenshot({ fullPage: true, path: temp + 'register-failed-' + engine + '.png' });
  }
  throw error;
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
  await suite.close();
}
