import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { timeoutMs } from '../reporting/transport.js';
import { deadlineMs } from '../reporting/ledger.js';
import { opening, newYear, validPeriod } from '../register/period.js';
import { batch } from '../scripts/register-test/transactions.js';

const docs = new URL('../docs/', import.meta.url);
const document = file => readFileSync(new URL(file, docs), 'utf8');
const links = text => Array.from(text.matchAll(/\]\(([^)]+)\)/g), match => match[1]);

test('documented response limit, elapsed deadline and government rehearsal boundaries stay explicit', () => {
  assert.ok(timeoutMs >= 2000, 'Review § 19 before changing the reporting timeout');
  assert.equal(timeoutMs, 8000, 'Update the connection guidance when changing this setting');
  assert.equal(deadlineMs, 48 * 60 * 60 * 1000, '§ 20 uses elapsed hours');
  assert.equal(new Date(opening).toISOString(), '2026-12-17T23:00:00.000Z');
  assert.equal(new Date(newYear).toISOString(), '2026-12-31T23:00:00.000Z');
  for (const [at, rehearsal, live] of [[opening - 1, false, false], [opening, true, false],
    [newYear - 1, true, false], [newYear, false, true]]) {
    assert.equal(validPeriod('rehearsal', at), rehearsal);
    assert.equal(validPeriod('live', at), live);
  }
});

test('each compliance row has a primary source, code, test evidence and a human check', () => {
  const matrix = document('compliance.md');
  const rows = matrix.split('\n').filter(line => line.startsWith('| ['));
  const references = new Set();
  for (const row of rows) {
    const cells = row.split('|').slice(1, -1).map(cell => cell.trim());
    assert.equal(cells.length, 4, row);
    const [requirement, control, evidence, manual] = cells;
    assert.ok(links(requirement).some(url => /^https:\/\/(eet|coi)\.gov\.cz\//.test(url)), requirement);
    assert.ok(links(control).some(path => path.endsWith('.js')), control);
    assert.ok(links(evidence).some(path => /\.(?:test\.js|spec\.js|js|py)$/.test(path)), evidence);
    assert.ok(manual.length, requirement);
    for (const link of links(row)) references.add(link);
  }
  for (const path of ['register/settings.js', 'app/sell.js', 'register/payment-time.js', 'reporting/soap.js',
    'app/money.js', 'register/journal.js', 'reporting/transport.js', 'reporting/ledger.js', 'register/channel.js',
    'app/share.js', 'register/period.js']) {
    assert.ok(references.has('../' + path), 'Missing evidence for ' + path);
  }
  for (const file of ['compliance.md', 'rehearsal.md']) {
    for (const path of links(document(file))) {
      if (path.startsWith('https://')) continue;
      const [name, anchor] = path.split('#');
      const target = new URL(name, docs);
      assert.ok(statSync(target).isFile(), path);
      if (anchor) {
        const headings = document(name).split('\n').filter(line => line.startsWith('#'))
          .map(line => line.replace(/^#+ /, '').toLowerCase().replace(/[^a-z0-9 -]/g, '').replaceAll(' ', '-'));
        assert.ok(headings.includes(anchor), 'Missing section ' + path);
      }
    }
  }
});

test('the six-record rehearsal instructions balance at every step', () => {
  const rows = document('rehearsal.md').split('\n').filter(line => /^\| \d+ \|/.test(line));
  const amount = text => Number(text.trim().replaceAll(',', '').replace('−', '-'));
  let total = 0;
  assert.deepEqual(rows.map((line, i) => {
    const [, number, , change, balance] = line.split('|');
    assert.equal(Number(number), i + 1);
    total += amount(change);
    assert.equal(amount(balance), total);
    return amount(change);
  }), [800, 250, 150, 199, -150, -50]);
  assert.equal(total, 1199);
});

test('a short reproducible batch crosses the autumn clock change even in the quick test run', async () => {
  assert.deepEqual(await batch(20261222, 2, 64), {
    sales: 64, receipts: 129, refunds: 34, corrections: 5, qr: 31, retries: 4, net: 39546877
  });
});
