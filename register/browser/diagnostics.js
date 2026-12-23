// Local, in-memory troubleshooting. Only fixed event names and small
// numeric codes can enter the text that the operator sees before copying.
import { shareReport } from './assistance.js';
import { stage } from './release.js';

import { phrases } from './phrases.js';
import { post, profile } from './connection.js';
import { button, text } from './ui.js';

const recent = [];
export function trace(event) {
  if (!Object.hasOwn(phrases, event)) return;
  recent.push({ at: Date.now(), event });
  if (recent.length > 20) recent.shift();
}
trace('opened');
for (const name of ['online', 'offline']) addEventListener(name, () => trace(name));
addEventListener('error', () => trace('script'));
addEventListener('unhandledrejection', () => trace('promise'));

function details(condition, results) {
  const now = Date.now();
  const codes = new Set();
  for (const result of results) {
    if (Number.isSafeInteger(result.code) && Math.abs(result.code) <= 999) codes.add('E' + result.code);
    for (const warning of result.warnings ?? []) {
      if (Number.isSafeInteger(warning) && warning >= 1 && warning <= 999) codes.add('W' + warning);
    }
  }
  return [
    (stage === 'live' ? 'Pokladna' : 'Zkouška EET') + ' · SALON_BUILD_TAG',
    navigator.onLine ? phrases.online : phrases.offline,
    ({ closed: 'pozastaveno', period: 'mimo období', certificate: 'certifikát', connection: 'spojení s úřadem',
      review: 'nesoulad evidence' })[condition],
    [...codes].slice(0, 10).join(' '),
    recent.filter(({ at }) => at <= now && now - at <= 3600000).map(({ event }) => phrases[event]).join(' → ')
  ].filter(Boolean).join('\n');
}

export function diagnostics(condition, results) {
  const report = shareReport(details(condition, results));
  if (!profile?.managed) return report;
  const events = recent.filter(({ at }) => Date.now() - at <= 3600000).map(({ event }) => event);
  const send = button('Poslat kroky správci', async () => {
    send.disabled = true;
    try {
      const result = await post('./api/support', { register: profile.register, events });
      if (!result.ok) throw new Error();
      send.replaceWith(text('Kroky odeslány správci.'));
    } catch { send.replaceWith(text('Nepodařilo se odeslat. Zavolejte podpoře.')); }
  });
  return [...report, text('Správci můžete poslat poslední kroky na 7 dní.'), send];
}
