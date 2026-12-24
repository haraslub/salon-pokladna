// Private Durable Object storage. The wrapping key belongs only to the
// signer and the offline owner kit. It is unrelated to journal recovery.
import { Buffer } from 'node:buffer';
import { createHash, createHmac } from 'node:crypto';
import { amountText, required, uuid4 } from '../../reporting/soap.js';
import { validPeriod } from '../../register/period.js';
import { validResult } from '../../register/evidence.js';
import { vault } from '../../register/vault.js';
import { expiry, idle, renewalCheckpoint } from './renewal.js';

const digest = value => createHash('sha256').update(value).digest('hex');
const fields = (data, names) => data && typeof data === 'object' &&
  Object.keys(data).length === names.length && names.every(k => Object.hasOwn(data, k));

export class EvidenceConflict extends Error {}

export function custody(sql, owner, key) {
  const recoveryKey = Buffer.from(key, 'hex');
  const box = vault({ recoveryKey, scope: 'signer/' + owner.scope });
  const indexKey = createHmac('sha256', recoveryKey).update('Salon/private-index/v1').digest();
  const tag = values => createHmac('sha256', indexKey).update(JSON.stringify(values)).digest('hex');
  const fingerprint = sale => tag(['sale', owner.scope, sale.register, sale.sequence,
    sale.at, sale.cents, sale.kind, sale.parent]);
  sql('CREATE TABLE IF NOT EXISTS custody (id INTEGER PRIMARY KEY CHECK(id=1), sealed TEXT NOT NULL)');
  sql('CREATE TABLE IF NOT EXISTS activation (id INTEGER PRIMARY KEY CHECK(id=1), reference TEXT NOT NULL)');
  sql('CREATE TABLE IF NOT EXISTS submitted (sequence INTEGER PRIMARY KEY, digest TEXT NOT NULL)');
  sql('CREATE TABLE IF NOT EXISTS confirmation (sequence INTEGER PRIMARY KEY, token TEXT UNIQUE NOT NULL, sealed TEXT NOT NULL)');
  sql('CREATE TABLE IF NOT EXISTS dispute (sequence INTEGER PRIMARY KEY, sealed TEXT NOT NULL)');
  function dispute(sale, result) {
    // Keep the first contradictory evidence separately. The original
    // confirmation is immutable, even when a late reply disagrees.
    const sealed = box.seal('dispute/' + sale.sequence, { sale, result });
    sql('INSERT OR IGNORE INTO dispute VALUES(?,?)', sale.sequence, sealed);
    throw new EvidenceConflict();
  }
  const review = () => sql('SELECT 1 FROM dispute LIMIT 1').length !== 0;
  function checkSequence(sale) {
    if (sql('SELECT 1 FROM dispute WHERE sequence=?', sale.sequence).length) throw new EvidenceConflict();
  }
  function accepted(sale) {
    const row = sql('SELECT * FROM confirmation WHERE sequence=?', sale.sequence)[0];
    if (!row) return null;
    const result = box.read('confirmation/' + fingerprint(sale), row.sealed);
    required(row.token === tag(['pok', result.pok.toLowerCase()]));
    return result;
  }
  const read = () => {
    const row = sql('SELECT sealed FROM custody WHERE id=1')[0];
    if (!row) return;
    const { seed, state } = box.read('renewal', row.sealed);
    return { seed, state: renewalCheckpoint(state) };
  };
  function write(seed, state) {
    const sealed = box.seal('renewal', { seed, state: renewalCheckpoint(state) });
    sql('INSERT OR REPLACE INTO custody VALUES(1,?)', sealed);
  }
  // Select without writing. The signer validates this exact pair, including
  // a replacement key for the same certificate, before activating it.
  function candidate(pair) {
    const current = read();
    if (!current) return idle(pair);
    if (current.state.pair.cert === pair.cert) return { ...current.state, pair };
    if (current.seed === digest(pair.cert)) return current.state;
    required(expiry(pair) > expiry(current.state.pair));
    return idle(pair);
  }
  function verifyPage(rows, through) {
    required(!review());
    required(Array.isArray(rows) && rows.length <= 100 && Number.isSafeInteger(through) && through >= 0);
    required((sql('SELECT MAX(sequence) AS last FROM submitted')[0].last ?? 0) <= through);
    for (const { sale, pending, pok, received, warnings } of rows) {
      required(sale.register === owner.register && sale.sequence <= through);
      const row = sql('SELECT digest FROM submitted WHERE sequence=?', sale.sequence)[0];
      if (row) required(row.digest === fingerprint(sale));
      const result = accepted(sale);
      if (pending) {
        // A lost response can leave the journal retrying a confirmed
        // transmission. A never-sent sale cannot have private evidence.
        if (pending === 'unsubmitted') required(!row && !result);
        else if (pending === 'rejected' || pending === 'waiting') required(row && !result);
        else required(['retry', 'sending'].includes(pending) && (!result || row));
        continue;
      }
      required(row && result && result.pok === pok && result.received === received &&
        JSON.stringify(result.warnings) === JSON.stringify(warnings));
    }
  }
  return {
    read, review, candidate,
    active() {
      return sql('SELECT reference FROM activation WHERE id=1')[0]?.reference === owner.reference;
    },
    // Returning after a pause with the same bootstrap must never replace
    // an automatically renewed certificate with an older one.
    initialize(pair) {
      write(digest(pair.cert), candidate(pair));
      sql('INSERT OR REPLACE INTO activation VALUES(1,?)', owner.reference);
    },
    save(state) {
      const current = required(read());
      write(current.seed, state);
    },
    claim(sale, attempt, now) {
      required(fields(sale, ['register', 'sequence', 'at', 'cents', 'kind', 'parent']) &&
        fields(attempt, ['id', 'sent', 'first', 'check']) && attempt.check === false &&
        typeof attempt.first === 'boolean' && typeof attempt.id === 'string' && uuid4.test(attempt.id) &&
        sale.register === owner.register && Number.isSafeInteger(sale.sequence) && sale.sequence > 0 &&
        validPeriod(owner.stage, sale.at) && validPeriod(owner.stage, attempt.sent) && validPeriod(owner.stage, now) &&
        Math.abs(attempt.sent - now) <= 300000 && sale.at <= now + 300000 &&
        ['sale', 'corrected', 'refund', 'reverse'].includes(sale.kind) &&
        (sale.kind === 'sale' ? sale.parent === null :
          Number.isSafeInteger(sale.parent) && sale.parent > 0 && sale.parent < sale.sequence) &&
        (sale.cents > 0) === ['sale', 'corrected'].includes(sale.kind));
      amountText(sale.cents);
      checkSequence(sale);
      const signature = fingerprint(sale);
      const row = sql('SELECT digest FROM submitted WHERE sequence=?', sale.sequence)[0];
      if (row && row.digest !== signature) dispute(sale);
      if (!row) {
        if (sql('SELECT 1 FROM confirmation WHERE sequence=?', sale.sequence).length) dispute(sale);
        sql('INSERT INTO submitted VALUES(?,?)', sale.sequence, signature);
      }
      return accepted(sale);
    },
    // Called only after the private channel verified the signed reply.
    // The web Worker cannot write a confirmation or choose its contents.
    confirm(sale, result) {
      const { status, pok, received, warnings } = result;
      const summary = { status, pok, received, warnings };
      required(status === 'accepted' && validResult(owner.register, sale.sequence, {
        ...summary, register: owner.register, sequence: sale.sequence, attempts: 1
      }));
      checkSequence(sale);
      const signature = fingerprint(sale);
      if (sql('SELECT digest FROM submitted WHERE sequence=?', sale.sequence)[0]?.digest !== signature) {
        dispute(sale, summary);
      }
      const earlier = accepted(sale);
      if (earlier) {
        if (earlier.pok.toLowerCase() !== pok.toLowerCase()) dispute(sale, summary);
        return earlier;
      }
      const token = tag(['pok', pok.toLowerCase()]);
      if (sql('SELECT 1 FROM confirmation WHERE token=?', token).length) dispute(sale, summary);
      const sealed = box.seal('confirmation/' + signature, summary);
      sql('INSERT INTO confirmation VALUES(?,?,?)', sale.sequence, token, sealed);
      return summary;
    },
    compare(rows, through) {
      // Unreadable private evidence or a mismatch needs review. The RPC
      // boundary handles an unavailable service separately.
      try { verifyPage(rows, through); } catch { return false; }
      return true;
    }
  };
}
