import { randomUUID } from 'node:crypto';
import { MAX_RECEIPT } from '../app/money.js';
import { initSupport, pruneSupport } from './support.js';

// All monetary values in the journal are integer haléře. The server will
// never accept catalogue labels, account numbers, credentials or JSX/HTML.
export const deadlineMs = 48 * 3600000;
const leaseMs = 30000;
const maxDelay = 300000;
const approachingDeadline = (sale, now) => {
  const left = sale.at + deadlineMs - now;
  return left > 0 && left <= 600000;
};
const fields = ['register', 'sequence', 'at', 'cents', 'kind', 'parent'];
export class AwaitingRecord extends Error {}
export class Conflict extends Error {}
export class InvalidSale extends Error {}

function assertInput(ok) {
  if (!ok) throw new InvalidSale('Invalid sale');
}

function validate(data, now, scope) {
  assertInput(data && typeof data === 'object' && Object.keys(data).length === fields.length &&
    fields.every(key => Object.hasOwn(data, key)));
  const { register, sequence, at, cents, kind, parent } = data;
  assertInput(typeof register === 'string' && (scope ? scope.allows(register, at) : /^PG-[0-9A-F]{12}$/.test(register)));
  assertInput(Number.isSafeInteger(sequence) && sequence > 0);
  assertInput(Number.isSafeInteger(at) && at >= Date.UTC(2026, 6, 1) && at <= now + 5 * 60000);
  assertInput(Number.isSafeInteger(cents) && cents !== 0 && Math.abs(cents) <= MAX_RECEIPT);
  assertInput(['sale', 'refund', 'reverse', 'corrected'].includes(kind));
  assertInput((kind === 'sale' || kind === 'corrected') === (cents > 0));
  assertInput(kind === 'sale' ? parent === null : Number.isSafeInteger(parent) && parent > 0 && parent < sequence);
}

const schema = [
  `CREATE TABLE IF NOT EXISTS sale (
    register TEXT NOT NULL, sequence INTEGER NOT NULL, at INTEGER NOT NULL,
    cents INTEGER NOT NULL, kind TEXT NOT NULL, parent INTEGER,
    status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, due INTEGER,
    active TEXT, pok TEXT, received TEXT, code INTEGER, warnings TEXT NOT NULL DEFAULT '[]',
    PRIMARY KEY (register,sequence),
    FOREIGN KEY(register,parent) REFERENCES sale(register,sequence))`,
  'CREATE INDEX IF NOT EXISTS due_sale ON sale(due)',
  'CREATE INDEX IF NOT EXISTS corrections ON sale(register,parent)',
  `CREATE TABLE IF NOT EXISTS attempt (
    id TEXT PRIMARY KEY, register TEXT NOT NULL, sequence INTEGER NOT NULL, sent INTEGER NOT NULL,
    status TEXT NOT NULL, code INTEGER, trace TEXT,
    FOREIGN KEY(register,sequence) REFERENCES sale(register,sequence))`,
  'CREATE INDEX IF NOT EXISTS recent_attempts ON attempt(register,sequence)'
];

const keys = row => [row.register, row.sequence];

export class Ledger {
  constructor(storage, send, now = Date.now, scope = null) {
    this.scope = scope;
    this.sql = storage.sql;
    this.transaction = storage.transaction;
    this.send = send;
    this.now = now;
    for (const statement of schema) this.sql(statement);
    initSupport(this.sql);
    pruneSupport(this);
  }

  find(register, sequence) {
    return this.sql('SELECT * FROM sale WHERE register=? AND sequence=?', register, sequence)[0];
  }

  lastSequence(register) {
    return this.sql('SELECT MAX(sequence) AS n FROM sale WHERE register=?', register)[0].n ?? 0;
  }

  // Read-only comparison. Never create an outbox entry while restoring a
  // backup, even when the file is newer than the server's own snapshot.
  checkBackup(input) {
    assertInput(input && Object.keys(input).length === 2);
    const { count, records } = input;
    assertInput(Number.isSafeInteger(count) && count > 0 && Array.isArray(records) &&
      records.length > 0 && records.length <= 5);
    records.forEach(record => validate(record, this.now(), this.scope));
    const { register, sequence: start } = records[0];
    const stats = this.sql('SELECT COUNT(*) AS n, MAX(sequence) AS last FROM sale WHERE register=?', register)[0];
    if (stats.n !== count || stats.last !== count) throw new Conflict();
    const warnings = records.map((record, i) => {
      const row = this.find(register, start + i);
      if (!row || row.status !== 'accepted' || fields.some(k => row[k] !== record[k])) throw new Conflict();
      return JSON.parse(row.warnings);
    });
    return { register, start, warnings };
  }

