import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alarmScheduler } from '../cloudflare/register/alarms.js';

test('a late reconciliation cannot postpone a new receipt or notification', async () => {
  let next = null;
  const read = Promise.withResolvers();
  const release = Promise.withResolvers();
  const storage = {
    async getAlarm() {
      const snapshot = next;
      if (snapshot === 300000) { read.resolve(); await release.promise; }
      return snapshot;
    },
    async setAlarm(at) { next = at; }
  };
  const schedule = alarmScheduler(storage);
  await schedule(300000);
  const receipt = schedule(31000);
  await read.promise;
  const done = schedule(() => 43200000, 300000);
  release.resolve();
  await Promise.all([receipt, done]);
  assert.equal(next, 31000);
  await schedule(1000);
  await schedule(60000, 300000);
  assert.equal(next, 1000);
});

test('each alarm may replace its own watchdog and the deadline is read after storage', async () => {
  let next = 300000;
  let due = 43200000;
  const schedule = alarmScheduler({
    async getAlarm() { due = 600000; return next; },
    async setAlarm(at) { next = at; }
  });
  await schedule(() => due, 300000);
  assert.equal(next, 600000);
  await schedule(7200000);
  assert.equal(next, 600000);
});

test('a failed storage write reaches its caller without cancelling the next alarm', async () => {
  let next = null;
  const schedule = alarmScheduler({
    async getAlarm() { return next; },
    async setAlarm(at) {
      if (at === 1000) throw new Error('Test storage interruption');
      next = at;
    }
  });
  const first = schedule(1000);
  const second = schedule(30000);
  await assert.rejects(first, /Test storage interruption/);
  await second;
  assert.equal(next, 30000);
  await assert.rejects(schedule(NaN), /Invalid alarm time/);
  assert.equal(next, 30000);
});
