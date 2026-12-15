export function el(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children.flat(Infinity).filter(child => child != null));
  return node;
}

const paths = {
  search: 'M20 20l-5-5 M17 10a7 7 0 1 1-14 0a7 7 0 0 1 14 0',
  arrow: 'M5 12h14m-6-6 6 6-6 6', next: 'm9 5 7 7-7 7',
  expand: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
  collapse: 'M9 4v5H4m11-5v5h5m0 6h-5v5m-6 0v-5H4',
  play: 'm8 5 11 7-11 7z', pause: 'M8 5v14m8-14v14',
  plus: 'M5 12h14m-7-7v14', minus: 'M5 12h14',
  close: 'm6 6 12 12M18 6 6 18',
  layers: 'm3 8 9-5 9 5-9 5zm0 5 9 5 9-5m-18 5 9 5 9-5',
  check: 'm5 12 4 4L19 6', alert: 'M12 6v7m0 3v1',
  pulse: 'M2 12h5l3-7 4 14 3-7h5', branch: 'M7 6v12m0-6q9 0 10-6m-8-1a2 2 0 1 1-4 0 2 2 0 0 1 4 0m10 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  last: 'm8 5 7 7-7 7m11-14v14', aperture: 'M12 3v3m9 6h-3m-6 9v-3m-9-6h3m11 0a5 5 0 1 1-10 0 5 5 0 0 1 10 0',
};
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'glyph');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', paths[name]);
  svg.append(path);
  return svg;
}
export function button(className, label, action, ...children) {
  const node = el('button', className, children.length ? children : label);
  node.type = 'button';
  node.setAttribute('aria-label', label);
  node.title = label;
  node.addEventListener('click', action);
  return node;
}
export function link(text, route) {
  const anchor = el('a', 'text-link', text, icon('arrow'));
  anchor.href = '#' + route;
  return anchor;
}
export const eyebrow = text => el('h2', 'eyebrow', text);
export const note = text => el('p', 'subtle', text);
export const number = value => Number.isFinite(value) ? value.toLocaleString('en-US') : 'Unknown';
const dates = options => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...options });
const clockFormat = dates({hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const dayFormat = dates({day:'2-digit',month:'short',year:'numeric'});
export const clock = value => Number.isFinite(value) ? clockFormat.format(value) : 'Unknown';
export const day = value => Number.isFinite(value) ? dayFormat.format(value) : 'Unknown date';
export const stamp = value => Number.isFinite(value) ? day(value) + ' · ' + clock(value) + ' UTC' : 'Unknown';
export const words = value => typeof value === 'string' ? value.replaceAll(/[-_]/g, ' ') : 'unknown';
export const human = value => words(value).replace(/^./, char => char.toUpperCase());
export const ready = value => value === true ? 'Ready' : value === false ? 'Unready' : 'Unknown';
export function facts(rows) {
  return el('dl', 'fact-list', rows.map(([label, value]) =>
    el('div','fact-row', el('dt','',label),el('dd','',value ?? 'Unknown'))));
}
