// The local console is for an authorised operator with read access to the
// specific SQLite journal. No public lookup by code on the phone service.
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { readHelp } from './support.js';

const code = process.argv[2];
if (!/^\d{6}$/.test(code ?? '')) {
  console.error('Use npm run help:read -- <six digits>');
  process.exitCode = 1;
} else {
  const dir = process.env.SALON_TEST_DIR || 'local-data/playground';
  const db = new DatabaseSync(join(dir, 'journal.sqlite'), { readOnly: true });
  try {
    const report = readHelp((query, ...values) => db.prepare(query).all(...values), code);
    console.log(report || 'Report unavailable or expired.');
  } finally { db.close(); }
}
