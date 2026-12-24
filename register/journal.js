import { createHash } from 'node:crypto';
import { vault } from './vault.js';
export { vault };
import { AwaitingRecord, Conflict, InvalidSale, Ledger } from '../reporting/ledger.js';
import { validPeriod } from './period.js';
import { validResult } from './evidence.js';
import { record, validCatalogue, validateReturns } from './records.js';
import { validChecks } from '../app/transfers.js';
import { uuid4 } from '../reporting/soap.js';

export class DifferentPhone extends Error {}
export class NotOpen extends Error {}
export class SnapshotChanged extends Conflict {}
const assert = ok => { if (!ok) throw new InvalidSale(); };
const sha = value => createHash('sha256').update(value).digest('hex');
const checksPerPage = 1000;

export class Cashbook {
  constructor(storage, config, channel, now = Date.now) {
    this.sql = storage.sql;
    this.transaction = storage.transaction;
    this.now = now;
    this.config = config;
    this.channel = channel;
    this.vault = vault(config);
    this.sql('CREATE TABLE IF NOT EXISTS pending_alert (code TEXT PRIMARY KEY, due INTEGER NOT NULL)');
    this.ledger = new Ledger(storage, (sale, attempt) => {
      if (!this.open()) throw new NotOpen();
      return this.channel.send(sale, attempt);
    }, now, {
      allows: (register, at) => register === config.register && validPeriod(config.stage, at),
      matches: row => this.matches(row),
      // Persist escalation with the claim, before contacting the signer.
      onStall: () => this.sql("INSERT OR IGNORE INTO pending_alert VALUES('reporting',0)")
    });
    this.sql("CREATE INDEX IF NOT EXISTS sale_conflict ON sale(sequence) WHERE status='conflict'");
    this.sql('CREATE TABLE IF NOT EXISTS identity (id INTEGER PRIMARY KEY CHECK(id=1), scope TEXT NOT NULL, generation INTEGER NOT NULL, phone TEXT NOT NULL)');
    this.sql('CREATE TABLE IF NOT EXISTS receipt (id INTEGER PRIMARY KEY, method TEXT NOT NULL, value TEXT NOT NULL)');
    // Keep an independent high-water mark, including when both the final
    // receipt and its outbox row have disappeared. Never reuse that number.
    this.sql('CREATE TABLE IF NOT EXISTS issued (id INTEGER PRIMARY KEY CHECK(id=1), last INTEGER NOT NULL)');
    this.sql('INSERT OR IGNORE INTO issued SELECT 1,COALESCE(MAX(id),0) FROM receipt');
    this.sql('CREATE TABLE IF NOT EXISTS book (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, value TEXT NOT NULL)');
    this.sql('CREATE TABLE IF NOT EXISTS transfer_page (id INTEGER PRIMARY KEY, value TEXT NOT NULL)');
    // Count pins new receipts and book.revision pins catalogue/transfer edits.
    // An alarm or manual retry can also change an existing receipt's evidence.
    // Track those updates in the same SQLite transaction, including rollbacks.
    this.sql('CREATE TABLE IF NOT EXISTS report_version (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL)');
    this.sql('INSERT OR IGNORE INTO report_version(id,revision) VALUES (1,0)');
    this.sql(`CREATE TRIGGER IF NOT EXISTS report_changed AFTER UPDATE ON sale
      BEGIN UPDATE report_version SET revision=revision+1 WHERE id=1; END`);
    this.identity();
  }

  identity() {
    const row = this.sql('SELECT * FROM identity WHERE id=1')[0];
    if (row && (row.scope !== this.config.scope || row.generation > this.config.generation)) throw new Conflict();
    return row;
  }

  pair(token, join = false) {
    assert(typeof token === 'string' && /^[a-f0-9]{64}$/.test(token));
    this.checkJournal();
    const { scope, generation } = this.config;
    const phone = sha(token);
    this.transaction(() => {
      const row = this.identity();
      if (row && generation === row.generation) {
        if (row.phone !== phone) throw new DifferentPhone();
        return;
      }
      if (!join || (row && row.phone === phone)) throw new DifferentPhone();
      this.sql('INSERT OR REPLACE INTO identity(id,scope,generation,phone) VALUES (1,?,?,?)', scope, generation, phone);
    });
  }

  open() {
    this.identity();
    return this.config.armed && validPeriod(this.config.stage, this.now());
  }

  count() {
    return this.ledger.lastSequence(this.config.register);
  }

