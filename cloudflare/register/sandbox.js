// Test process only. Neither setting the clock nor changing certificate
// trust is a feature of the deployable Worker. All I/O ends in this file.
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Miniflare, convertV4MiniflareOptions, Log, LogLevel } from 'miniflare';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { samples } from '../../app/model.js';
import { localPins, synthetic, simulator, config, endpoint } from '../../scripts/register-test/simulator.js';
import { signerValues } from '../../register/signing.js';
import { activation, targets, settings as profile } from '../../register/settings.js';
import { authorities } from '../../register/pins.js';

export const user = 'operator@example.invalid';
export const token = () => randomBytes(32).toString('hex');
const issuer = 'https://salon-example.cloudflareaccess.com';
export const simulated = { live: Date.parse('2027-01-03T11:00:00Z'), rehearsal: Date.parse('2026-12-22T11:00:00Z') };

export function bindings(data, stage, options = {}) {
  const { items, favourites, nextItem } = samples();
  const register = stage === 'live' ? 'SAL-0123456789AB' : config.register;
  const settings = { ...config, stage, register,
    seller: { name: 'Fiktivní salon', address: 'Ukázková 1, Praha', ico: '00000000' },
    iban: 'CZ3699990000190000000123' };
  const env = {
    SALON_HOST: targets[stage].prefix + 'example.invalid', ACCESS_AUD: token(),
    ACCESS_USERS: user, ACCESS_TEAM: 'salon-example', REGISTER: JSON.stringify(settings),
    PRICES: JSON.stringify({ items, favourites, nextItem }), PHONE_GENERATION: '1', RECOVERY_KEY: token(),
    SIGNER_REF: 'unconfigured', SALON_GATE: 'closed'
  };
  const privateEnv = signerValues(profile(stage, env), token(), {
    SIGNING_KEY: data.cashKey, CERTIFICATE: data.cash, CASH_ROOT: data.cashRoot, CASH_ISSUER: data.cashIssuer,
    REPLY_ROOT: data.replyRoot, REPLY_ISSUER: data.replyIssuer
  }, options);
  env.SIGNER_REF = privateEnv.SIGNER_GATE;
  env.SALON_GATE = activation(env);
  return { env, privateEnv };
}

