// Second Look: the connection to the game server for online play.
// Keeps one WebSocket open, says hello with this device's player id, and reconnects when the line drops.
// License: GPL-3.0-or-later.

// The public website, used for links that invite a friend to a game.
export const WEB_URL = 'https://second-look-chess-05.vercel.app';
export const DEFAULT_SERVER = 'https://second-look-server-dyn1.onrender.com';
const KEY = 'secondlook.online';

export function loadIdentity() { try { return JSON.parse(localStorage.getItem(KEY) || 'null') || {}; } catch { return {}; } }
function saveIdentity(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {} }

// A code to carry this player to another device: the id and token, joined.
export const transferCode = me => me && me.id && me.token ? `${me.id}.${me.token}` : '';
export function useTransferCode(code) {
  const m = /^([0-9a-f-]{36})\.([A-Za-z0-9_-]{20,})$/i.exec(String(code || '').trim());
  if (!m) return false;
  saveIdentity({ ...loadIdentity(), id: m[1], token: m[2] });
  return true;
}

export function setIdentity(id, token) { saveIdentity({ id, token }); }
// A call to the game server as this device's player (or as nobody, when there is none yet).
export async function apiPost(base, path, data) {
  const me = loadIdentity(), headers = { 'Content-Type': 'application/json' };
  if (me.id && me.token) headers.Authorization = `Bearer ${me.id}.${me.token}`;
  let r; try { r = await fetch(base + path, { method: 'POST', headers, body: JSON.stringify(data), credentials: 'omit' }); } catch { throw new Error('The server could not be reached. Check your internet connection.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `The server answered ${r.status}.`);
  return j;
}

export function createOnline({ server, onEvent }) {
  const base = () => String(server() || DEFAULT_SERVER).trim().replace(/\/+$/, '');
  const wsUrl = () => base().replace(/^http/, 'ws') + '/ws';
  const o = { state: 'idle', me: null, has: {}, ws: null, tries: 0, wanted: false, queue: [] };
  let pingTimer = null, retryTimer = null;
  const emit = (t, d) => { try { onEvent(t, d); } catch (e) { console.error(e); } };
  const setState = s => { if (o.state !== s) { o.state = s; emit('state', s); } };

  async function wake() {
    // A free server may be asleep; the first request wakes it, which can take up to a minute.
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 75_000);
    try { const r = await fetch(base() + '/api/health', { signal: ctl.signal, cache: 'no-store', credentials: 'omit' }); return r.ok; }
    catch { return false; } finally { clearTimeout(timer); }
  }

  async function connect() {
    o.wanted = true;
    if (o.ws && (o.ws.readyState === 0 || o.ws.readyState === 1)) return;
    clearTimeout(retryTimer);
    setState(o.tries ? 'reconnecting' : 'waking');
    if (!(await wake())) { setState('offline'); return retry(); }
    if (!o.wanted) return;
    setState('connecting');
    let ws;
    try { ws = new WebSocket(wsUrl()); } catch { setState('offline'); return retry(); }
    o.ws = ws;
    ws.onopen = () => {
      const id = loadIdentity();
      ws.send(JSON.stringify({ t: 'hello', id: id.id, token: id.token, name: id.name }));
    };
    ws.onmessage = e => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'welcome') {
        o.tries = 0; o.has = m.has || {};
        const id = loadIdentity();
        saveIdentity({ ...id, id: m.me.id, token: m.token || (id.id === m.me.id ? id.token : null), name: m.me.name });
        o.me = { ...m.me, token: loadIdentity().token };
        setState('online');
        for (const q of o.queue.splice(0)) ws.send(q);
        clearInterval(pingTimer);
        pingTimer = setInterval(() => { if (ws.readyState === 1) ws.send('{"t":"ping"}'); }, 20_000);
      }
      if (m.t === 'me') { o.me = { ...o.me, ...m.me }; saveIdentity({ ...loadIdentity(), name: m.me.name }); }
      if (m.t !== 'pong') emit(m.t, m);
    };
    ws.onclose = () => {
      clearInterval(pingTimer);
      if (o.ws === ws) o.ws = null;
      if (o.wanted) { setState('reconnecting'); retry(); } else setState('idle');
    };
    ws.onerror = () => {};
  }
  function retry() {
    if (!o.wanted) return;
    o.tries++;
    clearTimeout(retryTimer);
    retryTimer = setTimeout(connect, Math.min(15_000, 1000 * 2 ** Math.min(o.tries, 4)));
  }
  function send(m) {
    const s = JSON.stringify(m);
    if (o.ws && o.ws.readyState === 1 && o.state === 'online') o.ws.send(s);
    else { o.queue.push(s); connect(); }
  }
  function disconnect() { o.wanted = false; clearTimeout(retryTimer); clearInterval(pingTimer); if (o.ws) o.ws.close(); }
  async function get(path) {
    const r = await fetch(base() + path, { cache: 'no-store', credentials: 'omit' });
    if (!r.ok) throw new Error('The game server answered ' + r.status);
    return r.json();
  }
  // Start over as a new player on this device (after a transfer code, say).
  function reset() { disconnect(); o.me = null; o.tries = 0; setTimeout(connect, 50); }

  return Object.assign(o, { connect, disconnect, send, get, reset, base });
}
