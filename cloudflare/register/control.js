import { SetupError } from '../access.js';
import { hostingAccount, checkLogin } from '../trial.js';
import { siteSettings } from '../site.js';
import { registerDeployment } from '../worker-settings.js';
import { settings, settingNames, targets, validSize } from '../../register/settings.js';
import { validPeriod } from '../../register/period.js';
import { initialValues, marker, validateKit } from './kit.js';
import { fromOwner } from './certificate.js';

const ensure = (ok, text) => { if (!ok) throw new SetupError(text); };
const mismatch = 'Jiná pokladna nebo neúplné nastavení. Nejdříve ověřte nasazení a zálohu.';
const cancelled = 'Zastaveno před změnou.';
export function checkConfig(stage, config) {
  const target = targets[stage];
  ensure(target && config.name === target.worker && config.main === './worker.js' &&
    config.compatibility_date === '2026-12-01' &&
    JSON.stringify(config.compatibility_flags) === '["nodejs_compat","nodejs_compat_do_not_populate_process_env"]' &&
    config.workers_dev === false && config.preview_urls === false && config.observability?.enabled === false &&
    config.assets?.run_worker_first === true && config.assets.binding === 'ASSETS' && config.assets.html_handling === 'none' &&
    config.assets.directory === '../dist/' + stage + '/assets' &&
    Object.keys(config.define).length === 1 && config.define.SALON_RELEASE === JSON.stringify(stage) &&
    JSON.stringify(config.durable_objects) === '{"bindings":[{"name":"REGISTER_DB","class_name":"SalonRegister"}]}' &&
    JSON.stringify(config.migrations) === '[{"tag":"register-v1","new_sqlite_classes":["SalonRegister"]}]' &&
    Object.keys(config).every(field => ['$schema', 'name', 'main', 'compatibility_date', 'compatibility_flags',
      'workers_dev', 'preview_urls', 'observability', 'assets', 'durable_objects', 'migrations', 'define'].includes(field)),
  'Ověřte soubor nastavení před nasazením pokladny.');
}

// The provider lists binding names without exposing secret values. Keep a
// monotonic record of completed phone replacements in the same bulk write.
// The identity marker remains stable so an older kit can still pause a site.
const phoneMarker = generation => 'SALON_PHONE_' + generation;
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

function releasePlan(data) {
  const { stage } = data;
  return { ...targets[stage], name: stage === 'live' ? 'Salon · Pokladna' : 'Salon · Zkouška s úřadem',
    async install(account, bindings, secrets) {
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

export async function operate(action, data, { token, ask, info, save, request = fetch,
  deploy = registerDeployment(data.stage, token), getCertificate = fromOwner, now = Date.now }) {
  const { stage } = data;
  validateKit(data, stage);
  ensure(['install', 'status', 'enable', 'pause', 'replace'].includes(action), cancelled);
  const unfinished = 'Výměna telefonu není potvrzená. Dokončete ji příkazem replace se stejným souborem nastavení.';
  if (data.replacing) {
    ensure(['status', 'pause', 'replace'].includes(action), unfinished);
    info(unfinished);
  }
  const site = siteSettings(data.site);
  const inspect = hostingAccount(site, data.operator, token, request, releasePlan(data));
  const destination = await inspect();
  if (action === 'install') {
    ensure(data.generation === 1, mismatch);
    ensure(!destination.connected, 'Pokladna už má adresu. Ověřte ji příkazem status.');
    info('Vytvořím oddělenou pokladnu s přihlášením přes Google. Odesílání zůstane vypnuté.');
    await permission(ask, 'INSTALOVAT');
    await destination.connect(deploy, null, info);
    info('Po aktivaci adresy spusťte status. Na telefonu zkontrolujte ceník, účtenku a účet.');
    return;
  }
  ensure(destination.connected, mismatch);
  const { account, bindings } = destination;
  const pauseOnly = action === 'pause';
  await verifyBinding(data, account, deploy.secrets, pauseOnly);
  async function change(values, expected = data) {
    // Recheck identity, scope, audience and settings after interactive prompts.
    const current = await inspect();
    ensure(current.connected && current.account === account &&
      current.bindings.ACCESS_AUD === bindings.ACCESS_AUD && Object.values(values).every(validSize), mismatch);
    await verifyBinding(data, account, deploy.secrets, pauseOnly);
    await deploy.secrets(account, values);
    await verifyBinding(expected, account, deploy.secrets, pauseOnly);
  }
  if (action === 'pause' || action === 'replace') {
    info('Odesílání se pozastaví. Existující účtenky zůstanou v evidenci.');
    const pause = { SALON_GATE: 'closed', SIGNING_KEY: 'unconfigured', CERTIFICATE: 'unconfigured' };
    if (action === 'replace') {
      info('Nejdřív dořešte neodeslané prodeje. Odpojte ztracený telefon v účtech Google i Access.');
      await permission(ask, 'NOVY TELEFON');
      // Remember the intent first. If the reply is lost on either side of
      // the remote write, repeating the command uses the same generation.
      const { replacing, ...original } = data;
      const next = { ...original, generation: data.generation + 1 };
      validateKit(next, stage);
      if (!replacing) await save({ ...original, replacing: true });
      pause.PHONE_GENERATION = String(next.generation);
      pause[phoneMarker(next.generation)] = 'replaced';
      await change(pause, next);
      await save(next);
    } else {
      await permission(ask, 'POZASTAVIT');
      await change(pause);
    }
    info('Ověřte na telefonu pozastavení. Obnovte chráněnou kopii nastavení.');
    return;
  }
  await checkLogin(site, request);
  if (action === 'status') {
    info('Souhlasí Google, doména i názvy nastavení. Stav odesílání ověřte na spárovaném telefonu.');
    return;
  }

  ensure(validPeriod(stage, now()), 'Mimo období této pokladny. Zkontrolujte verzi a čas v Praze.');
  info('Připravte samostatný pokladní certifikát. Před pokračováním musí vlastnice souhlasit.');
  const { values, channel } = await getCertificate(data, bindings, ask);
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
  info('Do šifrovaných nastavení Workeru se nyní uloží samostatný klíč. Starší čekající záznamy se mohou odeslat.');
  info(stage === 'live' ? 'Po zapnutí půjde o skutečnou evidenci. Každý prodej zadejte jen jednou.' :
    'Zkouška používá skutečný účet u úřadu. Zapisujte pouze zkušební prodeje do konce prosince.');
  await permission(ask, stage === 'live' ? 'SPUSTIT EET' : 'SPUSTIT ZKOUSKU');
  ensure(validPeriod(stage, now()) && channel.usable(), cancelled);
  await channel.ready();
  await change(values);
  info('Ověřte stav v telefonu po novém otevření. Potvrzení tržby zkontrolujte i v DIS+.');
}
