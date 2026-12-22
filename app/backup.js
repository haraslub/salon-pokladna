import { trial } from './mode.js';
import { archive, emptyPhone, maxBytes, unpack } from './archive.js';
import { clock, day } from './money.js';
import { download } from './download.js';
import { back, box, button, h, heading, notice, reviewed, text, title } from './ui.js';

function downloadBackup(data) {
  const content = new Blob([data], { type: 'application/json' });
  const name = 'salon-' + (trial ? 'zkouska-' : 'trenink-') + new Date().toISOString().slice(0, 10) + '.json';
  download(content, name);
}

export function backup({ state, go, save, current, dirty }) {
  const message = h('div', { role: 'status' });
  const panel = box('stack');
  const file = h('input', { type: 'file', hidden: true, accept: '.json,application/json' });
  const choose = button('Vybrat zálohu', () => file.click());
  const canRestore = emptyPhone(state);
  file.onchange = async () => {
    const input = file.files[0];
    file.value = '';
    if (!input || !canRestore) return;
    panel.replaceChildren();
    message.replaceChildren();
    choose.disabled = true;
    try {
      if (input.size > maxBytes) throw new Error();
      const saved = unpack(await input.text(), trial);
      const copy = saved.state;
      const accept = reviewed('Obnovit ze zálohy', async () => {
        accept.disabled = choose.disabled = true;
        try {
          if (trial) {
            message.replaceChildren(text('Ověřuji záznamy…'));
            await trial.checkBackup(copy);
          }
          if (accept.isConnected) await save({ type: 'restore', state: copy }, 'restored');
        } catch {
          message.replaceChildren(notice('Zálohu nelze ověřit. Zkontrolujte připojení a použijte poslední zálohu.', 'danger'));
        } finally { accept.disabled = choose.disabled = false; }
      });
      const question = h('h2', { tabIndex: -1 }, 'Obnovit tuto zálohu?');
      panel.replaceChildren(question,
        text(day(saved.saved) + ' · ' + clock(saved.saved)),
        text('Položky v ceníku · ' + copy.items.length),
        text('Záznamy v přehledu · ' + copy.entries.length),
        ...(copy.draft.lines.length ? [text('Také rozdělaný prodej.')] : []),
        ...(trial ? [text('Záznamy porovnáme s testem. Žádný prodej neodešleme.')] : []),
        accept, button('Neobnovovat', () => go('tools')));
      if (question.isConnected) question.focus();
    } catch {
      message.replaceChildren(notice('Tato záloha sem nepatří nebo je poškozená.', 'danger'));
    } finally { choose.disabled = false; }
  };
  return [
    back(() => go('tools')), title('Záloha a obnova'),
    text('Uložte si ceník, prodeje i rozdělaný prodej do souboru.'),
    button('Stáhnout zálohu', async event => {
      const control = event.currentTarget;
      control.disabled = true;
      try {
        if (dirty) {
          message.replaceChildren(notice('Nejdřív uložte rozdělaný prodej. Nezavírejte Salon.', 'attention'));
          return;
        }
        if (!await current()) {
          message.replaceChildren(notice('Záznamy se změnily. Obnovte stránku a zkuste to znovu.', 'attention'));
          return;
        }
        if (!control.isConnected) return;
        if (trial && !trial.allAccepted(state)) {
          message.replaceChildren(notice('Nejdřív vyčkejte na potvrzení testu EET.', 'attention'));
          return;
        }
        downloadBackup(archive(state, trial));
        message.replaceChildren(text('Zkontrolujte soubor ve stažených souborech. Uschovejte ho v bezpečí.'));
      } catch {
        message.replaceChildren(notice('Zálohu nejde uložit. Požádejte o pomoc.', 'danger'));
      } finally { control.disabled = false; }
    }, 'primary'), message, heading('Na novém telefonu'),
    canRestore ? [file, choose, panel] : text('Obnovit lze jen do prázdného Salonu. Tady už máte vlastní data.')
  ];
}

export function restored({ go, state }) {
  return [
    title('Záloha obnovena'),
    notice('Ceník i prodeje jsou uložené.'),
    trial && text('Používejte už jen tento telefon.'),
    button('Přejít k prodeji', () => go(state.draft.method ? 'confirm' : 'sale'), 'primary'),
    button('Ukázat přehled', () => go('overview'))
  ];
}
