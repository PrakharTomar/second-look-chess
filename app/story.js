// Second Look: the story of a reviewed game: where it turned, the best and worst moments, and how
// each phase went. No DOM, so it runs in tests. License: GPL-3.0-or-later.
import { moveAccuracy } from '../review.js';

const BAD = new Set(['inaccuracy', 'mistake', 'miss', 'blunder']);
const pieces = fen => (fen.split(' ')[0].match(/[nbrq]/gi) || []).length;

// The phase each move belongs to: o(pening), m(iddlegame) or e(ndgame).
export function phases(moves) {
  let end = false;
  return moves.map((m, i) => {
    if (!end && pieces(m.fenBefore) <= 6) end = true;
    return end ? 'e' : i < 20 ? 'o' : 'm';
  });
}

// Average move accuracy per side and phase, with how many moves it rests on.
export function phaseAccuracy(moves) {
  const ph = phases(moves), sum = { w: {}, b: {} };
  moves.forEach((m, i) => {
    const s = sum[m.color][ph[i]] || (sum[m.color][ph[i]] = { t: 0, n: 0 });
    s.t += moveAccuracy(Math.max(0, m.winBefore - m.winAfter)); s.n++;
  });
  const out = { w: {}, b: {} };
  for (const c of ['w', 'b']) for (const [k, s] of Object.entries(sum[c])) out[c][k] = { a: Math.round(s.t / s.n * 10) / 10, n: s.n };
  return out;
}

// winBefore and winAfter on a move are the mover's own winning chances.
export function story(rev, side = null) {
  const ms = rev.moves;
  let turn = null, best = null, worst = null;
  ms.forEach((m, i) => {
    const drop = m.winBefore - m.winAfter;
    if (BAD.has(m.cls) && (!turn || drop > turn.drop)) turn = { ply: i + 1, drop, m };
    if ((!side || m.color === side) && BAD.has(m.cls) && (!worst || drop > worst.drop)) worst = { ply: i + 1, drop, m };
    if ((!side || m.color === side) && (m.cls === 'brilliant' || m.cls === 'great')) {
      const rank = m.cls === 'brilliant' ? 2 : 1;
      if (!best || rank > best.rank) best = { ply: i + 1, rank, m };
    }
  });
  if (turn && turn.drop < 12) turn = null;
  return { turn, best, worst, phase: phaseAccuracy(ms) };
}
export const moveNo = m => `${m.fenBefore.split(' ')[5]}${m.color === 'w' ? '.' : '…'}`;
