export function required(value) {
  if (!value) throw new Error('Invalid EET data');
  return value;
}

const localTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit',
  hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'longOffset'
});

export function stamp(ms) {
  required(Number.isSafeInteger(ms) && ms >= Date.UTC(2026, 6, 1) && ms < Date.UTC(2100, 0, 1));
  const t = Object.fromEntries(localTime.formatToParts(ms).map(({ type, value }) => [type, value]));
  required(/^GMT\+0[12]:00$/.test(t.timeZoneName));
  return t.year + '-' + t.month + '-' + t.day + 'T' + t.hour + ':' + t.minute + ':' + t.second + t.timeZoneName.slice(3);
}
