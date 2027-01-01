// Second Look: review screen, live analysis and analysis board. License: GPL-3.0-or-later.
import { Chess } from './lib/chess.js';
import { CLASSES, CLASS_ORDER, parseGame, buildReview, scoreText, annotatedPgn, pvToSan, terminalScore, classifyLive } from './review.js';
import { Engine } from './engine.js';
import { runReview } from './pipeline.js';
import { PIECE_SETS, pieceUrl } from './pieces.js';
import { icon } from './icons.js';
import { UI_THEMES, BOARDS, loadSettings, saveSettings, applySettings } from './settings.js';
import { playMove, buzz } from './sound.js';
import { explain, estimateRating } from './coach.js';
import { initLibrary, listGames, getGame, saveGame, saveGames, removeGame, restoreGame, gameId, trimEvals, removed, onLibrary, backup, restoreBackup } from './library.js';
import { canImport, fetchGames } from './importer.js';
import { initUpdater, checkNow, canUpdate, appVersion } from './updater.js';
import { initRouter, setRoute, WORKSPACE, TITLES } from './app/router.js';
import { renderDashboard } from './app/views/dashboard.js';
import { libraryShell, libraryRows, libFilters } from './app/views/library.js';
import { renderStatsView } from './app/views/stats.js';
import { MODES, ACCENTS } from './settings.js';
import { createOnline, loadIdentity, setIdentity, apiPost, DEFAULT_SERVER, WEB_URL } from './app/online.js';
import { syncNow, syncState, setSync } from './app/sync.js';
import { insights } from './app/insights.js';
import * as pz from './app/puzzles.js';
import { shareCard } from './app/share-card.js';
import { watchErrors } from './app/report.js';
import { renderLobby } from './app/views/online.js';
import { renderProfile } from './app/views/profile.js';
import { avatar, keyPosition } from './app/ui.js';
import { story, phaseAccuracy, moveNo } from './app/story.js';

