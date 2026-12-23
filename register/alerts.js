import { createHash } from 'node:crypto';

// Deliberately fixed messages. No arbitrary text from a phone, certificate
// authority, exception, transaction or Access identity reaches the webhook.
const messages = Object.freeze({
  reporting: 'Check pending reports, rejections or EET warnings. Do not enter a sale twice.',
  reconciliation: 'Receipt reconciliation needs review. Preserve the journal and backups.',
  backup: 'A backup or register sync failed. Check the phone and verify a fresh backup.',
  renewal: 'Certificate renewal needs review. Check DIS+ before requesting another certificate.',
  expiry: 'Check the expiry date of the register certificate and arrange a replacement.',
  certificate: 'Reporting is unavailable. Check the certificate and the public revocation lists.',
  enabled: 'Administrator notifications are enabled. Verify delivery before relying on them.'
});
export const isAlert = code => typeof code === 'string' && Object.hasOwn(messages, code);
export const registerAlerts = ['reporting', 'reconciliation', 'backup'];

export function alertDestination(value) {
  if (typeof value !== 'string' || value.length > 2000 || !/^https:\/\/[a-z0-9.-]+\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && !url.hash &&
      !/[\s\\]/.test(value) && /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(url.hostname) &&
      !/\.(?:local|localhost|internal|home|lan|arpa)$/.test(url.hostname) && url.pathname.length > 1;
  } catch { return false; }
}

const hour = 3600000;
const schema = 'CREATE TABLE IF NOT EXISTS notification (code TEXT PRIMARY KEY, due INTEGER, failures INTEGER NOT NULL, quiet INTEGER NOT NULL)';
const recipient = 'CREATE TABLE IF NOT EXISTS notification_target (id INTEGER PRIMARY KEY CHECK(id=1), digest TEXT NOT NULL)';

// Run only with an approved activation, inside the signer's transaction.
// Retry and quiet windows belong to the recipient who agreed to them.
function selectRecipient(sql, digest) {
  sql(schema);
  sql(recipient);
  if (sql('SELECT digest FROM notification_target WHERE id=1')[0]?.digest === digest) return;
  sql('DELETE FROM notification');
  sql('INSERT OR REPLACE INTO notification_target VALUES(1,?)', digest);
}

export function notifications(sql, stage, url, now = Date.now, request = fetch) {
  const digest = createHash('sha256').update(url).digest('hex');
  if (url === 'off') return {
    activate: () => selectRecipient(sql, digest), record() {}, next: () => null, status: () => 'off', async send() {}
  };
  if (!alertDestination(url)) throw new Error('Invalid notification destination');
  sql(schema);
  sql(recipient);
  const current = () => {
    const [target] = sql('SELECT digest FROM notification_target WHERE id=1');
    return !target || target.digest === digest;
  };
  return {
    activate() {
      selectRecipient(sql, digest);
      this.record('enabled');
    },
    record(code) {
      if (!isAlert(code) || !current()) return;
      const at = now();
      if (code === 'enabled') {
        sql("INSERT OR REPLACE INTO notification VALUES('enabled',?,0,0)", at);
        return;
      }
      sql('INSERT INTO notification VALUES(?,?,0,0) ON CONFLICT(code) DO UPDATE SET due=excluded.due ' +
        'WHERE due IS NULL AND quiet<=excluded.due', code, at);
    },
    next() {
      return sql('SELECT MIN(due) AS due FROM notification')[0].due;
    },
    status() {
      if (sql('SELECT 1 FROM notification WHERE failures>0 LIMIT 1').length) return 'retry';
      if (sql('SELECT 1 FROM notification WHERE due IS NOT NULL LIMIT 1').length) return 'waiting';
      return sql("SELECT 1 FROM notification WHERE code='enabled' AND quiet>0").length ? 'sent' : 'waiting';
    },
    async send() {
      if (!current()) return;
      const row = sql('SELECT * FROM notification WHERE due<=? ORDER BY due,code LIMIT 1', now())[0];
      if (!row || !isAlert(row.code)) return;
      // Lease before delivery. Only the private signer's alarm drains this
      // queue. The register never waits for the destination to respond.
      const delay = Math.min(6 * hour, 60000 * 2 ** Math.min(row.failures, 9));
      const lease = now() + delay;
      sql('UPDATE notification SET failures=failures+1,due=? WHERE code=?', lease, row.code);
      const label = stage === 'rehearsal' ? 'Salon rehearsal' : 'Salon';
      try {
        const response = await request(url, { method: 'POST', redirect: 'error', credentials: 'omit',
          headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: label + ' · ' + messages[row.code] }),
          signal: AbortSignal.timeout(6000) });
        await response.body?.cancel();
        // A different activation may have replaced this queue during the
        // request. Only acknowledge the delivery that is still in flight.
        if (response.ok && !response.redirected && current()) {
          sql('UPDATE notification SET failures=0, due=NULL, quiet=? WHERE code=? AND due=? AND failures=?',
            now() + 12 * hour, row.code, lease, row.failures + 1);
        }
      } catch { /* Retry without recording the URL or destination response. */ }
    }
  };
}
