import { change, KINDS } from '../app/model.js';
import { priceInput, InputError } from '../app/money.js';
import { receivingAccount } from '../payments/qr.js';
import { priceChanges } from '../register/browser/differences.js';
import { api } from './api.js';
import { action, actions, box, button, card, command, confirm, field, h, input, money, note, notice,
  problem, row, select, text, when } from './ui.js';

const instructions = 'V telefonu otevřete Nastavení → Správa → Změny od správce a zkontrolujte návrh.';
async function pending({ id }) {
  const offer = await api('pending', { id });
  const panels = offer.kind === 'prices' ?
    priceChanges(offer.before, offer.after, money).map(({ favourites, items }) =>
      [note('Oblíbené'), favourites.length ? favourites.map(value => text(value)) : text('Bez oblíbených'),
        items.length > 0 && note('Změny v ceníku'), items.map(value => text(value))]) :
    [offer.before, offer.after].map(({ seller, iban }) =>
      [text(seller.name), text(seller.address), text(iban ? receivingAccount(iban).domestic : 'Bez QR plateb')]);
  return [notice(instructions), card('Při přípravě návrhu', panels[0]), card('Návrh', panels[1]),
    offer.applying ? notice('Telefon změnu schválil. Dokončete ji na telefonu a nechte pokladnu otevřenou.') :
      confirm('Stáhnout návrh zpět', 'Odebrat nepotvrzený návrh z telefonu?', async () => {
        await api('withdraw', { id });
        location.reload();
      }, 'danger')];
}

function submit(s, kind, value) {
  return confirm('Poslat návrh do telefonu', 'Změna se projeví až po potvrzení v telefonu.', async () => {
    await api('propose', { version: s.version, kind, after: value() });
    location.reload();
  });
}

export async function settings(s) {
  if (s.pending) return pending(s.pending);
  const { seller, iban } = await api('book', { version: s.version });
  const name = input(seller.name);
  const address = input(seller.address);
  const bank = input(receivingAccount(iban)?.domestic ?? '');
  const verify = input();
  const values = () => {
    const number = bank.value.trim();
    const account = receivingAccount(number);
    if (number && !account) throw problem('Zkontrolujte české číslo účtu včetně kódu banky.');
    if (number && account.iban !== iban && receivingAccount(verify.value)?.iban !== account.iban) {
      throw problem('Nové číslo účtu zadejte znovu do druhého pole.');
    }
    return { seller: { name: name.value.trim(), address: address.value.trim(), ico: seller.ico },
      iban: account?.iban ?? null };
  };
  return [card('Údaje prodejce', field('Jméno nebo firma', name), field('Adresa', address), row('IČO', seller.ico),
    note('IČO zůstává stejné. Starší účtenky si ponechají původní údaje.')),
  card('Účet pro QR platby', field('Český účet nebo IBAN', bank), field('Při změně napište nový účet znovu', verify),
    note('Prázdné první pole vypne QR platby. Před potvrzením porovnejte účet s bankou.')),
  submit(s, 'settings', values)];
}

export async function prices(s) {
  if (s.pending) return pending(s.pending);
  const { catalogue, catalogueTag } = await api('book', { version: s.version });
  let draft = catalogue;
  const list = box('list');
  const editor = box('stack');
  const send = box('stack');
  function edit(item) {
    const kind = select(KINDS);
    if (item) { kind.value = item.kind; kind.disabled = true; }
    const name = input(item?.name);
    const price = input(item ? priceInput(item.price) : '');
    price.inputMode = 'decimal';
    const favourite = input('yes', 'checkbox');
    favourite.checked = draft.favourites.includes(item?.id);
    const save = action('Uložit do návrhu', () => {
      try {
        draft = change(draft, { type: 'saveItem', id: item?.id, name: name.value, kind: kind.value,
          price: price.value, favourite: favourite.checked });
      } catch (error) {
        if (error instanceof InputError) throw problem(error.field === 'replace' ?
          'Nejdřív odeberte jednu ze čtyř oblíbených položek.' : error.message);
        throw error;
      }
      render();
    }, 'primary');
    editor.replaceChildren(card(item ? 'Upravit položku' : 'Nová položka', field('Druh', kind),
      field('Název', name), field('Cena v Kč', price), field('V oblíbených', favourite),
      actions(save, button('Zrušit', render)), item && button('Odebrat z návrhu', () => {
        draft = change(draft, { type: 'deleteItem', id: item.id }); render();
      }, 'danger')));
    name.focus();
    send.hidden = true;
  }
  function render() {
    editor.replaceChildren();
    send.hidden = false;
    const favs = draft.favourites.map((id, i) => {
      const item = draft.items.find(v => v.id === id);
      return box('row', text((i + 1) + '. ' + item.name), i > 0 && button('Výš', () => {
        const ids = [...draft.favourites];
        [ids[i], ids[i - 1]] = [ids[i - 1], ids[i]];
        draft = change(draft, { type: 'reorder', group: 'favourites', ids });
        render();
      }));
    });
    send.replaceChildren(...(draft === catalogue ? [] : [notice('Rozpracovaný návrh. Před odchodem ho odešlete.'),
      submit({ version: { ...s.version, catalogueTag } }, 'prices', () => draft)]));
    list.replaceChildren(card('Oblíbené', favs.length ? favs : note('Vyberte až čtyři položky.')),
      ...Object.entries(KINDS).map(([kind, label]) => card(label,
        draft.items.filter(item => item.kind === kind).map(item =>
          button([item.name, h('strong', {}, money(item.price))], () => edit(item), 'entry')))));
  }
  render();
  return [actions(button('Přidat položku', () => edit()), note('Klepněte na položku pro změnu ceny.')), editor, send, list];
}

export async function access(s) {
  const { operator, administrator } = await api('access');
  const { paused, version } = s.stop;
  return [card('Povolené účty Google', row('Správce', administrator), row('Obsluha', operator),
    note('Správce může otevřít ukázku pokladny. Prodej i opravy vyžadují účet obsluhy a spárovaný telefon.')),
  card('Telefon č. ' + s.generation, row('Spárování', s.paired ? 'Ano' : 'Čeká'), row('Poslední spojení', when(s.seen)),
    row('Pozastavení správcem', paused ? 'Ano' : 'Ne'),
    note('Telefon bez internetu se o změně dozví až po připojení. Odesílání už uložených záznamů na serveru pokračuje.'),
    confirm(paused ? 'Uvolnit pokladnu' : 'Pozastavit prodej',
      paused ? 'Uvolnit blokaci? Obsluha poté znovu otevře pokladnu. Ostatní omezení zůstanou v platnosti.' :
        'Zablokovat nové prodeje na serveru a při dalším spojení telefonu?',
      async () => { await api('pause', { generation: s.generation, version, paused: !paused }); location.reload(); },
      paused ? 'primary' : 'danger')),
  card('Výměna telefonu', text('Připojte původní telefon, ověřte uložení všech prodejů a stáhněte zálohu. ' +
    'Při ztrátě pozastavte prodej a odvolejte přístup ztraceného zařízení.'),
    note('Na počítači vlastníka ve složce cloudflare povolte nový telefon. Původní telefon nemažte.'),
    command(s.stage, 'replace'), note('Na novém telefonu otevřete pokladnu jako obsluha a porovnejte poslední účtenku.'))];
}
