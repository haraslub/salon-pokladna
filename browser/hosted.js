import { once } from 'node:events';
import { createServer } from 'node:http';
import { expect } from '@playwright/test';
import { controls } from './helpers.js';
import { assetsFor, staticResponse } from '../scripts/assets.js';
import { action } from '../reporting/api.js';
import { Ledger } from '../reporting/ledger.js';
import { sqlite } from '../reporting/sqlite.js';

// Only the outcomes that a browser sees. No Google or Cloudflare login,
// cookie or taxpayer account is needed to exercise the cached phone.
export const cashierPhone = (page, use) => openPhone(page, use, { cloud: true, cashier: true });
export const phone = (page, use, cloud = true) => openPhone(page, use, { cloud });

async function openPhone(page, use, options) {
  const { cloud } = options;
  let files = assetsFor(true, options);
  // One phone can retry a request after losing its reply. Exercise the
  // actual journal, counting HTTP requests and deliveries independently.
  const storage = sqlite(':memory:');
  const access = { profile: 'operator', status: 200, reports: [], accepted: [], signins: 0, signouts: 0, requests: [] };
  const ledger = new Ledger(storage, async sale => {
    access.accepted.push(sale);
    return { status: 'accepted', pok: 'fixture' };
  });
  access.seed = row => ledger.submit(row);
  const server = createServer(async (req, res) => {
    const json = data => res.writeHead(200, {
      'content-type': 'application/json', 'cache-control': 'private, no-store'
    }).end(JSON.stringify(data));
    if (req.url === '/signin') {
      access.signins++;
      access.status = 200;
      return res.writeHead(303, { location: '/' }).end();
    }
    if (cloud && req.url === '/cdn-cgi/access/logout' && req.method === 'GET') {
      access.signouts++;
      if (access.logoutError) return res.writeHead(access.logoutError).end();
      access.status = access.afterLogout ?? 302;
      return res.writeHead(200, { 'content-type': 'text/html' }).end('<p>Access</p>');
    }
    if (req.url === '/session' || req.method === 'POST') {
      if (access.status === 302) return res.writeHead(302, { location: '/signin' }).end();
      if (access.status !== 200) return res.writeHead(access.status).end();
      if (req.url === '/session') return json({ profile: access.profile, helpAvailable: access.helpAvailable ?? true,
        expiresAt: access.until ?? Date.now() + 600000 });
      if (cloud && req.headers['x-salon-profile'] !== access.profile) return res.writeHead(403).end();
      const body = [];
      for await (const chunk of req) body.push(chunk);
      const source = Buffer.concat(body).toString();
      const data = JSON.parse(source);
      access.requests.push(req.url);
      if (req.url === '/api/report' || req.url === '/api/restore-check') {
        const report = req.url === '/api/report';
        if (report) access.reports.push(data);
        const result = await action(ledger, req.url, source);
        if (report && access.holdReply) await access.holdReply;
        if (result.status !== 200) return res.writeHead(result.status).end();
        return json(result.body);
      }
      if (req.url === '/api/help') {
        const { request, ...report } = data;
        access.shared = { ...report, receivedAt: '2026-12-19T13:02:10.000Z' };
        return json({ code: '123456' });
      }
      if (req.url === '/api/lookup') {
        if (access.profile !== 'helper') return res.writeHead(403).end();
        if (access.shared && data.code === '123456' && Object.keys(data).length === 1) return json(access.shared);
      }
      return res.writeHead(404).end();
    }
    staticResponse(files, req, res);
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const errors = [];
  const watch = () => page.on('pageerror', error => errors.push(error.name));
  async function switchLayout(cashier) {
    // Let the browser install the new worker and activate it normally.
    // Keep the original URL, browser data, session and trial journal.
    files = assetsFor(true, { cloud, cashier });
    await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
    await expect.poll(() => page.evaluate(async () =>
      (await navigator.serviceWorker.ready).waiting?.state), { timeout: 20000 }).toBe('installed');
    const url = page.url();
    const context = page.context();
    await page.close();
    page = await context.newPage();
    watch();
    await page.goto(url);
    await expect(page.locator('h1')).toBeAttached();
    expect(await page.evaluate(async () => !!(await import('./mode.js')).trial.cashier)).toBe(cashier);
    return page;
  }
  watch();
  try {
    await page.goto('http://127.0.0.1:' + server.address().port);
    await expect(page.locator('h1')).toHaveText('Výběr položek');
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await use(controls(page), access, server, switchLayout);
    expect(errors).toEqual([]);
  } finally {
    await page.close();
    server.close();
    server.closeAllConnections();
    storage.close();
  }
}
