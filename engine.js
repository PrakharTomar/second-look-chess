// Second Look: a small UCI client for Stockfish.
// The transport is anything with post(cmd) and onLine(fn): a Web Worker in the
// browser, a child process in Node tests. License: GPL-3.0-or-later.

export class Engine {
  constructor(transport) {
    this.t = transport;
    this.waiters = [];
    this.t.onLine(line => this.handle(line));
  }

  // Runs Stockfish in a Web Worker from the page's own files.
  static browser(url) {
    const w = new Worker(url);
    let cb = () => {};
    w.onmessage = e => { const d = typeof e.data === 'string' ? e.data : String(e.data); d.split('\n').forEach(l => l && cb(l)); };
    const eng = new Engine({ post: c => w.postMessage(c), onLine: f => { cb = f; } });
    eng.worker = w;
    w.onerror = e => eng.fail(new Error(e.message || 'The engine could not start.'));
    return eng;
  }

  fail(err) { const ws = this.waiters; this.waiters = []; ws.forEach(w => w.reject(err)); this.dead = err; }

  handle(line) {
    for (const w of [...this.waiters]) {
      if (w.test(line)) { this.waiters.splice(this.waiters.indexOf(w), 1); w.resolve(line); }
    }
    if (this.onInfo) this.onInfo(line);
  }

  wait(test, ms = 60000) {
    return new Promise((resolve, reject) => {
      let timer = null;
      const w = { test, resolve: v => { clearTimeout(timer); resolve(v); }, reject: e => { clearTimeout(timer); reject(e); } };
      this.waiters.push(w);
      if (ms) timer = setTimeout(() => {
        const i = this.waiters.indexOf(w);
        if (i >= 0) { this.waiters.splice(i, 1); reject(new Error('The engine did not answer in time.')); }
      }, ms);
    });
  }

  send(c) { this.t.post(c); }

  async init({ multipv = 2, hash = 32 } = {}) {
    const ok = this.wait(l => l === 'uciok', 25000);
    this.send('uci');
    const first = await ok;
    this.name = first;
    this.send(`setoption name MultiPV value ${multipv}`);
    this.multipv = multipv;
    this.send(`setoption name Hash value ${hash}`);
    await this.ready();
  }

  async ready() {
    const r = this.wait(l => l === 'readyok', 20000);
    this.send('isready');
    await r;
  }

  async setMultiPV(n) {
    if (this.multipv === n) return;
    this.send(`setoption name MultiPV value ${n}`);
    this.multipv = n;
    await this.ready();
  }

  // Analyse one position to a fixed depth. Scores come back from White's side.
  // onLines(lines, depth) reports each improvement while the search runs.
  async analyse(fen, depth, { onLines } = {}) {
    if (this.dead) throw this.dead;
    const turn = fen.split(' ')[1];
    const lines = [];
    let reached = 0;
    this.onInfo = l => {
      if (!l.startsWith('info ') || l.includes(' bound') || !l.includes(' pv ')) return;
      const t = l.split(' ');
      const get = k => { const i = t.indexOf(k); return i >= 0 ? t[i + 1] : null; };
      const d = +get('depth'); const k = +(get('multipv') || 1);
      const si = t.indexOf('score');
      if (si < 0) return;
      const raw = +t[si + 2];
      const flip = turn === 'w' ? 1 : -1;
      const score = t[si + 1] === 'mate' ? { mate: raw * flip } : { cp: raw * flip };
      const pv = t.slice(t.indexOf('pv') + 1);
      lines[k - 1] = { uci: pv[0], pv, score, depth: d };
      if (d > reached) reached = d;
      if (this.onProgress) this.onProgress(d);
      if (onLines) onLines(lines.filter(Boolean), d, { nodes: +get('nodes') || 0, nps: +get('nps') || 0 });
    };
    const done = this.wait(l => l.startsWith('bestmove'), 600000);
    this.send(`position fen ${fen}`);
    this.send(`go depth ${depth}`);
    const bm = (await done).split(' ')[1];
    this.onInfo = null;
    const clean = lines.filter(Boolean);
    return {
      score: clean[0] ? clean[0].score : { cp: 0 },
      best: bm && bm !== '(none)' ? bm : null,
      lines: clean, depth: reached,
    };
  }

  // Playing strength for games against the engine. level: { skill, elo, depth, movetime }
  async setStrength(level) {
    if (level.elo) {
      this.send('setoption name Skill Level value 20');
      this.send('setoption name UCI_LimitStrength value true');
      this.send(`setoption name UCI_Elo value ${level.elo}`);
    } else {
      this.send('setoption name UCI_LimitStrength value false');
      this.send(`setoption name Skill Level value ${level.skill ?? 20}`);
    }
    this.limited = true;
    await this.ready();
  }
  async fullStrength() {
    if (!this.limited) return;
    this.send('setoption name UCI_LimitStrength value false');
    this.send('setoption name Skill Level value 20');
    this.limited = false;
    await this.ready();
  }
  // One move to play, at a fixed depth or think time.
  async bestMove(fen, { depth, movetime } = {}) {
    if (this.dead) throw this.dead;
    await this.setMultiPV(1);
    const done = this.wait(l => l.startsWith('bestmove'), 120000);
    this.send(`position fen ${fen}`);
    this.send(movetime ? `go movetime ${movetime}` : `go depth ${depth || 10}`);
    const bm = (await done).split(' ')[1];
    return bm && bm !== '(none)' ? bm : null;
  }

  stop() { this.send('stop'); }
  newGame() { this.send('ucinewgame'); }
  quit() { try { this.send('quit'); } catch {} if (this.worker) this.worker.terminate(); }
}

// Analyse every position of a game. onStep(i, total, depth) reports progress.
export async function analyseGame(engine, positions, depth, { terminalScore, onStep, isCancelled } = {}) {
  const evals = [];
  engine.newGame();
  await engine.ready();
  for (let i = 0; i < positions.length; i++) {
    if (isCancelled && isCancelled()) throw new Error('cancelled');
    const fen = positions[i];
    const term = terminalScore ? terminalScore(fen) : null;
    if (term) evals.push({ score: term, best: null, lines: [], depth: 0 });
    else {
      engine.onProgress = d => onStep && onStep(i, positions.length, d);
      evals.push(await engine.analyse(fen, depth));
    }
    if (onStep) onStep(i + 1, positions.length, depth);
  }
  engine.onProgress = null;
  return evals;
}
