// Trusted computer only. No service is contacted merely by running help
// or preparing a private, encrypted recovery file.
import { readFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ownerTerminal } from '../owner-terminal.js';
import { SetupError } from '../access.js';
import { loadSite, siteSettings } from '../site.js';
import { tokenTemplate } from '../connect.js';
import { targets } from '../../register/settings.js';
import { checkConfig, operate, permission } from './control.js';
import { fromOwner } from './certificate.js';
import { kit, menu, ownerPath, privateFile, requireCustody, saveKit, unlockKit } from './kit.js';
import { recover } from './recovery.js';
import { inspectBackup } from './audit.js';
import { alertDestination } from '../../register/alerts.js';

const help = [
  'Salon · pouze pro správce na soukromém počítači',
  'npm run register -- rehearsal prepare     prosincová zkouška s úřadem',
  'npm run register -- live prepare          samostatná pokladna od ledna',
  'Použijte jednu verzi a jeden krok.',
  'prepare   vytvoří šifrovaná nastavení bez připojení',
  'prepare-admin   nová pokladna s odděleným Google účtem správce',
  'check     ověří certifikát a veřejné seznamy bez hlášení tržby',
  'install   po souhlasu vytvoří uzavřenou pokladnu v Cloudflare',
  'status    ověří přístup Google a nastavení bez změn',
  'enable    po souhlasu ověří formát u úřadu a nabídne zapnutí nebo obnovu certifikátu',
  'pause     zastaví odesílání a odstraní klíč z nové aktivní verze',
  'replace   pozastaví pokladnu a povolí výměnu telefonu',
  'recover   otevře šifrovanou zálohu do Excelu bez odesílání',
  'audit     zkontroluje zálohu a volitelně porovná záznamy s CSV z DIS+ bez připojení',
  'Hesla ani osobní údaje nepište do příkazu nebo chatu.'
].join('\n');

async function repeated(ask, label, normalize = value => value) {
  const first = normalize(await ask(label));
  if (first !== normalize(await ask('Zopakujte pro kontrolu'))) throw new SetupError('Údaje se liší.');
  return first;
}

export async function collect(stage, ask, info, existing, pricesFrom = privateFile, withAdmin = false) {
  const domain = existing?.host?.split('.').slice(1).join('.') || await ask('Vaše doména v Cloudflare bez https');
  const host = targets[stage].prefix + domain;
  const team = existing?.team || await ask('Doména vašeho týmu Cloudflare Access');
  const site = siteSettings({ host, team });
  info('Samostatná adresa https://' + host + '/');
  const operator = await repeated(ask, 'Jediná adresa Google pro obsluhu', v => v.toLowerCase());
  let administrator;
  if (withAdmin) {
    info('Správce uvidí tržby, údaje prodejce a zálohy. Může pozastavit prodej. Použijte jiný účet.');
    administrator = await repeated(ask, 'Adresa Google pro správce', v => v.toLowerCase());
    if (!administrator || operator === administrator) throw new SetupError('Použijte dva různé účty.');
    await permission(ask, 'SPRAVCE');
  }
  const eic = await ask('EIČ z DIS+ včetně CZ');
  const unit = await repeated(ask, 'Číslo stávající evidenční jednotky z DIS+');
  const name = await ask('Jméno nebo obchodní název na účtence');
  const ico = await ask('IČO na účtence, včetně počátečních nul');
  const address = await ask('Adresa sídla na účtence');
  const account = await ask('Účet pro QR platby nebo Enter pouze pro hotovost');
  if (account && account !== await ask('Zopakujte účet přesně pro kontrolu')) throw new SetupError('Účty se liší.');
  info(stage === 'live' ? 'Bez souboru bude ceník prázdný. Přidejte vlastní ceny na telefonu před spuštěním.' :
    'Bez souboru použijeme cvičný ceník.');
  const path = await ask('Celá cesta k ceníku CSV nebo Enter');
  let prices;
  if (path) {
    const bytes = await pricesFrom(path, 65536);
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { throw new SetupError('Ceník uložte jako CSV v kódování UTF-8.'); }
    prices = menu(text);
  }
  const data = kit(stage, { ...site, operator, administrator, eic, unit, seller: { name, address, ico }, account, prices });
  info('Počet položek v ceníku · ' + data.prices.items.length);
  return data;
}

async function preflight(stage) {
  const dir = new URL('../', import.meta.url);
  const run = promisify(execFile);
  const opts = { cwd: dir, timeout: 180000, maxBuffer: 1024 * 1024,
    env: { HOME: process.env.HOME, PATH: process.env.PATH, CI: 'true', WRANGLER_SEND_METRICS: 'false',
      WRANGLER_HIDE_BANNER: 'true', WRANGLER_WRITE_LOGS: 'false' } };
  try {
    await run(process.execPath, ['register/build.js'], opts);
    await run('./node_modules/.bin/wrangler', ['deploy', '--dry-run', '--config', 'register/sign-' + stage + '.jsonc',
      '--no-autoconfig', '--outdir', 'dist/' + stage + '/signer'], opts);
    await run('./node_modules/.bin/wrangler', ['deploy', '--dry-run', '--config', 'register/' + stage + '.jsonc',
      '--no-autoconfig', '--outdir', 'dist/' + stage + '/worker'], opts);
    await run(process.execPath, ['register/check.js', '--' + stage], opts);
    if (stage === 'live') await run(process.execPath, ['register/check-renewal.js'], opts);
  } catch { throw new SetupError('Místní kontrola se nezdařila. Spusťte npm run test:register.'); }
}

