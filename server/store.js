// Second Look server: where players and finished games are kept.
// With SUPABASE_URL and SUPABASE_SECRET_KEY set, they go to Supabase (Postgres through its REST API).
// Without them the server keeps everything in memory, which is handy for testing.
// License: GPL-3.0-or-later.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const URL_ = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const KEY = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
export const persistent = !!(URL_ && KEY);

const hash = s => createHash('sha256').update(s).digest('hex');
const mem = { players: new Map(), games: [], live: new Map(), lib: new Map(), friends: [], errors: [] };
// Tests can keep the in-memory store in a file, to check what happens when the server restarts.
const FILE = !persistent && process.env.STORE_FILE;
if (FILE) { try { const d = JSON.parse(readFileSync(FILE, 'utf8')); mem.players = new Map(d.players); mem.games = d.games; mem.live = new Map(d.live); mem.lib = new Map(d.lib); mem.friends = d.friends; } catch {} }
const keep = () => { if (FILE) writeFileSync(FILE, JSON.stringify({ players: [...mem.players], games: mem.games, live: [...mem.live], lib: [...mem.lib], friends: mem.friends })); };

// Which optional tables and columns exist (supabase/migrations). Anything missing just stays off.
export const has = { speeds: !persistent, live: !persistent, sync: !persistent, friends: !persistent, errors: !persistent, signals: !persistent };
export async function detect() {
  if (!persistent) return has;
  const probe = async (k, path) => { if (has[k]) return; try { await rest(path); has[k] = true; } catch {} };
  await Promise.all([probe('speeds', 'players?select=r_blitz&limit=1'), probe('live', 'live_games?select=id&limit=1'), probe('sync', 'library_games?select=game_id&limit=1'),
    probe('friends', 'friends?select=a&limit=1'), probe('errors', 'client_errors?select=id&limit=1'), probe('signals', 'online_games?select=signals&limit=1')]);
  return has;
}
export const SPEEDS = ['bullet', 'blitz', 'rapid', 'classical'];
// A player's rating at one speed; before the migration there is one rating for everything.
export const ratingAt = (p, speed) => (has.speeds && p['r_' + speed] != null ? p['r_' + speed] : p.rating);
const UUID = /^[0-9a-f-]{36}$/i;

