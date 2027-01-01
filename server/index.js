// Second Look game server: pairs players, checks every move and runs the clocks.
// One WebSocket per player at /ws, plus a few JSON endpoints under /api.
// License: GPL-3.0-or-later.
import http from 'node:http';
import { randomUUID, randomInt } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { Chess } from 'chess.js';
import * as store from './store.js';

const PORT = +process.env.PORT || 8787;
const FIRST_MOVE_MS = 30_000;     // each side's first move; the clocks start after Black's first move
const ABANDON_MS = 90_000;        // a player who stays disconnected this long loses
const SEEK_TCS = ['1+0', '3+0', '3+2', '5+0', '10+0', '10+5', '15+10', '30+0'];
const started = Date.now();

const conns = new Map();      // player id -> Set of sockets
const players = new Map();    // player id -> player record (cached)
const games = new Map();      // game id -> live game
const seeks = new Map();      // tc -> player id waiting
const codes = new Map();      // challenge code -> { by, tc, color, at }

const SYNC_ON = () => store.has.sync;
const links = new Map();      // short code -> { id, token, at }, to add another device
const pairs = new Map();      // "idA idB" -> times of their rated games today
const UUID = /^[0-9a-f-]{36}$/i;

// A simple allowance per key: n calls, refilled evenly over the window.
const buckets = new Map();
function allow(key, n, ms) {
  const now = Date.now(), b = buckets.get(key) || { v: n, t: now };
  b.v = Math.min(n, b.v + (now - b.t) / ms * n); b.t = now; buckets.set(key, b);
  if (b.v < 1) return false; b.v--; return true;
}
setInterval(() => { for (const [k, b] of buckets) if (Date.now() - b.t > 3600_000) buckets.delete(k); }, 600_000).unref();
const ipOf = req => String(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();

const cleanName = s => String(s || '').replace(/[^\p{L}\p{N} _.\-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 20);
const parseTc = tc => { const m = /^(\d{1,3})\+(\d{1,2})$/.exec(String(tc)); if (!m) return null; const base = +m[1], inc = +m[2]; if (base < 1 || base > 180) return null; return { base: base * 60_000, inc: inc * 1000, label: tc }; };
const speedOf = tc => { const t = tc.base / 1000 + 40 * tc.inc / 1000; return t < 180 ? 'bullet' : t < 480 ? 'blitz' : t < 1500 ? 'rapid' : 'classical'; };

function send(id, msg) {
  const set = conns.get(id); if (!set) return;
  const s = JSON.stringify(msg);
  for (const ws of set) if (ws.readyState === 1) ws.send(s);
}
const online = id => (conns.get(id)?.size || 0) > 0;

// ---------- games ----------
function clocksNow(g) {
  const c = { ...g.clock };
  if (g.status === 'playing' && g.clockOn) c[g.chess.turn()] = Math.max(0, c[g.chess.turn()] - (Date.now() - g.turnAt));
  return c;
}
function gameView(g, forId) {
  return {
    id: g.id, tc: g.tc.label, rated: g.rated,
    speed: speedOf(g.tc),
    white: { ...store.pub(players.get(g.w)), rating: store.ratingAt(players.get(g.w), speedOf(g.tc)), online: online(g.w) },
    black: { ...store.pub(players.get(g.b)), rating: store.ratingAt(players.get(g.b), speedOf(g.tc)), online: online(g.b) },
    you: forId === g.w ? 'w' : forId === g.b ? 'b' : null,
    moves: g.moves, clocks: clocksNow(g), clockOn: g.clockOn, turn: g.chess.turn(), status: g.status,
    drawOffer: g.drawOffer, firstMoveBy: g.clockOn ? null : g.turnAt + FIRST_MOVE_MS,
  };
}
// Games count for rating only when they can't easily be staged: not from one connection, and not the
// same two players over and over in a day.
function mayRate(a, b) {
  const ips = id => new Set([...(conns.get(id) || [])].map(ws => ws.ip).filter(Boolean));
  const ia = ips(a), ib = ips(b);
  if (!process.env.ALLOW_SAME_IP) for (const x of ia) if (ib.has(x)) return false;
  const k = [a, b].sort().join(' '), day = (pairs.get(k) || []).filter(t => Date.now() - t < 86_400_000);
  pairs.set(k, day);
  return day.length < 5;
}
// Save the game as it stands. Writes for one game go out one at a time and in order.
function persist(g) {
  const state = { tc: g.tc.label, rated: g.rated, moves: g.moves, clock: g.clock, clockOn: g.clockOn, startedAt: g.startedAt, times: g.times };
  g.saving = (g.saving || Promise.resolve()).then(() => g.status === 'playing' && store.saveLive(g.id, g.w, g.b, { ...state, moves: [...state.moves], clock: { ...state.clock } })).catch(e => console.error('live save', e.message));
}
// After a restart, bring back the game a returning player was in. Time lost to the restart is not counted.
async function revive(pid) {
  const row = await store.liveOf(pid, 20 * 60_000).catch(() => null);
  if (!row || games.has(row.id)) return;
  const ps = [];
  for (const id of [row.w, row.b]) { const p = players.get(id) || await store.getPlayer(id).catch(() => null); if (!p) return; ps.push(p); }
  if (games.has(row.id) || ps.some(p => games.get(p.gameId)?.status === 'playing')) return;
  const st = row.state, chess = new Chess();
  try { for (const u of st.moves) chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { return; }
  const g = { id: row.id, tc: parseTc(st.tc), w: row.w, b: row.b, rated: st.rated, chess, moves: [...st.moves], clock: { ...st.clock }, clockOn: st.clockOn, times: st.times || [],
    turnAt: Date.now(), status: 'playing', drawOffer: null, timer: null, startedAt: st.startedAt, rematch: null };
  games.set(g.id, g);
  for (const p of ps) { players.set(p.id, p); p.gameId = g.id; }
  const other = pid === g.w ? g.b : g.w;
  if (!online(other)) watchAbsent(g, other);
  arm(g);
}
function watchAbsent(g, id) {
  const side = g.w === id ? 'w' : 'b';
  if (g.abandon) clearTimeout(g.abandon.timer);
  g.abandon = { id, timer: setTimeout(() => {
    if (online(id)) return;
    const both = !online(side === 'w' ? g.b : g.w);
    endGame(g, g.moves.length < 2 || both ? null : side === 'w' ? '0-1' : '1-0', g.moves.length < 2 || both ? 'aborted' : 'abandonment');
  }, ABANDON_MS) };
}
function startGame(a, b, tc, colorOfA = 'r', rated = true) {
  const aWhite = colorOfA === 'w' || (colorOfA === 'r' && randomInt(2) === 0);
  const g = {
    id: randomUUID(), tc, w: aWhite ? a : b, b: aWhite ? b : a, rated: rated && mayRate(a, b), times: [],
    chess: new Chess(), moves: [], clock: { w: tc.base, b: tc.base }, clockOn: false,
    turnAt: Date.now(), status: 'playing', drawOffer: null, timer: null, startedAt: new Date().toISOString(), rematch: null,
  };
  games.set(g.id, g);
  for (const id of [g.w, g.b]) { const p = players.get(id); p.gameId = g.id; send(id, { t: 'start', game: gameView(g, id) }); }
  if (g.rated) { const k = [a, b].sort().join(' '); pairs.get(k).push(Date.now()); }
  arm(g); persist(g);
  return g;
}
function arm(g) {
  clearTimeout(g.timer);
  if (g.status !== 'playing') return;
  const side = g.chess.turn();
  const wait = g.clockOn ? g.clock[side] - (Date.now() - g.turnAt) : g.turnAt + FIRST_MOVE_MS - Date.now();
  g.timer = setTimeout(() => onTimer(g), Math.max(0, wait) + 30);
}
function onTimer(g) {
  if (g.status !== 'playing') return;
  const side = g.chess.turn();
  if (!g.clockOn) return endGame(g, null, 'aborted', 'No first move in time');
  const left = g.clock[side] - (Date.now() - g.turnAt);
  if (left > 0) return arm(g);
  g.clock[side] = 0;
  // Out of time loses, unless the other side has nothing left that could mate.
  const other = side === 'w' ? 'b' : 'w';
  const canMate = g.chess.board().flat().some(p => p && p.color === other && p.type !== 'k') && !insufficientFor(g.chess, other);
  endGame(g, canMate ? (other === 'w' ? '1-0' : '0-1') : '1/2-1/2', canMate ? 'timeout' : 'timeout against insufficient material');
}
function insufficientFor(chess, color) {
  const mine = chess.board().flat().filter(p => p && p.color === color && p.type !== 'k').map(p => p.type);
  return mine.length === 0 || (mine.length === 1 && (mine[0] === 'n' || mine[0] === 'b'));
}
function onMove(id, ws, msg) {
  const g = games.get(msg.gid);
  if (!g || g.status !== 'playing') return send(id, { t: 'error', msg: 'That game is over.' });
  const side = id === g.w ? 'w' : id === g.b ? 'b' : null;
  if (!side || g.chess.turn() !== side) return send(id, { t: 'sync', game: gameView(g, id) });
  if (msg.ply !== g.moves.length) return send(id, { t: 'sync', game: gameView(g, id) });
  const uci = String(msg.uci || '');
  let mv;
  try { mv = g.chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined }); } catch { mv = null; }
  if (!mv) return send(id, { t: 'sync', game: gameView(g, id) });
  const now = Date.now();
  if (g.clockOn) {
    g.clock[side] -= now - g.turnAt;
    if (g.clock[side] <= 0) { g.chess.undo(); g.clock[side] = 0; return onTimer(g); }
    g.clock[side] += g.tc.inc;
  }
  g.times.push(Math.round((now - g.turnAt) / 100) / 10);
  g.moves.push(mv.lan);
  if (!g.clockOn && side === 'b') g.clockOn = true;
  g.turnAt = now;
  if (g.drawOffer && g.drawOffer !== side) g.drawOffer = null;
  const clocks = clocksNow(g);
  for (const pid of [g.w, g.b]) send(pid, { t: 'move', gid: g.id, uci: mv.lan, san: mv.san, ply: g.moves.length, clocks, clockOn: g.clockOn, drawOffer: g.drawOffer });
  const c = g.chess;
  if (c.isCheckmate()) return endGame(g, side === 'w' ? '1-0' : '0-1', 'checkmate');
  if (c.isStalemate()) return endGame(g, '1/2-1/2', 'stalemate');
  if (c.isInsufficientMaterial()) return endGame(g, '1/2-1/2', 'insufficient material');
  if (c.isThreefoldRepetition()) return endGame(g, '1/2-1/2', 'repetition');
  if (c.isDrawByFiftyMoves()) return endGame(g, '1/2-1/2', 'the 50-move rule');
  arm(g); persist(g);
}
const expected = (a, b) => 1 / (1 + 10 ** ((b - a) / 400));
// A hint for manual review, never a verdict: people's thinking time varies, and very even timing over a
// long game is unusual. Nobody is punished automatically.
export function timingSignal(times) {
  const t = times.filter((_, i) => i >= 6);
  if (t.length < 15) return null;
  const mean = t.reduce((a, b) => a + b, 0) / t.length, sd = Math.sqrt(t.reduce((a, b) => a + (b - mean) ** 2, 0) / t.length);
  return { n: t.length, mean: +mean.toFixed(2), cv: +(sd / (mean || 1)).toFixed(2), even: mean > 2 && sd / mean < .3 };
}
async function endGame(g, result, reason) {
  if (g.status !== 'playing') return;
  clearTimeout(g.timer); clearTimeout(g.abandon?.timer);
  g.status = 'over'; g.result = result; g.reason = reason;
  if (g.clockOn) g.clock[g.chess.turn()] = Math.max(0, g.clock[g.chess.turn()] - (Date.now() - g.turnAt));
  const W = players.get(g.w), B = players.get(g.b);
  const speed = speedOf(g.tc), rw = store.ratingAt(W, speed), rb = store.ratingAt(B, speed);
  let dw = 0, db = 0;
  if (result && g.rated && g.moves.length >= 2) {
    const sw = result === '1-0' ? 1 : result === '0-1' ? 0 : 0.5;
    const kOf = p => p.games < 20 ? 40 : 20;
    dw = Math.round(kOf(W) * (sw - expected(rw, rb)));
    db = Math.round(kOf(B) * ((1 - sw) - expected(rb, rw)));
  }
  const ratingsBefore = { w: rw, b: rb };
  (g.saving || Promise.resolve()).then(() => store.dropLive(g.id)).catch(e => console.error('live drop', e.message));
  for (const id of [g.w, g.b]) send(id, { t: 'end', gid: g.id, result, reason, clocks: { ...g.clock }, delta: { w: dw, b: db }, rated: g.rated, ratings: { w: rw + dw, b: rb + db } });
  for (const [p, d, me] of [[W, dw, 'w'], [B, db, 'b']]) if (p.gameId === g.id) p.gameId = null;
  setTimeout(() => games.delete(g.id), 10 * 60_000);
  if (!result) return;   // aborted games leave no trace
  const score = (me) => result === '1/2-1/2' ? 'draws' : (result === '1-0') === (me === 'w') ? 'wins' : 'losses';
  try {
    const at = (p, d) => (store.has.speeds ? { ['r_' + speed]: store.ratingAt(p, speed) + d } : {});
    await store.updatePlayer(W, { ...at(W, dw), rating: W.rating + dw, games: W.games + 1, [score('w')]: W[score('w')] + 1 });
    await store.updatePlayer(B, { ...at(B, db), rating: B.rating + db, games: B.games + 1, [score('b')]: B[score('b')] + 1 });
    await store.saveGame({
      id: g.id, white_id: g.w, black_id: g.b, white_name: W.name, black_name: B.name,
      white_rating: ratingsBefore.w, black_rating: ratingsBefore.b, white_delta: dw, black_delta: db,
      tc: g.tc.label, speed, rated: g.rated, signals: { w: timingSignal(g.times.filter((_, i) => i % 2 === 0)), b: timingSignal(g.times.filter((_, i) => i % 2)) }, moves: g.moves.join(' '), pgn: pgnOf(g, W, B),
      result, reason, started_at: g.startedAt, ended_at: new Date().toISOString(),
    });
  } catch (e) { console.error('save failed', e.message); }
}
function pgnOf(g, W, B) {
  const d = new Date(g.startedAt), date = `${d.getUTCFullYear()}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${String(d.getUTCDate()).padStart(2, '0')}`;
  const [base, inc] = g.tc.label.split('+').map(Number);
  const tags = { Event: 'Second Look online game', Site: 'Second Look', Date: date, White: W.name, Black: B.name, Result: g.result, WhiteElo: W.rating, BlackElo: B.rating, TimeControl: `${base * 60}+${inc}`, Termination: g.reason };
  const c = new Chess(); let body = '';
  g.moves.forEach((u, i) => { const m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); body += (i % 2 === 0 ? `${i / 2 + 1}. ` : '') + m.san + ' '; });
  return Object.entries(tags).map(([k, v]) => `[${k} "${String(v).replace(/"/g, "'")}"]`).join('\n') + '\n\n' + body + g.result;
}

