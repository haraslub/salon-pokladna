import test from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, unzipSync } from 'fflate';
import write from 'write-excel-file/universal-single-thread';
import { change, samples, signedAmount } from '../app/model.js';
import { archive, unpack } from '../app/archive.js';
import { bookDay, excelFile, paymentsCsv, registerReport, validPeriod, workbook } from '../app/books.js';
import { validSnapshot } from '../app/schema.js';

const trial = { valid: state => state.register === 'PG-0123456789AB',
  reportLabel: id => id === 1 ? 'Test EET čeká' : 'Test EET potvrzen' };
const before = Date.parse('2026-12-31T22:59:59Z');
const after = before + 1000;

function salon() {
  let state = { ...samples(), register: 'PG-0123456789AB' };
  const apply = (action, time = before) => { state = change(state, action, time); };
  const pay = (method, at) => {
    apply({ type: 'method', method }, at);
    apply({ type: 'confirm' }, at);
  };
  apply({ type: 'add', id: 1 });
  pay('cash', before);
  apply({ type: 'add', id: 1 });
  apply({ type: 'add', id: 5 });
  apply({ type: 'add', id: 5 });
  apply({ type: 'discount', index: 1, amount: '20' });
  pay('qr', before);
  apply({ type: 'checkTransfer', result: 'matched', id: 2 }, after);
  apply({ type: 'refund', id: 2, amounts: [0, 23000] }, after);
  apply({ type: 'reverse', id: 2 }, after);
  apply({ type: 'correctPrice', id: 1, index: 0, price: '799,50' }, after);
  return state;
}

test('one signed entry per payment, earlier refunds and linked corrections reconcile to the register', () => {
  const state = salon();
  const report = registerReport(state, trial);
  assert.equal(report.rows.length, 6);
  assert.deepEqual(report.all, { count: 6, sales: 285950, refund: -23000, reverse: -183000, net: 79950, waiting: 2 });
  assert.equal(report.methods.get('qr').net, 0);
  assert.equal(report.days.get('2026-12-31').net, 206000);
  assert.equal(report.days.get('2027-01-01').net, -126050);
  const csv = paymentsCsv(report);
  assert.ok(csv.startsWith('\ufeff"Režim";'));
  const rows = csv.split('\r\n').slice(1, -1).map(line => line.split(';'));
  assert.equal(rows.length, 6);
  assert.ok(rows.every(fields => fields.length === 15 && fields[0] === '"ZKOUŠKA EET"'));
  assert.equal(rows[0][12], '"Test EET čeká"');
  assert.equal(rows[1][10], '"Přijetí ověřeno ručně"');
  assert.equal(rows[2][10], '"Vrácení neověřeno"');
  assert.equal(rows[3][7], '-1030,00');
  assert.deepEqual(rows[5].slice(3, 9), ['6', '"Opravený prodej"', '1', '"Hotově"', '799,50', '799,50']);
  assert.doesNotMatch(csv, /PG-|CZ\d{22}/);
});

test('Prague dates include both boundary days and keep the original transfer on its receipt date', () => {
  assert.equal(bookDay(before), '2026-12-31');
  assert.equal(bookDay(after), '2027-01-01');
  assert.equal(bookDay(Date.parse('2026-06-30T22:00:00Z')), '2026-07-01');
  assert.ok(validPeriod('2028-02-29', '2028-02-29'));
  assert.ok(!validPeriod('2026-02-29', '2027-01-01'));
  assert.ok(!validPeriod('2026-12-31', '2025-12-31'));
  assert.throws(() => registerReport(salon(), trial, { from: '', to: '' }));
  const report = registerReport(salon(), trial, { from: '2026-01-01', to: '2026-12-31' });
  assert.deepEqual(report.rows.map(row => row.entry.id), [1, 2]);
  assert.equal(report.history[0].at, after);
  assert.equal(report.all.waiting, 0);
  assert.equal(report.all.net, 206000);
});

test('only manual checks change transfer status, leaving amounts, immutable entries and dates identical', () => {
  let state = salon();
  const original = state.entries;
  for (const [result, count] of [['pending', 3], ['none', 2], ['matched', 2]]) {
    state = change(state, { type: 'checkTransfer', id: 2, result }, after + 50);
    assert.ok(validSnapshot(state));
    assert.equal(state.entries, original);
    assert.equal(registerReport(state, trial).all.waiting, count);
    assert.deepEqual(unpack(archive(state, trial), trial).state, state);
  }
  assert.equal(state.paymentChecks.length, 4);
  for (const edit of [{ id: 1 }, { id: 0 }, { id: 2, result: 'matched' }, { result: 'other' }]) {
    assert.throws(() => change(state, { type: 'checkTransfer', id: 2, result: 'pending', ...edit }, after + 200));
  }
  for (const bad of [null, {}, [{ id: 1, at: after, result: 'matched' }],
    [{ id: 2, at: before - 1, result: 'none' }], [{ id: 2, at: after, result: 'matched', extra: 'unexpected' }]]) {
    assert.throws(() => archive({ ...state, paymentChecks: bad }, trial));
  }
});

test('the spreadsheet has styled typed rows, item prices, signed cents and separate verification history', async () => {
  const report = registerReport(salon(), trial);
  const sheets = workbook(report);
  assert.deepEqual(sheets.map(s => s.sheet), ['Souhrn', 'Platby', 'Položky', 'Dny', 'Kontroly převodů']);
  const amounts = sheets[1].data.slice(1).map(r => Math.round(r[7].value * 100));
  assert.deepEqual(amounts, report.rows.map(row => signedAmount(row.entry)));
  assert.equal(sheets[2].data[3][8].value, 40);
  assert.equal(sheets[2].data.slice(1).reduce((sum, r) => sum + r[10].value, 0), 799.5);
  const files = unzipSync(new Uint8Array(await (await excelFile(write, report)).arrayBuffer()));
  const sheet = strFromU8(files['xl/worksheets/sheet2.xml']);
  assert.match(strFromU8(files['xl/styles.xml']), /cellStyle name="Normal"/);
  assert.match(sheet, /autoFilter ref="A1:O7"/);
  assert.doesNotMatch(strFromU8(files['xl/worksheets/sheet1.xml']), /autoFilter/);
  assert.match(sheet, /<v>-230<\/v>/);
  assert.match(sheet, /<v>799.5<\/v>/);
  assert.match(sheet, /state="frozen"/);
  assert.ok(files['xl/worksheets/sheet5.xml']);
});

test('practice export identifies unresolved attempts, counts only saved amounts and preserves literal text', async () => {
  let state = samples();
  for (const result of ['saved', 'pending', 'failed']) {
    for (const action of [{ type: 'simulate', result }, { type: 'custom', name: '=2+2', price: '0,01' },
      { type: 'method', method: 'qr' }, { type: 'confirm' }]) state = change(state, action, before);
  }
  const report = registerReport(state, null);
  assert.equal(report.mode, 'NANEČISTO');
  assert.equal(report.all.net, 1);
  assert.equal(report.all.waiting, 0);
  assert.deepEqual(report.rows.map(r => r.counted), [1, 0, 0]);
  const files = unzipSync(new Uint8Array(await write(workbook(report)).toArrayBuffer()));
  assert.doesNotMatch(strFromU8(files['xl/worksheets/sheet3.xml']), /<f[> ]/);
  assert.match(strFromU8(files['xl/sharedStrings.xml']), /=2\+2/);
  assert.doesNotMatch(paymentsCsv(report), /=2\+2/);
  assert.throws(() => change(state, { type: 'checkTransfer', id: 1, result: 'matched' }));
});
