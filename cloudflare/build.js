import { mkdir, writeFile, rm } from 'node:fs/promises';
import { assetsFor } from '../scripts/assets.js';

const args = process.argv.slice(2);
if (args.length > 1 || (args.length && args[0] !== '--cashier')) {
  throw new Error('Usage: node build.js [--cashier]');
}
const cashier = args[0] === '--cashier';
const assets = assetsFor(true, { cloud: true, cashier });
const out = new URL('./dist/assets/', import.meta.url);
await rm(out, { recursive: true, force: true });
await mkdir(new URL('files/', out), { recursive: true });
for (const [path, content] of assets) {
  if (path === '/') continue;
  await writeFile(new URL(path.slice(1), out), content);
}
console.log('Packaged ' + (assets.size - 1) + ' ' + (cashier ? 'simplified' : 'standard') + ' trial assets.');