export async function preferences(stage, ask, info) {
  const alert = await ask('Soukromá HTTPS adresa pro zprávy správci, nebo Enter bez upozornění') || 'off';
  if (alert !== 'off') {
    if (!alertDestination(alert)) throw new SetupError('Zkontrolujte adresu pro upozornění.');
    info('Služba odešle zkušební zprávu a upozornění bez částek a osobních údajů. Ověřte příjem.');
    await permission(ask, 'UPOZORNENI');
  }
  let automatic = false;
  if (stage === 'live') {
    info('Automatická obnova použije platný certifikát u CA EET 21 dnů před koncem platnosti.');
    info('Bez ní si s předstihem obstarejte nový certifikát v DIS+.');
    const reply = await ask('Se souhlasem vlastnice napište OBNOVOVAT nebo Enter pro ruční obnovu');
    if (reply && reply !== 'OBNOVOVAT') throw new SetupError('Zastaveno před změnou.');
    automatic = reply === 'OBNOVOVAT';
  }
  return { alert, automatic };
}

async function run(stage, action, ask, info) {
  checkConfig(stage, JSON.parse(await readFile(new URL(stage + '.jsonc', import.meta.url))));
  checkConfig(stage, JSON.parse(await readFile(new URL('sign-' + stage + '.jsonc', import.meta.url))), true);
  info('Skryté zadávání. Žádné údaje neposílejte do chatu. Zrušení pomocí Ctrl+C.');
  if (action === 'prepare' || action === 'prepare-admin') {
    const data = await collect(stage, ask, info, await loadSite(), privateFile, action === 'prepare-admin');
    info('Pro zálohu zvolte jiné heslo než pro certifikát. Bez něj se k záloze nedostanete.');
    const password = await repeated(ask, 'Dlouhé heslo k souboru nastavení');
    await permission(ask, 'ULOZIT');
    await saveKit(data, password);
    info('Šifrovaná nastavení jsou v ~/.config/eet-salon/' + stage + '.owner');
    info('Uložte chráněnou kopii mimo tento počítač a heslo odděleně.');
    return;
  }
  let encrypted = (await privateFile(ownerPath(stage), 32768, true)).toString();
  const passphrase = await ask('Heslo k souboru nastavení');
  const data = unlockKit(encrypted, passphrase, stage);
  info('Vybraná adresa https://' + data.site.host + '/');
  if (action === 'audit') return inspectBackup(data, ask, info);
  if (action === 'recover') {
    const path = await ask('Celá cesta ke stažené záloze .salon');
    info('Vytvoříte čitelný Excel s tržbami a ceníkem. Soubor chraňte jako účetní doklady.');
    await permission(ask, 'EXCEL');
    const name = await recover(data, path);
    info('Kopie z doby zálohy je v ~/.config/eet-salon/recovery/' + name);
    info('Neodesílá žádné tržby. Nejasné stavy ověřte v pokladně a v DIS+.');
    return;
  }
  if (action === 'check') {
    const { channel } = await fromOwner(data, { ACCESS_AUD: '0'.repeat(64) }, ask);
    info('Certifikát a veřejné seznamy ověřeny. Platnost do ' +
      new Intl.DateTimeFormat('cs-CZ', { dateStyle: 'medium', timeStyle: 'short',
        timeZone: 'Europe/Prague' }).format(channel.expires) + '. Nic nebylo odesláno do EET.');
    return;
  }
  if (action === 'install' || action === 'enable') {
    requireCustody(data);
    info('Nejdřív prověřím vydání s místní napodobeninou úřadu.');
    await preflight(stage);
  }
  info('Použijte dočasný token omezený na vlastní účet a doménu. Po skončení jej zrušte.');
  if (action === 'install') {
    info(tokenTemplate().replace('private+trial', 'private+register'));
    info('Přidejte také Account Settings → Read pro kontrolu dvoufázového ověření.');
  }
  const token = await ask('Dočasný token API Cloudflare');
  await operate(action, data, { token, ask, info, preferences, async save(next) {
    encrypted = await saveKit(next, passphrase, encrypted);
  } });
}

if (import.meta.main) {
  const [stage, action, ...extra] = process.argv.slice(2);
  if (!['live', 'rehearsal'].includes(stage) || extra.length ||
      !['prepare', 'prepare-admin', 'check', 'install', 'status', 'enable', 'pause', 'replace', 'recover', 'audit'].includes(action)) {
    console.log(help);
    if (stage && stage !== '--help') process.exitCode = 1;
  } else {
    let terminal;
    try {
      terminal = ownerTerminal();
      await run(stage, action, terminal.ask, console.log);
    } catch (error) {
      // The exception could contain a filename, an email, a key or remote output.
      console.error(error instanceof SetupError ? error.message :
        error.code === 'EEXIST' ? 'Šifrovaná nastavení už existují. Původní soubor zůstává.' :
          'Akci nelze potvrdit. Před opakováním zkontrolujte stav pokladny.');
      process.exitCode = 1;
    } finally { terminal?.close(); }
  }
}
