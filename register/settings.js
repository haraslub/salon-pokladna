import { createHash, createHmac } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { required } from '../reporting/soap.js';
import { accounts } from '../cloudflare/accounts.js';
import { receivingAccount } from '../payments/qr.js';
import { validRegister } from './period.js';
import { validCatalogue } from './records.js';

// A Worker gets a literal release stage from its dedicated build. Nothing
// supplied by a browser selects a taxpayer, unit, register, key or destination.
export const targets = {
  rehearsal: { worker: 'salon-eet-rehearsal', signer: 'salon-sign-rehearsal', prefix: 'zkouska-salon.' },
  live: { worker: 'salon-eet-live', signer: 'salon-sign-live', prefix: 'pokladna-salon.' }
};
export const settingNames = ['SALON_HOST', 'ACCESS_TEAM', 'ACCESS_AUD', 'ACCESS_USERS',
  'REGISTER', 'PRICES', 'RECOVERY_KEY', 'PHONE_GENERATION', 'SALON_GATE', 'SIGNER_REF'];
export const validSize = value => typeof value === 'string' && value.length > 0 && Buffer.byteLength(value) <= 5000;
export const validEic = value => typeof value === 'string' && /^CZ\d{8,10}$/.test(value);
export const validUnit = value => typeof value === 'string' && /^[1-9]\d{0,8}$/.test(value);

export function sellerInfo(seller) {
  const clean = value => typeof value === 'string' && value === value.trim() && value.length >= 2 &&
    value.length <= 160 && !/[\p{C}<>]/u.test(value);
  return seller && Object.keys(seller).length === 3 && clean(seller.name) && clean(seller.address) &&
    typeof seller.ico === 'string' && /^\d{8}$/.test(seller.ico);
}

// Ties the deliberate release step to the approved set of settings.
// This is an interlock against configuration mistakes, not an access token.
export function activation(env) {
  const values = settingNames.filter(name => name !== 'SALON_GATE').map(name => env[name]);
  required(values.every(validSize));
  return 'open-' + createHash('sha256').update(JSON.stringify(values)).digest('hex');
}

export function settings(stage, env) {
  const target = targets[stage];
  required(target && settingNames.every(name => validSize(env[name])) &&
    env.SIGNING_KEY == null && env.CERTIFICATE == null && env.VAULT_KEY == null &&
    (env.SIGNER_REF === 'unconfigured' || /^[a-f0-9]{64}$/.test(env.SIGNER_REF)) &&
    env.SALON_HOST.startsWith(target.prefix) && /^[a-z0-9.-]+$/.test(env.SALON_HOST) &&
    /^[a-z0-9-]+$/.test(env.ACCESS_TEAM) && /^[a-f0-9]{64}$/.test(env.ACCESS_AUD) &&
    !env.SUPPORT_USER && accounts(env.ACCESS_USERS)?.operator &&
    /^[1-9]\d{0,8}$/.test(env.PHONE_GENERATION) && /^[a-f0-9]{64}$/.test(env.RECOVERY_KEY));
  const { eic, unit, register, seller, iban, stage: configured, administrator = '' } = JSON.parse(env.REGISTER);
  // The optional administrator is covered by the activation gate, but never
  // changes the journal identity or becomes a second cashier.
  required(typeof administrator === 'string' && (!administrator ||
    accounts(env.ACCESS_USERS + ',' + administrator, administrator)?.helper === administrator));
  required(stage === configured && validRegister(stage, register) && sellerInfo(seller) &&
    validUnit(unit) && validEic(eic) && (iban === null || (iban && receivingAccount(iban)?.iban === iban)));
  const prices = JSON.parse(env.PRICES);
  required(validCatalogue(prices));
  const recoveryKey = Buffer.from(env.RECOVERY_KEY, 'hex');
  const scope = createHmac('sha256', recoveryKey)
    .update(JSON.stringify([stage, eic, unit, register, seller.ico, env.SALON_HOST, env.ACCESS_USERS])).digest('hex');
  return { stage, eic, unit, register, seller, iban, prices, scope, recoveryKey, administrator,
    generation: Number(env.PHONE_GENERATION), reference: env.SIGNER_REF,
    armed: env.SIGNER_REF !== 'unconfigured' && env.SALON_GATE === activation(env) };
}
