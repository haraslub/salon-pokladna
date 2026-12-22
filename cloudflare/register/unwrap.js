// PKCS#12 processing is confined to the private signer. Never import trust
// anchors from the downloaded container or use it as a long-term key store.
import { X509Certificate } from 'node:crypto';
import { Buffer } from 'node:buffer';
import forge from 'node-forge/lib/forge.js';
import 'node-forge/lib/pkcs12.js';
import 'node-forge/lib/md.all.js';
import 'node-forge/lib/des.js';
import 'node-forge/lib/pki.js';
import { required } from '../../reporting/soap.js';

function timestamp(value) {
  required(typeof value === 'string' &&
    /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value));
  return Date.parse(value.replace(' ', 'T'));
}

export function unwrap({ pkcs12, password, certificate: metadata }) {
  required(typeof pkcs12 === 'string' && pkcs12.length <= 98304 && typeof password === 'string' &&
    /^[a-zA-Z0-9]{8}$/.test(password) && metadata?.state === 'VALID' && !metadata.revocationTime &&
    typeof metadata.sn === 'string' && /^\d{1,52}$/.test(metadata.sn));
  const buffer = Buffer.from(pkcs12, 'base64');
  try {
    required(buffer.toString('base64') === pkcs12);
    const { pki, asn1 } = forge;
    const container = forge.pkcs12.pkcs12FromAsn1(asn1.fromDer(buffer.toString('latin1')), true, password);
    const bags = type => container.getBags({ bagType: type })[type];
    const keys = bags(pki.oids.pkcs8ShroudedKeyBag);
    required(keys.length === 1 && keys[0].key && !bags(pki.oids.keyBag).length);
    const der = obj => Buffer.from(asn1.toDer(obj).getBytes(), 'latin1');
    const certificates = bags(pki.oids.certBag);
    required(certificates.length >= 1 && certificates.length <= 8);
    const leaves = certificates.map(bag => new X509Certificate(der(bag.asn1 ?? pki.certificateToAsn1(bag.cert))))
      .filter(cert => !cert.ca);
    required(leaves.length === 1);
    const cert = leaves[0];
    required(BigInt('0x' + cert.serialNumber) === BigInt(metadata.sn) &&
      Date.parse(cert.validFrom) === timestamp(metadata.validFrom) &&
      Date.parse(cert.validTo) === timestamp(metadata.validTo));
    const key = der(pki.wrapRsaPrivateKey(pki.privateKeyToAsn1(keys[0].key)));
    try { return { key: key.toString('base64'), cert: cert.raw.toString('base64') }; }
    finally { key.fill(0); }
  } finally { buffer.fill(0); }
}
