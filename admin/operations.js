import { api } from './api.js';
import { phrases } from '../register/browser/phrases.js';
import { download } from '../app/download.js';
import { MAX_ARCHIVE_BYTES } from '../register/evidence.js';
import { action, actions, box, card, command, copy, field, h, input, link, note, notice, problem, row, text, when } from './ui.js';

const phase = { activation: 'Aktivace', idle: 'V klidu', claim: 'Stažení certifikátu', poll: 'Čeká na vydání', ack: 'Převzetí',
  verify: 'Ověřování', review: 'Nutná kontrola', uncertain: 'Nejasný výsledek' };
const alerts = { reporting: 'Problém s EET', reconciliation: 'Nesoulad', backup: 'Záloha nebo synchronizace',
  renewal: 'Obnova certifikátu', expiry: 'Platnost certifikátu', certificate: 'Certifikát', enabled: 'Zapnutí oznámení' };
const events = { 'phone.support': 'Hlášení z telefonu', 'settings.saved': 'Údaje schváleny', 'prices.saved': 'Ceník schválen',
  'prices.conflict': 'Ceník se mezitím změnil', 'proposal.settings': 'Návrh údajů', 'proposal.prices': 'Návrh cen',
  'proposal.withdrawn': 'Návrh stažen zpět', 'backup.verified': 'Soubor zálohy ověřen',
  'proposal.declined': 'Návrh odmítnut', 'checkout.paused': 'Prodej pozastaven', 'checkout.released': 'Blokace uvolněna',
  'backup.generated': 'Záloha připravena', 'journal.changed': 'Změna evidence', 'request.failed': 'Potíže se zápisem',
  'request.invalid': 'Neplatný požadavek' };
const describe = code => events[code] ?? alerts[code.replace(/^alert\./, '')] ?? 'Kontrola';

export function certificate({ signing: sign, stage }) {
  if (!sign) return [notice('Stav certifikátu není dostupný. Ověřte aktivaci a spojení na počítači vlastníka.'),
    command(stage, 'status')];
  const condition = { ready: 'Poslední kontrola proběhla v pořádku.', connection: 'Ověřte připojení pokladny.',
    certificate: 'Certifikát nelze použít. Ověřte jej na počítači vlastníka.' };
  return [card('Platnost certifikátu', notice(condition[sign.condition] ?? 'Stav nelze potvrdit. Otevřete pokladnu a zopakujte kontrolu.', sign.usable),
    row('Kontrola v pokladně', when(sign.checked)),
    row('Konec platnosti', when(sign.certificateExpiry)), row('Platnost včetně řetězce', when(sign.expires)),
    row('Automatická obnova', sign.automatic ? 'Zapnuta' : 'Vypnuta'), row('Stav', phase[sign.phase] ?? 'Prověřit'),
    sign.next != null && row('Další kontrola', when(sign.next)),
    sign.renewal === 'review' && notice('Prověřte obnovu na počítači vlastníka. Nežádejte znovu o certifikát.'),
    row('Neúspěšné pokusy', sign.failures),
    note('Klíče a volbu obnovy spravuje vlastník mimo prohlížeč.')),
  card('Historie obnovy', sign.history.length ? sign.history.map(item =>
    row(when(item.at), phase[item.phase] ?? 'Kontrola')) : note('Zatím bez záznamů.'))];
}

export function diagnostics(s) {
  const log = [...s.recent];
  const query = input('', 'search');
  const list = box('list');
  function render() {
    const visible = log.filter(item => (describe(item.event) + ' ' + when(item.at)).toLowerCase().includes(query.value.toLowerCase()));
    list.replaceChildren(...visible.map(item => row(when(item.at), describe(item.event))));
    if (!visible.length) list.append(note('Bez odpovídajících záznamů.'));
  }
  query.oninput = render;
  render();
  const more = action('Načíst starší události', async () => {
    const next = await api('events', { before: log.at(-1).id });
    log.push(...next);
    more.hidden = next.length < 100;
    render();
  });
  more.hidden = log.length < 100;
  const steps = s.report?.events.map(event => phrases[event]).join(' → ');
  const prompt = ['Pomoz mi zjistit příčinu potíží pokladny Salon. Navrhni kontrolu bez změny dat a opakování prodeje.',
    'Režim ' + s.stage, 'Blokace ' + (s.stop.paused ? 'ano' : 'ne'), 'Obnova ' + (s.signing?.renewal ?? 'nezjištěna'),
    'Stavy EET ' + s.statuses.map(item => item.status + ' × ' + item.count).join(', '),
    'Poslední kroky ' + (steps ?? 'bez hlášení'), 'Události ' + log.slice(0, 15).map(item => describe(item.event)).join(', ')].join('\n');
  const delivery = { sent: 'Zapnuto', off: 'Vypnuto', retry: 'Chyba doručení', waiting: 'Čeká na odeslání' };
  return [card('Hlášení z telefonu', steps ? [note(when(s.report.at)), text(steps)] :
    note('Obsluha může v diagnostice dobrovolně poslat posledních 20 kroků.')),
  card('Události', field('Hledat událost nebo datum', query), list, more),
  card('Upozornění správci', row('Doručování', delivery[s.signing?.alerts] ?? 'Neověřeno'),
    s.signing?.deliveries.map(item => row(alerts[item.code], item.due ? 'Další pokus ' + when(item.due) : 'Doručeno')),
    note('Příjemce nastaví vlastník při aktivaci. Ověřte doručení první zprávy.')),
  card('Pomoc s rozborem', note('Zkontrolujte text a případně ho vložte do chatu s AI. Nic neodesíláme automaticky.'),
    h('pre', {}, prompt), actions(copy(prompt), link('Otevřít ChatGPT', 'https://chatgpt.com/')))];
}

