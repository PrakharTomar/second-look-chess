// Second Look: the Statistics view, built from the games saved on this device.
// License: GPL-3.0-or-later.
import { estimateRating } from '../../coach.js';
import { CLASSES } from '../../review.js';
import { insights } from '../insights.js';
import { outcomeOf, myAccuracy } from './dashboard.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
const LABELS = ['brilliant', 'great', 'best', 'excellent', 'good', 'inaccuracy', 'mistake', 'miss', 'blunder'];

function wdl(list) {
  const r = { win: 0, draw: 0, loss: 0 };
  list.forEach(g => { const o = outcomeOf(g); if (o) r[o]++; });
  const n = r.win + r.draw + r.loss;
  return { ...r, n, score: n ? (r.win + r.draw / 2) / n * 100 : null };
}
const avgAcc = list => { const a = list.map(myAccuracy).filter(x => x != null); return a.length ? a.reduce((s, x) => s + x, 0) / a.length : null; };

function bar(r) {
  if (!r.n) return '<span class="muted">No results yet</span>';
  return `<div class="wdlbar"><span class="w" style="flex:${r.win}" title="${r.win} won"></span><span class="d" style="flex:${r.draw}" title="${r.draw} drawn"></span><span class="l" style="flex:${r.loss}" title="${r.loss} lost"></span></div>`;
}

