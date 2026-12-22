// A read-only troubleshooting view. Never print identities, request IDs,
// amounts, POKs, browser events, certificate material or original payloads.
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { deadlineMs } from './ledger.js';

const iso = value => value == null ? null : new Date(value).toISOString();

export function journalStatus(sql, now = Date.now()) {
  const aggregate = sql(`SELECT COUNT(*) AS records,
    COUNT(*) FILTER(WHERE status='accepted') AS confirmed,
    COUNT(*) FILTER(WHERE status='rejected') AS rejected,
    COUNT(*) FILTER(WHERE status IN ('waiting','sending','retry')) AS queued,
    COUNT(*) FILTER(WHERE warnings!='[]') AS warnings,
    COUNT(*) FILTER(WHERE status!='accepted' AND at<=?) AS overdue,
    MIN(at) FILTER(WHERE status!='accepted') AS oldest
    FROM sale`, now - deadlineMs)[0];
  const recent = sql(`SELECT sent, status, code FROM attempt ORDER BY sent DESC, rowid DESC LIMIT 20`);
  const { oldest, ...counts } = aggregate;
  return { ...counts, oldestUnconfirmed: iso(oldest),
    recentAttempts: recent.map(({ sent, status, code }) => ({ sent: iso(sent), status, code })) };
}

if (import.meta.main) {
  const dir = process.env.SALON_TEST_DIR || 'local-data/playground';
  const db = new DatabaseSync(join(dir, 'journal.sqlite'), { readOnly: true });
  try {
    db.exec('BEGIN');
    const status = journalStatus((query, ...values) => db.prepare(query).all(...values));
    db.exec('COMMIT');
    console.log(JSON.stringify(status, null, 2));
    if (status.overdue || status.rejected || status.warnings) process.exitCode = 2;
  } finally { db.close(); }
}
