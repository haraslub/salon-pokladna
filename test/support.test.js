import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lifetime, validLookup, validReport } from '../playground/support-schema.js';
import { Ledger } from '../reporting/ledger.js';
import { action } from '../reporting/api.js';
import { readHelp, pruneSupport } from '../reporting/support.js';
import { sqlite } from '../reporting/sqlite.js';

const sample = { request: 'a'.repeat(32), build: 'b'.repeat(12), online: true,
  platform: 'Android', browser: 'Chrome', version: 142, width: 360, events: [[30, 'sale'], [1, 'script']] };

test('support only accepts the bounded technical vocabulary', () => {
  assert.ok(validReport(sample));
  for (const changes of [{ name: 'item' }, { cents: 1000 }, { events: [[1, 'raw text']] },
    { events: [[1, 'sale', 1]] }, { events: Array(21).fill([1, 'sale']) }, { width: '360' },
    { browser: 'unrestricted' }, { version: null }, { request: 'x' }, { events: [[3601, 'sale']] }]) {
    assert.equal(validReport({ ...sample, ...changes }), false);
  }
});

test('a report displayed to the helper excludes request IDs and any extra data', () => {
  const { request, ...fields } = sample;
  const report = { receivedAt: '2026-12-19T13:02:10.000Z', ...fields };
  assert.ok(validLookup(report));
  assert.ok(!validReport(report));
  assert.ok(!validLookup(sample));
  for (const invalid of [{ request }, { cents: 100 }, { url: 'https://example.invalid' },
    { events: [[1, 'secret']] }, { receivedAt: '' }, { receivedAt: '2026-02-31T12:04:00.000Z' }]) {
    assert.ok(!validLookup({ ...report, ...invalid }));
  }
});

test('one support report per request, seven-day expiry, no shared public lookup', async t => {
  let now = Date.now();
  const storage = sqlite(':memory:');
  t.after(() => storage.close());
  const ledger = new Ledger(storage, () => assert.fail(), () => now);
  const send = data => action(ledger, '/api/help', JSON.stringify(data));
  assert.equal((await send({ ...sample, name: 'wrong' })).status, 422);
  const { body: { code } } = await send(sample);
  assert.match(code, /^\d{6}$/);
  assert.equal((await send(sample)).body.code, code);
  assert.equal((await action(ledger, '/api/lookup', JSON.stringify({ code }))).status, 404);
  assert.equal(storage.sql('SELECT * FROM support').length, 1);
  assert.equal(storage.sql('SELECT * FROM sale').length, 0);
  assert.equal(readHelp(storage.sql, code, now).browser, 'Chrome');
  assert.ok(validLookup(readHelp(storage.sql, code, now)));
  assert.equal(readHelp(storage.sql, code, now).request, undefined);
  now += lifetime;
  assert.equal(readHelp(storage.sql, code, now), null);
  pruneSupport(ledger);
  assert.equal(storage.sql('SELECT * FROM support').length, 0);
});
