// Second Look: themes and settings. License: GPL-3.0-or-later.
import { installPieceStyles } from './pieces.js';

export const UI_THEMES = {
  midnight: { name: 'Midnight', scheme: 'dark', v: { bg: '#0d121c', glow: '#1a2640', panel: '#151d2c', panelb: '#121a28', panel2: '#1c2638', panel3: '#24304a', field: '#0e1420', line: 'rgba(160,180,220,.12)', ink: '#eef2fa', mute: '#93a0b8', accent: '#4d7cff', bar: 'rgba(13,18,28,.9)' } },
  graphite: { name: 'Graphite', scheme: 'dark', v: { bg: '#111113', glow: '#1f1f24', panel: '#1a1a1d', panelb: '#161618', panel2: '#232327', panel3: '#2e2e34', field: '#0f0f11', line: 'rgba(255,255,255,.09)', ink: '#f2f2f4', mute: '#a2a2ab', accent: '#5a8bff', bar: 'rgba(17,17,19,.9)' } },
  ocean: { name: 'Ocean', scheme: 'dark', v: { bg: '#061a1f', glow: '#0d3038', panel: '#0c252b', panelb: '#0a2026', panel2: '#123139', panel3: '#1a3e47', field: '#05161a', line: 'rgba(140,220,230,.13)', ink: '#e9f7f7', mute: '#8fb3b8', accent: '#1fb5c9', bar: 'rgba(6,26,31,.9)' } },
  daylight: { name: 'Daylight', scheme: 'light', v: { bg: '#f3f5f9', glow: '#e3e9f6', panel: '#ffffff', panelb: '#fbfcfe', panel2: '#eef1f6', panel3: '#dfe5f0', field: '#f6f8fb', line: 'rgba(20,30,60,.12)', ink: '#141a28', mute: '#5c6680', accent: '#2f5bff', bar: 'rgba(255,255,255,.92)' } },
};

export const BOARDS = {
  stone: { name: 'Stone', l: '#e9e4da', d: '#8790a6' },
  ice: { name: 'Ice', l: '#eef4fa', d: '#8fb0d0' },
  maple: { name: 'Maple', l: '#efdcb8', d: '#b98a5a' },
  marble: { name: 'Marble', l: '#f3f3f1', d: '#a7a8ae' },
  coral: { name: 'Coral', l: '#f7e7de', d: '#cf8a72' },
  dusk: { name: 'Dusk', l: '#9aa3bd', d: '#4b5470' },
};

export const DEFAULTS = {
  ui: 'midnight', board: 'stone', pieces: 'facet',
  coords: true, animate: true, sound: true, labels: true, arrow: true,
  depth: '14', lines: 3, liveDepth: 20, live: true, ccUser: '', liUser: '',
};

const KEY = 'secondlook.settings';
export function loadSettings() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch {}
  return { ...DEFAULTS, ...s };
}
export function saveSettings(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {} }

export function applySettings(s) {
  const t = UI_THEMES[s.ui] || UI_THEMES.midnight;
  const root = document.documentElement;
  for (const [k, v] of Object.entries(t.v)) root.style.setProperty('--' + k, v);
  root.style.colorScheme = t.scheme;
  document.body.style.colorScheme = t.scheme;
  root.dataset.scheme = t.scheme;
  const b = BOARDS[s.board] || BOARDS.stone;
  root.style.setProperty('--sq-l', b.l);
  root.style.setProperty('--sq-d', b.d);
  root.classList.toggle('nocoords', !s.coords);
  root.classList.toggle('still', !s.animate);
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta) meta.content = t.v.bg;
  installPieceStyles(s.pieces);
}
