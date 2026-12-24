import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { samples } from '../app/model.js';
import { sqlite } from '../reporting/sqlite.js';
import { Cashbook } from '../register/journal.js';
import { Reconciliation } from '../register/reconciliation.js';
import { Administration } from '../register/administration.js';

function setup(t) {
  const db = sqlite(':memory:');
  t.after(() => db.close());
  const { items, favourites, nextItem } = samples();
  const prices = { items, favourites, nextItem };
  const config = { generation: 1, prices, register: 'ZK-001122334455', recoveryKey: randomBytes(32), scope: 'test' };
  const book = new Cashbook(db, config, {});
  const open = () => new Administration(book, new Reconciliation(book));
  const office = open();
  const after = { ...prices, favourites: [] };
  office.run('propose', { version: office.version(), kind: 'prices', after });
  const { id } = office.proposal();
  const approve = () => office.decide({ id, count: 0, accept: true });
  const upload = { count: 0, revision: 1, paymentChecks: [], catalogue: after };
  const events = () => db.sql("SELECT event FROM activity WHERE event LIKE 'prices.%'").map(row => row.event);
  return { db, office, book, open, approve, prices, upload, events };
}

test('a failed sync rolls back prices, revision, proposal and activity together', t => {
  const { db, office, book, open, approve, prices, upload, events } = setup(t);
  approve();
  const pending = office.proposal();
  db.sql(`CREATE TEMP TRIGGER fail_sync BEFORE INSERT ON office WHEN NEW.name='sync'
    BEGIN SELECT RAISE(ABORT,'sync failed'); END`);
  assert.throws(() => office.saveBook(upload), /sync failed/);
  const restarted = open();
  assert.deepEqual(restarted.proposal(), pending);
  assert.deepEqual(book.book().catalogue, prices);
  assert.equal(book.book().revision, 0);
  assert.equal(restarted.get('sync'), undefined);
  assert.deepEqual(events(), []);
  db.sql('DROP TRIGGER fail_sync');
  restarted.saveBook(upload);
  open().saveBook(upload);
  assert.deepEqual(book.book().catalogue, upload.catalogue);
  assert.equal(open().proposal(), null);
  assert.deepEqual(events(), ['prices.saved']);
});

test('restart settles an older interrupted approval once without overwriting local edits', t => {
  for (const conflict of [false, true]) {
    const { book, open, approve, upload, events } = setup(t);
    approve();
    const catalogue = conflict ? { ...upload.catalogue, favourites: [1] } : upload.catalogue;
    book.saveBook({ ...upload, catalogue });
    assert.equal(open().proposal(), null);
    assert.deepEqual(open().store.book().catalogue, catalogue);
    assert.deepEqual(events(), [conflict ? 'prices.conflict' : 'prices.saved']);
  }
});

test('independent edits matching an unapproved offer do not record an approval', t => {
  const { office, upload, events } = setup(t);
  office.saveBook(upload);
  assert.equal(office.proposal(), null);
  assert.deepEqual(events(), ['prices.conflict']);
});
