// Second Look: game review core.
// Turns engine evaluations of every position in a game into move labels,
// per-player accuracy and an annotated PGN. No DOM code here, so it runs in
// the browser and in Node tests alike.
// License: GPL-3.0-or-later.

import { Chess } from './lib/chess.js';

export const CLASSES = {
  brilliant:  { name: 'Brilliant',  glyph: '!!', nag: '$3' },
  great:      { name: 'Great',      glyph: '!',  nag: '$1' },
  best:       { name: 'Best',       glyph: '★',  nag: '' },
  excellent:  { name: 'Excellent',  glyph: '✓✓', nag: '' },
  good:       { name: 'Good',       glyph: '✓',  nag: '' },
  book:       { name: 'Book',       glyph: 'B',  nag: '' },
  forced:     { name: 'Forced',     glyph: '→',  nag: '' },
  inaccuracy: { name: 'Inaccuracy', glyph: '?!', nag: '$6' },
  mistake:    { name: 'Mistake',    glyph: '?',  nag: '$2' },
  miss:       { name: 'Miss',       glyph: '×',  nag: '$2' },
  blunder:    { name: 'Blunder',    glyph: '??', nag: '$4' },
};
export const CLASS_ORDER = ['brilliant','great','best','excellent','good','book','forced','inaccuracy','mistake','miss','blunder'];

// Thresholds: win chance (0-100) the mover gives up compared with the engine's best move.
export const THRESHOLDS = { excellent: 2, good: 5, inaccuracy: 10, mistake: 20 };
// "Great": the best move, and the second-best move is at least this much worse.
export const GREAT_GAP = 10;
// "Brilliant": a sound sacrifice of a piece (knight or more) for at least this much net material (pawn = 1).
export const SAC_MIN = 1;

const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

// ---------- evaluation helpers ----------

