import { backup, DatabaseSync } from 'node:sqlite';
import { chmodSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

// Use SQLite's online snapshot, including committed WAL pages. Never replace
// an existing directory. Use the same procedure to stage a recovery copy.
export async function copyJournal(source, destination) {
  const name = 'journal.sqlite';
  const original = new DatabaseSync(join(source, name), { readOnly: true });
  const path = join(destination, name);
  try {
    mkdirSync(destination, { mode: 0o700 });
    await backup(original, path);
    chmodSync(path, 0o600);
  } finally { original.close(); }
  const db = new DatabaseSync(path);
  try {
    // The short-lived help reports have no place in a long-lived backup.
    db.exec('PRAGMA journal_mode=DELETE; PRAGMA secure_delete=ON; DELETE FROM support; VACUUM');
    if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
        db.prepare('PRAGMA foreign_key_check').get()) throw new Error('Journal check failed');
    const { records, unresolved } = db.prepare(`SELECT COUNT(*) AS records,
      COUNT(*) FILTER(WHERE status!='accepted') AS unresolved FROM sale`).get();
    const attempts = db.prepare('SELECT COUNT(*) AS n FROM attempt').get().n;
    return { records, attempts, unresolved };
  } finally { db.close(); }
}

if (import.meta.main) {
  process.umask(0o077);
  if (!process.argv[2] || process.argv.length !== 3) {
    console.error('Use npm run journal:copy -- <new private directory>');
    process.exitCode = 1;
  } else {
    const source = process.env.SALON_TEST_DIR || 'local-data/playground';
    const result = await copyJournal(source, process.argv[2]);
    console.log('Verified private Playground snapshot', result);
  }
}
