import { catalogue, changingSettings, post, profile } from './connection.js';
import { priceChanges } from './differences.js';
import { money } from './money.js';
import { receivingAccount } from './qr-tools.js';
import { back, box, button, guardSecondTap, heading, notice, reviewed, text, title } from './ui.js';

function details({ seller, iban }) {
  return [text(seller.name), text(seller.address), text('IČO ' + seller.ico),
    text(iban ? 'Účet ' + receivingAccount(iban).domestic : 'Bez QR plateb', 'bold')];
}

function prices({ items, favourites }) {
  return [heading('Oblíbené'), favourites.length ? favourites.map(value => text(value)) : text('Bez oblíbených'),
    items.length > 0 && heading('Změny v ceníku'), items.map(value => text(value))];
}

export function changes({ go, state, current, route }) {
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
    const [before, after] = book ? priceChanges(offer.before, offer.after, money).map(prices) :
      [details(offer.before), details(offer.after)];
    let deciding = false;
    const decide = async accept => {
      if (deciding) return;
      deciding = true;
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
    const actions = box('stack');
    function confirm(accept) {
      const control = reviewed(accept ? 'Potvrdit změnu' : 'Potvrdit odmítnutí',
        () => decide(accept).catch(fail), accept ? 'primary' : 'danger');
      // These controls are inserted without navigating to a new screen.
      guardSecondTap(control);
      actions.replaceChildren(button('Zpět k návrhu', options), control);
      control.focus({ preventScroll: true });
      control.scrollIntoView({ block: 'nearest' });
    }
    function options() {
      actions.replaceChildren(...(locked ? [] : [button(offer.applying ? 'Dokončit změnu' : 'Pokračovat',
        () => confirm(true), 'primary')]),
      ...(offer.applying ? [] : [button('Odmítnout návrh', () => confirm(false))]));
    }
    options();
    panel.replaceChildren(heading(book ? 'Ceník' : 'Údaje prodejce a QR platby'),
      box('sheet', heading(stale ? 'Při přípravě návrhu' : 'Nyní'), before),
      box('sheet', heading('Návrh'), after),
      stale ? notice('Údaje se změnily. Obnovte pokladnu a ověřte návrh se správcem.', 'attention') :
        locked ? notice('Nejdřív dokončete prodej a počkejte na uložení změn.', 'attention') :
          notice(book ? 'Zkontrolujte ceny i oblíbené položky.' : 'Účet porovnejte se svou bankou. Při neshodě změnu odmítněte.', 'attention'),
      actions);
  }
  load().catch(fail);
  return [back(() => go(route.fromSetup ? 'sale' : 'tools')), title('Změny od správce'), panel];
}