// score: { cp } or { mate }, from White's point of view.
export function winPct(score) {
  if (!score) return 50;
  if (score.mate !== undefined) {
    if (score.mate > 0) return 100;
    if (score.mate < 0) return 0;
    return score.mateFor === 'w' ? 100 : 0; // mate 0: the side that delivered mate
  }
  const cp = Math.max(-1000, Math.min(1000, score.cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

export function scoreText(score) {
  if (!score) return '0.0';
  if (score.mate !== undefined) {
    if (score.mate === 0) return score.mateFor === 'w' ? '1-0' : '0-1';
    return (score.mate > 0 ? '' : '-') + 'M' + Math.abs(score.mate);
  }
  const v = score.cp / 100;
  return (v > 0 ? '+' : '') + v.toFixed(1);
}

// Per-move accuracy from win chance lost (same curve Lichess publishes).
export function moveAccuracy(loss) {
  const a = 103.1668100711649 * Math.exp(-0.04354415386753951 * loss) - 3.166924740191411 + 1;
  return Math.max(0, Math.min(100, a));
}

function stdDev(a) {
  const m = a.reduce((s, x) => s + x, 0) / a.length;
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / a.length);
}

// Game accuracy: volatility-weighted mean blended with harmonic mean.
export function gameAccuracy(wins, moves) {
  const n = moves.length;
  if (!n) return { w: null, b: null };
  const size = Math.max(2, Math.min(8, Math.round(n / 10)));
  const weights = [];
  for (let i = 0; i < n; i++) {
    const start = Math.max(0, Math.min(i - size + 2, wins.length - size));
    const win = wins.slice(Math.max(0, start), Math.max(0, start) + size);
    weights.push(Math.max(0.5, Math.min(12, stdDev(win))));
  }
  const out = {};
  for (const c of ['w', 'b']) {
    let ws = 0, wsum = 0, hs = 0, k = 0;
    moves.forEach((m, i) => {
      if (m.color !== c) return;
      ws += m.accuracy * weights[i]; wsum += weights[i];
      hs += 1 / Math.max(m.accuracy, 1); k++;
    });
    out[c] = k ? ((ws / wsum) + (k / hs)) / 2 : null;
  }
  return out;
}

// ---------- material and sacrifices ----------

// Static exchange: what the side to move wins by capturing on sq (0 if nothing).
function see(chess, sq, depth = 0) {
  if (depth > 12) return 0;
  const caps = chess.moves({ verbose: true }).filter(m => m.to === sq && m.captured);
  if (!caps.length) return 0;
  caps.sort((a, b) => VAL[a.piece] - VAL[b.piece] || (a.promotion ? 1 : 0) - (b.promotion ? 1 : 0));
  const m = caps[0];
  const gain = VAL[m.captured] + (m.promotion ? VAL[m.promotion] - 1 : 0);
  chess.move(m);
  const v = gain - see(chess, sq, depth + 1);
  chess.undo();
  return Math.max(0, v);
}

// How much material the mover offers with this move (net, in pawns), and where.
// prevOwn is the mover's previous move: a piece that has just captured and is
// about to be recaptured is a trade in progress, not a sacrifice.
export function sacrificeSize(fenBefore, move, prevOwn = null) {
  const chess = new Chess(fenBefore);
  const mover = chess.turn();
  let played;
  try { played = chess.move(move); } catch { return { net: 0, square: null }; }
  if (!played) return { net: 0, square: null };
  const gained = (played.captured ? VAL[played.captured] : 0) + (played.promotion ? VAL[played.promotion] - 1 : 0);
  let best = { net: 0, square: null };
  for (const row of chess.board()) for (const p of row) {
    if (!p || p.color !== mover || VAL[p.type] < 3) continue;
    let loss = see(chess, p.square);
    if (prevOwn && prevOwn.captured && prevOwn.to === p.square && p.square !== played.to) loss -= VAL[prevOwn.captured];
    const net = loss - gained;
    if (net > best.net) best = { net, square: p.square };
  }
  return best;
}

// ---------- openings ----------

export function epd(fen) { return fen.split(' ').slice(0, 4).join(' '); }

// ---------- PGN ----------

export function parseGame(pgn) {
  const chess = new Chess();
  const text = pgn.trim();
  if (!text) throw new Error('Paste a game in PGN format first.');
  try {
    chess.loadPgn(text);
  } catch (e) {
    // Bare move lists sometimes carry clock comments or odd headers; retry without comments.
    const cleaned = text.replace(/\{[^}]*\}/g, ' ').replace(/\$\d+/g, ' ');
    try { chess.loadPgn(cleaned); } catch (e2) { throw new Error('That PGN could not be read. ' + (e2.message || '')); }
  }
  const headers = chess.getHeaders ? chess.getHeaders() : chess.header();
  const history = chess.history({ verbose: true });
  if (!history.length) throw new Error('The PGN has no moves.');
  const startFen = headers.FEN || history[0].before;
  const positions = [startFen];
  for (const m of history) positions.push(m.after);
  const moves = history.map((m, i) => ({
    ply: i, color: m.color, san: m.san, uci: m.from + m.to + (m.promotion || ''),
    from: m.from, to: m.to, piece: m.piece, captured: m.captured || null,
    fenBefore: m.before, fenAfter: m.after,
    legal: new Chess(m.before).moves().length,
  }));
  return { headers, positions, moves };
}

// Terminal positions need no engine.
export function terminalScore(fen) {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { mate: 0, mateFor: c.turn() === 'w' ? 'b' : 'w' };
  if (c.isStalemate() || c.isInsufficientMaterial()) return { cp: 0 };
  return null;
}

// Convert a line of UCI moves to SAN from a position.
export function pvToSan(fen, uciMoves, max = 8) {
  const c = new Chess(fen);
  const out = [];
  for (const u of uciMoves.slice(0, max)) {
    try {
      const m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
      if (!m) break;
      out.push({ san: m.san, fen: m.after, before: m.before, from: m.from, to: m.to, color: m.color, piece: m.piece, captured: m.captured || null });
    } catch { break; }
  }
  return out;
}

// ---------- the review ----------

// evals[i]: engine result for positions[i]:
//   { score (white POV), best: uci|null, lines: [{ uci, pv: [uci], score }] }
export function buildReview(game, evals, openings = {}) {
  const { positions, moves } = game;
  const wins = evals.map(e => winPct(e.score));
  let inBook = true;
  const lastSac = { w: null, b: null };
  let openingName = game.headers.Opening || null, eco = game.headers.ECO || null;
  const out = [];

  moves.forEach((m, i) => {
    const pre = evals[i], post = evals[i + 1];
    const sign = m.color === 'w' ? 1 : -1;
    const wb = m.color === 'w' ? wins[i] : 100 - wins[i];
    const wa = m.color === 'w' ? wins[i + 1] : 100 - wins[i + 1];
    const isBest = pre.best === m.uci;
    let loss = isBest ? 0 : Math.max(0, wb - wa);

    const op = openings[epd(m.fenAfter)];
    if (inBook && op) { openingName = op[1]; eco = op[0]; }
    else inBook = false;

    let cls, sacSquare = null;
    if (inBook && op) cls = 'book';
    else if (m.legal === 1) cls = 'forced';
    else {
      const second = pre.lines && pre.lines[1];
      const secondWin = second ? (m.color === 'w' ? winPct(second.score) : 100 - winPct(second.score)) : null;
      const sacInfo = loss < THRESHOLDS.excellent ? sacrificeSize(m.fenBefore, m.uci, moves[i - 2] || null) : { net: 0 };
      // Keeping the same piece en prise for a second move is the same sacrifice, not a new one.
      const sac = sacInfo.square && sacInfo.square === lastSac[m.color] ? 0 : sacInfo.net;
      sacSquare = sacInfo.square || null;
      const prevMove = out[i - 1];
      const recapture = prevMove && prevMove.captured && prevMove.to === m.to && m.captured;
      const mateSac = pre.score && pre.score.mate && Math.sign(pre.score.mate) === sign && sac >= 3;
      if (sac >= SAC_MIN && wa >= 45 && (wb < 97 || mateSac) && (isBest || loss < THRESHOLDS.excellent)) cls = 'brilliant';
      else if (isBest) {
        if (secondWin !== null && wb - secondWin >= GREAT_GAP && wb < 97 && wa >= 25 && !recapture) cls = 'great';
        else cls = 'best';
      }
      else if (loss < THRESHOLDS.excellent) cls = 'excellent';
      else if (loss < THRESHOLDS.good) cls = 'good';
      else if (loss < THRESHOLDS.inaccuracy) cls = 'inaccuracy';
      else if (loss < THRESHOLDS.mistake) cls = 'mistake';
      else cls = 'blunder';

      // Walking into a forced mate that was not forced before is never fine.
      const mateAgainst = s => s && s.mate !== undefined && (s.mate === 0 ? s.mateFor !== m.color : Math.sign(s.mate) !== sign);
      if (mateAgainst(post.score) && !mateAgainst(pre.score) && ['best', 'excellent', 'good', 'inaccuracy'].includes(cls) && !isBest) cls = 'mistake';

      // Miss: the opponent just erred and this move lets the chance slip, without losing outright.
      if ((cls === 'mistake' || cls === 'blunder') && prevMove &&
          (prevMove.cls === 'mistake' || prevMove.cls === 'blunder') && wb >= 60 && wa >= 35) cls = 'miss';
    }
    if (cls === 'book' || cls === 'forced') loss = 0;
    if (cls === 'brilliant') lastSac[m.color] = sacSquare;

    const bestLine = pre.lines && pre.lines[0] ? pvToSan(m.fenBefore, pre.lines[0].pv, 8) : [];
    out.push({
      ...m, cls, loss, winBefore: wb, winAfter: wa,
      accuracy: cls === 'book' || cls === 'forced' ? 100 : moveAccuracy(loss),
      scoreAfter: post.score, best: pre.best, bestSan: bestLine[0] ? bestLine[0].san : null,
      bestLine, sign,
    });
  });

  const acc = gameAccuracy(wins, out);
  const counts = { w: {}, b: {} };
  for (const c of CLASS_ORDER) { counts.w[c] = 0; counts.b[c] = 0; }
  for (const m of out) counts[m.color][m.cls]++;
  return { headers: game.headers, positions, evals, wins, moves: out, accuracy: acc, counts, opening: openingName, eco };
}

// Annotated PGN with labels and the engine's suggestion as comments.
export function annotatedPgn(review) {
  const h = review.headers;
  const tags = Object.entries(h).filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `[${k} "${String(v).replace(/"/g, "'")}"]`);
  tags.push(`[Annotator "Second Look (Stockfish)"]`);
  let body = '';
  review.moves.forEach((m, i) => {
    const num = m.fenBefore.split(' ')[5];
    if (m.color === 'w') body += `${num}. `;
    else if (i === 0) body += `${num}... `;
    body += m.san + (CLASSES[m.cls].nag ? ' ' + CLASSES[m.cls].nag : '') + ' ';
    const parts = [`[%eval ${m.scoreAfter && m.scoreAfter.mate !== undefined ? '#' + m.scoreAfter.mate : ((m.scoreAfter ? m.scoreAfter.cp : 0) / 100).toFixed(2)}]`];
    if (['inaccuracy', 'mistake', 'miss', 'blunder'].includes(m.cls) && m.bestSan)
      parts.push(`${CLASSES[m.cls].name}. Best was ${m.bestSan}.`);
    else if (m.cls === 'brilliant' || m.cls === 'great') parts.push(CLASSES[m.cls].name + ' move.');
    body += `{ ${parts.join(' ')} } `;
  });
  body += h.Result || '*';
  return tags.join('\n') + '\n\n' + body.replace(/(.{1,78})(\s|$)/g, '$1\n').trim() + '\n';
}

