// Second Look: the Game Library view: search, filters and a dense list.
// License: GPL-3.0-or-later.
import { outcomeOf, myAccuracy } from './dashboard.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = t => { try { return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); } catch { return ''; } };
const SITE = { chesscom: 'Chess.com', lichess: 'Lichess', online: 'Online' };
const SPEEDS = ['ultraBullet', 'bullet', 'blitz', 'rapid', 'classical', 'daily', 'correspondence', 'computer'];
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;

export const libFilters = { q: '', result: 'all', site: 'all', speed: 'all' };

function seg(name, opts, value) {
  return `<div class="fseg" role="radiogroup" aria-label="${esc(name)}">${opts.map(([v, l]) => `<button type="button" role="radio" aria-checked="${v === value}" data-f="${esc(name)}" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</div>`;
}

export function libraryShell(games) {
  if (!games.length) {
    return `<div class="empty"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M5 4h4v16H5zM11 4h4v16h-4zM17.2 5.2l2.8.7-3.6 14.3-2.8-.7"/></svg>
      <p class="muted">No games yet. Import your recent games or review one, and it lands here. Add your Chess.com or Lichess username in <a href="#/settings">Settings</a> so the app knows which side is you.</p>
      <div class="row"><button class="btn primary" type="button" id="libImport2">Import my games</button><button class="btn" type="button" id="libNew">Review a game</button></div></div>`;
  }
  const speeds = SPEEDS.filter(s => games.some(g => g.speed === s));
  return `<div class="ltools">
      <input class="text" id="libQ" type="search" placeholder="Search opponent or opening" aria-label="Search games" value="${esc(libFilters.q)}">
      ${seg('result', [['all', 'All'], ['win', 'Won'], ['draw', 'Drawn'], ['loss', 'Lost']], libFilters.result)}
      ${seg('site', [['all', 'Any site'], ['chesscom', 'Chess.com'], ['lichess', 'Lichess'], ['online', 'Online'], ['other', 'Other']], libFilters.site)}
      ${speeds.length ? seg('speed', [['all', 'Any speed'], ...speeds.map(s => [s, cap(s)])], libFilters.speed) : ''}
      <button class="btn sm" type="button" id="libImport">Import games</button>
    </div>
    <div class="lhead" aria-hidden="true"><span></span><span>Game</span><span>Opening</span><span>Date</span><span class="r">Accuracy</span><span></span></div>
    <div class="llist" id="libList"></div>`;
}

export function libraryRows(games) {
  const f = libFilters, q = f.q.trim().toLowerCase();
  const list = games.filter(g => {
    if (f.result !== 'all' && outcomeOf(g) !== f.result) return false;
    if (f.site !== 'all' && (f.site === 'other' ? !!g.site : g.site !== f.site)) return false;
    if (f.speed !== 'all' && g.speed !== f.speed) return false;
    if (q && ![g.white, g.black, g.opening].some(x => String(x || '').toLowerCase().includes(q))) return false;
    return true;
  });
  if (!list.length) return `<p class="muted lnone">No games match. Try another search or filter.</p>`;
  return list.map(g => {
    const o = outcomeOf(g);
    const opp = g.side ? (g.side === 'w' ? g.black : g.white) : null;
    const title = opp ? `vs ${opp}` : `${g.white} vs ${g.black}`;
    const acc = myAccuracy(g);
    const tags = [SITE[g.site], cap(g.speed), g.side ? (g.side === 'w' ? 'White' : 'Black') : null].filter(Boolean).join(' · ');
    const res = o ? `<span class="res ${o}">${o === 'win' ? 'W' : o === 'loss' ? 'L' : '½'}</span>` : `<span class="res none">${esc(g.result === '1/2-1/2' ? '½' : g.result || '–')}</span>`;
    return `<div class="lrow">${res}
      <button type="button" class="open" data-open="${esc(g.id)}"><span class="t">${esc(title)}</span><span class="s">${esc(tags || 'Reviewed')}</span></button>
      <span class="lop">${esc(g.opening || '–')}</span>
      <span class="ldt">${fmtDate(g.date)}</span>
      <span class="la num">${g.todo ? '<small>Review</small>' : acc != null ? acc.toFixed(1) : `${(g.accW ?? 0).toFixed(0)} / ${(g.accB ?? 0).toFixed(0)}`}</span>
      <button type="button" class="x" data-del="${esc(g.id)}" aria-label="Remove ${esc(title)}"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
    </div>`;
  }).join('') + `<p class="muted lcount">${list.length} of ${games.length} games</p>`;
}
