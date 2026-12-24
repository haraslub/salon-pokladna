import { DurableObject, WorkerEntrypoint } from 'cloudflare:workers';
import { createHash } from 'node:crypto';
import { required } from '../../reporting/soap.js';
import { material, signerSettings } from '../../register/signing.js';
import { validPeriod } from '../../register/period.js';
import { registerChannel } from '../../register/channel.js';
import { Revoked } from '../../register/lists.js';
import { notifications, registerAlerts } from '../../register/alerts.js';
import { custody, EvidenceConflict } from './custody.js';
import { alarmScheduler } from './alarms.js';
import { canRenew, day, expiry, renew, renewalNotice, InvalidRenewalCheckpoint } from './renewal.js';

const stage = SALON_RELEASE;
const identity = pair => createHash('sha256').update(pair.cert).digest('hex');
const unavailable = () => ({ condition: 'certificate', expires: 0 });

// No public route and no generic signing, key export, renewal or settings
// method. The checkout receives a verified result, never signed XML.
export default {
  fetch() { return new Response(null, { status: 404 }); }
};

export class FiscalService extends WorkerEntrypoint {
  async monitor(ref) {
    try { return await this.env.KEYSTORE.getByName('signer').monitor(ref); }
    catch { return null; }
  }
  async readiness(ref) {
    try { return await this.env.KEYSTORE.getByName('signer').readiness(ref); }
    catch { return unavailable(); }
  }
  async submit(ref, sale, attempt) {
    try { return await this.env.KEYSTORE.getByName('signer').submit(ref, sale, attempt); }
    catch { return { status: 'retry' }; }
  }
  async compare(ref, rows, count) {
    try { return await this.env.KEYSTORE.getByName('signer').compare(ref, rows, count); }
    catch { return null; }
  }
  async notify(ref, code) {
    if (!registerAlerts.includes(code)) return false;
    try { return await this.env.KEYSTORE.getByName('signer').notify(ref, code); }
    catch { return false; }
  }
}

export class SigningOffice extends DurableObject {
  #arm;
  #sending = new Set();
  #processing = false;
  #renewAfter = 0;

  constructor(ctx, env) {
    super(ctx, env);
    if (!env.SIGNER_GATE || env.SIGNER_GATE === 'unconfigured') return;
    this.#arm = alarmScheduler(ctx.storage);
    this.owner = signerSettings(stage, env);
    const sql = (query, ...values) => ctx.storage.sql.exec(query, ...values).toArray();
    this.sql = sql;
    sql('CREATE TABLE IF NOT EXISTS renewal_log (id INTEGER PRIMARY KEY, at INTEGER, phase TEXT, expires INTEGER)');
    sql('CREATE TABLE IF NOT EXISTS readiness (id INTEGER PRIMARY KEY CHECK(id=1), certificate TEXT, condition TEXT, checked INTEGER, validUntil INTEGER)');
    this.alerts = notifications(sql, stage, env.ALERT_URL);
    this.store = custody(sql, this.owner, env.VAULT_KEY);
  }

