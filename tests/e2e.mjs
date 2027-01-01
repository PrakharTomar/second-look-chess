// Drives the real app in a browser: reviewing, importing, puzzles, playing people, premoves, sync and offline.
// Needs Playwright (npx playwright install chromium) and the server's packages (cd server && npm i).
// Run with: node tests/e2e.mjs [folder for screenshots]
import { createRequire } from 'node:module';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
const require = createRequire(import.meta.url);
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(process.env.PLAYWRIGHT || '/opt/npm-tools/node_modules/playwright')); }
const ROOT = new URL('../', import.meta.url).pathname, SHOTS = process.argv[2]; if (SHOTS) await mkdir(SHOTS, { recursive: true });
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const web = http.createServer(async (q, r) => { const p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)); try { const f = join(ROOT, p === '/' ? 'index.html' : p); const d = await readFile(f); r.writeHead(200, { 'Content-Type': T[extname(f)] || 'text/plain' }); r.end(d); } catch { r.writeHead(404); r.end(); } });
await new Promise(r => web.listen(0, '127.0.0.1', r));
const U = `http://127.0.0.1:${web.address().port}/`, PORT = 18790, SRV = `http://127.0.0.1:${PORT}`;
const srv = spawn(process.execPath, ['index.js'], { cwd: ROOT + 'server', env: { ...process.env, PORT, SUPABASE_URL: '', SUPABASE_SECRET_KEY: '', ALLOW_SAME_IP: '1' }, stdio: 'ignore' });
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const PGN = (w, b, r, m, n) => `[Event "x"]\n[Site "s${n}"]\n[White "${w}"]\n[Black "${b}"]\n[Result "${r}"]\n\n${m} ${r}`;
const now = Math.floor(Date.now() / 1000);
const CC = [PGN('ravi', 'Max', '0-1', '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2 6. Rf1 Qxe4+ 7. Be2 Nf3#', 1), PGN('Lena', 'ravi', '0-1', '1. f3 e5 2. g4 Qh4#', 2)];
const PZ = [{ game: { pgn: 'e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6 Nxe5 Bxd1' }, puzzle: { id: 'legal', rating: 1400, plays: 5, initialPly: 9, solution: ['c4f7', 'e8e7', 'c3d5'], themes: ['mateIn2'] } },
  { game: { pgn: 'e4 e5 Qh5 Nc6 Bc4 Nf6' }, puzzle: { id: 'schol', rating: 700, plays: 5, initialPly: 5, solution: ['h5f7'], themes: ['mateIn1'] } }];
