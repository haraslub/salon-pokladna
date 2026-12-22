// No outbound fallback. Only generated certificates are trusted by the
// disposable test process. No fixture bits or test switch enter a release.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash, createPrivateKey, randomUUID, X509Certificate } from 'node:crypto';
import { DOMParser } from '@xmldom/xmldom';
import { SignedXml } from 'xml-crypto';
import { NS, signBody } from '../../reporting/soap.js';
import { authorities } from '../../register/pins.js';

export const endpoint = 'https://trzbyeet.gov.cz/eet/services/EETServiceSOAP/v4';
const file = fileURLToPath(new URL('authority.py', import.meta.url));
export function synthetic(at = Date.now(), { renewal = false } = {}) {
  const args = ['-I', file, String(at), ...(renewal ? ['renewal'] : [])];
  const result = spawnSync('python3', args, { encoding: 'utf8' });
  if (result.error || result.status !== 0) throw new Error('Cannot create disposable test authorities with python3-cryptography');
  return JSON.parse(result.stdout);
}
export const decode = value => Buffer.from(value, 'base64');
const cert = value => new X509Certificate(decode(value));
const key = value => createPrivateKey({ key: decode(value), type: 'pkcs8', format: 'der' });
export const config = {
  stage: 'rehearsal', register: 'ZK-0123456789AB', eic: 'CZ00000000', unit: '452'
};
export function material(data, leaf = 'cash') {
  return { ...Object.fromEntries(Object.keys(authorities).map(k => [k, data[k]])),
    cert: data[leaf], key: data[leaf + 'Key'] };
}
export function localPins(data) {
  return Object.fromEntries(Object.entries(authorities).map(([name, entry]) =>
    [name, { ...entry, hash: createHash('sha256').update(decode(data[name])).digest('hex') }]));
}

export function outgoing(body, data) {
  const xml = new DOMParser().parseFromString(body, 'text/xml');
  const signature = xml.getElementsByTagNameNS(NS.ds, 'Signature')[0];
  const certificate = xml.getElementsByTagNameNS(NS.sec, 'BinarySecurityToken')[0];
  assert.ok([data.cash, data.renewed].includes(certificate.textContent));
  const verifier = new SignedXml({ publicCert: cert(certificate.textContent).toString(),
    idMode: 'wssecurity', getCertFromKeyInfo: () => null });
  verifier.loadSignature(signature);
  assert.ok(verifier.checkSignature(body));
  const [trusted] = verifier.getSignedReferences();
  const part = new DOMParser().parseFromString(trusted, 'text/xml');
  const fields = name => Object.fromEntries(Array.from(part.getElementsByTagNameNS(NS.eet, name)[0].attributes)
    .map(attr => [attr.name, attr.value]));
  return { header: fields('Hlavicka'), sale: fields('Data') };
}

export function responseFor(data, header, options = {}) {
  const { id = header.uuid_zpravy, leaf = 'reply', code, warnings = [],
    pok = randomUUID() + '-01', test = '', unsigned = false } = options;
  const error = code !== undefined;
  const result = error ? '<e:Chyba kod="' + code + '"' + test + '/>' :
    '<e:Potvrzeni pok="' + pok + '"' + test + '/>';
  const content = '<e:Odpoved xmlns:e="' + NS.eet + '"><e:Hlavicka uuid_zpravy="' + id + '" ' +
    (error ? 'dat_odmit' : 'dat_prij') + '="' + header.dat_odesl + '"/>' + result +
    warnings.map(n => '<e:Varovani kod_varov="' + n + '"/>').join('') + '</e:Odpoved>';
  if (error || unsigned) return '<s:Envelope xmlns:s="' + NS.soap + '"><s:Header/><s:Body>' + content +
    '</s:Body></s:Envelope>';
  return signBody(content, cert(data[leaf]), key(data[leaf + 'Key']));
}

export function simulator(data) {
  const requests = [];
  const signers = [];
  const lists = {};
  const plans = [];
  const results = new Map();
  async function fetch(url, options = {}) {
    for (const [name, item] of Object.entries(authorities)) {
      if (url === item.list) return new Response(decode(lists[name] ?? data[name + 'List']));
      if (url === item.url) return new Response(decode(data[name]));
    }
    assert.equal(url, endpoint);
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'manual');
    const { header, sale } = outgoing(options.body, data);
    signers.push(options.body.includes(data.renewed) ? 'renewed' : 'original');
    requests.push({ header, sale });
    const check = header.overeni === 'true';
    const plan = plans.shift() ?? {};
    const identifier = JSON.stringify(sale);
    if (!check && !plan.code && !results.has(identifier)) results.set(identifier, randomUUID() + '-01');
    if (plan.lost) throw new Error('Simulated loss');
    if (plan.hold) await plan.hold;
    const body = responseFor(data, header, { ...(check ? { code: 0 } : { pok: results.get(identifier) }), ...plan });
    return new Response(plan.alter ? plan.alter(body) : body, { status: 200,
      headers: { 'content-type': 'text/xml', 'x-global-transaction-id': 'local-only' } });
  }
  return { fetch, requests, signers, lists, plans, results };
}
