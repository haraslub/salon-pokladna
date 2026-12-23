import { management, SetupError } from '../access.js';
import { activeZone, hostingAccount, checkLogin, targetsWorker } from '../trial.js';
import { siteSettings } from '../site.js';
import { registerDeployment } from '../worker-settings.js';
import { activation, settings, settingNames, targets, validSize } from '../../register/settings.js';
import { closedSigner, signerNames, signerValues } from '../../register/signing.js';
import { alertDestination } from '../../register/alerts.js';
import { checkAdministrators, checkServices } from './safeguards.js';
export { checkConfig } from './safeguards.js';
import { validPeriod } from '../../register/period.js';
import { initialValues, marker, requireCustody, validateKit } from './kit.js';
import { fromOwner } from './certificate.js';

const ensure = (ok, text) => { if (!ok) throw new SetupError(text); };
const mismatch = 'Jiná pokladna nebo neúplné nastavení. Nejdříve ověřte nasazení a zálohu.';
const cancelled = 'Zastaveno před změnou.';
// The provider lists binding names without exposing secret values. Keep a
// monotonic record of completed phone replacements in the same bulk write.
// The identity marker remains stable so an older kit can still pause a site.
const phoneMarker = generation => 'SALON_PHONE_' + generation;
const closedRegister = { SALON_GATE: 'closed', SIGNER_REF: 'unconfigured' };
function checkWrite(values, names) {
  ensure(Object.keys(values).length === names.length && names.every(name => validSize(values[name])), mismatch);
}

async function verifyBinding(data, account, secrets, pause = false) {
  const names = await secrets(account);
  const expected = [...settingNames, marker(data)];
  const phones = new Set(names.filter(name => /^SALON_PHONE_[1-9]\d{0,8}$/.test(name)));
  ensure(names.length === expected.length + phones.size && expected.every(name => names.includes(name)), mismatch);
  if (pause) return;
  const generation = phones.size;
  const outdated = 'Nesouhlasí verze telefonu. Použijte poslední soubor správce a ověřte výměnu.';
  ensure(generation === data.generation || (data.replacing && generation === data.generation + 1), outdated);
  for (let i = 1; i <= generation; i++) ensure(phones.has(phoneMarker(i)), outdated);
}

async function verifySigner(data, account, secrets) {
  const names = await secrets(account);
  const expected = [...signerNames, marker(data)];
  ensure(names.length === expected.length && expected.every(name => names.includes(name)), mismatch);
}

function releasePlan(data) {
  const { stage } = data;
  return { ...targets[stage], administrator: data.register.administrator,
    name: stage === 'live' ? 'Salon · Pokladna' : 'Salon · Zkouška s úřadem',
    async guard(api, account, connected) {
      await checkAdministrators(api, account);
      if (connected) await checkServices(api, account, stage);
    },
    async install(account, bindings, secrets, signerSecrets) {
      ensure(!(await signerSecrets(account)).length, mismatch);
      await signerSecrets(account, { ...closedSigner(), [marker(data)]: 'installed' });
      await verifySigner(data, account, signerSecrets);
      const values = initialValues(data, bindings);
      ensure(!settings(stage, values).armed, mismatch);
      await secrets(account, { ...values, [marker(data)]: 'installed', [phoneMarker(1)]: 'installed' });
      await verifyBinding(data, account, secrets);
    }
  };
}

export async function permission(ask, phrase) {
  ensure(await ask('Pro potvrzení napište ' + phrase) === phrase, cancelled);
}

async function closeSigner(data, account, deploy) {
  try {
    await verifySigner(data, account, deploy.signerSecrets);
    await deploy.signerSecrets(account, closedSigner());
    await verifySigner(data, account, deploy.signerSecrets);
  } catch {
    throw new SetupError('Pokladně byl odeslán pokyn k pozastavení. Stav podpisové služby není ověřený. Zkontrolujte oba Workery.');
  }
}