  append(data) {
    return this.transaction(() => this.insert(data));
  }

  // Commit a price fix as a pair even if the mobile tab disappears while
  // the first acknowledgement is in flight.
  appendCorrection(pair) {
    assertInput(Array.isArray(pair) && pair.length === 2);
    return this.transaction(() => {
      const first = this.insert(pair[0]);
      const next = this.insert(pair[1]);
      assertInput(first.kind === 'reverse' && next.kind === 'corrected' &&
        first.register === next.register && first.parent === next.parent &&
        first.sequence + 1 === next.sequence && first.at === next.at);
      return first;
    });
  }

  insert(data) {
    const now = this.now();
    validate(data, now, this.scope);
    const row = this.find(...keys(data));
    if (row) {
      if (fields.some(k => row[k] !== data[k])) throw new Conflict('Receipt already recorded');
      return row;
    }
    const { register, sequence, at, cents, kind, parent } = data;
    if (this.scope && sequence !== this.lastSequence(register) + 1) throw new AwaitingRecord();
    if (parent) {
      const original = this.find(register, parent);
      // A phone can lose a POST before it reaches us. Do not mark a
      // following correction as refused while earlier rows are missing.
      const prior = this.sql('SELECT COUNT(*) AS n FROM sale WHERE register=? AND sequence<?',
        register, sequence)[0].n;
      if (!original || prior !== sequence - 1) throw new AwaitingRecord();
      assertInput(original.cents > 0 && original.at <= at);
      const linked = this.sql('SELECT cents FROM sale WHERE register=? AND parent=?', register, parent);
      const balance = linked.reduce((sum, item) => sum + item.cents, original.cents);
      assertInput(!linked.some(item => item.cents > 0));
      if (kind === 'corrected') assertInput(balance === 0);
      else assertInput(kind === 'reverse' ? balance === -cents : balance >= -cents);
    }
    this.sql(`INSERT INTO sale(register,sequence,at,cents,kind,parent,status,due)
      VALUES (?,?,?,?,?,?,'waiting',?)`, register, sequence, at, cents, kind, parent, now);
    return this.find(register, sequence);
  }

  // A correction must wait until the original and preceding returns have
  // a verified receipt. This also covers a reversal followed by re-entry.
  dependency(row) {
    if (!row.parent) return false;
    return !!this.sql(`SELECT 1 FROM sale WHERE register=? AND sequence<?
      AND (sequence=? OR parent=?) AND status!='accepted' LIMIT 1`,
    row.register, row.sequence, row.parent, row.parent)[0];
  }

  // Only consecutive abandoned attempts extend the next lease. The
  // attempt log survives restarts and late replies can resolve old leases.
  // Read at most four rows, enough to reach the five-minute ceiling.
  transmissionLease(row, now) {
    if (!row.active) return leaseMs;
    this.sql("UPDATE attempt SET status='interrupted' WHERE id=? AND status='sending'", row.active);
    const recent = this.sql(`SELECT status FROM attempt WHERE register=? AND sequence=?
      ORDER BY rowid DESC LIMIT 4`, ...keys(row));
    let interrupted = 0;
    for (const attempt of recent) {
      if (attempt.status !== 'interrupted') break;
      interrupted++;
    }
    if (interrupted >= 3) this.scope?.onStall?.();
    return approachingDeadline(row, now) ? leaseMs : Math.min(maxDelay, leaseMs * 2 ** interrupted);
  }

