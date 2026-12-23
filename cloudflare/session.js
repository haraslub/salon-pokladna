import { Buffer } from 'node:buffer';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { accounts } from './accounts.js';

export const policy = {
  'cache-control': 'private, no-store',
  'content-security-policy': "default-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'geolocation=(), microphone=(), camera=()',
  'cross-origin-resource-policy': 'same-origin'
};
export const response = status => new Response(null, { status, headers: policy });
let keys;

export async function allowed(request, env, administrator = '') {
  const assertion = request.headers.get('Cf-Access-Jwt-Assertion');
  const permitted = accounts(env.ACCESS_USERS, env.SUPPORT_USER);
  if (!assertion || !permitted || !env.ACCESS_AUD ||
      !/^[a-z0-9-]+$/.test(env.ACCESS_TEAM ?? '')) return false;
  const issuer = 'https://' + env.ACCESS_TEAM + '.cloudflareaccess.com';
  if (keys?.issuer !== issuer) {
    keys = { issuer, get: createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer)) };
  }
  try {
    const { payload } = await jwtVerify(assertion, keys.get, {
      issuer, audience: env.ACCESS_AUD, algorithms: ['RS256'], requiredClaims: ['exp', 'iat', 'email', 'sub']
    });
    // Access enforces the Google login method. A signed application
    // assertion identifies the user, but does not state the login method.
    if (payload.type !== 'app' || typeof payload.sub !== 'string' || !payload.sub.trim() ||
        typeof payload.email !== 'string' || !payload.email || !Number.isSafeInteger(payload.exp) ||
        !Number.isSafeInteger(payload.iat) || payload.iat > Date.now() / 1000 + 30 ||
        payload.exp <= payload.iat) return false;
    const email = payload.email.toLowerCase();
    const profile = email === permitted.operator ? 'operator' :
      administrator && email === administrator ? 'admin' : email === permitted.helper ? 'helper' : null;
    return profile && { profile, expiresAt: payload.exp * 1000 };
  } catch { return false; }
}

export async function bodyText(request, bodyLimit) {
  if (!request.body) return '';
  const chunks = [];
  let size = 0;
  for await (const chunk of request.body) {
    if ((size += chunk.byteLength) > bodyLimit) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function staticAsset(request, url, env) {
  if (!['GET', 'HEAD'].includes(request.method)) return response(405);
  const path = url.pathname === '/' ? '/index.html' : url.pathname;
  const asset = await env.ASSETS.fetch(url.origin + path, { method: request.method });
  if (!asset.ok) return response(404);
  const headers = new Headers(policy);
  headers.set('content-type', asset.headers.get('content-type') || 'application/octet-stream');
  return new Response(asset.body, { headers });
}
