// Second Look: patterns across your games, in plain words. It speaks up only when there are enough games
// to mean something. No DOM. License: GPL-3.0-or-later.
import { phaseAccuracy } from './story.js';
const avg = a => a.reduce((s, x) => s + x, 0) / a.length;
const score = g => (g.result === '1/2-1/2' ? .5 : (g.result === '1-0') === (g.side === 'w') ? 1 : 0);
export function insights(games) {
  const mine = games.filter(g => g.side && !g.todo && g.result !== '*').slice(0, 60), out = [];
  if (mine.length < 3) return out;
  // the weakest phase, weighted by how many moves it rests on
  const ph = {};
  for (const g of mine) for (const [k, v] of Object.entries((g.ph && g.ph[g.side]) || {})) { const p = ph[k] || (ph[k] = { t: 0, n: 0, g: 0 }); p.t += v.a * v.n; p.n += v.n; p.g++; }
  const list = Object.entries(ph).filter(([, p]) => p.n >= 25 && p.g >= 3).map(([k, p]) => ({ k, a: p.t / p.n })).sort((a, b) => a.a - b.a);
  if (list.length >= 2 && list[list.length - 1].a - list[0].a >= 3) {
    const N = { o: 'opening', m: 'middlegame', e: 'endgame' }, w = list[0], b = list[list.length - 1];
    out.push({ id: 'phase', w: (b.a - w.a) * 2, title: `Your ${N[w.k]} costs you the most`, text: `You average ${w.a.toFixed(0)} accuracy in the ${N[w.k]}, against ${b.a.toFixed(0)} in the ${N[b.k]}.`, href: `#/practice?theme=${{ o: 'opening', m: 'middlegame', e: 'endgame' }[w.k]}`, action: `Practise the ${N[w.k]}` });
  }
  // winning positions that were not won
  const won = mine.filter(g => g.top && g.top[g.side] >= 85), lost = won.filter(g => score(g) < 1);
  if (won.length >= 4 && lost.length / won.length >= .25) out.push({ id: 'convert', w: 8 + lost.length / won.length * 20, title: 'Winning positions are slipping away', text: `You reached a clearly winning position in ${won.length} games and did not win ${lost.length} of them.`, href: '#/practice?theme=advantage', action: 'Practise finishing' });
  // a repeated opening that goes badly
  const op = new Map();
  for (const g of mine) if (g.opening) { const k = `${g.opening.split(':')[0]}|${g.side}`; op.set(k, [...(op.get(k) || []), g]); }
  const all = avg(mine.map(score));
  const bad = [...op].filter(([, l]) => l.length >= 3).map(([k, l]) => ({ k, n: l.length, s: avg(l.map(score)) })).sort((a, b) => a.s - b.s)[0];
  if (bad && bad.s <= all - .15 && bad.s < .45) { const [name, side] = bad.k.split('|'); out.push({ id: 'opening', w: (all - bad.s) * 30, title: `The ${name} is not working for you`, text: `As ${side === 'w' ? 'White' : 'Black'} you scored ${Math.round(bad.s * 100)}% in ${bad.n} games with it, against ${Math.round(all * 100)}% overall.`, href: '#/library', action: 'Look at those games' }); }
  // chances missed right after the opponent slipped
  const cnt = mine.filter(g => g.cnt && g.cnt[g.side]);
  if (cnt.length >= 3) {
    const per = k => avg(cnt.map(g => g.cnt[g.side][k] || 0));
    if (per('miss') >= .8) out.push({ id: 'miss', w: per('miss') * 6, title: 'You miss chances your opponents give you', text: `About ${per('miss').toFixed(1)} times a game, your opponent slips and the best reply goes unplayed.`, href: '#/practice?theme=hangingPiece', action: 'Practise spotting them' });
    if (per('blunder') >= 1) out.push({ id: 'blunder', w: per('blunder') * 6, title: 'One careful look would save you points', text: `You average ${per('blunder').toFixed(1)} blunders a game. Before each move, check every capture and check your opponent has.`, href: '#/practice?mine=1', action: 'Replay your mistakes' });
  }
  return out.sort((a, b) => b.w - a.w).slice(0, 3);
}
export { phaseAccuracy };
