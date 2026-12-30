// Second Look: the full review run. A first pass at the chosen depth, then a
// deeper second look at every mistake, miss and blunder, because a single
// shallow search can misjudge sharp positions. License: GPL-3.0-or-later.

import { analyseGame } from './engine.js';
import { parseGame, buildReview, terminalScore } from './review.js';

export const RECHECK_EXTRA = 4;
const RECHECK = new Set(['mistake', 'miss', 'blunder']);

export async function runReview(engine, pgn, depth, openings, { onStage, isCancelled } = {}) {
  const game = parseGame(pgn);
  if (engine.fullStrength) await engine.fullStrength();
  if (engine.setMultiPV) await engine.setMultiPV(2);
  const evals = await analyseGame(engine, game.positions, depth, {
    terminalScore, isCancelled,
    onStep: (i, n, d) => onStage && onStage('first', i, n, d),
  });
  let review = buildReview(game, evals, openings);
  const idx = new Set();
  review.moves.forEach((m, i) => { if (RECHECK.has(m.cls)) { idx.add(i); idx.add(i + 1); } });
  const list = [...idx].sort((a, b) => a - b);
  if (list.length) {
    const deep = await analyseGame(engine, list.map(i => game.positions[i]), depth + RECHECK_EXTRA, {
      terminalScore, isCancelled,
      onStep: (i, n, d) => onStage && onStage('recheck', i, n, d),
    });
    list.forEach((p, k) => { evals[p] = deep[k]; });
    review = buildReview(game, evals, openings);
  }
  review.depth = depth;
  review.rechecked = list.length;
  return { review, evals, game };
}
