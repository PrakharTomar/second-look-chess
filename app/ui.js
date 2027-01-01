// Second Look: small building blocks shared by the views. License: GPL-3.0-or-later.
import { Chess } from '../lib/chess.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmtDay = t => { try { return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); } catch { return ''; } };

// A round badge with a player's initial, in a quiet colour that stays the same for the same name.
export function avatar(name, color = '') {
  const n = String(name || '?').trim() || '?';
  let h = 0; for (const c of n.toLowerCase()) h = (h * 31 + c.codePointAt(0)) % 360;
  const ch = [...n].find(c => /[\p{L}\p{N}]/u.test(c)) || '?';
  return `<span class="ava" style="--h:${h}" aria-hidden="true">${esc(ch.toUpperCase())}${color ? `<i class="side ${color}"></i>` : ''}</span>`;
}

// A small still picture of a position. Pieces reuse the board's own piece styles.
export function miniBoard(fen, { flipped = false, move = '' } = {}) {
  const rows = String(fen).split(' ')[0].split('/');
  let pcs = '';
  rows.forEach((row, r) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) { f += +ch; continue; }
      const x = flipped ? 7 - f : f, y = flipped ? 7 - r : r;
      pcs += `<i class="pc ${ch === ch.toUpperCase() ? 'w' : 'b'}${ch.toUpperCase()}" style="transform:translate(${x * 100}%,${y * 100}%)"></i>`;
      f++;
    }
  });
  let hl = '';
  for (const sq of [move.slice(0, 2), move.slice(2, 4)]) {
    if (!/^[a-h][1-8]$/.test(sq)) continue;
    let x = sq.charCodeAt(0) - 97, y = 8 - +sq[1];
    if (flipped) { x = 7 - x; y = 7 - y; }
    hl += `<b style="transform:translate(${x * 100}%,${y * 100}%)"></b>`;
  }
  return `<span class="mb" aria-hidden="true">${hl}${pcs}</span>`;
}

const finals = new Map();
// The position that best stands for a saved game: its turning point, else a mistake, else the end.
export function keyPosition(g) {
  if (g.key && g.key.fen) return g.key;
  const p = (g.puzzles || []).find(x => !g.side || x.color === g.side) || (g.puzzles || [])[0];
  if (p) return { fen: p.fen, uci: '' };
  if (!finals.has(g.id)) {
    let fen = new Chess().fen();
    try { const c = new Chess(); c.loadPgn(g.src.pgn); fen = c.fen(); } catch {}
    finals.set(g.id, { fen, uci: '' });
  }
  return finals.get(g.id);
}

export const I = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const ICON = {
  paste: I('<rect x="6" y="4" width="12" height="16" rx="1.5"/><path d="M9 4h6v3H9zM9 11h6M9 15h4"/>'),
  analysis: I('<rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M4 12h16M12 4v16"/>'),
  computer: I('<rect x="7" y="7" width="10" height="10" rx="1.5"/><path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4"/>'),
  target: I('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/>'),
  people: I('<circle cx="8" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M2.5 19c0-3 2.3-5 5.5-5s5.5 2 5.5 5M15.5 14.200c3.2-.6 6 1.3 6 4.3"/>'),
  bolt: I('<path d="M13 3L5 13.500h6L10 21l8-10.500h-6z"/>'),
  library: I('<path d="M5 4h4v16H5zM11 4h4v16h-4zM17.2 5.200l2.8.7-3.6 14.3-2.8-.7"/>'),
  stats: I('<path d="M4 20h16M7 16v-5M12 16V6M17 16v-8"/>'),
  gear: I('<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.600l2.1 2.100M16.3 16.300l2.1 2.100M18.4 5.600l-2.1 2.100M7.7 16.300l-2.1 2.1"/>'),
  arrow: I('<path d="M9 6l6 6-6 6"/>'),
  share: I('<path d="M12 15V4M8 8l4-4 4 4M5 13v6h14v-6"/>'),
  cloud: I('<path d="M7 18h10a4 4 0 0 0 .6-7.950A6 6 0 0 0 6.2 11.2 3.5 3.5 0 0 0 7 18z"/>'),
  flame: I('<path d="M12 3c1 4 5 5.5 5 10.500a5 5 0 0 1-10 0c0-2 1-3 1.8-4.200C9.5 11 10.5 11.5 11 11c.8-2-.5-5 1-8z"/>'),
};
