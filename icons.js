// Second Look: move-label badges. Errors run red, strong moves run blue.
// License: GPL-3.0-or-later.

// [light, dark] for each label: one scale from red (blunder) to electric blue (brilliant).
export const TONES = {
  blunder:    ['#ff6b6b', '#d42a3a'],
  miss:       ['#ff7f9e', '#d43d6b'],
  mistake:    ['#ffa26b', '#e2612e'],
  inaccuracy: ['#ffd36b', '#e0a21c'],
  book:       ['#d8c3a5', '#9c8466'],
  forced:     ['#c3cad8', '#7f889c'],
  good:       ['#a6e3a1', '#5fae6e'],
  excellent:  ['#7ee8cf', '#25a88f'],
  best:       ['#79e0ff', '#1b9fd0'],
  great:      ['#8fb5ff', '#3567f0'],
  brilliant:  ['#7ff3ff', '#2346ff'],
};

const TEXT = { blunder: '??', mistake: '?', inaccuracy: '?!', great: '!', brilliant: '!!' };
const GLYPH = {
  best: '<path d="M20 9.6l3.1 6.4 7 .9-5.1 4.8 1.3 6.9L20 25.3l-6.3 3.3 1.3-6.9-5.1-4.8 7-.9z" fill="#fff"/>',
  excellent: '<path d="M11 20.5l4.2 4.2 7.6-8.4M18.8 24.7l1 1 7.6-8.4" fill="none" stroke="#fff" stroke-width="3.1" stroke-linecap="round" stroke-linejoin="round"/>',
  good: '<path d="M13 20.6l4.8 4.8 9.4-10.4" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>',
  book: '<path d="M11 13.8c3-1.3 6-1.2 9 .7v12.8c-3-1.9-6-2-9-.7zM29 13.8c-3-1.3-6-1.2-9 .7v12.8c3-1.9 6-2 9-.7z" fill="#fff"/>',
  forced: '<path d="M11.5 20h15M21.5 14l6 6-6 6" fill="none" stroke="#fff" stroke-width="3.3" stroke-linecap="round" stroke-linejoin="round"/>',
  miss: '<circle cx="20" cy="20" r="7.5" fill="none" stroke="#fff" stroke-width="2.6"/><path d="M14 26L26 14" stroke="#fff" stroke-width="3" stroke-linecap="round"/>',
};

let n = 0;
export function icon(cls) {
  const [a, b] = TONES[cls];
  const id = 'gx' + (n++);
  const gem = cls === 'brilliant';
  const shape = gem
    ? '<path d="M20 1.8L36 11v18L20 38.2 4 29V11z"/>'
    : '<circle cx="20" cy="20" r="18.2"/>';
  const t = TEXT[cls];
  const inner = GLYPH[cls] || `<text x="20" y="${t.length > 1 ? 25.4 : 26.2}" text-anchor="middle" font-family="Outfit,Inter,system-ui,sans-serif" font-weight="800" font-size="${t.length > 1 ? 15.5 : 19}" letter-spacing="-1.2" fill="#fff">${t}</text>`;
  return `<svg viewBox="0 0 40 40" width="100%" height="100%" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0.3" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>`
    + `<g fill="url(#${id})" stroke="rgba(255,255,255,.85)" stroke-width="2.2">${shape}</g>`
    + `<path d="M9 13.5Q20 5 31 13.5" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="2" stroke-linecap="round"/>`
    + (gem ? '<path d="M31.5 4.5l1 2.6 2.6 1-2.6 1-1 2.6-1-2.6-2.6-1 2.6-1z" fill="#fff"/>' : '')
    + inner + '</svg>';
}
