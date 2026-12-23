// The operator must know the actual time of the cash handover or payment
// order. Selecting a method merely bounds the interval. Use Czech civil
// time even on a phone set to another zone. Never guess a DST offset.
const date = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit'
});
const time = new Intl.DateTimeFormat('cs-CZ', {
  timeZone: 'Europe/Prague', hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit'
});

export const paymentDate = at => date.format(at);
export const paymentClock = at => time.format(at);

export function paymentInstants(day, text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^(?:\d{6}|\d\d:\d\d:\d\d)$/.test(text)) return [];
  const clock = text.length === 6 ? text.slice(0, 2) + ':' + text.slice(2, 4) + ':' + text.slice(4) : text;
  return ['+01:00', '+02:00'].map(offset => Date.parse(day + 'T' + clock + offset))
    .filter(at => Number.isSafeInteger(at) && paymentDate(at) === day && paymentClock(at) === clock);
}

export function paymentTime(day, text, started, now) {
  if (!Number.isSafeInteger(started) || !Number.isSafeInteger(now) || started > now) return null;
  const candidates = paymentInstants(day, text).filter(at => at + 999 >= started && at <= now);
  // A method chosen halfway through the given second still belongs to it.
  return candidates.length === 1 ? Math.max(started, candidates[0]) : null;
}
