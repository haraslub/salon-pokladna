// Use a regular disposable Chromium profile. Incognito windows cannot
// represent the normal home-screen installation experience.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { chromium } from '@playwright/test';
import { assetsFor, staticResponse } from './assets.js';

const context = await chromium.launchPersistentContext('', {
  viewport: { width: 360, height: 740 }, locale: 'cs-CZ', isMobile: true, hasTouch: true
});
try {
  const page = context.pages()[0];
  const browser = await context.newCDPSession(page);
  for (const version of ['practice', 'playground', 'rehearsal', 'live']) {
    const trial = version !== 'practice';
    const register = ['live', 'rehearsal'].includes(version) ? version : null;
    const assets = assetsFor(version === 'playground', { cloud: trial, register });
    // Simulate a private site. Check the browser's own manifest request
    // before the service worker can conceal a missing sign-in cookie.
    const denied = [];
    let fetchedManifest = false;
    let refresh = 'ok';
    const worker = Promise.withResolvers();
    const server = createServer(async (req, res) => {
      if (trial && req.headers.cookie !== 'salon_test=allowed') {
        denied.push(req.url);
        return res.writeHead(403).end();
      }
      if (trial && req.url === '/session') {
        return res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
          .end(JSON.stringify({ profile: 'operator', expiresAt: Date.now() + 300000, stage: register }));
      }
      if (register && req.url === '/api/open') {
        if (refresh === 'outage') return res.writeHead(503).end();
        if (refresh === 'conflict') return res.writeHead(409).end();
        return res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
          .end(JSON.stringify({ stage: register, condition: 'closed', now: Date.now(), expires: 0,
            register: (register === 'live' ? 'SAL-' : 'ZK-') + '000000000000', generation: 1,
            seller: { name: 'Fiktivní salon' }, iban: null, count: refresh === 'short' ? 1 : 0, revision: 0,
            catalogue: { items: [], favourites: [], nextItem: 1 }, paymentChecks: [] }));
      }
      if (req.url === '/salon.webmanifest' && req.headers['sec-fetch-dest'] === 'manifest') {
        fetchedManifest = true;
      }
      if (req.url === '/sw.js') await worker.promise;
      staticResponse(assets, req, res);
    }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const base = 'http://127.0.0.1:' + server.address().port + '/';
      if (trial) await context.addCookies([{ name: 'salon_test', value: 'allowed', url: base, httpOnly: true }]);
      await page.goto(base);
      await page.locator('h1').waitFor();
      const manifest = await browser.send('Page.getAppManifest');
      assert.deepEqual(denied, []);
      assert.ok(fetchedManifest, 'Chromium must fetch the manifest on first launch');
      worker.resolve();
      if (register) {
        await page.getByRole('button', { name: 'Otevřít pokladnu' }).tap();
        await page.getByRole('heading', { name: 'Příprava pokladny' }).waitFor();
      }
      await page.waitForFunction(() => !!navigator.serviceWorker.controller);
      const install = await browser.send('Page.getInstallabilityErrors');
      assert.deepEqual(manifest.errors, []);
      assert.deepEqual(install.installabilityErrors, []);
      const data = JSON.parse(manifest.data);
      if (register) assert.equal(data.short_name, register === 'live' ? 'Salon' : 'Zkouška');
      assert.equal(data.display, 'standalone');
      assert.equal(data.lang, 'cs');
      assert.equal(new URL(data.start_url, base).href, base);
      for (const size of [192, 512]) {
        const icon = data.icons.find(icon => icon.sizes === size + 'x' + size);
        const dimensions = await page.evaluate(async url => {
          const image = new Image();
          image.src = url;
          await image.decode();
          return [image.naturalWidth, image.naturalHeight];
        }, icon.src);
        assert.deepEqual(dimensions, [size, size]);
      }
      assert.deepEqual(denied, []);
      console.log(data.name, 'has a registered service worker, both icons and no local Chromium installation errors.');
      if (trial) console.log('The private first load included the mock sign-in cookie on every request.');
      if (register) {
        const resume = () => page.evaluate(async () => (await import('./mode.js')).trial.refresh(true));
        refresh = 'outage';
        await resume();
        assert.equal(await page.locator('dialog[open]').count(), 0, 'A temporary outage preserves the opened phone');
        refresh = register === 'live' ? 'short' : 'conflict';
        await resume();
        assert.equal(await page.locator('dialog[open] #auth-info').textContent({ timeout: 3500 }),
          'Pokladna potřebuje kontrolu.');
        console.log('The active phone stops on a confirmed record disagreement after a temporary outage.');
      }
      await page.goto('about:blank');
    } finally {
      worker.resolve();
      server.close();
      server.closeAllConnections();
    }
  }
} finally { await context.close(); }
