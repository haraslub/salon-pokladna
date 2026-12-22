// Test process only. Neither setting the clock nor changing certificate
// trust is a feature of the deployable Worker. All I/O ends in this file.
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Miniflare, convertV4MiniflareOptions, Log, LogLevel } from 'miniflare';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { samples } from '../../app/model.js';
import { localPins, synthetic, simulator, config, endpoint } from '../../scripts/register-test/simulator.js';
import { activation, targets } from '../../register/settings.js';
import { authorities } from '../../register/pins.js';

export const user = 'operator@example.invalid';
export const token = () => randomBytes(32).toString('hex');
const issuer = 'https://salon-example.cloudflareaccess.com';
export const simulated = { live: Date.parse('2027-01-03T11:00:00Z'), rehearsal: Date.parse('2026-12-22T11:00:00Z') };

export function bindings(data, stage) {
  const { items, favourites, nextItem } = samples();
  const register = stage === 'live' ? 'SAL-0123456789AB' : config.register;
  const settings = { ...config, stage, register,
    seller: { name: 'Fiktivní salon', address: 'Ukázková 1, Praha', ico: '00000000' },
    iban: 'CZ3699990000190000000123' };
  const env = {
    SALON_HOST: targets[stage].prefix + 'example.invalid', ACCESS_AUD: token(),
    ACCESS_USERS: user, ACCESS_TEAM: 'salon-example', REGISTER: JSON.stringify(settings),
    PRICES: JSON.stringify({ items, favourites, nextItem }), PHONE_GENERATION: '1', RECOVERY_KEY: token(),
    SIGNING_KEY: data.cashKey, CERTIFICATE: data.cash, CASH_ROOT: data.cashRoot, CASH_ISSUER: data.cashIssuer,
    REPLY_ROOT: data.replyRoot, REPLY_ISSUER: data.replyIssuer
  };
  return { ...env, SALON_GATE: activation(env) };
}

export async function sandbox({ stage = 'live', change = {}, at = simulated[stage] } = {}) {
  const start = Date.now();
  const now = () => at + Date.now() - start;
  const data = synthetic(at);
  const service = simulator(data);
  const env = { ...bindings(data, stage), ...change };
  const release = JSON.parse(await readFile(new URL(stage + '.jsonc', import.meta.url)));
  let source = await readFile(new URL('./dist/' + stage + '/worker/worker.js', import.meta.url), 'utf8');
  const pins = localPins(data);
  for (const [name, { hash }] of Object.entries(authorities)) {
    if (!source.includes(hash)) throw new Error('Public trust pin missing from build');
    source = source.replaceAll(hash, pins[name].hash);
  }
  // The host alarm scheduler uses wall time. Translate only the boundary
  // with the test clock so a January alarm really fires five seconds later.
  if (!source.includes('storage.setAlarm(when)')) throw new Error('Review clock adapter');
  source = source.replace('storage.setAlarm(when)', 'storage.setAlarm(when - testOffset)')
    .replace('before > when', 'before + testOffset > when');
  const script = 'const RealDate = globalThis.Date, testOffset = ' + (at - start) +
    '; globalThis.Date = class extends RealDate {' +
    'constructor(...args) {super(...(args.length ? args : [Date.now()]));}' +
    'static now() {return RealDate.now() + testOffset;} };' + '\n' + source;
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const publicFixture = { ...await exportJWK(publicKey), kid: 'sample', alg: 'RS256' };
  const assertion = ({ email = user, audience = env.ACCESS_AUD, expiry = 36000 } = {}) => {
    const issued = Math.floor(now() / 1000);
    return new SignJWT({ email, type: 'app' }).setIssuedAt(issued).setExpirationTime(issued + expiry)
      .setSubject('local-user').setIssuer(issuer).setAudience(audience)
      .setProtectedHeader({ alg: 'RS256', kid: 'sample' }).sign(privateKey);
  };
  const origin = 'https://' + env.SALON_HOST;
  const options = {
    modules: [{ type: 'ESModule', path: './local-register.js', contents: script }],
    compatibilityDate: release.compatibility_date, compatibilityFlags: release.compatibility_flags,
    host: '127.0.0.1', port: 0, log: new Log(LogLevel.ERROR),
    durableObjects: { REGISTER_DB: { className: 'SalonRegister', useSQLite: true } },
    bindings: env, assets: {
      directory: fileURLToPath(new URL('../dist/' + stage + '/assets/', import.meta.url)),
      binding: 'ASSETS', run_worker_first: true,
      routerConfig: { has_user_worker: true, invoke_user_worker_ahead_of_assets: true },
      assetConfig: { html_handling: 'none' }
    },
    async outboundService(req) {
      if (req.url === issuer + '/cdn-cgi/access/certs') return Response.json({ keys: [publicFixture] });
      if (req.url === endpoint || Object.values(authorities).some(entry => entry.list === req.url)) {
        const input = { method: req.method, redirect: 'manual', body: await req.text() };
        return await service.fetch(req.url, input).catch(() => new Response('', { status: 504 }));
      }
      return new Response(null, { status: 403 });
    }
  };
  const mf = new Miniflare(convertV4MiniflareOptions(options));
  const login = { 'cf-access-jwt-assertion': await assertion() };
  const device = token();
  const headers = { ...login, origin, 'content-type': 'application/json',
    'x-salon-profile': 'operator', 'x-salon-device': device, 'x-salon': 'register-v1' };
  const request = (path, body, extra) => mf.dispatchFetch(origin + path, { method: 'POST',
    headers: { ...headers, ...extra }, body: JSON.stringify(body) });
  return { mf, now, env, origin, login, headers, request, assertion, service, release, device,
    change: async next => {
      Object.assign(env, next);
      await mf.setOptions(convertV4MiniflareOptions({ ...options, bindings: env }));
    },
    close: () => mf.dispose() };
}
