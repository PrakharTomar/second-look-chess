// Second Look: saved reviews on this device. License: GPL-3.0-or-later.
const KEY = 'secondlook.library';
const MAX = 80;

function read() {
  try { const a = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(a) ? a : []; } catch { return []; }
}
function write(a) {
  for (let n = a.length; n > 0; n--) {
    try { localStorage.setItem(KEY, JSON.stringify(a.slice(0, n))); return true; } catch { /* full: drop the oldest */ }
  }
  return false;
}

export function gameId(pgn) {
  let h = 2166136261;
  const s = pgn.replace(/\s+/g, ' ').trim();
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return 'g' + (h >>> 0).toString(36);
}

// Keep stored engine lines short so many games fit.
export function trimEvals(evals) {
  return evals.map(e => ({ score: e.score, best: e.best, depth: e.depth, lines: (e.lines || []).slice(0, 2).map(l => ({ uci: l.uci, score: l.score, depth: l.depth, pv: l.pv.slice(0, 10) })) }));
}

export function listGames() { return read().sort((a, b) => (b.date || 0) - (a.date || 0)); }
export function getGame(id) { return read().find(g => g.id === id) || null; }
export function saveGame(entry) {
  const a = read().filter(g => g.id !== entry.id);
  a.unshift(entry);
  a.sort((x, y) => (y.date || 0) - (x.date || 0));
  return write(a.slice(0, MAX));
}
export function removeGame(id) { const a = read(); const g = a.find(x => x.id === id); write(a.filter(x => x.id !== id)); return g; }
export function restoreGame(g) { if (g) saveGame(g); }
