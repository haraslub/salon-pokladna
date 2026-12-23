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
  const open = (destination = endpoint) => notifications(sql, stage, destination, () => at, transmission);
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
      opts.credentials === 'omit' && Object.keys(opts.headers).join() === 'content-type' &&
      opts.headers['content-type'] === 'application/json', body: JSON.parse(opts.body) });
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

test('a concurrent drain respects the first lease and preserves a distinct new alert', async t => {
  const gate = Promise.withResolvers();
  const sent = [];
  const { open } = setup(t, async (_, options) => {
    sent.push(JSON.parse(options.body).text);
    if (sent.length === 1) await gate.promise;
    return new Response(null, { status: 204 });
  });
  open().record('backup');
  const first = open().send();
  await open().send();
  open().record('expiry');
  assert.equal(sent.length, 1);
  gate.resolve();
  await first;
  await open().send();
  assert.equal(sent.length, 2);
  assert.match(sent[0], /backup/);
  assert.match(sent[1], /expiry/);
  assert.equal(open().next(), null);
});

test('a delayed success for the old recipient cannot confirm a new address or consume its queue', async t => {
  const gate = Promise.withResolvers();
  const other = 'https://other.example.invalid/private';
  const sent = [];
  const { open } = setup(t, async url => {
    sent.push(url === other ? 'new' : 'old');
    if (url === endpoint) await gate.promise;
    return new Response(null, { status: 204 });
  });
  const first = open();
  first.activate();
  const pending = first.send();
  const next = open(other);
  next.activate();
  gate.resolve();
  await pending;
  assert.equal(next.status(), 'waiting');
  await first.send();
  assert.deepEqual(sent, ['old']);
  await next.send();
  assert.deepEqual(sent, ['old', 'new']);
  assert.equal(next.status(), 'sent');
});

test('recipient changes start with a clean delivery test and never forward an older queue', async t => {
  const sent = [];
  const other = 'https://other.example.invalid/private';
  const { open, advance, sql } = setup(t, async (url, opts) => {
    if (url === endpoint && opts.body.includes('backup')) throw new Error();
    sent.push([url === other ? 'new' : 'old', JSON.parse(opts.body).text]);
    return new Response(null, { status: 204 });
  });
  const first = open();
  first.activate();
  await first.send();
  first.record('certificate');
  await first.send();
  first.record('backup');
  await first.send();
  assert.equal(open().status(), 'retry');
  const next = open(other);
  next.activate();
  assert.equal(next.status(), 'waiting');
  await next.send();
  assert.equal(next.status(), 'sent');
  next.record('certificate');
  await next.send();
  advance(hour);
  await open(other).send();
  assert.deepEqual(sent.map(([who]) => who), ['old', 'old', 'new', 'new']);
  assert.match(sent[2][1], /notifications are enabled/);
  assert.match(sent[3][1], /Reporting is unavailable/);
  next.record('backup');
  open('off').activate();
  open(other).activate();
  await open(other).send();
  await open(other).send();
  assert.equal(sent.length, 5);
  assert.ok(!JSON.stringify(sql('SELECT * FROM notification_target')).includes(other));
});
