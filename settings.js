// Second Look: themes and settings. License: GPL-3.0-or-later.
import { installPieceStyles } from './pieces.js';

// Appearance = a surface mode (how dark or light the app is) plus an accent colour, picked
// separately, so themes are not all shades of blue.
export const MODES = {
  black: { name: 'Black', scheme: 'dark', v: { bg: '#0a0a0b', s1: '#151517', s2: '#1f1f23', s3: '#2c2c32', border: '#29292e', t1: '#f4f4f5', t2: '#b0b0b8', t3: '#8b8b95' } },
  dark: { name: 'Dark', scheme: 'dark', v: { bg: '#0e1116', s1: '#151a21', s2: '#1c222b', s3: '#252c37', border: '#2a313c', t1: '#e8ebf0', t2: '#a3abb8', t3: '#8a92a1' } },
  slate: { name: 'Slate', scheme: 'dark', v: { bg: '#1b1e23', s1: '#22262c', s2: '#2a2f36', s3: '#343a42', border: '#363c45', t1: '#eceef1', t2: '#aab0ba', t3: '#949ba6' } },
  forest: { name: 'Forest', scheme: 'dark', v: { bg: '#0d1411', s1: '#131c18', s2: '#1a251f', s3: '#22302a', border: '#26342d', t1: '#e8f0ec', t2: '#a2b3aa', t3: '#899a91' } },
  wine: { name: 'Wine', scheme: 'dark', v: { bg: '#150f12', s1: '#1d1519', s2: '#261c21', s3: '#30242a', border: '#35282f', t1: '#f2e9ed', t2: '#b8a6ae', t3: '#9d8992' } },
  light: { name: 'Light', scheme: 'light', v: { bg: '#f5f6f8', s1: '#ffffff', s2: '#eef0f3', s3: '#e3e6eb', border: '#d9dde3', t1: '#12161c', t2: '#4c5563', t3: '#636c7b' } },
  paper: { name: 'Paper', scheme: 'light', v: { bg: '#f4efe6', s1: '#fbf8f2', s2: '#efe8dc', s3: '#e5dccc', border: '#dcd2c0', t1: '#211c15', t2: '#5c5244', t3: '#736856' } },
};
export const ACCENTS = {
  mono: { name: 'Black & white', dark: '#f2f2f2', light: '#111111', ink: '#0b0b0c', inkLight: '#ffffff' },
  blue: { name: 'Blue', dark: '#3ba6f5', light: '#1f7fd1' },
  teal: { name: 'Teal', dark: '#2ec4b6', light: '#0f8f84' },
  green: { name: 'Green', dark: '#5cc46a', light: '#2e8a3b' },
  amber: { name: 'Amber', dark: '#f0b23e', light: '#b57605', ink: '#1b1405' },
  coral: { name: 'Coral', dark: '#f27a5e', light: '#c9472b' },
  rose: { name: 'Rose', dark: '#ec6a9c', light: '#c23a70' },
  violet: { name: 'Violet', dark: '#9b87f5', light: '#6a52d9' },
};
// Older saves used one combined theme name.
// The redesign moves everyone to the new black-and-white default once; Settings can change it.
const LEGACY = { midnight: ['black', 'teal'], graphite: ['black', 'teal'], ocean: ['black', 'teal'], daylight: ['light', 'teal'] };
export const UI_THEMES = MODES;

export const BOARDS = {
  studio: { name: 'Studio', l: '#ecdcc0', d: '#a9825d' },
  ash: { name: 'Ash', l: '#e9e8e4', d: '#8c8c88' },
  green: { name: 'Green', l: '#eeeed2', d: '#6f9a55' },
  walnut: { name: 'Walnut', l: '#ecd7b4', d: '#a5774f' },
  blue: { name: 'Blue', l: '#e6edf3', d: '#7392b0' },
  stone: { name: 'Stone', l: '#e8e3d8', d: '#8a93a8' },
  sand: { name: 'Sand', l: '#f1e6cf', d: '#c9a36b' },
  marble: { name: 'Marble', l: '#f3f3f1', d: '#a7a8ae' },
  coral: { name: 'Coral', l: '#f7e7de', d: '#cf8a72' },
  purple: { name: 'Purple', l: '#ece6f3', d: '#8e78ad' },
  ice: { name: 'Ice', l: '#eef4fa', d: '#8fb0d0' },
  night: { name: 'Night', l: '#5d6474', d: '#343a47' },
  ink: { name: 'Ink', l: '#d9d9d6', d: '#3c3c3e' },
};

export const DEFAULTS = {
  mode: 'black', accent: 'teal', board: 'studio', pieces: 'studio', look: 2, haptics: true, autoImport: true, reports: true,
  coords: true, animate: true, sound: true, labels: true, arrow: true,
  depth: '14', lines: 3, liveDepth: 20, live: true, ccUser: '', liUser: '', server: '',
};

const KEY = 'secondlook.settings';
export function loadSettings() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch {}
  if (s.ui && !s.mode && LEGACY[s.ui]) { [s.mode, s.accent] = LEGACY[s.ui]; s.pieces = 'classic'; s.board = 'ash'; }
  // The studio look replaces the old default board and pieces once; anyone who picked their own keeps it.
  if (s.look !== 2) { if ((s.board || 'ash') === 'ash' && (s.pieces || 'classic') === 'classic') { s.board = 'studio'; s.pieces = 'studio'; } s.look = 2; }
  return { ...DEFAULTS, ...s };
}
export function saveSettings(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {} }

export function applySettings(s) {
  const t = MODES[s.mode] || MODES.dark;
  const a = ACCENTS[s.accent] || ACCENTS.blue;
  const root = document.documentElement;
  for (const [k, v] of Object.entries(t.v)) root.style.setProperty('--' + k, v);
  const light = t.scheme === 'light';
  root.style.setProperty('--accent', light ? a.light : a.dark);
  root.style.setProperty('--on-accent', light ? (a.inkLight || '#ffffff') : (a.ink || '#0b0b0c'));
  root.style.colorScheme = t.scheme;
  document.body.style.colorScheme = t.scheme;
  root.dataset.scheme = t.scheme;
  const b = BOARDS[s.board] || BOARDS.ash;
  root.style.setProperty('--sq-l', b.l);
  root.style.setProperty('--sq-d', b.d);
  root.classList.toggle('nocoords', !s.coords);
  root.classList.toggle('still', !s.animate);
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta) meta.content = t.v.bg;
  installPieceStyles(s.pieces);
}