const browser = await chromium.launch(), errors = [];
async function page(opts = {}, sw = 'block') {
  const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: sw, ...opts });
  await c.route(/api\.chess\.com/, r => r.fulfill({ json: /archives$/.test(r.request().url()) ? { archives: ['https://api.chess.com/pub/player/ravi/games/2027/01'] } : { games: CC.map((pgn, i) => ({ rules: 'chess', pgn, end_time: now - i * 900, time_class: 'blitz', white: { username: i ? 'Lena' : 'ravi', rating: 900 }, black: { username: i ? 'ravi' : 'Max', rating: 900 } })) } }));
  await c.route(/lichess\.org/, r => { const u = r.request().url(); return r.fulfill({ json: /daily/.test(u) ? PZ[1] : { puzzles: PZ } }); });
  await c.addInitScript(s => { if (!localStorage.getItem('secondlook.settings')) localStorage.setItem('secondlook.settings', JSON.stringify({ look: 2, server: s })); }, SRV);
  const p = await c.newPage();
  p.on('pageerror', e => errors.push(e.message + ' ' + String(e.stack).split('\n')[1])); p.on('console', m => { if (m.type() === 'error' && !/Failed to load|net::/.test(m.text())) errors.push(m.text()); });
  await p.goto(U); await p.waitForTimeout(900);
  const go = h => p.evaluate(x => { location.hash = x; }, h);
  const sq = async q => { const b = await p.locator('#board').boundingBox(), fl = await p.evaluate(() => document.querySelector('.co.rk').textContent === '1'); let x = q.charCodeAt(0) - 97, y = 8 - +q[1]; if (fl) { x = 7 - x; y = 7 - y; } return [b.x + (x + .5) * b.width / 8, b.y + (y + .5) * b.height / 8]; };
  const move = async (a, b) => { await p.mouse.click(...await sq(a)); await p.waitForTimeout(60); await p.mouse.click(...await sq(b)); await p.waitForTimeout(250); };
  const shot = n => SHOTS && p.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: /^home/.test(n) || /stats|settings/.test(n) });
  return { c, p, go, move, shot };
}
const piece = (p, q) => p.evaluate(s => { const e = document.querySelector(`#pcs [data-sq="${s}"]`); return e ? e.className.match(/[wb][KQRBNP]/)[0] : ''; }, q);
try {
  const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
  const a = await page();
  // importing from Home, and background reviews
  await a.p.fill('#hUser', 'ravi'); await a.p.click('.hero-f button[type=submit]'); await a.p.waitForSelector('.irow'); ok(await a.p.locator('.irow').count() === 2, 'the username on Home finds recent games');
  await a.p.locator('#closeSheet2').click(); await a.go('#/library'); await a.p.waitForTimeout(200); await a.go('#/');
  await a.p.waitForFunction(() => document.querySelectorAll('.hero-n').length && !document.querySelector('.dstat'), null, { timeout: 120000 });
  ok(await a.p.locator('.gcard').count() === 1 && /vs Max/.test(await a.p.locator('.hero').textContent()), 'new games come in and are reviewed in the background');
  await a.shot('home-laptop');
  await a.p.locator('.hero .btn.primary').click(); await a.p.waitForTimeout(500); ok(/turned on move/.test(await a.p.locator('#comment').textContent()), 'the review opens with its story'); await a.shot('review-laptop');
  await a.p.click('#kNext'); await a.p.waitForTimeout(400); ok(!/turned on move/.test(await a.p.locator('#comment').textContent()), 'and walks to a key move');
  await a.p.click('#tabKeep'); const dl = a.p.waitForEvent('download'); await a.p.click('#imgBtn'); const d = await dl; ok(d.suggestedFilename() === 'second-look-review.png', 'a review can be shared as a picture'); if (SHOTS) await d.saveAs(SHOTS + '/share-card.png');
  // puzzles
  await a.go('#/practice'); await a.p.waitForSelector('#prHint'); ok(/White to move/.test(await a.p.locator('#pracCard').textContent()), 'a Lichess puzzle loads'); await a.shot('puzzle-laptop');
  await a.move('c4', 'f7'); await a.p.waitForTimeout(700); ok(await piece(a.p, 'e7') === 'bK', 'the reply is played for you'); await a.move('c3', 'd5'); await a.p.waitForTimeout(400);
  ok(/Solved/.test(await a.p.locator('#pracCard').textContent()) && /rises/.test(await a.p.locator('#pracCard').textContent()), 'solving it raises the puzzle rating');
  await a.p.click('#prNext'); await a.p.waitForSelector('#prHint'); await a.move('h5', 'f3'); await a.p.waitForTimeout(700); ok(/Not that one/.test(await a.p.locator('#pracCard').textContent()) && await piece(a.p, 'h5') === 'wQ', 'a wrong move goes back'); await a.move('h5', 'f7'); await a.p.waitForTimeout(300); ok(/You got there/.test(await a.p.locator('#pracCard').textContent()), 'and can be tried again');
  await a.p.click('label[for=psMine]'); await a.p.waitForTimeout(300); ok(/Puzzle 1 of/.test(await a.p.locator('#pracCard').textContent()), 'your own mistakes are still there as puzzles');
  // playing people
  const b = await page(phone);
  for (const x of [a, b]) { await x.go('#/online'); await x.p.waitForSelector('.otcs', { timeout: 15000 }); }
  await b.shot('lobby-phone'); await a.shot('lobby-laptop');
  await a.p.click('[data-seek="3+2"]'); await a.p.waitForTimeout(200); await b.p.click('[data-seek="3+2"]'); await a.p.waitForSelector('#oAbort'); await b.p.waitForSelector('#oAbort');
  const aw = /White/.test(await a.p.locator('#liveCard').textContent()), [w, k] = aw ? [a, b] : [b, a];
  await k.move('e7', 'e5'); ok(await k.p.locator('.hl.pre').count() === 2, 'a premove is marked while the other side thinks');
  await w.move('f2', 'f3'); await k.p.waitForTimeout(600); ok(await piece(w.p, 'e5') === 'bP', 'and is played at once'); await b.shot('live-phone');
  await w.move('g2', 'g4'); await k.p.waitForTimeout(300); await k.move('d8', 'h4'); await k.p.waitForSelector('#endCard:not([hidden])'); await w.p.waitForSelector('#endCard:not([hidden])');
  ok(/You won/.test(await k.p.locator('#endCard').textContent()) && /\+/.test(await k.p.locator('.er').textContent()), 'the end screen shows the win and the rating gained'); await b.shot('end-phone');
  await k.p.locator('#endCard').click({ position: { x: 5, y: 5 } }); await k.p.click('#oFriend'); await w.p.waitForSelector('.toast button'); await w.p.locator('#endCard').click({ position: { x: 5, y: 5 } }); await w.p.locator('.toast button').click(); await w.p.waitForTimeout(400);
  await w.go('#/online'); await w.p.waitForSelector('[data-finv]'); ok(true, 'players can become friends');
  await w.p.click('[data-finv]'); await k.p.waitForFunction(() => /invites you/.test(document.getElementById('toast').textContent)); await k.p.locator('.toast button').click(); await w.p.waitForSelector('#oAbort'); ok(/not rated/.test(await w.p.locator('#liveCard').textContent()), 'and invite each other to unrated games'); await w.p.click('#oAbort'); await w.p.waitForTimeout(400);
  // sync and linking
  await a.go('#/settings'); await a.p.waitForSelector('#syncBox:not([hidden])'); await a.p.locator('.switch:has(#sSync)').click(); await a.p.waitForFunction(() => /^Synced/.test(document.getElementById('syncMsg').textContent), null, { timeout: 15000 });
  await a.p.click('#linkMake'); await a.p.waitForSelector('#linkOut:not([hidden])'); const code = await a.p.locator('#linkOut b').textContent(); await a.shot('settings-laptop');
  const n = await page(phone); await n.go('#/settings'); await n.p.fill('#linkIn', code); await n.p.click('#linkUse'); await n.p.waitForFunction(() => /^Synced/.test(document.getElementById('syncMsg').textContent), null, { timeout: 15000 });
  await n.go('#/'); await n.p.waitForTimeout(600); ok(/vs Max/.test(await n.p.locator('#homeBody').textContent()), 'a linked phone gets the whole library'); await n.shot('home-phone');
  await n.go('#/stats'); await n.p.waitForTimeout(300); await n.shot('stats-phone'); await n.go('#/profile'); await n.p.waitForTimeout(300); await n.shot('profile-phone'); await n.go('#/practice'); await n.p.waitForSelector('#prHint'); await n.shot('puzzle-phone'); await n.go('#/review'); await n.p.waitForTimeout(500); await n.shot('review-phone');
  // the old storage moves over
  const o = await browser.newContext({ serviceWorkers: 'block' }), op = await o.newPage(); await op.goto(U + 'LICENSE.txt'); await op.evaluate(g => localStorage.setItem('secondlook.library', JSON.stringify([g])), { id: 'gold', date: 1, white: 'Old', black: 'Game', result: '1-0', accW: 90, accB: 80, src: { pgn: '1. e4 e5 1-0', evals: [], depth: 12 } });
  await op.goto(U); await op.waitForTimeout(900); ok(/Old vs Game/.test(await op.locator('#homeBody').textContent()) && await op.evaluate(() => localStorage.getItem('secondlook.library') === null), 'games from the previous version move to the new storage');
  await op.reload(); await op.waitForTimeout(900); ok(/Old vs Game/.test(await op.locator('#homeBody').textContent()), 'and are there next time');
  // offline
  const f = await page({}, 'allow'); await f.p.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 30000 }); await f.c.setOffline(true); await f.p.reload(); await f.p.waitForTimeout(1500);
  ok(await f.p.locator('.hero').count() === 1, 'the website opens without a connection'); await f.go('#/analysis'); await f.p.waitForFunction(() => /depth [12]\d/.test(document.getElementById('edepth').textContent), null, { timeout: 30000 }); ok(true, 'and the engine still works');
} catch (e) { ok(false, 'stopped: ' + e.message.slice(0, 600) + ' ' + String(e.stack).split('\n').find(l => /e2e\.mjs/.test(l))); }
ok(!errors.length, 'no errors in the console' + (errors.length ? ': ' + [...new Set(errors)].slice(0, 5).join(' | ') : ''));
await browser.close(); srv.kill(); web.close(); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
