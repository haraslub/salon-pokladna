import { test } from 'node:test';
import assert from 'node:assert/strict';
import { phoneHolds } from '../register/browser/holds.js';

function setup() {
  const values = new Map();
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value)
  };
  const page = () => phoneHolds(storage, 'salon:rehearsal:');
  const profile = () => ({ register: 'ZK-0123456789AB', generation: 1, condition: 'ready', expires: 1000 });
  return { page, profile };
}

test('a late opening cannot release a newer stop, even if both stops have the same reason', () => {
  const { page, profile } = setup();
  const first = page();
  const other = page();
  const state = profile();
  const before = other.observe(state);
  first.record(profile(), 'closed', 0);
  other.apply(state, before);
  assert.equal(state.condition, 'closed');
  const seen = other.observe(state);
  first.record(profile(), 'closed', 0);
  const late = profile();
  other.apply(late, seen);
  assert.equal(late.condition, 'closed');
  assert.equal(late.expires, 0);
  assert.equal(page().restore(profile()), true);
});

test('only a new ready opening can release a stop on the same register and phone generation', () => {
  const { page, profile } = setup();
  const first = page();
  const held = { ...profile(), condition: 'review' };
  first.apply(held);
  assert.equal(page().restore({ ...profile(), generation: 2 }), false);
  assert.equal(page().restore({ ...profile(), register: 'ZK-0123456789AC' }), false);
  const offline = { ...profile(), condition: 'connection' };
  first.apply(offline, first.observe(held));
  assert.equal(offline.condition, 'review');
  const ready = profile();
  first.apply(ready, first.observe(held));
  assert.equal(ready.condition, 'ready');
  assert.equal(page().restore(profile()), false);
  first.record(ready, 'certificate', 25);
  assert.equal(page().restore(profile()), true);
});

test('a late signing outage cannot turn a pause or evidence review into permission to upload', () => {
  for (const reason of ['closed', 'period', 'review']) {
    const { page, profile } = setup();
    const other = page();
    const current = profile();
    other.record(profile(), reason, 450);
    const observed = other.observe(current);
    page().record(current, 'certificate', 0);
    assert.equal(current.condition, reason);
    const delayed = profile();
    other.apply(delayed, observed);
    assert.equal(delayed.condition, reason);
    const fresh = profile();
    other.apply(fresh, other.observe(delayed));
    assert.equal(fresh.condition, 'ready');
    page().record(fresh, 'certificate', 0);
    assert.equal(fresh.condition, 'certificate');
  }
});
