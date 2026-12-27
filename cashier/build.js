// Bundle the same checkout and store as a self-contained training document.
// Do not load any hosted session, reporting client, worker or payment code.
import { build } from 'esbuild';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = file => readFileSync(file, 'utf8');
const local = {
  name: 'local-checkout',
  setup(builder) {
    builder.onResolve({ filter: /^\.\/mode\.js$/ }, () => ({ path: resolve('cashier/local.js') }));
    builder.onResolve({ filter: /^\.\/period\.js$/ }, args => {
      if (args.importer === resolve('register/retry.js')) return { path: 'local-clock', namespace: 'training' };
    });
    builder.onLoad({ filter: /.*/, namespace: 'training' }, () => ({
      contents: "export const validPeriod = (stage, at) => stage === 'local-review' && Number.isSafeInteger(at) && at > 0;"
    }));
  }
};
const result = await build({ entryPoints: ['app/app.js'], bundle: true, minify: true,
  format: 'iife', write: false, plugins: [local], define: { 'import.meta.url': 'location.href' } });
const fonts = 'node_modules/@fontsource-variable/figtree/';
const css = read(fonts + 'index.css').replace(/url\(\.?\/?files\/([\w.-]+)\)/g,
  (_, file) => 'url(data:font/woff2;base64,' + readFileSync(fonts + 'files/' + file).toString('base64') + ')') +
  read('app/style.css') + read('cashier/style.css');
const source = read('app/index.html').replace(/  <link[\s\S]*?<\/script>/, () =>
  '<style>' + css + '</style>').replace('<body>', '<body data-demo="local">')
  .replace('</body>', () => '<script>' + result.outputFiles[0].text.replaceAll('</script', '<\\/script') + '</script></body>');
mkdirSync('dist', { recursive: true });
writeFileSync('dist/salon-local.html', source);
