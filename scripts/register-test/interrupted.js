// Child process for the crash tests. Terminate before SQLite cleanup so
// the parent must reopen the committed journal and recover the outbox.
import { readFileSync, writeFileSync } from 'node:fs';
import { sqlite } from '../../reporting/sqlite.js';
import { Cashbook } from '../../register/journal.js';

const { path, report, stage, now, entries, key } = JSON.parse(readFileSync(0, 'utf8'));
const db = sqlite(path);
const config = { register: 'SAL-001122334455', stage: 'live', armed: true, scope: 'disposable',
  recoveryKey: Buffer.from(key, 'hex') };
const channel = {
  send(sale, attempt) {
    // The local service has received the sale. The operator has not yet
    // seen its reply. No connection or signing material is involved.
    writeFileSync(report, JSON.stringify({ sale, attempt }), { flag: 'wx' });
    if (stage === 'after-send') process.exit(86);
    return { status: 'accepted', pok: '00000000-0000-4000-8000-000000000001-00',
      received: new Date(now).toISOString() };
  }
};
const journal = new Cashbook(db, config, channel, () => now);
journal.append(entries.slice(0, 1));
if (stage === 'before-send') process.exit(86);
await journal.ledger.drain();
if (stage === 'after-acceptance') process.exit(86);
if (stage === 'mid-correction') {
  journal.sql = (query, ...values) => {
    const rows = db.sql(query, ...values);
    if (query.startsWith('INSERT INTO receipt') && values[0] === 2) process.exit(86);
    return rows;
  };
  journal.append(entries.slice(1));
}
throw new Error('Crash point was not reached');
