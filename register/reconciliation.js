// A bounded, read-only comparison of receipts, the outbox, transmission
// attempts and private signer confirmations. Never submits or repairs sales.
import { Conflict } from '../reporting/ledger.js';
import { record } from './records.js';
import { recount } from './recount.js';
import { validPeriod } from './period.js';
import { registerAlerts } from './alerts.js';

const minute = 60000;
const pageSize = 60;
const interval = 12 * 60 * minute;
const followUp = 5 * minute;
const ensure = ok => { if (!ok) throw new Conflict(); };

export class Reconciliation {
  constructor(book) {
    this.book = book;
    this.sql = book.sql;
    this.now = book.now;
    this.sql('CREATE INDEX IF NOT EXISTS sale_attempts ON attempt(register,sequence,status)');
    this.sql("CREATE INDEX IF NOT EXISTS waiting_reports ON sale(at) WHERE status!='accepted'");
    this.sql("CREATE INDEX IF NOT EXISTS review_reports ON sale(sequence) WHERE status='review'");
    this.sql('CREATE TABLE IF NOT EXISTS reconciliation (id INTEGER PRIMARY KEY CHECK(id=1), due INTEGER NOT NULL, progress TEXT, summary TEXT, problem INTEGER NOT NULL)');
    this.sql('INSERT OR IGNORE INTO reconciliation VALUES(1,?,NULL,NULL,0)', this.now() + 15000);
    // Persist the signal with the decision, including alarm-driven retries.
    this.sql(`CREATE TRIGGER IF NOT EXISTS needs_attention AFTER UPDATE ON sale
      WHEN NEW.status='rejected' OR (NEW.status='accepted' AND NEW.warnings!='[]')
      BEGIN INSERT OR IGNORE INTO pending_alert VALUES('reporting',0); END`);
  }

  alert(code) {
    if (registerAlerts.includes(code)) this.sql('INSERT OR IGNORE INTO pending_alert VALUES(?,?)', code, this.now());
  }

  async forward(notify) {
    const row = this.sql('SELECT code FROM pending_alert WHERE due<=? ORDER BY due,code LIMIT 1', this.now())[0];
    if (!row) return;
    this.sql('UPDATE pending_alert SET due=? WHERE code=?', this.now() + minute, row.code);
    try {
      if (await notify(row.code)) this.sql('DELETE FROM pending_alert WHERE code=?', row.code);
    } catch { /* The receiving service may be restarting. Retain the alert. */ }
  }

  state() {
    return this.sql('SELECT * FROM reconciliation WHERE id=1')[0];
  }

  review() {
    return this.state().problem === 1 || this.sql("SELECT 1 FROM sale WHERE status='review' LIMIT 1").length !== 0;
  }

  next() {
    const [{ due }] = this.sql('SELECT MIN(due) AS due FROM pending_alert');
    return Math.min(this.state().due, due ?? Infinity);
  }

  // Check unresolved reports after each delivery, independently of the
  // longer scan. Blocked refunds and original sale times are included.
  urgent() {
    if (this.review() || this.sql("SELECT 1 FROM sale WHERE status='conflict' LIMIT 1").length) this.alert('reconciliation');
    if (this.sql("SELECT 1 FROM sale WHERE status!='accepted' AND (status='rejected' OR at<=?) LIMIT 1",
      this.now() - 15 * minute).length) this.alert('reporting');
  }

  checkAttempts(sale, result) {
    const [row] = this.sql(`SELECT s.status,s.due,s.active,s.pok,s.received,COUNT(a.id) AS n,
      COUNT(*) FILTER (WHERE a.status='accepted') AS ok,
      COUNT(*) FILTER (WHERE a.status=s.status AND (s.active IS NULL OR a.id=s.active)) AS matching
      FROM sale s LEFT JOIN attempt a ON a.register=s.register AND a.sequence=s.sequence
      WHERE s.register=? AND s.sequence=? GROUP BY s.register,s.sequence`, sale.register, sale.sequence);
    const { status, active, due, ok, n, matching } = row;
    ensure(status === (result.status === 'blocked' ? 'waiting' : result.status));
    ensure(n === result.attempts && (ok > 0) === (status === 'accepted'));
    // A rejected attempt can be manually released back to waiting.
    // A transmission lease, by contrast, must name the in-flight attempt.
    ensure(status === 'waiting' || matching > 0);
    ensure(status === 'sending' ? !!active : active === null);
    ensure(['waiting', 'sending', 'retry'].includes(status) ?
      Number.isSafeInteger(due) && due > 0 && due <= this.now() + followUp : due === null);
    ensure(status === 'accepted' || (row.pok === null && row.received === null));
  }

