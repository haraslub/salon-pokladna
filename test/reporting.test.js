import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { amountText, stamp, NS, saleXml, signedRequest } from '../reporting/soap.js';
import { readReply } from '../reporting/response.js';

const at = Date.parse('2026-12-19T13:30:00Z');
const sale = { register: 'PG-0123456789AB', sequence: 17, cents: 80000, at };
const attempt = { id: randomUUID(), sent: at, first: true, check: false };
const dummy = 'CZ' + '0'.repeat(8); // Unsigned formatting-only example. Never submitted.

test('EET dates carry the actual Prague offset, including both 02:30s at the autumn change', () => {
  assert.equal(stamp(Date.parse('2026-10-25T00:30:00.500Z')), '2026-10-25T02:30:00+02:00');
  assert.equal(stamp(Date.parse('2026-10-25T01:30:00.500Z')), '2026-10-25T02:30:00+01:00');
  assert.equal(stamp(Date.parse('2026-12-31T23:00:00Z')), '2027-01-01T00:00:00+01:00');
  assert.throws(() => stamp(0));
});

test('wire amounts retain exact haléře and reject invalid sales', () => {
  for (const [value, expected] of [[1, '0.01'], [-1, '-0.01'], [9950, '99.50'], [-9999999999, '-99999999.99']]) {
    assert.equal(amountText(value), expected);
  }
  for (const invalid of [-0, 0, 3.1, 10000000000, -10000000000, NaN, '5000']) assert.throws(() => amountText(invalid));
});

test('each attempt gets its own header, one sale always keeps the same six data fields', () => {
  const first = saleXml({ ...sale, labels: ['not-sent'], method: 'cash' }, attempt, dummy);
  const retry = saleXml(sale, { ...attempt, sent: at + 3600000, first: false, id: randomUUID() }, dummy);
  assert.notEqual(first, retry);
  assert.equal(first.split('<e:Data')[1], retry.split('<e:Data')[1]);
  assert.match(first, /prvni_zaslani="true"/);
  assert.match(retry, /prvni_zaslani="false"/);
  assert.doesNotMatch(first, /cash|not-sent/);
  assert.match(first, /celk_trzba="800\.00"/);
  assert.throws(() => saleXml({ ...sale, sequence: '1' }, attempt, dummy));
  assert.throws(() => saleXml({ ...sale, register: 'PG-ABC' }, attempt, dummy));
  assert.throws(() => saleXml(sale, { ...attempt, id: 'invalid' }, dummy));
  assert.throws(() => signedRequest(sale, attempt, {}));
});

function response(content, id = attempt.id) {
  return `<s:Envelope xmlns:s="${NS.soap}" xmlns:e="${NS.eet}"><s:Header/><s:Body><e:Odpoved>` +
    `<e:Hlavicka uuid_zpravy="${id}" dat_odmit="${stamp(at)}"/>${content}</e:Odpoved></s:Body></s:Envelope>`;
}
const error = code => `<e:Chyba kod="${code}" test="true">Example</e:Chyba>`;

test('a verification result is never a sale and warnings remain visible', () => {
  const xml = response(error(0) + '<e:Varovani kod_varov="6">Example</e:Varovani>');
  assert.throws(() => readReply(xml, attempt));
  assert.deepEqual(readReply(xml, { ...attempt, check: true }), { status: 'checked', warnings: [6] });
  assert.equal(readReply(response(error(-1)), attempt).status, 'retry');
  for (const code of [2, 3, 4, 6, 7, 8]) {
    assert.deepEqual(readReply(response(error(code)), attempt), { status: 'rejected', warnings: [], code });
  }
});

test('unverified or unrelated confirmations never count', () => {
  const replies = [
    response(`<e:Potvrzeni pok="${randomUUID()}-ff" test="true"/>`),
    response(error(0), randomUUID()),
    response(error(3).replace('true', 'false')),
    response(error(0) + error(-1)),
    response(error(0)).replace(NS.eet, 'urn:other'),
    '<!DOCTYPE xml>' + response(error(0)), '', '<html>Unavailable</html>'
  ];
  for (const xml of replies) assert.throws(() => readReply(xml, { ...attempt, check: true }));
});
