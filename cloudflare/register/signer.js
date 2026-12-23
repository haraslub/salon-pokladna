import { DurableObject, WorkerEntrypoint } from 'cloudflare:workers';
import { required } from '../../reporting/soap.js';
import { material, signerSettings } from '../../register/signing.js';
import { validPeriod } from '../../register/period.js';
import { registerChannel } from '../../register/channel.js';
import { Revoked } from '../../register/lists.js';
import { notifications, registerAlerts } from '../../register/alerts.js';
import { custody, EvidenceConflict } from './custody.js';
import { day, renew, renewalNotice } from './renewal.js';

const stage = SALON_RELEASE;
const unavailable = () => ({ condition: 'certificate', expires: 0 });

// No public route and no generic signing, key export, renewal or settings
// method. The checkout receives a verified result, never signed XML.
export default {
  fetch() { return new Response(null, { status: 404 }); }
};

export class FiscalService extends WorkerEntrypoint {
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
  constructor(ctx, env) {
    super(ctx, env);
    if (!env.SIGNER_GATE || env.SIGNER_GATE === 'unconfigured') return;
    this.owner = signerSettings(stage, env);
    const sql = (query, ...values) => ctx.storage.sql.exec(query, ...values).toArray();
    this.alerts = notifications(sql, stage, env.ALERT_URL);
    this.store = custody(sql, this.owner, env.VAULT_KEY);
  }

  #allow(ref) {
    required(this.owner && this.owner.reference === ref && validPeriod(stage, Date.now()));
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

  async #arm(when) {
    await this.ctx.storage.setAlarm(when);
  }

  async #schedule(replace = false) {
    const before = await this.ctx.storage.getAlarm();
    const now = Date.now();
    const { state } = this.store.read();
    if (!this.owner.automatic && this.env.ALERT_URL === 'off') return;
    const running = this.owner.automatic && !['uncertain', 'review'].includes(state.phase);
    const when = Math.max(now + 1000, Math.min(this.alerts.next() ?? Infinity,
      running ? state.due : Infinity, now + day / 2));
    if (replace || before === null || before > when) await this.#arm(when);
  }

  async readiness(ref) {
    this.#allow(ref);
    // Installing the private half alone cannot start unattended work.
    if (!this.store.active()) {
      const { cert, key } = material(this.env);
      this.ctx.storage.transactionSync(() => {
        this.store.initialize({ cert, key });
        this.alerts.record('enabled');
      });
    }
    let channel;
    try {
      channel = this.#current();
      if (!channel.usable()) throw new Revoked();
      await channel.ready();
      return { condition: 'ready', ...this.#status(channel) };
    } catch (error) {
      if (!channel || error instanceof Revoked) {
        this.alerts.record('certificate');
        return unavailable();
      }
      return { condition: 'connection', ...this.#status(channel) };
    } finally { await this.#schedule(); }
  }

  async submit(ref, sale, attempt) {
    this.#allow(ref);
    required(this.store.active());
    try {
      const previous = this.store.claim(sale, attempt, Date.now());
      if (previous) return previous;
      let result;
      try { result = await this.#current().send(sale, attempt); }
      catch { return { status: 'retry' }; }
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
    try { return this.store.compare(rows, count); }
    catch { return false; }
  }

  async notify(ref, code) {
    this.#allow(ref);
    if (!this.store.active() || !registerAlerts.includes(code)) return false;
    this.alerts.record(code);
    await this.#schedule();
    return true;
  }

  async alarm() {
    if (!this.owner || !validPeriod(stage, Date.now()) || !this.store.active()) return;
    if (!this.owner.automatic && this.env.ALERT_URL === 'off') return;
    // Keep a wakeup even if execution stops during external I/O.
    await this.#arm(Date.now() + 300000);
    try {
      const { automatic } = this.owner;
      await renew(this.store.read().state, {
        stage, automatic, now: Date.now,
        save: async state => {
          this.store.save(state);
          await this.ctx.storage.sync();
        },
        validate: pair => this.#channel(pair).ready()
      });
      const notice = renewalNotice(this.store.read().state, Date.now(), automatic);
      if (notice) this.alerts.record(notice);
      try {
        const channel = this.#current();
        if (channel.expires < channel.certificateExpiry && channel.expires - Date.now() <= 30 * day) {
          this.alerts.record('expiry');
        }
      } catch { this.alerts.record('certificate'); }
      await this.alerts.send();
    } finally { await this.#schedule(true); }
  }
}