function chart(points) {
  if (points.length < 2) return '<p class="muted">The chart shows once two of your games are reviewed.</p>';
  const W = 640, H = 180, P = 28;
  const vals = points.map(p => p.v), lo = Math.max(0, Math.floor((Math.min(...vals) - 5) / 10) * 10), hi = Math.min(100, Math.ceil((Math.max(...vals) + 5) / 10) * 10);
  const x = i => P + i * (W - P - 8) / (points.length - 1), y = v => H - 18 - (v - lo) / Math.max(1, hi - lo) * (H - 30);
  let grid = '';
  for (let v = lo; v <= hi; v += 10) grid += `<line x1="${P}" x2="${W - 8}" y1="${y(v)}" y2="${y(v)}" stroke="var(--border)"/><text x="${P - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="var(--t3)">${v}</text>`;
  // five-game rolling average
  const avg = points.map((_, i) => { const s = points.slice(Math.max(0, i - 4), i + 1); return s.reduce((a, p) => a + p.v, 0) / s.length; });
  const d = pts => pts.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  return `<svg class="schart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Your accuracy in your last ${points.length} games">${grid}
    <path d="${d(vals)}" fill="none" stroke="var(--t3)" stroke-width="1.2"/>
    ${points.map((p, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="3" fill="var(--t2)"><title>${p.v.toFixed(1)} · ${esc(p.label)}</title></circle>`).join('')}
    <path class="ln" d="${d(avg)}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/></svg>
    <p class="legendline"><span><i class="dotg"></i>Each game</span><span><i class="lineg"></i>Average of the last five</span></p>`;
}

export function renderStatsView(games, settings) {
  const head = `<div class="vhead"><div><h1>Statistics</h1><p>From the games reviewed on this device.</p></div></div>`;
  const mine = games.filter(g => g.side);
  if (!games.length) return head + `<div class="empty"><p class="muted">No games yet. Review or import a few, and your results, accuracy and openings show here.</p><button class="btn primary" type="button" data-act="import">Import my games</button></div>`;
  const all = wdl(mine), acc = avgAcc(mine);
  const note = mine.length < games.length ? `<p class="muted snote">${games.length - mine.length} of ${games.length} games are not counted because the app does not know which side you played. ${settings.ccUser || settings.liUser ? '' : 'Add your usernames in <a href="#/settings">Settings</a>.'}</p>` : '';
  const points = mine.filter(g => myAccuracy(g) != null).slice(0, 40).reverse().map(g => ({ v: myAccuracy(g), label: g.side === 'w' ? `vs ${g.black}` : `vs ${g.white}` }));
  const asW = mine.filter(g => g.side === 'w'), asB = mine.filter(g => g.side === 'b');
  // labels per game for your side
  const withCnt = mine.filter(g => g.cnt && g.cnt[g.side]);
  const perGame = LABELS.map(c => ({ c, v: withCnt.length ? withCnt.reduce((s, g) => s + (g.cnt[g.side][c] || 0), 0) / withCnt.length : 0 }));
  const maxPer = Math.max(0.1, ...perGame.map(p => p.v));
  const openings = new Map();
  mine.forEach(g => { const k = g.opening || 'Unknown opening'; if (!openings.has(k)) openings.set(k, []); openings.get(k).push(g); });
  const opRows = [...openings].sort((a, b) => b[1].length - a[1].length).slice(0, 10);
  const speeds = new Map();
  mine.forEach(g => { const k = g.speed || 'unknown'; if (!speeds.has(k)) speeds.set(k, []); speeds.get(k).push(g); });
  return head + note + `
  <div class="sgrid">
    <section class="spanel snums">
      <div><b class="num">${mine.length}</b><small>your games</small></div>
      <div><b class="num">${all.score == null ? '–' : Math.round(all.score) + '%'}</b><small>score</small></div>
      <div><b class="num">${acc == null ? '–' : acc.toFixed(1)}</b><small>avg accuracy</small></div>
      <div><b class="num">${acc == null ? '–' : '≈' + estimateRating(acc)}</b><small>played like</small></div>
    </section>
    ${(t => t.length ? `<section class="swide work"><h2>What to work on</h2><div>${t.map(x => `<article><h3>${esc(x.title)}</h3><p>${esc(x.text)}</p><a class="btn sm" href="${esc(x.href)}">${esc(x.action)}</a></article>`).join('')}</div></section>` : '')(insights(games))}
    <section class="spanel swide"><div class="sec-h"><h2>Accuracy over time</h2></div>${chart(points)}</section>
    <section class="spanel"><div class="sec-h"><h2>Results</h2></div>
      <div class="srow"><span>All</span>${bar(all)}<span class="num">${all.win}–${all.draw}–${all.loss}</span></div>
      <div class="srow"><span>As White</span>${bar(wdl(asW))}<span class="num">${(r => `${r.win}–${r.draw}–${r.loss}`)(wdl(asW))}</span></div>
      <div class="srow"><span>As Black</span>${bar(wdl(asB))}<span class="num">${(r => `${r.win}–${r.draw}–${r.loss}`)(wdl(asB))}</span></div>
      <p class="legendline"><span><i class="sw w"></i>Won</span><span><i class="sw d"></i>Drawn</span><span><i class="sw l"></i>Lost</span></p>
    </section>
    <section class="spanel"><div class="sec-h"><h2>Your moves per game</h2></div>
      ${withCnt.length ? perGame.map(p => `<div class="lbar"><span>${esc(CLASSES[p.c].name)}</span><i style="--w:${(p.v / maxPer * 100).toFixed(1)}%;--c:var(--${p.c})"></i><b class="num">${p.v.toFixed(1)}</b></div>`).join('') : '<p class="muted">Shown for games reviewed from now on.</p>'}
    </section>
    <section class="spanel swide"><div class="sec-h"><h2>Openings</h2></div>
      <table class="stable"><thead><tr><th>Opening</th><th class="r">Games</th><th class="r">Score</th><th class="r">Accuracy</th></tr></thead><tbody>
      ${opRows.map(([k, l]) => { const r = wdl(l), a = avgAcc(l); return `<tr><td>${esc(k)}</td><td class="r num">${l.length}</td><td class="r num">${r.score == null ? '–' : Math.round(r.score) + '%'}</td><td class="r num">${a == null ? '–' : a.toFixed(1)}</td></tr>`; }).join('')}
      </tbody></table></section>
    <section class="spanel"><div class="sec-h"><h2>By time control</h2></div>
      <table class="stable"><thead><tr><th>Speed</th><th class="r">Games</th><th class="r">Score</th><th class="r">Accuracy</th></tr></thead><tbody>
      ${[...speeds].sort((a, b) => b[1].length - a[1].length).map(([k, l]) => { const r = wdl(l), a = avgAcc(l); return `<tr><td>${esc(k === 'unknown' ? 'Not recorded' : cap(k))}</td><td class="r num">${l.length}</td><td class="r num">${r.score == null ? '–' : Math.round(r.score) + '%'}</td><td class="r num">${a == null ? '–' : a.toFixed(1)}</td></tr>`; }).join('')}
      </tbody></table></section>
  </div>`;
}
