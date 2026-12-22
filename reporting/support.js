import { randomInt } from 'node:crypto';
import { lifetime, validReport } from '../playground/support-schema.js';

export function initSupport(sql) {
  sql(`CREATE TABLE IF NOT EXISTS support (
    code TEXT PRIMARY KEY, created INTEGER NOT NULL, request TEXT NOT NULL UNIQUE,
    report TEXT NOT NULL)`);
}

export function pruneSupport(ledger) {
  ledger.sql('DELETE FROM support WHERE created <= ?', ledger.now() - lifetime);
}

export function receiveHelp(ledger, data) {
  if (!validReport(data)) return { status: 422, body: {} };
  return ledger.transaction(() => {
    pruneSupport(ledger);
    const previous = ledger.sql('SELECT code FROM support WHERE request=?', data.request)[0];
    if (previous) return { status: 200, body: { code: previous.code } };
    if (ledger.sql('SELECT count(*) AS n FROM support')[0].n >= 100) return { status: 429, body: {} };
    const { request, ...report } = data;
    for (let i = 0; i < 5; i++) {
      const code = String(randomInt(100000, 1000000));
      if (ledger.sql('SELECT code FROM support WHERE code=?', code).length) continue;
      ledger.sql('INSERT INTO support(code,created,request,report) VALUES (?,?,?,?)',
        code, ledger.now(), request, JSON.stringify(report));
      return { status: 200, body: { code } };
    }
    return { status: 503, body: {} };
  });
}

// The six-digit code is a lookup hint, never a bearer credential.
export function readHelp(sql, code, now = Date.now()) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return null;
  const row = sql('SELECT created,report FROM support WHERE code=? AND created>?', code, now - lifetime)[0];
  if (!row) return null;
  const data = JSON.parse(row.report);
  return { receivedAt: new Date(row.created).toISOString(), ...data };
}
