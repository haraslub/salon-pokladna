import { X509Certificate, createPrivateKey, createPublicKey } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { AsnParser } from '@peculiar/asn1-schema';
import { Certificate, CertificatePolicies, KeyUsage } from '@peculiar/asn1-x509';
import { required } from '../reporting/soap.js';
import { authorities } from './pins.js';

export function parseDer(input, type) {
  return AsnParser.parse(input, type, { berOptions: {
    encodingRules: 'DER', parseEmbedded: false, maxDepth: 24, maxNodes: 2048
  } });
}

const der = data => Buffer.from(data, 'base64');
const certificate = data => new X509Certificate(der(data));
const spki = key => Buffer.from(key.export({ type: 'spki', format: 'der' }));
const fingerprint = cert => cert.fingerprint256.replaceAll(':', '').toLowerCase();
export function current(cert, now) {
  return Date.parse(cert.validFrom) <= now && now < Date.parse(cert.validTo);
}

export function publicAuthorities(data, now) {
  const trust = {};
  for (const [name, { hash }] of Object.entries(authorities)) {
    const cert = certificate(data[name]);
    required(fingerprint(cert) === hash && cert.ca && current(cert, now));
    trust[name] = cert;
  }
  for (const [issuer, root] of [[trust.cashIssuer, trust.cashRoot], [trust.replyIssuer, trust.replyRoot]]) {
    required(issuer.issuer === root.subject && issuer.verify(root.publicKey) && root.verify(root.publicKey));
  }
  return trust;
}

function leaf(cert, issuer, now) {
  required(current(cert, now) && current(issuer, now) && !cert.ca && cert.issuer === issuer.subject &&
    cert.publicKey.asymmetricKeyType === 'rsa' && cert.verify(issuer.publicKey));
  const { subject, extensions } = parseDer(cert.raw, Certificate).tbsCertificate;
  const field = oid => {
    const values = subject.flat().filter(entry => entry.type === oid);
    required(values.length === 1);
    return values[0].value.toString();
  };
  const extension = oid => {
    const found = extensions.filter(entry => entry.extnID === oid);
    required(found.length === 1);
    return found[0];
  };
  const usage = extension('2.5.29.15');
  const uses = parseDer(usage.extnValue.buffer, KeyUsage).toJSON();
  const policies = parseDer(extension('2.5.29.32').extnValue.buffer, CertificatePolicies)
    .map(entry => entry.policyIdentifier);
  required(field('2.5.4.6') === 'CZ' && uses.includes('digitalSignature'));
  return { field, uses, critical: usage.critical, policies };
}

export function signingKey(data, issuer, eic, now) {
  const cert = certificate(data.cert);
  const key = createPrivateKey({ key: der(data.key), format: 'der', type: 'pkcs8' });
  const { field, uses, critical, policies } = leaf(cert, issuer, now);
  required(/^CZ\d{8,10}$/.test(eic) && field('2.5.4.3') === eic &&
    critical && uses.includes('nonRepudiation') &&
    policies.some(id => /^1\.2\.203\.19122063\.10\.1\.102\.\d+\.\d+$/.test(id)) &&
    spki(cert.publicKey).equals(spki(createPublicKey(key))));
  return { cert, key };
}

export function receiptSigner(token, issuer, now) {
  const cert = certificate(token.textContent);
  const { field, policies } = leaf(cert, issuer, now);
  required(field('2.5.4.3') === 'Spolecne technicke zarizeni spravce dane EET' &&
    field('2.5.4.5') === 'ICA - 1275857' && field('2.5.4.97') === 'NTRCZ-72080043' &&
    field('2.5.4.10') === 'Generální finanční ředitelství' &&
    policies.includes('1.3.6.1.4.1.23624.10.1.71.1.1'));
  return cert;
}