// An emergency stop verifies the exact target and the owner's installation
// marker. It cannot change a phone, enable a service or repair broken Access.
async function emergencyStop(data, { api, site, deploy, ask, info }) {
  const target = async () => {
    const zone = await activeZone(api, site.host.slice(site.host.indexOf('.') + 1));
    const account = zone.account.id;
    const domains = await api.list('accounts/' + account + '/workers/domains', 50);
    const matches = domains.filter(domain => domain.hostname === site.host);
    ensure(matches.length === 1 && matches[0].zone_id === zone.id &&
      targetsWorker(matches[0], targets[data.stage].worker), mismatch);
    await verifyBinding(data, account, deploy.secrets, true);
    return account;
  };
  const account = await target();
  info('Odesílání se pozastaví. Existující účtenky zůstanou v evidenci.');
  await permission(ask, 'POZASTAVIT');
  ensure(await target() === account, mismatch);
  await deploy.secrets(account, closedRegister);
  await verifyBinding(data, account, deploy.secrets, true);
  await closeSigner(data, account, deploy);
  info('Ověřte na telefonu pozastavení. Před opětovným zapnutím spusťte kontrolu status.');
}

export async function operate(action, data, { token, ask, info, save, request = fetch,
  deploy = registerDeployment(data.stage, token), getCertificate = fromOwner, now = Date.now,
  preferences = async () => ({}) }) {
  const { stage } = data;
  validateKit(data, stage);
  ensure(['install', 'status', 'enable', 'pause', 'replace'].includes(action), cancelled);
  const unfinished = 'Výměna telefonu není potvrzená. Dokončete ji příkazem replace se stejným souborem nastavení.';
  if (data.replacing) {
    ensure(['status', 'pause', 'replace'].includes(action), unfinished);
    info(unfinished);
  }
  const site = siteSettings(data.site);
  const api = management(token, request);
  if (action === 'pause') return emergencyStop(data, { api, site, deploy, ask, info });
  const release = releasePlan(data);
  const inspect = hostingAccount(site, data.operator, token, request, release);
  if (['enable', 'install'].includes(action)) requireCustody(data);
  const destination = await inspect();
  if (action === 'install') {
    ensure(data.generation === 1, mismatch);
    ensure(!destination.connected, 'Pokladna už má adresu. Ověřte ji příkazem status.');
    info('Vytvořím oddělenou pokladnu s přihlášením přes Google. Odesílání zůstane vypnuté.');
    await release.guard(api, destination.account, false);
    await permission(ask, 'INSTALOVAT');
    await destination.connect(deploy, null, info);
    info('Po aktivaci adresy spusťte status. Na telefonu zkontrolujte ceník, účtenku a účet.');
    return;
  }
  ensure(destination.connected, mismatch);
  const { account, bindings } = destination;
  await verifyBinding(data, account, deploy.secrets);
  async function recheck() {
    // Recheck identity, scope, audience and settings after interactive prompts.
    const current = await inspect();
    ensure(current.connected && current.account === account &&
      current.bindings.ACCESS_AUD === bindings.ACCESS_AUD, mismatch);
    await verifyBinding(data, account, deploy.secrets);
  }
  async function replace(values, expected) {
    checkWrite(values, [...Object.keys(closedRegister), 'PHONE_GENERATION', phoneMarker(expected.generation)]);
    await recheck();
    await deploy.secrets(account, values);
    await verifyBinding(expected, account, deploy.secrets);
    await closeSigner(data, account, deploy);
  }
  if (action === 'replace') return replacePhone(data, { ask, info, save, change: replace });
  await checkLogin(site, request);
  await release.guard(api, account, true);
  await verifySigner(data, account, deploy.signerSecrets);
  if (action === 'status') {
    info('Souhlasí Google, správce s dvoufázovým ověřením, doména a oddělení podpisové služby. Stav odesílání ověřte na spárovaném telefonu.');
    return;
  }

  const { values, keys, channel } = await prepareActivation(data, bindings,
    { ask, info, getCertificate, now, preferences });
  async function readyToWrite() {
    await recheck();
    await release.guard(api, account, true);
    await verifySigner(data, account, deploy.signerSecrets);
    ensure(validPeriod(stage, now()) && channel.usable(), cancelled);
  }
  await readyToWrite();
  // Neither write is atomic with the other. A lost reply can also mean
  // that the remote version changed. Never claim that nothing happened.
  try {
    await deploy.signerSecrets(account, keys);
    await readyToWrite();
    await deploy.secrets(account, values);
    await verifyBinding(data, account, deploy.secrets);
  } catch {
    throw new SetupError('Zapnutí nelze potvrdit. Zkontrolujte oba Workery. Při nejistotě spusťte pause. Prodeje nezadávejte znovu.');
  }
  info('Ověřte stav v telefonu po novém otevření. Potvrzení tržby zkontrolujte i v DIS+.');
}

