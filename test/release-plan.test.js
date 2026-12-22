import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const preview = (...flags) => spawnSync(process.execPath, ['scripts/check-release.js', '--list', ...flags],
  { cwd: new URL('../', import.meta.url), encoding: 'utf8' });

test('local release checks include every register journey without running any external checks', () => {
  for (const flags of [[], ['--site', '--webkit']]) {
    const result = preview(...flags);
    assert.equal(result.status, 0, result.stderr);
    const steps = result.stdout.trim().split('\n').map(line => line.replace(/^\[\d+\/\d+\] /, ''));
    assert.deepEqual(steps.slice(0, 6), [
      'root node --test --test-reporter=spec --test-concurrency=2',
      'root npm run test:money', 'root npm run test:install',
      'root npm run test:browser -- --timeout=100000',
      'cloudflare npm run ' + (flags.includes('--site') ? 'test:site' : 'test'),
      'cloudflare npm run test:register'
    ]);
    const options = ['', ' --cash-only', ' --money', ' --limits', ' --rehearsal',
      ' --rehearsal --cash-only', ' --rehearsal --money', ' --rehearsal --limits', ' --volume'];
    const scenarios = options.map(option => 'cloudflare node register/check-phone.js' + option);
    if (flags.includes('--webkit')) scenarios.push(...scenarios.map(line => line + ' --webkit'));
    assert.deepEqual(steps.slice(6), scenarios);
  }
  const invalid = preview('--unknown');
  assert.equal(invalid.status, 2);
  assert.equal(invalid.stdout, '');
});
