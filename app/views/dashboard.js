// Second Look: the Home dashboard. Pure rendering from the local library; app.js wires the actions.
// License: GPL-3.0-or-later.
import { estimateRating } from '../../coach.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = t => { try { return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); } catch { return ''; } };
const I = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  paste: I('<rect x="6" y="4" width="12" height="16" rx="1.5"/><path d="M9 4h6v3H9zM9 11h6M9 15h4"/>'),
  site: I('<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.4 3.8 5.2 3.8 8.5s-1.2 6.1-3.8 8.5c-2.6-2.4-3.8-5.2-3.8-8.5S9.4 5.9 12 3.5z"/>'),
  analysis: I('<rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M4 12h16M12 4v16"/>'),
  play: I('<rect x="7" y="7" width="10" height="10" rx="1.5"/><path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4"/>'),
  practice: I('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/>'),
  online: I('<path d="M7 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM17 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 20c0-3 2.2-5 5-5s5 2 5 5M12 20c0-3 2.2-5 5-5s5 2 5 5"/>'),
  arrow: I('<path d="M9 6l6 6-6 6"/>'),
};

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}
export function outcomeOf(g) {
  if (g.result === '1/2-1/2') return 'draw';
  if (!g.side || g.result === '*') return null;
  return (g.result === '1-0') === (g.side === 'w') ? 'win' : 'loss';
}
export function myAccuracy(g) { return g.side ? (g.side === 'w' ? g.accW : g.accB) : null; }

export function sparkline(values, w = 320, h = 80) {
  if (values.length < 2) return '';
  const lo = Math.max(0, Math.min(...values) - 5), hi = Math.min(100, Math.max(...values) + 5);
  const x = i => 4 + i * (w - 8) / (values.length - 1), y = v => h - 6 - (v - lo) / Math.max(1, hi - lo) * (h - 12);
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path d="${d} L${x(values.length - 1)},${h} L${x(0)},${h} Z" fill="var(--accent)" opacity=".1"/><path class="ln" d="${d}" fill="none" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/><circle cx="${x(values.length - 1)}" cy="${y(values[values.length - 1])}" r="3.5" fill="var(--accent)"/></svg>`;
}

export function renderDashboard({ games, settings, hasReview, current }) {
  const mine = games.filter(g => myAccuracy(g) != null);
  const avg = mine.length ? mine.reduce((s, g) => s + myAccuracy(g), 0) / mine.length : null;
  const res = { win: 0, draw: 0, loss: 0 };
  games.forEach(g => { const o = outcomeOf(g); if (o) res[o]++; });
  const trend = mine.slice(0, 20).map(myAccuracy).reverse();
  const recent = games.slice(0, 6).map(g => {
    const o = outcomeOf(g), opp = g.side === 'b' ? g.white : g.side === 'w' ? g.black : `${g.white} vs ${g.black}`;
    const a = myAccuracy(g);
    return `<button class="drow" type="button" data-open="${esc(g.id)}">
      <span class="res ${o || 'none'}">${o ? o[0].toUpperCase() : '·'}</span>
      <span class="dmain"><span class="t">${g.side ? 'vs ' : ''}${esc(opp)}</span><span class="s">${esc(g.opening || 'Unknown opening')} · ${fmtDate(g.date)}</span></span>
      <span class="dacc num">${a != null ? a.toFixed(1) : `${(g.accW ?? 0).toFixed(0)}/${(g.accB ?? 0).toFixed(0)}`}</span>
    </button>`;
  }).join('');
  const ccU = settings.ccUser, liU = settings.liUser;
  return `
  <div class="dash">
    <header class="dhead">
      <div><h1>${greeting()}</h1><p>Review a game, study a position or play the engine. Everything runs on this device.</p></div>
    </header>

    <section class="dimport" aria-label="Bring in a game">
      <button class="dact primary" type="button" data-act="paste">${ICON.paste}<span><b>Paste a game</b><small>PGN from any site or app</small></span></button>
      <button class="dact" type="button" data-act="import-cc">${ICON.site}<span><b>Chess.com</b><small>${ccU ? esc(ccU) : 'Import by username'}</small></span></button>
      <button class="dact" type="button" data-act="import-li">${ICON.site}<span><b>Lichess</b><small>${liU ? esc(liU) : 'Import by username'}</small></span></button>
    </section>

    <div class="dgrid">
      <section class="dpanel drecent" aria-labelledby="dRecent">
        <div class="sec-h"><h2 id="dRecent">Recent games</h2><a class="btn sm ghost" href="#/library">All games</a></div>
        ${games.length ? `<div class="dlist">${recent}</div>` : `<div class="dempty"><p>No games yet. Paste or import one, and every review is saved here.</p>${hasReview ? `<a class="btn sm" href="#/review">Open ${esc(current || 'the current review')}</a>` : ''}</div>`}
      </section>

      <section class="dpanel dstats" aria-labelledby="dStats">
        <div class="sec-h"><h2 id="dStats">Your form</h2><a class="btn sm ghost" href="#/stats">Statistics</a></div>
        <div class="dnums">
          <div><b class="num">${games.length}</b><small>games</small></div>
          <div><b class="num">${avg == null ? '–' : avg.toFixed(1)}</b><small>avg accuracy</small></div>
          <div><b class="num">${avg == null ? '–' : '≈' + estimateRating(avg)}</b><small>played like</small></div>
        </div>
        <div class="dspark">${trend.length >= 2 ? sparkline(trend) : `<p class="muted">Your accuracy trend shows here once two of your games are reviewed. ${ccU || liU ? '' : 'Add your usernames in <a href="#/settings">Settings</a> so the app knows which side is you.'}</p>`}</div>
        ${res.win + res.draw + res.loss ? `<div class="dwdl" aria-label="Wins, draws and losses"><span class="w" style="flex:${res.win}"></span><span class="d" style="flex:${res.draw}"></span><span class="l" style="flex:${res.loss}"></span></div><p class="dwdlt"><span>${res.win} won</span><span>${res.draw} drawn</span><span>${res.loss} lost</span></p>` : ''}
      </section>
    </div>

    <section class="dquick" aria-label="Go to">
      <a class="dq" href="#/analysis">${ICON.analysis}<span><b>Analysis Board</b><small>Set up any position with live engine lines</small></span>${ICON.arrow}</a>
      <a class="dq" href="#/play">${ICON.play}<span><b>Play Computer</b><small>Eight levels, then review the game</small></span>${ICON.arrow}</a>
      <a class="dq" href="#/practice">${ICON.practice}<span><b>Practice</b><small>Puzzles from your own mistakes</small></span>${ICON.arrow}</a>
      <a class="dq" href="#/online">${ICON.online}<span><b>Play Online</b><small>Rated games against people, with clocks</small></span>${ICON.arrow}</a>
    </section>
  </div>`;
}