// ---------- messages ----------
async function onHello(ws, msg) {
  let p = await store.findPlayer(msg.id, msg.token).catch(() => null);
  let token = null;
  if (p) { p = players.get(p.id) || p; }
  else ({ player: p, token } = await store.newPlayer(cleanName(msg.name) || `Guest ${randomInt(1000, 9999)}`));
  players.set(p.id, p);
  ws.pid = p.id;
  if (!conns.has(p.id)) conns.set(p.id, new Set());
  conns.get(p.id).add(ws);
  if (!games.has(p.gameId) && Date.now() - started < 20 * 60_000) await revive(p.id);
  const g = p.gameId && games.get(p.gameId);
  ws.send(JSON.stringify({ t: 'welcome', me: store.pub(p), token, has: { sync: SYNC_ON(), friends: store.has.friends, speeds: store.has.speeds }, game: g && g.status === 'playing' ? gameView(g, p.id) : null, seeking: [...seeks].find(([, id]) => id === p.id)?.[0] || null }));
  if (g && g.status === 'playing') { const o = g.w === p.id ? g.b : g.w; send(o, { t: 'opp', gid: g.id, online: true }); if (g.abandon?.id === p.id) { clearTimeout(g.abandon.timer); g.abandon = null; } }
}
function onClose(ws) {
  const id = ws.pid; if (!id) return;
  const set = conns.get(id); set?.delete(ws);
  if (set && set.size) return;
  conns.delete(id);
  for (const [tc, pid] of seeks) if (pid === id) seeks.delete(tc);
  const p = players.get(id), g = p?.gameId && games.get(p.gameId);
  if (g && g.status === 'playing') {
    const side = g.w === id ? 'w' : 'b', o = side === 'w' ? g.b : g.w;
    send(o, { t: 'opp', gid: g.id, online: false, back: Date.now() + ABANDON_MS });
    watchAbsent(g, id);
  }
}
function busy(id) { const g = games.get(players.get(id)?.gameId); return g && g.status === 'playing'; }
function stopSeeking(id) { for (const [tc, pid] of seeks) if (pid === id) seeks.delete(tc); for (const [c, v] of codes) if (v.by === id) codes.delete(c); }

