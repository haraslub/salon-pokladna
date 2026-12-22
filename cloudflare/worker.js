import { DurableObject } from 'cloudflare:workers';
import { X509Certificate, createPrivateKey } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { allowed, policy, response, bodyText, staticAsset } from './session.js';
import { lifetime } from '../playground/support-schema.js';
import { readHelp, pruneSupport } from '../reporting/support.js';
import { action, bodyLimit, canWrite } from '../reporting/api.js';
import { Ledger } from '../reporting/ledger.js';
import { playgroundChannel } from '../reporting/channel.js';
import { fixtureNames } from './fixture-binding.js';

function channel(env) {
  const cert = data => new X509Certificate(Buffer.from(data, 'base64'));
  const key = createPrivateKey({ key: Buffer.from(env.PLAYGROUND_KEY, 'base64'), type: 'pkcs8', format: 'der' });
  return playgroundChannel({
    key, certificate: cert(env.PLAYGROUND_CERTIFICATE),
    issuer: cert(env.PLAYGROUND_ISSUER), root: cert(env.PLAYGROUND_ROOT)
  });
}

export class SalonJournal extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const sql = (query, ...values) => ctx.storage.sql.exec(query, ...values).toArray();
    this.ledger = new Ledger({ sql, transaction: fn => ctx.storage.transactionSync(fn) },
      channel(env));
  }

  async scheduleRecovery() {
    const row = this.ledger.next();
    const oldest = this.ledger.sql('SELECT MIN(created) AS at FROM support')[0].at;
    const due = Math.min(row?.due ?? Infinity, oldest == null ? Infinity : oldest + lifetime);
    if (Number.isFinite(due)) await this.ctx.storage.setAlarm(Math.max(Date.now() + 1000, due));
  }

  async help(code) {
    return readHelp(this.ledger.sql, code);
  }

  async submit(path, text) {
    // Arm recovery before I/O, including the case where the caller disappears.
    const alarm = await this.ctx.storage.getAlarm();
    const safety = Date.now() + 31000;
    if (alarm === null || alarm > safety) await this.ctx.storage.setAlarm(safety);
    try {
      return await action(this.ledger, path, text);
    } finally {
      await this.scheduleRecovery();
    }
  }

  async alarm() {
    pruneSupport(this.ledger);
    await this.ledger.drain();
    await this.scheduleRecovery();
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.protocol !== 'https:' || url.host !== env.SALON_HOST) return response(403);
    const session = await allowed(request, env);
    if (!session) return response(403);
    const helpAvailable = Boolean(env.SUPPORT_USER?.trim());
    if (url.pathname === '/session') {
      return request.method === 'GET' ? Response.json({ ...session, helpAvailable }, { headers: policy }) : response(405);
    }
    if (url.pathname === '/signin') {
      if (request.method !== 'GET') return response(405);
      return new Response(null, { status: 303, headers: { ...policy, location: url.origin + '/' } });
    }
    try {
      if (url.pathname.startsWith('/api/')) {
        if (request.method !== 'POST' || !canWrite(request.headers, url.origin)) return response(403);
        // A tab can outlive a change of Google account in the browser.
        // Never send an outstanding receipt under the other profile.
        if (request.headers.get('X-Salon-Profile') !== session.profile ||
            (url.pathname === '/api/lookup' && session.profile !== 'helper')) return response(403);
        if (url.pathname === '/api/help' && !helpAvailable) return response(409);
        if (!fixtureNames.every(key => env[key])) return response(503);
        const text = await bodyText(request, bodyLimit);
        if (text === null) return response(413);
        const journal = env.JOURNAL.getByName('salon-playground');
        if (url.pathname === '/api/lookup') {
          let input;
          try { input = JSON.parse(text); } catch { return response(400); }
          if (typeof input?.code !== 'string' || !/^\d{6}$/.test(input.code) ||
              Object.keys(input).length !== 1) return response(400);
          const data = await journal.help(input.code);
          return data ? Response.json(data, { headers: policy }) : response(404);
        }
        const result = await journal.submit(url.pathname, text);
        return Response.json(result.body, { status: result.status, headers: policy });
      }
      return await staticAsset(request, url, env);
    } catch { return response(503); }
  }
};
