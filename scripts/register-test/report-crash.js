// The register, signer and simulated receiver keep independent durable state.
// The receiver deliberately recognises the same sale on a repeat request.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sqlite } from '../../reporting/sqlite.js';
import { Cashbook } from '../../register/journal.js';
import { custody } from '../../cloudflare/register/custody.js';

const { dir, point, now, key, signerKey, pok, entry } = JSON.parse(readFileSync(0, 'utf8'));
const stop = name => { if (name === point) process.exit(86); };
const db = sqlite(join(dir, 'journal.sqlite'));
const signer = sqlite(join(dir, 'signer.sqlite'));
const receiver = sqlite(join(dir, 'receiver.sqlite'));
receiver.sql('CREATE TABLE IF NOT EXISTS calls (sale TEXT, message TEXT, initial INTEGER)');
const config = { stage: 'rehearsal', register: 'ZK-001122334455', scope: 'test', armed: true,
  recoveryKey: Buffer.from(key, 'hex'), iban: 'fixture-only' };
const store = custody(signer.sql, config, signerKey);
let clock = now;
const book = new Cashbook(db, config, {
  send(sale, attempt) {
    stop('lease');
    const previous = store.claim(sale, attempt, clock);
    if (previous) return previous;
    stop('intent');
    receiver.sql('INSERT INTO calls VALUES(?,?,?)', JSON.stringify(sale), attempt.id, Number(attempt.first));
    stop('receiver');
    const reply = store.confirm(sale, { status: 'accepted', pok, received: new Date(clock).toISOString(), warnings: [] });
    stop('confirmation');
    return reply;
  }
}, () => clock);

// Both invocations submit the exact same receipt. An immediate replay must
// respect an active lease. A later wakeup must recover the unfinished work.
book.append([entry]);
stop('journal');
await book.ledger.drain();
stop('complete');
if (point) throw new Error('Missed crash point');
clock += 31000;
await book.ledger.drain();
await book.ledger.drain();
const result = {
  entries: book.history(0).entries, paymentChecks: book.book().paymentChecks,
  status: book.state(1), net: db.sql('SELECT SUM(cents) AS net FROM sale')[0].net,
  attempts: db.sql('SELECT status FROM attempt ORDER BY rowid').map(row => row.status),
  confirmations: signer.sql('SELECT COUNT(*) AS n FROM confirmation')[0].n,
  calls: receiver.sql('SELECT * FROM calls ORDER BY rowid')
};
for (const connection of [db, signer, receiver]) connection.close();
process.stdout.write(JSON.stringify(result));
