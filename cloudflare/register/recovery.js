// Trusted computer only. No Cloudflare, certificate or EET access.
// The offline reader cannot create a receipt in any register.
import { randomBytes } from 'node:crypto';
import { lstat, mkdir, open } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import write from 'write-excel-file/universal-single-thread';
import { samples } from '../../app/model.js';
import { validSnapshot } from '../../app/schema.js';
import { registerReport, excelFile } from '../../app/books.js';
import { vault } from '../../register/journal.js';
import { validCatalogue, record } from '../../register/records.js';
import { recount } from '../../register/recount.js';
import { validPeriod } from '../../register/period.js';
import { MAX_ARCHIVE_BYTES, validResult } from '../../register/evidence.js';
import { uuid4 } from '../../reporting/soap.js';
import { SetupError } from '../access.js';
import { ownerPath, privateFile, validateKit } from './kit.js';

const ensure = ok => { if (!ok) throw new Error('Invalid archive'); };
const labels = {
  accepted: 'EET potvrzeno', rejected: 'EET odmítnuto', waiting: 'Čeká na EET', sending: 'Bez potvrzení',
  blocked: 'Čeká na předchozí záznam', retry: 'Čeká na opakování', review: 'EET vyžaduje kontrolu'
};

export function readArchive(content, config) {
  try {
    const { format, nonce, pages } = JSON.parse(content);
    ensure(format === 'salon-journal-1' && typeof nonce === 'string' && uuid4.test(nonce) &&
      Array.isArray(pages) && pages.length);
    const box = vault(config);
    let first;
    const entries = [];
    const results = [];
    const confirmations = new Set();
    const returned = new Map();
    let net = 0;
    for (const sealed of pages) {
      ensure(typeof sealed === 'string' && Buffer.from(sealed, 'base64').toString('base64') === sealed);
      const page = box.read('archive/' + nonce + '/' + entries.length, sealed);
      ensure(!first || (entries.length < first.count && !page.book));
      first ??= page;
      // Older backups have no result revision on any page.
      ensure(page.resultRevision === first.resultRevision &&
        (page.resultRevision === undefined || (Number.isSafeInteger(page.resultRevision) && page.resultRevision >= 0)));
      ensure(page.register === config.register && page.after === entries.length && page.count === first.count &&
        page.revision === first.book.revision && Number.isSafeInteger(page.at) && page.at > 0 &&
        Array.isArray(page.entries) && Array.isArray(page.results) && page.entries.length === page.results.length &&
        (page.entries.length || page.count === 0));
      for (const [i, entry] of page.entries.entries()) {
        const { sequence, at, cents, parent } = record(entry, config.register);
        const result = page.results[i];
        ensure(sequence === entries.length + 1 && validPeriod(config.stage, at) &&
          validResult(config.register, sequence, result) && Object.hasOwn(labels, result.status));
        if (result.status === 'accepted') {
          const token = result.pok.toLowerCase();
          ensure(!confirmations.has(token));
          confirmations.add(token);
        }
        const earlier = returned.get(parent) ?? [];
        const actual = recount(entry, parent && entries[parent - 1], earlier);
        ensure(cents === actual && Number.isSafeInteger(net += actual));
        if (entry.refunds) {
          earlier.push(entry);
          returned.set(parent, earlier);
        }
        entries.push(entry);
        results.push(result);
      }
    }
    const { catalogue, revision, paymentChecks } = first.book;
    const state = { ...samples(), register: config.register, cashRounding: true, entries, revision, paymentChecks, ...catalogue };
    ensure(first.count === entries.length && validCatalogue(catalogue) && validSnapshot(state));
    const report = registerReport(state, {
      salon: true, live: config.stage === 'live',
      reportLabel: id => labels[results[id - 1].status],
      evidence: id => {
        const { register, pok, received, code, warnings } = results[id - 1];
        return { register, pok: pok ?? '', received: received ?? '', code: code ?? null, warnings: warnings.join(', ') };
      }
    });
    ensure(net === report.all.net);
    report.catalogue = catalogue;
    report.range = 'Kopie od ' + new Date(first.at).toISOString();
    return report;
  } catch { throw new SetupError('Záloha je neúplná nebo patří k jiné pokladně. Žádné údaje nebyly obnoveny.'); }
}

export async function recover(data, path, dir = join(dirname(ownerPath(data.stage)), 'recovery')) {
  const input = await privateFile(path, MAX_ARCHIVE_BYTES);
  const report = readArchive(input, validateKit(data, data.stage));
  try {
    const bytes = new Uint8Array(await (await excelFile(write, report)).arrayBuffer());
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const info = await lstat(dir);
    ensure(info.isDirectory() && info.uid === process.getuid() && !(info.mode & 0o077));
    const name = data.stage + '-' + randomBytes(8).toString('hex') + '.xlsx';
    const file = await open(join(dir, name), 'wx', 0o600);
    try { await file.writeFile(bytes); await file.sync(); } finally { await file.close(); }
    return name;
  } catch { throw new SetupError('Nelze uložit Excel. Zkontrolujte soukromou složku pro obnovu.'); }
}
