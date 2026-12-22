import { pruneSupport } from './support.js';
import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { assetsFor, policies, staticResponse } from '../scripts/assets.js';
import { Ledger } from './ledger.js';
import { sqlite } from './sqlite.js';
import { action, bodyLimit, canWrite } from './api.js';
import { playgroundCredentials } from './fixtures.js';
import { playgroundChannel } from './channel.js';

export function testServer(ledger, allowed) {
  const assets = assetsFor(true);
  return createServer(async (req, res) => {
    const reply = (status, data = {}) => {
      res.writeHead(status, { ...policies, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(data));
    };
    const origin = allowed.find(url => new URL(url).host === req.headers.host);
    if (!origin) return reply(403);
    if (!req.url.startsWith('/api/')) return staticResponse(assets, req, res);
    if (req.method !== 'POST' || !canWrite(new Headers(req.headers), origin)) return reply(403);
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        if ((size += chunk.length) > bodyLimit) return reply(413);
        chunks.push(chunk);
      }
      const { status, body } = await action(ledger, req.url, Buffer.concat(chunks).toString('utf8'));
      reply(status, body);
    } catch { reply(503); }
  });
}

if (import.meta.main) {
  process.umask(0o077);
  const port = Number(process.env.PORT ?? 8079);
  const dir = process.env.SALON_TEST_DIR || 'local-data/playground';
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  // The journal and help remain available during an outage on the public
  // fixture site. Retry initialisation without replacing pinned materials.
  let channel;
  const ready = () => channel ??= playgroundCredentials().then(playgroundChannel).catch(() => {
    channel = null;
    throw new Error('Test fixtures unavailable');
  });
  const ledger = new Ledger(sqlite(join(dir, 'journal.sqlite')),
    async (sale, attempt) => (await ready())(sale, attempt));
  const socketPath = process.env.SALON_TEST_SOCKET;
  const privateOrigin = process.env.SALON_TEST_ORIGIN;
  if (socketPath && (!isAbsolute(socketPath) || !privateOrigin || new URL(privateOrigin).origin !== privateOrigin)) {
    throw new Error('Private test socket requires an explicit origin');
  }
  const origins = socketPath ? [privateOrigin] : ['http://127.0.0.1:' + port, 'http://localhost:' + port];
  const server = testServer(ledger, origins);
  const resume = () => ledger.drain().catch(() => console.error('Test journal unavailable. Check storage.'));
  server.listen(socketPath ? { path: socketPath } : { port, host: '127.0.0.1' }, () => {
    console.log('Salon • EET Playground only • ' + (socketPath ? 'private socket' : origins[1] + '/'));
    ready().catch(() => console.error('Cannot initialise test channel yet.'));
    resume();
    setInterval(resume, 5000).unref();
    setInterval(() => pruneSupport(ledger), 3600000).unref();
  });
}
