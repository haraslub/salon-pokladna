// Test the compiled Worker using a local fake Access identity provider and
// a disposable SQLite-backed object. No Cloudflare account required.
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { Miniflare, convertV4MiniflareOptions, Log, LogLevel } from 'miniflare';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { playgroundCredentials } from '../reporting/fixtures.js';
import { testBindings } from './fixture-binding.js';
import { assetsFor } from '../scripts/assets.js';
import { validLookup } from '../playground/support-schema.js';
import { loadSite } from './site.js';

const config = JSON.parse(await readFile('./wrangler.jsonc', 'utf8'));
const { binding, directory, run_worker_first, html_handling } = config.assets;
assert.equal(run_worker_first, true);
assert.equal(config.workers_dev, false);
assert.equal(config.preview_urls, false);
const network = process.argv.includes('--playground');
const loseReply = network && process.argv.includes('--lost-reply');
const mobile = network && process.argv.includes('--phone');
assert.ok(!mobile || !loseReply);
const expectedSends = loseReply ? 2 : 1;
const attempts = [];
// dispatchFetch supplies the selected origin to the local Worker. The
// browser and simulated Access provider still run entirely on loopback.
const configured = process.argv.includes('--site');
const site = configured && await loadSite();
assert.ok(!configured || site, 'Prepare the private target with access:prepare first.');
const host = site?.host ?? 'salon.example.invalid';
const origin = 'https://' + host;
const issuer = 'https://salon-example.cloudflareaccess.com';
const audience = 'salon-example-audience';
const identity = 'example@example.invalid';
const helper = 'help@example.invalid';
const { publicKey, privateKey } = await generateKeyPair('RS256');
const publicFixture = { ...await exportJWK(publicKey), kid: 'sample', alg: 'RS256' };
const assertion = ({ email = identity, aud = audience, iss = issuer, type = 'app', sub = 'test', exp = '5m' } = {}) =>
  new SignJWT({ email, type })
  .setIssuedAt().setExpirationTime(exp).setSubject(sub).setIssuer(iss).setAudience(aud)
  .setProtectedHeader({ alg: 'RS256', kid: 'sample' }).sign(privateKey);

