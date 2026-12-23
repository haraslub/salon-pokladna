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
    assert.deepEqual(steps.slice(0, 7), [
      'root node --test --test-reporter=spec --test-concurrency=2',
      'root npm run test:money', 'root npm run test:transactions', 'root npm run test:install',
      'root npm run test:browser -- --timeout=100000',
      'cloudflare npm run ' + (flags.includes('--site') ? 'test:site' : 'test'),
      'cloudflare npm run test:register'
    ]);
    const options = ['', ' --cash-only', ' --money', ' --limits', ' --rehearsal',
      ' --rehearsal --cash-only', ' --rehearsal --money', ' --rehearsal --limits',
      ' --interruption', ' --rehearsal --walkthrough', ' --rehearsal --tiles', ' --volume'];
    const scenarios = options.map(option => 'cloudflare node register/check-phone.js' + option);
    scenarios.push('cloudflare node register/check-dashboard.js');
    if (flags.includes('--webkit')) scenarios.push(...scenarios.map(line => line + ' --webkit'));
    assert.deepEqual(steps.slice(7), scenarios);
  }
  const invalid = preview('--unknown');
  assert.equal(invalid.status, 2);
  assert.equal(invalid.stdout, '');
});

test('four independent pull request suites cover the full local plan, including both register builds', () => {
  function plan(...args) {
    const result = preview(...args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim().split('\n').map(line => line.replace(/^\[\d+\/\d+\] /, ''));
  }
  const full = plan('--webkit');
  const pieces = ['finance', 'mobile', 'chromium', 'webkit'].map(name => plan('--suite=' + name));
  assert.deepEqual(pieces.map(group => group.length), [3, 3, 14, 14]);
  for (const group of pieces.slice(2)) assert.equal(group[0], 'cloudflare npm run test:register');
  assert.deepEqual([...new Set(pieces.flat())], full);
  assert.deepEqual(plan('--suite=mobile', '--site'), [...pieces[1].slice(0, 2), 'cloudflare npm run test:site']);
  for (const args of [['--suite='], ['--suite=unknown'], ['--suite=mobile', '--suite=webkit'],
    ['--suite=finance', '--site'], ['--suite=webkit', '--site'], ['--suite=mobile', '--webkit']]) {
    assert.equal(preview(...args).status, 2);
  }
});