const handlers = {
  ping: (id, ws) => ws.send('{"t":"pong"}'),
  name: async (id, ws, m) => { const n = cleanName(m.name); if (n.length < 2) return send(id, { t: 'error', msg: 'Pick a name of 2 to 20 letters.' }); await store.updatePlayer(players.get(id), { name: n }); send(id, { t: 'me', me: store.pub(players.get(id)) }); },
  seek: (id, ws, m) => {
    const tc = parseTc(m.tc); if (!tc || !SEEK_TCS.includes(m.tc)) return send(id, { t: 'error', msg: 'Unknown time control.' });
    if (busy(id)) return send(id, { t: 'error', msg: 'Finish your game first.' });
    stopSeeking(id);
    const other = seeks.get(m.tc);
    if (other && other !== id && online(other) && !busy(other)) { seeks.delete(m.tc); stopSeeking(other); return startGame(other, id, tc); }
    seeks.set(m.tc, id); send(id, { t: 'seeking', tc: m.tc });
  },
  cancel: id => { stopSeeking(id); send(id, { t: 'seeking', tc: null }); },
  challenge: (id, ws, m) => {
    const tc = parseTc(m.tc); if (!tc) return send(id, { t: 'error', msg: 'Unknown time control.' });
    if (busy(id)) return send(id, { t: 'error', msg: 'Finish your game first.' });
    stopSeeking(id);
    let code; do code = String(randomInt(100000, 1000000)); while (codes.has(code));
    codes.set(code, { by: id, tc, color: ['w', 'b'].includes(m.color) ? m.color : 'r', at: Date.now() });
    send(id, { t: 'code', code, tc: m.tc });
  },
  join: (id, ws, m) => {
    const c = codes.get(String(m.code || '').trim());
    if (!c || !online(c.by)) return send(id, { t: 'error', msg: 'That code has expired or is wrong.' });
    if (c.by === id) return send(id, { t: 'error', msg: 'Send the code to your friend; you can\u2019t join your own game.' });
    if (busy(id) || busy(c.by)) return send(id, { t: 'error', msg: 'One of you is already playing.' });
    codes.delete(String(m.code).trim()); stopSeeking(id); stopSeeking(c.by);
    startGame(c.by, id, c.tc, c.color, false);
  },
  move: onMove,
  resign: (id, ws, m) => { const g = games.get(m.gid); if (!g || g.status !== 'playing' || ![g.w, g.b].includes(id)) return; if (g.moves.length < 2) return endGame(g, null, 'aborted'); endGame(g, id === g.w ? '0-1' : '1-0', 'resignation'); },
  abort: (id, ws, m) => { const g = games.get(m.gid); if (!g || g.status !== 'playing' || ![g.w, g.b].includes(id) || g.moves.length >= 2) return; endGame(g, null, 'aborted'); },
  draw: (id, ws, m) => {
    const g = games.get(m.gid); if (!g || g.status !== 'playing' || ![g.w, g.b].includes(id)) return;
    const side = id === g.w ? 'w' : 'b';
    if (g.drawOffer && g.drawOffer !== side) return endGame(g, '1/2-1/2', 'agreement');
    if (g.moves.length < 2) return;
    g.drawOffer = side;
    for (const pid of [g.w, g.b]) send(pid, { t: 'draw', gid: g.id, by: side });
  },
  decline: (id, ws, m) => { const g = games.get(m.gid); if (!g || g.status !== 'playing' || !g.drawOffer) return; g.drawOffer = null; for (const pid of [g.w, g.b]) send(pid, { t: 'draw', gid: g.id, by: null }); },
  rematch: (id, ws, m) => {
    const g = games.get(m.gid); if (!g || g.status !== 'over' || ![g.w, g.b].includes(id)) return;
    const o = id === g.w ? g.b : g.w;
    if (g.rematch === o) { if (busy(id) || busy(o) || !online(o)) return; g.rematch = 'used'; return startGame(g.b, g.w, g.tc, 'w', g.rated); }
    if (g.rematch) return;
    g.rematch = id; send(o, { t: 'rematch', gid: g.id }); send(id, { t: 'rematch-sent', gid: g.id });
  },
  friends: async id => send(id, { t: 'friends', list: await friendList(id) }),
  'friend-add': async (id, ws, m) => {
    if (!store.has.friends || !UUID.test(String(m.id)) || m.id === id) return;
    if (!allow('fr' + id, 20, 3600_000)) return send(id, { t: 'error', msg: 'That is a lot of friend requests. Try again later.' });
    const rows = await store.friendRows(id);
    const back = rows.find(f => f.a === m.id);
    if (back) await store.friendAccept(m.id, id);
    else if (!rows.some(f => f.b === m.id)) { if (!(await store.getPlayer(m.id))) return; await store.friendAdd(id, m.id); }
    for (const x of [id, m.id]) if (online(x)) send(x, { t: 'friends', list: await friendList(x), news: x === m.id && !back ? players.get(id).name : null });
  },
  'friend-del': async (id, ws, m) => { if (!store.has.friends || !UUID.test(String(m.id))) return; await store.friendDrop(id, m.id); for (const x of [id, m.id]) if (online(x)) send(x, { t: 'friends', list: await friendList(x) }); },
  invite: async (id, ws, m) => {
    const tc = parseTc(m.tc); if (!tc || !UUID.test(String(m.id))) return;
    if (busy(id)) return send(id, { t: 'error', msg: 'Finish your game first.' });
    if (!allow('inv' + id, 6, 60_000)) return send(id, { t: 'error', msg: 'Wait a moment before inviting again.' });
    const f = (await store.friendRows(id)).find(x => (x.a === m.id || x.b === m.id) && x.status === 'accepted');
    if (!f) return;
    if (!online(m.id) || busy(m.id)) return send(id, { t: 'error', msg: 'Your friend is not free right now.' });
    handlers.challenge(id, ws, m);
    const code = [...codes].find(([, v]) => v.by === id)?.[0];
    if (code) send(m.id, { t: 'invite', from: { id, name: players.get(id).name }, code, tc: m.tc });
  },
  sync: (id, ws, m) => { const g = games.get(m.gid); if (g) send(id, { t: 'sync', game: gameView(g, id) }); },
};