  claim(register, sequence) {
    return this.transaction(() => {
      const row = this.find(register, sequence);
      const now = this.now();
      if (!row || row.due === null || row.due > now || this.dependency(row)) return null;
      const lease = this.transmissionLease(row, now);
      // Check the register's original receipt in this same transaction,
      // before consuming a transmission attempt. Leave a disagreement
      // for review without repeatedly waking the retry alarm.
      if (this.scope?.matches && !this.scope.matches(row)) {
        this.sql("UPDATE sale SET status='conflict',due=NULL,active=NULL WHERE register=? AND sequence=?",
          register, sequence);
        return null;
      }
      const attempt = { id: randomUUID(), sent: now, first: row.attempts === 0, check: false };
      this.sql(`INSERT INTO attempt(id,register,sequence,sent,status) VALUES (?,?,?,?,'sending')`,
        attempt.id, register, sequence, now);
      this.sql(`UPDATE sale SET attempts=attempts+1,status='sending',active=?,due=?
        WHERE register=? AND sequence=?`, attempt.id, now + lease, register, sequence);
      return { sale: Object.fromEntries(fields.map(k => [k, row[k]])), attempt, count: row.attempts + 1 };
    });
  }

  finish({ sale, attempt, count }, result) {
    const { status, code = null, trace = null, warnings = [], pok = null, received = null } = result;
    if (!['retry', 'accepted', 'rejected', 'review'].includes(status) || (status === 'accepted' && !pok)) {
      throw new Error('Invalid channel result');
    }
    const now = this.now();
    // Reserve more retry opportunities near the original elapsed deadline.
    // Never discard an overdue sale or reset the deadline after a retry.
    const ceiling = approachingDeadline(sale, now) ? 15000 : maxDelay;
    const delay = Math.min(ceiling, 5000 * 2 ** Math.min(count - 1, 6));
    const due = status === 'retry' ? now + delay : null;
    this.transaction(() => {
      // The response must belong to a real, unresolved attempt. A connection
      // may have outlived its lease, including while a retry is in flight.
      const attempts = this.sql(`UPDATE attempt SET status=?,code=?,trace=?
        WHERE id=? AND register=? AND sequence=? AND status IN ('sending','interrupted') RETURNING id`,
      status, code, trace, attempt.id, ...keys(sale));
      if (!attempts.length) return;
      const row = this.find(...keys(sale));
      if (!row || ['accepted', 'conflict', 'review'].includes(row.status)) return;
      if (row.active !== attempt.id && !['accepted', 'review'].includes(status)) return;
      // A verified confirmation settles the identical sale, even if a
      // newer attempt failed. Never transfer it to a changed receipt.
      if (fields.some(k => row[k] !== sale[k]) || (this.scope?.matches && !this.scope.matches(row))) {
        this.sql("UPDATE sale SET status='conflict',due=NULL,active=NULL WHERE register=? AND sequence=?", ...keys(sale));
        return;
      }
      this.sql(`UPDATE sale SET status=?,code=?,due=?,active=NULL,pok=?,received=?,warnings=?
        WHERE register=? AND sequence=?`,
      status, code, due, pok, received, JSON.stringify(warnings), ...keys(sale));
    });
  }

  async deliver(register, sequence) {
    const job = this.claim(register, sequence);
    if (!job) return;
    let result;
    try {
      result = await this.send(job.sale, job.attempt);
    } catch {
      // A timeout and an unverifiable reply leave the outcome unknown.
      result = { status: 'retry' };
    }
    this.finish(job, result);
  }

  state(register, sequence) {
    const row = this.find(register, sequence);
    const status = this.dependency(row) ? 'blocked' : row.status;
    return { register, sequence, status, code: row.code, warnings: JSON.parse(row.warnings),
      overdue: row.status !== 'accepted' && this.now() >= row.at + deadlineMs };
  }

  async submit(data) {
    const row = Array.isArray(data) ? this.appendCorrection(data) : this.append(data);
    await this.deliver(...keys(row));
    return this.state(...keys(row));
  }

  next() {
    // Filter in SQLite before materialising a potentially large offline
    // backlog. A blocked correction must not hide an independent sale.
    return this.sql(`SELECT s.* FROM sale AS s WHERE s.due IS NOT NULL
      AND (s.parent IS NULL OR NOT EXISTS (
        SELECT 1 FROM sale AS prior WHERE prior.register=s.register AND prior.sequence<s.sequence
        AND (prior.sequence=s.parent OR prior.parent=s.parent) AND prior.status!='accepted'
      )) ORDER BY s.due, s.sequence LIMIT 1`)[0];
  }

  async drain(limit = 8) {
    for (let i = 0; i < limit; i++) {
      const row = this.next();
      if (!row || row.due > this.now()) break;
      await this.deliver(...keys(row));
    }
  }
}
