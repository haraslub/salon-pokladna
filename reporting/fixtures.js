// Node-only bootstrap for the published developer fixtures. No input for a
// taxpayer's own certificate. Nothing is imported into an OS trust store.
import { createHash, createPrivateKey, X509Certificate } from 'node:crypto';
import { spawnSync } from 'node:child_process';
const pg = 'https://eet.gov.cz/assets/cs/cmsmedia/pro-vyvojare/';
const ica = 'https://www.ica.cz/sites/default/files/download/2025/';
const files = [
  [pg + 'CAEET_Playground_2026_v1.zip', '711ca591e2e58e906212befab55ea72cbc5d960af49e444765b0428751002491'],
  [ica + 'pca22_rsa.der', 'df5baf6d7e1a7d14e9911c5b8c676ec6ebcad9354a74f4ac7314e133e07a94de'],
  [ica + 'rca22_rsa.der', 'd279c01a12e8dd9a6230e459faa447ceb336998477338c2ee4135c96737418eb']
];

async function download([url, digest]) {
  const response = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: 'error' });
  if (!response.ok) throw new Error('Public Playground materials unavailable');
  const bytes = Buffer.from(await response.arrayBuffer());
  if (createHash('sha256').update(bytes).digest('hex') !== digest) {
    throw new Error('Published materials changed. Review the official downloads before proceeding.');
  }
  return bytes;
}

// Read the published PKCS#12 format with a standard library binding. The
// verified archive and unwrapped test key stay in pipes, never on disk.
const unpack = `
import io, re, sys, zipfile
from cryptography.hazmat.primitives.serialization import (
    pkcs12, Encoding, PrivateFormat, NoEncryption
)
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as archive:
    name = next(n for n in archive.namelist() if re.fullmatch(r'CA_EET-Playground-CZ[0-9]{8,10}[.]p12', n))
    key, cert, _ = pkcs12.load_key_and_certificates(
        archive.read(name), archive.read("password_pokladni_cert_playground.txt").strip())
    sys.stdout.buffer.write(cert.public_bytes(Encoding.PEM))
    sys.stdout.buffer.write(key.private_bytes(Encoding.PEM, PrivateFormat.PKCS8, NoEncryption()))
    for name in ('sub', 'root'):
        import base64
        print(base64.b64encode(archive.read("ca_eet-" + name + "_cert-playground.crt")).decode())
`;

export async function playgroundCredentials() {
  const [zip, issuer, root] = await Promise.all(files.map(download));
  const result = spawnSync('/usr/bin/python3', ['-I', '-c', unpack], { input: zip, timeout: 5000 });
  if (result.status !== 0) throw new Error('Cannot read public Playground fixtures with python3-cryptography');
  const material = result.stdout.toString('ascii').trim();
  const certificate = new X509Certificate(material);
  const key = createPrivateKey(material);
  const [sub, testRoot] = material.split('\n').slice(-2).map(s => new X509Certificate(Buffer.from(s, 'base64')));
  const eic = certificate.subject.match(/^CN=(CZ\d{8,10})$/m)?.[1];
  if (!eic || !certificate.checkPrivateKey(key) || !certificate.verify(sub.publicKey) ||
      !sub.verify(testRoot.publicKey) || !testRoot.subject.includes('playground EETv2') ||
      Date.now() < Date.parse(certificate.validFrom) || Date.now() >= Date.parse(certificate.validTo)) {
    throw new Error('Review the Playground CA or certificate validity');
  }
  return { certificate, key, eic, issuer: new X509Certificate(issuer), root: new X509Certificate(root) };
}