async function friendList(id) {
  const rows = await store.friendRows(id);
  const ps = new Map((await store.playersById(rows.map(f => (f.a === id ? f.b : f.a)))).map(p => [p.id, p]));
  return rows.map(f => { const o = f.a === id ? f.b : f.a, p = ps.get(o); return p && { ...store.pub(p), status: f.status === 'accepted' ? 'friend' : f.a === id ? 'sent' : 'asked', online: f.status === 'accepted' && online(o), busy: f.status === 'accepted' && !!busy(o) }; }).filter(Boolean);
}

// ---------- HTTP ----------
function body(req, max) {
  return new Promise((res, rej) => {
    let n = 0; const parts = [];
    req.on('data', d => { n += d.length; if (n > max) { rej(Object.assign(new Error('Too large'), { code: 413 })); req.destroy(); } else parts.push(d); });
    req.on('end', () => { try { res(JSON.parse(Buffer.concat(parts).toString('utf8') || '{}')); } catch { rej(Object.assign(new Error('Bad JSON'), { code: 400 })); } });
    req.on('error', rej);
  });
}
async function auth(req) {
  const m = /^Bearer ([0-9a-f-]{36})\.([\w-]{20,})$/i.exec(req.headers.authorization || '');
  const p = m && await store.findPlayer(m[1], m[2]).catch(() => null);
  return p ? { p, token: m[2] } : null;
}
async function post(path, req, res) {
  const ip = ipOf(req);
  if (path === '/api/error') {
    if (!allow('err' + ip, 10, 60_000) || !allow('err*', 300, 3600_000)) return json(res, 429, {});
    const e = await body(req, 20_000), cut = (v, n) => (v ? String(v).slice(0, n) : null);
    if (e.message) { await store.saveError({ message: cut(e.message, 500), stack: cut(e.stack, 4000), version: cut(e.version, 40), page: cut(e.page, 60) }); console.warn('client error', cut(e.message, 200)); }
    return json(res, 200, { ok: true });
  }
  if (path === '/api/link/use') {
    if (!allow('use' + ip, 6, 60_000) || !allow('use*', 120, 60_000)) return json(res, 429, { error: 'Too many tries. Wait a minute.' });
    const { code } = await body(req, 500), l = links.get(String(code || '').replace(/\D/g, ''));
    if (!l || Date.now() - l.at > 600_000) return json(res, 404, { error: 'That code has expired or is wrong.' });
    links.delete(String(code).replace(/\D/g, ''));
    return json(res, 200, { id: l.id, token: l.token });
  }
  const who = await auth(req);
  if (!who) return json(res, 401, { error: 'Sign in again.' });
  if (path === '/api/link') {
    if (!allow('link' + who.p.id, 6, 600_000)) return json(res, 429, { error: 'Wait a few minutes before making another code.' });
    for (const [c, l] of links) if (l.id === who.p.id || Date.now() - l.at > 600_000) links.delete(c);
    let code; do code = String(randomInt(10_000_000, 100_000_000)); while (links.has(code));
    links.set(code, { id: who.p.id, token: who.token, at: Date.now() });
    return json(res, 200, { code, minutes: 10 });
  }
  if (path === '/api/sync') {
    if (!SYNC_ON()) return json(res, 503, { error: 'Sync is not switched on yet.' });
    if (!allow('sync' + who.p.id, 120, 60_000)) return json(res, 429, { error: 'Syncing too fast.' });
    const m = await body(req, 4_000_000), ch = Array.isArray(m.changes) ? m.changes.slice(0, 50) : [];
    const good = ch.filter(c => c && /^[\w-]{1,40}$/.test(c.id) && (c.deleted || (c.data && typeof c.data === 'object' && JSON.stringify(c.data).length < 200_000)));
    await store.libPut(who.p.id, good);
    const since = Number.isNaN(Date.parse(m.since)) ? new Date(0).toISOString() : m.since;
    const rows = await store.libSince(who.p.id, since);
    return json(res, 200, { rows: rows.map(x => ({ id: x.game_id, data: x.data, deleted: x.deleted, at: x.updated_at })), more: rows.length >= 60 });
  }
  json(res, 404, { error: 'Not found' });
}
const json = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400' }); return res.end(); }
  try {
    if (u.pathname === '/api/health' || u.pathname === '/') return json(res, 200, { ok: true, uptime: Math.round((Date.now() - started) / 1000), online: conns.size, playing: [...games.values()].filter(g => g.status === 'playing').length, seeking: seeks.size, storage: store.persistent ? 'supabase' : 'memory', has: store.has });
    if (req.method === 'POST') return await post(u.pathname, req, res);
    if (u.pathname === '/api/leaderboard') return json(res, 200, await store.leaderboard(20, u.searchParams.get('speed')));
    if (u.pathname === '/api/games') return json(res, 200, await store.gamesOf(u.searchParams.get('player'), Math.min(50, +u.searchParams.get('limit') || 20)));
    if (u.pathname === '/api/lobby') return json(res, 200, { online: conns.size, seeking: [...seeks.keys()] });
    json(res, 404, { error: 'Not found' });
  } catch (e) { if (!e.code || typeof e.code !== 'number') console.error(e); if (!res.headersSent && !res.destroyed) json(res, typeof e.code === 'number' ? e.code : 500, { error: typeof e.code === 'number' ? e.message : 'Server error' }); }
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
wss.on('connection', (ws, req) => {
  ws.ip = ipOf(req);
  ws.alive = true; ws.budget = 30; ws.refill = setInterval(() => { ws.budget = Math.min(30, ws.budget + 10); }, 2000);
  ws.on('pong', () => { ws.alive = true; });
  ws.on('message', async raw => {
    if (--ws.budget < 0) return;   // too many messages; drop them
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    try {
      if (m.t === 'hello') { if (!ws.pid) await onHello(ws, m); return; }
      if (!ws.pid) return ws.send('{"t":"error","msg":"Say hello first."}');
      const h = handlers[m.t]; if (h) await h(ws.pid, ws, m);
    } catch (e) { console.error(m.t, e.message); ws.send(JSON.stringify({ t: 'error', msg: 'The server could not do that just now.' })); }
  });
  ws.on('close', () => { clearInterval(ws.refill); onClose(ws); });
});
// Drop sockets that stopped answering, so a lost phone connection is noticed.
setInterval(() => { for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); } }, 25_000);
// Forget challenge codes after 30 minutes.
setInterval(() => { for (const [c, v] of codes) if (Date.now() - v.at > 30 * 60_000) codes.delete(c); }, 60_000);

setInterval(() => store.keepAlive().catch(e => console.error('keep-alive', e.message)), 12 * 3600_000);
await store.detect().catch(() => {});
setInterval(() => store.detect().catch(() => {}), 10 * 60_000);
setTimeout(() => store.sweepLive().catch(() => {}), 60_000);
// On a deploy, let the last saves finish before leaving.
process.on('SIGTERM', async () => { await Promise.race([Promise.allSettled([...games.values()].map(g => g.saving)), new Promise(r => setTimeout(r, 4000))]); process.exit(0); });
server.listen(PORT, () => console.log(`Second Look server on :${PORT}, storage: ${store.persistent ? 'supabase' : 'memory'}`));
