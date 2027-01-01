// Second Look: Home. It leads with whatever is most useful now: your last review, or getting your games in.
// Pure rendering; app.js wires the actions. License: GPL-3.0-or-later.
import { estimateRating } from '../../coach.js';
import { esc, fmtDay, miniBoard, keyPosition, ICON } from '../ui.js';

const hour = () => new Date().getHours();
const greeting = () => hour() < 5 ? 'Good evening' : hour() < 12 ? 'Good morning' : hour() < 18 ? 'Good afternoon' : 'Good evening';

export function outcomeOf(g) {
  if (g.result === '1/2-1/2') return 'draw';
  if (!g.side || g.result === '*') return null;
  return (g.result === '1-0') === (g.side === 'w') ? 'win' : 'loss';
}
export function myAccuracy(g) { return g.todo || !g.side ? null : (g.side === 'w' ? g.accW : g.accB); }
export const opponentOf = g => g.side === 'b' ? g.white : g.side === 'w' ? g.black : `${g.white} vs ${g.black}`;
const RES = { win: 'Won', draw: 'Drew', loss: 'Lost' };

export function sparkline(values, w = 320, h = 64) {
  if (values.length < 2) return '';
  const lo = Math.max(0, Math.min(...values) - 5), hi = Math.min(100, Math.max(...values) + 5);
  const x = i => 4 + i * (w - 8) / (values.length - 1), y = v => h - 6 - (v - lo) / Math.max(1, hi - lo) * (h - 12);
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path d="${d} L${x(values.length - 1)},${h} L${x(0)},${h} Z" fill="var(--accent)" opacity=".12"/><path class="ln" d="${d}" fill="none" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

const starter = s => `<section class="hero start">
    <span class="hero-b">${miniBoard('1n1Rkb1r/p4ppp/4q3/4p1B1/4P3/8/PPP2PPP/2K5 b k - 1 17', { move: 'd1d8' })}</span>
    <div class="hero-t"><h2>See where your games turn</h2>
      <p>Enter your username and your recent games appear here, ready to review. It's free and needs no account.</p>
      <form class="hero-f" id="hForm">
        <div class="seg two" role="radiogroup" aria-label="Site"><input type="radio" name="hsite" id="hCc" value="chesscom" checked><label for="hCc">Chess.com</label><input type="radio" name="hsite" id="hLi" value="lichess"><label for="hLi">Lichess</label></div>
        <div class="hero-i"><input class="text" id="hUser" placeholder="Username" aria-label="Username" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(s.ccUser || s.liUser || '')}"><button class="btn primary" type="submit">Find my games</button></div>
      </form>
      <p class="hero-o">Or <button type="button" data-act="paste">paste a game</button> or <a href="#/review">look at a famous one</a>.</p></div></section>`;

function lastReview(g) {
  const k = keyPosition(g), o = outcomeOf(g), a = myAccuracy(g);
  const line = [o ? `${RES[o]}` : g.result, g.opening, fmtDay(g.date)].filter(Boolean).join(' · ');
  return `<section class="hero"><button class="hero-b" type="button" data-open="${esc(g.id)}" aria-label="Open the review">${miniBoard(k.fen, { flipped: g.side === 'b', move: k.uci })}</button>
    <div class="hero-t"><small>Your last review</small><h2>${g.side ? 'vs ' : ''}${esc(opponentOf(g))}</h2><p>${esc(line)}</p>
      <div class="hero-n">${a != null ? `<div><b class="num">${a.toFixed(1)}</b><small>accuracy</small></div><div><b class="num">${estimateRating(a)}</b><small>played like</small></div>` : `<div><b class="num">${(g.accW ?? 0).toFixed(1)}</b><small>White accuracy</small></div><div><b class="num">${(g.accB ?? 0).toFixed(1)}</b><small>Black accuracy</small></div>`}</div>
      <div class="row"><button class="btn primary" type="button" data-open="${esc(g.id)}">Open the review</button><button class="btn" type="button" data-act="import">Review another game</button></div></div></section>`;
}

export function gameCard(g) {
  const k = keyPosition(g), o = outcomeOf(g), a = myAccuracy(g);
  return `<button class="gcard" type="button" data-open="${esc(g.id)}">${miniBoard(k.fen, { flipped: g.side === 'b', move: k.uci })}
    <span class="gc-t"><b>${g.side ? 'vs ' : ''}${esc(opponentOf(g))}</b><small>${esc(g.opening || 'Unknown opening')}</small>
    <span class="gc-f"><span class="rt ${o || 'none'}">${o ? RES[o] : esc(g.result)}</span><span class="num">${g.todo ? 'Not reviewed' : a != null ? a.toFixed(1) : `${(g.accW ?? 0).toFixed(0)} / ${(g.accB ?? 0).toFixed(0)}`}</span></span></span></button>`;
}

export function renderDashboard({ games, settings, puzzle = null, tip = null, status = '' }) {
  const done = games.filter(g => !g.todo);
  const last = done.slice().sort((a, b) => (b.saved || b.date || 0) - (a.saved || a.date || 0))[0];
  const mine = done.filter(g => myAccuracy(g) != null), trend = mine.slice(0, 20).map(myAccuracy).reverse();
  const avg = mine.length ? mine.slice(0, 20).reduce((s, g) => s + myAccuracy(g), 0) / Math.min(20, mine.length) : null;
  const recent = games.filter(g => g !== last).slice(0, 6);
  return `<div class="dash">
    <header class="dhead"><h1>${greeting()}</h1>${status ? `<p class="dstat" role="status">${status}</p>` : ''}</header>
    <div class="dtop">${last ? lastReview(last) : starter(settings)}
      ${puzzle ? `<a class="pzl" href="#/practice" data-puzzle="${esc(puzzle.kind)}">${miniBoard(puzzle.fen, { flipped: puzzle.color === 'b' })}<span class="pzl-t"><b>${esc(puzzle.title)}</b><small>${esc(puzzle.sub)}</small></span></a>` : ''}</div>
    <nav class="pstrip" aria-label="Play">
      <a href="#/online">${ICON.bolt}<span><b>Play online</b><small>Rated games with clocks</small></span></a>
      <a href="#/play">${ICON.computer}<span><b>Play the computer</b><small>Eight levels</small></span></a>
      <a href="#/analysis">${ICON.analysis}<span><b>Analysis board</b><small>Any position, live engine</small></span></a>
    </nav>
    ${tip ? `<section class="tip"><div><h2>${esc(tip.title)}</h2><p>${esc(tip.text)}</p></div><a class="btn" href="${esc(tip.href)}">${esc(tip.action)}</a></section>` : ''}
    ${recent.length ? `<section><div class="dh"><h2>Recent games</h2><a href="#/library">All games</a></div><div class="gcards">${recent.map(gameCard).join('')}</div></section>` : ''}
    ${trend.length >= 2 ? `<section class="form"><div><h2>Your form</h2><p>Average accuracy <b class="num">${avg.toFixed(1)}</b> over your last ${Math.min(20, mine.length)} games</p><a href="#/stats">See your statistics</a></div><div class="form-s">${sparkline(trend)}</div></section>` : ''}
  </div>`;
}
