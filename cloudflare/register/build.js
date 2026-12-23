import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { mkdir, writeFile, rm, copyFile } from 'node:fs/promises';
import { assetsFor } from '../../scripts/assets.js';

// The operator's service worker must never precache the dashboard.
const training = assetsFor();
const source = path => new URL('../../admin/' + path, import.meta.url);
async function dashboard(out) {
  await mkdir(new URL('demo/files/', out), { recursive: true });
  for (const [path, content] of training) {
    if (['/', '/salon.webmanifest', '/sw.js'].includes(path)) continue;
    let data = content;
    if (path === '/index.html') data = data.toString().replace(/ +<link rel="manifest".+\n/, '')
      .replace('<body>', '<body data-demo="true"><a class="to-admin" href="/admin/">← Zpět do správy · Ukázka bez platby</a>');
    if (path === '/style.css') data = data.toString() +
      '\n.to-admin{display:block;color:white;text-align:center;padding:13px;background:#643450;font-weight:700}';
    await writeFile(new URL('demo' + path, out), data);
  }
  for (const name of ['style.css', 'index.html']) await copyFile(source(name), new URL(name, out));
  await copyFile(new URL('../node_modules/csv-parse/LICENSE', import.meta.url), new URL('csv-parse-license.txt', out));
  await build({ entryPoints: [fileURLToPath(source('app.js'))], bundle: true, format: 'esm',
    platform: 'browser', alias: { 'csv-parse/sync': fileURLToPath(import.meta.resolve('csv-parse/browser/esm/sync')) },
    outfile: fileURLToPath(new URL('app.js', out)) });
}

for (const register of ['live', 'rehearsal']) {
  const out = new URL('../dist/' + register + '/assets/', import.meta.url);
  await rm(out, { recursive: true, force: true });
  await mkdir(new URL('files/', out), { recursive: true });
  const assets = assetsFor(false, { cloud: true, register });
  for (const [path, content] of assets) {
    if (path !== '/') await writeFile(new URL(path.slice(1), out), content);
  }
  await dashboard(new URL('admin/', out));
  console.log(register + ' · ' + (assets.size - 1) + ' static assets.');
}
