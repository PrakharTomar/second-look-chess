// Second Look: piece sets. Classic is cburnett's set (see pieces-classic.js); the rest are drawn for this project.
import { CLASSIC } from './pieces-classic.js';
import { drawStudio } from './pieces-studio.js';
// License: GPL-3.0-or-later.

const BASE = '<rect x="27" y="67" width="46" height="9" rx="4"/><rect x="20" y="75" width="60" height="12" rx="6"/>';
const SHAPES = {
  P: '<path d="M37 68C37 57 42 51 44 47H56C58 51 63 57 63 68Z"/><rect x="37" y="42" width="26" height="7" rx="3.5"/><circle cx="50" cy="30" r="12"/>',
  R: '<path d="M34 68L37 37H63L66 68Z"/><rect x="33" y="56" width="34" height="5" rx="2.5"/><path d="M30 17H39V24H45V17H55V24H61V17H70V33Q70 38 65 38H35Q30 38 30 33Z"/>',
  B: '<path d="M38 68C38 58 41 52 43 48H57C59 52 62 58 62 68Z"/><rect x="36" y="43" width="28" height="7" rx="3.5"/><path d="M50 14C62 23 66 31 62 40Q50 45 38 40C34 31 38 23 50 14Z"/><path d="M55 23L47 33" fill="none"/><circle cx="50" cy="11" r="4.5"/>',
  N: '<path d="M31 68C31 57 36 49 45 43C40 43 35 46 31 47C26 48 22 44 24 39L39 23C41 17 45 13 51 12L53 5L58 12C68 15 75 27 73 44C72 54 67 60 67 68Z"/><path d="M59 15C65 23 67 34 65 46" fill="none"/><circle cx="48" cy="24" r="2.6" class="e"/>',
  Q: '<path d="M34 68L28 30L37 45L39 24L45 43L50 19L55 43L61 24L63 45L72 30L66 68Z"/><rect x="33" y="57" width="34" height="5" rx="2.5"/><circle cx="28" cy="28" r="4.2"/><circle cx="39" cy="22" r="4.2"/><circle cx="50" cy="17" r="4.2"/><circle cx="61" cy="22" r="4.2"/><circle cx="72" cy="28" r="4.2"/>',
  K: '<path d="M34 68C30 53 32 42 40 37Q50 32 60 37C68 42 70 53 66 68Z"/><rect x="33" y="56" width="34" height="5" rx="2.5"/><path d="M41 37Q50 27 59 37Z"/><path d="M47 6H53V12H59V18H53V29H47V18H41V12H47Z"/>',
};

// Each set: name, and how one piece is drawn.
export const PIECE_SETS = {
  studio: { name: 'Studio', draw: drawStudio, box: '5.5 5 89 89' },
  classic: { name: 'Classic', raw: (color, type) => CLASSIC[color + type] },
  facet: {
    name: 'Facet',
    draw(color, type) {
      const c = color === 'w'
        ? { a: '#ffffff', b: '#e4ddd0', s: '#2a2f3d', e: '#2a2f3d', g: 'rgba(255,255,255,.9)' }
        : { a: '#5b6476', b: '#1b2029', s: '#07090d', e: '#c9d4ea', g: 'rgba(255,255,255,.22)' };
      const id = 'f' + color + type;
      return `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stop-color="${c.a}"/><stop offset="1" stop-color="${c.b}"/></linearGradient></defs>`
        + `<ellipse cx="50" cy="90" rx="31" ry="4.5" fill="rgba(0,0,0,.28)"/>`
        + `<g fill="url(#${id})" stroke="${c.s}" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round">${SHAPES[type]}${BASE}</g>`
        + `<path d="M25 79H48" stroke="${c.g}" stroke-width="2.2" stroke-linecap="round"/><style>.e{fill:${c.e};stroke:none}</style>`;
    },
  },
  flat: {
    name: 'Flat',
    draw(color, type) {
      const c = color === 'w' ? { f: '#f8f6f1', s: '#3a3f4b', e: '#3a3f4b' } : { f: '#353a45', s: '#15171c', e: '#e9edf5' };
      return `<g fill="${c.f}" stroke="${c.s}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round">${SHAPES[type]}${BASE}</g><style>.e{fill:${c.e};stroke:none}</style>`;
    },
  },
  bold: {
    name: 'Bold',
    draw(color, type) {
      const w = color === 'w';
      return `<g fill="${w ? '#ffffff' : '#1c1f26'}" stroke="#1c1f26" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">${SHAPES[type]}${BASE}</g>`
        + (w ? '' : `<g fill="none" stroke="#f3f5fa" stroke-width="2.2" stroke-linecap="round"><path d="M30 81H70"/><path d="M34 71H66"/></g>`)
        + `<style>.e{fill:${w ? '#1c1f26' : '#f3f5fa'};stroke:none}</style>`;
    },
  },
  ink: {
    name: 'Ink',
    draw(color, type) {
      const c = color === 'w' ? { f: '#ffffff', s: '#111111', e: '#111111' } : { f: '#111111', s: '#111111', e: '#ffffff' };
      return `<g fill="${c.f}" stroke="${c.s}" stroke-width="3.6" stroke-linejoin="round" stroke-linecap="round">${SHAPES[type]}${BASE}</g>`
        + (color === 'b' ? `<path d="M31 81H69" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/>` : '')
        + `<style>.e{fill:${c.e};stroke:none}</style>`;
    },
  },
  glyph: {
    name: 'Glyph',
    draw(color, type) {
      const w = color === 'w';
      const letter = { K: 'K', Q: 'Q', R: 'R', B: 'B', N: 'N', P: 'P' }[type];
      return `<circle cx="50" cy="52" r="36" fill="${w ? '#fbfaf7' : '#262a33'}" stroke="${w ? '#3a3f4b' : '#0d0f13'}" stroke-width="3.5"/>`
        + `<circle cx="50" cy="52" r="29" fill="none" stroke="${w ? '#c9c3b6' : '#4a5160'}" stroke-width="2"/>`
        + `<text x="50" y="66" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="700" font-size="40" fill="${w ? '#262a33' : '#f3f5fa'}">${letter}</text>`;
    },
  },
};

export function pieceSvg(set, color, type) {
  const s = PIECE_SETS[set] || PIECE_SETS.classic;
  if (s.raw) return s.raw(color, type);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${s.box || '0 0 100 100'}">${s.draw(color, type)}</svg>`;
}
export const pieceUrl = (set, color, type) => `url('data:image/svg+xml,${encodeURIComponent(pieceSvg(set, color, type)).replace(/'/g, '%27')}')`;

let styleEl = null;
export function installPieceStyles(set = 'classic') {
  let css = '';
  for (const c of ['w', 'b']) for (const t of 'PNBRQK') css += `.pc.${c}${t}{background-image:${pieceUrl(set, c, t)}}\n`;
  if (!styleEl) { styleEl = document.createElement('style'); document.head.appendChild(styleEl); }
  styleEl.textContent = css;
}
