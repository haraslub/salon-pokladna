// Owner-side checks. Never grant the register or signer a management token.
import { SetupError } from '../access.js';
import { targets, settingNames } from '../../register/settings.js';
import { signerNames } from '../../register/signing.js';

const ensure = (ok, text) => { if (!ok) throw new SetupError(text); };
const unsafe = 'Nesouhlasí zabezpečení oddělené podpisové služby. Zkontrolujte nasazení.';
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const expectedFlags = ['nodejs_compat', 'nodejs_compat_do_not_populate_process_env'];
const flagsMatch = values => Array.isArray(values) && values.length === expectedFlags.length &&
  expectedFlags.every(flag => values.includes(flag));

export function checkConfig(stage, config, privateService = false) {
  const target = targets[stage];
  const base = ['$schema', 'name', 'main', 'compatibility_date', 'compatibility_flags',
    'workers_dev', 'preview_urls', 'observability', 'durable_objects', 'migrations', 'define'];
  ensure(target && flagsMatch(config.compatibility_flags) &&
    config.workers_dev === false && config.preview_urls === false && same(config.observability, { enabled: false }) &&
    same(config.define, { SALON_RELEASE: JSON.stringify(stage) }), unsafe);
  if (privateService) {
    ensure(config.name === target.signer && config.main === './signer.js' &&
      config.compatibility_date === '2026-12-22' && Object.keys(config).every(field => base.includes(field)) &&
      same(config.durable_objects, { bindings: [{ name: 'KEYSTORE', class_name: 'SigningOffice' }] }) &&
      same(config.migrations, [{ tag: 'signer-v1', new_sqlite_classes: ['SigningOffice'] }]), unsafe);
    return;
  }
  ensure(config.name === target.worker && config.main === './worker.js' && config.compatibility_date === '2026-12-01' &&
    same(config.assets, { directory: '../dist/' + stage + '/assets', binding: 'ASSETS',
      run_worker_first: true, html_handling: 'none' }) &&
    same(config.services, [{ binding: 'FISCAL', service: target.signer, entrypoint: 'FiscalService' }]) &&
    same(config.durable_objects, { bindings: [{ name: 'REGISTER_DB', class_name: 'SalonRegister' }] }) &&
    same(config.migrations, [{ tag: 'register-v1', new_sqlite_classes: ['SalonRegister'] }]) &&
    Object.keys(config).every(field => [...base, 'assets', 'services'].includes(field)), unsafe);
}

export async function checkAdministrators(api, account) {
  const path = 'accounts/' + account;
  const details = await api.read(path);
  ensure(details.id === account && details.settings?.enforce_twofactor === true,
    'V účtu Cloudflare zapněte povinné dvoufázové ověření. Bez kontroly nelze pokračovat.');
  const members = await api.list(path + '/members', 50);
  // This owner tool is for the single-administrator installation only.
  const [admin] = members;
  ensure(members.length === 1 && admin.status === 'accepted' && admin.user?.two_factor_authentication_enabled === true &&
    admin.roles?.some(role => role.name === 'Super Administrator - All Privileges'),
    'Ověřte jediného správce Cloudflare a jeho dvoufázové přihlášení.');
}

export async function checkServices(api, account, stage) {
  const { worker, signer } = targets[stage];
  const prefix = 'accounts/' + account + '/workers/';
  const preview = await api.read(prefix + 'scripts/' + signer + '/subdomain');
  ensure(preview?.enabled === false && preview.previews_enabled === false, unsafe);
  ensure(!(await api.list(prefix + 'domains', 50)).some(d => d.service === signer), unsafe);
  const inspect = async name => {
    const config = await api.read(prefix + 'scripts/' + name + '/settings');
    ensure(config.logpush === false && Array.isArray(config.tail_consumers) && !config.tail_consumers.length &&
      config.observability?.enabled !== true && flagsMatch(config.compatibility_flags), unsafe);
    return config.bindings;
  };
  const web = await inspect(worker);
  const back = await inspect(signer);
  ensure(Array.isArray(web) && Array.isArray(back), unsafe);
  const destinations = web.filter(item => item.type === 'service');
  const [service] = destinations;
  ensure(destinations.length === 1 && service.name === 'FISCAL' && service.service === signer &&
    service.entrypoint === 'FiscalService' && (!service.environment || service.environment === 'production'), unsafe);
  // Secret names also get an exact check via Wrangler. Do not copy any
  // values from the API into diagnostic output.
  for (const [bindings, name, type, allowed] of [[web, 'REGISTER_DB', 'SalonRegister', settingNames],
    [back, 'KEYSTORE', 'SigningOffice', signerNames]]) {
    ensure(bindings.filter(b => b.type === 'durable_object_namespace' && b.name === name &&
      b.class_name === type).length === 1 && new Set(bindings.map(b => b.name)).size === bindings.length, unsafe);
    for (const b of bindings) {
      if (b.type === 'secret_text') {
        ensure(allowed.includes(b.name) || /^SALON_ID_[A-F0-9]{32}$/.test(b.name) ||
          (bindings === web && /^SALON_PHONE_[1-9]\d*$/.test(b.name)), unsafe);
      } else {
        ensure((b.type === 'durable_object_namespace' && b.name === name && !b.script_name) ||
          (bindings === web && (b === service || (b.type === 'assets' && b.name === 'ASSETS'))), unsafe);
      }
    }
  }
}
