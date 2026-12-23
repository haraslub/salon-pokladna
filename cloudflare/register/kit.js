// Trusted computer only. One independent recovery file per register.
// No taxpayer signing key, certificate password or cloud token belongs here.
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { constants } from 'node:fs';
import { link, lstat, mkdir, open, rename, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, isAbsolute } from 'node:path';
import { SetupError, ownerSettings, trialHost } from '../access.js';
import { siteSettings } from '../site.js';
import { sellerInfo, settings, targets, validEic, validSize, validUnit } from '../../register/settings.js';
import { receivingAccount } from '../../payments/qr.js';
import { samples } from '../../app/model.js';
import { priceFrom } from '../../app/money.js';

const ensure = (ok, text) => { if (!ok) throw new SetupError(text); };
const format = 'salon-owner-v1';
export const ownerPath = stage => join(homedir(), '.config', 'eet-salon', stage + '.owner');
const invalid = 'Soubor nastavení neodpovídá této pokladně. Ověřte heslo a vybranou verzi.';

export function menu(text) {
  const items = [];
  const favourites = [];
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const [group, name, amount, star = '', ...extra] = raw.split(';').map(value => value.trim());
    const kind = new Map([['služba', 'service'], ['produkt', 'product']]).get(group?.toLowerCase());
    ensure(kind && name && name.length <= 60 && !/[\p{C}]/u.test(name) && !extra.length &&
      ['', 'ano', 'ne'].includes(star.toLowerCase()), 'Zkontrolujte ceník. Chybná položka č. ' + (items.length + 1));
    let price;
    try { price = priceFrom(amount); } catch { throw new SetupError('Zkontrolujte cenu položky č. ' + (items.length + 1)); }
    const id = items.length + 1;
    items.push({ id, name, price, kind });
    if (star.toLowerCase() === 'ano') favourites.push(id);
  }
  const value = { items, favourites, nextItem: items.length + 1 };
  ensure(favourites.length <= 4, 'Vyberte nejvýše čtyři oblíbené položky.');
  ensure(validSize(JSON.stringify(value)), 'Začněte s kratším ceníkem. Zbytek doplňte v telefonu.');
  return value;
}

export function kit(stage, fields) {
  const { operator, host, team, eic, unit, seller, account, prices } = fields;
  const target = targets[stage];
  ensure(target && host.startsWith(target.prefix), invalid);
  ensure(validEic(eic), 'Zkontrolujte EIČ z DIS+ včetně CZ.');
  ensure(validUnit(unit), 'Zkontrolujte číslo evidenční jednotky z DIS+.');
  ensure(/^\d{8}$/.test(seller?.ico), 'Zadejte všech osm číslic IČO včetně počátečních nul.');
  ensure(sellerInfo(seller), 'Zkontrolujte název a adresu sídla na účtence.');
  const number = account && receivingAccount(account);
  ensure(!account || number, 'Zkontrolujte český účet příjemce.');
  const register = (stage === 'live' ? 'SAL-' : 'ZK-') + randomBytes(6).toString('hex').toUpperCase();
  const { items, favourites, nextItem } = samples();
  const catalogue = prices ?? (stage === 'live' ? menu('') : { items, favourites, nextItem });
  const result = {
    stage, site: { host: trialHost(host), team: siteSettings({ host, team }).team },
    operator: ownerSettings({ host, operator }).users[0],
    register: { stage, eic, unit, seller, register, iban: number?.iban ?? null,
      ...(fields.administrator && { administrator: fields.administrator }) },
    prices: catalogue, generation: 1, recovery: randomBytes(32).toString('hex'),
    // Independent of the journal key. Never sent to the web Worker.
    custody: randomBytes(32).toString('hex')
  };
  validateKit(result, stage);
  return result;
}

export function requireCustody(data) {
  ensure(/^[a-f0-9]{64}$/.test(data.custody) && data.custody !== data.recovery,
    'Chybí nezávislý klíč podpisové služby. Původní zálohu zachovejte.');
}

