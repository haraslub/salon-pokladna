import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { vendorAssets } from '../scripts/vendor.js';

test('standalone phone releases preserve the browser bundles, licenses and build hash order', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'salon-bundles-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const source = fileURLToPath(new URL('../scripts/vendor.js', import.meta.url));
  const script = join(dir, 'vendor.mjs');
  await copyFile(source, script);
  const args = [source, join(dir, 'vendor')];
  execFileSync(process.execPath, args);
  const installed = await import(pathToFileURL(script));
  for (const trial of [false, true]) {
    const expected = new Map();
    const actual = new Map();
    vendorAssets(expected, trial);
    installed.vendorAssets(actual, trial);
    assert.deepEqual([...actual.keys()], [...expected.keys()]);
    for (const [path, content] of expected) assert.ok(content === actual.get(path), path);
  }
  assert.throws(() => execFileSync(process.execPath, args, { stdio: 'pipe' }), /EEXIST/);
});
