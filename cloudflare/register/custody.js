// Private Durable Object storage. The wrapping key belongs only to the
// signer and the offline owner kit. It is unrelated to journal recovery.
import { Buffer } from 'node:buffer';
import { createHash, createHmac } from 'node:crypto';
import { amountText, required, uuid4 } from '../../reporting/soap.js';
import { validPeriod } from '../../register/period.js';
import { vault } from '../../register/vault.js';
import { expiry, idle } from './renewal.js';

const digest = value => createHash('sha256').update(value).digest('hex');
const fields = (data, names) => data && typeof data === 'object' &&
  Object.keys(data).length === names.length && names.every(k => Object.hasOwn(data, k));

export function custody(sql, owner, key) {
  const recoveryKey = Buffer.from(key, 'hex');
  const box = vault({ recoveryKey, scope: 'signer/' + owner.scope });
  sql('CREATE TABLE IF NOT EXISTS custody (id INTEGER PRIMARY KEY CHECK(id=1), sealed TEXT NOT NULL)');
  sql('CREATE TABLE IF NOT EXISTS activation (id INTEGER PRIMARY KEY CHECK(id=1), reference TEXT NOT NULL)');
  sql('CREATE TABLE IF NOT EXISTS submitted (sequence INTEGER PRIMARY KEY, digest TEXT NOT NULL)');
  const read = () => {
    const row = sql('SELECT sealed FROM custody WHERE id=1')[0];
    return row && box.read('renewal', row.sealed);
  };
  function write(seed, state) {
    const sealed = box.seal('renewal', { seed, state });
    sql('INSERT OR REPLACE INTO custody VALUES(1,?)', sealed);
  }
  return {
    read,
    active() {
      return sql('SELECT reference FROM activation WHERE id=1')[0]?.reference === owner.reference;
    },
    // Returning after a pause with the same bootstrap must never replace
    // an automatically renewed certificate with an older one.
    initialize(pair) {
      const current = read();
      const seed = digest(pair.cert);
      if (current?.seed !== seed) {
        if (current?.state.pair.cert === pair.cert) write(seed, current.state);
        else {
          if (current) required(expiry(pair) > expiry(current.state.pair));
          write(seed, idle(pair));
        }
      }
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
      const signature = createHmac('sha256', recoveryKey)
        .update(JSON.stringify([owner.scope, sale.sequence, sale.at, sale.cents, sale.kind, sale.parent])).digest('hex');
      sql('INSERT OR IGNORE INTO submitted VALUES(?,?)', sale.sequence, signature);
      required(sql('SELECT digest FROM submitted WHERE sequence=?', sale.sequence)[0]?.digest === signature);
    }
  };
}
