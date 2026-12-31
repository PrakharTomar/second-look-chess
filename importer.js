// Second Look: recent games from Chess.com and Lichess public APIs.
// Uses the Android app's network bridge when there is one, and the browser's fetch on the
// GitHub Pages site. License: GPL-3.0-or-later.

const bridged = () => !!(window.AndroidBridge && window.AndroidBridge.httpStart);
// On the web, the browser fetches the public game APIs directly (both allow it). That works on the
// GitHub Pages or Vercel site; pages served with a strict content policy, like the claude.ai preview, cannot.
const webImport = () => typeof location !== 'undefined' && (
  (location.protocol === 'https:' && !/(^|\.)(claude\.ai|claude\.site|claudeusercontent\.com)$/i.test(location.hostname))
  || /^(localhost|127\.0\.0\.1)$/.test(location.hostname));
export const canImport = () => bridged() || webImport();
export const validUser = u => /^[A-Za-z0-9_-]{2,30}$/.test(u);
const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function httpGet(url, accept = 'application/json') {
  if (!bridged()) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 30000);
    try {
      const r = await fetch(url, { headers: { Accept: accept }, signal: ctl.signal, credentials: 'omit' });
      return { status: r.status, body: await r.text() };
    } catch (err) {
      if (err && err.name === 'AbortError') throw new Error('The site took too long to answer.');
      return { status: 0, body: '' };
    } finally { clearTimeout(timer); }
  }
  const b = window.AndroidBridge;
  const id = b.httpStart(url, accept);
  const t0 = Date.now();
  while (Date.now() - t0 < 30000) {
    await sleep(120);
    const r = b.httpResult(id);
    if (!r) continue;
    const nl = r.indexOf('\n');
    return { status: +r.slice(0, nl), body: r.slice(nl + 1) };
  }
  throw new Error('The site took too long to answer.');
}

function problem(status, site) {
  if (status === 404) return `No player with that username on ${site}.`;
  if (status === 429) return `${site} asked us to slow down. Try again in a minute.`;
  if (status === 0) return `Could not reach ${site}. Check your internet connection.`;
  return `${site} answered with an error (${status}).`;
}

function outcome(result, side) {
  if (result === '1/2-1/2') return 'draw';
  if (!side || result === '*') return null;
  return (result === '1-0') === (side === 'w') ? 'win' : 'loss';
}

export async function fetchGames(site, user, max = 25) {
  const u = user.trim();
  if (!validUser(u)) throw new Error('Usernames use letters, numbers, - and _ only.');
  const me = u.toLowerCase();
  const out = [];
  if (site === 'chesscom') {
    const a = await httpGet(`https://api.chess.com/pub/player/${me}/games/archives`);
    if (a.status !== 200) throw new Error(problem(a.status, 'Chess.com'));
    const archives = (JSON.parse(a.body).archives || []).slice(-3).reverse();
    for (const url of archives) {
      if (!/^https:\/\/api\.chess\.com\/pub\/player\/[^/]+\/games\/\d{4}\/\d{2}$/.test(url)) continue;
      const r = await httpGet(url);
      if (r.status !== 200) throw new Error(problem(r.status, 'Chess.com'));
      const games = (JSON.parse(r.body).games || []).filter(g => g.rules === 'chess' && g.pgn).sort((x, y) => y.end_time - x.end_time);
      for (const g of games) {
        const side = g.white.username.toLowerCase() === me ? 'w' : g.black.username.toLowerCase() === me ? 'b' : null;
        const result = (g.pgn.match(/\[Result "([^"]+)"\]/) || [])[1] || '*';
        out.push({
          site, pgn: g.pgn, white: g.white.username, black: g.black.username, whiteElo: g.white.rating, blackElo: g.black.rating,
          side, result, outcome: outcome(result, side), speed: g.time_class, date: g.end_time * 1000,
        });
        if (out.length >= max) return out;
      }
    }
    return out;
  }
  const r = await httpGet(`https://lichess.org/api/games/user/${encodeURIComponent(u)}?max=${max}&pgnInJson=true&clocks=false&evals=false&opening=true`, 'application/x-ndjson');
  if (r.status !== 200) throw new Error(problem(r.status, 'Lichess'));
  for (const line of r.body.split('\n')) {
    if (!line.trim()) continue;
    let g; try { g = JSON.parse(line); } catch { continue; }
    if (g.variant !== 'standard' || !g.pgn) continue;
    const w = (g.players.white.user || {}).name || 'Anonymous', b = (g.players.black.user || {}).name || 'Anonymous';
    const side = w.toLowerCase() === me ? 'w' : b.toLowerCase() === me ? 'b' : null;
    const result = (g.pgn.match(/\[Result "([^"]+)"\]/) || [])[1] || (g.winner === 'white' ? '1-0' : g.winner === 'black' ? '0-1' : '*');
    out.push({
      site, pgn: g.pgn, white: w, black: b, whiteElo: g.players.white.rating, blackElo: g.players.black.rating,
      side, result, outcome: outcome(result, side), speed: g.speed, date: g.createdAt,
    });
  }
  return out;
}
