// Second Look: the Play Online lobby: who you are, quick pairing, a game with a friend, and your history.
// License: GPL-3.0-or-later.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const TCS = [
  ['1+0', 'Bullet'], ['3+0', 'Blitz'], ['3+2', 'Blitz'], ['5+0', 'Blitz'],
  ['10+0', 'Rapid'], ['10+5', 'Rapid'], ['15+10', 'Rapid'], ['30+0', 'Classical'],
];
// [tone, short label for the status pill, longer line for the waiting panel]
const VSCOMP = '<a class="lone" href="#/play"><span><b>Play the computer</b><small>Eight levels, works offline</small></span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></a>';
const STATE = {
  idle: ['', 'Not connected', 'Connecting to the game server.'],
  waking: ['wait', 'Waking up', 'Waking the game server. The first visit of the day can take up to a minute.'],
  connecting: ['wait', 'Connecting', 'Connecting to the game server.'],
  online: ['ok', 'Online', ''],
  reconnecting: ['wait', 'Reconnecting', 'The connection dropped. Reconnecting.'],
  offline: ['bad', 'Offline', 'The game server can\u2019t be reached. Check your internet connection; the app keeps trying.'],
};

export function renderLobby(o) {
  const [tone, label, long] = STATE[o.state] || STATE.idle;
  const me = o.me;
  const head = `<div class="vhead"><div><h1>Play Online</h1><p>Real games against people, with clocks. No engine help until the game ends.</p></div>
    <span class="conn ${tone}" role="status"><i></i>${esc(o.state === 'online' ? `${label}${o.lobby ? ` · ${o.lobby.online} online` : ''}` : label)}</span></div>`;
  if (o.state !== 'online' || !me) {
    return head + `<div class="opanel owait">${o.state === 'offline' ? '' : '<span class="spin" aria-hidden="true"></span>'}<p>${esc(long)}</p>
      ${o.state === 'offline' ? '<button class="btn" type="button" data-o="retry">Try again</button>' : ''}</div><div style="height:16px"></div>${VSCOMP}`;
  }
  const back = o.game && o.game.status === 'playing' ? `<div class="obanner"><span>Your game against ${esc(o.game.opp)} is still on.</span><button class="btn primary sm" type="button" data-o="resume">Return to the game</button></div>` : '';
  const seeking = o.seeking;
  const others = new Set((o.lobby && o.lobby.seeking) || []);
  const grid = TCS.map(([tc, kind]) => {
    const on = seeking === tc;
    return `<button type="button" class="otc${on ? ' on' : ''}" data-seek="${tc}" aria-pressed="${on}">
      <b class="num">${tc}</b><small>${on ? '<span class="spin sm"></span> Looking' : kind}</small>${!on && others.has(tc) ? '<i class="waiting" title="Someone is waiting">1 waiting</i>' : ''}</button>`;
  }).join('');
  const rec = me.games ? `${me.wins}W ${me.draws}D ${me.losses}L` : 'No games yet';
  const friend = o.code
    ? `<p>Send your friend the link or the code. The game starts as soon as they join. It works for 30 minutes.</p>
       <div class="ocode"><b class="num">${esc(o.code.code)}</b><button class="btn sm" type="button" data-o="copy">Copy code</button><button class="btn sm primary" type="button" data-o="share">Share link</button></div>
       <p class="muted">${esc(o.code.tc)} · waiting for your friend to join</p>
       <button class="btn sm" type="button" data-o="cancel">Cancel</button>`
    : `<div class="orow"><select class="text" id="oTc" aria-label="Time control">${TCS.map(([tc, k]) => `<option value="${tc}"${tc === '10+0' ? ' selected' : ''}>${tc} · ${k}</option>`).join('')}</select>
         <select class="text" id="oCol" aria-label="Your pieces"><option value="r">Random side</option><option value="w">White</option><option value="b">Black</option></select>
         <button class="btn" type="button" data-o="challenge">Create a code</button></div>
       <div class="orow"><input class="text num" id="oJoin" inputmode="numeric" maxlength="6" placeholder="Friend's 6-digit code" aria-label="Friend's code"><button class="btn" type="button" data-o="join">Join</button></div>`;
  return head + back + `<div class="ogrid">
    <section class="opanel ome">
      <div class="sec-h"><h2>You</h2></div>
      <div class="whoami"><div><b id="oName">${esc(me.name)}</b><small>${esc(rec)}</small></div><div class="r"><b class="num">${me.rating}</b><small>rating</small></div></div>
      <div class="orow"><input class="text" id="oNewName" maxlength="20" placeholder="Change your name" aria-label="New name" value=""><button class="btn sm" type="button" data-o="rename">Save</button></div>
      <details class="odev"><summary>Use on another device</summary>
        <p class="muted">Your games and rating belong to this device. To carry them to your phone or computer, copy this code there. Keep it private: it works like a password.</p>
        <div class="orow"><input class="text" readonly value="${esc(o.transfer)}" aria-label="Your device code" id="oMine"><button class="btn sm" type="button" data-o="copymine">Copy</button></div>
        <div class="orow"><input class="text" id="oTheirs" placeholder="Paste a code from your other device" aria-label="Code from another device"><button class="btn sm" type="button" data-o="usecode">Use</button></div>
      </details>
    </section>
    <section class="opanel oquick"><div class="sec-h"><h2>Quick game</h2>${seeking ? '<button class="btn sm" type="button" data-o="cancel">Stop looking</button>' : ''}</div>
      <div class="otcs">${grid}</div>
      <p class="muted">Pick a time control and you play the next person who picks the same one. Minutes + seconds added per move.</p></section>
    <section class="opanel"><div class="sec-h"><h2>Play a friend</h2></div>${friend}</section>
    <div class="ocomp">${VSCOMP}</div>
    <section class="opanel"><div class="sec-h"><h2>Your online games</h2></div><div id="oHist">${histRows(o)}</div></section>
    <section class="opanel"><div class="sec-h"><h2>Top players</h2></div>${board(o)}</section>
  </div>`;
}

function histRows(o) {
  if (!o.history) return '<p class="muted">Loading</p>';
  if (!o.history.length) return '<p class="muted">Your finished games show here, ready to review.</p>';
  return o.history.slice(0, 12).map(g => {
    const w = g.white_id === o.me.id, opp = w ? g.black_name : g.white_name, d = w ? g.white_delta : g.black_delta;
    const res = g.result === '1/2-1/2' ? 'draw' : (g.result === '1-0') === w ? 'win' : 'loss';
    return `<div class="ohist"><span class="res ${res}">${res === 'win' ? 'W' : res === 'loss' ? 'L' : '½'}</span>
      <span class="t">vs ${esc(opp)}<small>${esc(g.tc)} · ${esc(g.reason || '')}${d ? ` · ${d > 0 ? '+' : ''}${d}` : ''}</small></span>
      <button class="btn sm" type="button" data-review="${esc(g.id)}">Review</button></div>`;
  }).join('');
}
function board(o) {
  if (!o.leaders) return '<p class="muted">Loading</p>';
  if (!o.leaders.length) return '<p class="muted">Nobody has finished a game yet. Be the first.</p>';
  return `<ol class="olead">${o.leaders.slice(0, 10).map(p => `<li${p.id === o.me.id ? ' class="me"' : ''}><span>${esc(p.name)}</span><b class="num">${p.rating}</b></li>`).join('')}</ol>`;
}
