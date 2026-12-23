// Original line drawings. Icons are always decorative, next to a text label.
const paths = {
  phone: 'M6 3H3c-.7 0-1 .6-1 1.4A19 19 0 0 0 19.6 22c.8 0 1.4-.3 1.4-1v-4l-5-2-2 2a16 16 0 0 1-7-7l2-2-2-5Z',
  type: 'M2 19 8 4l6 15M4 14h8M22 11v8M22 15a3.5 4 0 1 1-7 0 3.5 4 0 1 1 7 0',
  gear: 'M9.6 2h4.8l.6 2.8 2.1 1.3 2.8-.9 2.3 4-2.1 2v2l2.1 2-2.3 4-2.8-.9-2.1 1.2-.6 2.5H9.6L9 19.5l-2.1-1.2-2.8.9-2.3-4 2.1-2v-2l-2.1-2 2.3-4 2.8.9L9 4.8ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0',
  logout: 'M10 3H4v18h6M9 12h12m-5-5 5 5-5 5',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 4.2 2.8Q12 12.4 12 14M12 17v.15',
  lotus: 'M12 2C7.2 7 9 11 12 14C15 11 16.8 7 12 2ZM2 7Q11 8 11 17Q2 16 2 7ZM22 7Q13 8 13 17Q22 16 22 7ZM2 16Q12 24 22 16',
  face: 'M5 10V8a7 7 0 0 1 11-5M4 10Q11 9 13 4Q13 8 20 10M5 10C5 17 9 21.5 12 21.5S19 17 19 10M8 12q1.2 1.4 2.4 0M13.6 12q1.2 1.4 2.4 0M10 17q2 1.3 4 0M19 1v6M16 4h6',
  jar: 'M4 10h16a1 1 0 0 1 1 1v2H3v-2a1 1 0 0 1 1-1ZM4 13v5q0 3 3 3h10q3 0 3-3v-5M10 17h4M7 10Q5 7 7.5 6Q14 5.5 15 2Q20 9 12 10',
  brow: 'M2 9Q13 1 22 8Q13 5 5 11Q3 12 2 9ZM4 14Q12 20 20 13M4 14l-2 2M8 16l-1 2.6M12 17v3M16 16l1.5 2.5M20 13l2 2',
  bottle: 'M10 7V4a2 2 0 1 1 4 0v3M8 10V7h8v3M9 10l-2 2v8q0 2 2 2h6q2 0 2-2v-8l-2-2ZM10 16h4',
  calculator: 'M6 2h12q2 0 2 2v16q0 2-2 2H6q-2 0-2-2V4q0-2 2-2ZM8 6h8v3H8ZM8 13h.2M12 13h.2M16 13h.2M8 17.5h.2M12 17.5h.2M16 17.5h.2',
  bag: 'M5 7h14l2 14H3L5 7ZM9 10V6a3 3 0 0 1 6 0v4',
  book: 'M12 6Q7 3 2 5v15q5-2 10 1q5-3 10-1V5q-5-2-10 1v15',
  stats: 'M4 3v18h17M9 16v-5M14 16V4M19 16V8',
  plus: 'M5 12h14M12 5v14',
  minus: 'M5 12h14',
  percent: 'M5 19 19 5M9 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M20 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
  close: 'M5 5l14 14M19 5 5 19',
  next: 'M9 5l7 7-7 7',
  back: 'M10 5l-7 7 7 7M3 12h18',
  down: 'M5 9l7 7 7-7',
  up: 'M5 15l7-7 7 7',
  star: 'M12 2l3.1 6.3L22 9.4l-5 4.9 1.2 7-6.2-3.4-6.2 3.4 1.2-7-5-4.9 6.9-1.1Z',
  cash: 'M2 6h20v12H2ZM15 12a3 3 0 1 1-6 0a3 3 0 0 1 6 0ZM5.5 12h.2M18.3 12h.2',
  qr: 'M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6M8 8h3v3H8ZM14 8h2v2M8 14v2h2M14 14h2v2',
  receipt: 'M5 3l2 1 2-1 3 1 3-1 2 1 2-1v18l-3-1-2 1-2-1-2 1-2-1-3 1ZM9 9h6M9 13h6M9 17h3',
  check: 'M4 12l5 5L20 6',
  wait: 'M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0M12 6v6l4 2',
  warning: 'M12 2L1.5 21h21ZM12 9v5M12 17v.2',
  undo: 'M3 10h12a6 6 0 0 1 0 12h-2M9 4l-6 6 6 6',
  print: 'M6 9V3h12v6M6 17H2v-7q0-1 1-1h18q1 0 1 1v7h-4M6 14h12v7H6ZM18 11.5h.2',
  share: 'M8 11l8-5M8 13l8 5M8 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0M22 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0M22 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  edit: 'M4 16L17 3l4 4L8 20l-5 1ZM14 6l4 4',
  sort: 'M7 3v18M3 7l4-4 4 4M17 3v18M13 17l4 4 4-4',
  trash: 'M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3M10 10v7M14 10v7'
};

export function icon(name, style = '') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'icon ' + style);
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', paths[name]);
  svg.append(path);
  return svg;
}