  checkJournal() {
    const [{ last, highest }] = this.sql('SELECT last,(SELECT COALESCE(MAX(id),0) FROM receipt) AS highest FROM issued WHERE id=1');
    if (last !== highest || last !== this.count() ||
      this.sql("SELECT 1 FROM sale WHERE status='conflict' LIMIT 1").length) throw new Conflict();
  }

  decode(row) {
    let entry;
    try { entry = this.vault.read(row.id, row.value); } catch { throw new Conflict(); }
    if (entry?.id !== row.id || entry.method !== row.method) throw new Conflict();
    return entry;
  }

  readEntry(id) {
    const row = this.sql('SELECT * FROM receipt WHERE id=?', id)[0];
    return row && this.decode(row);
  }

  matches(row, entry) {
    if (!row || row.status === 'conflict') return false;
    if (row.status !== 'accepted' && (row.pok !== null || row.received !== null)) return false;
    if (row.due !== null && !['waiting', 'retry', 'sending'].includes(row.status)) return false;
    try {
      const expected = record(entry ?? this.readEntry(row.sequence), this.config.register);
      return Object.keys(expected).every(key => expected[key] === row[key]);
    } catch (error) {
      if (error instanceof Conflict || error instanceof InvalidSale) return false;
      throw error;
    }
  }

  state(id, entry) {
    const { register } = this.config;
    const row = this.ledger.find(register, id);
    if (!this.matches(row, entry)) throw new Conflict();
    const result = { ...this.ledger.state(register, id), attempts: row.attempts };
    if (result.status === 'accepted') Object.assign(result, { pok: row.pok, received: row.received });
    if (!validResult(register, id, result)) throw new Conflict();
    return result;
  }

  // The replacement phone receives the journal in read-only pages. It
  // resumes pending rows by their old numbers, never by creating copies.
  history(after) {
    const count = this.count();
    assert(Number.isSafeInteger(after) && after >= 0 && after <= count);
    const rows = this.sql('SELECT * FROM receipt WHERE id>? ORDER BY id LIMIT 40', after);
    if (rows.length !== Math.min(40, count - after) || rows.some((row, i) => row.id !== after + i + 1)) throw new Conflict();
    const entries = rows.map(row => this.decode(row));
    return { register: this.config.register, after, count, entries,
      results: entries.map(entry => this.state(entry.id, entry)) };
  }

  // Compare the phone's accepted prefix even if a restored database has
  // exactly the same receipt count. No item labels or payment details.
  confirmations(after, through) {
    assert(Number.isSafeInteger(after) && after >= 0 && Number.isSafeInteger(through) &&
      through > after && through - after <= 500 && through <= this.count());
    const rows = this.sql(`SELECT sequence, at, cents, pok, received FROM sale
      WHERE register=? AND sequence>? AND sequence<=? AND status='accepted' ORDER BY sequence`,
    this.config.register, after, through);
    if (rows.length !== through - after) throw new Conflict();
    return rows;
  }

  // Independent, encrypted pages. The download never contains a key.
  // Reject a moving journal, including edits to the catalogue or checks.
  archive({ after, count, revision, nonce }) {
    assert(typeof nonce === 'string' && uuid4.test(nonce));
    const saved = this.sql('SELECT revision FROM book WHERE id=1')[0]?.revision ?? 0;
    if (count !== this.count() || revision !== saved) throw new SnapshotChanged();
    const page = this.history(after);
    const [{ revision: resultRevision }] = this.sql('SELECT revision FROM report_version WHERE id=1');
    const data = { ...page, revision, resultRevision, at: this.now(), ...(after === 0 && { book: this.book() }) };
    const sealed = this.vault.seal('archive/' + nonce + '/' + after, data);
    return { sealed, resultRevision, next: after + page.entries.length };
  }

  book() {
    const { revision, catalogue, paymentChecks } = this.readBook();
    return { revision, catalogue, paymentChecks };
  }

  // Completed pages are immutable. Only the unfinished tail shares the
  // catalogue row. Existing single-row books convert on their next save.
  readBook() {
    const row = this.sql('SELECT * FROM book WHERE id=1')[0];
    const data = row ? this.vault.read('book', row.value) : { catalogue: this.config.prices, paymentChecks: [] };
    const pages = this.sql('SELECT id,value FROM transfer_page ORDER BY id');
    const completed = data.completed ?? 0;
    if (pages.length !== completed) throw new Conflict();
    const paymentChecks = [];
    for (const [id, page] of pages.entries()) {
      if (page.id !== id) throw new Conflict();
      const checks = this.vault.read('transfer/' + id, page.value);
      if (!Array.isArray(checks) || checks.length !== checksPerPage) throw new Conflict();
      paymentChecks.push(...checks);
    }
    const tail = data.completed === undefined ? data.paymentChecks : data.tail;
    if (!Array.isArray(tail)) throw new Conflict();
    return { revision: row?.revision ?? 0, catalogue: data.catalogue, paymentChecks: paymentChecks.concat(tail), completed };
  }

