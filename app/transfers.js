// A manual check is an observation about a transfer. It is never a new
// receipt, a change to the original amount or an instruction to the bank.
export const isTransfer = entry => entry?.status === 'saved' && ['qr', 'bank'].includes(entry.method);

// A recorded absence of movement is a decision, just like a match.
// Only an explicit reopening puts a checked entry back in the queue.
export function waitingForCheck(entry, check) {
  return isTransfer(entry) && (!check || check.result === 'pending');
}

export function validChecks(state) {
  if (state.paymentChecks === undefined) return true;
  if (!state.register || !Array.isArray(state.paymentChecks)) return false;
  const last = new Map();
  for (const check of state.paymentChecks) {
    if (!check || Object.keys(check).length !== 3 || !Number.isSafeInteger(check.id) ||
        !isTransfer(state.entries[check.id - 1]) || !Number.isSafeInteger(check.at) ||
        !Number.isFinite(new Date(check.at).getTime()) || check.at < state.entries[check.id - 1].savedAt ||
        !['matched', 'none', 'pending'].includes(check.result)) return false;
    const previous = last.get(check.id);
    if (check.at < previous?.at || (previous?.result ?? 'pending') === check.result) return false;
    last.set(check.id, check);
  }
  return true;
}

export function lastChecks(state) {
  return new Map(state.paymentChecks?.map(item => [item.id, item]));
}

export function transferLabel(entry, check) {
  if (check?.result === 'none') return entry.type === 'sale' ? 'Peníze nepřišly' : 'Peníze neodešly';
  if (check?.result === 'matched') return entry.type === 'sale' ? 'Přijetí ověřeno ručně' : 'Vrácení ověřeno ručně';
  return entry.type === 'sale' ? 'Přijetí neověřeno' : 'Vrácení neověřeno';
}
