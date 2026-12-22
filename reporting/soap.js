import { SignedXml } from 'xml-crypto';
import { createPublicKey, X509Certificate } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { MAX_RECEIPT } from '../app/money.js';

export const NS = {
  soap: 'http://schemas.xmlsoap.org/soap/envelope/',
  eet: 'http://fs.gov.cz/eet/schema/v4',
  sec: 'http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd',
  util: 'http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd',
  ds: 'http://www.w3.org/2000/09/xmldsig#'
};
const profile = 'http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-';
const type = profile + 'x509-token-profile-1.0#X509v3';
const encoding = profile + 'soap-message-security-1.0#Base64Binary';
export const c14n = 'http://www.w3.org/2001/10/xml-exc-c14n#';
export const rsa = 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256';
export const sha = 'http://www.w3.org/2001/04/xmlenc#sha256';
export const uuid4 = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const fixture = '7E:C8:06:E6:1E:00:A9:D9:85:1C:B9:07:3D:BB:A6:6D:A0:AE:06:04:A6:2D:62:CD:02:A9:3C:8E:DC:06:1C:05';

export function required(value) {
  if (!value) throw new Error('Invalid EET data');
  return value;
}

const localTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit',
  hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'longOffset'
});

export function stamp(ms) {
  required(Number.isSafeInteger(ms) && ms >= Date.UTC(2026, 6, 1) && ms < Date.UTC(2100, 0, 1));
  const t = Object.fromEntries(localTime.formatToParts(ms).map(({ type, value }) => [type, value]));
  required(/^GMT\+0[12]:00$/.test(t.timeZoneName));
  return t.year + '-' + t.month + '-' + t.day + 'T' + t.hour + ':' + t.minute + ':' + t.second + t.timeZoneName.slice(3);
}

export function amountText(cents) {
  required(Number.isSafeInteger(cents) && cents !== 0 && Math.abs(cents) <= MAX_RECEIPT);
  const number = Math.abs(cents);
  return (cents < 0 ? '-' : '') + Math.floor(number / 100) + '.' + String(number % 100).padStart(2, '0');
}

// No text, labels, payment method, account number or payer data cross this boundary.
// A retry preserves every Data attribute. Only Hlavicka changes per attempt.
export function saleXml(sale, attempt, eic) {
  required(/^PG-[0-9A-F]{12}$/.test(sale.register));
  return dataXml(sale, attempt, eic, '11');
}

export function dataXml({ register, sequence, at, cents }, { id, sent, first, check }, eic, unit) {
  required(/^CZ[0-9]{8,10}$/.test(eic) && /^[A-Z0-9-]{1,20}$/.test(register) &&
    /^[1-9][0-9]{0,8}$/.test(unit));
  required(Number.isSafeInteger(sequence) && sequence > 0 && typeof first === 'boolean' &&
    typeof check === 'boolean' && uuid4.test(id));
  return `<e:Trzba xmlns:e="${NS.eet}">` +
    `<e:Hlavicka uuid_zpravy="${id}" dat_odesl="${stamp(sent)}" prvni_zaslani="${first}" overeni="${check}"/>` +
    `<e:Data eic_popl="${eic}" id_jednotky="${unit}" id_pokl="${register}" porad_cis="${sequence}" ` +
    `dat_trzby="${stamp(at)}" celk_trzba="${amountText(cents)}"/></e:Trzba>`;
}

export function signedRequest(sale, attempt, credentials) {
  const { key } = credentials;
  const certificate = new X509Certificate(credentials.certificate.raw);
  // Compare public SPKI bytes. Workerd and Node expose different
  // checkPrivateKey behavior for the same PKCS#8 fixture.
  const spki = { type: 'spki', format: 'der' };
  const expected = Buffer.from(certificate.publicKey.export(spki));
  required(certificate.fingerprint256 === fixture && expected.equals(createPublicKey(key).export(spki)) &&
    Date.parse(certificate.validFrom) <= Date.now() && Date.parse(certificate.validTo) > Date.now());
  const eic = required(certificate.subject.match(/^CN=(CZ\d{8,10})$/m))[1];
  return signBody(saleXml(sale, attempt, eic), certificate, key);
}

export function signBody(data, certificate, key) {
  const xml = `<s:Envelope xmlns:s="${NS.soap}" xmlns:wsse="${NS.sec}" xmlns:wsu="${NS.util}">` +
    '<s:Header><wsse:Security s:mustUnderstand="1">' +
    `<wsse:BinarySecurityToken wsu:Id="cert" ValueType="${type}" EncodingType="${encoding}">` +
    certificate.raw.toString('base64') + '</wsse:BinarySecurityToken></wsse:Security></s:Header>' +
    '<s:Body wsu:Id="body">' + data + '</s:Body></s:Envelope>';
  const signer = new SignedXml({
    privateKey: key, idMode: 'wssecurity', signatureAlgorithm: rsa, canonicalizationAlgorithm: c14n,
    getKeyInfoContent: () => `<wsse:SecurityTokenReference xmlns:wsse="${NS.sec}">` +
      `<wsse:Reference URI="#cert" ValueType="${type}"/></wsse:SecurityTokenReference>`
  });
  signer.addReference({
    xpath: "/*[local-name()='Envelope']/*[local-name()='Body']",
    transforms: [c14n], digestAlgorithm: sha
  });
  signer.computeSignature(xml, { prefix: 'ds', location: { reference: "//*[local-name()='Security']", action: 'append' } });
  const result = signer.getSignedXml();
  required(result.length <= 12000 && /^[\x20-\x7e\r\n\t]+$/.test(result));
  return result;
}
