// Second Look: puzzles from the Lichess puzzle database (public domain), fetched a few at a time and kept
// for offline use, with your own puzzle rating and day streak. License: GPL-3.0-or-later.
import { Chess } from '../lib/chess.js';
import { httpGet } from '../importer.js';
const KEY = 'secondlook.puzzles';
export const THEMES = [['mix', 'All themes'], ['mateIn1', 'Mate in 1'], ['mateIn2', 'Mate in 2'], ['mateIn3', 'Mate in 3'], ['fork', 'Forks'], ['pin', 'Pins'], ['skewer', 'Skewers'],
  ['discoveredAttack', 'Discovered attacks'], ['hangingPiece', 'Hanging pieces'], ['sacrifice', 'Sacrifices'], ['deflection', 'Deflection'], ['backRankMate', 'Back-rank mates'],
  ['defensiveMove', 'Defence'], ['advantage', 'Winning an advantage'], ['opening', 'Opening'], ['middlegame', 'Middlegame'], ['endgame', 'Endgame'], ['promotion', 'Promotion']];
const NAMES = Object.fromEntries(THEMES);
const day = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
export function stats() {
  let s = {}; try { s = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch {}
  return { r: 1200, n: 0, ok: 0, best: 0, days: 0, last: '', seen: [], pool: {}, daily: null, theme: 'mix', ...s };
}
const put = s => { s.seen = s.seen.slice(-600); try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { s.pool = {}; try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {} } };
export function setTheme(t) { if (NAMES[t]) { const s = stats(); s.theme = t; put(s); } }
export const streakNow = s => (s.last === day() || s.last === day(Date.now() - 86_400_000) ? s.days : 0);

// Turns an API answer into a puzzle, or null when it does not check out on a real board.
export function convert({ game, puzzle }) {
  try {
    const c = new Chess(), ms = String(game.pgn).trim().split(/\s+/).filter(x => !/^\d+\.+$/.test(x)).slice(0, puzzle.initialPly + 1);
    let last = null; for (const san of ms) last = c.move(san);
    const fen = c.fen(), t = new Chess(fen);
    for (const u of puzzle.solution) t.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
    if (!puzzle.solution.length || puzzle.solution.length % 2 === 0) return null;
    return { kind: 'li', id: String(puzzle.id), fen, color: fen.split(' ')[1], sol: puzzle.solution, best: puzzle.solution[0], rating: +puzzle.rating || 1500, plays: +puzzle.plays || 0,
      themes: (puzzle.themes || []).filter(x => NAMES[x]).map(x => NAMES[x]), last: last ? { from: last.from, to: last.to } : null };
  } catch { return null; }
}
const level = r => (r < 1050 ? 'easiest' : r < 1350 ? 'easier' : r < 1700 ? 'normal' : r < 2050 ? 'harder' : 'hardest');
async function load(theme, r) {
  const q = `https://lichess.org/api/puzzle/batch/${theme}?nb=15&difficulty=${level(r)}`;
  let a = await httpGet(q);
  if (a.status === 200) { const l = (JSON.parse(a.body).puzzles || []).map(convert).filter(Boolean); if (l.length) return l; }
  a = await httpGet(`https://lichess.org/api/puzzle/next?angle=${theme}&difficulty=${level(r)}`);
  if (a.status === 200) { const p = convert(JSON.parse(a.body)); if (p) return [p]; }
  throw new Error(a.status === 429 ? 'Lichess asked us to slow down. Try again in a minute.' : 'New puzzles could not be loaded. Check your internet connection.');
}
let filling = null;
function fill(theme) {
  if (!filling) filling = (async () => {
    const got = await load(theme, stats().r), s = stats(), seen = new Set(s.seen), have = new Set((s.pool[theme] || []).map(p => p.id));
    s.pool[theme] = [...(s.pool[theme] || []), ...got.filter(p => !seen.has(p.id) && !have.has(p.id))].slice(0, 40);
    const ks = Object.keys(s.pool); if (ks.length > 5) for (const k of ks.filter(k => k !== theme).slice(0, ks.length - 5)) delete s.pool[k];
    put(s);
  })().finally(() => { filling = null; });
  return filling;
}
export async function nextPuzzle() {
  let s = stats(), th = s.theme;
  if (!(s.pool[th] || []).length) { await fill(th); s = stats(); th = s.theme; }
  const p = (s.pool[th] || []).shift();
  if (!p) throw new Error('No more puzzles on this theme right now. Pick another one.');
  s.seen.push(p.id); put(s);
  if (s.pool[th].length < 4) fill(th).catch(() => {});
  return p;
}
export async function dailyPuzzle() {
  const s = stats(); if (s.daily && s.daily.day === day()) return s.daily.p;
  const a = await httpGet('https://lichess.org/api/puzzle/daily'); if (a.status !== 200) return null;
  const p = convert(JSON.parse(a.body)); if (!p) return null;
  const t = stats(); t.daily = { day: day(), p, done: false }; put(t); return p;
}
export const dailyState = () => { const d = stats().daily; return d && d.day === day() ? d : null; };
// Scores one attempt (the first try counts) and moves the rating like a game against the puzzle.
export function score(p, ok) {
  const s = stats(), k = s.n < 20 ? 40 : 20, exp = 1 / (1 + 10 ** ((p.rating - s.r) / 400)), d = Math.round(k * ((ok ? 1 : 0) - exp));
  s.r = Math.max(400, s.r + d); s.n++; if (ok) s.ok++; s.best = Math.max(s.best, s.r);
  if (s.last !== day()) { s.days = s.last === day(Date.now() - 86_400_000) ? s.days + 1 : 1; s.last = day(); }
  if (s.daily && s.daily.p.id === p.id) s.daily.done = true;
  put(s); return { d, r: s.r, days: s.days };
}