async function rest(path, { method = 'GET', body, prefer } = {}) {
  const headers = { apikey: KEY, 'Content-Type': 'application/json' };
  // Legacy service_role keys are JWTs and go in Authorization too; new sb_secret_ keys go in apikey only.
  if (KEY.startsWith('eyJ')) headers.Authorization = `Bearer ${KEY}`;
  if (prefer) headers.Prefer = prefer;
  const r = await fetch(`${URL_}/rest/v1/${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`Supabase ${method} ${path.split('?')[0]}: ${r.status} ${(await r.text()).slice(0, 200)}`);
  // A write with return=minimal answers 201 with an empty body, which is not JSON.
  const text = await r.text();
  return text ? JSON.parse(text) : null;
}

const pub = p => ({ id: p.id, name: p.name, rating: p.rating, games: p.games, wins: p.wins, draws: p.draws, losses: p.losses,
  ...(has.speeds ? { ratings: Object.fromEntries(SPEEDS.map(s => [s, ratingAt(p, s)])) } : {}) });

export async function newPlayer(name) {
  const token = randomBytes(24).toString('base64url');
  const p = { id: randomUUID(), name, token_hash: hash(token), rating: 1200, games: 0, wins: 0, draws: 0, losses: 0 };
  const extra = { r_bullet: 1200, r_blitz: 1200, r_rapid: 1200, r_classical: 1200 };
  if (persistent) await rest('players', { method: 'POST', body: p, prefer: 'return=minimal' });
  else { mem.players.set(p.id, Object.assign(p, extra)); keep(); }
  return { player: Object.assign(p, extra), token };
}

// The player whose id and token match, or null.
export async function findPlayer(id, token) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id || '')) || !token) return null;
  let p;
  if (persistent) [p] = await rest(`players?id=eq.${id}&select=*`);
  else p = mem.players.get(id);
  if (!p || p.token_hash !== hash(String(token))) return null;
  return p;
}

export async function updatePlayer(p, fields) {
  Object.assign(p, fields);
  if (persistent) await rest(`players?id=eq.${p.id}`, { method: 'PATCH', body: { ...fields, last_seen: new Date().toISOString() }, prefer: 'return=minimal' });
  else keep();
}
export async function getPlayer(id) {
  if (!UUID.test(String(id || ''))) return null;
  if (persistent) return (await rest(`players?id=eq.${id}&select=*`))[0] || null;
  return mem.players.get(id) || null;
}

export async function saveGame(g) {
  if (!has.signals) { g = { ...g }; delete g.signals; }
  if (persistent) await rest('online_games', { method: 'POST', body: g, prefer: 'return=minimal' });
  else { mem.games.unshift(g); mem.games.length = Math.min(mem.games.length, 500); keep(); }
}

export async function gamesOf(id, limit = 20) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) return [];
  const cols = 'id,white_id,black_id,white_name,black_name,white_rating,black_rating,white_delta,black_delta,tc,result,reason,pgn,ended_at';
  if (persistent) return rest(`online_games?or=(white_id.eq.${id},black_id.eq.${id})&select=${cols}&order=ended_at.desc&limit=${limit}`);
  return mem.games.filter(g => g.white_id === id || g.black_id === id).slice(0, limit);
}

export async function leaderboard(limit = 20, speed = null) {
  if (has.speeds && SPEEDS.includes(speed)) {
    const col = 'r_' + speed;
    const rows = persistent ? await rest(`players?games=gt.0&${col}=neq.1200&select=id,name,rating:${col},games&order=${col}.desc&limit=${limit}`)
      : [...mem.players.values()].filter(p => p.games > 0 && p[col] !== 1200).map(p => ({ id: p.id, name: p.name, rating: p[col], games: p.games })).sort((a, b) => b.rating - a.rating).slice(0, limit);
    return rows;
  }
  if (persistent) return (await rest(`players?games=gt.0&select=id,name,rating,games,wins,draws,losses&order=rating.desc&limit=${limit}`));
  return [...mem.players.values()].filter(p => p.games > 0).sort((a, b) => b.rating - a.rating).slice(0, limit).map(pub);
}

// ---------- live games, so a restart or a deploy does not end them ----------
export async function saveLive(id, w, b, state) {
  if (!has.live) return;
  const row = { id, w, b, state, updated_at: new Date().toISOString() };
  if (persistent) await rest('live_games?on_conflict=id', { method: 'POST', body: row, prefer: 'resolution=merge-duplicates,return=minimal' });
  else { mem.live.set(id, row); keep(); }
}
export async function dropLive(id) {
  if (!has.live) return;
  if (persistent) await rest(`live_games?id=eq.${id}`, { method: 'DELETE', prefer: 'return=minimal' });
  else { mem.live.delete(id); keep(); }
}
export async function liveOf(pid, maxAgeMs) {
  if (!has.live || !UUID.test(String(pid || ''))) return null;
  const from = new Date(Date.now() - maxAgeMs).toISOString();
  if (persistent) return (await rest(`live_games?or=(w.eq.${pid},b.eq.${pid})&updated_at=gt.${from}&select=*&order=updated_at.desc&limit=1`))[0] || null;
  return [...mem.live.values()].filter(r => (r.w === pid || r.b === pid) && r.updated_at > from).pop() || null;
}
export async function sweepLive() { if (persistent && has.live) await rest(`live_games?updated_at=lt.${new Date(Date.now() - 86_400_000).toISOString()}`, { method: 'DELETE', prefer: 'return=minimal' }); }

// ---------- library sync ----------
export async function libPut(pid, changes) {
  const t = Date.now();
  const rows = changes.map((c, i) => ({ player_id: pid, game_id: c.id, data: c.deleted ? null : c.data, deleted: !!c.deleted, updated_at: new Date(t + i).toISOString() }));
  if (!rows.length) return;
  if (persistent) await rest('library_games?on_conflict=player_id,game_id', { method: 'POST', body: rows, prefer: 'resolution=merge-duplicates,return=minimal' });
  else { for (const r of rows) mem.lib.set(pid + r.game_id, r); keep(); }
}
export async function libSince(pid, since, limit = 60) {
  if (persistent) return rest(`library_games?player_id=eq.${pid}&updated_at=gt.${encodeURIComponent(since)}&select=game_id,data,deleted,updated_at&order=updated_at.asc&limit=${limit}`);
  return [...mem.lib.values()].filter(r => r.player_id === pid && Date.parse(r.updated_at) > Date.parse(since)).sort((a, b) => (a.updated_at < b.updated_at ? -1 : 1)).slice(0, limit);
}

// ---------- friends ----------
export async function friendRows(pid) {
  if (!has.friends) return [];
  if (persistent) return rest(`friends?or=(a.eq.${pid},b.eq.${pid})&select=a,b,status&limit=200`);
  return mem.friends.filter(f => f.a === pid || f.b === pid);
}
export async function friendAdd(a, b) {
  if (persistent) await rest('friends?on_conflict=a,b', { method: 'POST', body: { a, b, status: 'pending' }, prefer: 'resolution=ignore-duplicates,return=minimal' });
  else if (!mem.friends.some(f => f.a === a && f.b === b)) { mem.friends.push({ a, b, status: 'pending' }); keep(); }
}
export async function friendAccept(a, b) {
  if (persistent) await rest(`friends?a=eq.${a}&b=eq.${b}`, { method: 'PATCH', body: { status: 'accepted' }, prefer: 'return=minimal' });
  else { const f = mem.friends.find(x => x.a === a && x.b === b); if (f) f.status = 'accepted'; keep(); }
}
export async function friendDrop(a, b) {
  if (persistent) await rest(`friends?or=(and(a.eq.${a},b.eq.${b}),and(a.eq.${b},b.eq.${a}))`, { method: 'DELETE', prefer: 'return=minimal' });
  else { mem.friends = mem.friends.filter(f => !((f.a === a && f.b === b) || (f.a === b && f.b === a))); keep(); }
}
export async function playersById(ids) {
  ids = ids.filter(i => UUID.test(i)); if (!ids.length) return [];
  if (persistent) return rest(`players?id=in.(${ids.join(',')})&select=*`);
  return ids.map(i => mem.players.get(i)).filter(Boolean);
}
export async function saveError(e) {
  if (!has.errors) return;
  if (persistent) await rest('client_errors', { method: 'POST', body: e, prefer: 'return=minimal' }); else mem.errors.push(e);
}

// A small read now and then, so a free Supabase project is not paused for inactivity.
export async function keepAlive() { if (persistent) await rest('players?select=id&limit=1'); }

export { pub };
