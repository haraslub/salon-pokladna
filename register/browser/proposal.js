import { catalogue, changingSettings, post, profile } from './connection.js';
import { money } from './money.js';
import { receivingAccount } from './qr-tools.js';
import { back, box, button, heading, notice, reviewed, text, title } from './ui.js';

function details({ seller, iban }) {
  return [text(seller.name), text(seller.address), text('IČO ' + seller.ico),
    text(iban ? 'Účet ' + receivingAccount(iban).domestic : 'Bez QR plateb', 'bold')];
}

function prices({ items, favourites }) {
  return items.length ? items.map(item => text((favourites.includes(item.id) ? '★ ' : '') +
    item.name + ' · ' + money(item.price))) : [text('Prázdný ceník')];
}

export function changes({ go, state, current }) {
  const panel = box('stack', text('Načítám návrh…'));
  const close = () => location.reload();
  const fail = () => panel.replaceChildren(notice('Změnu ověřte po obnovení pokladny.', 'attention'),
    button('Obnovit pokladnu', close));
  const read = async (path, body = {}) => {
    const response = await post('./api/' + path, { register: profile.register, ...body });
    if (!response.ok) throw new Error();
    return response.json();
  };
  async function load() {
    const { offer } = await read('proposal');
    if (!offer) return panel.replaceChildren(text('Žádná změna nečeká.'));
    const book = offer.kind === 'prices';
    const render = book ? prices : details;
    const decide = async accept => {
      if (!panel.isConnected || !await current() || !panel.isConnected) return fail();
      panel.replaceChildren(text('Chvilku prosím…'));
      if (accept && !book) changingSettings();
      const reply = await read('decision', { id: offer.id, accept, count: state.entries.length });
      if (accept && book) {
        if (reply.id !== offer.id || !await current()) return fail();
        const { localData } = await import('./storage.js');
        await localData({ ...state, ...reply.after });
      }
      close();
    };
    const currentData = book ? catalogue(state) : { seller: profile.seller, iban: profile.iban };
    const stale = JSON.stringify(currentData) !== JSON.stringify(offer.before);
    const locked = stale || state.draft.lines.length || state.cashRefund || state.entries.length !== profile.count;
    const approve = button('Pokračovat', () => approve.replaceWith(reviewed('Potvrdit změnu',
      () => decide(true).catch(fail))), 'primary');
    panel.replaceChildren(heading(book ? 'Ceník' : 'Údaje prodejce a QR platby'),
      box('sheet', heading('Nyní'), render(offer.before)),
      box('sheet', heading('Návrh'), render(offer.after)),
      locked ? notice('Nejdřív dokončete prodej a počkejte na uložení změn.', 'attention') :
        notice(book ? 'Zkontrolujte ceny i oblíbené položky.' : 'Účet porovnejte se svou bankou. Při neshodě změnu odmítněte.', 'attention'),
      ...(!locked ? [approve] : []), button('Odmítnout návrh', () => decide(false).catch(fail)));
  }
  load().catch(fail);
  return [back(() => go('tools')), title('Změny od správce'), panel];
}
