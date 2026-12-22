import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { change, samples } from '../app/model.js';
import { sqlite } from '../reporting/sqlite.js';
import { Cashbook } from '../register/journal.js';

const script = fileURLToPath(new URL('../scripts/register-test/interrupted.js', import.meta.url));
const now = Date.parse('2027-01-03T11:00:00Z');
const { entries } = [{ type: 'add', id: 1 }, { type: 'method', method: 'cash' }, { type: 'confirm' },
  { type: 'correctPrice', id: 1, index: 0, price: '750' }]
  .reduce((state, action) => change(state, action, now), { ...samples(), cashRounding: true });

for (const stage of ['before-send', 'after-send', 'after-acceptance', 'mid-correction']) {
  test('abrupt register process exit ' + stage + ' preserves one sale and both correction rows or neither', async t => {
    const dir = mkdtempSync(join(tmpdir(), 'salon-crash-'));
    const path = join(dir, 'journal.sqlite');
    const report = join(dir, 'simulated-report.json');
    const recoveryKey = randomBytes(32);
    let db;
    t.after(() => {
      db?.close();
      rmSync(dir, { recursive: true, force: true });
    });
    const child = spawnSync(process.execPath, [script], { timeout: 15000, encoding: 'utf8',
      input: JSON.stringify({ path, report, stage, now, entries, key: recoveryKey.toString('hex') }) });
    assert.equal(child.status, 86, child.error?.message ?? child.stderr);
    assert.equal(existsSync(report), stage !== 'before-send');
    const sent = existsSync(report) && JSON.parse(readFileSync(report, 'utf8'));
    db = sqlite(path);
    const calls = [];
    let clock = now;
    const channel = {
      send(sale, attempt) {
        calls.push({ sale, attempt });
        return { status: 'accepted', pok: '00000000-0000-4000-8000-00000000000' + sale.sequence + '-00',
          received: new Date(clock).toISOString() };
      }
    };
    const register = 'SAL-001122334455';
    const book = new Cashbook(db, { register, stage: 'live', armed: true, scope: 'disposable', recoveryKey },
      channel, () => clock);
    assert.equal(book.count(), 1);
    assert.deepEqual(book.history(0).entries, entries.slice(0, 1));
    book.append(entries.slice(0, 1));
    await book.ledger.drain();
    assert.equal(calls.length, stage === 'before-send' ? 1 : 0);
    clock += 31000;
    await book.ledger.drain();
    assert.equal(book.state(1).status, 'accepted');
    if (stage === 'after-send') {
      assert.deepEqual(calls[0].sale, sent.sale);
      assert.notEqual(calls[0].attempt.id, sent.attempt.id);
      assert.equal(calls[0].attempt.first, false);
      assert.equal(calls.length, 1);
    } else if (stage === 'before-send') {
      assert.equal(calls[0].attempt.first, true);
    } else assert.equal(calls.length, 0);
    if (stage === 'mid-correction') {
      book.append(entries.slice(1));
      await book.ledger.drain();
      assert.deepEqual(calls.map(c => c.sale.cents), [-80000, 75000]);
      assert.deepEqual(book.history(0).entries, entries);
    }
    const [sum] = db.sql("SELECT SUM(cents) AS net FROM sale WHERE status='accepted'");
    assert.equal(sum.net, stage === 'mid-correction' ? 75000 : 80000);
  });
}
