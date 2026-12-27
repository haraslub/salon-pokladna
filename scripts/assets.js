import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { extname } from 'node:path';
import { vendorAssets } from './vendor.js';

const base = new URL('../app/', import.meta.url);
const font = new URL('../node_modules/@fontsource-variable/figtree/', import.meta.url);
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.pdf': 'application/pdf', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png'
};

// Freeze one coherent set of public files per preview. Restart after editing.
// No directory listings, project files or incoming writes.
export function assetsFor(playground = false, { cloud = false, register = null, cashier = false } = {}) {
  if (typeof cashier !== 'boolean' || (cashier && (!playground || !cloud || register !== null))) {
    throw new Error('Simplified checkout requires an explicit hosted trial build');
  }
  if (register !== null && (!['rehearsal', 'live'].includes(register) || !cloud || playground)) {
    throw new Error('Use a dedicated hosted register build');
  }
  if (cloud && !playground && !register) throw new Error('Access requires a hosted release');
  const assets = new Map();
  vendorAssets(assets, playground || Boolean(register));
  for (const name of readdirSync(base).sort()) {
    if (Object.hasOwn(types, extname(name)) && !name.startsWith('.')) {
      assets.set('/' + name, readFileSync(new URL(name, base)));
    }
  }
  if (playground || register) {
    assets.set('/assistance.js', readFileSync(new URL('../playground/assistance.js', import.meta.url)));
  }
  if (cloud) {
    // Both hosted trial layouts and a dedicated register can reopen an
    // interrupted write. Keep the retry protocol independent of the UI.
    for (const name of ['period.js', 'evidence.js', 'retry.js']) {
      assets.set('/' + name, readFileSync(new URL('../register/' + name, import.meta.url)));
    }
  }
  if (register) {
    const file = (source, name) => readFileSync(new URL('../' + source + '/' + name, import.meta.url));
    const phone = ['mode.js', 'connection.js', 'holds.js', 'checkout.js', 'report.js',
      'operations.js', 'diagnostics.js', 'recover-payment.js', 'proposal.js', 'differences.js', 'phrases.js'];
    for (const name of phone) {
      assets.set('/' + name, file('register/browser', name));
    }
    assets.set('/checks.js', file('playground', 'checks.js'));
    assets.set('/payment-time.js', file('register', 'payment-time.js'));
    assets.set('/phone.js', file('cloudflare', 'phone.js'));
    assets.set('/release.js', 'export const stage = ' + JSON.stringify(register) + ';');
    const live = register === 'live';
    const name = live ? 'Salon · pokladna' : 'Salon · zkouška s úřadem';
    const manifest = JSON.parse(assets.get('/salon.webmanifest'));
    assets.set('/salon.webmanifest', JSON.stringify({ ...manifest, name, short_name: live ? 'Salon' : 'Zkouška' }));
    assets.set('/index.html', assets.get('/index.html').toString().replaceAll('Salon nanečisto', name)
      .replace('Pro cvičení', 'Pro Salon').replace('src="./app.js"', 'src="./phone.js"'));
    assets.set('/style.css', assets.get('/style.css').toString() + file('cloudflare', 'phone.css') +
      file('register/browser', 'phone.css'));
    return finish(assets, false, register);
  }
  if (playground) {
    // Swapping this module at build time keeps ordinary installations
    // offline-only. No query parameter or catalogue change enables EET.
    for (const file of ['mode.js', 'support-schema.js', 'help.js', 'guide.js', 'qr.js', 'checks.js']) {
      assets.set('/' + file, readFileSync(new URL('../playground/' + file, import.meta.url)));
    }
    assets.set('/navod.pdf', readFileSync(new URL('../playground/guide.pdf', import.meta.url)));
    assets.set('/index.html', assets.get('/index.html').toString().replaceAll('Salon nanečisto', 'Salon · zkouška EET'));
    if (cashier) {
      for (const name of ['cashier/hosted.js', 'cashier/copies.js', 'cashier/screens.js', 'cashier/events.js']) {
        const source = readFileSync(new URL('../' + name, import.meta.url), 'utf8');
        assets.set('/' + name.split('/')[1], source.replaceAll('../app/', './'));
      }
      assets.set('/mode.js', assets.get('/mode.js').toString() +
        "\nimport { enable } from './hosted.js';\ntrial.enableCashier = enable;\n");
      assets.set('/style.css', assets.get('/style.css').toString() +
        readFileSync(new URL('../cashier/style.css', import.meta.url), 'utf8'));
    }
    if (cloud) {
      for (const file of ['phone.js', 'lookup.js']) {
        assets.set('/' + file, readFileSync(new URL('../cloudflare/' + file, import.meta.url)));
      }
      assets.set('/index.html', assets.get('/index.html').replace('src="./app.js"', 'src="./phone.js"'));
      assets.set('/style.css', assets.get('/style.css').toString() +
        readFileSync(new URL('../cloudflare/phone.css', import.meta.url), 'utf8'));
    }
    const manifest = JSON.parse(assets.get('/salon.webmanifest'));
    assets.set('/salon.webmanifest', JSON.stringify({ ...manifest, name: 'Salon · zkouška EET', short_name: 'EET test' }));
  }
  return finish(assets, playground);
}

function finish(assets, playground, register = null) {
  assets.set('/', assets.get('/index.html'));
  assets.set('/font.css', readFileSync(new URL('index.css', font)));
  for (const subset of ['latin', 'latin-ext']) {
    const name = 'files/figtree-' + subset + '-wght-normal.woff2';
    assets.set('/' + name, readFileSync(new URL(name, font)));
  }
  assets.set('/font-license.txt', readFileSync(new URL('LICENSE', font)));

  const worker = readFileSync(new URL('worker.js', import.meta.url), 'utf8')
    .replace('salon-practice-', register ? 'salon-' + register + '-' : 'salon-practice-');
  const hash = createHash('sha256').update(worker);
  for (const [url, contents] of assets) hash.update(url).update(contents);
  const build = hash.digest('hex');
  if (register) assets.set('/diagnostics.js', assets.get('/diagnostics.js').toString()
    .replace('SALON_BUILD_TAG', build.slice(0, 12)));
  if (playground) assets.set('/help.js', assets.get('/help.js').toString().replace('SALON_BUILD_TAG', build.slice(0, 12)));
  assets.set('/sw.js', worker.replace('BUILD_ID', build).replace('ASSET_URLS', JSON.stringify([...assets.keys()])));
  return assets;
}

export const policies = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'",
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
};

export function staticResponse(assets, req, res) {
  const path = req.url.split('?')[0];
  if (!['GET', 'HEAD'].includes(req.method) || !assets.has(path)) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, {
    ...policies,
    'Content-Type': types[extname(path === '/' ? 'index.html' : path)] ?? 'text/plain; charset=utf-8',
    'Cache-Control': 'no-cache'
  });
  res.end(assets.get(path));
}
