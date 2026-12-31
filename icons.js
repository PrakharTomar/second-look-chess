// Second Look: move-label badges. One colour scale, from red (blunder)
// through orange, yellow and green to teal (brilliant); violet marks a great move.
// License: GPL-3.0-or-later.

// One flat fill per label, and the glyph colour that reads on it.
export const TONES = {
  blunder:    ['#e5484d', '#fff'],
  miss:       ['#ec5f3b', '#fff'],
  mistake:    ['#f08a2c', '#fff'],
  inaccuracy: ['#f2c335', '#2a2205'],
  book:       ['#a08a6c', '#fff'],
  forced:     ['#7d8597', '#fff'],
  good:       ['#86c45a', '#fff'],
  excellent:  ['#4cbf6b', '#fff'],
  best:       ['#22b394', '#fff'],
  great:      ['#8c6cf2', '#fff'],
  brilliant:  ['#14c9c3', '#fff'],
};

const TEXT = { blunder: '??', mistake: '?', inaccuracy: '?!', great: '!', brilliant: '!!' };
// Drawn on a 40 x 40 box, centred, in the label's glyph colour (G).
const GLYPH = {
  best: G => `<path d="M20 9.2l3.2 6.6 7.2.9-5.3 5 1.4 7.1L20 25.4l-6.5 3.4 1.4-7.1-5.3-5 7.2-.9z" fill="${G}" stroke="${G}" stroke-width="1.2" stroke-linejoin="round"/>`,
  excellent: G => `<path d="M12.5 21.5l5.2 5.2L28 14.5" fill="none" stroke="${G}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M27.5 24.5h5M30 22v5" stroke="${G}" stroke-width="2.4" stroke-linecap="round"/>`,
  good: G => `<path d="M12.8 20.8l5 5L27.6 15" fill="none" stroke="${G}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>`,
  book: G => `<path d="M10.5 13.6c3.2-1.4 6.3-1.2 9 .8v12.4c-2.7-2-5.8-2.2-9-.8zM29.5 13.6c-3.2-1.4-6.3-1.2-9 .8v12.4c2.7-2 5.8-2.2 9-.8z" fill="${G}"/>`,
  forced: G => `<path d="M12 20h15M21.5 14l6 6-6 6" fill="none" stroke="${G}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>`,
  miss: G => `<path d="M14.5 14.5l11 11M25.5 14.5l-11 11" stroke="${G}" stroke-width="3.6" stroke-linecap="round"/>`,
};

let n = 0;
export function icon(cls) {
  const [fill, G] = TONES[cls];
  const t = TEXT[cls];
  const inner = GLYPH[cls] ? GLYPH[cls](G)
    : `<text x="${t.length > 1 ? 19.3 : 20}" y="${t.length > 1 ? 27.6 : 28.6}" text-anchor="middle" font-family="Outfit,Inter,system-ui,sans-serif" font-weight="900" font-size="${t.length > 1 ? 22 : 25}" letter-spacing="${t.length > 1 ? -2.6 : 0}" fill="${G}" stroke="${G}" stroke-width=".6" stroke-linejoin="round">${t}</text>`;
  n++;
  return `<svg viewBox="0 0 40 40" width="100%" height="100%" aria-hidden="true">`
    + `<circle cx="20" cy="20" r="18.6" fill="${fill}" stroke="rgba(0,0,0,.28)" stroke-width="1.2"/>`
    + `<circle cx="20" cy="20" r="17.4" fill="none" stroke="rgba(255,255,255,.22)" stroke-width="1"/>`
    + inner + '</svg>';
}
