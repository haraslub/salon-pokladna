import { DurableObject } from 'cloudflare:workers';
import { allowed, bodyText, policy, response, staticAsset } from '../session.js';
import { settings } from '../../register/settings.js';
import { validPeriod } from '../../register/period.js';
import { Cashbook, DifferentPhone, NotOpen, SnapshotChanged } from '../../register/journal.js';
import { Reconciliation } from '../../register/reconciliation.js';
import { alarmScheduler } from './alarms.js';
import { Administration } from '../../register/administration.js';
import { AwaitingRecord, InvalidSale, Conflict } from '../../reporting/ledger.js';

// The build injects one literal. Neither a route nor an environment
// binding can repurpose a compiled rehearsal release.
const stage = SALON_RELEASE;
const endpoints = new Map([
  ['/api/open', 64], ['/api/history', 128], ['/api/confirmations', 128], ['/api/report', 128 * 1024],
  ['/api/book', 512 * 1024], ['/api/resume', 256], ['/api/archive', 256], ['/api/readiness', 64],
  ['/api/backup-failed', 64], ['/api/operations', 64], ['/api/support', 768], ['/api/proposal', 128], ['/api/decision', 256]
]);
const offline = status => ({ status, body: { error: 'Unavailable' } });
const ok = body => ({ status: 200, body });
const exact = (input, fields) => input && !Array.isArray(input) && typeof input === 'object' &&
  Object.keys(input).length === fields.length && fields.every(field => Object.hasOwn(input, field));

export class SalonRegister extends DurableObject {
  #arm;

  constructor(ctx, env) {
    super(ctx, env);
    this.#arm = alarmScheduler(ctx.storage);
    const config = settings(stage, env);
    const storage = {
      sql: (query, ...values) => ctx.storage.sql.exec(query, ...values).toArray(),
      transaction: fn => ctx.storage.transactionSync(fn)
    };
    // A replacement certificate must be usable by the same journal.
    // The operator retains read access during renewal.
    const channel = {
      expires: 0,
      send: (sale, attempt) => env.FISCAL.submit(config.reference, sale, attempt)
    };
    this.store = new Cashbook(storage, config, channel);
    this.audit = new Reconciliation(this.store);
    if (config.administrator) this.office = new Administration(this.store, this.audit);
  }

  async admin(action, text) {
    if (!this.office) return offline(403);
    try {
      const input = JSON.parse(text);
      const { config } = this.store;
      // Reading the dashboard must never activate the signer.
      if (action === 'access' && exact(input, [])) {
        return ok({ operator: this.env.ACCESS_USERS, administrator: config.administrator });
      }
      if (action === 'overview') {
        let signing = null;
        if (this.store.open()) {
          try { signing = await this.env.FISCAL.monitor(config.reference); }
          catch { /* Show the journal even if signing is unavailable. */ }
        }
        return ok({ ...this.office.run(action, input), signing, period: validPeriod(stage, Date.now()) });
      }
      const result = this.office.run(action, input);
      return ok(result);
    } catch (error) {
      if (error instanceof Conflict) return offline(409);
      if (error instanceof SyntaxError || error instanceof InvalidSale) return offline(422);
      return offline(503);
    }
  }

  async condition(details) {
    const { channel, config } = this.store;
    if (!config.armed) return 'closed';
    if (!validPeriod(stage, Date.now())) return 'period';
    try {
      const { condition, expires, renewal, alerts, review } = await this.env.FISCAL.readiness(config.reference);
      channel.expires = Number.isSafeInteger(expires) && expires > Date.now() ? expires : 0;
      if (details) {
        if (review === true) details.review = true;
        if (['review', 'manual', 'automatic', 'working'].includes(renewal)) details.renewal = renewal;
        if (['retry', 'waiting', 'sent', 'off'].includes(alerts)) details.alerts = alerts;
      }
      if (!channel.expires) return 'certificate';
      return condition === 'ready' || condition === 'connection' ? condition : 'certificate';
    } catch { return 'connection'; }
  }

  async inspect() {
    const { channel, config } = this.store;
    const details = {};
    const condition = await this.phoneCondition(details);
    return { stage, condition, renewal: details.renewal, now: Date.now(), expires: channel?.expires ?? 0,
      register: config.register, seller: config.seller, iban: config.iban,
      generation: config.generation, count: this.store.count(), ...this.store.book(), ...this.office?.phone() };
  }

  async phoneCondition(details = {}) {
    const condition = await this.condition(details);
    if (this.office?.blocked()) return 'closed';
    if (condition === 'closed' || condition === 'period') return condition;
    return details.review || this.audit.review() ? 'review' : condition;
  }

  async phoneStatus(details) {
    const { register, generation } = this.store.config;
    const condition = await this.phoneCondition(details);
    return { register, generation, condition, expires: this.store.channel.expires, now: Date.now(),
      ...(this.office && { settingsVersion: this.office.phone().settingsVersion }) };
  }