async function digest(blob) {
  if (blob.size > MAX_ARCHIVE_BYTES) throw problem('Příliš velká záloha. Ověřte ji na počítači vlastníka.');
  const result = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return btoa(String.fromCharCode(...new Uint8Array(result)));
}
export function backup(s) {
  const { version, stage } = s;
  const key = 'salon:' + stage + ':last-file';
  let prepared;
  try { prepared = JSON.parse(localStorage.getItem(key)); } catch { /* Older digest or storage disabled. */ }
  const file = h('input', { type: 'file', accept: '.salon' });
  const result = h('div', { role: 'status' });
  const progress = h('div', { role: 'status' });
  const save = action('Stáhnout šifrovanou zálohu', async () => {
    const nonce = crypto.randomUUID();
    let after = 0, bytes = 0;
    const pages = [];
    progress.textContent = 'Připravuji soubor…';
    try {
      do {
        const page = await api('archive', { version, after, nonce });
        if (page.resultRevision !== version.result || page.next > version.count ||
            (version.count && page.next <= after)) throw new Error();
        pages.push(page.sealed);
        bytes += page.sealed.length;
        if (bytes > MAX_ARCHIVE_BYTES) throw problem('Příliš velká záloha.');
        after = page.next;
      } while (after < version.count);
      const blob = new Blob([JSON.stringify({ format: 'salon-journal-1', nonce, pages })]);
      const hash = await digest(blob);
      download(blob, 'salon-' + stage + '-' + Date.now() + '.salon');
      prepared = { hash, nonce };
      try { localStorage.setItem(key, JSON.stringify(prepared)); } catch { /* Verify in this tab. */ }
      result.replaceChildren();
      progress.textContent = 'Soubor připraven. Vyberte stažený soubor ke kontrole.';
    } catch (error) { progress.textContent = 'Záloha není ověřená.'; throw error; }
  }, 'primary');
  file.onchange = () => result.replaceChildren();
  const check = action('Ověřit soubor', async () => {
    const selected = file.files[0];
    const candidate = prepared;
    if (!selected || !candidate?.hash) throw problem('Vyberte poslední zálohu vytvořenou v tomto prohlížeči.');
    const equal = await digest(selected) === candidate.hash;
    if (selected !== file.files[0] || candidate !== prepared) return;
    if (!equal) return result.replaceChildren(notice('Soubor se neshoduje.'));
    await api('verify-backup', { nonce: candidate.nonce, version });
    if (selected === file.files[0] && candidate === prepared) {
      progress.textContent = '';
      result.replaceChildren(notice('Soubor je shodný s připravenou zálohou.', true));
    }
  });
  return [card('Záloha evidence', row('Naposledy připraveno ve správě', when(s.backup?.at)),
    row('Ověření staženého souboru', when(s.backup?.verified)),
    row('Záznamů na serveru', version.count), note('Nejprve ověřte uložení prodejů na telefonu. Příprava souboru nepotvrzuje jeho uložení.'),
    save, progress, field('Poslední soubor z tohoto prohlížeče', file), check, result),
  card('Kontrola a obnova', text('Úplnou kontrolu obsahu spusťte na počítači vlastníka ze složky cloudflare.'),
    command(stage, 'audit'), text('Pro čitelnou kopii v Excelu použijte příkaz níže. Pokladna zůstane beze změny.'),
    command(stage, 'recover'))];
}