  page(progress) {
    const { register, stage } = this.book.config;
    const { after, through } = progress;
    const rows = this.sql('SELECT * FROM receipt WHERE id>? AND id<=? ORDER BY id LIMIT ?', after, through, pageSize);
    ensure(rows.length === Math.min(pageSize, through - after));
    const confirmations = [];
    for (const row of rows) {
      ensure(row.id === ++progress.after);
      const entry = this.book.decode(row);
      const sale = record(entry, register);
      const status = this.book.state(entry.id, entry);
      ensure(validPeriod(stage, sale.at));
      const original = sale.parent && this.book.readEntry(sale.parent);
      const earlier = sale.parent ? this.sql('SELECT sequence FROM sale WHERE register=? AND parent=? AND sequence<? ORDER BY sequence',
        register, sale.parent, entry.id).map(item => this.book.readEntry(item.sequence)) : [];
      const cents = recount(entry, original, earlier);
      ensure(cents === sale.cents && Number.isSafeInteger(progress.net += cents));
      this.checkAttempts(sale, status);
      if (status.status === 'accepted') {
        const { pok, received, warnings } = status;
        confirmations.push({ sale, pok, received, warnings });
        progress.accepted++;
        ensure(Number.isSafeInteger(progress.confirmed += cents));
      } else {
        confirmations.push({ sale, pending: status.attempts ? status.status : 'unsubmitted' });
      }
    }
    return confirmations;
  }

  finish(progress) {
    this.book.checkJournal();
    const { through, net, accepted, confirmed, version } = progress;
    const [{ n, sum, ok, amount }] = this.sql("SELECT COUNT(*) AS n, COALESCE(SUM(cents),0) AS sum, " +
      "COUNT(*) FILTER (WHERE status='accepted') AS ok, COALESCE(SUM(cents) FILTER (WHERE status='accepted'),0) AS amount " +
      'FROM sale WHERE sequence<=?', through);
    ensure(n === through && sum === net && Number.isSafeInteger(amount));
    const moving = this.revision() !== version;
    // A verified payment can arrive while a different page is being
    // checked. Revisit changing evidence instead of reporting a false alarm.
    if (!moving) ensure(ok === accepted && amount === confirmed);
    const changed = moving || this.book.count() !== through;
    const summary = JSON.stringify({ at: this.now(), through, net, accepted: ok, confirmed: amount, changed });
    this.sql('UPDATE reconciliation SET due=?,progress=NULL,summary=?,problem=CASE WHEN ? THEN problem ELSE 0 END WHERE id=1',
      this.now() + (changed ? followUp : interval), summary, Number(changed));
  }

  revision() {
    return this.sql('SELECT revision FROM report_version WHERE id=1')[0].revision;
  }

  changedDuringComparison(high, version, before, rows) {
    // The signer also compares its highest sequence with the register.
    if (this.book.count() !== high) return true;
    if (this.revision() === version) return false;
    return JSON.stringify(this.page({ ...before })) !== JSON.stringify(rows);
  }

  async scan(compare) {
    const task = this.state();
    if (task.due > this.now()) return;
    try {
      const checkpoint = task.progress === null ? null : JSON.parse(task.progress);
      // Format identifies the saved cursor. Version tracks journal changes.
      // Preserve newer formats for a compatible release. An untagged cursor
      // has the same fields and gains its tag at the next successful write.
      if (checkpoint?.format !== undefined && checkpoint.format !== 1) {
        this.sql('UPDATE reconciliation SET due=?,problem=1 WHERE id=1', this.now() + followUp);
        this.alert('reconciliation');
        return;
      }
      this.book.checkJournal();
      const high = this.book.count();
      const version = this.revision();
      if (task.progress !== null) {
        ensure(checkpoint && ['through', 'after', 'net', 'accepted', 'confirmed', 'version', 'retries']
          .every(key => Number.isSafeInteger(checkpoint[key])));
        ensure(checkpoint.after >= 0 && checkpoint.after % pageSize === 0 &&
          (checkpoint.after < checkpoint.through || (checkpoint.after === 0 && checkpoint.through === 0)) &&
          checkpoint.through <= high &&
          checkpoint.accepted >= 0 && checkpoint.accepted <= checkpoint.after &&
          checkpoint.version >= 0 && checkpoint.version <= version &&
          checkpoint.retries >= 0 && checkpoint.retries <= 3);
      }
      // The scan's version determines when a full recheck is needed.
      // Only a change to this page during the RPC can invalidate its answer.
      const before = checkpoint?.after ? { ...checkpoint, format: 1 } :
        { format: 1, through: high, after: 0, net: 0, accepted: 0, confirmed: 0, version };
      const progress = { ...before, retries: 0 };
      const rows = this.page(progress);
      let matched;
      try { matched = await compare(rows, high); } catch { /* retry below */ }
      if (matched == null || (matched === false && this.changedDuringComparison(high, version, before, rows))) {
        // Keep the last completed page, never its tentative sums. Escalate
        // persistent uncertainty without claiming an accounting mismatch.
        const retries = Math.min(3, (checkpoint?.retries ?? 0) + 1);
        this.sql('UPDATE reconciliation SET due=?,progress=? WHERE id=1',
          this.now() + minute, JSON.stringify({ ...before, retries }));
        if (retries === 3) this.alert('reconciliation');
        return;
      }
      ensure(matched === true);
      if (progress.after === progress.through) this.finish(progress);
      else this.sql('UPDATE reconciliation SET due=?,progress=? WHERE id=1',
        this.now() + 1000, JSON.stringify(progress));
    } catch {
      this.sql('UPDATE reconciliation SET due=?,progress=NULL,problem=1 WHERE id=1', this.now() + followUp);
      this.alert('reconciliation');
    }
  }
}
