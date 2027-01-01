// Second Look: hash routes, so a reload and the Android back button land where you were.
// License: GPL-3.0-or-later.
export const VIEWS = ['home', 'review', 'analysis', 'play', 'online', 'live', 'practice', 'library', 'stats', 'settings', 'profile'];
export const WORKSPACE = new Set(['review', 'analysis', 'play', 'practice', 'live']);
export const TITLES = { home: 'Second Look', review: 'Game Review', analysis: 'Analysis Board', play: 'Play Computer', online: 'Play Online', live: 'Play Online', practice: 'Puzzles', library: 'Game Library', stats: 'Statistics', settings: 'Settings', profile: 'Profile' };

export function parse(hash) {
  const v = String(hash || '').replace(/^#\/?/, '').split(/[/?]/)[0];
  return VIEWS.includes(v) ? v : 'home';
}
export function hashFor(v) { return v === 'home' ? '#/' : '#/' + v; }

// Record a view change made by the app itself (not by a link), so Back returns to it.
export function setRoute(v, replace = false) {
  const h = hashFor(v);
  if (parse(location.hash) === v && location.hash) return;
  try { history[replace ? 'replaceState' : 'pushState'](null, '', h); } catch { location.hash = h; }
}

export function initRouter(onRoute) {
  const go = () => onRoute(parse(location.hash));
  addEventListener('hashchange', go);
  addEventListener('popstate', go);
  go();
}
