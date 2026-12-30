// Second Look: plain-language notes on key moves, and an estimated rating.
// Rule-based: it reads the engine's lines and the board, no AI model.
// License: GPL-3.0-or-later.
import { Chess } from './lib/chess.js';
import { winPct } from './review.js';

const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const ERRORS = new Set(['inaccuracy', 'mistake', 'miss', 'blunder']);

function play(fen, uci) {
  try {
    const c = new Chess(fen);
    const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return m ? { c, m } : null;
  } catch { return null; }
}

// Pieces worth 3+ (and the king) that the piece on sq attacks after its move.
function forkTargets(c, sq) {
  const fen = c.fen().split(' ');
  fen[1] = fen[1] === 'w' ? 'b' : 'w';
  fen[3] = '-';
  let t;
  try { t = new Chess(fen.join(' ')); } catch { return []; }
  const me = t.get(sq);
  if (!me) return [];
  const hits = [];
  let moves = [];
  try { moves = t.moves({ square: sq, verbose: true }); } catch {}
  for (const mv of moves) {
    if (!mv.captured || VAL[mv.captured] < 3) continue;
    const defended = t.isAttacked(mv.to, me.color === 'w' ? 'b' : 'w');
    if (VAL[mv.captured] > VAL[me.type] || !defended) hits.push(mv.captured);
  }
  // a check is a hit on the king, which moves() never lists as a capture
  if (c.inCheck()) hits.push('k');
  return [...new Set(hits)];
}

const mateFor = (score, color) => {
  if (!score || score.mate === undefined || score.mate === 0) return 0;
  return (score.mate > 0) === (color === 'w') ? Math.abs(score.mate) : 0;
};
const list = arr => arr.length > 1 ? arr.slice(0, -1).join(', ') + ' and ' + arr[arr.length - 1] : arr[0];

// m: { fenBefore, fenAfter, uci, san, color, cls }, pre/post: engine results for the positions.
export function explain(m, pre, post, prev = null) {
  if (!pre || !post) return null;
  const me = m.color, them = me === 'w' ? 'b' : 'w';
  const parts = [];

  if (m.cls === 'brilliant') {
    const offered = offeredPiece(m);
    const mate = mateFor(pre.score, me);
    parts.push(`You offer your ${offered || 'material'}${mate ? `, and it leads to mate in ${mate}` : ', and the engine says taking it does not work for your opponent'}.`);
    return parts.join(' ');
  }
  if (m.cls === 'great') {
    const second = pre.lines && pre.lines[1];
    if (second) {
      const s = play(m.fenBefore, second.uci);
      const w = me === 'w' ? winPct(second.score) : 100 - winPct(second.score);
      if (s) return `It is the only move that holds. The next best, ${s.m.san}, would drop your winning chance to ${Math.round(w)}%.`;
    }
    return null;
  }

  if (ERRORS.has(m.cls)) {
    // what the opponent can do now
    const mateAgainst = mateFor(post.score, them);
    const reply = post.lines && post.lines[0] && post.lines[0].pv[0];
    const r = reply ? play(m.fenAfter, reply) : null;
    if (mateAgainst && r) parts.push(`It allows mate in ${mateAgainst}, starting with ${r.m.san}.`);
    else if (r) {
      const fork = forkTargets(r.c, r.m.to);
      if (fork.length >= 2) parts.push(`It allows a fork: ${r.m.san} hits your ${list(fork.map(p => NAME[p]))}.`);
      else if (r.m.captured && VAL[r.m.captured] >= 3) {
        const lost = NAME[r.m.captured];
        const trade = r.m.to === m.to && m.captured && VAL[m.captured] >= VAL[r.m.captured];
        if (!trade) parts.push(r.m.to === m.to ? `It leaves your ${lost} on ${m.to} to be taken by ${r.m.san}.` : `It lets your opponent win your ${lost} with ${r.m.san}.`);
      }
    }
    // what you could have done instead
    const best = pre.lines && pre.lines[0];
    if (best && best.uci !== m.uci) {
      const b = play(m.fenBefore, best.uci);
      const mate = mateFor(pre.score, me);
      if (b) {
        if (mate) parts.push(`You had mate in ${mate} with ${b.m.san}.`);
        else if (b.m.captured && prev && prev.captured && prev.to === b.m.to) parts.push(`Taking back with ${b.m.san} was better.`);
        else if (b.m.captured && VAL[b.m.captured] >= 3) parts.push(`${b.m.san} would have won a ${NAME[b.m.captured]}.`);
        else {
          const fork = forkTargets(b.c, b.m.to);
          if (fork.length >= 2) parts.push(`${b.m.san} would have forked the ${list(fork.map(p => NAME[p]))}.`);
          else if (!parts.length) parts.push(`${b.m.san} was the better plan here.`);
        }
      }
    }
    return parts.length ? parts.join(' ') : null;
  }

  if (m.cls === 'best' || m.cls === 'excellent') {
    const mv = play(m.fenBefore, m.uci);
    if (mv && mv.c.isCheckmate()) return 'Checkmate.';
    const mate = mateFor(post.score, me);
    if (mate) return `It forces mate in ${mate}.`;
    if (mv && mv.m.captured && VAL[mv.m.captured] >= 3) {
      if (prev && prev.captured && prev.to === m.to) return `It takes back the ${NAME[mv.m.captured]}.`;
      const recapturable = mv.c.isAttacked(mv.m.to, them) && VAL[mv.m.piece] >= VAL[mv.m.captured];
      if (!recapturable) return `It wins the ${NAME[mv.m.captured]}.`;
    }
    if (mv) { const f = forkTargets(mv.c, mv.m.to); if (f.length >= 2) return `A fork: it hits the ${list(f.map(p => NAME[p]))}.`; }
  }
  return null;
}

function offeredPiece(m) {
  const r = play(m.fenBefore, m.uci);
  if (!r) return null;
  let best = null;
  for (const row of r.c.board()) for (const p of row) {
    if (!p || p.color !== m.color || VAL[p.type] < 3 || p.type === 'k') continue;
    const attacked = r.c.isAttacked(p.square, m.color === 'w' ? 'b' : 'w');
    if (attacked && (!best || VAL[p.type] > VAL[best.type])) best = p;
  }
  return best ? `${NAME[best.type]} on ${best.square}` : null;
}

// Rough performance rating from accuracy. A guide, not a measurement.
const CURVE = [[0, 100], [40, 250], [50, 400], [60, 700], [70, 1050], [75, 1300], [80, 1550], [85, 1850], [90, 2150], [94, 2450], [97, 2700], [99, 2900], [100, 3000]];
export function estimateRating(acc) {
  if (acc == null || isNaN(acc)) return null;
  for (let i = 1; i < CURVE.length; i++) {
    const [a1, r1] = CURVE[i - 1], [a2, r2] = CURVE[i];
    if (acc <= a2) return Math.round((r1 + (r2 - r1) * (acc - a1) / (a2 - a1)) / 50) * 50;
  }
  return 3000;
}
