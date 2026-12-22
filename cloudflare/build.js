import { mkdir, writeFile, rm } from 'node:fs/promises';
import { assetsFor } from '../scripts/assets.js';

const out = new URL('./dist/assets/', import.meta.url);
await rm(out, { recursive: true, force: true });
await mkdir(new URL('files/', out), { recursive: true });
const assets = assetsFor(true, { cloud: true });
for (const [path, content] of assets) {
  if (path === '/') continue;
  await writeFile(new URL(path.slice(1), out), content);
}
console.log('Packaged ' + (assets.size - 1) + ' explicit test assets.');
