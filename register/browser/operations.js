import { stage } from './release.js';
import { trial } from './mode.js';
import { operationStatus, post, profile } from './connection.js';
import { day, clock } from './money.js';
import { box, h, heading, notice, text } from './ui.js';

let sendingNotice = false;
export async function backupNotice(failed = false) {
  // Only a flag. Keep it through a network outage without recording any
  // exception, amount, file path, item, account or customer details.
  const key = 'salon:' + stage + ':' + profile.register + ':backup-failed';
  try {
    if (failed) localStorage.setItem(key, '1');
    if (!failed && !localStorage.getItem(key)) return;
  } catch { if (!failed) return; }
  // The network hint can be false even while this server is reachable.
  if (sendingNotice || trial.session.locked()) return;
  sendingNotice = true;
  try {
    const reply = await post('./api/backup-failed', { register: profile.register }, 5000);
    if (reply.ok && (await reply.json()).recorded) localStorage.removeItem(key);
  } catch { /* Retry during a later sync. */ }
  finally { sendingNotice = false; }
}

// Visible only under Správa → Diagnostika. Do not copy these details
// into the optional support message or cache a successful inspection.
export function operations(unavailable) {
  const panel = box('sheet stack', heading('Kontrola evidence'));
  const result = h('div', { class: 'stack', role: 'status' }, text('Ověřuji stav…'));
  panel.append(result);
  async function check() {
    try {
      const state = await operationStatus();
      if (!state) throw new Error();
      const { renewal, alerts, checked, review, expires } = state;
      const certificate = {
        manual: 'Certifikát obnovuje správce.', automatic: 'Automatická obnova je zapnutá.',
        working: 'Probíhá obnova certifikátu.', review: 'Obnovu certifikátu musí prověřit správce.'
      }[renewal];
      const delivery = {
        off: 'Zprávy správci jsou vypnuté.', waiting: 'Zpráva správci čeká na odeslání.',
        retry: 'Odeslání zprávy se nezdařilo. Zkusíme to znovu.', sent: 'Zprávy správci jsou zapnuté.'
      }[alerts];
      const status = review ? 'Záznamy nesouhlasí. Zavolejte podpoře.' :
        !checked ? 'Čeká na první kontrolu.' :
          'Poslední kontrola ' + day(checked.at) + ' v ' + clock(checked.at) + ' · ' + checked.through +
          (checked.through === 1 ? ' záznam.' : checked.through >= 2 && checked.through <= 4 ? ' záznamy.' : ' záznamů.') +
          (checked.changed ? ' Změny ještě ověříme.' : '');
      const issue = unavailable();
      result.replaceChildren(...(issue ? [notice(issue, 'danger')] : []),
        ...(!issue || !review ? [text(status)] : []),
        ...(!issue && expires > 0 ? [text('Pokladna platí do ' + day(expires) + '.', 'hint')] : []),
        text(certificate ?? 'Obnovu teď nelze ověřit.'), text(delivery ?? 'Zprávy teď nelze ověřit.'));
    } catch {
      result.replaceChildren(notice(unavailable() || 'Stav nelze zjistit. Ověřte připojení.', 'attention'));
    }
  }
  void check();
  return panel;
}
