// CA EET v2, caeetapi_jwt.yml. This client cannot send a sale, change the
// destination, list another register's requests or follow a redirect.
import { createHash, createPrivateKey, X509Certificate } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { SignJWT } from 'jose';
import { required } from '../../reporting/soap.js';

const origin = 'https://ca.caeet.gov.cz/api/request/';
const identifier = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const operations = {
  renew: ['POST', 201], status: ['GET', 200], 'claim-download': ['POST', 200], 'ack-download': ['POST', 204]
};

async function readJson(response, max) {
  required(response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() === 'application/json');
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    required((size += chunk.byteLength) <= max);
    chunks.push(chunk);
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
}

export async function authorityCall(pair, operation, id, now = Date.now(), request = fetch) {
  required(Object.hasOwn(operations, operation) && (operation === 'renew' ? !id :
    typeof id === 'string' && identifier.test(id)));
  const [method, expected] = operations[operation];
  const certificate = new X509Certificate(Buffer.from(pair.cert, 'base64'));
  required(Date.parse(certificate.validFrom) <= now && now < Date.parse(certificate.validTo));
  const key = createPrivateKey({ key: Buffer.from(pair.key, 'base64'), format: 'der', type: 'pkcs8' });
  const fingerprint = createHash('sha256').update(certificate.raw).digest('base64url');
  const issued = Math.floor(now / 1000);
  const proof = await new SignJWT({}).setProtectedHeader({ alg: 'RS256', typ: 'JWT', 'x5t#S256': fingerprint })
    .setIssuedAt(issued).setExpirationTime(issued + 120).sign(key);
  const url = origin + (id ? id + '/' : '') + operation;
  const response = await request(url, { method, redirect: 'error', credentials: 'omit',
    signal: AbortSignal.timeout(12000), cache: 'no-store',
    headers: { authorization: 'Bearer ' + proof, accept: 'application/json', 'cache-control': 'no-store' } });
  if (response.status !== expected || response.redirected) {
    await response.body?.cancel();
    throw new Error('Unconfirmed certificate operation');
  }
  if (expected === 204) return;
  const body = await readJson(response, operation === 'claim-download' ? 131072 : 4096);
  if (operation === 'claim-download') return body;
  required(typeof body?.reqId === 'string' && identifier.test(body.reqId));
  if (operation === 'renew') return { id: body.reqId };
  required(body.reqId === id && ['INPROCESS', 'ISSUED', 'DELIVERING', 'REJECTED', 'FINISHED'].includes(body.state));
  const status = { state: body.state };
  if (body.state === 'INPROCESS') {
    const header = response.headers.get('retry-after');
    required(header === null || /^\d{1,8}$/.test(header));
    required(Number.isSafeInteger(body.pollAfterSeconds) && body.pollAfterSeconds > 0);
    status.seconds = Math.max(body.pollAfterSeconds, Number(header));
    required(status.seconds <= 86400);
  }
  return status;
}