export async function sandbox({ stage = 'live', change = {}, at = simulated[stage], signer = {}, fixture, localAuthority, webhook } = {}) {
  const start = Date.now();
  const now = () => at + Date.now() - start;
  const data = fixture ?? synthetic(at);
  const service = simulator(data);
  const { env, privateEnv } = bindings(data, stage, signer);
  Object.assign(env, change);
  const release = JSON.parse(await readFile(new URL(stage + '.jsonc', import.meta.url)));
  const privateRelease = JSON.parse(await readFile(new URL('sign-' + stage + '.jsonc', import.meta.url)));
  const web = await readFile(new URL('./dist/' + stage + '/worker/worker.js', import.meta.url), 'utf8');
  if (web.includes('trzbyeet.gov.cz') || web.includes('ca.caeet.gov.cz') || web.includes('pkcs12FromAsn1')) {
    throw new Error('Public checkout must not contain the signer');
  }
  let source = await readFile(new URL('./dist/' + stage + '/signer/signer.js', import.meta.url), 'utf8');
  const pins = localPins(data);
  for (const [name, { hash }] of Object.entries(authorities)) {
    if (!source.includes(hash)) throw new Error('Public trust pin missing from build');
    source = source.replaceAll(hash, pins[name].hash);
  }
  // The host alarm scheduler uses wall time. Translate only the boundary
  // with the test clock so a January alarm really fires five seconds later.
  const script = source => {
    if (source.split('storage.setAlarm(when)').length !== 2 ||
        source.split('await storage.getAlarm()').length !== 2) throw new Error('Review clock adapter');
    source = source.replace('storage.setAlarm(when)', 'storage.setAlarm(when - testOffset)')
      .replace('await storage.getAlarm()', 'await testAlarm(storage)');
    return 'const RealDate = globalThis.Date, testOffset = ' + (at - start) +
      '; async function testAlarm(storage) {const t = await storage.getAlarm(); return t === null ? null : t + testOffset;}' +
      'globalThis.Date = class extends RealDate {' +
      'constructor(...args) {super(...(args.length ? args : [Date.now()]));}' +
      'static now() {return RealDate.now() + testOffset;} };' + '\n' + source;
  };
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
    host: '127.0.0.1', port: 0, log: new Log(LogLevel.ERROR),
    workers: [{
      name: release.name,
      serviceBindings: { FISCAL: { name: release.services[0].service, entrypoint: release.services[0].entrypoint } },
      modules: [{ type: 'ESModule', path: './local-register.js', contents: script(web) }],
      compatibilityDate: release.compatibility_date, compatibilityFlags: release.compatibility_flags,
      durableObjects: { REGISTER_DB: { className: 'SalonRegister', useSQLite: true } },
      bindings: env, assets: {
        directory: fileURLToPath(new URL('../dist/' + stage + '/assets/', import.meta.url)),
        binding: 'ASSETS', run_worker_first: true,
        routerConfig: { has_user_worker: true, invoke_user_worker_ahead_of_assets: true },
        assetConfig: { html_handling: 'none' }
      },
      async outboundService(req) {
        if (req.url === issuer + '/cdn-cgi/access/certs') return Response.json({ keys: [publicFixture] });
        return new Response(null, { status: 403 });
      }
    }, {
      name: privateRelease.name, bindings: privateEnv,
      modules: [{ type: 'ESModule', path: './local-signer.js', contents: script(source) }],
      compatibilityDate: privateRelease.compatibility_date, compatibilityFlags: privateRelease.compatibility_flags,
      durableObjects: { KEYSTORE: { className: 'SigningOffice', useSQLite: true } },
      async outboundService(req) {
        if (localAuthority && req.url.startsWith('https://ca.caeet.gov.cz/api/')) return localAuthority(req);
        if (webhook && req.url === privateEnv.ALERT_URL) return webhook(req);
        if (req.url === endpoint || Object.values(authorities).some(entry => entry.list === req.url)) {
          const input = { method: req.method, redirect: 'manual', body: await req.text() };
          return await service.fetch(req.url, input).catch(() => new Response('', { status: 504 }));
        }
        return new Response(null, { status: 403 });
      }
    }]
  };
  const mf = new Miniflare(convertV4MiniflareOptions(options));
  const login = { 'cf-access-jwt-assertion': await assertion() };
  const device = token();
  const headers = { ...login, origin, 'content-type': 'application/json',
    'x-salon-profile': 'operator', 'x-salon-device': device, 'x-salon': 'register-v1' };
  const request = (path, body, extra) => mf.dispatchFetch(origin + path, { method: 'POST',
    headers: { ...headers, ...extra }, body: JSON.stringify(body) });
  return { mf, now, env, privateEnv, origin, login, headers, request, assertion, service, release, device,
    // Inject only in the local copy. Replacing the module also restarts
    // the Worker so the test reads the committed database after failure.
    failBookSync: async enabled => {
      const sync = 'this.put("sync", this.store.now());';
      if (web.split(sync).length !== 2) throw new Error('Review catalogue fault injection');
      options.workers[0].modules[0].contents = script(enabled ?
        web.replace(sync, 'throw new Error("Simulated sync failure");') : web);
      await mf.setOptions(convertV4MiniflareOptions(options));
    },
    futureRenewal: async enabled => {
      const decode = 'return { seed, state: renewalCheckpoint(state) };';
      if (source.split(decode).length !== 2) throw new Error('Review renewal fault injection');
      options.workers[1].modules[0].contents = script(enabled ?
        source.replace(decode, 'return { seed, state: renewalCheckpoint({ ...state, format: 2 }) };') : source);
      await mf.setOptions(convertV4MiniflareOptions(options));
    },
    change: async (next, privateNext) => {
      Object.assign(env, next);
      if (privateNext) Object.assign(privateEnv, privateNext);
      await mf.setOptions(convertV4MiniflareOptions(options));
    },
    close: () => mf.dispose() };
}
