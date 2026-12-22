import { DOMParser } from '@xmldom/xmldom';
import { X509Certificate } from 'node:crypto';
import { SignedXml } from 'xml-crypto';
import { NS, required, uuid4, c14n, rsa, sha } from './soap.js';

function documentElement(xml) {
  required(typeof xml === 'string' && xml.length <= 32768 && !/<!/i.test(xml));
  const fail = () => { throw new Error('Invalid EET XML'); };
  const doc = new DOMParser({ errorHandler: { warning: fail, error: fail, fatalError: fail } })
    .parseFromString(xml, 'application/xml');
  return required(doc.documentElement);
}

const elements = node => Array.from(node.childNodes).filter(child => child.nodeType === 1);
const is = (node, ns, name) => node?.namespaceURI === ns && node.localName === name;
function only(parent, ns, name) {
  const match = elements(parent).filter(node => is(node, ns, name));
  required(match.length === 1);
  return match[0];
}

function verifySigner(token, { issuer, root }) {
  const signer = new X509Certificate(Buffer.from(token.textContent, 'base64'));
  for (const cert of [signer, issuer, root]) {
    required(Date.parse(cert.validFrom) <= Date.now() && Date.parse(cert.validTo) > Date.now());
  }
  // The issuer and root are separately pinned I.CA downloads. Pin the
  // observed Playground signer as well. A change requires explicit review.
  required(signer.fingerprint256 === 'B8:10:00:9E:DE:AF:22:F6:00:4F:B5:95:1E:4A:10:A1:7E:E7:1E:41:AB:20:7F:91:2C:08:6E:F4:CA:FB:F9:3B' &&
    signer.subject.includes('CN=NEOSTRE - playground prostredi EET') &&
    issuer.ca && root.ca && issuer.verify(root.publicKey) && signer.verify(issuer.publicKey));
  return signer;
}

function authenticatedBody(xml, header, body, validate) {
  const security = only(header, NS.sec, 'Security');
  const token = only(security, NS.sec, 'BinarySecurityToken');
  const signer = validate(token);
  const signature = only(security, NS.ds, 'Signature');
  const info = only(signature, NS.ds, 'SignedInfo');
  const ref = only(info, NS.ds, 'Reference');
  const transform = only(only(ref, NS.ds, 'Transforms'), NS.ds, 'Transform');
  const keyInfo = only(signature, NS.ds, 'KeyInfo');
  const pointer = only(only(keyInfo, NS.sec, 'SecurityTokenReference'), NS.sec, 'Reference');
  for (const [node, link] of [[token, pointer], [body, ref]]) {
    const id = node.getAttributeNS(NS.util, 'Id');
    required(/^[\w.-]{1,128}$/.test(id) && link.getAttribute('URI') === '#' + id);
  }
  required(only(info, NS.ds, 'SignatureMethod').getAttribute('Algorithm') === rsa &&
    only(info, NS.ds, 'CanonicalizationMethod').getAttribute('Algorithm') === c14n &&
    only(ref, NS.ds, 'DigestMethod').getAttribute('Algorithm') === sha &&
    transform.getAttribute('Algorithm') === c14n);
  const verifier = new SignedXml({ publicCert: signer.toString(), idMode: 'wssecurity',
    getCertFromKeyInfo: () => null });
  verifier.loadSignature(signature);
  required(verifier.checkSignature(xml));
  const trusted = verifier.getSignedReferences();
  required(trusted.length === 1);
  // Interpret only the bytes the verifier authenticated.
  const verified = documentElement(trusted[0]);
  required(is(verified, NS.soap, 'Body'));
  return verified;
}

function parseBody(body, attempt, signed, playground) {
  required(elements(body).length === 1);
  const reply = only(body, NS.eet, 'Odpoved');
  const [header, result, ...notices] = elements(reply);
  required(is(header, NS.eet, 'Hlavicka') && uuid4.test(attempt.id) && result && notices.length <= 10);
  // The authority may omit the UUID on an early XML error or a temporary
  // technical failure (§3.5.2). Never relax correlation for a success, a
  // format check, or a reply that actually supplies a different UUID.
  const missingErrorId = !playground && !signed && attempt.check === false && !header.hasAttribute('uuid_zpravy');
  required(missingErrorId || header.getAttribute('uuid_zpravy') === attempt.id);
  const marker = result.getAttribute('test');
  required(playground ? ['true', '1'].includes(marker) :
    !result.hasAttribute('test') || ['false', '0'].includes(marker));
  const warnings = notices.map(node => {
    required(is(node, NS.eet, 'Varovani') && /^[1-9]\d{0,2}$/.test(node.getAttribute('kod_varov')));
    return Number(node.getAttribute('kod_varov'));
  });
  if (!signed) {
    required(is(result, NS.eet, 'Chyba') && /^-?\d{1,3}$/.test(result.getAttribute('kod')));
    const code = Number(result.getAttribute('kod'));
    if (code === 0) {
      required(attempt.check === true);
      return { status: 'checked', warnings };
    }
    required(!warnings.length);
    return { status: code === -1 ? 'retry' : 'rejected', code, warnings };
  }
  required(attempt.check === false && is(result, NS.eet, 'Potvrzeni'));
  const pok = result.getAttribute('pok');
  const received = header.getAttribute('dat_prij');
  required(pok.length === 39 && uuid4.test(pok.slice(0, 36)) && /^-[a-f0-9]{2}$/i.test(pok.slice(36)) &&
    (pok.slice(-2).toLowerCase() === 'ff') === playground &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:Z|[+-]\d\d:\d\d)$/.test(received) && Number.isFinite(Date.parse(received)));
  return { status: 'accepted', pok, received, warnings };
}

export function readReply(xml, attempt, credentials) {
  return decodeReply(xml, attempt, token => verifySigner(token, credentials), true);
}

export function decodeReply(xml, attempt, validate, playground = false) {
  const envelope = documentElement(xml);
  required(is(envelope, NS.soap, 'Envelope') && elements(envelope).length === 2);
  const header = only(envelope, NS.soap, 'Header');
  const body = only(envelope, NS.soap, 'Body');
  if (elements(header).length === 0) return parseBody(body, attempt, false, playground);
  return parseBody(authenticatedBody(xml, header, body, validate), attempt, true, playground);
}