  #allow(ref) {
    required(this.owner && this.owner.reference === ref && validPeriod(stage, Date.now()));
  }

  #record(phase, state) {
    this.sql('INSERT INTO renewal_log(at,phase,expires) VALUES(?,?,?)', Date.now(), phase, expiry(state.pair));
    this.sql('DELETE FROM renewal_log WHERE id<=(SELECT MAX(id)-100 FROM renewal_log)');
  }

  // Remember only the most recent phone check for this certificate. Never
  // activate a key or fetch revocation data in response to a dashboard read.
  #remember(channel, condition, until = 0) {
    if (channel && this.active?.channel !== channel) return;
    const { pair } = this.store.read().state;
    if (channel && this.active.cert !== pair.cert) return;
    const certificate = identity(pair);
    const now = Date.now();
    // Foreground checks can be frequent. Persist changes immediately and
    // coalesce identical observations within the displayed minute.
    const last = this.sql('SELECT * FROM readiness WHERE id=1')[0];
    if (last?.certificate === certificate && last.condition === condition && last.validUntil === until &&
        Math.floor(now / 60000) === Math.floor(last.checked / 60000)) return;
    this.sql('INSERT OR REPLACE INTO readiness VALUES(1,?,?,?,?)', certificate, condition, now, until);
  }

  monitor(ref) {
    this.#allow(ref);
    if (!this.store.active()) return null;
    const diagnostics = {
      automatic: this.owner.automatic,
      history: this.sql('SELECT at,phase,expires FROM renewal_log ORDER BY id DESC'),
      deliveries: this.env.ALERT_URL === 'off' ? [] : this.sql('SELECT code,due,failures,quiet FROM notification')
    };
    let state;
    try { state = this.store.read().state; }
    catch (error) {
      if (!(error instanceof InvalidRenewalCheckpoint)) throw error;
      // Preserve read-only diagnostics without interpreting unknown key state.
      return { ...diagnostics, ...unavailable(), renewal: 'review', review: true, usable: false,
        alerts: this.alerts.status(), checked: null, phase: 'review', next: null, failures: null, certificateExpiry: null };
    }
    const last = this.sql('SELECT * FROM readiness WHERE certificate=?', identity(state.pair))[0];
    let channel;
    try { channel = this.#current(); } catch { /* Expired material must not hide the history. */ }
    const now = Date.now();
    const condition = !channel?.usable() ? 'certificate' :
      last?.condition === 'ready' && now >= last.validUntil ? 'unknown' : last?.condition ?? 'unknown';
    const status = channel ? this.#status(channel) :
      { expires: 0, renewal: 'review', alerts: this.alerts.status(), review: this.store.review() };
    return { ...status, condition, checked: last?.checked ?? null, usable: condition === 'ready',
      ...diagnostics, phase: state.phase,
      next: canRenew(state, this.owner.automatic) ? Math.max(this.#renewAfter, state.due) : null,
      failures: state.failures, certificateExpiry: expiry(state.pair) };
  }

  #channel(pair) {
    return registerChannel(this.owner, { ...material(this.env), ...pair });
  }

  #current() {
    const { pair } = this.store.read().state;
    if (this.active?.cert !== pair.cert) this.active = { cert: pair.cert, channel: this.#channel(pair) };
    return this.active.channel;
  }

  #status(channel) {
    const state = this.store.read().state;
    const { automatic } = this.owner;
    const help = renewalNotice(state, Date.now(), automatic) === 'renewal' ||
      (channel.expires < channel.certificateExpiry && channel.expires - Date.now() <= 30 * day);
    const renewal = help ? 'review' : !automatic ? 'manual' : state.phase === 'idle' ? 'automatic' : 'working';
    return { expires: channel.expires, renewal, alerts: this.alerts.status(), review: this.store.review() };
  }

  async #schedule(watchdog) {
    if (this.#processing || (!this.owner.automatic && this.env.ALERT_URL === 'off')) return;
    await this.#arm(() => {
      const now = Date.now();
      let next = Infinity;
      try {
        const { state } = this.store.read();
        if (canRenew(state, this.owner.automatic)) next = Math.max(this.#renewAfter, state.due);
      } catch (error) {
        // Keep the notification queue working during a version mismatch.
        if (!(error instanceof InvalidRenewalCheckpoint)) throw error;
      }
      return Math.max(now + 1000, Math.min(this.alerts.next() ?? Infinity, next, now + day / 2));
    }, watchdog);
  }

  async #activate() {
    const { cert, key } = material(this.env);
    const { pair } = this.store.candidate({ cert, key });
    const channel = this.#channel(pair);
    await channel.ready();
    // Concurrent first opens may have finished during list retrieval.
    if (this.store.active()) return;
    this.ctx.storage.transactionSync(() => {
      this.store.initialize({ cert, key });
      this.#record('activation', this.store.read().state);
      this.alerts.activate();
    });
    this.active = { cert: pair.cert, channel };
  }

  async readiness(ref) {
    this.#allow(ref);
    let channel;
    try {
      // Installing the private half alone cannot start unattended work.
      if (!this.store.active()) await this.#activate();
      channel = this.#current();
      if (!channel.usable()) throw new Revoked();
      const lists = await channel.ready();
      this.#remember(channel, 'ready', lists.until);
      return { condition: 'ready', ...this.#status(channel) };
    } catch (error) {
      if (!this.store.active()) return unavailable();
      if (error instanceof InvalidRenewalCheckpoint) {
        this.alerts.record('renewal');
        return { ...unavailable(), renewal: 'review', alerts: this.alerts.status(), review: true };
      }
      if (!channel || error instanceof Revoked) {
        this.#remember(channel, 'certificate');
        this.alerts.record('certificate');
        return { ...unavailable(), renewal: 'review', alerts: this.alerts.status(), review: this.store.review() };
      }
      this.#remember(channel, 'connection');
      return { condition: 'connection', ...this.#status(channel) };
    } finally { if (this.store.active()) await this.#schedule(); }
  }

  async submit(ref, sale, attempt) {
    this.#allow(ref);
    required(this.store.active());
    try {
      const previous = this.store.claim(sale, attempt, Date.now());
      if (previous) return previous;
      if (this.#sending.has(sale.sequence)) return { status: 'retry' };
      this.#sending.add(sale.sequence);
      let result;
      try { result = await this.#current().send(sale, attempt); }
      catch { return { status: 'retry' }; }
      finally { this.#sending.delete(sale.sequence); }
      if (result.status !== 'accepted') return result;
      return this.store.confirm(sale, result);
    } catch (error) {
      // The private hold survives a lost RPC reply or failed notification.
      // Never classify conflicting evidence as a transport failure.
      try { await this.notify(ref, 'reconciliation'); } catch { /* The journal checks independently. */ }
      return { status: error instanceof EvidenceConflict ? 'review' : 'retry' };
    }
  }

  compare(ref, rows, count) {
    this.#allow(ref);
    required(this.store.active());
    return this.store.compare(rows, count);
  }

  async notify(ref, code) {
    this.#allow(ref);
    if (!this.store.active() || !registerAlerts.includes(code)) return false;
    this.alerts.record(code);
    await this.#schedule();
    return true;
  }

  async #rotate() {
    if (Date.now() < this.#renewAfter) return;
    try {
      await renew(this.store.read().state, {
        stage, automatic: this.owner.automatic, now: Date.now,
        save: async state => {
          this.ctx.storage.transactionSync(() => {
            this.store.save(state);
            this.#record(state.phase, state);
          });
          await this.ctx.storage.sync();
        },
        validate: pair => this.#channel(pair).ready()
      });
      const notice = renewalNotice(this.store.read().state, Date.now(), this.owner.automatic);
      if (notice) this.alerts.record(notice);
    } catch {
      // A failure in certificate maintenance must not starve notifications.
      this.#renewAfter = Date.now() + 300000;
      this.alerts.record('renewal');
    }
  }

  async alarm() {
    if (!this.owner || !validPeriod(stage, Date.now()) || !this.store.active() || this.#processing) return;
    if (!this.owner.automatic && this.env.ALERT_URL === 'off') return;
    this.#processing = true;
    const watchdog = Date.now() + 300000;
    try {
      // Keep a wakeup even if execution stops during external I/O.
      await this.#arm(watchdog);
      await this.#rotate();
      try {
        const channel = this.#current();
        if (!channel.usable()) this.alerts.record('certificate');
        else if (channel.expires < channel.certificateExpiry && channel.expires - Date.now() <= 30 * day) {
          this.alerts.record('expiry');
        }
      } catch (error) {
        this.alerts.record(error instanceof InvalidRenewalCheckpoint ? 'renewal' : 'certificate');
      }
      await this.alerts.send();
    } finally {
      this.#processing = false;
      await this.#schedule(watchdog);
    }
  }
}
