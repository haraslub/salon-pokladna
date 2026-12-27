import { indicateTapDelay } from '../app/ui.js';

// Fixed codes only. No product text, form data, error messages or contact information.
const labels = {
  copyFailed: 'Automatická záloha čeká', copySaved: 'Záloha opět funguje',
  restored: 'Obnoven neuložený prodej', write: 'Zápis do telefonu selhal', recovered: 'Původní prodej znovu uložen',
  draftRecovered: 'Rozdělaný prodej znovu uložen', volatile: 'Obnova jen v otevřeném okně',
  conflict: 'Jiná nebo nečitelná verze dat', storage: 'Nedostupné úložiště',
  unreadable: 'Data nelze přečíst', invalid: 'Neplatný údaj', script: 'Chyba aplikace',
  qrError: 'QR kód se nepodařilo zobrazit',
  promise: 'Nedokončená operace', blocked: 'Opakované klepnutí zastaveno',
  pause: 'Nejistá platba pozastavena', resume: 'Přerušená platba',
  pending: 'Čeká na odeslání EET', sent: 'Zpoždění EET vyřešeno',
  qr: 'QR uloženo ke kontrole', verified: 'Přijetí ručně ověřeno',
  returned: 'Vrácení ručně ověřeno', absent: 'Zaznamenáno bez převodu',
  deferred: 'Kontrola převodu odložena', reopened: 'QR vráceno ke kontrole',
  reopenedTransfer: 'Převod vrácen ke kontrole',
  help: 'Otevřena pomoc', retry: 'Další pokus o uložení', register: 'Obnovu je třeba zkontrolovat',
  offline: 'Odpojeno', online: 'Připojeno', price: 'Změna ceny', correction: 'Žádost o opravu'
};
export function checkEvent(entry, result) {
  if (result === 'none') return 'absent';
  if (result === 'pending') return entry.method === 'qr' ? 'reopened' : 'reopenedTransfer';
  return entry.type === 'sale' ? 'verified' : 'returned';
}

const pages = { qrChecks: 'Kontrola převodu', sale: 'Prodej', confirm: 'Potvrzení platby', result: 'Výsledek', edit: 'Úprava ceny',
  receipt: 'Účtenka', priceReview: 'Kontrola ceny', overview: 'Účtenky', units: 'Počet kusů',
  custom: 'Jiná částka', list: 'Nabídka', favourites: 'Oblíbené', start: 'Spuštění',
  help: 'Pomoc', catalog: 'Ceník', practice: 'Nastavení', pick: 'Výběr položky' };

export function events(storage, key, getContext) {
  let rows = [];
  let temporary = !storage;
  try {
    const saved = JSON.parse(storage?.getItem(key) || '[]');
    if (Array.isArray(saved)) rows = saved.filter(r => r && Object.hasOwn(labels, r.code)).slice(-100);
  } catch { temporary = true; }
  function record(code, id, reason) {
    if (!Object.hasOwn(labels, code)) return;
    const { page, revision } = getContext();
    const kind = ['AbortError', 'QuotaExceededError', 'InvalidStateError', 'SecurityError', 'UnknownError']
      .includes(reason) ? reason : undefined;
    rows.push({ at: Date.now(), code, page, revision, id: Number.isSafeInteger(id) ? id : undefined, kind });
    rows = rows.slice(-100);
    try {
      if (storage) {
        storage.setItem(key, JSON.stringify(rows));
        temporary = false;
      }
    } catch { temporary = true; }
  }
  function lines() {
    return rows.slice().reverse().map(({ at, code, page, revision, id, kind }) =>
      [new Date(at).toLocaleString('cs-CZ'), labels[code], id && 'č. ' + id, pages[page] ?? page,
        Number.isSafeInteger(revision) && 'v' + revision, kind].filter(Boolean).join(' · '));
  }
  return { record, lines, temporary: () => temporary };
}

// Shield a new control under a finger, even when it appeared asynchronously.
// Count each deliberate step. A blocked tap extends the quiet interval.
export function protectTaps(record) {
  let last;
  // A slow save can finish long after the previous tap. Measure from
  // when the replacement button actually appears, including inline forms.
  const selector = 'button, a, summary';
  const shown = new WeakMap();
  new MutationObserver(changes => {
    const now = performance.now();
    for (const change of changes) for (const node of change.addedNodes) {
      if (!(node instanceof Element)) continue;
      if (node.matches(selector)) shown.set(node, now);
      for (const item of node.querySelectorAll(selector)) shown.set(item, now);
    }
    // Expose the quiet interval on the replacement control. In particular
    // an immediate retry after an unsuccessful sign-out must not look ready
    // while taps at the same spot are still being ignored.
    if (!last) return;
    const target = document.elementFromPoint(last.x, last.y)?.closest('button');
    if (!target || target === last.control || shown.get(target) !== now || target.hasAttribute('aria-disabled')) return;
    // The hit test includes the edges of a wide button. Its centre may
    // be far away even though the same finger would activate it.
    indicateTapDelay(target, 450);
  }).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('click', event => {
    const control = event.target.closest(selector);
    // While the button is visibly disabled, neither an accessibility
    // click nor a tap on its other edge may activate it. Deliberate
    // keyboard focus can release this guard without a timer.
    const disabled = control?.getAttribute('aria-disabled') === 'true';
    if (!event.detail && !disabled) {
      last = undefined;
      return;
    }
    const x = event.clientX, y = event.clientY;
    const at = event.timeStamp, handled = performance.now();
    const stepping = control?.classList.contains('step') && last?.control === control;
    // A busy phone may deliver rapid taps slowly, or a queue of deliberate
    // quantity changes together. Use the actual input times for the stepper.
    // A new button under the finger also needs time after the last handler.
    // Measure the movement of the finger. A wide replacement button can
    // cover the old point even when the operator deliberately moved away.
    const overlaps = last && (control === last.control || Math.hypot(x - last.x, y - last.y) < 44);
    const appeared = control !== last?.control && shown.get(control);
    const recent = appeared && (at - appeared < 450 || handled - appeared < 450);
    const blocked = disabled || overlaps && (stepping ? at - last.at < 200 :
      recent || at - last.at < 450 || handled - last.handled < 450);
    if (!control && !blocked) return;
    if (event.detail) last = { at, handled, x, y, control };
    if (!blocked) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    record('blocked');
  }, true);
}