// Label one move from two engine results (used for moves you try on the board).
// pre/post: { score, best, lines, depth } for the positions before and after.
export function classifyLive(m, pre, post, openings = {}) {
  if (openings[epd(m.fenAfter)]) return { cls: 'book', loss: 0, wb: null, wa: null };
  if (new Chess(m.fenBefore).moves().length === 1) return { cls: 'forced', loss: 0, wb: null, wa: null };
  const sign = m.color === 'w' ? 1 : -1;
  const pov = s => (m.color === 'w' ? winPct(s) : 100 - winPct(s));
  const wb = pov(pre.score), wa = pov(post.score);
  const isBest = pre.best === m.uci;
  const loss = isBest ? 0 : Math.max(0, wb - wa);
  const second = pre.lines && pre.lines[1];
  const secondWin = second ? pov(second.score) : null;
  const sacInfo = loss < THRESHOLDS.excellent ? sacrificeSize(m.fenBefore, m.uci) : { net: 0 };
  const mateSac = pre.score && pre.score.mate && Math.sign(pre.score.mate) === sign && sacInfo.net >= 3;
  let cls;
  if (sacInfo.net >= SAC_MIN && wa >= 45 && (wb < 97 || mateSac)) cls = 'brilliant';
  else if (isBest) cls = secondWin !== null && wb - secondWin >= GREAT_GAP && wb < 97 && wa >= 25 ? 'great' : 'best';
  else if (loss < THRESHOLDS.excellent) cls = 'excellent';
  else if (loss < THRESHOLDS.good) cls = 'good';
  else if (loss < THRESHOLDS.inaccuracy) cls = 'inaccuracy';
  else if (loss < THRESHOLDS.mistake) cls = 'mistake';
  else cls = 'blunder';
  const mateAgainst = s => s && s.mate !== undefined && (s.mate === 0 ? s.mateFor !== m.color : Math.sign(s.mate) !== sign);
  if (mateAgainst(post.score) && !mateAgainst(pre.score) && ['best', 'excellent', 'good', 'inaccuracy'].includes(cls) && !isBest) cls = 'mistake';
  return { cls, loss, wb, wa };
}
