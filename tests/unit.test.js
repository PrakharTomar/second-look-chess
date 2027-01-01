// Run with: node --test tests/unit.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
const ls = new Map(); globalThis.localStorage = { getItem: k => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, String(v)), removeItem: k => ls.delete(k) };
globalThis.navigator ??= {}; globalThis.window = globalThis; globalThis.location = { protocol: 'https:', hostname: 'example.com' };
const root = new URL('../', import.meta.url);
const { parseGame, buildReview, annotatedPgn } = await import('../review.js');
const { story, phases } = await import('../app/story.js');
const { insights } = await import('../app/insights.js');
const pz = await import('../app/puzzles.js');
const lib = await import('../library.js');
const samples = JSON.parse(readFileSync(new URL('data/samples.json', root))), openings = JSON.parse(readFileSync(new URL('data/openings.json', root)));
const review = k => buildReview(parseGame(samples[k].pgn), samples[k].evals, openings);

test('the sample games review cleanly', () => {
  for (const k of Object.keys(samples)) { const r = review(k); assert.ok(r.moves.length && r.accuracy.w >= 0 && r.accuracy.b <= 100); assert.match(annotatedPgn(r), /\[White /); }
});
test('the story finds the turning point and each phase', () => {
  const r = review('century'), s = story(r, 'b');
  assert.ok(s.turn && s.turn.drop >= 12); assert.equal(r.moves[s.turn.ply - 1], s.turn.m);
  assert.ok(s.phase.b.o.n > 0 && s.phase.b.o.a <= 101); assert.equal(phases(r.moves)[0], 'o');
});
test('a Lichess puzzle is checked on a real board', () => {
  const good = { game: { pgn: 'e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6 Nxe5 Bxd1' }, puzzle: { id: 'a', rating: 1400, plays: 5, initialPly: 9, solution: ['c4f7', 'e8e7', 'c3d5'], themes: ['mateIn2', 'xyz'] } };
  const p = pz.convert(good); assert.equal(p.color, 'w'); assert.deepEqual(p.themes, ['Mate in 2']); assert.deepEqual(p.last, { from: 'g4', to: 'd1' });
  assert.equal(pz.convert({ ...good, puzzle: { ...good.puzzle, solution: ['a1a8'] } }), null);
});
test('puzzle rating moves with results and the streak counts days', () => {
  const p = { id: 'x', rating: 1200 }; const a = pz.score(p, true); assert.equal(a.d, 20); assert.equal(a.days, 1);
  const b = pz.score(p, false); assert.ok(b.d < 0); assert.equal(pz.stats().n, 2); assert.equal(pz.stats().ok, 1);
});
test('insights stay quiet with little to go on and speak up with enough', () => {
  const g = (i, e) => ({ id: 'g' + i, side: 'w', result: e ? '0-1' : '1-0', opening: 'Italian Game: X', ph: { w: { o: { a: 90, n: 10 }, m: { a: 85, n: 12 }, e: { a: 62, n: 14 } } }, top: { w: 92 }, cnt: { w: { blunder: 2 } } });
  assert.deepEqual(insights([g(1)]), []);
  const t = insights([1, 2, 3, 4, 5].map(i => g(i, i > 2))); assert.equal(t[0].id, 'phase'); assert.ok(t.some(x => x.id === 'convert')); assert.ok(t.length <= 3);
});
test('the library saves, removes, restores and backs up', () => {
  const g = { id: 'gabc', date: 5, src: { pgn: '1. e4' } }; lib.saveGame(g); assert.equal(lib.listGames().length, 1);
  const file = lib.backup(); lib.removeGame('gabc'); assert.equal(lib.listGames().length, 0); assert.ok(lib.removed().has('gabc'));
  assert.equal(lib.restoreBackup(file), 1); assert.equal(lib.restoreBackup(file), 0); assert.throws(() => lib.restoreBackup('{}'));
});
test('the offline list names every app file, and all of them exist', () => {
  const sw = readFileSync(new URL('sw.js', root), 'utf8'), list = [...sw.match(/SHELL = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
  for (const f of list) assert.ok(existsSync(new URL(f, root)), f);
  const js = [...readdirSync(root).filter(f => f.endsWith('.js') && f !== 'sw.js'), ...readdirSync(new URL('app/', root)).filter(f => f.endsWith('.js')).map(f => 'app/' + f), ...readdirSync(new URL('app/views/', root)).map(f => 'app/views/' + f), ...readdirSync(new URL('styles/', root)).map(f => 'styles/' + f)];
  for (const f of js) assert.ok(list.includes(f), 'missing from sw.js: ' + f);
});
