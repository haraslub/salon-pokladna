// The dashboard has its own capability set. No pairing, submission,
// manual retry, transfer confirmation or signing operation is exposed here.
import { phrases } from './browser/phrases.js';
import { createHash, randomUUID } from 'node:crypto';
import { Conflict, InvalidSale } from '../reporting/ledger.js';
import { sellerInfo } from './settings.js';
import { validCatalogue } from './records.js';
import { paymentDate, paymentInstants } from './payment-time.js';
import { receivingAccount } from '../payments/qr.js';

const requireInput = ok => { if (!ok) throw new InvalidSale(); };
const check = ok => { if (!ok) throw new Conflict(); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const exact = (obj, ...names) => obj && typeof obj === 'object' && !Array.isArray(obj) &&
  names.length === Object.keys(obj).length && names.every(k => Object.hasOwn(obj, k));
const pageSize = 100;
// Phone revisions include draft and settlement edits. Compare the actual
// catalogue when those unrelated changes arrive during price editing.
const catalogueTag = catalogue => createHash('sha256').update(JSON.stringify(catalogue)).digest('hex');

export class Administration {
  constructor(store, audit) {
    this.store = store;
    this.audit = audit;
    this.sql = store.sql;
    this.sql('CREATE TABLE IF NOT EXISTS office (name TEXT PRIMARY KEY, value TEXT NOT NULL)');
    this.sql('CREATE TABLE IF NOT EXISTS activity (id INTEGER PRIMARY KEY, at INTEGER, event TEXT)');
    this.sql('CREATE INDEX IF NOT EXISTS monitor_attempt ON attempt(sequence,sent)');
    this.sql('CREATE INDEX IF NOT EXISTS monitor_time ON sale(at)');
    this.sql(`CREATE TRIGGER IF NOT EXISTS office_events AFTER INSERT ON activity
      BEGIN DELETE FROM activity WHERE id<=NEW.id-500; END`);
    this.sql(`CREATE TRIGGER IF NOT EXISTS office_alert AFTER INSERT ON pending_alert
      BEGIN INSERT INTO activity(at,event) VALUES(unixepoch()*1000,'alert.'||NEW.code); END`);
    this.restore();
    // A previous release could save prices before settling the offer.
    // Reconcile only an approval already started by this phone generation.
    const offer = this.proposal();
    if (offer?.kind === 'prices' && offer.applying) {
      this.store.transaction(() => this.bookSaved(this.store.book().catalogue));
    }
  }

  get(name) {
    const row = this.sql('SELECT value FROM office WHERE name=?', name)[0];
    return row && this.store.vault.read('office/' + name, row.value);
  }

  put(name, data) {
    this.sql('INSERT OR REPLACE INTO office VALUES (?,?)', name, this.store.vault.seal('office/' + name, data));
  }

  log(event) {
    this.sql('INSERT INTO activity(at,event) VALUES(?,?)', this.store.now(), event);
  }

  restore() {
    const saved = this.get('settings');
    if (saved) Object.assign(this.store.config, { seller: saved.seller, iban: saved.iban });
  }

  blocked() { return this.get('stop')?.paused === true; }

  phone() {
    const saved = this.get('settings');
    return { managed: true, settingsVersion: saved?.version ?? 0, formerSellers: saved?.former ?? [] };
  }

  contact() {
    const last = this.get('seen');
    const { generation } = this.store.config;
    const at = this.store.now();
    if (last?.generation !== generation || at - last.at > 30000) this.put('seen', { at, generation });
  }

  support(events) {
    requireInput(Array.isArray(events) && events.length > 0 && events.length <= 20 &&
      events.every(key => typeof key === 'string' && Object.hasOwn(phrases, key)));
    this.put('report', { at: this.store.now(), events });
    this.log('phone.support');
    return {};
  }

  proposal() {
    const proposal = this.get('proposal');
    if (!proposal || proposal.generation !== this.store.config.generation) return null;
    return proposal;
  }

  // Price changes use the phone's normal revisioned catalogue write.
  // Never push over edits made on an offline device.
  saveBook(input) {
    return this.store.saveBook(input, catalogue => {
      this.bookSaved(catalogue);
      this.put('sync', this.store.now());
    });
  }

  bookSaved(catalogue) {
    const offer = this.proposal();
    if (offer?.kind !== 'prices' || same(catalogue, offer.before)) return;
    this.put('proposal', null);
    this.log(offer.applying && same(catalogue, offer.after) ? 'prices.saved' : 'prices.conflict');
  }

  recordProposal(offer, event) {
    this.store.transaction(() => {
      this.put('proposal', offer);
      this.log(event);
    });
  }

  decide({ id, accept, count }) {
    const offer = this.proposal();
    requireInput(typeof accept === 'boolean');
    check(offer && id === offer.id);
    if (!accept) {
      check(!offer.applying);
      this.recordProposal(null, 'proposal.declined');
      return {};
    }
    check(count === this.store.count());
    if (offer.kind === 'prices') {
      check(same(this.store.book().catalogue, offer.before));
      // The phone persists prices locally, then syncs through saveBook.
      // Until then only the same phone can resume this exact approval.
      if (!offer.applying) this.put('proposal', { ...offer, applying: true });
      return offer;
    }
    // A changed destination needs confirmation from the paired phone.
    // Keep seller details for earlier receipts when reprinting them.
    const { seller, iban } = this.store.config;
    check(same(offer.before, { seller, iban }));
    const { settingsVersion, formerSellers } = this.phone();
    if (count && !same(seller, offer.after.seller) && formerSellers.at(-1)?.through !== count) {
      formerSellers.push({ through: count, seller });
    }
    this.store.transaction(() => {
      this.put('settings', { ...offer.after, version: settingsVersion + 1, former: formerSellers });
      this.put('proposal', null);
      this.log('settings.saved');
    });
    this.restore();
    return {};
  }

  snapshot() {
    const { config, channel } = this.store;
    const now = this.store.now();
    const [start] = paymentInstants(paymentDate(now), '00:00:00');
    const tomorrow = new Date(Date.parse(paymentDate(now)) + 86400000).toISOString().slice(0, 10);
    const [end] = paymentInstants(tomorrow, '00:00:00');
    const totals = this.sql(`SELECT method,COUNT(*) AS count,SUM(cents) AS net FROM sale
      JOIN receipt ON sequence=receipt.id WHERE at>=? AND at<? GROUP BY method`, start, end);
    const statuses = this.sql("SELECT status,COUNT(*) AS count,MIN(at) AS oldest, SUM(warnings!='[]') AS warnings FROM sale GROUP BY status");
    const version = this.version();
    let review = this.audit.review();
    try { this.store.checkJournal(); } catch { review = true; }
    const { summary } = this.audit.state();
    const stop = this.get('stop') ?? { paused: false, version: 0 };
    const seen = this.get('seen');
    const paired = this.store.identity()?.generation === config.generation;
    const report = this.get('report');
    if (report && now - report.at > 7 * 86400000) this.put('report', null);
    const proposal = this.proposal();
    return { now, version, report: this.get('report'), totals, statuses, paired, stop, seen: paired && seen?.generation === config.generation ? seen.at : null,
      summary: summary && JSON.parse(summary), review, armed: config.armed,
      stage: config.stage, generation: config.generation, expires: channel.expires,
      pending: proposal && { kind: proposal.kind, id: proposal.id },
      backup: this.get('backup'), sync: this.get('sync'), alerts: this.sql('SELECT code FROM pending_alert'),
      recent: this.sql('SELECT id,at,event FROM activity ORDER BY id DESC LIMIT 100') };
  }

  version() {
    const revision = this.sql('SELECT revision FROM book WHERE id=1')[0]?.revision ?? 0;
    const result = this.sql('SELECT revision FROM report_version WHERE id=1')[0].revision;
    const { register, generation } = this.store.config;
    return { register, generation, count: this.store.count(), revision, result, settings: this.phone().settingsVersion };
  }

  run(action, input) {
    const { config } = this.store;
    if (action === 'overview' && exact(input)) return this.snapshot();
    if (action === 'pause' && exact(input, 'generation', 'version', 'paused')) {
      requireInput(typeof input.paused === 'boolean');
      check(input.generation === config.generation && input.version === (this.get('stop')?.version ?? 0));
      this.put('stop', { version: input.version + 1, paused: input.paused });
      this.log(input.paused ? 'checkout.paused' : 'checkout.released');
      return {};
    }
    if (action === 'events' && exact(input, 'before')) {
      requireInput(Number.isSafeInteger(input.before) && input.before > 0);
      return this.sql('SELECT id,at,event FROM activity WHERE id<? ORDER BY id DESC LIMIT ?', input.before, pageSize);
    }
    if (action === 'attempts' && exact(input, 'sequence', 'before')) {
      requireInput(Number.isSafeInteger(input.sequence) && input.sequence >= 0 &&
        Number.isSafeInteger(input.before) && input.before > 0);
      return this.sql('SELECT rowid AS position,sequence,sent,status,code FROM attempt WHERE rowid<?' +
        (input.sequence ? ' AND sequence=?' : '') + ' ORDER BY rowid DESC LIMIT ?',
      input.before, ...input.sequence ? [input.sequence] : [], pageSize);
    }
    if ((action === 'pending' || action === 'withdraw') && exact(input, 'id')) {
      const offer = this.proposal();
      check(offer && offer.id === input.id);
      if (action === 'pending') return offer;
      check(!offer.applying);
      this.recordProposal(null, 'proposal.withdrawn');
      return {};
    }
    const version = this.version();
    // Exports and archives require a complete snapshot. A proposal only
    // depends on the paired register and the fields being edited.
    if (action !== 'propose') check(same(input?.version, version));
    this.store.checkJournal();
    if (action === 'fresh' && exact(input, 'version')) return { at: this.store.now() };
    if (action === 'verify-backup' && exact(input, 'version', 'nonce')) {
      const prepared = this.get('backup');
      check(prepared && prepared.nonce === input.nonce && same(prepared.version, version));
      if (!prepared.verified) {
        this.put('backup', { ...prepared, verified: this.store.now() });
        this.log('backup.verified');
      }
      return {};
    }
    if (action === 'book' && exact(input, 'version')) {
      const { seller, iban, eic, unit } = config;
      const book = this.store.book();
      return { ...book, seller, iban, eic, unit, catalogueTag: catalogueTag(book.catalogue) };
    }
    if (action === 'history' && exact(input, 'version', 'after')) {
      const page = this.store.history(input.after);
      const due = this.sql('SELECT due FROM sale WHERE sequence>? ORDER BY sequence LIMIT ?', input.after, page.entries.length);
      return { ...page, results: page.results.map((result, index) => ({ ...result, due: due[index].due })) };
    }
    if (action === 'archive' && exact(input, 'version', 'after', 'nonce')) {
      const page = this.store.archive({ ...input.version, after: input.after, nonce: input.nonce });
      if (page.next === input.version.count) {
        this.put('backup', { at: this.store.now(), nonce: input.nonce, version: input.version });
        this.log('backup.generated');
      }
      return page;
    }
    if (action === 'propose' && exact(input, 'version', 'kind', 'after')) {
      const { after, kind } = input;
      const base = input.version;
      check(!this.proposal() && base?.register === version.register && base.generation === version.generation);
      let before;
      if (kind === 'prices') {
        before = this.store.book().catalogue;
        check(base.revision === version.revision || base.catalogueTag === catalogueTag(before));
        requireInput(validCatalogue(after) && after.nextItem >= before.nextItem);
        const ids = new Set(before.items.map(item => item.id));
        requireInput(after.items.every(item => item.id >= before.nextItem || ids.has(item.id)));
      } else {
        check(base.settings === version.settings);
        before = { seller: config.seller, iban: config.iban };
        requireInput(kind === 'settings' && exact(after, 'seller', 'iban') && sellerInfo(after.seller) &&
          after.seller.ico === before.seller.ico && (after.iban === null ||
            (typeof after.iban === 'string' && receivingAccount(after.iban)?.iban === after.iban)));
      }
      requireInput(!same(before, after));
      this.recordProposal({ kind, id: randomUUID(), generation: config.generation, before, after }, 'proposal.' + kind);
      return {};
    }
    throw new InvalidSale();
  }
}
