// In-app updates for the Android app: look at the latest GitHub release of the
// repo the app was built for, offer it in a banner, download it, and hand it to
// Android's installer. The app checks that the file is this app, newer, and
// signed with the same key before Android is asked to install it.
// License: GPL-3.0-or-later.
import { httpGet } from './importer.js';

const KEY = 'secondlook.update';
const DAY = 864e5, OFTEN = 30 * 60e3;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const B = () => window.AndroidBridge;

export function canUpdate() {
  const b = B();
  return !!(b && b.updateRepo && b.updateStart && b.updateRepo());
}
export function appVersion() {
  const b = B();
  return b && b.appVersion ? b.appVersion() : null;
}

export function newer(a, b) {
  const pa = String(a).split('.').map(n => parseInt(n, 10) || 0), pb = String(b).split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  }
  return false;
}

function state() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } }
function saveState(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* full */ } }

// The newest release, or null when this version is the newest.
export async function checkLatest() {
  const repo = B().updateRepo();
  const r = await httpGet(`https://api.github.com/repos/${repo}/releases/latest`, 'application/vnd.github+json');
  if (r.status === 404) return null;            // nothing released yet
  if (r.status !== 200) throw new Error(r.status === 0 ? 'Could not reach GitHub. Check your internet connection.' : `GitHub answered with an error (${r.status}).`);
  const rel = JSON.parse(r.body);
  const version = String(rel.tag_name || '').replace(/^v/i, '');
  if (!/^\d+(\.\d+){0,3}$/.test(version)) return null;
  const s = state(); s.checked = Date.now(); saveState(s);
  if (!newer(version, appVersion())) return null;
  const asset = (rel.assets || []).find(a => /^SecondLook-[\d.]+\.apk$/.test(a.name || '') && typeof a.browser_download_url === 'string');
  if (!asset) return null;
  const notes = String(rel.body || '').split('\n').map(l => l.replace(/^[-*#\s]+/, '').trim()).filter(Boolean)
    .filter(l => !/^second look \d/i.test(l)).slice(0, 20);
  return { version, url: asset.browser_download_url, size: asset.size || 0, page: rel.html_url || `https://github.com/${repo}/releases`, notes };
}

// ---------- banner ----------
let ui = null, busy = false;

function el() { return document.getElementById('upd'); }
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

function show(html) {
  const box = el();
  box.innerHTML = html;
  if (box.hidden) { box.hidden = false; requestAnimationFrame(() => box.classList.add('on')); }
}
function hide() {
  const box = el();
  box.classList.remove('on');
  setTimeout(() => { if (!box.classList.contains('on')) box.hidden = true; }, 320);
}

const ICON = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>';

function offer(rel) {
  ui = rel;
  const mb = rel.size ? ` · ${(rel.size / 1048576).toFixed(0)} MB` : '';
  const tx = `<b>Version ${esc(rel.version)} is ready</b><small>${rel.notes.length ? 'See what\u2019s new' : 'Tap Update to get it'}${mb}</small>`;
  show(`${ICON}${rel.notes.length ? `<button type="button" class="tx link" data-u="notes">${tx}</button>` : `<div class="tx">${tx}</div>`}
    <button class="btn primary sm" type="button" data-u="go">Update</button><button class="x" type="button" data-u="later" aria-label="Not now">×</button>`);
}

// The full list of changes in a sheet, with the Update button.
function notesSheet(rel) {
  let sh = document.getElementById('updSheet');
  if (!sh) {
    sh = document.createElement('div'); sh.id = 'updSheet'; sh.className = 'sheet';
    sh.addEventListener('click', e => {
      if (e.target === sh || e.target.closest('[data-n=close]')) sh.hidden = true;
      if (e.target.closest('[data-n=go]')) { sh.hidden = true; download(); }
    });
    document.body.appendChild(sh);
  }
  sh.innerHTML = `<div class="pane" role="dialog" aria-modal="true" aria-labelledby="updT">
    <div class="cardhead"><h2 id="updT">What's new in ${esc(rel.version)}</h2><button class="x" type="button" data-n="close" aria-label="Close">×</button></div>
    <ul class="updnotes">${rel.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>
    <div class="acts"><button class="btn" type="button" data-n="close">Not now</button><button class="btn primary" type="button" data-n="go">Update now</button></div></div>`;
  sh.hidden = false;
}

function progress(frac) {
  const pct = frac == null ? null : Math.round(frac * 100);
  show(`${ICON}<div class="tx"><b>Downloading version ${esc(ui.version)}</b><small>${pct == null ? 'Starting…' : pct + '%'}</small><span class="progress"><i style="width:${pct == null ? 8 : Math.max(4, pct)}%"></i></span></div>`);
}

function ready(name, note) {
  ui.file = name;
  show(`${ICON}<div class="tx"><b>Ready to install</b><small class="${note ? 'wrap' : ''}">${esc(note || 'Android will ask you to confirm')}</small></div>
    <button class="btn primary sm" type="button" data-u="install">Install</button><button class="x" type="button" data-u="later" aria-label="Not now">×</button>`);
}

function failed(msg) {
  show(`${ICON}<div class="tx"><b>The update didn't download</b><small class="wrap">${esc(msg)}</small></div>
    <button class="btn sm" type="button" data-u="retry">Try again</button><button class="btn sm" type="button" data-u="page">Get it from GitHub</button><button class="x" type="button" data-u="later" aria-label="Close">×</button>`);
}

async function download() {
  if (busy || !ui) return;
  busy = true;
  progress(null);
  const id = B().updateStart(ui.url, ui.version);
  try {
    for (;;) {
      await sleep(250);
      const r = B().updateStatus(id) || '';
      const [kind, a, b] = r.split('|');
      if (kind === 'running') progress(+b > 0 ? +a / +b : (ui.size ? +a / ui.size : null));
      else if (kind === 'done') { ready(a); install(); break; }
      else if (kind === 'failed') { failed(reason(a)); break; }
    }
  } finally { busy = false; }
}

function reason(r) {
  if (!r) return 'Something went wrong.';
  if (r === 'blocked') return 'This download is not from the Second Look releases page.';
  if (/different key|different app|valid app/.test(r)) return `The file did not pass the safety check (${r}).`;
  if (/newer/.test(r)) return 'You already have this version.';
  if (/UnknownHost|ConnectException|SocketTimeout|IOException/.test(r)) return 'Check your internet connection and try again.';
  return r;
}

function install() {
  const r = B().updateInstall(ui.file);
  if (r === 'permission') ready(ui.file, 'Allow Second Look to install updates, come back, then tap Install');
  else if (r !== 'ok') failed('Android could not open the installer.');
}

export function initUpdater({ toast } = {}) {
  if (!canUpdate()) return;
  el().addEventListener('click', e => {
    const t = e.target.closest('[data-u]');
    if (!t) return;
    const what = t.dataset.u;
    if (what === 'notes') notesSheet(ui);
    else if (what === 'go' || what === 'retry') download();
    else if (what === 'install') install();
    else if (what === 'page') B().openUrl(ui.page);
    else if (what === 'later') { const s = state(); s.skipped = ui && ui.version; s.skippedAt = Date.now(); saveState(s); hide(); }
  });
  // Look each time the app opens or comes back to the front, at most every half hour.
  // A version you closed comes back after a day. The app also checks in the background
  // and sends a notification when a new version is out.
  const look = async () => {
    const s = state();
    if (busy || (s.checked && Date.now() - s.checked < OFTEN)) return;
    try {
      const rel = await checkLatest();
      if (!rel) return;
      const st = state();
      if (st.skipped === rel.version && Date.now() - (st.skippedAt || 0) < DAY) return;
      if (!ui || ui.version !== rel.version) offer(rel);
    } catch { /* offline: try again next time */ }
  };
  setTimeout(look, 2000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') look(); });
  // Opened from the "new version" notification: show what's new straight away.
  window.secondLookOpenUpdate = async () => {
    try {
      const rel = (ui && ui.version) ? ui : await checkLatest();
      if (rel) { offer(rel); if (rel.notes.length) notesSheet(rel); }
      else if (toast) toast('You have the newest version');
    } catch (e) { if (toast) toast(e.message || 'Could not check for updates'); }
  };
}

// For the button in Settings.
export async function checkNow() {
  const rel = await checkLatest();
  if (rel) offer(rel);
  return rel;
}
