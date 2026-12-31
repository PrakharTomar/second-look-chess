// Plays a few games between two pretend players against a local server: npm test
import { spawn } from 'node:child_process';
import WebSocket from 'ws';
const PORT = 18787, URL_ = `ws://127.0.0.1:${PORT}/ws`;
const srv = spawn(process.execPath, ['index.js'], { cwd: new URL('.', import.meta.url).pathname, env: { ...process.env, PORT, SUPABASE_URL: '', SUPABASE_SECRET_KEY: '' }, stdio: 'inherit' });
const wait = ms => new Promise(r => setTimeout(r, ms));
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };

function client(hello) {
  const ws = new WebSocket(URL_), inbox = [];
  const c = { ws, inbox, send: m => ws.send(JSON.stringify(m)),
    next: (t, ms = 3000) => new Promise((res, rej) => {
      const i = inbox.findIndex(m => m.t === t); if (i >= 0) return res(inbox.splice(i, 1)[0]);
      const to = setTimeout(() => rej(new Error('no ' + t)), ms);
      c.waiting = { t, res: m => { clearTimeout(to); res(m); } };
    }) };
  ws.on('message', d => { const m = JSON.parse(d); if (c.waiting && c.waiting.t === m.t) { const w = c.waiting; c.waiting = null; w.res(m); } else inbox.push(m); });
  return new Promise(r => ws.on('open', () => { c.send({ t: 'hello', ...hello }); r(c); }));
}

(async () => {
  await wait(700);
  const h = await (await fetch(`http://127.0.0.1:${PORT}/api/health`)).json();
  ok(h.ok === true, 'health answers');
  const a = await client({ name: 'Alpha' }), b = await client({ name: 'Bravo' });
  const wa = await a.next('welcome'), wb = await b.next('welcome');
  ok(wa.token && wa.me.rating === 1200 && wa.me.name === 'Alpha', 'new player gets a token and 1200');
  a.send({ t: 'seek', tc: '3+2' }); await a.next('seeking');
  b.send({ t: 'seek', tc: '3+2' });
  const sa = await a.next('start'), sb = await b.next('start');
  ok(sa.game.id === sb.game.id && sa.game.you !== sb.game.you, 'two seeks pair into one game');
  const [W, B] = sa.game.you === 'w' ? [a, b] : [b, a];
  const gid = sa.game.id;
  B.send({ t: 'move', gid, uci: 'e7e5', ply: 0 }); ok((await B.next('sync')).game.moves.length === 0, 'moving out of turn is refused');
  W.send({ t: 'move', gid, uci: 'e2e5', ply: 0 }); ok((await W.next('sync')).game.moves.length === 0, 'an illegal move is refused');
  const seq = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];
  for (let i = 0; i < seq.length; i++) { (i % 2 ? B : W).send({ t: 'move', gid, uci: seq[i], ply: i }); await W.next('move'); await B.next('move'); await wait(40); }
  const end = await W.next('end'); await B.next('end');
  ok(end.result === '0-1' && end.reason === 'checkmate', 'checkmate ends the game 0-1');
  ok(end.delta.b > 0 && end.delta.w < 0, 'ratings move: ' + JSON.stringify(end.delta));
  // rematch: colours swap
  W.send({ t: 'rematch', gid }); await B.next('rematch'); B.send({ t: 'rematch', gid });
  const r1 = await W.next('start'); await B.next('start');
  ok(r1.game.you === 'b', 'rematch swaps colours');
  const g2 = r1.game.id;
  B.send({ t: 'move', gid: g2, uci: 'e2e4', ply: 0 }); await B.next('move'); await W.next('move');
  W.send({ t: 'move', gid: g2, uci: 'e7e5', ply: 1 }); const m2 = await W.next('move'); await B.next('move');
  ok(m2.clockOn === true && m2.clocks.w === 180000, 'clock starts after Black\'s first move');
  B.send({ t: 'draw', gid: g2 }); await W.next('draw'); await B.next('draw');
  W.send({ t: 'draw', gid: g2 });
  const e2 = await W.next('end'); await B.next('end');
  ok(e2.result === '1/2-1/2' && e2.reason === 'agreement', 'draw by agreement');
  // reconnect with the same id and token resumes the player
  const a2 = await client({ id: wa.me.id, token: wa.token });
  const wa2 = await a2.next('welcome');
  ok(wa2.me.id === wa.me.id && wa2.token === null && wa2.me.games === 2, 'same id and token is the same player, with 2 games');
  const bad = await client({ id: wa.me.id, token: 'nope' }); const wbad = await bad.next('welcome');
  ok(wbad.me.id !== wa.me.id, 'a wrong token makes a new player');
  // private challenge
  a2.send({ t: 'challenge', tc: '10+0', color: 'w' }); const code = await a2.next('code');
  b.send({ t: 'join', code: code.code });
  const c1 = await a2.next('start'); await b.next('start');
  ok(c1.game.you === 'w' && c1.game.tc === '10+0', 'challenge code starts a game with the chosen colour');
  a2.send({ t: 'resign', gid: c1.game.id }); const e3 = await a2.next('end');
  ok(e3.result === null && e3.reason === 'aborted', 'resigning before two moves aborts');
  const games = await (await fetch(`http://127.0.0.1:${PORT}/api/games?player=${wa.me.id}`)).json();
  ok(games.length === 2 && games[0].pgn.includes('[Result'), 'history has 2 games with PGN');
  const lb = await (await fetch(`http://127.0.0.1:${PORT}/api/leaderboard`)).json();
  ok(lb.length === 2, 'leaderboard lists both players');
  console.log(fails ? `${fails} failed` : 'all passed');
  srv.kill(); process.exit(fails ? 1 : 0);
})().catch(e => { console.error('ERR', e.message); srv.kill(); process.exit(1); });
