// Second Look: keeps the library the same on all your devices, through the game server. Off until you
// turn it on. Each game travels on its own; the newest change wins. License: GPL-3.0-or-later.
import { getGame, saveGames, removeGame, dirty, clean, markAll } from '../library.js';
const KEY = 'secondlook.sync';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } };
const store = v => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {} };
export const syncState = { on: !!load().on, busy: false, at: load().at || null, error: '' };
export function setSync(on) { syncState.on = on; store({ ...load(), on }); if (on) markAll(); }

let again = false;
export async function syncNow({ post, me, onChange = () => {} }) {
  if (!syncState.on || !me || !me.id || !me.token) return;
  if (syncState.busy) { again = true; return; }
  syncState.busy = true; syncState.error = '';
  try {
    let st = load();
    if (st.pid !== me.id) { st = { on: true, pid: me.id, since: null }; markAll(); }   // another player: merge this device's games in
    for (let round = 0; round < 200; round++) {
      const all = Object.entries(dirty()), part = Object.fromEntries(all.slice(0, 12));
      const changes = Object.keys(part).map(id => { const g = getGame(id); return g ? { id, data: g } : { id, deleted: true }; });
      const r = await post('/api/sync', { since: st.since, changes });
      clean(part);
      const pending = dirty(), rows = r.rows.filter(x => !pending[x.id] && !part[x.id]);
      saveGames(rows.filter(x => !x.deleted && x.data && x.data.id === x.id).map(x => x.data), { synced: true });
      rows.filter(x => x.deleted && getGame(x.id)).forEach(x => removeGame(x.id, { synced: true }));
      if (r.rows.length) st.since = r.rows[r.rows.length - 1].at;
      st.at = Date.now(); st.on = syncState.on; store(st);
      if (all.length <= 12 && !r.more) break;
    }
    syncState.at = Date.now();
  } catch (e) { syncState.error = e.message || String(e); }
  syncState.busy = false; onChange();
  if (again) { again = false; setTimeout(() => syncNow({ post, me, onChange }), 500); }
}
