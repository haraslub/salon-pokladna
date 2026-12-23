import { once } from 'node:events';
import { createServer } from 'node:http';
import { expect } from '@playwright/test';
import { controls } from './helpers.js';
import { assetsFor, staticResponse } from '../scripts/assets.js';

// Only the outcomes that a browser sees. No Google or Cloudflare login,
// cookie or taxpayer account is needed to exercise the cached phone.
export async function phone(page, use, cloud = true) {
  const files = assetsFor(true, { cloud });
  const access = { profile: 'operator', status: 200, accepted: [], signins: 0, signouts: 0, requests: [] };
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
      const data = JSON.parse(Buffer.concat(body));
      access.requests.push(req.url);
      if (req.url === '/api/report') {
        access.accepted.push(data);
        return json({ register: data.register, sequence: data.sequence, status: 'accepted', warnings: [] });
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
  page.on('pageerror', error => errors.push(error.name));
  try {
    await page.goto('http://127.0.0.1:' + server.address().port);
    await expect(page.locator('h1')).toHaveText('Výběr položek');
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await use(controls(page), access, server);
    expect(errors).toEqual([]);
  } finally {
    await page.close();
    server.close();
    server.closeAllConnections();
  }
}
