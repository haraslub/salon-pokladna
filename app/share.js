import { trial } from './mode.js';
import { download } from './download.js';
import { icon } from './icons.js';
import { box, button, h, notice, text } from './ui.js';

// Prepare on opening, never on checkout. Android must receive the actual
// File synchronously from the tap, while the user's activation is still valid.
export function receiptActions(ticket) {
  const message = h('div', { class: 'share-status', role: 'status' });
  const action = button('Připravuji PDF…', deliver, 'primary', { disabled: true });
  const print = button([icon('print'), 'Vytisknout'], () => {
    if (active()) window.print();
  });
  const panel = box('stack', action, message, print);
  const active = () => panel.isConnected && !trial?.session?.locked();
  let file, sharing;

  function offerDownload() {
    sharing = false;
    action.textContent = 'Uložit účtenku jako PDF';
  }

  function printOnly() {
    action.hidden = true;
    print.replaceChildren(icon('print'), 'Tisk nebo uložit PDF');
    message.replaceChildren(notice('PDF se nepodařilo připravit. Zkuste tisk.', 'attention'));
  }

  async function deliver() {
    if (!active() || action.disabled || !file) return;
    action.disabled = true;
    message.replaceChildren();
    try {
      if (sharing) {
        await navigator.share({ files: [file] });
        // The receiving app alone knows if anything was actually sent.
      } else {
        download(file, file.name);
        message.replaceChildren(text('Ve stažených souborech otevřete PDF a zvolte Sdílet.', 'hint'));
      }
    } catch (error) {
      if (!active()) return;
      if (!sharing) return printOnly();
      if (error?.name === 'AbortError') {
        message.replaceChildren(text('Sdílení zrušeno.', 'hint'));
      } else {
        offerDownload();
        message.replaceChildren(notice('Sdílení se nezdařilo. Účtenku můžete uložit.', 'attention'));
      }
    } finally { action.disabled = false; }
  }

  function ready(blob) {
    if (!(blob instanceof Blob) || !blob.size || blob.type !== 'application/pdf') return printOnly();
    const prefix = ticket.mark ? 'zkouska-' : '';
    file = new File([blob], prefix + 'uctenka-' + ticket.id + '.pdf', { type: blob.type });
    try {
      sharing = typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] });
    } catch { sharing = false; }
    if (sharing) action.replaceChildren(icon('share'), 'Sdílet účtenku');
    else offerDownload();
    action.disabled = false;
  }

  queueMicrotask(() => {
    if (!active()) return;
    let worker;
    const observer = new MutationObserver(() => { if (!active()) stop(); });
    const timer = setTimeout(() => stop(), 20000);
    function stop(blob) {
      clearTimeout(timer);
      observer.disconnect();
      worker?.terminate();
      if (!active()) return;
      try { ready(blob); } catch { printOnly(); }
    }
    try {
      observer.observe(document.body, { childList: true, subtree: true });
      worker = new Worker(new URL('./receipt-pdf.js', import.meta.url), { type: 'module' });
      worker.onmessage = event => stop(event.data);
      worker.onerror = event => { event.preventDefault(); stop(); };
      worker.onmessageerror = () => stop();
      worker.postMessage(ticket);
    } catch { stop(); }
  });
  return panel;
}
