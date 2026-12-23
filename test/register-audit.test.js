import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { audit, inspectBackup, signedCents } from '../cloudflare/register/audit.js';
import { SetupError } from '../cloudflare/access.js';
import { kit, validateKit } from '../cloudflare/register/kit.js';
import { sqlite } from '../reporting/sqlite.js';
import { Cashbook } from '../register/journal.js';

const day = '2027-01-03';
const at = Date.parse(day + 'T00:30:50.356+01:00');
const config = { register: 'SAL-AA0011223344', eic: 'CZ00000000', unit: '12' };
const header = 'id_pokl;porad_cis;dat_trzby;celk_trzba;pok;id_jednotky;eic_popl';
const rows = [10010, -5010].map((cents, i) => ({ day, at, cents, entry: { id: i + 1 },
  evidence: { pok: randomUUID() + '-01', warnings: '' } }));
const first = [config.register, 1, '2027-01-02T23:30:50Z', '100.10', rows[0].evidence.pok, '12', config.eic];
const second = [config.register, 2, '3.1.2027 00:30:50', '-50,10', rows[1].evidence.pok, '12', config.eic];
const csv = (...records) => Buffer.from(['\uFEFF' + header, ...records.map(r => r.join(';'))].join('\r\n'));
const compare = (...records) => audit({ rows }, config, day, csv(...records)).comparison;

test('authority comparison scopes the register and Prague day, matching signed amounts without floats', () => {
  const unrelated = first.with(0, 'OTHER');
  const tomorrow = first.with(2, '2027-01-03T23:30:50Z');
  assert.deepEqual(compare(second, unrelated, tomorrow, first), {
    matches: true, count: 2, external: 5000, missing: 0, differences: 0, extra: 0, duplicates: 0
  });
  const labels = 'Označení pokladního zařízení;Pořadové číslo;Datum a čas tržby;Částka Kč;POK;Číslo evidenční jednotky;EIČ';
  const translated = csv(first, second).toString().replace(header, labels);
  assert.ok(audit({ rows }, config, day, Buffer.from(translated)).comparison.matches);
  const comma = [header.replaceAll(';', ','), ...[first, second].map(r => r.map(v => '"' + v + '"').join(','))].join('\n');
  assert.ok(audit({ rows }, config, day, Buffer.from(comma)).comparison.matches);
  assert.equal(signedCents('-0,01'), -1);
  assert.equal(signedCents('99999999.99'), 9999999999);
  for (const raw of ['=1+1', '50.001', '5e2', '1 234', 'NaN']) assert.throws(() => signedCents(raw), SetupError);
});

test('only sale time determines the Prague day, even if the authority receives the message tomorrow', () => {
  const delayed = [header.replace('dat_trzby', 'Datum a čas tržby') + ';Datum a čas přijetí tržby',
    ...[first.with(2, '2027-01-03T00:30:50.356+01:00'), second].map(row =>
      row.join(';') + ';2027-01-04T05:10:30+01:00')].join('\n');
  const all = [...rows, { ...rows[0], entry: { id: 3 }, day: '2027-01-04', at: at + 86400000 }];
  assert.equal(audit({ rows: all }, config, day, Buffer.from(delayed)).comparison.matches, true);
  for (const ambiguous of ['Datum a čas přijetí tržby', 'dat_prij']) {
    const text = csv(first, second).toString().replace('dat_trzby', ambiguous);
    assert.throws(() => audit({ rows }, config, day, Buffer.from(text)), SetupError);
  }
  assert.equal(compare(first.with(2, '2027-01-03T00:30:50.356'), second).matches, true);
  assert.throws(() => compare(first.with(2, '2027-01-03T00:30:50.3567'), second), SetupError);
});

test('CSV separator detection respects quoted headings, empty lines and Czech spacing', () => {
  for (const delimiter of [';', ',', '\t']) {
    const data = [
      '', [...header.split(';'), '"Poznámka, text; bez vlivu"'].join(delimiter),
      ...[first, second.with(2, '3. 1. 2027 0:30:50')].map(row =>
        [...row, 'Ukázka'].map(field => '"' + field + '"').join(delimiter))
    ].join('\r\n');
    assert.ok(audit({ rows }, config, day, Buffer.from(data)).comparison.matches);
  }
});

test('a pending local row always counts as missing evidence, even when DIS+ already has a code', () => {
  for (const pok of [null, undefined, '']) {
    const local = [{ ...rows[0], evidence: { pok } }, rows[1]];
    const checked = audit({ rows: local }, config, day, csv(first, second));
    assert.equal(checked.pending, 1);
    assert.equal(checked.comparison.matches, false);
    assert.equal(checked.comparison.differences, 1);
  }
});

