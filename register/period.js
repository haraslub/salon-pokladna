// Calendar boundaries in Prague. Neither time passing nor a phone
// setting can turn a rehearsal register into a live one.
export const newYear = Date.parse('2027-01-01T00:00:00+01:00');
export const opening = Date.parse('2026-12-18T00:00:00+01:00');

export function validPeriod(stage, ms) {
  return Number.isSafeInteger(ms) && (stage === 'rehearsal' ? ms >= opening && ms < newYear :
    stage === 'live' && ms >= newYear && ms < Date.UTC(2100, 0, 1));
}

export function validRegister(stage, register) {
  return typeof register === 'string' && (stage === 'rehearsal' ? /^ZK-[A-F0-9]{12}$/.test(register) :
    stage === 'live' && /^SAL-[A-F0-9]{12}$/.test(register));
}
