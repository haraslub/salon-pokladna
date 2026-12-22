import { mkdir, writeFile, rm } from 'node:fs/promises';
import { assetsFor } from '../../scripts/assets.js';

for (const register of ['live', 'rehearsal']) {
  const out = new URL('../dist/' + register + '/assets/', import.meta.url);
  await rm(out, { recursive: true, force: true });
  await mkdir(new URL('files/', out), { recursive: true });
  const assets = assetsFor(false, { cloud: true, register });
  for (const [path, content] of assets) {
    if (path !== '/') await writeFile(new URL(path.slice(1), out), content);
  }
  console.log(register + ' · ' + (assets.size - 1) + ' static assets.');
}
