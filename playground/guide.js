import { back, box, button, h, heading, span, text, title } from './ui.js';
import { icon } from './icons.js';

export function guide({ go, route }) {
  const label = value => h('strong', {}, value);
  const step = (...parts) => h('li', {}, parts);
  return [
    back(() => go(route.fromHelp ? 'help' : 'practice')), h('article', { class: 'guide guide-trial stack' },
      box('guide-logo', icon('lotus'), 'Salon · Zkouška EET'),
      title('Jak na prodej'),
      text('Jen na zkoušku. Částka jde do testu Finanční správy.'),
      h('section', { class: 'sheet stack' },
        heading('Ošetření za hotové'),
        h('ol', {},
          step('Klepněte na ', label('Ošetření'), '.'),
          step('Vyberte ', label('Hotově'), '.'),
          step('Sedí ', label('800 Kč'), '? Klepněte na ', label('Potvrdit prodej'), '.')),
        box('notice positive', icon('check'), span('', label('Test EET potvrzen'), ' znamená, že test přijal záznam o prodeji.'))),
      h('section', { class: 'stack' },
        heading('Zkouška QR platby'),
        h('p', {}, 'Nejdřív nastavte účet v části ', label('Nastavení → Správa'), '. Po volbě ', label('QR'), ' ověřte částku a účet pod kódem. Nic neposílejte. Zvolte ', label('Zpět'), '.')),
      h('section', { class: 'sheet stack' },
        heading('Když se spletete'),
        h('p', {}, 'Před potvrzením zvolte ', label('Upravit prodej'), '.'),
        h('p', {}, 'Po potvrzení vyberte prodej v části ', label('Účtenky'), ' a klepněte na ', label('Další'), '.'),
        h('ol', {},
          step('Zvolte ', label('Opravit cenu'), ' a napište správnou cenu.'),
          step('Klepněte na ', label('Zkontrolovat opravu'), '.'),
          step('Sedí nová částka? Zvolte ', label('Potvrdit opravu'), '.'))),
      h('section', { class: 'stack' },
        heading('Na konci dne'),
        h('p', {}, label('Účtenky'), ' ukazují dnešní tržbu. Každý prodej se posílá hned.'),
        h('p', {}, label('Nastavení → Správa'), ' nabízí kontrolu dne i ', label('Export pro účetní'), '.')),
      h('section', { class: 'stack' },
        heading('Když test čeká'),
        h('p', {}, label('Prodej nezadávejte znovu.'), ' Obnovte připojení. Když to nepomůže, klepněte dole na ', label('Pomoc'), '.'))),
    button('Zpět k prodeji', () => go('sale'), 'primary'),
    button([icon('print'), 'Vytisknout návod'], () => window.print())
  ];
}
