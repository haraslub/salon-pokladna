// Only the private signer and the offline owner tool use these bindings.
// A public reference pairs two releases. It cannot decrypt a certificate.
import { createHash, randomBytes } from 'node:crypto';
import { required } from '../reporting/soap.js';
import { validRegister } from './period.js';
import { validSize } from './settings.js';
import { alertDestination } from './alerts.js';

const materialNames = ['SIGNING_KEY', 'CERTIFICATE', 'CASH_ROOT', 'CASH_ISSUER', 'REPLY_ROOT', 'REPLY_ISSUER'];
export const signerNames = [...materialNames, 'OWNER_SCOPE', 'VAULT_KEY', 'RENEWAL', 'ALERT_URL', 'SIGNER_GATE'];
export const closedSigner = () => Object.fromEntries(signerNames.map(k => [k, 'unconfigured']));

export function material(env) {
  return { cert: env.CERTIFICATE, key: env.SIGNING_KEY,
    cashRoot: env.CASH_ROOT, cashIssuer: env.CASH_ISSUER,
    replyRoot: env.REPLY_ROOT, replyIssuer: env.REPLY_ISSUER };
}

function gate(values) {
  const parts = signerNames.filter(k => k !== 'SIGNER_GATE').map(k => values[k]);
  required(parts.every(validSize));
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

export function signerSettings(stage, env) {
  required(env.SIGNER_GATE === gate(env) && /^[a-f0-9]{64}$/.test(env.VAULT_KEY));
  const owner = JSON.parse(env.OWNER_SCOPE);
  required(owner.stage === stage && validRegister(stage, owner.register) &&
    /^CZ\d{8,10}$/.test(owner.eic) && /^[1-9]\d{0,8}$/.test(owner.unit) &&
    /^[a-f0-9]{64}$/.test(owner.scope) && /^[a-f0-9]{32}$/.test(owner.activation) &&
    ['manual', 'automatic'].includes(env.RENEWAL) &&
    (env.ALERT_URL === 'off' || alertDestination(env.ALERT_URL)) &&
    (env.RENEWAL !== 'automatic' || stage === 'live'));
  return { ...owner, reference: env.SIGNER_GATE, automatic: env.RENEWAL === 'automatic' };
}

export function signerValues(config, custody, credentials, { automatic = false, alert = 'off' } = {}) {
  const { stage, register, unit, eic, scope } = config;
  // Every enable, including one after a pause with the same certificate,
  // requires a fresh handshake from the matching public release.
  const activation = randomBytes(16).toString('hex');
  const values = { OWNER_SCOPE: JSON.stringify({ stage, register, unit, eic, scope, activation }),
    VAULT_KEY: custody, RENEWAL: automatic ? 'automatic' : 'manual', ALERT_URL: alert };
  for (const name of materialNames) values[name] = credentials[name];
  values.SIGNER_GATE = gate(values);
  signerSettings(stage, values);
  return values;
}
