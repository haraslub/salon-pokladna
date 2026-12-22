// Freeze the few browser dependencies with the other local assets. A
// phone can generate a workbook, receipt or QR code without a CDN or upload.
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const bundles = new Map();
const require = createRequire(import.meta.url);
const receipt = './scripts/receipt-pdf.js';

// Keep fontkit on the build machine. Tell the offline worker exactly which
// characters both embedded fonts can render, without shipping another parser.
function receiptFonts() {
  const font = weight => readFileSync(require.resolve(
    '@expo-google-fonts/figtree/' + weight + '/Figtree_' + weight + '.ttf'));
  const regular = font('400Regular');
  const bold = font('700Bold');
  const { create } = require('fontkit');
  const heavy = create(bold);
  const codes = create(regular).characterSet.filter(code => heavy.hasGlyphForCodePoint(code));
  return {
    RECEIPT_GLYPHS: JSON.stringify(String.fromCodePoint(...codes)),
    RECEIPT_REGULAR: JSON.stringify(regular.toString('base64')),
    RECEIPT_BOLD: JSON.stringify(bold.toString('base64'))
  };
}

function bundle(entry) {
  if (!bundles.has(entry)) {
    const result = require('esbuild').buildSync({
      absWorkingDir: fileURLToPath(root), entryPoints: [entry],
      bundle: true, minify: true, platform: 'browser', target: 'es2022',
      write: false, format: 'esm', legalComments: 'inline',
      define: entry === receipt ? receiptFonts() : {}
    });
    bundles.set(entry, result.outputFiles[0].text);
  }
  return bundles.get(entry);
}

function compile(assets, trial) {
  const licenses = ['write-excel-file/LICENSE', 'fflate/LICENSE', 'pdfmake/LICENSE',
    '@expo-google-fonts/figtree/LICENSE_FONT'];
  assets.set('/excel.js', bundle('write-excel-file/universal-single-thread'));
  assets.set('/receipt-pdf.js', bundle(receipt));
  if (trial) {
    assets.set('/qr-tools.js', bundle('./payments/qr.js'));
    licenses.push('qrcode/license', 'dijkstrajs/LICENSE.md', 'ibantools/LICENSE.MIT');
  }
  assets.set('/licences.txt', licenses.map(path =>
    path.split('/')[0] + '\n' + readFileSync(new URL('node_modules/' + path, root), 'utf8')).join('\n\n'));
}

// An installed local release contains only the finished browser files.
// Neither the compiler nor the spreadsheet and QR packages run there.
// Order participates in the service worker and support build hashes.
const files = trial => ['/excel.js', '/receipt-pdf.js', ...(trial ? ['/qr-tools.js'] : []), '/licences.txt'];
const folder = trial => trial ? 'trial' : 'practice';
export function vendorAssets(assets, trial) {
  const built = new URL('./vendor/', import.meta.url);
  if (!existsSync(built)) return compile(assets, trial);
  for (const name of files(trial)) {
    assets.set(name, readFileSync(new URL(folder(trial) + name, built), 'utf8'));
  }
}

if (import.meta.main) {
  const directory = process.argv[2];
  if (!directory || !isAbsolute(directory) || directory.startsWith(fileURLToPath(root))) {
    throw new Error('Choose a new absolute directory outside the development checkout.');
  }
  mkdirSync(directory, { mode: 0o700 });
  for (const trial of [false, true]) {
    const assets = new Map();
    compile(assets, trial);
    const destination = join(directory, folder(trial));
    mkdirSync(destination, { mode: 0o700 });
    for (const name of files(trial)) {
      writeFileSync(join(destination, name), assets.get(name), { mode: 0o600, flag: 'wx' });
    }
  }
}
