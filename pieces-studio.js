// Second Look: "Studio", the app's own piece set. Turned-wood shapes with soft two-tone shading,
// drawn for this project. License: GPL-3.0-or-later.

// The foot every piece stands on, then one body per piece, in a 100 x 100 box.
const FOOT = w => `<path d="M${50 - w} 88Q${50 - w} 81 ${50 - w + 5} 79H${50 + w - 5}Q${50 + w} 81 ${50 + w} 88Z"/>`;
const RING = (w, y, h = 5) => `<rect x="${50 - w}" y="${y}" width="${2 * w}" height="${h}" rx="${h / 2}"/>`;
const BODY = {
  P: `<path d="M35 79C41 72 44 62 44.5 51H55.500C56 62 59 72 65 79Z"/>${RING(12, 47)}<circle cx="50" cy="35.5" r="12.5"/>${FOOT(20)}`,
  R: `<path d="M32 79C37 70 38.5 58 38.5 41H61.500C61.5 58 63 70 68 79Z"/><path d="M30.5 20H39V26.500H45.500V20H54.500V26.500H61V20H69.500V34Q69.5 40 63.5 41H36.500Q30.5 40 30.5 34Z"/>${FOOT(25)}`,
  N: `<path d="M31 79C31 66 40 60 45 49C39.5 50.5 37.5 55 32.5 57.500C27 59.5 22.5 54.5 23.5 50C26 43 31.5 37 34 29.500C35.5 25 38.5 22 42 20.500L42.5 11.500L51 18C66 21 75 36 73.5 56C73 66 70 73 70 79Z"/>${FOOT(25)}`,
  B: `<path d="M34 79C41 72 44 64 44.5 54H55.500C56 64 59 72 66 79Z"/>${RING(13, 50)}<path d="M50 18.500C59 26 64.5 33 64 40.500C63.7 46 60 50 55 51H45C40 50 36.3 46 36 40.500C35.5 33 41 26 50 18.500Z"/><circle cx="50" cy="14.5" r="4.6"/>${FOOT(23)}`,
  Q: `<path d="M32 79C39 71 41 62 41 50H59C59 62 61 71 68 79Z"/>${RING(15.5, 47)}<path d="M37.5 47L28 24.500L37.5 31.500L42 20.500L50 29.500L58 20.500L62.5 31.500L72 24.500L62.5 47Z"/><circle cx="50" cy="19" r="5"/>${FOOT(26)}`,
  K: `<path d="M32 79C39 71 41 62 41 50H59C59 62 61 71 68 79Z"/>${RING(15.5, 47)}<path d="M37 47L32.5 28.500Q41 23.5 50 23.500T67.5 28.500L63 47Z"/><path d="M47.2 23.500V18.500H41.800V13H47.200V7.500H52.800V13H58.200V18.500H52.800V23.500Z"/>${FOOT(26)}`,
};
// Lines carved into the piece, and the knight's eye.
const CARVE = {
  P: '', R: '<path d="M38.5 46H61.5"/>', B: '<path d="M52.5 27.500L46.5 37.5"/>',
  N: '<path d="M52 24C62 31 65.5 43 63 57"/><path d="M29.5 52.500l2.8-1.6"/>',
  Q: '<path d="M39.5 42H60.5"/>', K: '<path d="M37.5 41.500Q50 38.5 62.5 41.5"/>',
};
const TONE = {
  w: { a: '#fffdf7', b: '#e9dfcb', s: '#3b3128', c: '#8c7b66', hi: '#ffffff', ho: .9 },
  b: { a: '#55504b', b: '#26221f', s: '#0f0d0c', c: '#a89c8d', hi: '#ffffff', ho: .2 },
};
export function drawStudio(color, type) {
  const t = TONE[color], id = 's' + color + type;
  return `<defs><linearGradient id="${id}" x1=".15" y1="0" x2=".7" y2="1"><stop offset="0" stop-color="${t.a}"/><stop offset="1" stop-color="${t.b}"/></linearGradient></defs>`
    + `<ellipse cx="50" cy="89" rx="28" ry="4" fill="#000" opacity=".22"/>`
    + `<g stroke="${t.s}" stroke-width="5" stroke-linejoin="round" fill="${t.s}">${BODY[type]}</g>`
    + `<g fill="url(#${id})">${BODY[type]}</g>`
    + `<g fill="none" stroke="${t.s}" stroke-width="1.3" opacity="${color === 'w' ? .55 : .9}">${BODY[type]}</g>`
    + `<g fill="none" stroke="${t.c}" stroke-width="2.4" stroke-linecap="round">${CARVE[type]}</g>`
    + (type === 'N' ? `<circle cx="41.5" cy="32.5" r="2.5" fill="${color === 'w' ? t.s : '#e9dfcb'}"/>` : '')
    + `<path d="M31 83.500H46" stroke="${t.hi}" stroke-width="2" stroke-linecap="round" opacity="${t.ho}"/>`;
}
