// Second Look: a picture of a review to share: the key position, the players and the accuracy.
// Drawn on a canvas in the board and pieces you use. License: GPL-3.0-or-later.
import { pieceSvg } from '../pieces.js';
const img = svg => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = 'data:image/svg+xml,' + encodeURIComponent(svg.replace('<svg ', '<svg width="240" height="240" ')); });
export async function shareCard({ fen, move = '', flipped, light, dark, pieces, title, sub, left, right }) {
  await Promise.all(['600 60px Outfit', '500 30px Inter'].map(f => document.fonts.load(f).catch(() => {})));
  const W = 1080, H = 1350, c = Object.assign(document.createElement('canvas'), { width: W, height: H }), g = c.getContext('2d');
  g.fillStyle = '#0a0a0b'; g.fillRect(0, 0, W, H);
  const fit = (t, x, y, max, font, color, align = 'left') => { g.textAlign = align; g.fillStyle = color; let px = +font.match(/(\d+)px/)[1]; do { g.font = font.replace(/\d+px/, px + 'px'); px -= 2; } while (g.measureText(t).width > max && px > 18); g.fillText(t, x, y); };
  fit(title, 60, 112, W - 120, '600 58px Outfit, sans-serif', '#f4f4f5');
  fit(sub, 60, 162, W - 120, '400 30px Inter, sans-serif', '#b0b0b8');
  const B = 960, bx = 60, by = 204, q = B / 8, cache = {};
  g.save(); g.beginPath(); if (g.roundRect) g.roundRect(bx, by, B, B, 18); else g.rect(bx, by, B, B); g.clip();
  const at = (f, r) => (flipped ? [7 - f, 7 - r] : [f, r]);
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) { g.fillStyle = (r + f) % 2 ? dark : light; g.fillRect(bx + f * q, by + r * q, q, q); }
  for (const s of [move.slice(0, 2), move.slice(2, 4)]) if (s.length === 2) { const [x, y] = at(s.charCodeAt(0) - 97, 8 - +s[1]); g.fillStyle = 'rgba(46,196,182,.5)'; g.fillRect(bx + x * q, by + y * q, q, q); }
  const rows = fen.split(' ')[0].split('/');
  for (let r = 0; r < 8; r++) { let f = 0; for (const ch of rows[r]) { if (/\d/.test(ch)) { f += +ch; continue; } const w = ch === ch.toUpperCase(); cache[ch] = cache[ch] || await img(pieceSvg(pieces, w ? 'w' : 'b', ch.toUpperCase())); const [x, y] = at(f, r); g.drawImage(cache[ch], bx + x * q, by + y * q, q, q); f++; } }
  g.restore();
  const side = (p, x, al) => { fit(p.acc, x, 1262, 300, '600 64px Outfit, sans-serif', '#f4f4f5', al); fit(p.name, x, 1306, 380, '400 28px Inter, sans-serif', '#b0b0b8', al); };
  side(left, 60, 'left'); side(right, W - 60, 'right');
  fit('accuracy', W / 2, 1250, 200, '400 26px Inter, sans-serif', '#8b8b95', 'center'); fit('Second Look', W / 2, 1306, 240, '600 30px Outfit, sans-serif', '#f4f4f5', 'center');
  return new Promise(res => c.toBlob(res, 'image/png'));
}
