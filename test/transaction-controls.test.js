import test from 'node:test';
import assert from 'node:assert/strict';
import { makeBatch } from '../scripts/register-test/transactions.js';
import { reconcile } from '../scripts/register-test/accounting.js';

// Exercise the checker too. Keep this small example fixed so every fault
// has a known target, including an October time that occurs twice.
test('independent accounting accepts the original batch and detects isolated errors', async t => {
  const clean = await makeBatch(20261222, 2, 64);
  const check = input => reconcile(input, '--transactions');
  assert.deepEqual(check(clean), {
    sales: 64, receipts: 129, refunds: 34, corrections: 5, qr: 31, retries: 4, net: 39546877
  });
  const xml = (index, before, after) => data => {
    data.transmissions[index] = data.transmissions[index].replace(before, after);
  };
  const retry = clean.transmissions.findIndex(text => text.includes('prvni_zaslani="false"'));
  const early = '2027-10-31T02:59:29+02:00';
  const late = '2027-10-31T02:59:29+01:00';
  const faults = [
    ['wrong unit', xml(0, 'id_jednotky="12"', 'id_jednotky="13"')],
    ['wrong sale offset', xml(0, 'dat_trzby="' + early, 'dat_trzby="' + late)],
    ['wrong submission offset', xml(0, 'dat_odesl="' + early, 'dat_odesl="' + late)],
    ['wrong XML total by a haléř', xml(0, '18270.36', '18270.37')],
    ['verification instead of registration', xml(0, 'overeni="false"', 'overeni="true"')],
    ['reused message ID', xml(1, clean.attempts[1].id, clean.attempts[0].id)],
    ['an unrelated attempt in the journal', d => { d.attempts[0].sequence++; }],
    ['wrong journal outcome', d => { d.attempts[0].status = 'retry'; }],
    ['missing retry', d => { d.transmissions.splice(retry, 1); }],
    ['retry marked as new', xml(retry, 'prvni_zaslani="false"', 'prvni_zaslani="true"')],
    ['wrong QR total', d => { d.qr[1] = d.qr[1].replace('18270.36', '18270.35'); }],
    ['wrong QR account', d => { d.qr[1] = d.qr[1].replace('0123*', '0124*'); }],
    ['offsetting errors invisible in net sales', d => { d.ledger[0].cents++; d.ledger[1].cents--; }],
    ['unlinked reversal', d => { d.ledger.find(r => r.kind === 'reverse').parent = null; }],
    ['missing corrected sale', d => { d.ledger.splice(d.ledger.findIndex(r => r.kind === 'corrected'), 1); }],
    ['unverified transfer marked received', d => {
      d.csv = d.csv.replace('Přijetí neověřeno', 'Přijetí ověřeno ručně');
    }],
    ['incorrect exported payment time', d => { d.csv = d.csv.replace('02:59:29', '02:59:28'); }],
    ['incorrect confirmation time', d => {
      d.csv = d.csv.replace('000000000001-00";"2027-10-31T00:59:29', '000000000001-00";"2027-10-31T00:59:28');
    }],
    ['confirmation from another receipt', d => {
      d.csv = d.csv.replace('000000000001-00', '000000000002-00');
    }],
    ['inflated refundable amount', d => { Object.values(d.balances)[0].left[0]++; }],
    ['missing transfer check', d => { d.totals.waiting--; }],
    ['misstated daily total', d => { Object.values(d.daily)[0].net++; }],
    ['incorrect quantity', d => { d.orders[0].lines[0].qty++; }],
    ['unexplained discount', d => { d.orders[0].lines[0].off++; }]
  ];
  for (const [label, alter] of faults) {
    await t.test(label, () => {
      const bad = structuredClone(clean);
      alter(bad);
      assert.notDeepEqual(bad, clean, 'Fault must change the sample');
      // A broken Python environment or an unhandled exception is a test
      // failure. Require an actual comparison to have rejected the input.
      assert.throws(() => check(bad), error =>
        error.code === 'ERR_ASSERTION' && /^AssertionError\b/m.test(error.message));
    });
  }
});
