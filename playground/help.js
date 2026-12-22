import { button, h, heading, notice, reviewed, text } from './ui.js';
import { helpOptions, shareReport } from './assistance.js';
import { events, labels, maxEvents } from './support-schema.js';

// Keep a small in-memory trail of screen names and outcomes. Only an
// explicit press on the help screen ever serialises or shares this list.
const recent = [];
const build = 'SALON_BUILD_TAG';
const displayBuild = build.match(/.{4}/g).join(' ');
export function trace(code) {
  if (!events.includes(code)) return;
  recent.push([Date.now(), code]);
  if (recent.length > maxEvents) recent.shift();
}
trace('opened');
for (const name of ['online', 'offline']) window.addEventListener(name, () => trace(name));
window.addEventListener('error', () => trace('script'));
window.addEventListener('unhandledrejection', () => trace('promise'));

function report() {
  const agent = navigator.userAgent;
  const platform = /Android/.test(agent) ? 'Android' : /iPhone|iPad/.test(agent) ? 'iOS' : 'other';
  const match = /(Chrome|CriOS|Firefox|FxiOS|Version)\/(\d{1,3})/.exec(agent);
  const browser = !match ? 'other' : /Firefox|FxiOS/.test(match[1]) ? 'Firefox' :
    match[1] === 'Version' ? 'Safari' : 'Chrome';
  const request = [...crypto.getRandomValues(new Uint8Array(16))]
    .map(byte => byte.toString(16).padStart(2, '0')).join('');
  const now = Date.now();
  return {
    request, build, platform, browser, version: Number(match?.[2] ?? 0),
    width: Math.min(10000, innerWidth), online: navigator.onLine,
    events: recent.filter(([at]) => at <= now && now - at <= 3600000)
      .map(([at, code]) => [Math.floor((now - at) / 1000), code])
  };
}

export function help(ctx, post) {
  return [
    ...helpOptions(ctx, () => {
      const data = report();
      if (post) return sendReport(data, post);
      const content = [
        'Verze Salonu · ' + displayBuild,
        [data.platform, data.browser, data.version, data.online ? 'online' : 'offline'].join(' · '),
        ...data.events.map(([seconds, code]) => seconds + ' s · ' + labels[code])
      ].join('\n');
      return shareReport(content);
    }),
    post && ctx.route.technical && text('Verze Salonu · ' + displayBuild, 'hint')
  ];
}

function sendReport(data, post) {
  const status = h('div', { role: 'status' });
  const submit = reviewed('Odeslat hlášení', async () => {
    submit.disabled = true;
    status.replaceChildren(text('Odesílám hlášení…'));
    try {
      const response = await post('./api/help', data);
      if (response.status === 409) {
        submit.remove();
        status.replaceChildren(text('Hlášení není dostupné. Zavolejte podpoře.'));
        return;
      }
      if (!response.ok) throw new Error();
      const { code } = await response.json();
      if (typeof code !== 'string' || !/^\d{6}$/.test(code)) throw new Error();
      submit.remove();
      const result = h('p', { class: 'amount', tabIndex: -1 }, code.slice(0, 3) + ' ' + code.slice(3));
      status.replaceChildren(notice('Hlášení odesláno'), result, text('Přečtěte kód tomu, kdo vám pomáhá.'));
      if (result.isConnected) result.focus();
    } catch {
      const message = navigator.onLine ? 'Nemám potvrzení. Zkuste odeslat znovu.' :
        'Jste bez internetu. Zkuste to po připojení.';
      status.replaceChildren(notice(message, 'attention'));
      submit.disabled = false;
    }
  });
  return [
    heading('Údaje pro podporu'),
    text('Pošlete poslední kroky, chyby a verzi aplikace a prohlížeče.'),
    text('Bez názvů, cen a fotek. Hlášení bude dostupné 7 dní.'),
    status, submit
  ];
}
