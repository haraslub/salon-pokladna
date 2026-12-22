// Explicit, low-volume, developer-only check. Never run from unit tests or CI.
import { randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { playgroundCredentials } from './fixtures.js';
import { readReply } from './response.js';
import { required, saleXml } from './soap.js';
import { exchange } from './transport.js';

async function main() {
  const creds = await playgroundCredentials();
  const register = 'PG-' + randomBytes(6).toString('hex').toUpperCase();
  const sale = { register, at: Date.now(), sequence: 1, cents: 90000 };
  let net = 0;
  let original;
  const identifiers = new Set();

  async function send(record, label, check = false, first = true) {
    const attempt = { id: randomUUID(), sent: Date.now(), first, check };
    required(!identifiers.has(attempt.id));
    identifiers.add(attempt.id);
    const data = saleXml(record, attempt, creds.eic).split('<e:Data')[1];
    if (!first) required(data === original);
    else if (!check && !original) original = data;
    const { xml, trace } = await exchange(record, attempt, creds);
    const result = readReply(xml, attempt, creds);
    if (result.status !== (check ? 'checked' : 'accepted') || result.warnings.length) {
      console.error(label, result.status, result.code, result.warnings);
      throw new Error('Review the result');
    }
    if (!check && first) net += record.cents;
    console.log(label, check ? 'verification code 0' : 'authenticated test POK',
      trace ? '(trace received)' : '(no trace header)', 'warnings:', result.warnings.length);
    // Each positive result must be bound to the corresponding request.
    let mismatched = false;
    try { readReply(xml, { ...attempt, id: randomUUID() }, creds); } catch { mismatched = true; }
    required(mismatched);
  }

  await send(sale, 'Validation', true);
  await send(sale, '900 CZK sale');
  await send(sale, 'Same sale after a simulated lost reply', false, false);
  await wait(1050);
  await send({ register, at: Date.now(), sequence: 2, cents: -90000 }, 'Reversal');
  await wait(1050);
  await send({ register, at: Date.now(), sequence: 3, cents: 80000 }, 'Corrected sale');
  required(net === 80000);
  console.log('Local total: 800 CZK. Playground only. No official tax records or payments.');
}

main().catch(() => {
  // Avoid printing certificates, request bodies or raw network errors.
  console.error('Playground check failed. Check connectivity, clock and published materials.');
  process.exitCode = 1;
});
