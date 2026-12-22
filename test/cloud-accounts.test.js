import assert from 'node:assert/strict';
import test from 'node:test';
import { accounts } from '../cloudflare/accounts.js';
import { assetsFor } from '../scripts/assets.js';

const salon = 'salon@example.invalid';
const helper = 'help@example.invalid';

test('one Google account for the operator and a distinct optional helper', () => {
  assert.deepEqual(accounts(salon), { operator: salon, helper: '' });
  assert.deepEqual(accounts(helper + ', ' + salon.toUpperCase(), helper), { operator: salon, helper });
  for (const [value, support] of [
    [salon, salon], [salon, helper], [salon + ',' + helper], [salon + ',' + salon, salon],
    [salon + ',' + helper + ',other@example.invalid', helper],
    [undefined], [''], ['*@example.invalid'], ['user@*'], ['example.invalid'], ['a@b\nc.d']
  ]) assert.equal(accounts(value, support), null);
});

test('only the dedicated Cloudflare build opens through the signed-in phone', () => {
  assert.throws(() => assetsFor(false, { cloud: true }));
  for (const files of [assetsFor(false), assetsFor(true)]) {
    assert.equal(files.has('/phone.js'), false);
    assert.equal(files.has('/lookup.js'), false);
    assert.match(String(files.get('/')), /src="\.\/app\.js"/);
    for (const [path, content] of files) {
      if (path.endsWith('.js')) assert.doesNotMatch(String(content), /\/cdn-cgi\/access\/logout/);
    }
  }
  const cloud = assetsFor(true, { cloud: true });
  assert.match(String(cloud.get('/')), /src="\.\/phone\.js"/);
  assert.ok(cloud.has('/phone.js'));
  assert.ok(cloud.has('/lookup.js'));
  for (const path of ['/signin', '/session', '/cdn-cgi/access/logout', '/api/report', '/api/lookup', '/worker.js', '/accounts.js',
    '/access.js', '/setup-access.js', '/worker-settings.js', '/site.js', '/trial.json',
    '/owner-terminal.js', '/connect.js', '/trial.js']) {
    assert.ok(!cloud.has(path));
    assert.ok(!String(cloud.get('/sw.js')).includes('"' + path + '"'));
  }
});