  async schedule(condition = 'ready', watchdog) {
    if (!this.store.open()) return;
    await this.#arm(() => {
      const job = this.store.ledger.next();
      const delay = condition === 'certificate' ? 300000 :
        condition === 'connection' ? 15000 : 1000;
      const transmission = job ? Math.max(Date.now() + delay, job.due) : Infinity;
      return Math.min(transmission, Math.max(Date.now() + 1000, this.audit.next()));
    }, watchdog);
  }

  async issue(code) {
    this.audit.alert(code);
    await this.schedule();
  }

  async deliver(sequence) {
    const { ledger, config } = this.store;
    let condition;
    try {
      const row = ledger.find(config.register, sequence);
      if (row.due !== null && row.due <= Date.now() && !ledger.dependency(row)) {
        // A public certificate list outage must not consume the first
        // transmission flag. A lost SOAP response, on the other hand, must.
        condition = await this.condition();
        if (condition === 'ready') await ledger.deliver(config.register, sequence);
      }
      const result = this.store.state(sequence);
      if (condition && condition !== 'ready' && !['accepted', 'rejected'].includes(result.status)) {
        result.hold = condition;
      }
      return ok(result);
    } finally { await this.schedule(condition); }
  }

  async request(path, token, text) {
    let input;
    try { input = JSON.parse(text); } catch { return offline(400); }
    try {
      const opening = path === '/api/open';
      if (opening && (!exact(input, ['join']) || typeof input.join !== 'boolean')) return offline(422);
      this.store.pair(token, opening && input.join);
      this.office?.contact();
      const { config, ledger } = this.store;
      if (opening) {
        await this.schedule();
        return ok(await this.inspect());
      }
      if (input?.register !== config.register) throw new Conflict();
      if (this.office && path === '/api/support' && exact(input, ['register', 'events'])) {
        return ok(this.office.support(input.events));
      }
      if (this.office && path === '/api/proposal' && exact(input, ['register'])) {
        return ok({ offer: this.office.proposal() });
      }
      if (this.office && path === '/api/decision' && exact(input, ['register', 'id', 'count', 'accept'])) {
        return ok(this.office.decide(input));
      }
      if (path === '/api/readiness' && exact(input, ['register'])) {
        // A foreground payment screen needs no catalogue or transfer history.
        return ok(await this.phoneStatus());
      }
      if (path === '/api/operations' && exact(input, ['register'])) {
        const details = {};
        const status = await this.phoneStatus(details);
        const { summary } = this.audit.state();
        const last = summary && JSON.parse(summary);
        const checked = last && { at: last.at, through: last.through, changed: last.changed };
        return ok({ ...details, ...status, checked, review: Boolean(details.review || this.audit.review()) });
      }
      if (path === '/api/history' && exact(input, ['register', 'after'])) {
        return ok(this.store.history(input.after));
      }
      if (path === '/api/confirmations' && exact(input, ['register', 'after', 'through'])) {
        return ok(this.store.confirmations(input.after, input.through));
      }
      if (path === '/api/archive' && exact(input, ['register', 'after', 'nonce', 'revision', 'count'])) {
        return ok(this.store.archive(input));
      }
      const bookFields = ['register', 'count', 'revision', 'catalogue', 'paymentChecks'];
      if (path === '/api/book' && (exact(input, bookFields) || exact(input, [...bookFields, 'offset']))) {
        const saved = this.store.saveBook(input);
        this.office?.bookSaved();
        this.office?.put('sync', Date.now());
        return ok(saved);
      }
      if (path === '/api/backup-failed' && exact(input, ['register'])) {
        if (!this.store.open()) return ok({ recorded: false });
        await this.issue('backup');
        return ok({ recorded: true });
      }
      if (!this.store.open() || this.office?.blocked()) throw new NotOpen();
      if (path === '/api/report' && exact(input, ['register', 'entries'])) {
        // Arm before the write in case the browser or isolate disappears.
        await this.#arm(Date.now() + 31000);
        if (this.office?.blocked()) throw new NotOpen();
        const first = this.store.append(input.entries);
        this.office?.put('sync', Date.now());
        return await this.deliver(first);
      }
      if (path === '/api/resume' && exact(input, ['register', 'sequence', 'attempts']) &&
          Number.isSafeInteger(input.sequence) && Number.isSafeInteger(input.attempts)) {
        await this.#arm(Date.now() + 31000);
        // Only a rejected, still-current attempt can be released after
        // review. Success, an in-flight job or a stale tap do nothing.
        if (this.office?.blocked()) throw new NotOpen();
        const rows = this.store.sql("UPDATE sale SET status='waiting',due=? WHERE register=? AND sequence=? AND status='rejected' AND attempts=? RETURNING sequence",
          Date.now(), config.register, input.sequence, input.attempts);
        if (!rows.length) throw new Conflict();
        return await this.deliver(input.sequence);
      }
      return offline(422);
    } catch (error) {
      try {
        if (this.office && !(error instanceof DifferentPhone)) this.office.log(error instanceof Conflict ?
          'journal.changed' : error instanceof InvalidSale ? 'request.invalid' : 'request.failed');
      } catch { /* Diagnostics cannot change the response to a failed write. */ }
      if (error instanceof DifferentPhone) return offline(423);
      if (error instanceof NotOpen) return offline(412);
      if (error instanceof SnapshotChanged) return offline(409);
      if (error instanceof Conflict) {
        // A stale tap can legitimately cause HTTP 409. Only the journal
        // checks can determine that the stored receipts are inconsistent.
        try { this.store.checkJournal(); } catch {
          await this.issue('reconciliation');
          return offline(409);
        }
      }
      if (path === '/api/archive' || path === '/api/book') await this.issue('backup');
      if (error instanceof InvalidSale) return offline(422);
      if (error instanceof Conflict) return offline(409);
      if (error instanceof AwaitingRecord) return offline(425);
      return offline(503);
    }
  }

  async alarm() {
    if (!this.store.open()) return;
    const { reference } = this.store.config;
    const { FISCAL } = this.env;
    let condition;
    const watchdog = Date.now() + 300000;
    await this.#arm(watchdog);
    try {
      const job = this.store.ledger.next();
      if (job && job.due <= Date.now()) {
        // An interrupted transmission may repeatedly end this invocation.
        // Give a queued alert a chance to leave before reclaiming its lease.
        if (job.active) await this.audit.forward(code => FISCAL.notify(reference, code));
        condition = await this.condition();
        if (condition === 'ready') await this.store.ledger.drain(3);
      }
      this.audit.urgent();
      await this.audit.scan((rows, count) => FISCAL.compare(reference, rows, count));
      await this.audit.forward(code => FISCAL.notify(reference, code));
    } finally { await this.schedule(condition, watchdog); }
  }
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      if (url.protocol !== 'https:' || url.host !== env.SALON_HOST || env.SUPPORT_USER) return response(403);
      const administrator = JSON.parse(env.REGISTER).administrator;
      const session = await allowed(request, env, administrator);
      if (session?.profile === 'admin') {
        if (!administrator || settings(stage, env).administrator !== administrator) return response(403);
        return await adminRoute(request, env, url, session);
      }
      if (session?.profile !== 'operator') return response(403);
      if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) return response(403);
      if (url.pathname === '/session') {
        return request.method === 'GET' ? Response.json({ ...session, stage }, { headers: policy }) : response(405);
      }
      if (url.pathname === '/signin') {
        if (request.method !== 'GET') return response(405);
        return new Response(null, { status: 303, headers: { ...policy, location: url.origin + '/' } });
      }
      if (!url.pathname.startsWith('/api/')) return await staticAsset(request, url, env);
      const limit = endpoints.get(url.pathname);
      if (!limit || url.search) return response(404);
      const device = request.headers.get('x-salon-device');
      if (request.method !== 'POST' || request.headers.get('origin') !== url.origin ||
          request.headers.get('content-type') !== 'application/json' ||
          request.headers.get('x-salon') !== 'register-v1' ||
          request.headers.get('x-salon-profile') !== 'operator' || !/^[a-f0-9]{64}$/.test(device)) return response(403);
      const text = await bodyText(request, limit);
      if (text === null) return response(413);
      // One fixed object in this release's own namespace. A settings
      // mistake must not silently open a second empty ledger.
      const object = env.REGISTER_DB.getByName('salon-register');
      const result = await object.request(url.pathname, device, text);
      return Response.json(result.body, { status: result.status, headers: policy });
    } catch { return response(503); }
  }
};

