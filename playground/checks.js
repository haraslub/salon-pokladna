import { trial } from './mode.js';
import { entryById, METHODS, recentEntries, signedAmount } from './model.js';
import { clock, day, money } from './money.js';
import { isTransfer, lastChecks, transferLabel } from './transfers.js';
import { back, box, button, heading, itemLines, notice, reviewed, row, span, text, title } from './ui.js';

function stamp(at) {
  return day(at) + ' · ' + clock(at);
}

function waitingForCheck(entry, check) {
  return isTransfer(entry) && (!check || check.result === 'pending');
}

export function transferList({ state, go }) {
  const checks = lastChecks(state);
  const waiting = recentEntries(state).filter(e => waitingForCheck(e, checks.get(e.id)));
  return [
    back(() => go('overview')), title('Ke kontrole'),
    waiting.length ? text('Zkontrolujte převody v bance. Prodej už nezadávejte znovu.') :
      notice('Hotovo. Další převody tu nejsou.'),
    waiting.map(e => button([
      span('', textId(e)),
      span('hint', day(e.savedAt).replace(/\s/g, '') + ' ' + clock(e.savedAt)),
      span('cost', money(signedAmount(e)))
    ], () => go('checkTransfer', { id: e.id, list: true }), 'select-row transfer-row'))
  ];
}

function textId(entry) {
  const kind = { sale: 'Prodej', reverse: 'Storno', refund: 'Vrácení' }[entry.type];
  return kind + ' č. ' + entry.id;
}

export function awaitingTransfers({ state, go }) {
  const checks = lastChecks(state);
  const count = state.entries.filter(e => waitingForCheck(e, checks.get(e.id))).length;
  return count > 0 && button('Převody ke kontrole · ' + count, () => go('transferList'), 'attention');
}

export function paymentStatus({ state, go }, entry) {
  const check = state.paymentChecks?.findLast(item => item.id === entry.id);
  if (!waitingForCheck(entry, check)) return null;
  return box('sheet stack', text(transferLabel(entry, check), 'bold'),
    reviewed('Kontrola převodu', () => go('checkTransfer', { id: entry.id }), ''));
}

export function checkTransfer({ state, go, route, save }) {
  const { id, list } = route;
  const entry = entryById(state, id);
  const incoming = entry.type === 'sale';
  const check = state.paymentChecks?.findLast(item => item.id === id);
  const result = check?.result ?? 'pending';
  const leave = () => list ? go('transferList') : go('receipt', { id });
  const record = value => save({ type: 'checkTransfer', id, result: value }, list ? 'transferList' : 'receipt', { id });
  return [
    back(leave), title(incoming ? 'Peníze přišly?' : 'Peníze odešly?'),
    box('sheet summary', row(textId(entry), signedAmount(entry), 'sum'),
      text(stamp(entry.savedAt) + ' · ' + METHODS[entry.method], 'hint'),
      box('ticket-lines', itemLines(entry.lines, incoming ? 1 : -1))),
    box('sheet stack',
      check && heading('Poslední kontrola'),
      text(transferLabel(entry, check), 'bold'),
      check && text(stamp(check.at), 'hint'),
      result === 'none' && text('Převod už není v seznamu ke kontrole.'),
      result === 'none' && incoming &&
        text('Pokud prodej neproběhl, zkontrolujte na účtence i storno.', 'hint')),
    text(trial.salon ? 'Porovnejte částku s výpisem z banky.' : 'Jen zkouška. V provozu byste částku porovnala s výpisem z banky.'),
    result !== 'matched' && reviewed(incoming ? 'Ano, přišly' : 'Ano, odešly', () => record('matched')),
    result !== 'pending' ? reviewed('Vrátit ke kontrole', () => record('pending'), '') : button('Nechat na později', leave),
    result === 'pending' && text('Pokud na převod ještě čekáte, nechte ho na později.', 'hint'),
    result !== 'none' && reviewed(incoming ? 'Ne, nepřišly' : 'Ne, neodešly', () => record('none'), 'plain'),
    text(trial.salon ? 'Uloží se jen poznámka. Částka ani EET se nezmění.' : 'Uloží se jen poznámka. Částka ani test EET se nezmění.', 'hint')
  ];
}