  saveBook({ catalogue, paymentChecks, revision, count, offset = 0 }, onSaved) {
    assert(positiveRevision(revision) && validCatalogue(catalogue) && Array.isArray(paymentChecks));
    const before = this.readBook();
    assert(Number.isSafeInteger(offset) && offset >= 0);
    if (offset > before.paymentChecks.length) throw new Conflict();
    if (offset) paymentChecks = before.paymentChecks.slice(0, offset).concat(paymentChecks);
    if (count !== this.count() || revision < before.revision) throw new SnapshotChanged();
    const entries = [];
    for (const row of this.sql("SELECT receipt.id,sale.at FROM receipt JOIN sale ON receipt.id=sale.sequence WHERE receipt.method='qr'")) {
      entries[row.id - 1] = { status: 'saved', method: 'qr', savedAt: row.at };
    }
    assert(validChecks({ entries, paymentChecks, register: this.config.register }));
    if (before.paymentChecks.length > paymentChecks.length ||
        before.paymentChecks.some((check, i) => JSON.stringify(check) !== JSON.stringify(paymentChecks[i])) ||
        (revision === before.revision && (JSON.stringify(before.catalogue) !== JSON.stringify(catalogue) ||
          before.paymentChecks.length !== paymentChecks.length))) throw new Conflict();
    return this.transaction(() => {
      const completed = Math.floor(paymentChecks.length / checksPerPage);
      for (let id = before.completed; id < completed; id++) {
        const checks = paymentChecks.slice(id * checksPerPage, (id + 1) * checksPerPage);
        this.sql('INSERT INTO transfer_page VALUES (?,?)', id, this.vault.seal('transfer/' + id, checks));
      }
      const tail = paymentChecks.slice(completed * checksPerPage);
      const value = this.vault.seal('book', { catalogue, completed, tail });
      this.sql('INSERT OR REPLACE INTO book VALUES (1,?,?)', revision, value);
      // A managed register closes the proposal and records the sync in
      // this same synchronous transaction. No network work belongs here.
      onSaved?.(catalogue);
      return { revision };
    });
  }

  append(entries) {
    if (!this.open()) throw new NotOpen();
    this.checkJournal();
    assert(Array.isArray(entries) && [1, 2].includes(entries.length));
    const records = entries.map(entry => record(entry, this.config.register));
    if (records.length === 2) {
      const [a, b] = records;
      assert(a.kind === 'reverse' && b.kind === 'corrected' && a.parent === b.parent &&
        a.sequence + 1 === b.sequence && a.at === b.at);
    }
    return this.transaction(() => {
      for (const [i, entry] of entries.entries()) {
        const item = records[i];
        const prior = this.readEntry(item.sequence);
        if (prior) {
          if (JSON.stringify(prior) !== JSON.stringify(entry) ||
              !this.matches(this.ledger.find(item.register, item.sequence), prior)) throw new Conflict();
          continue;
        }
        // Disabling QR stops new collections. Returns still use the
        // original method, checked below. A price adjustment is allowed
        // only alongside its validated reversal of that same QR sale.
        if (entry.type === 'sale' && entry.method === 'qr') {
          assert(this.config.iban || (i === 1 && entries[0].method === 'qr'));
        }
        if (item.sequence !== this.count() + 1) throw new AwaitingRecord();
        if (item.kind === 'reverse' || item.kind === 'refund') {
          const linked = this.sql('SELECT sequence FROM sale WHERE register=? AND parent=? ORDER BY sequence',
            item.register, item.parent).map(row => this.readEntry(row.sequence));
          validateReturns(entry, this.readEntry(item.parent), linked);
        }
        this.ledger.insert(item);
        this.sql('INSERT INTO receipt VALUES (?,?,?)', entry.id, entry.method, this.vault.seal(entry.id, entry));
        this.sql('UPDATE issued SET last=? WHERE id=1', entry.id);
      }
      return records[0].sequence;
    });
  }
}

function positiveRevision(revision) {
  return Number.isSafeInteger(revision) && revision > 0;
}
