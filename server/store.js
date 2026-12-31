// Second Look server: where players and finished games are kept.
// With SUPABASE_URL and SUPABASE_SECRET_KEY set, they go to Supabase (Postgres through its REST API).
// Without them the server keeps everything in memory, which is handy for testing.
// License: GPL-3.0-or-later.
import { createHash, randomBytes, randomUUID } from 'node:crypto';

const URL_ = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const KEY = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
export const persistent = !!(URL_ && KEY);

const hash = s => createHash('sha256').update(s).digest('hex');
const mem = { players: new Map(), games: [] };

async function rest(path, { method = 'GET', body, prefer } = {}) {
  const headers = { apikey: KEY, 'Content-Type': 'application/json' };
  // Legacy service_role keys are JWTs and go in Authorization too; new sb_secret_ keys go in apikey only.
  if (KEY.startsWith('eyJ')) headers.Authorization = `Bearer ${KEY}`;
  if (prefer) headers.Prefer = prefer;
  const r = await fetch(`${URL_}/rest/v1/${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`Supabase ${method} ${path.split('?')[0]}: ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.status === 204 ? null : r.json();
}

const pub = p => ({ id: p.id, name: p.name, rating: p.rating, games: p.games, wins: p.wins, draws: p.draws, losses: p.losses });

export async function newPlayer(name) {
  const token = randomBytes(24).toString('base64url');
  const p = { id: randomUUID(), name, token_hash: hash(token), rating: 1200, games: 0, wins: 0, draws: 0, losses: 0 };
  if (persistent) await rest('players', { method: 'POST', body: p, prefer: 'return=minimal' });
  else mem.players.set(p.id, p);
  return { player: p, token };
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
}

export async function saveGame(g) {
  if (persistent) await rest('online_games', { method: 'POST', body: g, prefer: 'return=minimal' });
  else { mem.games.unshift(g); mem.games.length = Math.min(mem.games.length, 500); }
}

export async function gamesOf(id, limit = 20) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) return [];
  const cols = 'id,white_id,black_id,white_name,black_name,white_rating,black_rating,white_delta,black_delta,tc,result,reason,pgn,ended_at';
  if (persistent) return rest(`online_games?or=(white_id.eq.${id},black_id.eq.${id})&select=${cols}&order=ended_at.desc&limit=${limit}`);
  return mem.games.filter(g => g.white_id === id || g.black_id === id).slice(0, limit);
}

export async function leaderboard(limit = 20) {
  if (persistent) return (await rest(`players?games=gt.0&select=id,name,rating,games,wins,draws,losses&order=rating.desc&limit=${limit}`));
  return [...mem.players.values()].filter(p => p.games > 0).sort((a, b) => b.rating - a.rating).slice(0, limit).map(pub);
}

// A small read now and then, so a free Supabase project is not paused for inactivity.
export async function keepAlive() { if (persistent) await rest('players?select=id&limit=1'); }

export { pub };