export function initialValues(data, bindings) {
  const values = {
    SALON_HOST: data.site.host, ACCESS_TEAM: data.site.team, ACCESS_USERS: data.operator,
    ACCESS_AUD: bindings.ACCESS_AUD, REGISTER: JSON.stringify(data.register), PRICES: JSON.stringify(data.prices),
    RECOVERY_KEY: data.recovery, PHONE_GENERATION: String(data.generation), SALON_GATE: 'closed',
    SIGNER_REF: 'unconfigured'
  };
  const admin = data.register.administrator;
  const users = [data.operator, admin].filter(Boolean).join(',');
  // The shared Access policy builder calls the second identity a helper.
  // Never write a trial helper binding to a dedicated register.
  ensure(['SALON_HOST', 'ACCESS_TEAM'].every(key => !bindings[key] || bindings[key] === values[key]) &&
    (bindings.ACCESS_USERS ? bindings.ACCESS_USERS === users && (bindings.SUPPORT_USER || '') === (admin || '') :
      !bindings.SUPPORT_USER), 'Přístup Google neodpovídá nastavené pokladně.');
  return values;
}

export function validateKit(data, stage) {
  try {
    ensure(data.stage === stage && data.site.team && data.operator, invalid);
    const config = settings(stage, initialValues(data, { ACCESS_AUD: '0'.repeat(64) }));
    siteSettings(data.site);
    ownerSettings({ host: data.site.host, operator: data.operator });
    return config;
  } catch { throw new SetupError(invalid); }
}

// The name of this encrypted binding lets the owner verify continuity
// without asking Wrangler to read back any secret values.
export const marker = data => 'SALON_ID_' + validateKit(data, data.stage).scope.slice(0, 32).toUpperCase();

function derive(passphrase, salt) {
  ensure(typeof passphrase === 'string' && passphrase.length >= 16, 'Zvolte dlouhé heslo alespoň o 16 znacích.');
  return scryptSync(passphrase, salt, 32, { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 });
}
export function lockKit(data, passphrase) {
  validateKit(data, data.stage);
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = derive(passphrase, salt);
  try {
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(format));
    const body = Buffer.concat([cipher.update(JSON.stringify(data), 'utf8'), cipher.final()]);
    return format + '\n' + Buffer.concat([salt, iv, cipher.getAuthTag(), body]).toString('base64') + '\n';
  } finally { key.fill(0); }
}

export function unlockKit(input, passphrase, stage) {
  let key;
  try {
    const [head, body, rest, extra] = input.split('\n');
    ensure(head === format && rest === '' && extra === undefined && body.length <= 32000, invalid);
    const bytes = Buffer.from(body, 'base64');
    ensure(bytes.length > 44 && bytes.toString('base64') === body, invalid);
    key = derive(passphrase, bytes.subarray(0, 16));
    const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(16, 28));
    cipher.setAAD(Buffer.from(format));
    cipher.setAuthTag(bytes.subarray(28, 44));
    const data = JSON.parse(Buffer.concat([cipher.update(bytes.subarray(44)), cipher.final()]).toString('utf8'));
    validateKit(data, stage);
    return data;
  } catch { throw new SetupError(invalid); }
  finally { key?.fill(0); }
}

export async function privateFile(path, maxSize, restricted = false) {
  ensure(isAbsolute(path), 'Zadejte celou cestu k souboru.');
  let handle;
  try {
    handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const info = await handle.stat();
    ensure(info.isFile() && info.uid === process.getuid() && info.size > 0 && info.size <= maxSize &&
      (!restricted || !(info.mode & 0o077)), invalid);
    return await handle.readFile();
  } catch { throw new SetupError('Zkontrolujte cestu, velikost souboru a přístupová práva.'); }
  finally { await handle?.close(); }
}

export async function saveKit(data, passphrase, previous = null, path = ownerPath(data.stage)) {
  const encrypted = lockKit(data, passphrase);
  const directory = dirname(path);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const info = await lstat(directory);
  ensure(info.uid === process.getuid() && info.isDirectory() && !(info.mode & 0o022), invalid);
  // Publish only a complete, verified file. The first save must never
  // replace an existing owner's file, even if it appeared during setup.
  const next = path + '.' + randomBytes(8).toString('hex') + '.new';
  const handle = await open(next, 'wx', 0o600);
  let renamed = false;
  try {
    try { await handle.writeFile(encrypted); await handle.sync(); } finally { await handle.close(); }
    ensure((await privateFile(next, 32768, true)).toString() === encrypted, invalid);
    if (previous === null) {
      await link(next, path);
    } else {
      ensure((await privateFile(path, 32768, true)).toString() === previous, 'Nastavení se mezitím změnilo. Nic nepřepisuji.');
      await rename(next, path);
      renamed = true;
    }
  } finally { if (!renamed) await unlink(next); }
  const folder = await open(directory, 'r');
  try { await folder.sync(); } finally { await folder.close(); }
  return encrypted;
}
