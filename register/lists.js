import { verify } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { AsnSerializer } from '@peculiar/asn1-schema';
import { AlgorithmIdentifier, Certificate, Extensions, Time } from '@peculiar/asn1-x509';
import { required } from '../reporting/soap.js';
import { authorities } from './pins.js';
import { parseDer } from './certificates.js';

const maxBytes = 8 * 1024 * 1024;
const maxAge = 5 * 60000;

// A complete object graph for thousands of revoked entries exceeds the
// isolate's memory budget. Traverse the signed DER one entry at a time.
// The public profiles use only definite lengths and single-byte tags.
function part(bytes, offset, tag) {
  required(bytes[offset] === tag && offset + 2 <= bytes.length);
  let start = offset + 2;
  let length = bytes[offset + 1];
  if (length >= 128) {
    const n = length - 128;
    required(n > 0 && n <= 3 && start + n <= bytes.length && bytes[start] !== 0);
    length = bytes.readUIntBE(start, n);
    required(length >= 128);
    start += n;
  }
  const end = start + length;
  required(end <= bytes.length);
  return { end, raw: bytes.subarray(offset, end), value: bytes.subarray(start, end) };
}

function date(bytes, offset) {
  required([0x17, 0x18].includes(bytes[offset]));
  const field = part(bytes, offset, bytes[offset]);
  return { end: field.end, ms: parseDer(field.raw, Time).getTime().getTime() };
}

const normal = serial => serial.toLowerCase().replace(/^0+/, '');
export function checkList(input, issuer, now) {
  required(input.byteLength <= maxBytes);
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input);
  const outer = part(bytes, 0, 0x30);
  required(outer.end === bytes.length);
  const signed = part(outer.value, 0, 0x30);
  const algorithm = part(outer.value, signed.end, 0x30);
  const signature = part(outer.value, algorithm.end, 0x03);
  const oid = parseDer(algorithm.raw, AlgorithmIdentifier).algorithm;
  const digest = new Map([['1.2.840.113549.1.1.11', 'sha256'], ['1.2.840.113549.1.1.13', 'sha512']]).get(oid);
  required(digest && signature.end === outer.value.length && signature.value[0] === 0 &&
    verify(digest, signed.raw, issuer.publicKey, signature.value.subarray(1)));

  const body = signed.value;
  const version = part(body, 0, 2);
  required(version.value.length === 1 && version.value[0] === 1);
  const inner = part(body, version.end, 0x30);
  const name = part(body, inner.end, 0x30);
  const subject = parseDer(issuer.raw, Certificate).tbsCertificate.subject;
  required(inner.raw.equals(algorithm.raw) && name.raw.equals(Buffer.from(AsnSerializer.serialize(subject))));
  const from = date(body, name.end);
  const to = date(body, from.end);
  required(from.ms <= now && now < to.ms);
  const entries = body[to.end] === 0x30 ? part(body, to.end, 0x30) : null;
  let end = entries?.end ?? to.end;
  if (end < body.length) {
    const extensions = part(body, end, 0xa0);
    // Never use a partial or delta CRL as a complete list.
    for (const ext of parseDer(extensions.value, Extensions)) {
      required(!ext.critical && !['2.5.29.27', '2.5.29.28'].includes(ext.extnID));
    }
    end = extensions.end;
  }
  required(end === body.length);
  const revoked = new Set();
  for (let pos = 0; entries && pos < entries.value.length;) {
    const entry = part(entries.value, pos, 0x30);
    const serial = part(entry.value, 0, 2);
    required(serial.value.length >= 1 && serial.value.length <= 21 && serial.end < entry.value.length);
    revoked.add(normal(serial.value.toString('hex')));
    pos = entry.end;
  }
  return { issued: from.ms, until: Math.min(to.ms, now + maxAge), revoked };
}

export async function publicFile(url, limit = maxBytes) {
  const response = await fetch(url, { signal: AbortSignal.timeout(6000), redirect: 'manual',
    credentials: 'omit', headers: { 'cache-control': 'no-cache' } });
  if (response.status !== 200 || response.redirected) {
    await response.body?.cancel();
    throw new Error('Public certificate data unavailable');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    required((size += chunk.byteLength) <= limit);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export class Revoked extends Error {}

export function revocationLists(trust) {
  const cache = new Map();
  const loading = new Map();
  async function update(name, list, now) {
    const verified = checkList(await publicFile(list), trust[name], now);
    const previous = cache.get(name);
    required(!previous || verified.issued >= previous.issued);
    cache.set(name, verified);
  }
  return async function refresh(now = Date.now()) {
    await Promise.all(Object.entries(authorities).map(async ([name, { list }]) => {
      const previous = cache.get(name);
      if (previous?.until > now && previous.issued <= now) return;
      // Share only the verified result inside this channel. A failed
      // download must not poison later readiness checks.
      if (!loading.has(name)) {
        loading.set(name, update(name, list, now).finally(() => loading.delete(name)));
      }
      await loading.get(name);
      const current = cache.get(name);
      required(current.issued <= now && now < current.until);
    }));
    function clear(name, cert) {
      if (cache.get(name).revoked.has(normal(cert.serialNumber))) throw new Revoked();
    }
    clear('cashRoot', trust.cashIssuer);
    clear('replyRoot', trust.replyIssuer);
    return {
      until: Math.min(...[...cache.values()].map(item => item.until)),
      checkCash: cert => clear('cashIssuer', cert),
      checkReply: cert => clear('replyIssuer', cert)
    };
  };
}