{
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const FILES = 'abcdefgh';
  const START = new Chess().fen();
  const KEY = new Set(['brilliant', 'great', 'inaccuracy', 'mistake', 'miss', 'blunder']);
  const LIST_BADGE = new Set(['brilliant', 'great', 'best', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder']);
  const PILL = ['brilliant', 'great', 'best', 'inaccuracy', 'mistake', 'miss', 'blunder'];
  const inApp = location.hostname === 'appassets.androidplatform.net';
  const blobEngine = inApp || location.search.includes('blobengine');
  const bridge = window.AndroidBridge || null;
  const reducedOS = matchMedia('(prefers-reduced-motion: reduce)').matches;

  let S = loadSettings();
  applySettings(S);
  // In the Android app, colour the status and navigation bars like the top bar and the tab bar.
  function syncBars() {
    if (!bridge || !bridge.systemBars) return;
    try {
      const cs = getComputedStyle(document.documentElement);
      const v = k => { const c = cs.getPropertyValue(k).trim(); return /^#[0-9a-f]{3}$/i.test(c) ? '#' + [...c.slice(1)].map(x => x + x).join('') : c; };
      bridge.systemBars(v('--bg'), innerWidth < 700 ? v('--s1') : v('--bg'), document.documentElement.dataset.scheme === 'light');
    } catch {}
  }
  const serverBase = () => String(S.server || DEFAULT_SERVER).trim().replace(/\/+$/, '');
  watchErrors({ base: serverBase, enabled: () => S.reports, page: () => location.hash.split('?')[0] });
  syncBars();
  let barsTimer = null;
  addEventListener('resize', () => { clearTimeout(barsTimer); barsTimer = setTimeout(syncBars, 200); });
  const still = () => reducedOS || !S.animate;

  let openings = {}, samples = {};
  let mode = 'review', editing = false;
  let R = null, current = null, cur = 0, flipped = false, preview = null;
  let line = null;          // a line of moves you played: { kind: 'var'|'ana', startFen, base, moves, idx }
  let anaLine = { kind: 'ana', startFen: START, base: null, moves: [], idx: 0 };
  let engine = null, enginePromise = null, cancelled = false, playTimer = null, reviewing = false;
  let sel = null, editFen = START, editPick = 'wP';
  const evalCache = new Map();
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const LEVELS = [
    { name: 'Beginner', about: 400, skill: 0, depth: 1 },
    { name: 'Novice', about: 700, skill: 2, depth: 2 },
    { name: 'Casual', about: 1000, skill: 5, depth: 4 },
    { name: 'Club', about: 1300, skill: 9, depth: 6 },
    { name: 'Strong club', about: 1500, elo: 1500, movetime: 600 },
    { name: 'Expert', about: 1800, elo: 1800, movetime: 700 },
    { name: 'Master', about: 2200, elo: 2200, movetime: 800 },
    { name: 'Full strength', about: null, skill: 20, movetime: 1200 },
  ];
  const play = { line: null, color: 'w', pick: 'w', level: 4, status: 'setup', result: '', reason: '', thinking: false };
  const prac = { list: null, i: 0, tries: 0, state: 'empty', streak: 0, hint: false, line: null, src: null, last: null, scored: null, error: '' };
  let pre = null, preSel = null;   // a move made ahead of time, while the other side thinks
  // online play: the live game, and the lobby around it
  const onl = { game: null, line: null, status: 'none', you: 'w', clocks: { w: 0, b: 0 }, at: 0, clockOn: false, firstBy: null, inc: 0, tc: '',
    result: null, reason: '', drawOffer: null, oppOnline: true, rematch: null, delta: null, names: {}, ratings: {}, confirm: false };
  const lob = { seeking: null, code: null, lobby: null, history: null, leaders: null, friends: null };
  let net = null, resumeLive = false;
  let pendingMeta = null;   // side, date and site of a game about to be reviewed
  let readyResolve; const ready = new Promise(r => { readyResolve = r; });

  const badge = cls => `<span class="badge" title="${CLASSES[cls].name}">${icon(cls)}</span>`;
  const tone = cls => `var(--${cls})`;
  const nameOf = (h, c) => { const n = c === 'w' ? h.White : h.Black; return n && n !== '?' ? n : (c === 'w' ? 'White' : 'Black'); };
  const lineFen = (l, i = l.idx) => (i === 0 ? l.startFen : l.moves[i - 1].fenAfter);
  const winFromScore = s => {
    if (s.mate !== undefined) return s.mate > 0 || (s.mate === 0 && s.mateFor === 'w') ? 100 : 0;
    const cp = Math.max(-1000, Math.min(1000, s.cp));
    return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
  };

  // ---------- geometry ----------
  function xy(sq) {
    let f = FILES.indexOf(sq[0]), r = 8 - +sq[1];
    if (flipped) { f = 7 - f; r = 7 - r; }
    return [f, r];
  }
  const place = sq => { const [x, y] = xy(sq); return `translate(${x * 100}%,${y * 100}%)`; };
  function squareAt(e) {
    const r = $('board').getBoundingClientRect();
    let x = Math.floor((e.clientX - r.left) / r.width * 8), y = Math.floor((e.clientY - r.top) / r.height * 8);
    if (x < 0 || x > 7 || y < 0 || y > 7) return null;
    if (flipped) { x = 7 - x; y = 7 - y; }
    return FILES[x] + (8 - y);
  }

  function drawSquares() {
    let h = '';
    for (let rr = 0; rr < 8; rr++) for (let ff = 0; ff < 8; ff++) {
      const r = flipped ? 7 - rr : rr, f = flipped ? 7 - ff : ff;
      let inner = '';
      if (ff === 0) inner += `<span class="co rk">${8 - r}</span>`;
      if (rr === 7) inner += `<span class="co fl">${FILES[f]}</span>`;
      h += `<div class="sq ${(r + f) % 2 ? 'd' : 'l'}">${inner}</div>`;
    }
    $('sqs').innerHTML = h;
  }

  // ---------- what is on the board ----------
  const BAD = new Set(['inaccuracy', 'mistake', 'miss', 'blunder']);
  function view() {
    if (editing) return { fen: editFen, kind: 'edit' };
    if (!line && (mode === 'play' || mode === 'practice' || mode === 'library' || mode === 'live')) return { fen: START, kind: 'idle' };
    if (line) {
      const m = line.moves[line.idx - 1] || null;
      return { fen: lineFen(line), move: m || (line.kind === 'prac' ? prac.last : null), cls: m && m.settled ? m.cls : null, pending: !!(m && !m.settled && S.live && !hidingEngine()), kind: 'line' };
    }
    if (preview) { const s = preview.line[preview.idx]; return { fen: s.fen, move: s, kind: 'preview' }; }
    if (!R) return { fen: START, kind: 'game' };
    if (cur === 0) return { fen: R.positions[0], kind: 'game', stored: R.evals[0] };
    const m = R.moves[cur - 1];
    const showBest = m.best && m.best !== m.uci && !['book', 'forced', 'best', 'brilliant', 'great'].includes(m.cls);
    const after = R.evals[cur];
    const threat = ['mistake', 'miss', 'blunder'].includes(m.cls) && after && after.best && !terminalScore(m.fenAfter) ? after.best : null;
    return { fen: m.fenAfter, move: m, cls: m.cls, kind: 'game', stored: R.evals[cur], storedArrow: showBest ? m.best : null, threatArrow: threat };
  }
  const currentFen = () => view().fen;

  function castleRook(m) {
    if (m.piece !== 'k' || Math.abs(FILES.indexOf(m.from[0]) - FILES.indexOf(m.to[0])) !== 2) return null;
    const rank = m.from[1];
    return m.to[0] === 'g' ? ['h' + rank, 'f' + rank] : ['a' + rank, 'd' + rank];
  }
  function captureSquare(m) {
    if (!m.captured) return null;
    if (m.piece === 'p' && m.from[0] !== m.to[0]) {
      const before = new Chess(m.fenBefore || m.before);
      if (!before.get(m.to)) return m.to[0] + m.from[1];
    }
    return m.to;
  }

  function renderBoard(anim) {
    const st = view();
    let board;
    try { board = new Chess(st.fen).board(); } catch { board = fenBoard(st.fen); }
    let pcs = '';
    for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
      const p = board[r][f];
      if (!p) continue;
      const sq = FILES[f] + (8 - r);
      pcs += `<i class="pc ${p.color}${p.type.toUpperCase()}" data-sq="${sq}" style="transform:${place(sq)}"></i>`;
    }
    const go = anim && !still() ? anim.move : null;
    if (go && anim.dir === 1 && go.captured) {
      pcs += `<i class="pc ${go.color === 'w' ? 'b' : 'w'}${go.captured.toUpperCase()} gone" style="transform:${place(captureSquare(go))}"></i>`;
    }
    $('pcs').innerHTML = pcs;
    if (go) {
      const pairs = [[go.from, go.to]];
      const rook = castleRook(go);
      if (rook) pairs.push(rook);
      const els = [];
      for (const [a, b] of pairs) {
        const [src, dst] = anim.dir === 1 ? [a, b] : [b, a];
        const el = $('pcs').querySelector(`[data-sq="${dst}"]`);
        if (el) { el.style.transform = place(src); els.push([el, dst]); }
      }
      if (anim.dir === -1 && go.captured) {
        const el = $('pcs').querySelector(`[data-sq="${captureSquare(go)}"]`);
        if (el) el.classList.add('appear');
      }
      void $('pcs').offsetWidth;
      for (const [el, dst] of els) { el.classList.add('slide'); el.style.transform = place(dst); }
    }

    let hl = '', fx = '';
    if (st.move) {
      const t = st.cls ? tone(st.cls) : 'var(--accent)';
      hl += `<i class="hl from" style="--tone:${t};transform:${place(st.move.from)}"></i><i class="hl" style="--tone:${t};transform:${place(st.move.to)}"></i>`;
      if (st.cls && S.labels) {
        const [x, y] = xy(st.move.to);
        fx += `<span class="bdg" style="left:${Math.min((x + 1) * 12.5 - 4.6, 94)}%;top:${Math.max(y * 12.5 - 1.6, .4)}%">${icon(st.cls)}</span>`;
        if ((st.cls === 'brilliant' || st.cls === 'great') && anim && anim.dir === 1 && !still()) {
          fx += `<i class="ring" style="--tone:${tone(st.cls)};left:${x * 12.5}%;top:${y * 12.5}%"></i>`;
          for (let k = 0; k < 10; k++) {
            const a = k / 10 * Math.PI * 2, d = 160 + (k % 3) * 60;
            fx += `<i class="spark" style="--tone:${k % 2 ? 'var(--accent2)' : tone(st.cls)};left:${x * 12.5 + 5.45}%;top:${y * 12.5 + 5.45}%;--dx:${(Math.cos(a) * d).toFixed(0)}%;--dy:${(Math.sin(a) * d).toFixed(0)}%"></i>`;
          }
        }
      }
    }
    if (st.pending && S.labels) {
      const [x, y] = xy(st.move.to);
      fx += `<span class="bdg pending" style="left:${Math.min((x + 1) * 12.5 - 4.6, 94)}%;top:${Math.max(y * 12.5 - 1.6, .4)}%" aria-label="Judging the move"></span>`;
    }
    try {
      const ch = new Chess(st.fen);
      if (ch.inCheck()) {
        const k = ch.board().flat().find(p => p && p.type === 'k' && p.color === ch.turn());
        if (k) hl += `<i class="hl check${ch.isCheckmate() ? ' mate' : ''}" style="transform:${place(k.square)}"></i>`;
      }
    } catch { /* editor positions can be illegal */ }
    if (sel) hl += `<i class="hl sel" style="transform:${place(sel)}"></i>`;
    if (mode === 'practice' && prac.hint && prac.state === 'solve' && prac.list[prac.i]) hl += `<i class="hl hint" style="transform:${place((prac.list[prac.i].sol ? prac.list[prac.i].sol[line.idx] || '' : prac.list[prac.i].best).slice(0, 2) || 'a1')}"></i>`;
    if (preSel) hl += `<i class="hl pre" style="transform:${place(preSel)}"></i>`;
    if (pre) hl += `<i class="hl pre" style="transform:${place(pre.from)}"></i><i class="hl pre" style="transform:${place(pre.to)}"></i>`;
    $('hls').innerHTML = hl;
    $('fx').innerHTML = fx + arrowSvg(st);
    $('fx').dataset.mark = markKey(st);
    drawAnnotations();
    renderDots();
    renderEval(st);
    $('evalbar').classList.toggle('flip', flipped);
  }

  // Puzzles and games against the engine hide its opinion until they are over.
  function hidingEngine() {
    return (mode === 'practice' && ['solve', 'loading', 'error', 'empty'].includes(prac.state)) || (mode === 'play' && play.status !== 'over') || (mode === 'live' && onl.status === 'playing');
  }
  function arrowSvg(st) {
    if (!S.arrow || st.kind === 'edit' || hidingEngine()) return '';
    let uci = st.storedArrow || null, color = '#2b8f84';
    if (st.kind === 'line' || st.kind === 'preview' || (st.kind === 'game' && !uci && S.live)) {
      const c = evalCache.get(st.fen);
      if (c && c.best && c.depth >= 10) { uci = c.best; color = '#2b8f84'; }
    }
    const list = [];
    if (uci) list.push([uci, color, 'ah']);
    if (st.threatArrow) list.push([st.threatArrow, '#e5484d', 'at']);
    if (!list.length) return '';
    let body = '', defs = '';
    for (const [u, c, id] of list) {
      const [x1, y1] = xy(u.slice(0, 2)), [x2, y2] = xy(u.slice(2, 4));
      const ax = x1 * 100 + 50, ay = y1 * 100 + 50, bx = x2 * 100 + 50, by = y2 * 100 + 50;
      const len = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / len, uy = (by - ay) / len;
      defs += `<marker id="${id}" markerWidth="3.4" markerHeight="3.4" refX="1.2" refY="1.7" orient="auto"><path d="M0,0 L3.4,1.7 L0,3.4 z" fill="${c}"/></marker>`;
      body += `<line x1="${ax}" y1="${ay}" x2="${(bx - ux * 34).toFixed(1)}" y2="${(by - uy * 34).toFixed(1)}" stroke="${c}" stroke-width="${id === 'at' ? 16 : 20}" stroke-linecap="round" opacity="${id === 'at' ? .75 : .85}" marker-end="url(#${id})"/>`;
    }
    return `<svg class="arrows" viewBox="0 0 800 800" aria-hidden="true"><defs>${defs}</defs>${body}</svg>`;
  }

  function renderEval(st) {
    let s = null;
    if (st.kind === 'edit' || hidingEngine()) s = null;
    else {
      const c = evalCache.get(st.fen);
      const term = terminalScore(st.fen);
      if (term) s = term;
      else if (st.stored && (!c || c.depth < (st.stored.depth || 0))) s = st.stored.score;
      else if (c) s = c.score;
      else if (st.stored) s = st.stored.score;
    }
    $('evalbar').classList.toggle('off', hidingEngine());
    $('ws').classList.toggle('noeval', hidingEngine());
    const lab = $('evallab');
    if (!s) { $('evalfill').style.height = '50%'; lab.textContent = ''; return; }
    const w = winFromScore(s);
    $('evalfill').style.height = w + '%';
    lab.textContent = scoreText(s).replace('+', '');
    const whiteAhead = w >= 50, atBottom = whiteAhead !== flipped;
    lab.style.color = whiteAhead ? '#20242e' : '#eef2fa';
    lab.style.top = atBottom ? 'auto' : '0'; lab.style.bottom = atBottom ? '0' : 'auto';
  }

  function fenBoard(fen) {
    const rows = fen.split(' ')[0].split('/');
    return rows.map(row => {
      const out = [];
      for (const ch of row) {
        if (/\d/.test(ch)) for (let k = 0; k < +ch; k++) out.push(null);
        else out.push({ type: ch.toLowerCase(), color: ch === ch.toUpperCase() ? 'w' : 'b' });
      }
      return out;
    });
  }

  // ---------- moving pieces ----------
  function canMove() {
    if (editing || reviewing || !$('promo').hidden) return false;
    if (mode === 'library') return false;
    if (mode === 'practice') {
      if (!line || prac.state === 'loading') return false;
      if (prac.state !== 'solve') return true;
      const p = prac.list[prac.i];
      return p.sol ? line.idx === line.moves.length && currentFen().split(' ')[1] === p.color : line.idx === 0;
    }
    if (mode === 'play') {
      if (!line) return false;
      if (play.status === 'over') return true;
      return !play.thinking && line.idx === line.moves.length && currentFen().split(' ')[1] === play.color;
    }
    if (mode === 'live') {
      if (!line) return false;
      if (onl.status !== 'playing') return true;
      return line === onl.line && line.idx === line.moves.length && currentFen().split(' ')[1] === onl.you && !!net && net.state === 'online';
    }
    return true;
  }
  // Premoves: pick your move while the other side thinks; it is played the moment it becomes legal.
  function canPre() {
    if (!line || line.idx !== line.moves.length || editing) return false;
    const turn = currentFen().split(' ')[1];
    return (mode === 'live' && onl.status === 'playing' && line === onl.line && turn !== onl.you) || (mode === 'play' && play.status === 'playing' && turn !== play.color);
  }
  function setPre(v, s = null) { pre = v; preSel = s; renderBoard(null); }
  function firePre() {
    if (!pre || !canMove()) return;
    const p = pre; pre = null; preSel = null;
    const t = legalTargets(p.from).filter(m => m.to === p.to);
    if (t.length) setTimeout(() => { if (canMove()) playUserMove(p.from, p.to, t[0].promotion ? 'q' : undefined, true); }, 60); else renderBoard(null);
  }
  function legalTargets(from) {
    try { return new Chess(currentFen()).moves({ square: from, verbose: true }); } catch { return []; }
  }
  // Select a square without redrawing the pieces, so picking a piece up costs nothing.
  function showSel(sq) {
    sel = sq;
    const old = $('hls').querySelector('.hl.sel'); if (old) old.remove();
    if (sq) $('hls').insertAdjacentHTML('beforeend', `<i class="hl sel" style="transform:${place(sq)}"></i>`);
    renderDots();
  }
  function renderDots() {
    if (!sel || editing) { $('dots').innerHTML = ''; return; }
    $('dots').innerHTML = legalTargets(sel).map(m => `<i class="dot${m.captured ? ' cap' : ''}" style="transform:${place(m.to)}"></i>`).join('');
  }

  function askPromotion(color) {
    return new Promise(resolve => {
      const box = $('promoBtns');
      box.innerHTML = ['q', 'r', 'b', 'n'].map(p => `<button type="button" data-p="${p}" aria-label="Promote to ${{ q: 'queen', r: 'rook', b: 'bishop', n: 'knight' }[p]}" style="background-image:${pieceUrl(S.pieces, color, p.toUpperCase())}"></button>`).join('');
      $('promo').hidden = false;
      const done = p => { $('promo').hidden = true; $('promo').onclick = null; resolve(p); };
      $('promo').onclick = e => { const b = e.target.closest('[data-p]'); done(b ? b.dataset.p : null); };
    });
  }

  // dropped: the piece was dragged there, so it lands at once instead of sliding from its square
  async function tryMove(from, to, dropped = false) {
    const targets = legalTargets(from).filter(m => m.to === to);
    if (!targets.length) return false;
    let promo;
    if (targets.some(m => m.promotion)) { promo = await askPromotion(targets[0].color); if (!promo) return false; }
    return playUserMove(from, to, promo, dropped);
  }

  function makeMoveObj(fen, from, to, promo) {
    const c = new Chess(fen);
    let mv;
    try { mv = c.move({ from, to, promotion: promo }); } catch { return null; }
    if (!mv) return null;
    return { san: mv.san, uci: mv.from + mv.to + (mv.promotion || ''), from: mv.from, to: mv.to, piece: mv.piece, captured: mv.captured || null, color: mv.color, fenBefore: mv.before, fenAfter: mv.after, cls: null };
  }

  function playUserMove(from, to, promo, dropped = false) {
    const fen = currentFen();
    const m = makeMoveObj(fen, from, to, promo);
    if (!m) return false;
    sel = null;
    if (mode === 'review' && !line) {
      if (!preview && R && cur < R.moves.length && R.moves[cur].uci === m.uci) { go(cur + 1, { dropped }); return true; }
      stopPlay();
      line = { kind: 'var', startFen: fen, base: cur, moves: [], idx: 0 };
      preview = null;
    }
    if (line.kind === 'play' && play.status === 'over') {
      // after the game, moves on the board become free analysis from that position
      anaLine = { kind: 'ana', startFen: fen, base: null, moves: [], idx: 0 };
      mode = 'analysis'; line = anaLine; renderPlayers();
    }
    if (line.kind === 'live' && onl.status !== 'playing') {
      anaLine = { kind: 'ana', startFen: fen, base: null, moves: [], idx: 0 };
      mode = 'analysis'; line = anaLine; renderPlayers(); setRoute('analysis'); showView('analysis');
    }
    pushMove(line, m);
    if (line.kind === 'live') sendLiveMove(m);
    sound(m);
    refresh(dropped ? null : { move: m, dir: 1 });
    if (line.kind === 'ana') saveAnalysis();
    if (line.kind === 'play') afterPlayMove();
    if (line.kind === 'prac' && prac.state === 'solve' && (line.idx === 1 || prac.list[prac.i].sol)) checkPuzzle(m);
    return true;
  }
  function pushMove(l, m) {
    if (l.idx < l.moves.length && l.moves[l.idx].uci === m.uci) { l.idx++; return; }
    l.moves.length = l.idx;
    l.moves.push(m);
    l.idx++;
  }
  // One place for feedback: the sound and the small vibration that go with an event.
  function cue(kind, touch = true) { if (S.sound) playMove(kind); if (S.haptics && touch) buzz(kind); }
  function sound(m) { if (m) cue(m.san.includes('+') || m.san.includes('#') ? 'check' : m.captured ? 'capture' : 'move'); }

  // pointer input: tap-to-move, drag-and-drop, swipe to step, and the position editor
  let ptr = null;
  // Your own marks: right-click drag draws an arrow, right-click a square rings it.
  // Shift = red, Alt = blue, Ctrl = yellow, otherwise green. A normal click clears them.
  const annots = new Map();
  let annFrom = null;
  const ANN = { g: '#3fb68b', r: '#e5484d', b: '#3ba6f5', y: '#e9b43a' };
  const annColor = e => e.shiftKey ? 'r' : e.altKey ? 'b' : (e.ctrlKey || e.metaKey) ? 'y' : 'g';
  function annFor(fen) { const k = fen.split(' ').slice(0, 4).join(' '); if (!annots.has(k)) annots.set(k, new Map()); return annots.get(k); }
  function drawAnnotations() {
    const a = annFor(currentFen()), board = $('board');
    let layer = $('ann');
    if (!a.size) { if (layer) layer.innerHTML = ''; return; }
    if (!layer) { layer = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); layer.id = 'ann'; layer.setAttribute('viewBox', '0 0 800 800'); layer.classList.add('ann'); board.appendChild(layer); }
    let h = '<defs>' + Object.entries(ANN).map(([k, c]) => `<marker id="am${k}" markerWidth="3.2" markerHeight="3.2" refX="1.2" refY="1.6" orient="auto"><path d="M0,0 L3.2,1.6 L0,3.2 z" fill="${c}"/></marker>`).join('') + '</defs>';
    for (const [key, col] of a) {
      const c = ANN[col];
      if (key.length === 2) { const [x, y] = xy(key); h += `<circle cx="${x * 100 + 50}" cy="${y * 100 + 50}" r="44" fill="none" stroke="${c}" stroke-width="7" opacity=".85"/>`; continue; }
      const [x1, y1] = xy(key.slice(0, 2)), [x2, y2] = xy(key.slice(2, 4));
      const ax = x1 * 100 + 50, ay = y1 * 100 + 50, bx = x2 * 100 + 50, by = y2 * 100 + 50, len = Math.hypot(bx - ax, by - ay) || 1;
      h += `<line x1="${ax}" y1="${ay}" x2="${(bx - (bx - ax) / len * 32).toFixed(1)}" y2="${(by - (by - ay) / len * 32).toFixed(1)}" stroke="${c}" stroke-width="16" stroke-linecap="round" opacity=".8" marker-end="url(#am${col})"/>`;
    }
    layer.innerHTML = h;
  }
  $('board').addEventListener('contextmenu', e => e.preventDefault());
  $('board').addEventListener('pointerdown', e => {
    if (e.button === 2) { annFrom = squareAt(e); return; }
  }, true);
  $('board').addEventListener('pointerup', e => {
    if (e.button !== 2 || !annFrom) return;
    const to = squareAt(e), from = annFrom; annFrom = null;
    if (!to) return;
    const a = annFor(currentFen()), key = from === to ? from : from + to, col = annColor(e);
    if (a.get(key) === col) a.delete(key); else a.set(key, col);
    drawAnnotations();
  });
  $('board').addEventListener('pointerdown', e => {
    if (e.button === 2) return;
    if (!$('promo').hidden || !$('endCard').hidden) return;
    const sq = squareAt(e);
    if (!sq) return;
    { const a = annFor(currentFen()); if (a.size) { a.clear(); drawAnnotations(); } }
    if (editing) { editTap(sq); return; }
    if (canPre()) {
      const p = new Chess(currentFen()).get(sq), mine = mode === 'live' ? onl.you : play.color;
      if (preSel && preSel !== sq) return setPre({ from: preSel, to: sq });
      if (!p || p.color !== mine || preSel === sq) return setPre(null);
      setPre(null, sq);
      ptr = { id: e.pointerId, sq, x: e.clientX, y: e.clientY, drag: null, piece: p, pre: true };
      $('board').setPointerCapture(e.pointerId);
      return;
    }
    if (!canMove()) return;
    let c; try { c = new Chess(currentFen()); } catch { return; }
    const p = c.get(sq);
    if (sel && sel !== sq && legalTargets(sel).some(m => m.to === sq)) { const f = sel; sel = null; tryMove(f, sq); return; }
    if (p && p.color === c.turn()) {
      showSel(sq);
      ptr = { id: e.pointerId, sq, x: e.clientX, y: e.clientY, drag: null, piece: p };
      $('board').setPointerCapture(e.pointerId);
    } else {
      if (sel) showSel(null);
      ptr = { id: e.pointerId, swipe: true, x: e.clientX, y: e.clientY };
    }
  });
  $('board').addEventListener('pointermove', e => {
    if (!ptr || ptr.swipe || e.pointerId !== ptr.id) return;
    if (!ptr.drag && Math.hypot(e.clientX - ptr.x, e.clientY - ptr.y) > 3) {
      const size = $('board').getBoundingClientRect().width / 8;
      const g = document.createElement('i');
      g.className = `drag pc ${ptr.piece.color}${ptr.piece.type.toUpperCase()}`;
      g.style.width = g.style.height = size + 'px';
      document.body.appendChild(g);
      ptr.drag = g;
      const orig = $('pcs').querySelector(`[data-sq="${ptr.sq}"]`);
      if (orig) orig.classList.add('lift');
    }
    if (ptr.drag) ptr.drag.style.transform = `translate3d(${e.clientX}px,${e.clientY}px,0) translate(-50%,-55%) scale(1.1)`;
  });
  const endPtr = e => {
    if (!ptr || e.pointerId !== ptr.id) return;
    const p = ptr; ptr = null;
    if (p.swipe) {
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4) step(dx < 0 ? 1 : -1);
      return;
    }
    if (p.drag) {
      p.drag.remove();
      const to = e.type === 'pointerup' ? squareAt(e) : null;
      if (p.pre) { setPre(to && to !== p.sq ? { from: p.sq, to } : null); return firePre(); }
      if (to && to !== p.sq && legalTargets(p.sq).some(m => m.to === to)) { sel = null; tryMove(p.sq, to, true); }
      else { const orig = $('pcs').querySelector(`[data-sq="${p.sq}"]`); if (orig) orig.classList.remove('lift'); }
    }
  };
  $('board').addEventListener('pointerup', endPtr);
  $('board').addEventListener('pointercancel', endPtr);

  // ---------- live engine ----------
  const live = { running: false, target: null, fen: null, done: Promise.resolve() };
  let liveInfo = { fen: null, d: 0, nps: 0 };
  const fmtNps = n => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(n || 0);
  function liveFollow() {
    if (!S.live || reviewing || editing || mode === 'library') return;
    if (mode === 'play' && play.status !== 'over') return;
    if (mode === 'live' && onl.status === 'playing') return;
    if (mode === 'practice' && hidingEngine()) return;
    let fen = currentFen();
    // On a final position there is nothing to search, so judge the move that led to it instead.
    if (terminalScore(fen)) { const m = view().move; if (m && m.fenBefore && !m.settled && !(evalCache.get(m.fenBefore)?.depth >= 12)) fen = m.fenBefore; }
    if (live.fen === fen && live.running) return;
    live.target = fen;
    if (live.running) { if (engine) engine.stop(); return; }
    live.done = liveLoop();
  }
  async function liveLoop() {
    live.running = true;
    try {
      const eng = await getEngine();
      while (live.target && S.live && !reviewing && !play.thinking) {
        const fen = live.target; live.target = null; live.fen = fen;
        if (terminalScore(fen)) { liveShow(fen); continue; }
        const legal = new Chess(fen).moves().length;
        const want = Math.min(S.lines, legal);
        const c = evalCache.get(fen);
        if (c && c.depth >= S.liveDepth && c.lines.length >= want) { liveShow(fen); continue; }
        await eng.fullStrength();
        await eng.setMultiPV(Math.max(1, want));
        let pending = false;
        await eng.analyse(fen, S.liveDepth, {
          onLines: (lines, d, info) => {
            store(fen, lines, d);
            liveInfo = { fen, d, nps: info ? info.nps : 0 };
            // At most about five screen updates a second, so lines and marks do not flicker.
            if (!pending) { pending = true; setTimeout(() => { pending = false; liveShow(fen); }, 200); }
          },
        });
        liveShow(fen);
      }
    } catch (err) {
      $('elines').innerHTML = `<p class="muted">The engine could not start: ${esc(err.message || err)}</p>`;
    }
    live.running = false; live.fen = null;
  }
  async function liveStop() {
    live.target = null;
    if (live.running && engine) engine.stop();
    await live.done;
  }
  function store(fen, lines, d) {
    if (!lines.length) return;
    const old = evalCache.get(fen);
    if (old && old.depth > d) return;
    evalCache.set(fen, { score: lines[0].score, best: lines[0].uci, lines: lines.slice(), depth: d });
    if (evalCache.size > 4000) evalCache.delete(evalCache.keys().next().value);
  }
  function markKey(st) { return st.move ? `${st.move.uci}|${st.cls || ''}|${st.pending ? 1 : 0}` : ''; }
  // Replace only the move mark and square tones; pieces and arrows stay put.
  function paintMark(st) {
    const fx = $('fx');
    if (fx.dataset.mark === markKey(st)) return;
    fx.dataset.mark = markKey(st);
    fx.querySelectorAll('.bdg').forEach(e => e.remove());
    if (!st.move) return;
    const t = st.cls ? tone(st.cls) : 'var(--accent)';
    $('hls').querySelectorAll('.hl:not(.sel):not(.hint)').forEach(e => e.style.setProperty('--tone', t));
    if (!S.labels) return;
    const [x, y] = xy(st.move.to);
    const pos = `left:${Math.min((x + 1) * 12.5 - 4.6, 94)}%;top:${Math.max(y * 12.5 - 1.6, .4)}%`;
    if (st.cls) fx.insertAdjacentHTML('afterbegin', `<span class="bdg settle" style="${pos}">${icon(st.cls)}</span>`);
    else if (st.pending) fx.insertAdjacentHTML('afterbegin', `<span class="bdg pending" style="${pos}" aria-label="Judging the move"></span>`);
  }
  function liveShow(fen) {
    labelLine();
    if (fen !== currentFen()) { if (terminalScore(currentFen())) { paintMark(view()); if (line) renderLineCard(); } return; }
    paintMark(view());
    renderEngine();
    const st = view();
    renderEval(st);
    const fx = $('fx');
    const old = fx.querySelector('.arrows');
    const html = arrowSvg(st);
    const oldUci = old ? old.dataset.u : '';
    const c = evalCache.get(fen);
    const newUci = html && c ? c.best : '';
    if (oldUci !== newUci || (!old && html)) {
      if (old) old.remove();
      if (html) { fx.insertAdjacentHTML('beforeend', html); const a = fx.querySelector('.arrows'); if (a) a.dataset.u = newUci || ''; }
    }
    if (line) renderLineCard();
  }
  const SETTLE_DEPTH = 14;
  function labelLine() {
    if (!line) return;
    for (const m of line.moves) {
      if (m.cls && m.clsDepth >= 14) continue;
      const pre = evalCache.get(m.fenBefore);
      const term = terminalScore(m.fenAfter);
      const post = term ? { score: term, depth: 99 } : evalCache.get(m.fenAfter);
      if (!pre || !post || pre.depth < 10 || post.depth < 10) continue;
      const r = classifyLive(m, pre, post, openings);
      m.cls = r.cls; m.wb = r.wb; m.wa = r.wa; m.clsDepth = Math.min(pre.depth, post.depth);
      // Show a mark only once the engine has looked deep enough that it will not flip.
      m.settled = !!term && pre.depth >= 12 || m.clsDepth >= SETTLE_DEPTH || ['book', 'forced'].includes(m.cls);
      m.bestSan = pre.best && pre.best !== m.uci ? (pvToSan(m.fenBefore, [pre.best], 1)[0] || {}).san : null;
      m.bestPv = pre.lines && pre.lines[0] ? pre.lines[0].pv : null;
      const k = line.moves.indexOf(m);
      m.coach = explain(m, pre, post.lines ? post : { ...post, lines: [] }, k > 0 ? line.moves[k - 1] : null);
    }
  }

  function renderEngine() {
    const fen = currentFen();
    $('liveToggle').checked = S.live;
    if (editing) return;
    if (!S.live) { $('edepth').textContent = ''; $('elines').innerHTML = '<p class="muted">Turn on Live to see the engine\'s best moves for whatever is on the board.</p>'; return; }
    const term = terminalScore(fen);
    if (term) { $('edepth').textContent = ''; $('elines').innerHTML = `<p class="muted">${term.mate === 0 ? 'Checkmate.' : 'Draw.'}</p>`; return; }
    const c = evalCache.get(fen);
    if (!c) { $('edepth').textContent = ''; $('elines').innerHTML = '<p class="muted">Thinking…</p>'; return; }
    const searching = live.running && live.fen === fen && c.depth < S.liveDepth;
    const nps = liveInfo.fen === fen && liveInfo.nps ? ` · ${fmtNps(liveInfo.nps)} n/s` : '';
    $('edepth').textContent = `depth ${c.depth}${searching ? '/' + S.liveDepth : ''}${nps}`;
    const pr = $('eprog'); pr.hidden = !searching; pr.firstChild.style.width = Math.min(100, c.depth / S.liveDepth * 100) + '%';
    const num = fen.split(' ')[5], turn = fen.split(' ')[1];
    $('elines').innerHTML = c.lines.slice(0, S.lines).map((l, k) => {
      const sans = pvToSan(fen, l.pv, 14);
      let txt = '', n = +num;
      sans.forEach((s, j) => {
        const white = (turn === 'w') === (j % 2 === 0);
        if (white) txt += `<span class="mn">${n}.</span>`; else if (j === 0) txt += `<span class="mn">${n}…</span>`;
        txt += `<button type="button" class="c${s.color}${j === 0 ? ' m1' : ''}" data-epv="${k}:${j}">${esc(s.san)}</button>`;
        if (!white) n++;
      });
      const w = winFromScore(l.score) >= 50;
      return `<div class="eline${k === 0 ? ' top' : ''}"><button type="button" class="ev ${w ? 'w' : 'k'}" data-epv="${k}:0" aria-label="Play ${esc(sans[0] ? sans[0].san : '')}">${esc(scoreText(l.score))}</button><span class="pv">${txt}</span></div>`;
    }).join('');
    $('eLines').value = String(S.lines);
  }
  // Play an engine line on the board, up to the move you tapped, as a variation you can step through.
  function playPv(fen, pv, upto) {
    if (!canMove() || fen !== currentFen()) return;
    let pushed = false;
    for (const u of pv.slice(0, upto + 1)) {
      if (!line) { if (!playUserMove(u.slice(0, 2), u.slice(2, 4), u[4])) break; continue; }   // may just step the game forward
      const m = makeMoveObj(currentFen(), u.slice(0, 2), u.slice(2, 4), u[4]);
      if (!m) break;
      pushMove(line, m); pushed = true;
    }
    if (pushed) { if (line.kind === 'ana') saveAnalysis(); refresh(null); }
  }

  // ---------- players and report ----------
  function renderPlayers() {
    let h = mode === 'review' && R ? R.headers : {};
    if (mode === 'play' && play.line) {
      const lv = LEVELS[play.level - 1], bot = `Stockfish · ${lv.name}`;
      h = play.color === 'w' ? { White: 'You', Black: bot } : { White: bot, Black: 'You' };
    }
    if (mode === 'practice' && prac.list && prac.list[prac.i]) { const g = prac.list[prac.i].game; h = g ? { White: g.white, Black: g.black } : {}; }
    if (mode === 'live' && onl.line) h = { White: onl.names.w, Black: onl.names.b, WhiteElo: onl.ratings.w, BlackElo: onl.ratings.b };
    const row = c => {
      const elo = c === 'w' ? h.WhiteElo : h.BlackElo;
      const acc = mode === 'review' && R && R.accuracy[c] != null ? R.accuracy[c].toFixed(1) : '';
      const clk = mode === 'live' && onl.line ? `<span class="clk num" data-c="${c}"></span>` : '';
      const off = mode === 'live' && onl.line && onl.status === 'playing' && c !== onl.you && !onl.oppOnline ? '<span class="offl">offline</span>' : '';
      return `${avatar(nameOf(h, c), c)}<span class="nm">${esc(nameOf(h, c))}</span>${elo && elo !== '?' ? `<span class="elo">${esc(elo)}</span>` : ''}${off}${acc ? `<span class="acc" title="Accuracy">${acc}</span>` : ''}${clk}`;
    };
    $('pTop').innerHTML = row(flipped ? 'w' : 'b');
    $('pBot').innerHTML = row(flipped ? 'b' : 'w');
    tickClocks();
  }

  function countUp(el, to) {
    if (still()) { el.textContent = to.toFixed(1); return; }
    const t0 = performance.now(), dur = 1000;
    const stepf = t => { const k = Math.min(1, (t - t0) / dur), e = 1 - (1 - k) ** 3; el.textContent = (to * e).toFixed(1); if (k < 1) requestAnimationFrame(stepf); };
    requestAnimationFrame(stepf);
  }

  function renderReport() {
    const h = R.headers, C = 2 * Math.PI * 28;
    const who = c => {
      const a = R.accuracy[c] ?? 0;
      const pills = PILL.filter(k => R.counts[c][k]).map(k => `<span class="pill">${badge(k)}${R.counts[c][k]}</span>`).join('');
      const me = current && current.side === c;
      const moves = R.moves.filter(x => x.color === c).length;
      const perf = moves >= 8 ? estimateRating(R.accuracy[c]) : null;
      return `<div class="who"><svg viewBox="0 0 66 66" aria-hidden="true"><defs><linearGradient id="ag${c}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--accent)"/><stop offset="1" style="stop-color:var(--accent)"/></linearGradient></defs><circle cx="33" cy="33" r="28" fill="none" stroke="rgba(127,140,170,.2)" stroke-width="7"/><circle class="arc" data-off="${(C * (1 - a / 100)).toFixed(1)}" cx="33" cy="33" r="28" fill="none" stroke="url(#ag${c})" stroke-width="7" stroke-linecap="round" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${C.toFixed(1)}" transform="rotate(-90 33 33)"/><text x="33" y="38.5" text-anchor="middle" font-family="Outfit,sans-serif" font-weight="800" font-size="16" fill="currentColor" data-acc="${a}">0</text></svg><div><small>${c === 'w' ? 'White' : 'Black'} accuracy${me ? ' · you' : ''}</small><b>${esc(nameOf(h, c))}</b>${perf ? `<em>Played like ≈${perf}</em>` : ''}<div class="pills">${pills}</div></div></div>`;
    };
    const bits = [];
    if (R.opening) bits.push(`<b>${esc(R.opening)}</b>${R.eco ? ' (' + esc(R.eco) + ')' : ''}`);
    if (h.Result && h.Result !== '*') bits.push('Result ' + esc(h.Result));
    bits.push(`Stockfish depth ${R.depth}` + (R.rechecked ? `, ${R.rechecked} key positions double-checked` : ''));
    $('report').innerHTML = who('w') + who('b') + `<p class="meta">${bits.join(' · ')}</p>`;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      $('report').querySelectorAll('.arc').forEach(a => { a.style.strokeDashoffset = a.dataset.off; });
      $('report').querySelectorAll('[data-acc]').forEach(t => countUp(t, +t.dataset.acc));
    }));
    let t = '<thead><tr><th>Move type</th><th>White</th><th>Black</th></tr></thead><tbody>';
    for (const c of [...CLASS_ORDER].reverse()) {
      const w = R.counts.w[c], b = R.counts.b[c];
      t += `<tr><td>${badge(c)}${CLASSES[c].name}</td><td class="${w ? '' : 'z'}"><b>${w}</b></td><td class="${b ? '' : 'z'}"><b>${b}</b></td></tr>`;
    }
    $('counts').innerHTML = t + '</tbody>';
    let mv = '';
    R.moves.forEach((m, i) => {
      const num = m.fenBefore.split(' ')[5];
      if (m.color === 'w') mv += `<span class="n">${num}.</span>`;
      else if (i === 0) mv += `<span class="n">${num}.</span><span></span>`;
      mv += `<button type="button" data-p="${i + 1}">${esc(m.san)}${LIST_BADGE.has(m.cls) ? badge(m.cls) : ''}</button>`;
    });
    $('moves').innerHTML = mv;
  }

  // ---------- coach card (game moves) ----------
  const PHRASE = {
    brilliant: 'is brilliant', great: 'is a great move', best: 'is the best move', excellent: 'is excellent',
    good: 'is good', book: 'is a book move', forced: 'is forced', inaccuracy: 'is an inaccuracy',
    mistake: 'is a mistake', miss: 'is a miss', blunder: 'is a blunder',
  };
  const WHY = {
    brilliant: 'A sound sacrifice: it gives up material, and the engine still rates it as the best move.',
    great: 'The only move that holds the position. Every other move is clearly worse.',
    book: 'A known opening move.', forced: 'The only legal move.',
    miss: 'The opponent had just slipped, and this move lets the chance go.',
  };
  const keyNav = () => `<div class="keys"><button class="btn" type="button" id="kPrev">‹ Previous key move</button><button class="btn" type="button" id="kNext">Next key move ›</button></div>`;
  const tryHint = '<p class="muted">Tip: move any piece on the board to try your own idea. The engine follows live.</p>';

  function renderComment() {
    const box = $('comment');
    if (!R) { box.innerHTML = ''; return; }
    if (preview) {
      box.style.setProperty('--tone', 'var(--best)');
      box.innerHTML = `<div class="in"><div class="head">${badge('best')}<h3>Engine line</h3></div>
        <p>Playing through the engine's best continuation ${esc(preview.label)}. Tap a move, use the arrows, or move a piece to branch off.</p>
        <div class="line">${preview.line.map((s, k) => `<button type="button" data-pv="${k}" class="c${s.color}${k === preview.idx ? ' on' : ''}">${esc(s.san)}</button>`).join('')}</div>
        <button class="btn" type="button" id="pvBack">Back to the game</button></div>`;
      return;
    }
    if (cur === 0) {
      box.style.setProperty('--tone', 'var(--accent)');
      box.innerHTML = storyHtml();
      return;
    }
    const m = R.moves[cur - 1];
    const side = m.color === 'w' ? 'White' : 'Black', opp = m.color === 'w' ? 'Black' : 'White';
    box.style.setProperty('--tone', tone(m.cls));
    let h = `<div class="in"><div class="head">${badge(m.cls)}<h3>${esc(m.san)} <span>${PHRASE[m.cls]}</span></h3></div>`;
    if (m.coach === undefined) m.coach = explain(m, R.evals[cur - 1], R.evals[cur], R.moves[cur - 2]) || '';
    h += winBlock(side, m.winBefore, m.winAfter, scoreText(m.scoreAfter));
    // What happened: the rule-based coach, grounded in the engine's evaluations.
    const what = m.coach || WHY[m.cls] || '';
    if (what) h += `<section class="cs"><h4>What happened</h4><p class="why">${esc(what)}</p></section>`;
    // Better was: the engine's best move in the position before, with its line.
    const notBest = m.best && m.best !== m.uci && !['book', 'forced'].includes(m.cls);
    if (notBest && m.bestLine.length) {
      h += `<section class="cs"><h4>Better was</h4><div class="line">${m.bestLine.map((x, k) => `<button type="button" data-line="${k}" class="c${x.color}${k ? '' : ' m1'}">${esc(x.san)}</button>`).join('')}</div></section>`;
    } else if (m.bestLine.length > 1) {
      h += `<section class="cs"><h4>Engine line</h4><div class="line">${m.bestLine.slice(0, 8).map((x, k) => `<button type="button" data-line="${k}" class="c${x.color}">${esc(x.san)}</button>`).join('')}</div></section>`;
    }
    // The reply to watch: the opponent's best answer after this move, from the engine.
    const after = R.evals[cur];
    if (['mistake', 'miss', 'blunder'].includes(m.cls) && after && after.best && !terminalScore(m.fenAfter)) {
      const pv = after.lines && after.lines[0] ? after.lines[0].pv : [after.best];
      const t = pvToSan(m.fenAfter, pv, 6);
      if (t.length) h += `<section class="cs threat"><h4>The reply to watch</h4><p>${opp} can answer with <b>${esc(t[0].san)}</b>${after.score ? ` (${esc(scoreText(after.score))})` : ''}.</p><div class="line">${t.map((x, k) => `<button type="button" data-threat="${k}" class="c${x.color}">${esc(x.san)}</button>`).join('')}</div></section>`;
    }
    if (TIP[m.cls]) h += `<section class="cs"><h4>Tip</h4><p>${TIP[m.cls]}</p></section>`;
    box.innerHTML = h + `<div class="cacts">${keyNav()}<button class="btn sm ghost" type="button" id="toAna">Open in Analysis Board</button></div></div>`;
  }
  // What the review opens with: how the game turned, the moments worth seeing, and each phase.
  function storyHtml() {
    const side = current && current.side, s = story(R, side);
    const who = m => side ? (m.color === side ? 'you' : 'your opponent') : m.color === 'w' ? 'White' : 'Black';
    const Who = m => { const w = who(m); return w[0].toUpperCase() + w.slice(1); };
    const pct = x => Math.round(x) + '%';
    const t = s.turn && s.turn.m;
    const head = t ? `The game turned on move ${t.fenBefore.split(' ')[5]}` : R.moves.length < 10 ? 'A short game' : 'No single move decided this game';
    const sub = t ? `${Who(t)} played ${t.san}, and ${side && t.color === side ? 'your' : side ? 'their' : 'the'} winning chance fell from ${pct(t.winBefore)} to ${pct(t.winAfter)}.` : 'The balance shifted a little at a time.';
    const row = (x, title) => x ? `<button type="button" data-goto="${x.ply}">${badge(x.m.cls)}<span><b>${esc(moveNo(x.m))} ${esc(x.m.san)}</b><small>${title}</small></span></button>` : '';
    const moments = row(s.turn, 'The turning point') + row(s.best, `${side ? 'Your' : 'The'} best moment`) + (s.worst && (!s.turn || s.worst.ply !== s.turn.ply) ? row(s.worst, `${side ? 'Your' : 'The'} costliest slip`) : '');
    const c = side || 'w', names = { o: 'Opening', m: 'Middlegame', e: 'Endgame' };
    const ph = ['o', 'm', 'e'].filter(k => s.phase[c][k] && s.phase[c][k].n >= 3).map(k => `<div><span>${names[k]}</span><i style="--w:${s.phase[c][k].a}%"></i><b class="num">${s.phase[c][k].a.toFixed(0)}</b></div>`).join('');
    return `<div class="in story"><div><h3>${head}</h3><p>${esc(sub)}</p></div>
      ${moments ? `<div class="smom">${moments}</div>` : ''}
      <button class="btn primary" type="button" id="kNext">Walk through the key moments</button>
      ${ph ? `<section class="cs"><h4>${side ? 'Your' : 'White\u2019s'} accuracy by phase</h4><div class="sph">${ph}</div></section>` : ''}
      <div class="row"><button class="btn sm" type="button" id="storyShare">Share as a picture</button></div>
      ${tryHint}</div>`;
  }
  const TIP = {
    blunder: 'Before each move, look at every check, capture and threat your opponent could reply with.',
    mistake: 'When a move gives up the advantage, compare it with one or two other candidates first.',
    miss: 'After your opponent slips, slow down: there is often a stronger move than the obvious one.',
  };
  function winBlock(side, wb, wa, evalText) {
    return `<div class="wc"><div class="lbl"><span>${side}'s winning chance</span><b>${Math.round(wb)}% → ${Math.round(wa)}%</b></div>
      <div class="track"><i class="was" style="width:${wb.toFixed(1)}%"></i><i class="now" style="width:${wa.toFixed(1)}%"></i></div>
      <div class="lbl"><span>Evaluation after the move</span><b>${esc(evalText)}</b></div></div>`;
  }

  // ---------- your line (variation or analysis board) ----------
  function renderLineCard() {
    const box = $('lineCard');
    const l = line;
    const m = l.moves[l.idx - 1] || null;
    const title = l.kind === 'var' ? 'Your line' : 'Analysis board';
    let h = '<div class="in">';
    if (m && m.cls && m.settled) {
      box.style.setProperty('--tone', tone(m.cls));
      h += `<div class="head">${badge(m.cls)}<h3>${esc(m.san)} <span>${PHRASE[m.cls]}</span></h3></div>`;
      if (m.wb != null) h += winBlock(m.color === 'w' ? 'White' : 'Black', m.wb, m.wa, scoreText((evalCache.get(m.fenAfter) || {}).score || { cp: 0 }));
      if (m.coach) h += `<p class="why">${esc(m.coach)}</p>`;
      else if (m.bestSan && !['book', 'forced', 'best', 'great', 'brilliant'].includes(m.cls)) h += `<p class="why">Best was <b>${esc(m.bestSan)}</b>.</p>`;
    } else if (m) {
      box.style.setProperty('--tone', 'var(--accent)');
      h += `<div class="head"><span class="judging" aria-hidden="true"></span><h3>${esc(m.san)}</h3></div><p>${S.live ? 'Judging this move…' : 'Turn on Live in the engine panel to get this move judged.'}</p>`;
    } else {
      box.style.setProperty('--tone', 'var(--accent)');
      h += `<div class="head"><h3>${title}</h3></div><p>${l.kind === 'var' ? 'Make a move on the board to branch off from the game.' : 'Move any piece for either side. The engine shows its best lines live as you go.'}</p>`;
    }
    // the moves of the line
    if (l.moves.length) {
      let txt = '';
      let n = +l.startFen.split(' ')[5];
      l.moves.forEach((mv, k) => {
        if (mv.color === 'w') txt += `<span class="num">${n}.</span>`;
        else if (k === 0) txt += `<span class="num">${n}…</span>`;
        txt += `<button type="button" data-li="${k + 1}" class="c${mv.color}${k + 1 === l.idx ? ' on' : ''}">${esc(mv.san)}${mv.cls && mv.settled && LIST_BADGE.has(mv.cls) ? badge(mv.cls) : ''}</button>`;
        if (mv.color === 'b') n++;
      });
      h += `<div class="line">${txt}</div>`;
    }
    h += '<div class="row">';
    if (l.kind === 'var') h += `<button class="btn" type="button" id="lnBack">Back to the game</button>`;
    h += `<button class="btn" type="button" id="lnUndo"${l.idx ? '' : ' disabled'}>Take back</button>`;
    if (l.kind === 'ana' && l.moves.length) h += `<button class="btn" type="button" id="lnClear">Clear moves</button>`;
    h += '</div></div>';
    if (box.dataset.html === h) return;
    const key = `${l.idx}|${m ? m.uci : ''}`;
    box.classList.toggle('steady', box.dataset.k === key);
    box.dataset.k = key; box.dataset.html = h;
    box.innerHTML = h;
  }

  // ---------- graph ----------
  function drawGraph() {
    const svg = $('graph');
    if (!R || !svg.clientWidth) return;
    const W = svg.clientWidth, H = svg.clientHeight, n = R.wins.length;
    const x = i => (n > 1 ? i / (n - 1) : 0) * W, y = w => H - (w / 100) * (H - 8) - 4;
    let pth = '';
    R.wins.forEach((w, i) => { pth += `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(w).toFixed(1)} `; });
    let dots = '';
    R.moves.forEach((m, i) => {
      if (!KEY.has(m.cls)) return;
      dots += `<circle cx="${x(i + 1).toFixed(1)}" cy="${y(R.wins[i + 1]).toFixed(1)}" r="5" fill="${tone(m.cls)}" stroke="#151517" stroke-width="2"/>`;
    });
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.innerHTML = `<defs><linearGradient id="ga" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6f4ee"/><stop offset="1" stop-color="#dcd8ce"/></linearGradient></defs>
      <rect width="${W}" height="${H}" fill="#26262b"/><g class="area"><path d="${pth}L${W},${H} L0,${H} Z" fill="url(#ga)" opacity=".92"/><path d="${pth}" fill="none" stroke="#8b8b95" stroke-width="1"/></g>
      <line x1="0" x2="${W}" y1="${y(50)}" y2="${y(50)}" stroke="#8790a6" stroke-width="1" stroke-dasharray="3 4"/>${dots}`;
    moveCursor();
  }
  function moveCursor() { if (R) $('gcur').style.left = (R.moves.length ? cur / R.moves.length * 100 : 0) + '%'; }
  const graphObserver = new ResizeObserver(drawGraph);
  graphObserver.observe($('gwrap'));

  // ---------- layout per mode ----------
  function renderPanels() {
    const inReview = mode === 'review' && !editing;
    $('report').hidden = !inReview || !R;
    $('graphCard').hidden = !inReview || !R;
    $('tabsCard').hidden = !inReview || !R;
    $('comment').hidden = !inReview || !!line || !R;
    $('lineCard').hidden = editing || !line || !(mode === 'review' || mode === 'analysis');
    $('posCard').hidden = mode !== 'analysis' || editing;
    $('playCard').hidden = mode !== 'play';
    $('liveCard').hidden = mode !== 'live';
    $('pracCard').hidden = mode !== 'practice';
    $('libCard').hidden = mode !== 'library';
    $('engineCard').hidden = editing || mode === 'library' || (mode === 'play' && play.status !== 'over') || (mode === 'live' && onl.status !== 'over') || (mode === 'practice' && (['solve', 'empty', 'loading', 'error'].includes(prac.state)));
    $('editCard').hidden = !editing;
    setPtabs();
    $('bPlay').setAttribute('aria-label', mode === 'analysis' ? "Play the engine's best move" : 'Play through the game');
    $('bPlay').disabled = editing || !(mode === 'review' || mode === 'analysis');
    for (const id of ['bStart', 'bPrev', 'bNext', 'bEnd', 'bFlip']) $(id).disabled = editing || mode === 'library';
    if (inReview && !line) renderComment();
    if (line && (mode === 'review' || mode === 'analysis')) renderLineCard();
    if (mode === 'play') renderPlayCard();
    if (mode === 'live') renderLiveCard();
    if (mode === 'practice') renderPracCard();
    if (mode === 'library') renderLibrary();
    if (mode === 'analysis' && !editing) { const f = $('fen'); if (document.activeElement !== f) f.value = currentFen(); }
    renderEngine();
  }

  function refresh(anim) {
    renderBoard(anim || null);
    renderPanels();
    moveCursor();
    if (mode === 'review') syncMoveList();
    liveFollow();
  }
  function syncMoveList() {
    $('moves').querySelectorAll('.cur').forEach(e => e.classList.remove('cur'));
    if (line || preview) return;
    const b = $('moves').querySelector(`[data-p="${cur}"]`);
    if (b) {
      b.classList.add('cur');
      const box = $('moves'), top = b.offsetTop;
      if (!box.hidden && (top < box.scrollTop + 10 || top > box.scrollTop + box.clientHeight - 50)) box.scrollTo({ top: top - box.clientHeight / 2, behavior: still() ? 'auto' : 'smooth' });
    }
  }

  // ---------- navigation ----------
  function go(p, opts = {}) {
    if (!R) return;
    const prev = cur, wasLine = !!line || !!preview;
    preview = null; line = null; sel = null;
    cur = Math.max(0, Math.min(R.moves.length, p));
    let anim = null;
    if (!wasLine && cur === prev + 1) anim = { move: R.moves[cur - 1], dir: 1 };
    else if (!wasLine && cur === prev - 1) anim = { move: R.moves[prev - 1], dir: -1 };
    if (anim && anim.dir === 1) sound(anim.move);
    refresh(opts.dropped ? null : anim);
    if (!opts.keepPlay && playTimer && cur !== prev + 1) stopPlay();
  }
  function setLineIdx(k) {
    const l = line;
    k = Math.max(0, Math.min(l.moves.length, k));
    let anim = null;
    if (k === l.idx + 1) anim = { move: l.moves[k - 1], dir: 1 };
    else if (k === l.idx - 1) anim = { move: l.moves[l.idx - 1], dir: -1 };
    l.idx = k; sel = null;
    if (anim && anim.dir === 1) sound(anim.move);
    refresh(anim);
    if (l.kind === 'ana') saveAnalysis();
  }
  function step(d) {
    if (editing) return;
    if (line) {
      if (line.idx + d < 0) { if (line.kind === 'var') { const b = line.base; line = null; go(b); } return; }
      if (line.idx + d > line.moves.length) return;
      return setLineIdx(line.idx + d);
    }
    if (preview) {
      const k = preview.idx + d;
      if (k < 0 || k >= preview.line.length) return;
      const anim = { move: d > 0 ? preview.line[k] : preview.line[preview.idx], dir: d };
      preview.idx = k; sel = null; refresh(anim);
      return;
    }
    go(cur + d);
  }
  function first() { if (line) return line.kind === 'var' ? go(line.base) : setLineIdx(0); go(0); }
  function last() { if (line) return setLineIdx(line.moves.length); go(R ? R.moves.length : 0); }
  function jumpKey(dir) {
    const n = R.moves.length;
    for (let p = cur + dir; p >= 1 && p <= n; p += dir) if (KEY.has(R.moves[p - 1].cls)) return go(p);
    go(dir > 0 ? n : 0);
  }
  function startPreview(k) {
    const m = R.moves[cur - 1];
    if (!m || !m.bestLine.length) return;
    preview = { line: m.bestLine, idx: k, label: m.best !== m.uci ? 'instead of ' + m.san : 'after ' + m.san };
    sel = null; refresh(null);
  }

  function togglePlay() {
    if (mode === 'analysis') {
      const c = evalCache.get(currentFen());
      if (c && c.best) playUserMove(c.best.slice(0, 2), c.best.slice(2, 4), c.best[4]);
      return;
    }
    playTimer ? stopPlay() : startPlay();
  }
  function startPlay() {
    if (!R) return;
    if (line) { const b = line.base; line = null; go(b); }
    if (cur >= R.moves.length) go(0);
    $('bPlay').classList.add('on');
    $('playIcon').innerHTML = '<path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor"/>';
    playTimer = setInterval(() => { if (cur >= R.moves.length) return stopPlay(); go(cur + 1, { keepPlay: true }); }, 1100);
  }
  function stopPlay() {
    clearInterval(playTimer); playTimer = null;
    $('bPlay').classList.remove('on');
    $('playIcon').innerHTML = '<path d="M8 5l11 7-11 7z" fill="currentColor"/>';
  }

  // ---------- modes ----------
  function setMode(m) {
    if (m === mode && !editing) return;
    stopPlay(); preview = null; sel = null; editing = false;
    if (mode === 'analysis') anaLine = line || anaLine;
    mode = m; $('endCard').hidden = true; pre = null; preSel = null;
    line = m === 'analysis' ? anaLine : m === 'play' ? play.line : m === 'practice' ? prac.line : m === 'live' ? onl.line : null;
    if (m === 'practice') startPractice();
    if (m === 'play' && play.line) flipped = play.color === 'b';
    if (m === 'live' && onl.line) flipped = onl.you === 'b';
    if (m === 'review' || m === 'analysis') { if (mode === 'review' && current && current.side) flipped = current.side === 'b'; }
    drawSquares(); renderPlayers(); refresh(null);
    if (routerReady) { showView(m); setRoute(m); }
    window.scrollTo({ top: 0, behavior: still() ? 'auto' : 'smooth' });
  }

  // ---------- views and routes ----------
  let curView = null, routerReady = false, navCount = 0;
  // Pages reached from More or the gear, which get a back arrow in the phone's top bar.
  const SUB_VIEWS = new Set(['settings', 'library', 'stats', 'analysis', 'play']);
  function goBackInApp() {
    if (navCount > 1) history.back();
    else { setRoute('home'); route('home'); }
  }
  function showView(v) {
    curView = v;
    const key = WORKSPACE.has(v) ? 'workspace' : v;
    document.querySelectorAll('[data-v]').forEach(sec => { sec.hidden = sec.dataset.v !== key; });
    document.querySelectorAll('[data-view]').forEach(a => {
      const on = a.dataset.view === v || (a.dataset.view === 'online' && v === 'live') || (a.dataset.view === 'tplay' && ['online', 'live', 'play'].includes(v)) || (a.dataset.view === 'tme' && ['profile', 'library', 'stats', 'settings', 'analysis'].includes(v));
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    $('topTitle').textContent = TITLES[v] || 'Second Look';
    const sub = SUB_VIEWS.has(v);
    $('topBack').hidden = !sub;
    document.querySelector('.topbar').classList.toggle('sub', sub);
    if (v === 'settings') $('topSettings').setAttribute('aria-current', 'page'); else $('topSettings').removeAttribute('aria-current');
    document.title = v === 'home' ? 'Second Look chess review' : `${TITLES[v]} · Second Look`;
  }
  function route(v) {
    navCount++;
    if (v === 'live' && !onl.line) { setRoute('online', true); v = 'online'; resumeLive = true; }
    if (WORKSPACE.has(v) || v === 'library') {
      if (v !== 'library') bgStop();
      if (v === 'practice') {
        const q = new URLSearchParams(location.hash.split('?')[1] || '');
        if (q.has('mine')) { prac.src = 'mine'; prac.line = null; prac.list = null; }
        else if (q.has('theme')) { pz.setTheme(q.get('theme')); prac.src = 'li'; prac.line = null; prac.list = null; }
        else if (q.has('daily') && pz.dailyState()) { prac.src = 'li'; prac.line = null; prac.list = [pz.dailyState().p]; }
        else if (mode !== 'practice' && prac.src === 'mine') { prac.list = null; prac.line = null; }
        if (location.hash.includes('?')) { history.replaceState(null, '', '#/practice'); if (mode === 'practice') mode = 'review'; }
      }
      showView(v);
      if (v !== mode || editing) setMode(v); else refresh(null);
      return;
    }
    stopPlay();
    if (v === 'settings') renderSettings();
    if (v === 'home') setTimeout(enterHome);
    if (v === 'stats') renderStats();
    if (v === 'profile') renderMe();
    if (v === 'online') renderOnline();
    showView(v);
    window.scrollTo({ top: 0 });
  }

  // Panel tabs on phones: one group of the side panel at a time.
  const PT_LABEL = { review: 'Coach', analysis: 'Position', play: 'Game', practice: 'Puzzle', live: 'Game' };
  function setPtabs() {
    const has = {
      coach: true,
      engine: !$('engineCard').hidden,
      moves: mode === 'review' && !!R,
      stats: mode === 'review' && !!R,
    };
    const tabs = $('ptabs');
    tabs.querySelector('[data-pt=coach]').textContent = PT_LABEL[mode] || 'Coach';
    tabs.querySelectorAll('[data-pt]').forEach(b => { b.hidden = !has[b.dataset.pt]; });
    tabs.hidden = Object.values(has).filter(Boolean).length < 2;
    const ws = $('ws');
    if (!has[ws.dataset.ptab]) pickPtab('coach');
  }
  function pickPtab(t) {
    $('ws').dataset.ptab = t;
    $('ptabs').querySelectorAll('[data-pt]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.pt === t)));
    if (t === 'moves') syncMoveList();
    if (t === 'stats') requestAnimationFrame(() => drawGraph());
  }
  $('ptabs').addEventListener('click', e => { const b = e.target.closest('[data-pt]'); if (b) pickPtab(b.dataset.pt); });

  // Sidebar collapse (desktop) and the "More" sheet (phone).
  const NAVKEY = 'secondlook.navCollapsed';
  try { if (localStorage.getItem(NAVKEY) === '1') $('shell').classList.add('collapsed'); } catch {}
  $('navCollapse').onclick = () => {
    const c = $('shell').classList.toggle('collapsed');
    try { localStorage.setItem(NAVKEY, c ? '1' : '0'); } catch {}
  };
  $('topBack').onclick = goBackInApp;
  // The gear opens Settings; on Settings it closes it again.
  $('topSettings').addEventListener('click', e => { if (curView === 'settings') { e.preventDefault(); goBackInApp(); } });

  function homePuzzle() {
    const d = pz.dailyState(), st = pz.stats(), days = pz.streakNow(st);
    if (d) return { href: '#/practice?daily=1', fen: d.p.fen, color: d.p.color, title: d.done ? 'Today’s puzzle is done' : 'Puzzle of the day', sub: days > 1 ? `${days}-day streak` : `${d.p.color === 'w' ? 'White' : 'Black'} to move` };
    const list = buildPractice(), p = list[0];
    return p ? { href: '#/practice?mine=1', fen: p.fen, color: p.color, title: prac.demo ? 'Try a puzzle' : 'Fix one of your mistakes', sub: `${p.color === 'w' ? 'White' : 'Black'} to move` } : null;
  }
  function renderHome() {
    const games = listGames();
    setHTML($('homeBody'), renderDashboard({ games, settings: S, puzzle: homePuzzle(), tip: insights(games)[0] || null, status: bgStatus() }));
  }
  function enterHome() {
    renderHome();
    if (!pz.dailyState() && canImport()) pz.dailyPuzzle().then(p => { if (p && curView === 'home') renderHome(); }).catch(() => {});
    autoImport();
  }

  // ---------- new games come in by themselves, and get reviewed while you are not using the board ----------
  const bg = { on: false, cancel: false, done: Promise.resolve(), i: 0, n: 0, checking: false, at: 0, left: 6, prog: 0 };
  function openingOf(pgn) {
    try { const c = new Chess(); c.loadPgn(pgn); const h = c.history({ verbose: true }).slice(0, 30); let o = null; for (const m of h) { const e = openings[m.after.split(' ').slice(0, 4).join(' ')]; if (e) o = e[1]; } return o; } catch { return null; }
  }
  async function autoImport(force = false) {
    const acc = [['chesscom', S.ccUser], ['lichess', S.liUser]].filter(a => a[1]);
    if (!acc.length || !canImport() || bg.checking || (!S.autoImport && !force) || (!force && Date.now() - bg.at < 5 * 60_000)) { if (S.autoImport) bgReview(); return; }
    bg.checking = true; bg.at = Date.now(); if (curView === 'home') renderHome();
    const gone = removed(); let found = [];
    for (const [site, user] of acc) {
      try {
        for (const g of await fetchGames(site, user, 15)) {
          const id = gameId(g.pgn);
          if (getGame(id) || gone.has(id) || !g.side || Date.now() - g.date > 30 * 86_400_000) continue;
          found.push({ id, date: g.date, site, white: g.white, black: g.black, result: g.result, opening: openingOf(g.pgn), side: g.side, speed: g.speed || null, todo: true, src: { pgn: g.pgn }, puzzles: [] });
        }
      } catch {}
    }
    bg.checking = false;
    if (found.length) saveGames(found);
    if (curView === 'home') renderHome();
    bgReview();
  }
  const bgWaiting = () => listGames().filter(g => g.todo);
  function bgStatus() {
    if (bg.checking) return '<span class="spin sm" aria-hidden="true"></span>Looking for new games';
    if (bg.on) return `<span class="spin sm" aria-hidden="true"></span>Reviewing game ${bg.i} of ${bg.n}<button type="button" data-bg="stop">Stop</button>`;
    const n = bgWaiting().length;
    return n ? `${n} ${n === 1 ? 'game' : 'games'} not reviewed yet<button type="button" data-bg="go">Review ${n === 1 ? 'it' : 'them'}</button>` : '';
  }
  function bgReview(all = false) {
    if (bg.on || reviewing || WORKSPACE.has(curView) || document.hidden) return;
    const list = bgWaiting().slice(0, all ? 50 : Math.max(0, bg.left));
    if (!list.length) return;
    bg.on = true; bg.cancel = false; bg.n = list.length; bg.i = 0;
    bg.done = (async () => {
      await liveStop();
      for (const g of list) {
        if (bg.cancel) break;
        bg.i++; if (curView === 'home') renderHome();
        try {
          const { review, evals } = await runReview(await rawEngine(), g.src.pgn, 12, openings, { isCancelled: () => bg.cancel });
          const src = { pgn: g.src.pgn, evals, depth: 12, rechecked: review.rechecked, side: g.side };
          saveToLibrary(src, buildFrom(src), { side: g.side, date: g.date, site: g.site, speed: g.speed }); bg.left--;
        } catch (e) { if (bg.cancel) break; saveGames([{ ...g, todo: false, failed: true, accW: null, accB: null }]); }
      }
      bg.on = false;
      if (curView === 'home') renderHome();
    })();
    if (curView === 'home') renderHome();
  }
  async function bgStop() { if (!bg.on) return; bg.cancel = true; if (engine) engine.stop(); await bg.done; }
  document.addEventListener('visibilitychange', () => { if (document.hidden) bgStop(); else if (curView === 'home') { autoImport(); doSync(); } });
  $('homeBody').addEventListener('click', e => {
    const q = e.target.closest('[data-bg]');
    if (q) { if (q.dataset.bg === 'stop') { bg.left = 0; bgStop(); } else bgReview(true); return; }
    const a = e.target.closest('[data-act]');
    if (a) return openSheet(a.dataset.act === 'paste' ? 'paste' : 'import');
    const o = e.target.closest('[data-open]'); if (o) openFromLibrary(o.dataset.open);
  });
  $('homeBody').addEventListener('submit', e => {
    e.preventDefault();
    const u = $('hUser').value.trim(); if (!u) return $('hUser').focus();
    $($('hLi').checked ? 'siteLi' : 'siteCc').checked = true;
    openSheet('import'); $('iuser').value = u; doImport();
  });
  function renderMe() {
    const games = listGames(), me = net && net.me, name = (me && me.name) || S.ccUser || S.liUser || loadIdentity().name || 'Guest';
    setHTML($('profBody'), renderProfile({
      name, sub: games.length ? `${games.length} ${games.length === 1 ? 'game' : 'games'} in your library` : 'No games yet',
      ratings: [...(me ? (me.ratings ? [['Blitz', me.ratings.blitz], ['Rapid', me.ratings.rapid], ['Bullet', me.ratings.bullet]] : [['Online rating', me.rating, `${me.games} games`]]) : []), ...(pz.stats().n ? [['Puzzles', pz.stats().r, `${pz.stats().ok} solved`]] : [])],
      links: [['#/library', 'library', 'Game library', 'Every game you have reviewed'], ['#/stats', 'stats', 'Statistics', 'Results, accuracy and openings'],
        ['#/analysis', 'analysis', 'Analysis board', 'Set up any position'], ['#/settings', 'gear', 'Settings', 'Look, board, sounds and accounts']],
    }));
  }
  function renderStats() { $('statsBody').innerHTML = renderStatsView(listGames(), S); }
  $('statsBody').addEventListener('click', e => { if (e.target.closest('[data-act=import]')) openSheet('import'); });
  function renderOnline() {
    if (!net) startNet();
    if (net.state === 'idle') net.connect();
    const focus = document.activeElement && document.activeElement.id;
    const keep = {}; for (const id of ['oNewName', 'oJoin', 'oTheirs', 'oTc', 'oCol']) { const el = $(id); if (el) keep[id] = el.value; }
    const changed = setHTML($('onlineBody'), renderLobby({
      state: net.state, me: net.me, lobby: lob.lobby, seeking: lob.seeking, code: lob.code, history: lob.history, leaders: lob.leaders, friends: net.has.friends ? lob.friends || [] : null,
      game: onl.status === 'playing' ? { status: 'playing', opp: onl.names[onl.you === 'w' ? 'b' : 'w'] } : null,
    }));
    if (changed) {
      for (const [id, v] of Object.entries(keep)) { const el = $(id); if (el && v) el.value = v; }
      if (focus && $(focus)) $(focus).focus();
    }
    const q = /[?&]join=(\d{6})/.exec(location.hash);
    if (q && net.state === 'online') { history.replaceState(null, '', '#/online'); net.send({ t: 'join', code: q[1] }); }
  }
  function openAnalysisAt(fen) {
    anaLine = { kind: 'ana', startFen: fen, base: null, moves: [], idx: 0 };
    saveAnalysis();
    mode = 'review';
    setMode('analysis');
  }
  function saveAnalysis() {
    try { localStorage.setItem('secondlook.analysis', JSON.stringify({ startFen: anaLine.startFen, ucis: anaLine.moves.map(m => m.uci), idx: anaLine.idx })); } catch {}
  }
  function loadAnalysis() {
    try {
      const d = JSON.parse(localStorage.getItem('secondlook.analysis') || 'null');
      if (!d) return;
      const l = { kind: 'ana', startFen: d.startFen, base: null, moves: [], idx: 0 };
      let fen = d.startFen;
      for (const u of d.ucis || []) { const m = makeMoveObj(fen, u.slice(0, 2), u.slice(2, 4), u[4]); if (!m) break; l.moves.push(m); fen = m.fenAfter; }
      l.idx = Math.min(d.idx || 0, l.moves.length);
      anaLine = l;
    } catch {}
  }

  // ---------- position editor ----------
  function startEditing() {
    stopPlay(); editing = true; sel = null;
    editFen = currentFen();
    $('edErr').hidden = true;
    const stm = editFen.split(' ')[1] === 'b' ? 'stmB' : 'stmW';
    $(stm).checked = true;
    renderPalette();
    refresh(null);
  }
  function renderPalette() {
    const pcs = ['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'x', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP', 'y'];
    $('palette').innerHTML = pcs.map(p => {
      if (p === 'x') return `<button type="button" data-pk="x" aria-label="Eraser" aria-pressed="${editPick === 'x'}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 20H9L4 15l10-10 7 7-7 7"/><path d="M8.5 10.5l6 6"/></svg></button>`;
      if (p === 'y') return `<button type="button" data-flip="1" aria-label="Flip board"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4v15M4 16l3 3 3-3M17 20V5M14 8l3-3 3 3"/></svg></button>`;
      return `<button type="button" data-pk="${p}" aria-label="${p[0] === 'w' ? 'White' : 'Black'} ${{ K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', P: 'pawn' }[p[1]]}" aria-pressed="${editPick === p}" style="background-image:${pieceUrl(S.pieces, p[0], p[1])}"></button>`;
    }).join('');
  }
  function editTap(sq) {
    const b = fenBoard(editFen);
    const f = FILES.indexOf(sq[0]), r = 8 - +sq[1];
    const curP = b[r][f];
    if (editPick === 'x' || (curP && curP.color === editPick[0] && curP.type === editPick[1].toLowerCase())) b[r][f] = null;
    else {
      if (editPick[1] === 'P' && (r === 0 || r === 7)) return;
      b[r][f] = { color: editPick[0], type: editPick[1].toLowerCase() };
    }
    editFen = boardFen(b, editFen.split(' ')[1]);
    renderBoard(null);
  }
  function boardFen(b, turn) {
    const rows = b.map(row => {
      let s = '', e = 0;
      for (const p of row) {
        if (!p) { e++; continue; }
        if (e) { s += e; e = 0; }
        s += p.color === 'w' ? p.type.toUpperCase() : p.type;
      }
      return s + (e ? e : '');
    });
    const at = (sq, ch) => { const f = FILES.indexOf(sq[0]), r = 8 - +sq[1]; const p = b[r][f]; return p && (p.color === 'w' ? p.type.toUpperCase() : p.type) === ch; };
    let cr = '';
    if (at('e1', 'K') && at('h1', 'R')) cr += 'K';
    if (at('e1', 'K') && at('a1', 'R')) cr += 'Q';
    if (at('e8', 'k') && at('h8', 'r')) cr += 'k';
    if (at('e8', 'k') && at('a8', 'r')) cr += 'q';
    return `${rows.join('/')} ${turn} ${cr || '-'} - 0 1`;
  }
  function finishEditing() {
    const turn = $('stmB').checked ? 'b' : 'w';
    const fen = boardFen(fenBoard(editFen), turn);
    const err = positionProblem(fen);
    if (err) { $('edErr').textContent = err; $('edErr').hidden = false; return; }
    editing = false;
    anaLine = { kind: 'ana', startFen: fen, base: null, moves: [], idx: 0 };
    line = anaLine; mode = 'analysis';
    saveAnalysis(); renderPlayers(); refresh(null);
  }
  function positionProblem(fen) {
    const b = fenBoard(fen);
    let wk = 0, bk = 0;
    for (const row of b) for (const p of row) if (p && p.type === 'k') p.color === 'w' ? wk++ : bk++;
    if (wk !== 1 || bk !== 1) return 'Each side needs exactly one king.';
    let c;
    try { c = new Chess(fen); } catch (e) { return 'That position is not legal: ' + (e.message || ''); }
    const turn = fen.split(' ')[1], other = turn === 'w' ? 'b' : 'w';
    let ksq = null;
    for (const row of c.board()) for (const p of row) if (p && p.type === 'k' && p.color === other) ksq = p.square;
    if (ksq && c.isAttacked(ksq, turn)) return `The side not to move is in check. Change who is to move, or move the king.`;
    return null;
  }

  // ---------- showing a review ----------
  function show(rev, src) {
    R = rev; current = src; preview = null; line = null; cur = 0;
    if (src.side) { flipped = src.side === 'b'; drawSquares(); }
    rev.positions.forEach((fen, i) => {
      const e = rev.evals[i];
      if (e && e.lines && e.lines.length && !evalCache.has(fen)) evalCache.set(fen, { score: e.score, best: e.best, lines: e.lines, depth: e.depth || 0 });
    });
    renderPlayers(); renderReport();
    $('copyOut').hidden = true; $('copyMsg').textContent = '';
    if (mode !== 'review') { mode = 'review'; }
    if (routerReady) { showView('review'); setRoute('review'); }
    drawGraph();
    go(src.cur != null ? src.cur : 0);
  }
  function buildFrom(src) {
    const rev = buildReview(parseGame(src.pgn), src.evals, openings);
    rev.depth = src.depth;
    rev.rechecked = src.rechecked ?? src.evals.filter(e => e.depth > src.depth).length;
    return rev;
  }

  // ---------- review sheet ----------
  function openSheet(tab = 'paste') {
    stopPlay();
    $('sheet').hidden = false; $('progView').hidden = true; $('err').hidden = true; $('srcTabs').hidden = false;
    $('closeSheet').hidden = false;
    setSrcTab(tab);
  }
  function closeSheet() { $('sheet').hidden = true; }
  function showError(msg) { const e = $('err'); e.textContent = msg; e.hidden = false; }
  const depthValue = () => (document.querySelector('input[name=depth]:checked') || {}).value || '14';
  function setDepth(v) { const r = document.querySelector(`input[name=depth][value="${v}"]`); if (r) r.checked = true; }
  function setProgress(frac, text) {
    $('progArc').style.strokeDashoffset = (389.6 * (1 - frac)).toFixed(1);
    $('progPct').textContent = Math.round(frac * 100) + '%';
    if (text) $('progText').textContent = text;
  }

  async function makeEngine(file) {
    if (!blobEngine) return Engine.browser('engine/' + file);
    // In the Android app the worker is built from blob URLs, so it never fetches app files itself.
    const js = await (await fetch('engine/' + file)).text();
    let hash = '';
    if (file === 'stockfish.js') {
      const wasm = await (await fetch('engine/stockfish.wasm')).arrayBuffer();
      hash = '#' + encodeURIComponent(URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' })));
    }
    return Engine.browser(URL.createObjectURL(new Blob([js], { type: 'text/javascript' })) + hash);
  }
  // Anything you do with the board goes ahead of background reviews.
  async function getEngine() { await bgStop(); return rawEngine(); }
  function rawEngine() {
    if (!enginePromise) {
      enginePromise = (async () => {
        for (const file of ['stockfish.js', 'stockfish-asm.js']) {
          let e;
          try {
            e = await makeEngine(file);
            await e.init({ multipv: 2, hash: 32 });
            engine = e;
            return e;
          } catch (err) {
            if (e) e.quit();
            if (file !== 'stockfish.js') throw err;
          }
        }
      })();
      enginePromise.catch(() => { enginePromise = null; });
    }
    return enginePromise;
  }

  async function startReview() {
    const pgn = $('pgn').value;
    try { parseGame(pgn); } catch (e) { showError(e.message); return; }
    const depth = +depthValue();
    savePgn();
    $('sheet').hidden = false;
    $('inputView').hidden = true; $('importView').hidden = true; $('srcTabs').hidden = true; $('progView').hidden = false;
    setProgress(0, 'Starting the engine…');
    cancelled = false; reviewing = true;
    await liveStop();
    const t0 = performance.now();
    try {
      const eng = await getEngine();
      const { review, evals } = await runReview(eng, pgn, depth, openings, {
        isCancelled: () => cancelled,
        onStage: (stage, i, n, d) => {
          if (stage === 'first') {
            const el = (performance.now() - t0) / 1000;
            const left = i > 3 ? Math.max(1, Math.round(el / i * (n - i))) : null;
            setProgress(0.86 * (i / n), `Position ${Math.min(i + 1, n)} of ${n} · depth ${d} of ${depth}` + (left ? ` · about ${left < 60 ? left + ' s' : Math.round(left / 60) + ' min'} left` : ''));
          } else setProgress(0.86 + 0.14 * (i / n), `Double-checking key moments: ${Math.min(i + 1, n)} of ${n}`);
        },
      });
      reviewing = false;
      setProgress(1, 'Done');
      const meta = pendingMeta || {};
      pendingMeta = null;
      const side = meta.side || detectSide(review.headers);
      const src = { pgn, evals, depth, rechecked: review.rechecked, side };
      closeSheet();
      mode = 'review';
      const built = buildFrom(src);
      show(built, src);
      if (saveToLibrary(src, built, meta)) toast('Saved to your library');
      window.scrollTo({ top: 0, behavior: still() ? 'auto' : 'smooth' });
    } catch (e) {
      reviewing = false;
      pendingMeta = null;
      openSheet();
      if (e.message !== 'cancelled') {
        showError('The review could not finish: ' + (e.message || e) + '. Try again, or pick Quick on slower phones.');
        if (engine) { engine.quit(); engine = null; enginePromise = null; }
      }
      liveFollow();
    }
  }

  function loadSample(key, fill = true) {
    const s = samples[key];
    if (!s) return;
    if (fill) $('pgn').value = s.pgn;
    closeSheet();
    mode = 'review';
    show(buildFrom({ pgn: s.pgn, evals: s.evals, depth: s.depth }), { pgn: s.pgn, evals: s.evals, depth: s.depth });
    window.scrollTo({ top: 0, behavior: still() ? 'auto' : 'smooth' });
  }

  // ---------- settings sheet ----------
  function renderSettings() {
    setHTML($('swUi'), Object.entries(MODES).map(([k, t]) => `<input type="radio" name="sui" id="ui_${k}" value="${k}"${S.mode === k ? ' checked' : ''}><label for="ui_${k}"><span class="mini" style="grid-template-columns:1fr;background:${t.v.bg};border:1px solid ${t.v.border}"><span style="margin:10px 7px;border-radius:4px;background:${t.v.s2};border:1px solid ${t.v.border}"></span></span>${t.name}</label>`).join(''));
    setHTML($('swAccent'), Object.entries(ACCENTS).map(([k, a]) => `<input type="radio" name="sac" id="ac_${k}" value="${k}"${S.accent === k ? ' checked' : ''}><label for="ac_${k}"><span class="mini" style="background:${(MODES[S.mode] || MODES.dark).scheme === 'light' ? a.light : a.dark}"></span>${a.name}</label>`).join(''));
    setHTML($('swBoard'), Object.entries(BOARDS).map(([k, b]) => `<input type="radio" name="sbd" id="bd_${k}" value="${k}"${S.board === k ? ' checked' : ''}><label for="bd_${k}"><span class="mini"><i style="background:${b.l}"></i><i style="background:${b.d}"></i><i style="background:${b.d}"></i><i style="background:${b.l}"></i></span>${b.name}</label>`).join(''));
    setHTML($('swPieces'), Object.entries(PIECE_SETS).map(([k, p]) => `<input type="radio" name="spc" id="pc_${k}" value="${k}"${S.pieces === k ? ' checked' : ''}><label for="pc_${k}"><span class="mini" style="grid-template-columns:1fr 1fr;background:var(--sq-l)"><i class="pv" style="width:28px;height:56px;background:${pieceUrl(k, 'w', 'N')} center/28px 28px no-repeat"></i><i class="pv" style="width:28px;height:56px;background:var(--sq-d) ${pieceUrl(k, 'b', 'N')} center/28px 28px no-repeat"></i></span>${p.name}</label>`).join(''));
    $('sCc').value = S.ccUser || ''; $('sLi').value = S.liUser || '';
    $('sSrv').value = S.server || ''; $('sSrv').placeholder = DEFAULT_SERVER;
    $('sCoords').checked = S.coords; $('sLabels').checked = S.labels; $('sArrow').checked = S.arrow; $('sAnimate').checked = S.animate; $('sSound').checked = S.sound; $('sHap').checked = S.haptics; $('sAuto').checked = S.autoImport; $('sRep').checked = S.reports; renderSync();
    const l = document.querySelector(`input[name=lines][value="${S.lines}"]`); if (l) l.checked = true;
    const d = document.querySelector(`input[name=ldepth][value="${S.liveDepth}"]`); if (d) d.checked = true;
  }
  function changeSetting(k, v) {
    const engineChange = (k === 'lines' || k === 'liveDepth') && S[k] !== v;
    S = { ...S, [k]: v };
    saveSettings(S);
    applySettings(S);
    syncBars();
    if (k === 'pieces') renderSettings();
    if (engineChange) { evalCache.delete(currentFen()); live.fen = null; }
    renderPlayers(); renderBoard(null); renderPanels(); drawGraph();
    if (editing) renderPalette();
    liveFollow();
  }
  $('setSheet').addEventListener('change', e => {
    const t = e.target;
    if (t.name === 'sui') { changeSetting('mode', t.value); renderSettings(); }
    else if (t.name === 'sac') changeSetting('accent', t.value);
    else if (t.name === 'sbd') changeSetting('board', t.value);
    else if (t.name === 'spc') changeSetting('pieces', t.value);
    else if (t.name === 'lines') changeSetting('lines', +t.value);
    else if (t.name === 'ldepth') changeSetting('liveDepth', +t.value);
    else if (t.id === 'sCoords') changeSetting('coords', t.checked);
    else if (t.id === 'sLabels') changeSetting('labels', t.checked);
    else if (t.id === 'sArrow') changeSetting('arrow', t.checked);
    else if (t.id === 'sAnimate') changeSetting('animate', t.checked);
    else if (t.id === 'sSound') changeSetting('sound', t.checked);
    else if (t.id === 'sHap') changeSetting('haptics', t.checked);
    else if (t.id === 'sAuto') changeSetting('autoImport', t.checked);
    else if (t.id === 'sRep') changeSetting('reports', t.checked);
    else if (t.id === 'sSync') { setSync(t.checked); renderSync(); needPlayer().then(doSync); }
    else if (t.id === 'bkFile') restoreFrom(t);
    else if (t.id === 'sCc') changeSetting('ccUser', t.value.trim());
    else if (t.id === 'sLi') changeSetting('liUser', t.value.trim());
    else if (t.id === 'sSrv') { const v = t.value.trim(); if (v && !/^https?:\/\/[^\s]+$/i.test(v)) return toast('Enter a full address that starts with https://'); changeSetting('server', v.replace(/\/+$/, '')); if (net) { lob.history = null; lob.leaders = null; net.reset(); } }
  });

  // ---------- sync, linking devices, backups ----------
  let serverHas = null;
  function renderSync() {
    if (!serverHas) { fetch(serverBase() + '/api/health', { credentials: 'omit' }).then(r => r.json()).then(h => { serverHas = h.has || {}; renderSync(); }).catch(() => {}); }
    const can = !!(serverHas && serverHas.sync) || syncState.on;
    $('syncBox').hidden = !can; $('syncOff').hidden = can;
    $('sSync').checked = syncState.on;
    $('syncMsg').textContent = !syncState.on ? 'Off. Your games stay on this device only.' : syncState.error ? syncState.error : syncState.busy ? 'Syncing…' : syncState.at ? `Synced ${new Date(syncState.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'Waiting for the server';
  }
  const doSync = () => { syncNow({ me: loadIdentity(), post: (p, d) => apiPost(serverBase(), p, d), onChange: () => { renderSync(); if (curView === 'home') renderHome(); } }); if (curView === 'settings') renderSync(); };
  let syncTimer = null;
  onLibrary(() => { if (!syncState.on || syncState.busy) return; clearTimeout(syncTimer); syncTimer = setTimeout(doSync, 4000); });
  // Linking and sync need a player; the game server gives this device one the first time.
  function needPlayer() {
    if (loadIdentity().token) return Promise.resolve();
    if (!net) startNet(); net.connect();
    return new Promise((res, rej) => { const t0 = Date.now(), iv = setInterval(() => { if (loadIdentity().token) { clearInterval(iv); res(); } else if (Date.now() - t0 > 80_000) { clearInterval(iv); rej(new Error('The server did not answer. Try again in a minute.')); } }, 300); });
  }
  const busyBtn = async (b, text, run) => { const t = b.textContent; b.disabled = true; b.textContent = text; try { await run(); } catch (e) { toast(e.message || String(e)); } b.disabled = false; b.textContent = t; };
  $('linkMake').onclick = () => busyBtn($('linkMake'), 'Getting a code…', async () => {
    await needPlayer(); const r = await apiPost(serverBase(), '/api/link', {});
    $('linkOut').hidden = false; $('linkOut').innerHTML = `<b class="num">${esc(r.code.slice(0, 4))} ${esc(r.code.slice(4))}</b><span>Type this in Settings on your other device. It works once, for ${r.minutes} minutes. Don't share it with anyone.</span>`;
  });
  $('linkUse').onclick = () => busyBtn($('linkUse'), 'Linking…', async () => {
    const code = $('linkIn').value.replace(/\D/g, ''); if (code.length !== 8) throw new Error('The code has 8 digits');
    if (onl.status === 'playing') throw new Error('Finish your game first');
    const r = await apiPost(serverBase(), '/api/link/use', { code });
    setIdentity(r.id, r.token); $('linkIn').value = '';
    lob.history = lob.leaders = lob.friends = null; if (net) net.reset();
    if (serverHas && serverHas.sync) setSync(true);
    doSync(); renderSync(); toast('This device is linked');
  });
  async function saveFile(name, blob, text = '') {
    const b64 = () => new Promise(res => { const f = new FileReader(); f.onload = () => res(String(f.result).split(',')[1]); f.readAsDataURL(blob); });
    if (bridge && bridge.shareFile) return bridge.shareFile(name, blob.type, await b64(), text);
    const file = new File([blob], name, { type: blob.type });
    if (matchMedia('(pointer:coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  $('bkSave').onclick = () => saveFile('second-look-backup.json', new Blob([backup()], { type: 'application/json' }));
  async function restoreFrom(inp) { const f = inp.files[0]; inp.value = ''; if (!f) return; try { const n = restoreBackup(await f.text()); toast(n ? `${n} ${n === 1 ? 'game' : 'games'} restored` : 'Every game in that backup is already here'); } catch (e) { toast(e.message); } }
  if (inApp && !(bridge && bridge.shareFile)) { $('bkSave').hidden = true; $('imgBtn').hidden = true; }
  async function sharePicture() {
    if (!R) return;
    const st = story(R, current && current.side), k = st.turn || st.best || st.worst, b = BOARDS[S.board] || BOARDS.studio, c = R.accuracy, r = R.headers.Result;
    const blob = await shareCard({ fen: k ? k.m.fenAfter : R.positions[R.positions.length - 1], move: k ? k.m.uci : '', flipped: !!(current && current.side === 'b'), light: b.l, dark: b.d, pieces: S.pieces,
      title: k ? `${moveNo(k.m)} ${k.m.san} ${PHRASE[k.m.cls]}` : `${nameOf(R.headers, 'w')} vs ${nameOf(R.headers, 'b')}`, sub: [R.opening, r && r !== '*' ? r : ''].filter(Boolean).join(' · ') || 'Game review',
      left: { name: nameOf(R.headers, 'w'), acc: (c.w ?? 0).toFixed(1) }, right: { name: nameOf(R.headers, 'b'), acc: (c.b ?? 0).toFixed(1) } });
    await saveFile('second-look-review.png', blob);
  }
  $('imgBtn').onclick = () => busyBtn($('imgBtn'), 'Drawing…', sharePicture);

  // ---------- small helpers: toast, burst ----------
  let toastTimer = null;
  function toast(msg, action, ms) {
    const t = $('toast');
    t.innerHTML = `<span>${esc(msg)}</span>` + (action ? `<button type="button">${esc(action.label)}</button>` : '');
    t.hidden = false;
    t.style.animation = 'none'; void t.offsetWidth; t.style.animation = '';
    if (action) t.querySelector('button').onclick = () => { t.hidden = true; action.run(); };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, ms || (action ? 5000 : 2600));
  }
  function burst(sq, cls) {
    if (still()) return;
    const [x, y] = xy(sq);
    let fx = `<i class="ring" style="--tone:${tone(cls)};left:${x * 12.5}%;top:${y * 12.5}%"></i>`;
    for (let k = 0; k < 12; k++) {
      const a = k / 12 * Math.PI * 2, d = 170 + (k % 3) * 60;
      fx += `<i class="spark" style="--tone:${k % 2 ? 'var(--accent2)' : tone(cls)};left:${x * 12.5 + 5.45}%;top:${y * 12.5 + 5.45}%;--dx:${(Math.cos(a) * d).toFixed(0)}%;--dy:${(Math.sin(a) * d).toFixed(0)}%"></i>`;
    }
    $('fx').insertAdjacentHTML('beforeend', fx);
  }
  function shakeBoard() {
    if (still()) return;
    const b = $('board'); b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake');
  }

  // ---------- library ----------
  function detectSide(h) {
    const names = [S.ccUser, S.liUser].filter(Boolean).map(x => x.toLowerCase());
    if (!names.length) return null;
    if (names.includes(String(h.White || '').toLowerCase())) return 'w';
    if (names.includes(String(h.Black || '').toLowerCase())) return 'b';
    return null;
  }
  function puzzlesFrom(rev) {
    const out = [];
    rev.moves.forEach((m, i) => {
      if (!['mistake', 'miss', 'blunder'].includes(m.cls)) return;
      const pre = rev.evals[i];
      if (!pre || !pre.best || !pre.lines || !pre.lines.length) return;
      const alt = pre.lines[1];
      out.push({
        fen: m.fenBefore, best: pre.best, pv: pre.lines[0].pv.slice(0, 6), color: m.color, played: m.san, cls: m.cls,
        moveNo: +m.fenBefore.split(' ')[5], bestWin: winFromScore(pre.lines[0].score),
        alt: alt ? { uci: alt.uci, win: winFromScore(alt.score) } : null,
      });
    });
    return out;
  }
  // Bullet, blitz, rapid or classical from a PGN TimeControl like "180+2" (Lichess's estimate: base + 40 × increment).
  function speedOf(tc) {
    const m = /^(\d+)(?:\+(\d+))?$/.exec(String(tc || '').trim());
    if (!m) return null;
    const t = +m[1] + 40 * (+m[2] || 0);
    return t < 180 ? 'bullet' : t < 480 ? 'blitz' : t < 1500 ? 'rapid' : 'classical';
  }
  function compactCounts(c) {
    const out = {};
    for (const side of ['w', 'b']) { out[side] = {}; for (const [k, v] of Object.entries(c[side] || {})) if (v) out[side][k] = v; }
    return out;
  }
  function saveToLibrary(src, rev, meta = {}) {
    const h = rev.headers;
    const dateTag = /^\d{4}\.\d{2}\.\d{2}$/.test(h.Date || '') ? new Date(h.Date.replace(/\./g, '-') + 'T12:00:00').getTime() : null;
    return saveGame({
      id: gameId(src.pgn), date: meta.date || dateTag || Date.now(), saved: Date.now(), site: meta.site || null,
      white: nameOf(h, 'w'), black: nameOf(h, 'b'), result: h.Result || '*', opening: rev.opening || null,
      accW: rev.accuracy.w, accB: rev.accuracy.b, side: src.side || null,
      speed: meta.speed || speedOf(h.TimeControl), cnt: compactCounts(rev.counts),
      src: { pgn: src.pgn, evals: trimEvals(src.evals), depth: src.depth, rechecked: src.rechecked },
      puzzles: puzzlesFrom(rev), ...insightFields(rev, src.side),
    });
  }
  // What Home and the coach insights need, worked out once when a game is saved.
  function insightFields(rev, side) {
    const s = story(rev, side), k = s.turn || s.worst || s.best;
    const best = c => Math.round(Math.max(0, ...rev.wins.map(w => c === 'w' ? w : 100 - w)));
    return { key: k ? { fen: k.m.fenAfter, uci: k.m.uci } : { fen: rev.positions[rev.positions.length - 1], uci: '' }, ph: s.phase, top: { w: best('w'), b: best('b') } };
  }
  function outcomeOf(g) {
    if (g.result === '1/2-1/2') return 'draw';
    if (!g.side || g.result === '*') return null;
    return (g.result === '1-0') === (g.side === 'w') ? 'win' : 'loss';
  }
  const fmtDate = t => { try { return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); } catch { return ''; } };

  function renderLibrary() {
    const games = listGames();
    $('libCard').innerHTML = libraryShell(games);
    if ($('libList')) $('libList').innerHTML = libraryRows(games);
  }
  function renderLibRows() { if ($('libList')) $('libList').innerHTML = libraryRows(listGames()); }
  function drawTrend(pts) {
    const svg = $('trendSvg');
    if (!svg) return;
    const W = svg.clientWidth, H = svg.clientHeight, pad = 14;
    const lo = Math.max(0, Math.min(...pts.map(p => p.acc)) - 5), hi = Math.min(100, Math.max(...pts.map(p => p.acc)) + 5);
    const x = i => pad + i / (pts.length - 1) * (W - pad * 2), y = a => H - pad - (a - lo) / (hi - lo || 1) * (H - pad * 2);
    const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.acc).toFixed(1)}`).join(' ');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.innerHTML = `<defs><linearGradient id="tg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4d7cff" stop-opacity=".35"/><stop offset="1" stop-color="#4d7cff" stop-opacity="0"/></linearGradient><linearGradient id="tl" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#7ff3ff"/><stop offset="1" stop-color="#2f5bff"/></linearGradient></defs>
      <path d="${d} L${x(pts.length - 1)},${H} L${x(0)},${H} Z" fill="url(#tg)"/><path class="ln" d="${d}" fill="none" stroke="url(#tl)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`
      + pts.map((p, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(p.acc).toFixed(1)}" r="${i === pts.length - 1 ? 5 : 3.2}" fill="${i === pts.length - 1 ? '#7ff3ff' : '#4d7cff'}"><title>${p.acc.toFixed(1)}</title></circle>`).join('')
      + `<text x="${pad}" y="18" text-anchor="start" font-size="12" font-family="Inter,sans-serif" fill="currentColor" opacity=".6">last ${pts.length} games</text>`;
  }
  function openFromLibrary(id) {
    const g = getGame(id);
    if (!g) return;
    if (g.todo || !g.src.evals) { bgStop(); return openReviewPgn(g.src.pgn, { side: g.side, date: g.date, site: g.site, speed: g.speed }); }
    const src = { ...g.src, side: g.side };
    mode = 'review';
    try { show(buildFrom(src), src); } catch { toast('That game could not be opened.'); }
    window.scrollTo({ top: 0, behavior: still() ? 'auto' : 'smooth' });
  }

  // ---------- importing ----------
  function setSrcTab(t) {
    $('tabPaste').setAttribute('aria-selected', String(t === 'paste'));
    $('tabImport').setAttribute('aria-selected', String(t === 'import'));
    $('inputView').hidden = t !== 'paste';
    $('importView').hidden = t !== 'import';
    if (t === 'import') {
      const site = siteValue();
      $('iuser').value = (site === 'chesscom' ? S.ccUser : S.liUser) || '';
      if (!canImport()) {
        $('importSub').textContent = 'Importing works in the Second Look Android app. On the web, open your game on Chess.com or Lichess, copy its PGN and paste it.';
        $('ifetch').disabled = true;
      }
    }
  }
  const siteValue = () => ($('siteLi').checked ? 'lichess' : 'chesscom');
  async function doImport() {
    const site = siteValue(), user = $('iuser').value.trim();
    $('ierr').hidden = true;
    $('ilist').innerHTML = `<p class="muted">Looking up ${esc(user)}<span class="think"><i></i><i></i><i></i></span></p>`;
    $('ifetch').disabled = true;
    try {
      const games = await fetchGames(site, user);
      changeSetting(site === 'chesscom' ? 'ccUser' : 'liUser', user);
      if (!games.length) { $('ilist').innerHTML = '<p class="muted">No standard chess games found recently.</p>'; return; }
      importList = games;
      $('ilist').innerHTML = games.map((g, k) => {
        const opp = g.side === 'w' ? g.black : g.side === 'b' ? g.white : `${g.white} vs ${g.black}`;
        const oppElo = g.side === 'w' ? g.blackElo : g.side === 'b' ? g.whiteElo : null;
        const o = g.outcome;
        return `<button type="button" class="irow" data-ig="${k}" style="animation-delay:${Math.min(k, 12) * 25}ms"><span class="res ${o || 'none'}">${o === 'win' ? 'W' : o === 'loss' ? 'L' : o === 'draw' ? '½' : '–'}</span><span><span class="t" style="display:block">${g.side ? 'vs ' : ''}${esc(opp)}${oppElo ? ` (${esc(oppElo)})` : ''}</span><span class="s">${esc([g.speed, fmtDate(g.date)].filter(Boolean).join(' · '))}</span></span><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M9 6l6 6-6 6"/></svg></button>`;
      }).join('');
    } catch (e) {
      $('ilist').innerHTML = '';
      $('ierr').textContent = e.message || String(e); $('ierr').hidden = false;
    } finally { $('ifetch').disabled = !canImport(); }
  }
  let importList = [];
  function reviewImported(k) {
    const g = importList[k];
    if (!g) return;
    pendingMeta = { side: g.side, date: g.date, site: g.site, speed: g.speed || null };
    $('pgn').value = g.pgn;
    setSrcTab('paste');
    startReview();
  }

  // Replace a card's contents only when they changed, so repeated renders never flash.
  function setHTML(el, html) { if (el._html === html) return false; el._html = html; el.innerHTML = html; return true; }

  // ---------- the end of a game ----------
  function showEnd({ result, title, text, rating = '', actions }) {
    cue(result === 'win' ? 'win' : result === 'loss' ? 'loss' : 'draw');
    const c = $('endCard');
    c.className = 'endc ' + result;
    c.innerHTML = `<div><h2>${esc(title)}</h2><p>${esc(text)}</p>${rating}<div class="col">${actions.map(([id, l], i) => `<button class="btn${i ? '' : ' primary'}" type="button" data-end="${id}">${esc(l)}</button>`).join('')}</div></div>`;
    setTimeout(() => { if ((mode === 'live' && onl.status === 'over') || (mode === 'play' && play.status === 'over')) c.hidden = false; }, still() ? 0 : 650);
  }
  $('endCard').addEventListener('pointerdown', e => e.stopPropagation());
  $('endCard').addEventListener('click', e => {
    const b = e.target.closest('[data-end]');
    if (!b && e.target !== $('endCard')) return;
    $('endCard').hidden = true;
    if (b && b.dataset.end !== 'x') { const t = $(b.dataset.end); if (t) t.click(); }
  });
  function endPlay() {
    const lv = LEVELS[play.level - 1];
    showEnd({ result: play.result, title: play.result === 'win' ? 'You won' : play.result === 'loss' ? 'Stockfish won' : 'Draw', text: `By ${play.reason}, against ${lv.name}`, actions: [['pReview', 'Review the game'], ['pAgain', 'New game'], ['x', 'Look at the board']] });
  }

  // ---------- play the engine ----------
  function renderPlayCard() {
    const box = $('playCard');
    const lv = LEVELS[play.level - 1];
    if (play.status === 'setup' || !play.line) {
      box.style.setProperty('--tone', 'var(--accent)');
      setHTML(box, `<div class="in"><h2 class="big">Play Stockfish</h2>
        <div class="lvl"><div class="lv"><b>${esc(lv.name)}</b><span>${lv.about ? 'about ' + lv.about : 'strongest'} · level ${play.level} of 8</span></div>
        <input type="range" id="lvl" min="1" max="8" step="1" value="${play.level}" style="--v:${play.level}" aria-label="Engine level"></div>
        <span class="lbl2" id="colLbl" style="margin:4px 0 0">Your pieces</span>
        <div class="seg" role="radiogroup" aria-labelledby="colLbl">
          <input type="radio" name="pcol" id="pcW" value="w"${play.pick === 'w' ? ' checked' : ''}><label for="pcW">White</label>
          <input type="radio" name="pcol" id="pcR" value="r"${play.pick === 'r' ? ' checked' : ''}><label for="pcR">Random</label>
          <input type="radio" name="pcol" id="pcB" value="b"${play.pick === 'b' ? ' checked' : ''}><label for="pcB">Black</label>
        </div>
        <button class="btn primary" type="button" id="pStart">Start game</button>
        <p class="muted">When the game ends, one tap reviews it and saves it to your library.</p></div>`);
      return;
    }
    if (play.status === 'over') {
      const t = play.result === 'win' ? 'You won' : play.result === 'loss' ? 'Stockfish won' : 'Draw';
      const cls = play.result === 'win' ? 'excellent' : play.result === 'loss' ? 'blunder' : 'forced';
      box.style.setProperty('--tone', tone(cls));
      setHTML(box, `<div class="in"><h2 class="big">${t}</h2><p>By ${esc(play.reason)}, against ${esc(lv.name)}${lv.about ? ' (about ' + lv.about + ')' : ''}. Move pieces to explore the final position, or review the whole game.</p>
        <div class="row"><button class="btn primary" type="button" id="pReview">Review this game</button><button class="btn" type="button" id="pAgain">New game</button></div></div>`);
      return;
    }
    const yourTurn = currentFen().split(' ')[1] === play.color && line.idx === line.moves.length;
    box.style.setProperty('--tone', 'var(--accent)');
    setHTML(box, `<div class="in"><h2 class="big">${play.thinking ? `Stockfish is thinking<span class="think"><i></i><i></i><i></i></span>` : yourTurn ? 'Your move' : 'Viewing an earlier move'}</h2>
      <p>${esc(lv.name)}${lv.about ? ', about ' + lv.about : ''} · you have ${play.color === 'w' ? 'White' : 'Black'}</p>
      <div class="row"><button class="btn" type="button" id="pBack"${play.thinking || !line.moves.length ? ' disabled' : ''}>Take back</button><button class="btn" type="button" id="pResign"${play.thinking ? ' disabled' : ''}>Resign</button></div></div>`);
  }
  function startGame() {
    play.color = play.pick === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : play.pick;
    play.line = { kind: 'play', startFen: START, base: null, moves: [], idx: 0 };
    play.status = 'playing'; play.result = ''; play.reason = '';
    $('endCard').hidden = true; cue('start');
    line = play.line; flipped = play.color === 'b';
    drawSquares(); renderPlayers(); refresh(null);
    window.scrollTo({ top: 0 });
    if (play.color === 'b') engineReply();
  }
  function afterPlayMove() { if (!checkEnd()) engineReply(); else refresh(null); }
  async function engineReply() {
    play.thinking = true; renderPanels();
    const l = play.line, startLen = l.moves.length;
    try {
      await liveStop();
      const eng = await getEngine();
      const lv = LEVELS[play.level - 1];
      await eng.setStrength(lv);
      const t0 = performance.now();
      const fen = lineFen(l, l.moves.length);
      const uci = await eng.bestMove(fen, lv);
      await sleep(Math.max(0, 420 - (performance.now() - t0)));
      if (uci && play.line === l && l.moves.length === startLen && play.status === 'playing') {
        const m = makeMoveObj(fen, uci.slice(0, 2), uci.slice(2, 4), uci[4]);
        if (m) {
          l.moves.push(m); l.idx = l.moves.length;
          sound(m);
          if (line === l) renderBoard({ move: m, dir: 1 });
        }
      }
    } catch (e) { toast('The engine could not move: ' + (e.message || e)); }
    play.thinking = false;
    checkEnd();
    if (line === l) { refresh(null); firePre(); }
  }
  function checkEnd() {
    const c = new Chess(START);
    for (const m of play.line.moves) c.move(m.san);
    if (!c.isGameOver()) return false;
    play.status = 'over';
    if (c.isCheckmate()) { play.result = c.turn() === play.color ? 'loss' : 'win'; play.reason = 'checkmate'; }
    else { play.result = 'draw'; play.reason = c.isStalemate() ? 'stalemate' : c.isThreefoldRepetition() ? 'repetition' : c.isInsufficientMaterial() ? 'insufficient material' : 'the 50-move rule'; }
    const last = play.line.moves[play.line.moves.length - 1];
    if (play.result === 'win' && last) setTimeout(() => burst(last.to, 'brilliant'), 300);
    endPlay();
    return true;
  }
  function takeBack() {
    if (play.thinking) return;
    const l = play.line;
    if (!l.moves.length) return;
    l.moves.pop();
    if (l.moves.length && lineFen(l, l.moves.length).split(' ')[1] !== play.color) l.moves.pop();
    l.idx = l.moves.length; play.status = 'playing'; play.result = '';
    sel = null; refresh(null);
  }
  function pgnFromLine(l, tags) {
    let body = '';
    l.moves.forEach((m, i) => {
      const num = m.fenBefore.split(' ')[5];
      if (m.color === 'w') body += `${num}. `; else if (i === 0) body += `${num}... `;
      body += m.san + ' ';
    });
    return Object.entries(tags).map(([k, v]) => `[${k} "${String(v).replace(/"/g, "'")}"]`).join('\n') + '\n\n' + body + (tags.Result || '*');
  }
  function reviewPlayed() {
    const lv = LEVELS[play.level - 1], bot = `Stockfish (${lv.name})`;
    const res = play.result === 'draw' ? '1/2-1/2' : (play.result === 'win') === (play.color === 'w') ? '1-0' : '0-1';
    const d = new Date(), date = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
    const pgn = pgnFromLine(play.line, { Event: 'Second Look game', Date: date, White: play.color === 'w' ? 'You' : bot, Black: play.color === 'b' ? 'You' : bot, Result: res });
    pendingMeta = { side: play.color, date: Date.now(), site: null, speed: 'computer' };
    $('pgn').value = pgn;
    mode = 'review'; line = null;
    openSheet(); setSrcTab('paste');
    startReview();
  }

  // ---------- play online ----------
  function startNet() {
    net = createOnline({ server: () => S.server, onEvent: onNet });
    // While a game is on, keep the clocks moving on screen.
    setInterval(() => { if (mode === 'live' && onl.status === 'playing') tickClocks(); }, 200);
    setInterval(() => { if (curView === 'online' && net.state === 'online') refreshLobby(); }, 15_000);
  }
  async function refreshLobby(all) {
    try { lob.lobby = await net.get('/api/lobby'); } catch {}
    if (all && net.me) {
      try { lob.history = await net.get('/api/games?player=' + encodeURIComponent(net.me.id)); } catch { lob.history = lob.history || []; }
      try { lob.leaders = await net.get('/api/leaderboard'); } catch { lob.leaders = lob.leaders || []; }
    }
    if (curView === 'online') renderOnline();
  }
  function onNet(t, m) {
    if (t === 'state') { if (curView === 'online') renderOnline(); if (mode === 'live') renderPanels(); return; }
    if (t === 'welcome') {
      lob.seeking = m.seeking || null;
      if (m.game) loadOnlineGame(m.game, resumeLive && curView === 'online');
      else if (onl.status === 'playing') { onl.status = 'over'; onl.reason = 'the server lost this game'; if (mode === 'live') refresh(null); }
      resumeLive = false;
      refreshLobby(true);
      if (net.has.friends) net.send({ t: 'friends' });
      if (curView === 'profile') renderMe();
      doSync();
      return;
    }
    if (t === 'friends') {
      lob.friends = m.list;
      if (m.news) { const f = m.list.find(x => x.status === 'asked'); toast(`${m.news} wants to be friends`, f ? { label: 'Accept', run: () => net.send({ t: 'friend-add', id: f.id }) } : null, 9000); }
      if (curView === 'online') renderOnline(); if (mode === 'live') renderPanels();
      return;
    }
    if (t === 'invite') return toast(`${m.from.name} invites you to play (${m.tc})`, { label: 'Play', run: () => net.send({ t: 'join', code: m.code }) }, 25_000);
    if (t === 'me') return renderOnline();
    if (t === 'seeking') { lob.seeking = m.tc; return renderOnline(); }
    if (t === 'code') { lob.code = m; return renderOnline(); }
    if (t === 'error') { toast(m.msg || 'The game server could not do that.'); if (m.msg && /code/.test(m.msg)) lob.code = null; return renderOnline(); }
    if (t === 'start') {
      lob.seeking = null; lob.code = null;
      loadOnlineGame(m.game, true);
      cue('start');
      return;
    }
    if (!onl.game || m.gid && m.gid !== onl.game) return;
    if (t === 'sync') return loadOnlineGame(m.game, false);
    if (t === 'move') {
      const l = onl.line;
      if (m.ply === l.moves.length + 1) {
        const fen = lineFen(l, l.moves.length);
        const mv = makeMoveObj(fen, m.uci.slice(0, 2), m.uci.slice(2, 4), m.uci[4]);
        if (!mv) return net.send({ t: 'sync', gid: onl.game });
        const atEnd = l.idx === l.moves.length;
        l.moves.push(mv);
        if (atEnd) l.idx = l.moves.length;
        sound(mv);
        if (line === l) { if (atEnd) renderBoard({ move: mv, dir: 1 }); }
      } else if (m.ply !== l.moves.length) return net.send({ t: 'sync', gid: onl.game });
      onl.clocks = m.clocks; onl.at = performance.now(); onl.clockOn = m.clockOn; onl.drawOffer = m.drawOffer || null; onl.firstBy = null;
      if (onl.clockOn === false) onl.firstBy = performance.now() + 30_000;
      if (line === l) { renderPanels(); moveCursor(); tickClocks(); firePre(); }
      return;
    }
    if (t === 'draw') { onl.drawOffer = m.by; if (m.by && m.by !== onl.you) toast(`${onl.names[m.by]} offers a draw`); if (mode === 'live') renderPanels(); return; }
    if (t === 'opp') { onl.oppOnline = m.online; if (mode === 'live') { renderPlayers(); renderPanels(); } return; }
    if (t === 'rematch') { onl.rematch = 'them'; if (mode === 'live') renderPanels(); else toast(`${onl.names[onl.you === 'w' ? 'b' : 'w']} wants a rematch`); return; }
    if (t === 'rematch-sent') { onl.rematch = 'me'; if (mode === 'live') renderPanels(); return; }
    if (t === 'end') {
      pre = null; preSel = null;
      onl.status = 'over'; onl.result = m.result; onl.reason = m.reason; onl.clocks = m.clocks; onl.at = performance.now(); onl.delta = m.delta;
      onl.drawOffer = null; onl.confirm = false;
      if (m.result) onl.newRatings = m.ratings;
      const won = m.result && ((m.result === '1-0') === (onl.you === 'w'));
      if (won && onl.line.moves.length) setTimeout(() => burst(onl.line.moves[onl.line.moves.length - 1].to, 'brilliant'), 300);
      if (mode === 'live') {
        refresh(null); renderPlayers();
        const d = m.delta ? m.delta[onl.you] : 0, draw = m.result === '1/2-1/2';
        if (m.result) showEnd({ result: draw ? 'draw' : won ? 'win' : 'loss', title: draw ? 'Draw' : won ? 'You won' : 'You lost', text: `By ${m.reason}`,
          rating: d || m.rated ? `<div class="er num">${m.ratings[onl.you]}<span class="${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '+' : ''}${d}</span></div>` : '',
          actions: [['oReview', 'Review the game'], ['oRematch', 'Rematch'], ['oLobby', 'New opponent']] });
      } else toast(m.result ? `Your online game ended: ${m.result}` : 'Your online game was aborted');
      setTimeout(() => refreshLobby(true), 1200);
    }
  }
  function loadOnlineGame(g, go) {
    const l = { kind: 'live', startFen: START, base: null, moves: [], idx: 0 };
    let fen = START;
    for (const u of g.moves) { const mv = makeMoveObj(fen, u.slice(0, 2), u.slice(2, 4), u[4]); if (!mv) break; l.moves.push(mv); fen = mv.fenAfter; }
    l.idx = l.moves.length;
    const same = onl.game === g.id && onl.line;
    if (same && onl.line.idx < onl.line.moves.length) l.idx = Math.min(onl.line.idx, l.moves.length);
    if (!same) $('endCard').hidden = true;
    Object.assign(onl, {
      game: g.id, line: l, status: g.status === 'playing' ? 'playing' : 'over', you: g.you || 'w', clocks: g.clocks, at: performance.now(),
      clockOn: g.clockOn, firstBy: g.clockOn ? null : performance.now() + Math.max(0, (g.firstMoveBy || 0) - Date.now()),
      inc: +(String(g.tc).split('+')[1] || 0) * 1000, tc: g.tc, result: null, reason: '', drawOffer: g.drawOffer || null,
      oppOnline: g.you === 'w' ? g.black.online : g.white.online, rematch: null, delta: null, newRatings: null, confirm: false,
      names: { w: g.white.name, b: g.black.name }, opp: g.you === 'w' ? g.black.id : g.white.id, rated: g.rated, ratings: { w: g.white.rating, b: g.black.rating },
    });
    if (go || mode === 'live') {
      sel = null;
      if (mode === 'live') { line = l; flipped = onl.you === 'b'; drawSquares(); renderPlayers(); refresh(null); showView('live'); setRoute('live'); }
      else { setMode('live'); }
    } else if (curView === 'online') renderOnline();
  }
  function sendLiveMove(m) {
    const side = m.color, now = performance.now();
    if (onl.clockOn) { onl.clocks[side] = Math.max(0, onl.clocks[side] - (now - onl.at)) + onl.inc; }
    else if (side === 'b') { onl.clockOn = true; }
    onl.at = now; onl.firstBy = onl.clockOn ? null : now + 30_000;
    if (onl.drawOffer && onl.drawOffer !== onl.you) onl.drawOffer = null;
    onl.confirm = false;
    net.send({ t: 'move', gid: onl.game, uci: m.uci, ply: onl.line.moves.length - 1 });
  }
  const fmtClock = ms => {
    ms = Math.max(0, ms);
    if (ms < 10_000) return (ms / 1000).toFixed(1);
    const t = Math.ceil(ms / 1000), h = Math.floor(t / 3600), mm = Math.floor(t / 60) % 60, ss = t % 60;
    return (h ? h + ':' + String(mm).padStart(2, '0') : mm) + ':' + String(ss).padStart(2, '0');
  };
  function clockLeft(c) {
    if (!onl.line) return 0;
    const turn = lineFen(onl.line, onl.line.moves.length).split(' ')[1];
    let v = onl.clocks[c];
    if (onl.status === 'playing' && onl.clockOn && c === turn) v -= performance.now() - onl.at;
    return v;
  }
  function tickClocks() {
    if (mode !== 'live' || !onl.line) return;
    if (onl.status === 'playing' && onl.clockOn && onl.lowFor !== onl.game && clockLeft(onl.you) < 10_000) { onl.lowFor = onl.game; cue('low'); }
    const turn = lineFen(onl.line, onl.line.moves.length).split(' ')[1];
    document.querySelectorAll('.clk[data-c]').forEach(el => {
      const c = el.dataset.c, left = clockLeft(c);
      const txt = fmtClock(left);
      if (el.textContent !== txt) el.textContent = txt;
      el.classList.toggle('run', onl.status === 'playing' && c === turn);
      el.classList.toggle('low', onl.status === 'playing' && left < 20_000);
    });
    const fm = $('firstMove');
    if (fm) { const s = onl.firstBy ? Math.max(0, Math.ceil((onl.firstBy - performance.now()) / 1000)) : 0; fm.textContent = s ? `${s}s` : ''; }
  }
  function renderLiveCard() {
    const box = $('liveCard');
    if (!onl.line) { setHTML(box, ''); return; }
    const opp = onl.names[onl.you === 'w' ? 'b' : 'w'];
    if (onl.status === 'over') {
      const r = onl.result, won = r && ((r === '1-0') === (onl.you === 'w'));
      const t = !r ? 'Game aborted' : r === '1/2-1/2' ? 'Draw' : won ? 'You won' : `${opp} won`;
      const cls = !r || r === '1/2-1/2' ? 'forced' : won ? 'excellent' : 'blunder';
      const d = onl.delta && onl.delta[onl.you];
      box.style.setProperty('--tone', tone(cls));
      setHTML(box, `<div class="in"><h2 class="big">${esc(t)}</h2>
        <p>${r ? `By ${esc(onl.reason)}.` : esc(onl.reason === 'aborted' ? 'Nobody loses rating for an aborted game.' : onl.reason)}${d ? ` Your rating ${d > 0 ? 'rises' : 'drops'} by ${Math.abs(d)} to ${onl.newRatings[onl.you]}.` : ''}</p>
        <div class="row">${r ? '<button class="btn primary" type="button" id="oReview">Review this game</button>' : ''}
          <button class="btn" type="button" id="oRematch"${onl.rematch === 'me' || !onl.oppOnline ? ' disabled' : ''}>${onl.rematch === 'them' ? 'Accept rematch' : onl.rematch === 'me' ? 'Rematch asked' : 'Rematch'}</button>
          <button class="btn" type="button" id="oLobby">New opponent</button>${net && net.has.friends && onl.opp && !(lob.friends || []).some(f => f.id === onl.opp) ? '<button class="btn" type="button" id="oFriend">Add friend</button>' : ''}</div>
        ${r ? '<p class="muted">Move the pieces to explore the final position.</p>' : ''}</div>`);
      return;
    }
    const conn = net && net.state === 'online';
    const yourTurn = lineFen(onl.line, onl.line.moves.length).split(' ')[1] === onl.you;
    const atEnd = line === onl.line && onl.line.idx === onl.line.moves.length;
    const early = onl.line.moves.length < 2;
    const title = !conn ? 'Reconnecting' : !atEnd ? 'Viewing an earlier move' : yourTurn ? 'Your move' : `${opp} to move`;
    const offerIn = onl.drawOffer && onl.drawOffer !== onl.you;
    box.style.setProperty('--tone', 'var(--accent)');
    setHTML(box, `<div class="in"><h2 class="big">${esc(title)}${!conn ? '<span class="think"><i></i><i></i><i></i></span>' : ''}</h2>
      <p>${esc(onl.tc)}${onl.rated === false ? ' · not rated' : ''} · you have ${onl.you === 'w' ? 'White' : 'Black'}${!onl.clockOn ? ` · first move <b id="firstMove" class="num"></b>` : ''}</p>
      ${!onl.oppOnline ? `<p class="warnline">${esc(opp)} lost connection. If they don't come back within 90 seconds, you win.</p>` : ''}
      ${offerIn ? `<div class="offer"><span>${esc(opp)} offers a draw</span><button class="btn sm primary" type="button" id="oAccept">Accept</button><button class="btn sm" type="button" id="oDecline">Decline</button></div>` : ''}
      <div class="row">
        ${early ? '<button class="btn" type="button" id="oAbort">Abort</button>' : `<button class="btn" type="button" id="oDraw"${onl.drawOffer === onl.you ? ' disabled' : ''}>${onl.drawOffer === onl.you ? 'Draw offered' : 'Offer a draw'}</button>
        <button class="btn${onl.confirm ? ' danger' : ''}" type="button" id="oResign">${onl.confirm ? 'Tap again to resign' : 'Resign'}</button>`}
      </div></div>`);
    tickClocks();
  }
  $('liveCard').addEventListener('click', e => {
    const id = e.target.closest('button')?.id; if (!id) return;
    const gid = onl.game;
    if (id === 'oAbort') net.send({ t: 'abort', gid });
    if (id === 'oDraw') { net.send({ t: 'draw', gid }); onl.drawOffer = onl.you; renderPanels(); }
    if (id === 'oAccept') net.send({ t: 'draw', gid });
    if (id === 'oDecline') { net.send({ t: 'decline', gid }); onl.drawOffer = null; renderPanels(); }
    if (id === 'oResign') { if (onl.confirm) net.send({ t: 'resign', gid }); else { onl.confirm = true; renderPanels(); setTimeout(() => { if (onl.confirm) { onl.confirm = false; if (mode === 'live') renderPanels(); } }, 4000); } }
    if (id === 'oFriend') { net.send({ t: 'friend-add', id: onl.opp }); toast('Friend request sent'); }
    if (id === 'oRematch') net.send({ t: 'rematch', gid });
    if (id === 'oLobby') { setRoute('online'); route('online'); }
    if (id === 'oReview') reviewOnline();
  });
  function reviewOnline() {
    const [base, inc] = onl.tc.split('+').map(Number);
    const d = new Date(), date = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
    const pgn = pgnFromLine(onl.line, { Event: 'Second Look online game', Site: 'Second Look', Date: date, White: onl.names.w, Black: onl.names.b, Result: onl.result, WhiteElo: onl.ratings.w, BlackElo: onl.ratings.b, TimeControl: `${base * 60}+${inc}`, Termination: onl.reason });
    openReviewPgn(pgn, { side: onl.you, date: Date.now(), site: 'online', speed: null });
  }
  function openReviewPgn(pgn, meta) {
    pendingMeta = meta;
    $('pgn').value = pgn;
    mode = 'review'; line = null;
    openSheet(); setSrcTab('paste');
    startReview();
  }
  $('onlineBody').addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b || !net) return;
    if (b.dataset.seek) { if (lob.seeking === b.dataset.seek) net.send({ t: 'cancel' }); else net.send({ t: 'seek', tc: b.dataset.seek }); return; }
    if (b.dataset.review) {
      const g = (lob.history || []).find(x => x.id === b.dataset.review); if (!g) return;
      return openReviewPgn(g.pgn, { side: g.white_id === net.me.id ? 'w' : 'b', date: Date.parse(g.ended_at) || Date.now(), site: 'online', speed: null });
    }
    if (b.dataset.fadd) return net.send({ t: 'friend-add', id: b.dataset.fadd });
    if (b.dataset.fdel) return net.send({ t: 'friend-del', id: b.dataset.fdel });
    if (b.dataset.finv) { net.send({ t: 'invite', id: b.dataset.finv, tc: $('oTc') ? $('oTc').value : '10+0', color: $('oCol') ? $('oCol').value : 'r' }); return toast('Invite sent'); }
    const a = b.dataset.o;
    const copy = async v => { try { await navigator.clipboard.writeText(v); toast('Copied'); } catch { toast('Select the code and copy it'); } };
    if (a === 'retry') { net.tries = 0; net.connect(); }
    if (a === 'resume') { setMode('live'); }
    if (a === 'cancel') { net.send({ t: 'cancel' }); lob.code = null; lob.seeking = null; renderOnline(); }
    if (a === 'challenge') net.send({ t: 'challenge', tc: $('oTc').value, color: $('oCol').value });
    if (a === 'join') { const c = $('oJoin').value.replace(/\D/g, ''); if (c.length !== 6) return toast('The code has 6 digits'); net.send({ t: 'join', code: c }); }
    if (a === 'copy' && lob.code) copy(lob.code.code);
    if (a === 'share' && lob.code) {
      const url = `${WEB_URL}/#/online?join=${lob.code.code}`;
      const text = `Play me at chess on Second Look (${lob.code.tc}). Open this link, or enter code ${lob.code.code} under Play Online: ${url}`;
      if (navigator.share) { try { await navigator.share({ title: 'Second Look', text, url }); return; } catch (err) { if (err && err.name === 'AbortError') return; } }
      copy(text);
    }
    if (a === 'rename') { const n = $('oNewName').value.trim(); if (n.length < 2) return toast('Pick a name of 2 to 20 letters'); net.send({ t: 'name', name: n }); $('oNewName').value = ''; }
  });
  $('onlineBody').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'oJoin') e.target.closest('.orow').querySelector('[data-o=join]').click(); });

  // ---------- practice ----------
  const SOLVED_KEY = 'secondlook.solved';
  function solvedSet() { try { return new Set(JSON.parse(localStorage.getItem(SOLVED_KEY) || '[]')); } catch { return new Set(); } }
  function markSolved(p) { try { const s = solvedSet(); s.add(p.fen + p.best); localStorage.setItem(SOLVED_KEY, JSON.stringify([...s].slice(-2000))); } catch {} }
  function buildPractice() {
    let list = [];
    for (const g of listGames()) for (const p of g.puzzles || []) {
      if (g.side && p.color !== g.side) continue;
      list.push({ ...p, game: { id: g.id, white: g.white, black: g.black } });
    }
    let demo = false;
    if (!list.length) {
      demo = true;
      for (const k of Object.keys(samples)) {
        try {
          const sm = samples[k];
          // The sample games' puzzles are worked out ahead of time and shipped in samples.json.
          if (sm.puzzles) { for (const p of sm.puzzles) list.push({ ...p, game: { white: sm.white, black: sm.black } }); continue; }
          const rev = buildReview(parseGame(sm.pgn), sm.evals, openings);
          for (const p of puzzlesFrom(rev)) list.push({ ...p, game: { white: nameOf(rev.headers, 'w'), black: nameOf(rev.headers, 'b') } });
        } catch {}
      }
    }
    const solved = solvedSet();
    const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    list = [...shuffle(list.filter(p => !solved.has(p.fen + p.best))), ...shuffle(list.filter(p => solved.has(p.fen + p.best)))];
    prac.demo = demo;
    return list;
  }
  async function loadLichess() {
    prac.state = 'loading'; prac.line = null; line = null; prac.list = null; prac.last = null;
    if (mode === 'practice') refresh(null);
    try {
      const p = await pz.nextPuzzle();
      if (prac.src !== 'li' || prac.state !== 'loading') return;
      prac.list = [p]; loadPuzzle(0);
    } catch (e) { if (prac.src !== 'li' || prac.state !== 'loading') return; prac.state = 'error'; prac.error = e.message; }
    if (mode === 'practice') refresh(null);
  }
  function startPractice() {
    if (!prac.src) prac.src = canImport() ? 'li' : 'mine';
    if (prac.src === 'li') {
      if (prac.line) { line = prac.line; return; }
      if (prac.list && prac.list[0] && prac.list[0].sol) return loadPuzzle(0);
      if (prac.state !== 'loading') loadLichess();
      return;
    }
    if (!prac.list) prac.list = buildPractice();
    if (!prac.line) loadPuzzle(0);
    else line = prac.line;
  }
  function loadPuzzle(i) {
    const p = prac.list[i];
    prac.i = i; prac.tries = 0; prac.hint = false; sel = null; prac.scored = null; prac.last = p && p.last ? p.last : null;
    if (!p) { prac.state = 'empty'; prac.line = null; line = null; return; }
    prac.line = { kind: 'prac', startFen: p.fen, base: null, moves: [], idx: 0 };
    line = prac.line; prac.state = 'solve';
    flipped = p.color === 'b';
    drawSquares(); renderPlayers();
  }
  // Lichess puzzles: several moves long, scored on the first try.
  function rate(p, ok) { if (!prac.scored) prac.scored = { ok, ...pz.score(p, ok) }; }
  function checkLichess(p, m) {
    const n = line.moves.length - 1, l = line;
    let ok = m.uci === p.sol[n];
    if (!ok) { try { ok = new Chess(m.fenAfter).isCheckmate(); } catch {} }
    if (!ok) {
      rate(p, false); prac.tries++; prac.streak = 0; cue('wrong'); shakeBoard();
      setTimeout(() => { if (prac.line !== l || l.moves.length !== n + 1) return; l.moves.length = n; l.idx = n; refresh({ move: m, dir: -1 }); }, 550);
      return renderPanels();
    }
    prac.hint = false;
    if (n + 1 >= p.sol.length || new Chess(m.fenAfter).isCheckmate()) {
      rate(p, true); prac.state = 'right'; if (prac.scored.ok) prac.streak++;
      cue('right'); setTimeout(() => burst(m.to, 'excellent'), 120);
      return refresh(null);
    }
    setTimeout(() => { if (prac.line !== l || l.moves.length !== n + 1) return; const u = p.sol[n + 1], r = makeMoveObj(m.fenAfter, u.slice(0, 2), u.slice(2, 4), u[4]); if (r) { l.moves.push(r); l.idx = n + 2; sound(r); refresh({ move: r, dir: 1 }); } }, 420);
    renderPanels();
  }
  function checkPuzzle(m) {
    const p = prac.list[prac.i];
    if (p.sol) return checkLichess(p, m);
    let ok = m.uci === p.best || (p.alt && m.uci === p.alt.uci && Math.abs(p.bestWin - p.alt.win) < 3);
    if (!ok) { try { const c = new Chess(m.fenAfter); if (c.isCheckmate()) ok = true; } catch {} }
    if (ok) {
      prac.state = 'right'; prac.streak++; cue('right');
      markSolved(p);
      setTimeout(() => burst(m.to, 'excellent'), 120);
      // the opponent's answer from the engine line, played a moment later
      const reply = p.pv[1];
      if (reply && m.uci === p.best) setTimeout(() => {
        if (prac.line !== line || line.moves.length !== 1) return;
        const r = makeMoveObj(m.fenAfter, reply.slice(0, 2), reply.slice(2, 4), reply[4]);
        if (r) { line.moves.push(r); line.idx = 2; sound(r); refresh({ move: r, dir: 1 }); }
      }, 650);
      refresh(null);
    } else {
      prac.tries++; prac.streak = 0; cue('wrong');
      shakeBoard();
      setTimeout(() => {
        if (prac.line !== line) return;
        line.moves.length = 0; line.idx = 0;
        refresh({ move: m, dir: -1 });
      }, 550);
      renderPanels();
    }
  }
  function showSolution() {
    const p = prac.list[prac.i];
    prac.streak = 0;
    if (p.sol) {
      rate(p, false); prac.state = 'shown';
      const l = line; l.idx = l.moves.length; let fen = lineFen(l);
      for (const u of p.sol.slice(l.moves.length)) { const x = makeMoveObj(fen, u.slice(0, 2), u.slice(2, 4), u[4]); if (!x) break; l.moves.push(x); fen = x.fenAfter; }
      const first = l.moves[l.idx]; if (first) { l.idx++; sound(first); }
      return refresh(first ? { move: first, dir: 1 } : null);
    }
    prac.state = 'shown';
    const m = makeMoveObj(p.fen, p.best.slice(0, 2), p.best.slice(2, 4), p.best[4]);
    line.moves.length = 0; line.idx = 0;
    if (m) { line.moves.push(m); line.idx = 1; sound(m); }
    refresh(m ? { move: m, dir: 1 } : null);
  }
  function renderPracCard() {
    const box = $('pracCard');
    const list = prac.list || [];
    const st = pz.stats(), days = pz.streakNow(st);
    const bar = `<div class="pztop"><div class="seg two" role="radiogroup" aria-label="Puzzles from"><input type="radio" name="psrc" id="psLi" value="li"${prac.src === 'li' ? ' checked' : ''}><label for="psLi">New puzzles</label><input type="radio" name="psrc" id="psMine" value="mine"${prac.src === 'mine' ? ' checked' : ''}><label for="psMine">My mistakes</label></div>
      ${prac.src === 'li' ? `<div class="pzrow"><div><b class="num">${st.r}</b><small>puzzle rating</small></div><div><b class="num">${days}</b><small>day streak</small></div><select class="text" id="pzTheme" aria-label="Theme">${pz.THEMES.map(([k, l]) => `<option value="${k}"${k === st.theme ? ' selected' : ''}>${l}</option>`).join('')}</select></div>` : ''}</div>`;
    if (prac.src === 'li') {
      const p = list[0]; let h;
      box.style.setProperty('--tone', prac.state === 'right' ? 'var(--excellent)' : 'var(--accent)');
      if (prac.state === 'loading') h = '<p class="muted">Finding a puzzle for you<span class="think"><i></i><i></i><i></i></span></p>';
      else if (prac.state === 'error' || !p) h = `<h2 class="big">No puzzle yet</h2><p>${esc(prac.error)}</p><div class="row"><button class="btn primary" type="button" id="prNext">Try again</button></div>`;
      else if (prac.state === 'solve') h = `<h2 class="big">${p.color === 'w' ? 'White' : 'Black'} to move</h2><p>${prac.tries ? 'Not that one. Look again.' : line && line.moves.length ? 'Right so far. Keep going.' : 'Find the best move.'}</p>
        <div class="row"><button class="btn" type="button" id="prHint"${prac.hint ? ' disabled' : ''}>Hint</button><button class="btn" type="button" id="prShow">Show solution</button></div>`;
      else { const s = prac.scored; h = `<div class="head">${badge(prac.state === 'right' ? 'excellent' : 'best')}<h3>${prac.state === 'right' ? (s && s.ok ? 'Solved' : 'You got there') : 'Here is the solution'}</h3></div>
        <p>${s ? `Your rating ${s.d >= 0 ? 'rises' : 'drops'} by ${Math.abs(s.d)} to <b class="num">${s.r}</b>. ` : ''}This puzzle is rated ${p.rating}.${p.themes.length ? ` Theme: ${esc([...new Set(p.themes)].slice(0, 3).join(', '))}.` : ''}</p>
        <button class="btn primary" type="button" id="prNext">Next puzzle</button><p class="muted">Step back through the moves or try your own, with the engine following.</p>`; }
      setHTML(box, `<div class="in">${bar}${h}</div>`);
      return;
    }
    if (prac.state === 'empty' || !list.length) {
      box.style.setProperty('--tone', 'var(--accent)');
      setHTML(box, `<div class="in">${bar}<h2 class="big">Puzzles from your mistakes</h2><p>Every mistake, miss and blunder from your reviewed games becomes a puzzle here: find the move you missed.</p><div class="row"><button class="btn primary" type="button" id="prImport">Import my games</button><button class="btn" type="button" id="prNew">Review a game</button></div></div>`);
      return;
    }
    const p = list[prac.i];
    const side = p.color === 'w' ? 'White' : 'Black';
    const pct = ((prac.i + (prac.state === 'solve' ? 0 : 1)) / list.length * 100).toFixed(1);
    const ctx = `From ${esc(p.game.white)} vs ${esc(p.game.black)}, move ${p.moveNo}. In the game, ${esc(p.played)} was ${p.cls === 'inaccuracy' ? 'an inaccuracy' : 'a ' + CLASSES[p.cls].name.toLowerCase()}.`;
    const top = `<div class="lbl" style="display:flex;justify-content:space-between;font-size:13px;color:var(--mute)"><span>Puzzle ${prac.i + 1} of ${list.length}${prac.demo ? ' · from famous games' : ''}</span><span>${prac.streak ? `Streak ${prac.streak}` : ''}</span></div><div class="progress"><i style="width:${pct}%"></i></div>`;
    let h = `<div class="in">${bar}${top}`;
    if (prac.state === 'solve') {
      box.style.setProperty('--tone', 'var(--accent)');
      h += `<h2 class="big">Find the best move for ${side}</h2><p>${ctx}</p>${prac.tries ? `<p class="why">Not quite. Try again${prac.tries > 1 ? ', or use a hint' : ''}.</p>` : ''}
        <div class="row"><button class="btn" type="button" id="prHint"${prac.hint ? ' disabled' : ''}>Hint</button><button class="btn" type="button" id="prShow">Show solution</button><button class="btn" type="button" id="prSkip">Skip</button></div>`;
    } else {
      const right = prac.state === 'right';
      box.style.setProperty('--tone', right ? 'var(--excellent)' : 'var(--best)');
      const sans = pvToSan(p.fen, p.pv, 6).map(s => s.san);
      h += `<div class="head">${badge(right ? 'excellent' : 'best')}<h3>${right ? 'Correct' : `The move was ${esc(sans[0] || '')}`}</h3></div>
        <p>${right ? `That is the engine's choice${prac.streak > 1 ? `, ${prac.streak} in a row` : ''}.` : 'Have another look, then try the next one.'} The line: ${esc(sans.join(' '))}.</p>
        <p class="muted">You can keep moving pieces here, with the engine following.</p>
        <button class="btn primary" type="button" id="prNext">Next puzzle</button>`;
    }
    setHTML(box, h + '</div>');
  }

  // ---------- copy and share ----------
  async function copyText(text, msgEl) {
    if (bridge && bridge.copy) { bridge.copy(text); if (msgEl) msgEl.textContent = 'Copied.'; return true; }
    try { await navigator.clipboard.writeText(text); if (msgEl) msgEl.textContent = 'Copied.'; return true; } catch { return false; }
  }
  async function copyPgn() {
    const text = annotatedPgn(R);
    if (!(await copyText(text, $('copyMsg')))) { const o = $('copyOut'); o.value = text; o.hidden = false; o.focus(); o.select(); $('copyMsg').textContent = 'Select the text below and copy it.'; }
  }
  function savePgn() { try { localStorage.setItem('secondlook.depth', depthValue()); localStorage.setItem('secondlook.pgn', $('pgn').value); } catch {} }
  function setTab(t) {
    for (const [id, name] of [['tabMoves', 'moves'], ['tabCounts', 'counts'], ['tabKeep', 'keep']]) {
      $(id).setAttribute('aria-selected', String(t === name));
      $(name).hidden = t !== name;
    }
  }

  // ---------- events ----------
  $('bStart').onclick = first;
  // Back and forward step once on press, then keep stepping while held.
  function holdRepeat(btn, d) {
    let delay = null, timer = null;
    const stop = () => { clearTimeout(delay); clearInterval(timer); delay = timer = null; };
    btn.addEventListener('pointerdown', e => {
      if (e.button !== 0 || btn.disabled) return;
      e.preventDefault();
      stop(); step(d);
      delay = setTimeout(() => { timer = setInterval(() => { if (btn.disabled) return stop(); step(d); }, 110); }, 380);
      try { btn.setPointerCapture(e.pointerId); } catch {}
    });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) btn.addEventListener(t, stop);
    btn.addEventListener('contextmenu', e => e.preventDefault());
    // A click from the keyboard (Enter or Space) still steps once; pointer clicks were handled on press.
    btn.addEventListener('click', e => { if (e.detail === 0) step(d); });
  }
  holdRepeat($('bPrev'), -1);
  holdRepeat($('bNext'), 1);
  $('bEnd').onclick = last;
  $('bPlay').onclick = togglePlay;
  $('bFlip').onclick = () => { flipped = !flipped; drawSquares(); renderPlayers(); renderBoard(null); };
  $('playCard').addEventListener('input', e => {
    if (e.target.id === 'lvl') {
      // Update only the words above the slider; redrawing the card would drop the slider mid-drag.
      play.level = +e.target.value;
      e.target.style.setProperty('--v', play.level);
      const lv = LEVELS[play.level - 1], box = $('playCard');
      box.querySelector('.lv b').textContent = lv.name;
      box.querySelector('.lv span').textContent = `${lv.about ? 'about ' + lv.about : 'strongest'} · level ${play.level} of 8`;
    }
    if (e.target.name === 'pcol') play.pick = e.target.value;
  });
  $('playCard').onclick = e => {
    if (e.target.closest('#pStart')) return startGame();
    if (e.target.closest('#pResign')) { play.status = 'over'; play.result = 'loss'; play.reason = 'resignation'; endPlay(); return refresh(null); }
    if (e.target.closest('#pBack')) return takeBack();
    if (e.target.closest('#pReview')) return reviewPlayed();
    if (e.target.closest('#pAgain')) { play.status = 'setup'; play.line = null; line = null; return refresh(null); }
  };
  $('pracCard').onclick = e => {
    if (e.target.closest('#prHint')) { prac.hint = true; const p = prac.list[prac.i]; if (p.sol) rate(p, false); renderBoard(null); return renderPracCard(); }
    if (e.target.closest('#prShow')) return showSolution();
    if (prac.src === 'li' && e.target.closest('#prNext')) return loadLichess();
    if (e.target.closest('#prSkip') || e.target.closest('#prNext')) { loadPuzzle((prac.i + 1) % prac.list.length); return refresh(null); }
    if (e.target.closest('#prImport')) return openSheet('import');
    if (e.target.closest('#prNew')) return openSheet('paste');
  };
  $('pracCard').addEventListener('change', e => {
    if (e.target.name === 'psrc') { prac.src = e.target.value; prac.list = null; prac.line = null; line = null; prac.last = null; prac.state = 'empty'; startPractice(); refresh(null); }
    if (e.target.id === 'pzTheme') { pz.setTheme(e.target.value); loadLichess(); }
  });
  $('libCard').onclick = e => {
    if (e.target.closest('#libImport') || e.target.closest('#libImport2')) return openSheet('import');
    if (e.target.closest('#libNew')) return openSheet('paste');
    const o = e.target.closest('[data-open]'); if (o) return openFromLibrary(o.dataset.open);
    const d = e.target.closest('[data-del]');
    if (d) { const g = removeGame(d.dataset.del); renderLibrary(); toast('Game removed', { label: 'Undo', run: () => { restoreGame(g); renderLibrary(); } }); return; }
    const f = e.target.closest('[data-f]');
    if (f) {
      libFilters[f.dataset.f] = f.dataset.v;
      f.parentElement.querySelectorAll('[data-f]').forEach(b => b.setAttribute('aria-checked', String(b === f)));
      renderLibRows();
    }
  };
  $('libCard').addEventListener('input', e => { if (e.target.id === 'libQ') { libFilters.q = e.target.value; renderLibRows(); } });
  $('tabPaste').onclick = () => setSrcTab('paste');
  $('tabImport').onclick = () => setSrcTab('import');
  $('closeSheet2').onclick = closeSheet;
  $('ifetch').onclick = doImport;
  $('iuser').onkeydown = e => { if (e.key === 'Enter') doImport(); };
  $('siteCc').onchange = $('siteLi').onchange = () => { $('iuser').value = (siteValue() === 'chesscom' ? S.ccUser : S.liUser) || ''; $('ilist').innerHTML = ''; $('ierr').hidden = true; };
  $('ilist').onclick = e => { const b = e.target.closest('[data-ig]'); if (b) reviewImported(+b.dataset.ig); };
  $('moves').onclick = e => { const b = e.target.closest('[data-p]'); if (b) go(+b.dataset.p); };
  $('comment').onclick = e => {
    const l = e.target.closest('[data-line]'); if (l) return startPreview(+l.dataset.line);
    const t = e.target.closest('[data-threat]');
    if (t) { const after = R.evals[cur]; const pv = after.lines && after.lines[0] ? after.lines[0].pv : [after.best]; return playPv(currentFen(), pv, +t.dataset.threat); }
    const v = e.target.closest('[data-pv]');
    if (v) { const k = +v.dataset.pv; const anim = k === preview.idx + 1 ? { move: preview.line[k], dir: 1 } : null; preview.idx = k; refresh(anim); return; }
    const ss = e.target.closest('#storyShare'); if (ss) return busyBtn(ss, 'Drawing…', sharePicture);
    const gt = e.target.closest('[data-goto]'); if (gt) return go(+gt.dataset.goto);
    if (e.target.closest('#pvBack')) return go(cur);
    if (e.target.closest('#kPrev')) return jumpKey(-1);
    if (e.target.closest('#kNext')) return jumpKey(1);
    if (e.target.closest('#toAna')) return openAnalysisAt(currentFen());
  };
  $('lineCard').onclick = e => {
    const b = e.target.closest('[data-li]'); if (b) return setLineIdx(+b.dataset.li);
    if (e.target.closest('#lnBack')) { const base = line.base; line = null; return go(base); }
    if (e.target.closest('#lnUndo')) { line.moves.length = line.idx; return setLineIdx(line.idx - 1); }
    if (e.target.closest('#lnClear')) { line.moves.length = 0; return setLineIdx(0); }
  };
  $('elines').onclick = e => {
    const b = e.target.closest('[data-epv]'); if (!b) return;
    const fen = currentFen(), c = evalCache.get(fen); if (!c) return;
    const [k, j] = b.dataset.epv.split(':').map(Number);
    if (c.lines[k]) playPv(fen, c.lines[k].pv, j);
  };
  $('eLines').onchange = e => changeSetting('lines', +e.target.value);
  $('liveToggle').onchange = e => { S = { ...S, live: e.target.checked }; saveSettings(S); if (!S.live) liveStop(); refresh(null); };
  $('gwrap').onclick = e => { if (!R) return; const r = $('gwrap').getBoundingClientRect(); go(Math.round((e.clientX - r.left) / r.width * R.moves.length)); };
  $('tabMoves').onclick = () => setTab('moves');
  $('tabCounts').onclick = () => setTab('counts');
  $('tabKeep').onclick = () => setTab('keep');
  $('newBtn').onclick = openSheet;
  $('closeSheet').onclick = closeSheet;
  $('sheet').onclick = e => { if (e.target === $('sheet') && $('progView').hidden) closeSheet(); };
  $('newBtn2').onclick = () => openSheet();
  if (canUpdate()) {
    $('aboutApp').hidden = false;
    $('verTxt').textContent = `Second Look ${appVersion() || ''}`;
    $('chkUpd').onclick = async () => {
      const b = $('chkUpd'); b.disabled = true; b.textContent = 'Checking…';
      try {
        const rel = await checkNow();
        if (rel) $('setSheet').hidden = true;
        else toast('You have the newest version');
      } catch (err) { toast(err.message || 'Could not check for updates'); }
      b.disabled = false; b.textContent = 'Check for updates';
    };
    initUpdater({ toast });
  }
  $('setSheet').onclick = e => { if (e.target === $('setSheet')) $('setSheet').hidden = true; };
  $('goBtn').onclick = startReview;
  $('stopBtn').onclick = () => { cancelled = true; if (engine) engine.stop(); };
  $('copyBtn').onclick = copyPgn;
  $('shareBtn').onclick = () => { if (bridge && bridge.share) bridge.share(annotatedPgn(R)); };
  document.querySelectorAll('input[name=depth]').forEach(r => { r.onchange = savePgn; });
  document.querySelectorAll('[data-sample]').forEach(b => { b.onclick = () => loadSample(b.dataset.sample); });
  $('file').onchange = async e => { const f = e.target.files[0]; if (f) $('pgn').value = (await f.text()).slice(0, 200000); };
  // analysis board
  $('fenLoad').onclick = () => {
    const fen = $('fen').value.trim();
    const err = positionProblem(fen.split(' ').length >= 4 ? fen : fen + ' w - - 0 1');
    if (err) { $('fenErr').textContent = err; $('fenErr').hidden = false; return; }
    $('fenErr').hidden = true;
    let full = fen; try { full = new Chess(fen).fen(); } catch {}
    anaLine = { kind: 'ana', startFen: full, base: null, moves: [], idx: 0 }; line = anaLine; saveAnalysis(); refresh(null);
  };
  $('fenCopy').onclick = async () => { const ok = await copyText(currentFen()); if (!ok) { $('fen').focus(); $('fen').select(); } };
  $('editBtn').onclick = startEditing;
  $('resetBtn').onclick = () => { anaLine = { kind: 'ana', startFen: START, base: null, moves: [], idx: 0 }; line = anaLine; saveAnalysis(); refresh(null); };
  $('palette').onclick = e => {
    if (e.target.closest('[data-flip]')) { flipped = !flipped; drawSquares(); renderPlayers(); renderBoard(null); return; }
    const b = e.target.closest('[data-pk]'); if (!b) return;
    editPick = b.dataset.pk; renderPalette();
  };
  $('edStart').onclick = () => { editFen = START; renderBoard(null); };
  $('edClear').onclick = () => { editFen = '8/8/8/8/8/8/8/8 w - - 0 1'; renderBoard(null); };
  $('edCancel').onclick = () => { editing = false; refresh(null); };
  $('edDone').onclick = finishEditing;
  addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (closeTopOverlay()) return;
      if (sel) { sel = null; return renderBoard(null); }
    }
    if (!$('sheet').hidden || $('ws').hidden || /input|textarea|select/i.test(e.target.tagName)) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
    else if (e.key === 'Home' || e.key === 'ArrowUp') { e.preventDefault(); first(); }
    else if (e.key === 'End' || e.key === 'ArrowDown') { e.preventDefault(); last(); }
    else if (e.key === 'End') last();
    else if (e.key === 'f') $('bFlip').click();
    else if (e.key === ' ') { e.preventDefault(); togglePlay(); }
    else if (e.key === 'Escape' && preview) go(cur);
  });

  $('legend').innerHTML = [...CLASS_ORDER].reverse().map(c => `<span>${badge(c)}${CLASSES[c].name}</span>`).join('');
  if (bridge && bridge.share) $('shareBtn').hidden = false;
  if (inApp) $('fileRow').hidden = true;

  // Close whatever is on top: an update sheet, a promotion choice, the import sheet, the More menu.
  function closeTopOverlay() {
    const upd = document.getElementById('updSheet');
    if (upd && !upd.hidden) { upd.hidden = true; return true; }
    if (!$('promo').hidden) { $('promo').click(); return true; }
    if (!$('sheet').hidden) { if ($('progView').hidden) closeSheet(); else $('stopBtn').click(); return true; }
    if (!$('endCard').hidden) { $('endCard').hidden = true; return true; }
    if (editing) { $('edCancel').click(); return true; }
    if (preview) { go(cur); return true; }
    return false;
  }
  // Android's back button: close what is open, leave a page opened from More or the gear,
  // and otherwise let the app go back a page.
  window.secondLookBack = () => {
    if (closeTopOverlay()) return true;
    if (SUB_VIEWS.has(curView)) { goBackInApp(); return true; }
    return false;
  };

  // A game shared to the Android app arrives here.
  window.secondLookReceive = async text => {
    await ready;
    if (mode !== 'review') setMode('review');
    openSheet();
    $('pgn').value = String(text || '').slice(0, 200000);
    startReview();
  };

  // ---------- start ----------
  const hot = window.claude?.hot;
  hot?.snapshot?.(() => ({ input: $('pgn').value, depth: depthValue(), flipped, mode, review: current ? { ...current, cur } : null }));

  async function start(data = {}) {
    drawSquares(); renderBoard(null);
    try {
      const [o, s] = await Promise.all([fetch('data/openings.json').then(r => r.json()), fetch('data/samples.json').then(r => r.json())]);
      openings = o; samples = s;
    } catch {}
    try {
      const d = localStorage.getItem('secondlook.depth'); if (d) setDepth(d);
      const p = localStorage.getItem('secondlook.pgn'); if (p) $('pgn').value = p;
    } catch {}
    await initLibrary();
    loadAnalysis();
    if (data.input) $('pgn').value = data.input;
    if (data.depth) setDepth(data.depth);
    if (data.flipped) { flipped = true; drawSquares(); }
    readyResolve();
    if (data.review) { try { show(buildFrom(data.review), data.review); } catch {} }
    else if (samples.opera) loadSample('opera', false);
    else { renderPanels(); openSheet(); }
    if (data.mode === 'analysis') setMode('analysis');
    routerReady = true;
    initRouter(route);
    if (!inApp && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === '127.0.0.1') && !/claude/.test(location.hostname)) navigator.serviceWorker.register('sw.js').catch(() => {});
    if (syncState.on) setTimeout(doSync, 2500);
    // Games reviewed by older versions get the numbers the coach insights need, one at a time.
    const old = listGames().filter(g => !g.todo && !g.ph && g.src && g.src.evals);
    (function next() { const g = old.shift(); if (!g) return; try { const src = { ...g.src, side: g.side }; saveGames([{ ...g, ...insightFields(buildFrom(src), g.side) }], { synced: true }); } catch {} setTimeout(next, 250); })();
  }
  if (hot?.ready) hot.ready(start); else start(hot?.data ?? {});
}
