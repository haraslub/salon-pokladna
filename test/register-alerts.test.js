import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { alertDestination, notifications, registerAlerts } from '../register/alerts.js';

const endpoint = 'https://messages.example.invalid/only-this-path';
const minute = 60000;
const hour = 60 * minute;
function setup(t, transmission, stage = 'live') {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  let at = 0;
  const sql = (query, ...values) => db.prepare(query).all(...values);
  const open = () => notifications(sql, stage, endpoint, () => at, transmission);
  return { sql, open, advance: interval => { at += interval; } };
}

test('notification setup rejects invalid destinations and has no default external recipient', async () => {
  for (const bad of [false, null, '', 'off', 'http://example.invalid/path', 'https://127.0.0.1/secret',
    'https://example.invalid/', 'https://username@example.invalid/path', 'https://localhost/message',
    'https://example.invalid:8000/message', 'https://example.invalid/path#fragment', 'https://message.local/private',
    endpoint + ' ', endpoint + '\n', 'https://example.invalid/path\\message']) assert.equal(alertDestination(bad), false);
  assert.equal(alertDestination(endpoint), true);
  let attempts = 0;
  const disabled = notifications(() => { attempts++; }, 'live', 'off', Date.now, () => { attempts++; });
  disabled.record('renewal');
  assert.equal(disabled.next(), null);
  await disabled.send();
  assert.equal(attempts, 0);
});

test('only fixed messages can leave the queue, with no arbitrary text, identifier or credential', async t => {
  const sent = [];
  const { open, sql } = setup(t, async (url, opts) => {
    sent.push({ ok: url === endpoint && opts.method === 'POST' && opts.redirect === 'error' &&
      opts.credentials === 'omit' && Object.keys(opts.headers).join() === 'content-type', body: JSON.parse(opts.body) });
    return new Response('ok');
  }, 'rehearsal');
  const alert = open();
  for (const item of ['constructor', 'arbitrary text', '800 Kč', {}, null]) alert.record(item);
  assert.equal(alert.next(), null);
  assert.deepEqual(registerAlerts, ['reporting', 'reconciliation', 'backup']);
  const codes = [...registerAlerts, 'expiry', 'certificate', 'enabled', 'renewal'];
  for (const code of codes) alert.record(code);
  for (let i = 0; i < codes.length; ++i) await open().send();
  assert.equal(sent.length, codes.length);
  for (const { ok, body } of sent) {
    assert.ok(ok);
    assert.deepEqual(Object.keys(body), ['text']);
    assert.match(body.text, /^Salon rehearsal · [a-zA-Z .+,]+$/);
  }
  assert.equal(alert.next(), null);
  assert.ok(!JSON.stringify(sql('SELECT * FROM notification')).includes(endpoint));
});

test('notification delivery is retried after failure, survives restart and limits repeated alerts', async t => {
  let attempts = 0;
  const { open, advance } = setup(t, async () => {
    if (++attempts === 1) throw new Error('test delivery failed');
    if (attempts === 2) return Response.redirect('https://elsewhere.invalid/ignored');
    return new Response(null, { status: 204 });
  });
  const queue = open();
  queue.record('backup');
  await queue.send();
  queue.record('backup');
  await open().send();
  assert.equal(attempts, 1);
  assert.equal(queue.next(), minute);
  advance(minute);
  await open().send();
  assert.equal(queue.next(), 3 * minute);
  advance(minute * 2);
  await open().send();
  assert.equal(attempts, 3);
  assert.equal(queue.next(), null);
  advance(11 * hour);
  queue.record('backup');
  assert.equal(queue.next(), null);
  advance(hour);
  queue.record('backup');
  await open().send();
  assert.equal(attempts, 4);
  assert.equal(queue.next(), null);
});