async function replacePhone(data, { ask, info, save, change }) {
  const { stage } = data;
  info('Odesílání se pozastaví. Existující účtenky zůstanou v evidenci.');
  info('Nejdřív dořešte neodeslané prodeje. Odpojte ztracený telefon v účtech Google i Access.');
  await permission(ask, 'NOVY TELEFON');
  // Remember the intent first. If the reply is lost on either side of
  // the remote write, repeating the command uses the same generation.
  const { replacing, ...original } = data;
  const next = { ...original, generation: data.generation + 1 };
  validateKit(next, stage);
  if (!replacing) await save({ ...original, replacing: true });
  await change({ ...closedRegister, PHONE_GENERATION: String(next.generation),
    [phoneMarker(next.generation)]: 'replaced' }, next);
  await save(next);
  info('Ověřte na telefonu pozastavení. Obnovte chráněnou kopii nastavení.');
}

// Collect consent and validate the certificate before updating either Worker.
async function prepareActivation(data, bindings, { ask, info, getCertificate, now, preferences }) {
  const { stage } = data;
  ensure(validPeriod(stage, now()), 'Mimo období této pokladny. Zkontrolujte verzi a čas v Praze.');
  info('Připravte samostatný pokladní certifikát. Před pokračováním musí vlastnice souhlasit.');
  const { values, signer, channel } = await getCertificate(data, bindings, ask);
  checkWrite(values, settingNames);
  const config = settings(stage, values);
  ensure(config.armed && config.scope === validateKit(data, stage).scope &&
    config.generation === data.generation && channel.usable(), mismatch);
  info('Certifikát a seznamy zneplatnění jsou ověřené. Následuje pouze ověření formátu u Finanční správy.');
  info('Zpráva na 1 Kč má příznak overeni=true. Není prodejem.');
  await permission(ask, 'OVERIT FORMAT');
  try {
    ensure(await channel.checkFormat(), mismatch);
  } catch { throw new SetupError('Úřad nepotvrdil bezchybný formát. Pokladnu nezapínám.'); }
  info('Potvrzeno. Zkontrolovali jste přihlášení, ceny, účtenku, QR účet, zálohu a dosud nevyřízené prodeje?');
  const options = await preferences(stage, ask, info);
  ensure(options.alert === undefined || options.alert === 'off' || alertDestination(options.alert), cancelled);
  ensure(options.automatic === undefined || options.automatic === false ||
    (options.automatic === true && stage === 'live'), cancelled);
  const keys = signerValues(config, data.custody, signer, options);
  values.SIGNER_REF = keys.SIGNER_GATE;
  values.SALON_GATE = activation(values);
  checkWrite(values, settingNames);
  checkWrite(keys, signerNames);
  info('Klíč bude dostupný jen soukromé podpisové službě. Starší čekající záznamy se mohou odeslat.');
  info(stage === 'live' ? 'Po zapnutí půjde o skutečnou evidenci. Každý prodej zadejte jen jednou.' :
    'Zkouška používá skutečný účet u úřadu. Zapisujte pouze zkušební prodeje do konce prosince.');
  await permission(ask, stage === 'live' ? 'SPUSTIT EET' : 'SPUSTIT ZKOUSKU');
  ensure(validPeriod(stage, now()) && channel.usable(), cancelled);
  await channel.ready();
  return { values, keys, channel };
}
