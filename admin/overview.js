import { waitingForEet } from './status.js';
import { actions, box, card, icon, link, money, note, notice, row, span, text, when } from './ui.js';

const day = 86400000;
export function warnings(s) {
  const items = [];
  const add = (value, to) => items.push(link([icon('warning'), span('', value), icon('next')], '#' + to, 'warn'));
  if (!s.armed || !s.period) add('Pokladna není aktivní.', 'access');
  if (s.stop.paused) add('Prodej je pozastavený.', 'access');
  if (!s.paired) add('Telefon zatím není připojený.', 'access');
  if (s.review || s.signing?.review) add('Nesoulad v evidenci. Prodej neopakujte.', 'reports');
  const count = test => s.statuses.filter(r => test(r.status)).reduce((sum, r) => sum + r.count, 0);
  const waiting = count(waitingForEet);
  const held = count(status => status !== 'accepted' && !waitingForEet(status));
  if (waiting) add('Čeká na potvrzení EET · ' + waiting, 'reports');
  if (held) add('Vyžaduje kontrolu EET · ' + held, 'reports');
  if (s.statuses.some(r => r.warnings)) add('Úřad vrátil upozornění.', 'reports');
  if (s.armed && s.period && (!s.signing?.usable || s.signing.renewal === 'review')) {
    add('Prověřte podpis a obnovu certifikátu.', 'certificate');
  } else if (s.signing?.certificateExpiry < s.now + 30 * day) add('Blíží se konec platnosti certifikátu.', 'certificate');
  if (s.signing?.alerts === 'retry' || s.alerts.length) add('Zkontrolujte doručování zpráv.', 'diagnostics');
  if (s.version.count && (!s.backup?.verified || s.now - s.backup.at > day ||
    s.backup.version.generation !== s.version.generation || s.backup.version.count !== s.version.count || s.backup.version.result !== s.version.result ||
    s.backup.version.revision !== s.version.revision)) add('Připravte aktuální zálohu.', 'backup');
  if (s.pending) add('Návrh čeká na potvrzení v telefonu.', s.pending.kind === 'prices' ? 'prices' : 'settings');
  return items;
}

export function overview(s) {
  const total = s.totals.reduce((sum, item) => sum + item.net, 0);
  const count = s.totals.reduce((sum, item) => sum + item.count, 0);
  const accepted = s.statuses.find(item => item.status === 'accepted')?.count ?? 0;
  const items = warnings(s);
  const badge = (symbol, label, amount) => box('method', icon(symbol), box('', text(label), span('sum', money(amount))));
  return [
    box('hero', box('', text('Dnešní tržby', 'eyebrow'), text(money(total), 'total'),
      text('Záznamy včetně oprav · ' + count)),
    box('methods', badge('cash', 'Hotově', s.totals.find(item => item.method === 'cash')?.net ?? 0),
      badge('qr', 'QR platba', s.totals.find(item => item.method === 'qr')?.net ?? 0))),
    note('Dnes podle času v Praze. QR částky zahrnují i převody čekající na kontrolu v bance.'),
    box('columns',
      card('Co vyžaduje pozornost', items.length ? items : notice('Bez aktuálních upozornění', true)),
      card('Stav pokladny', row('Poslední spojení', when(s.seen)), row('Poslední zápis z telefonu', when(s.sync)),
        row('Potvrzení EET celkem', accepted + ' z ' + s.version.count),
        row('Poslední kontrola evidence', when(s.summary?.at)), row('Ověření zálohy ve správě', when(s.backup?.verified)))),
    actions(link([icon('receipt'), 'Prohlédnout účtenky'], '#sales', 'button'),
      link([icon('stats'), 'Výkazy a DIS+'], '#accounts', 'button'))];
}
