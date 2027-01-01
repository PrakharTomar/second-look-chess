// Second Look: saved games on this device. They live in IndexedDB (room for thousands), with a copy in
// memory so the rest of the app can read them at once. License: GPL-3.0-or-later.
const OLD = 'secondlook.library', DIRTY = 'secondlook.dirty';
const MAX = 3000;
let db = null, games = new Map();
const watchers = new Set();
export const onLibrary = fn => { watchers.add(fn); return () => watchers.delete(fn); };
const changed = () => watchers.forEach(f => { try { f(); } catch (e) { console.error(e); } });

const open = () => new Promise((res, rej) => {
  const r = indexedDB.open('secondlook', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('games', { keyPath: 'id' });
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); r.onblocked = () => rej(new Error('blocked'));
});
const done = tx => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = tx.onabort = () => rej(tx.error); });
const oldList = () => { try { const a = JSON.parse(localStorage.getItem(OLD) || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };

// Reads everything in once at the start. Games from the old storage move over, and the old copy is
// removed only after the new one is safely written.
export async function initLibrary() {
  const old = oldList();
  try {
    db = await open();
    const all = await new Promise((res, rej) => { const r = db.transaction('games').objectStore('games').getAll(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    games = new Map(all.map(g => [g.id, g]));
    const move = old.filter(g => g && g.id && !games.has(g.id));
    if (move.length) { const tx = db.transaction('games', 'readwrite'); move.forEach(g => tx.objectStore('games').put(g)); await done(tx); move.forEach(g => games.set(g.id, g)); mark(move.map(g => g.id)); }
    if (old.length) localStorage.removeItem(OLD);
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  } catch (e) { db = null; games = new Map(old.map(g => [g.id, g])); }
  return games.size;
}
function fallback() {
  const a = listGames();
  for (let n = a.length; n > 0; n--) { try { localStorage.setItem(OLD, JSON.stringify(a.slice(0, n))); return true; } catch { /* full: drop the oldest */ } }
  if (!a.length) localStorage.removeItem(OLD);
  return !a.length;
}
function write(puts, dels = []) {
  if (!db) return fallback();
  try { const tx = db.transaction('games', 'readwrite'), s = tx.objectStore('games'); puts.forEach(g => s.put(g)); dels.forEach(id => s.delete(id)); done(tx).catch(() => fallback()); return true; } catch { return fallback(); }
}

// Games changed here since the last sync.
export function dirty() { try { return JSON.parse(localStorage.getItem(DIRTY) || '{}') || {}; } catch { return {}; } }
function mark(ids) { const d = dirty(); ids.forEach(i => { d[i] = Date.now(); }); try { localStorage.setItem(DIRTY, JSON.stringify(d)); } catch {} }
export function clean(sent) { const d = dirty(); for (const [id, t] of Object.entries(sent)) if (d[id] === t) delete d[id]; try { localStorage.setItem(DIRTY, JSON.stringify(d)); } catch {} }
export const markAll = () => mark([...games.keys()]);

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
export function listGames() { return [...games.values()].sort((a, b) => (b.date || 0) - (a.date || 0)); }
export function getGame(id) { return games.get(id) || null; }
export function saveGame(entry) { return saveGames([entry]); }
export function saveGames(list, { synced = false } = {}) {
  if (!list.length) return true;
  list.forEach(g => games.set(g.id, g));
  const extra = listGames().slice(MAX).map(g => g.id); extra.forEach(id => games.delete(id));
  const ok = write(list.filter(g => games.has(g.id)), extra);
  if (!synced) mark(list.filter(g => !g.todo).map(g => g.id));
  changed(); return ok;
}
export function removeGame(id, { synced = false } = {}) {
  const g = games.get(id); games.delete(id); write([], [id]);
  if (!synced) { mark([id]); bury(id); }
  changed(); return g;
}
export function restoreGame(g) { if (g) { unbury(g.id); saveGame(g); } }

// Games you removed, so importing does not bring them back.
const GONE = 'secondlook.removed';
export function removed() { try { return new Set(JSON.parse(localStorage.getItem(GONE) || '[]')); } catch { return new Set(); } }
const putGone = s => { try { localStorage.setItem(GONE, JSON.stringify([...s].slice(-1000))); } catch {} };
function bury(id) { const s = removed(); s.add(id); putGone(s); }
function unbury(id) { const s = removed(); if (s.delete(id)) putGone(s); }

// A backup file with every game, and reading one back. Games already here are kept as they are.
export const backup = () => JSON.stringify({ app: 'Second Look', version: 1, saved: new Date().toISOString(), games: listGames() });
export function restoreBackup(text) {
  let d; try { d = JSON.parse(text); } catch { throw new Error('That file is not a Second Look backup.'); }
  if (!d || d.app !== 'Second Look' || !Array.isArray(d.games)) throw new Error('That file is not a Second Look backup.');
  const add = d.games.filter(g => g && typeof g.id === 'string' && /^[\w-]{1,40}$/.test(g.id) && g.src && typeof g.src.pgn === 'string' && !games.has(g.id));
  saveGames(add); return add.length;
}
