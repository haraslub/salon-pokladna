import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { copyJournal } from '../reporting/copy-journal.js';
import { sqlite } from '../reporting/sqlite.js';
import { Ledger } from '../reporting/ledger.js';

test('restore a live WAL snapshot into a fresh directory, excluding support reports and preserving replay protection', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'salon-backup-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = sqlite(join(dir, 'journal.sqlite'));
  const saved = join(dir, 'copy');
  const restore = join(dir, 'restored');
  const send = async () => ({ status: 'accepted', pok: 'fixture' });
  const original = new Ledger(db, send);
  const sale = { register: 'PG-0123456789AB', sequence: 1, cents: 80000, kind: 'sale', parent: null, at: Date.now() };
  try {
    await original.submit(sale);
    db.sql("INSERT INTO support VALUES ('654321',?,'example','{}')", Date.now());
    const snapshot = await copyJournal(dir, saved);
    assert.deepEqual(snapshot, { records: 1, attempts: 1, unresolved: 0 });
    assert.equal(statSync(saved).mode & 0o077, 0);
    assert.equal(statSync(join(saved, 'journal.sqlite')).mode & 0o077, 0);
    await assert.rejects(copyJournal(dir, saved), { code: 'EEXIST' });
    assert.equal(db.sql('SELECT * FROM support').length, 1);
    assert.deepEqual(await copyJournal(saved, restore), snapshot);
  } finally { db.close(); }
  const restored = sqlite(join(restore, 'journal.sqlite'));
  try {
    const other = new Ledger(restored, () => assert.fail('Unexpected retry'));
    assert.equal((await other.submit(sale)).status, 'accepted');
    assert.equal(restored.sql('SELECT * FROM support').length, 0);
    assert.equal(restored.sql('SELECT * FROM attempt').length, 1);
    assert.equal(restored.sql('SELECT SUM(cents) AS net FROM sale')[0].net, 80000);
  } finally { restored.close(); }
});
