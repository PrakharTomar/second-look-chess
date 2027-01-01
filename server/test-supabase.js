// Runs the server against a stand-in for Supabase's REST API that answers the way the real one does (empty
// bodies on writes, errors for missing tables), before and after the migration. Part of npm test.
import http from 'node:http';
import { spawn } from 'node:child_process';
import WebSocket from 'ws';
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const BASE = ['id', 'name', 'token_hash', 'rating', 'games', 'wins', 'draws', 'losses', 'last_seen'], MORE = ['r_bullet', 'r_blitz', 'r_rapid', 'r_classical'];
function fake(migrated) {
  const t = { players: [], online_games: [], live_games: [] };
  const srv = http.createServer((q, r) => {
    let b = ''; q.on('data', d => { b += d; }); q.on('end', () => {
      const u = new URL(q.url, 'http://x'), name = u.pathname.split('/').pop(), p = u.searchParams;
      const bad = () => { r.writeHead(400, { 'Content-Type': 'application/json' }); r.end('{"code":"42703","message":"does not exist"}'); };
      if (!migrated && (!['players', 'online_games'].includes(name) || /r_blitz|signals/.test(p.get('select') || ''))) return bad();
      const rows = t[name] || (t[name] = []), body = b ? JSON.parse(b) : null;
      const cols = o => Object.keys(o).every(k => name !== 'players' || BASE.includes(k) || (migrated && MORE.includes(k)));
      const id = (p.get('id') || '').replace('eq.', '');
      if (q.method === 'POST') { if (!cols(body) || (!migrated && name === 'online_games' && 'signals' in body)) return bad(); const i = rows.findIndex(x => x.id && x.id === body.id); if (i >= 0) rows[i] = body; else rows.push(name === 'players' && migrated ? { r_bullet: 1200, r_blitz: 1200, r_rapid: 1200, r_classical: 1200, ...body } : body); r.writeHead(201); return r.end(); }
      if (q.method === 'PATCH') { if (!cols(body)) return bad(); rows.filter(x => x.id === id).forEach(x => Object.assign(x, body)); r.writeHead(204); return r.end(); }
      if (q.method === 'DELETE') { t[name] = rows.filter(x => x.id !== id); r.writeHead(204); return r.end(); }
      r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(id ? rows.filter(x => x.id === id) : rows.slice(0, 20)));
    });
  });
  return { t, srv };
}
for (const migrated of [false, true]) {
  const label = migrated ? 'after the migration: ' : 'before the migration: ', f = fake(migrated), port = 18791 + migrated;
  await new Promise(r => f.srv.listen(port + 10, '127.0.0.1', r));
  const s = spawn(process.execPath, ['index.js'], { cwd: new URL('.', import.meta.url).pathname, env: { ...process.env, PORT: port, SUPABASE_URL: `http://127.0.0.1:${port + 10}`, SUPABASE_SECRET_KEY: 'x', ALLOW_SAME_IP: '1' }, stdio: 'inherit' });
  await wait(900);
  const join = name => new Promise(res => { const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`), box = []; ws.on('message', d => box.push(JSON.parse(d))); ws.on('open', () => ws.send(JSON.stringify({ t: 'hello', name }))); res({ send: m => ws.send(JSON.stringify(m)), get: async t => { for (let i = 0; i < 60; i++) { const k = box.findIndex(m => m.t === t); if (k >= 0) return box.splice(k, 1)[0]; await wait(50); } return null; } }); });
  const a = await join('Ann'), b = await join('Bo'), wa = await a.get('welcome'), wb = await b.get('welcome');
  ok(wa && wb && wa.me.name === 'Ann' && !!wa.token, label + 'players are let in'); if (!wa) { s.kill(); f.srv.close(); continue; }
  a.send({ t: 'seek', tc: '3+2' }); await a.get('seeking'); b.send({ t: 'seek', tc: '3+2' });
  const sa = await a.get('start'), [W, B] = sa.game.you === 'w' ? [a, b] : [b, a], gid = sa.game.id;
  for (const [i, u] of ['f2f3', 'e7e5', 'g2g4', 'd8h4'].entries()) { (i % 2 ? B : W).send({ t: 'move', gid, uci: u, ply: i }); await W.get('move'); await B.get('move'); await wait(60); }
  const e = await W.get('end'); await wait(500);
  ok(e && e.result === '0-1' && f.t.online_games.length === 1, label + 'a finished game is saved');
  const win = f.t.players.find(p => p.wins === 1);
  ok(win && win.rating === 1220 && (migrated ? win.r_blitz === 1220 && win.r_rapid === 1200 : !('r_blitz' in win)), label + 'ratings are saved');
  ok(f.t.live_games.length === 0, label + 'nothing is left behind as a live game');
  s.kill(); f.srv.close();
}
console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