let sends = 0;
const opts = {
  modules: [{ type: 'ESModule', path: './dist/worker/worker.js' }],
  compatibilityDate: config.compatibility_date,
  compatibilityFlags: config.compatibility_flags,
  host: '127.0.0.1', port: 0, log: new Log(LogLevel.ERROR),
  durableObjects: { JOURNAL: { className: 'SalonJournal', useSQLite: true } },
  bindings: {
    ACCESS_AUD: audience, ACCESS_TEAM: 'salon-example', ACCESS_USERS: [identity, helper].join(','), SUPPORT_USER: helper,
    SALON_HOST: host, ...(network && testBindings(await playgroundCredentials()))
  },
  assets: {
    directory, binding, run_worker_first,
    routerConfig: { has_user_worker: true, invoke_user_worker_ahead_of_assets: run_worker_first },
    assetConfig: { html_handling }
  },
  async outboundService(req) {
    if (req.url === issuer + '/cdn-cgi/access/certs') return Response.json({ keys: [publicFixture] });
    const target = 'https://pg.trzbyeet.gov.cz/eet/services/EETServiceSOAP/v4';
    if (!network || req.method !== 'POST' || req.url !== target) return new Response(null, { status: 403 });
    sends++;
    if (sends > expectedSends) return new Response(null, { status: 503 });
    const body = await req.text();
    attempts.push({ data: body.match(/<e:Data [^>]+>/)?.[0],
      first: body.match(/prvni_zaslani="(true|false)"/)?.[1],
      uuid: body.match(/uuid_zpravy="([^"]+)"/)?.[1] });
    // Pass through the SOAP request only. No Access or browser headers.
    const reply = await fetch(target, { method: 'POST', redirect: 'error', body,
      headers: { SOAPAction: req.headers.get('soapaction'), 'Content-Type': req.headers.get('content-type') },
      signal: AbortSignal.timeout(8000) });
    const bytes = await reply.arrayBuffer();
    if (loseReply && sends === 1) {
      // The public service has responded, but the register never sees
      // that response. Do not retry from the browser in this test.
      attempts[0].lost = reply.ok && bytes.byteLength > 0;
      return new Response(null, { status: 504 });
    }
    return new Response(bytes, { headers: {
      'content-type': reply.headers.get('content-type'), 'x-global-transaction-id': reply.headers.get('x-global-transaction-id')
    }, status: reply.status });
  }
};
const mf = new Miniflare(convertV4MiniflareOptions(opts));
try {
  const headers = { 'cf-access-jwt-assertion': await assertion(), 'x-salon-profile': 'operator' };
  const maintainer = { 'cf-access-jwt-assertion': await assertion({ email: helper }), 'x-salon-profile': 'helper' };
  const page = (path, headers) => mf.dispatchFetch(origin + path, { headers });
  const expected = assetsFor(true, { cloud: true, cashier: process.argv.includes('--cashier') });
  assert.equal((await mf.dispatchFetch('http://' + host + '/', { headers })).status, 403);
  assert.equal((await mf.dispatchFetch('https://other.' + host + '/', { headers })).status, 403);
  for (const path of [...expected.keys(), '/signin', '/session', '/api/report', '/api/lookup']) {
    assert.equal((await page(path)).status, 403, path);
  }
  for (const claims of [
    { email: 'other@example.invalid' }, { aud: 'other' }, { iss: 'https://other.example.invalid' },
    { sub: '' }, { type: 'org' }, { exp: Math.floor(Date.now() / 1000) - 60 }
  ]) {
    const invalid = { 'cf-access-jwt-assertion': await assertion(claims) };
    assert.equal((await page('/', invalid)).status, 403);
    assert.equal((await page('/session', invalid)).status, 403);
  }
  for (const who of [headers, maintainer]) {
    const reply = await page('/session', who);
    assert.equal(reply.status, 200);
    assert.equal(reply.headers.get('cache-control'), 'private, no-store');
    const session = await reply.json();
    assert.deepEqual(Object.keys(session).sort(), ['expiresAt', 'helpAvailable', 'profile']);
    assert.equal(session.helpAvailable, true);
    assert.equal(session.profile, who['x-salon-profile']);
    assert.ok(session.expiresAt > Date.now());
  }
  const signin = await mf.dispatchFetch(origin + '/signin', { headers, redirect: 'manual' });
  assert.equal(signin.status, 303);
  assert.equal(signin.headers.get('location'), origin + '/');
  for (const [path, content] of expected) {
    const asset = await page(path, headers);
    assert.equal(asset.status, 200, path);
    assert.equal(asset.headers.get('cache-control'), 'private, no-store', path);
    const type = asset.headers.get('content-type');
    if (path.endsWith('.js')) assert.match(type, /javascript/);
    if (path.endsWith('.webmanifest')) assert.match(type, /application\/manifest\+json/);
    assert.ok(Buffer.from(await asset.arrayBuffer()).equals(Buffer.from(content)), path);
  }
  if (!expected.has('/hosted.js')) assert.equal((await page('/hosted.js', headers)).status, 404);
  assert.equal((await page('/unknown', headers)).status, 404);
  assert.equal((await page('/api/report', headers)).status, 403);
  console.log(expected.size, 'private asset routes and Access identity, issuer and audience checks passed.');
  if (site) console.log('Checked the selected hostname in the local Worker only. No request reached that site.');
  const send = async (data, path = '/api/report', who = headers) => mf.dispatchFetch(origin + path, {
    method: 'POST', body: JSON.stringify(data),
    headers: { ...who, origin, 'content-type': 'application/json', 'x-salon': 'playground-v1' }
  });
  const example = { register: 'PG-' + randomBytes(6).toString('hex').toUpperCase(),
    sequence: 1, at: Date.now(), cents: 80000, kind: 'sale', parent: null };
  assert.equal((await send(example, '/api/report', { ...headers, 'x-salon-profile': 'helper' })).status, 403);
  assert.equal((await send(example, '/api/report', { ...maintainer, 'x-salon-profile': 'operator' })).status, 403);
  assert.equal((await send({}, '/api/lookup')).status, 403);
  assert.equal(sends, 0);
  const { sale, res } = mobile ?
    await (await import('./check-phone.js')).checkPhone(mf, origin, headers, maintainer, process.argv.includes('--qr')) :
    { sale: example, res: await send(example) };
  if (!network) {
    assert.equal(res.status, 503);
    await mf.setOptions(convertV4MiniflareOptions({
      ...opts, bindings: { ...opts.bindings, ACCESS_USERS: identity, SUPPORT_USER: '' }
    }));
    assert.equal((await (await page('/session', headers)).json()).helpAvailable, false);
    assert.equal((await send({}, '/api/help')).status, 409);
    console.log('With no fixture the reporting route stays closed.');
  } else {
    assert.equal(res.status, 200);
    const result = await res.json();
    console.log('Cloudflare runtime exchanges:', sends, 'outcome:', result.status);
    const compare = records => send({ records, count: records.length }, '/api/restore-check');
    if (loseReply) {
      assert.equal(result.status, 'retry');
      assert.ok(attempts[0].lost);
      const expires = Date.now() + 22000;
      // Wait until workerd itself has initiated another exchange before
      // issuing even a read-only request from the simulated browser.
      while (sends < 2 && Date.now() < expires) await wait(100);
      assert.equal(sends, 2);
      let verified = false;
      while (!verified && Date.now() < expires) {
        const response = await compare([sale]);
        verified = response.status === 200;
        await response.arrayBuffer();
        if (!verified) await wait(150);
      }
      assert.ok(verified);
      const [first, retry] = attempts;
      assert.ok(first.data && first.data === retry.data);
      assert.ok(first.uuid && retry.uuid && first.uuid !== retry.uuid);
      assert.equal(first.first, 'true');
      assert.equal(retry.first, 'false');
      console.log('The durable alarm retried the same sale after a lost reply, without a browser request.');
    } else {
      assert.equal(result.status, 'accepted');
      assert.deepEqual(result.warnings, []);
    }
    assert.equal((await (await send(sale)).json()).status, 'accepted');
    assert.equal((await send({ ...sale, cents: 81000 })).status, 409);
    assert.equal(sends, expectedSends);
    assert.equal((await compare([sale])).status, 200);
    assert.equal((await compare([{ ...sale, cents: 81000 }])).status, 409);
    const report = { request: 'a'.repeat(32), build: 'b'.repeat(12), online: true, platform: 'Android',
      browser: 'Chrome', version: 142, width: 360, events: [[30, 'sale'], [1, 'script']] };
    const ticket = await send(report, '/api/help');
    assert.equal(ticket.status, 200);
    const lookup = await ticket.json();
    assert.match(lookup.code, /^\d{6}$/);
    assert.equal((await send(lookup, '/api/lookup')).status, 403);
    assert.equal((await send({ ...lookup, amount: 800 }, '/api/lookup', maintainer)).status, 400);
    const found = await send(lookup, '/api/lookup', maintainer);
    assert.equal(found.status, 200);
    assert.equal(found.headers.get('cache-control'), 'private, no-store');
    const help = await found.json();
    assert.ok(validLookup(help));
    assert.deepEqual(help.events, report.events);
    assert.equal(sends, expectedSends);
    console.log('Voluntary help report accessible only to the separate maintainer.');
    console.log('Signed Playground acknowledgement verified in workerd. SQLite replay check passed.');
  }
} finally { await mf.dispose(); }