test('balanced discrepancies, duplicate codes and missing entries do not pass an aggregate-only check', () => {
  const offset = compare(first.with(3, '101.10'), second.with(3, '-51.10'));
  assert.equal(offset.external, 5000);
  assert.equal(offset.differences, 2);
  assert.equal(offset.matches, false);
  const other = first.with(1, '3').with(4, randomUUID() + '-01');
  for (const [result, counts] of [
    [compare(first, second.with(4, first[4])), [0, 0, 1, 1]],
    [compare(first, first, second), [0, 0, 1, 0]],
    [compare(second), [1, 0, 0, 0]],
    [compare(first, second, other), [0, 1, 0, 0]],
    [compare(first.with(4, other[4]), second), [0, 0, 0, 1]],
    [compare(first.with(2, '2027-01-02T23:30:51Z'), second), [0, 0, 0, 1]]
  ]) {
    assert.equal(result.matches, false);
    assert.deepEqual([result.missing, result.extra, result.duplicates, result.differences], counts);
  }
  assert.equal(compare().matches, false);
  assert.equal(audit({ rows: [] }, config, day, csv()).comparison.matches, false);
  const pending = { ...rows[0], evidence: { pok: '' } };
  const report = audit({ rows: [pending, rows[1]] }, config, day, csv(first, second));
  assert.equal(report.pending, 1);
  assert.equal(report.comparison.matches, false);
});

test('unknown layouts, invalid dates and wrong unit or taxpayer fail without echoing the file', () => {
  for (const change of [[1, '2e1'], [2, '2027-02-29 12:00:00'], [3, '=1+2'], [4, 'incomplete'],
    [5, '13'], [6, 'CZ11111111']]) assert.throws(() => compare(first.with(...change), second), SetupError);
  for (const bytes of [Buffer.from('bad header\nprivate details'), Buffer.from(header + ';POK\n'),
    Buffer.from(header + '\nprivate details'), Buffer.from([255, 254, 255])]) {
    assert.throws(() => audit({ rows }, config, day, bytes), error =>
      error instanceof SetupError && !error.message.includes('private details'));
  }
  assert.throws(() => audit({ rows }, config, '2027-02-29'), SetupError);
});

test('a repeated Prague hour needs an offset, and the two sales times remain distinct', () => {
  const date = '2027-10-31';
  const time = date + 'T02:11:10';
  const report = { rows: [{ ...rows[0], day: date, at: Date.parse(time + '+01:00') }] };
  const compareAt = value => audit(report, config, date, csv(first.with(2, value))).comparison;
  assert.throws(() => compareAt(time), error => error instanceof SetupError && error.message.includes('posun'));
  assert.equal(compare(first, second, first.with(2, time)).matches, true);
  assert.equal(compareAt(time + '+01:00').matches, true);
  assert.equal(compareAt(time + '+02:00').matches, false);
  assert.throws(() => compareAt('2027-03-28T02:11:10'), SetupError);
});

test('offline owner command compares the actual encrypted archive without exposing identifiers or writing data', async t => {
  const db = sqlite(':memory:');
  t.after(() => db.close());
  const owner = kit('live', { operator: 'test@example.invalid', host: 'pokladna-salon.example.invalid',
    team: 'example-team', eic: config.eic, unit: config.unit, account: '',
    seller: { name: 'Fiktivní salon', address: 'Ukázková 1, Praha', ico: '00000000' } });
  const profile = { ...validateKit(owner, 'live'), armed: true };
  const book = new Cashbook(db, profile, {}, () => at);
  book.append([{ id: 1, method: 'cash', type: 'sale', corrects: null, status: 'saved', createdAt: at, savedAt: at,
    lines: [{ itemId: null, name: 'Ošetření', qty: 1, price: 80000 }] }]);
  const nonce = randomUUID();
  const file = () => Buffer.from(JSON.stringify({ format: 'salon-journal-1', nonce,
    pages: [book.archive({ nonce, count: 1, after: 0, revision: 0 }).sealed] }));
  const messages = [];
  const prompts = ['/archive', '2027-02-29'];
  const reads = [];
  await assert.rejects(inspectBackup(owner, async () => {
    assert.ok(prompts.length, 'Do not ask for a CSV when the day is invalid');
    return prompts.shift();
  }, () => {}, async name => { reads.push(name); return file(); }), SetupError);
  assert.deepEqual(reads, ['/archive']);
  const run = async input => {
    const answers = ['/archive', day, input ? '/records' : ''];
    await inspectBackup(owner, async () => answers.shift(), s => messages.push(s),
      async name => name === '/archive' ? file() : input);
  };
  await assert.rejects(run(), SetupError);
  book.ledger.finish(book.ledger.claim(profile.register, 1), { status: 'accepted', pok: first[4],
    received: new Date(at).toISOString() });
  await run();
  await assert.rejects(run(csv(first)), SetupError);
  await run(csv(first.with(0, profile.register).with(3, '800,00')));
  assert.ok(messages.at(-1).includes('souhlasí'));
  for (const value of [profile.register, first[4], profile.eic, 'Ošetření', owner.operator]) {
    assert.ok(!messages.join('\n').includes(value));
  }
  assert.equal(book.count(), 1);
});
