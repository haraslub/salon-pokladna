// Trusted owner terminal only. Do not pass the PKCS#12 path, password
// or key in process arguments, environment variables or temporary files.
import { spawnSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { authorities } from '../../register/pins.js';
import { publicFile } from '../../register/lists.js';
import { registerChannel } from '../../register/channel.js';
import { activation, settings } from '../../register/settings.js';
import { material, signerValues } from '../../register/signing.js';
import { SetupError } from '../access.js';
import { initialValues, privateFile, requireCustody } from './kit.js';

const unpack = String.raw`
import base64, json, sys, warnings
from cryptography.hazmat.primitives.serialization import pkcs12, Encoding, PrivateFormat, NoEncryption
from cryptography.hazmat.primitives.asymmetric.rsa import RSAPrivateKey
warnings.simplefilter('ignore')
def encoded(value):
    return base64.b64encode(value).decode('ascii')
try:
    source = json.loads(sys.stdin.buffer.read())
    key, cert, _ = pkcs12.load_key_and_certificates(
        base64.b64decode(source['file'], validate=True), source['password'].encode('utf-8'))
    if not cert or not isinstance(key, RSAPrivateKey) or key.key_size != 2048:
        sys.exit(1)
    print(json.dumps({
        'SIGNING_KEY': encoded(key.private_bytes(Encoding.DER, PrivateFormat.PKCS8, NoEncryption())),
        'CERTIFICATE': encoded(cert.public_bytes(Encoding.DER))
    }))
except Exception:
    sys.exit(1)
`;

export function extract(file, password) {
  const fail = 'Nelze přečíst pokladní certifikát. Zkontrolujte soubor, heslo a Python s knihovnou cryptography.';
  const input = Buffer.from(JSON.stringify({ file: file.toString('base64'), password }));
  let result;
  try {
    if (!password || file.length > 1024 * 1024) throw new SetupError(fail);
    result = spawnSync('python3', ['-I', '-c', unpack], { input, stdio: ['pipe', 'pipe', 'ignore'],
      env: { PATH: process.env.PATH }, timeout: 15000, maxBuffer: 16384 });
    if (result.error || result.status !== 0) throw new SetupError(fail);
    return JSON.parse(result.stdout.toString('ascii'));
  } catch { throw new SetupError(fail); }
  finally { input.fill(0); result?.stdout?.fill(0); file.fill(0); }
}

export async function publishedCAs() {
  const fields = { cashRoot: 'CASH_ROOT', cashIssuer: 'CASH_ISSUER', replyRoot: 'REPLY_ROOT', replyIssuer: 'REPLY_ISSUER' };
  const certs = await Promise.all(Object.entries(authorities).map(async ([name, { url }]) => {
    const cert = new X509Certificate(await publicFile(url, 8192));
    return [fields[name], cert.raw.toString('base64')];
  }));
  return Object.fromEntries(certs);
}

export async function checkCertificate(data, bindings, parts, now = Date.now) {
  const values = initialValues(data, bindings);
  const config = settings(data.stage, values);
  const signer = signerValues(config, data.custody, parts);
  const channel = registerChannel(config, material(signer), now);
  await channel.ready();
  values.SIGNER_REF = signer.SIGNER_GATE;
  values.SALON_GATE = activation(values);
  return { values, signer, channel };
}

export async function fromOwner(data, bindings, ask) {
  requireCustody(data);
  const path = await ask('Celá cesta k souboru .p12 nebo .pfx');
  if (!/\.(p12|pfx)$/i.test(path)) throw new SetupError('Vyberte soubor PKCS#12.');
  const file = await privateFile(path, 1024 * 1024, true);
  const credentials = extract(file, await ask('Heslo k pokladnímu certifikátu'));
  try {
    return await checkCertificate(data, bindings, { ...credentials, ...await publishedCAs() });
  } catch {
    throw new SetupError('Ověření se nezdařilo. Zkontrolujte EIČ, platnost, vydavatele a dostupnost seznamů zneplatnění.');
  }
}
