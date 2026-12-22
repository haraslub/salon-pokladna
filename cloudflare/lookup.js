// Only the approved helper can request a report. Both the code and the
// result live in this screen's DOM, never in the route or a saved sale.
import { labels, validLookup } from './support-schema.js';
import { back, box, button, h, heading, span, text, title } from './ui.js';

function details(data) {
  const date = new Date(data.receivedAt).toLocaleString('cs-CZ', {
    timeZone: 'Europe/Prague', dateStyle: 'medium', timeStyle: 'short'
  });
  const platform = data.platform === 'other' ? 'Jiný systém' : data.platform;
  const browser = data.browser === 'other' ? 'Jiný prohlížeč' : data.browser + ' ' + data.version;
  // Keep the 12-character build readable at double text size. Only
  // the helper's display is grouped. The report keeps the exact ID.
  const build = data.build.match(/.{4}/g).join(' ');
  const steps = data.events.map(([seconds, code]) => h('li', {},
    span('hint', seconds + ' s'), h('strong', {}, labels[code])));
  return [
    text('Přijato ' + date, 'hint'),
    box('sheet summary', text(platform + ' · ' + browser),
      text(data.width + ' px · ' + (data.online ? 'Připojeno' : 'Bez internetu')),
      text('Verze ' + build, 'hint')),
    heading('Poslední kroky'),
    ...(steps.length ? [text('Čas před odesláním hlášení', 'hint'), h('ol', { class: 'events' }, steps)]
      : [text('Žádné kroky za poslední hodinu.')])
  ];
}

export function lookup({ go }, post) {
  const status = h('p', { role: 'status', id: 'lookup-info' });
  const result = box('stack lookup-result');
  const input = h('input', { type: 'text', inputMode: 'numeric', enterKeyHint: 'search',
    autocomplete: 'off', required: true, 'aria-describedby': status.id, oninput: clear });
  const submit = button('Načíst hlášení', null, 'primary', { type: 'submit' });
  function clear() {
    input.removeAttribute('aria-invalid');
    status.textContent = '';
    result.replaceChildren();
  }
  function error(message) {
    status.className = 'field-error';
    status.textContent = message;
    input.setAttribute('aria-invalid', 'true');
    input.focus();
    input.select();
  }
  async function onsubmit(event) {
    event.preventDefault();
    if (submit.disabled) return;
    clear();
    const code = input.value.replace(/\s/g, '');
    if (!/^\d{6}$/.test(code)) return error('Zadejte šest číslic.');
    submit.disabled = input.readOnly = true;
    status.className = 'hint';
    status.textContent = 'Hledám hlášení…';
    try {
      const response = await post('./api/lookup', { code });
      if (response.status === 404) return error('Kód je chybný nebo už vypršel.');
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!validLookup(data)) throw new Error();
      if (!result.isConnected) return;
      const label = h('h2', { tabIndex: -1 }, 'Hlášení');
      status.textContent = '';
      result.replaceChildren(label, ...details(data), button('Zavřít hlášení', () => go('tools')));
      label.focus({ preventScroll: true });
      // Keep the entire report under the sticky badge, even at 200% text.
      const top = document.querySelector('header').getBoundingClientRect().bottom;
      const gap = parseFloat(getComputedStyle(result).rowGap);
      scrollBy(0, label.getBoundingClientRect().top - top - gap);
    } catch {
      status.textContent = 'Hlášení nejde načíst. Zkontrolujte připojení.';
    } finally { submit.disabled = input.readOnly = false; }
  }
  return [
    back(() => go('tools')), title('Přečíst hlášení'),
    h('form', { class: 'stack', noValidate: true, autocomplete: 'off', onsubmit },
      h('label', { class: 'field' }, 'Kód hlášení', input), status, submit),
    result
  ];
}