// The role is determined by the verified Access assertion. A presentation
// switch changes only which static app the administrator sees.
async function adminRoute(request, env, url, session) {
  const path = url.pathname;
  if (url.search) return response(404);
  if (['/', '/admin', '/signin'].includes(path) && request.method === 'GET') {
    return new Response(null, { status: 303, headers: { ...policy, location: url.origin + '/admin/' } });
  }
  if (!path.startsWith('/admin/')) return response(403);
  if (path === '/admin/session') {
    return request.method === 'GET' ? Response.json({ ...session, stage }, { headers: policy }) : response(405);
  }
  if (!path.startsWith('/admin/api/')) {
    if (path.endsWith('/')) url.pathname += 'index.html';
    return staticAsset(request, url, env);
  }
  const action = path.slice('/admin/api/'.length);
  if (!['overview', 'access', 'history', 'book', 'pause', 'events', 'attempts', 'archive', 'verify-backup', 'fresh',
    'propose', 'pending', 'withdraw'].includes(action)) return response(404);
  if (request.method !== 'POST' || request.headers.get('origin') !== url.origin ||
      request.headers.get('x-salon') !== 'admin-v1' || request.headers.get('content-type') !== 'application/json') {
    return response(403);
  }
  const text = await bodyText(request, action === 'propose' ? 192 * 1024 : 1024);
  if (text === null) return response(413);
  const object = env.REGISTER_DB.getByName('salon-register');
  const result = await object.admin(action, text);
  return Response.json(result.body, { status: result.status, headers: policy });
}
