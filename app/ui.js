import { icon } from './icons.js';
import { money } from './money.js';

export function h(tag, props, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value == null) continue;
    if (key === 'class') node.className = value;
    else if (key.startsWith('aria-') || key === 'role') node.setAttribute(key, value);
    else node[key] = value;
  }
  for (const child of children.flat(Infinity)) {
    if (child != null && typeof child !== 'boolean') node.append(child);
  }
  return node;
}

export const box = (style, ...children) => h('div', { class: style }, children);
export const span = (style, ...children) => h('span', { class: style }, children);
export const text = (value, style) => h('p', { class: style }, value);
export const title = value => h('h1', { tabIndex: -1 }, value);
export const heading = value => h('h2', {}, value);
export const button = (label, onclick, style = '', props) =>
  h('button', { type: 'button', class: style, onclick, ...props }, label);
// A fast Tab must still reach a newly displayed confirmation. Native
// disabled would remove that stop from keyboard and switch navigation.
export function indicateTapDelay(control, delay) {
  control.setAttribute('aria-disabled', 'true');
  const keyboardFocus = () => {
    if (control.matches(':focus-visible')) control.removeAttribute('aria-disabled');
  };
  // Focus can arrive programmatically before the guard is installed, or
  // while the browser is still in touch mode. A fresh key press is an
  // intentional activation. Holding the key down must not release it.
  const activation = event => {
    if (!event.repeat && !event.isComposing && (event.key === 'Enter' || event.key === ' ')) {
      control.removeAttribute('aria-disabled');
    }
  };
  control.addEventListener('focus', keyboardFocus);
  control.addEventListener('keydown', activation);
  setTimeout(() => {
    control.removeEventListener('focus', keyboardFocus);
    control.removeEventListener('keydown', activation);
    control.removeAttribute('aria-disabled');
  }, delay);
}

export function guardSecondTap(control, blocked) {
  indicateTapDelay(control, 400);
  const skip = event => {
    // Keyboard activation has no tap count. A subsequent touch at the
    // same location stays blocked even if the user moved focus first.
    if (!event.detail && !control.hasAttribute('aria-disabled')) return;
    blocked?.();
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  control.addEventListener('click', skip, true);
  setTimeout(() => control.removeEventListener('click', skip, true), 400);
}

export function reviewed(label, onclick, style = 'primary') {
  const control = button(label, onclick, style);
  control.dataset.review = '';
  return control;
}
export const back = (onclick, label = 'Zpět') => button([icon('back'), label], onclick, 'plain back');
export const priceClass = amount => money(amount).length >= 10 ? 'long-price' : '';
// A discounted item and another copy at full price remain separate lines.
// TalkBack's controls list must identify which one will change.
export function lineLabel(lines, index) {
  const { name, price } = lines[index];
  if (!lines.some((line, i) => i !== index && line.name === name)) return name;
  return name + ' · ' + money(price) + ' za kus · položka ' + (index + 1);
}
export const row = (label, amount, style = '') =>
  box('row ' + style, span('', label), h('strong', { class: priceClass(amount) }, money(amount)));
export const roundingRow = amount => amount ? row('Zaokrouhlení', amount, 'hint') : null;
export const notice = (message, style = 'positive') =>
  box('notice ' + style, icon(style === 'positive' ? 'check' : 'warning'), span('', message));

const saving = line => line.originalPrice && 'Sleva ' + money((line.originalPrice - line.price) * line.qty);
export const reduction = line => line.originalPrice && text(saving(line), 'discount');

export function itemDetail(line, sign) {
  return {
    name: line.name + (line.partial ? ' · část' : ''),
    discount: saving(line),
    quantity: line.qty + ' × ' + money(line.price),
    amount: sign * line.qty * line.price
  };
}

export function itemLines(lines, sign = 1) {
  return lines.map(line => itemRow(itemDetail(line, sign)));
}

export function itemRow(item) {
  return box('item-line', box('line-name', item.name),
    item.discount && text(item.discount, 'discount'), row(item.quantity, item.amount));
}

export function nameField(label, props) {
  return h('label', { class: 'field' }, label,
    h('input', { id: 'name', name: 'name', type: 'text', maxLength: 60, autocomplete: 'off',
      enterKeyHint: 'next', ...props, onkeydown(event) {
        if (event.key === 'Enter' && !event.isComposing) {
          event.preventDefault();
          event.currentTarget.form.elements.namedItem('price').focus();
        }
      } }));
}

export function priceField(label, value = '') {
  return h('label', { class: 'field' }, label,
    h('input', { id: 'price', name: 'price', type: 'text', inputMode: 'decimal', autocomplete: 'off',
      enterKeyHint: 'done', value, placeholder: '0,00', required: true }));
}

export function form(children, submitLabel, onsubmit) {
  // A self-contained review can run in a reader without form navigation.
  // Read its fields locally, with no submission or outbound request.
  if (document.body.dataset.demo === 'local') {
    const fields = h('form', { class: 'stack', noValidate: true }, children);
    const accept = () => onsubmit(new FormData(fields));
    fields.append(button(submitLabel, accept, 'primary'));
    fields.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.defaultPrevented && !event.isComposing &&
          event.target instanceof HTMLInputElement && event.target.type === 'text') {
        event.preventDefault();
        accept();
      }
    });
    return fields;
  }
  return h('form', {
    class: 'stack', noValidate: true,
    onsubmit(event) {
      event.preventDefault();
      onsubmit(new FormData(event.currentTarget));
    }
  }, children, button(submitLabel, null, 'primary', { type: 'submit' }));
}
