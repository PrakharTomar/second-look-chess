// Second Look: move sounds and vibration. Sounds are synthesised as a wooden knock (a short burst of
// filtered noise over two low tones), so there are no audio files. License: GPL-3.0-or-later.
let ctx = null, noise = null;
function ready() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    noise = ctx.createBuffer(1, ctx.sampleRate * 0.12, ctx.sampleRate);
    const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx.currentTime + 0.008;
}
function env(t, peak, dur) { const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); g.connect(ctx.destination); return g; }
function knock(t, pitch = 1, vol = 1) {
  const n = ctx.createBufferSource(), f = ctx.createBiquadFilter();
  n.buffer = noise; f.type = 'bandpass'; f.frequency.value = 1500 * pitch; f.Q.value = 1.1;
  n.connect(f); f.connect(env(t, .5 * vol, .045)); n.start(t); n.stop(t + .06);
  for (const [hz, v, d] of [[210, .42, .11], [470, .16, .06]]) {
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(hz * pitch, t); o.frequency.exponentialRampToValueAtTime(hz * pitch * .8, t + d);
    o.connect(env(t, v * vol, d)); o.start(t); o.stop(t + d + .02);
  }
}
function tone(t, hz, dur, vol = .09) { const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = hz; o.connect(env(t, vol, dur)); o.start(t); o.stop(t + dur + .02); }
const PLAY = {
  move: t => knock(t),
  capture: t => { knock(t, 1.25, 1); knock(t + .045, .85, .8); },
  check: t => { knock(t); tone(t + .03, 740, .18, .07); },
  start: t => { knock(t); knock(t + .11, 1.1); },
  win: t => { [523, 659, 784].forEach((h, i) => tone(t + i * .1, h, .35)); },
  loss: t => { [392, 330].forEach((h, i) => tone(t + i * .14, h, .35, .07)); },
  draw: t => { [440, 440].forEach((h, i) => tone(t + i * .14, h, .25, .06)); },
  right: t => { [659, 880].forEach((h, i) => tone(t + i * .08, h, .22, .07)); },
  wrong: t => tone(t, 196, .2, .1),
  low: t => tone(t, 880, .07, .06),
};
export function playMove(kind) { try { (PLAY[kind] || PLAY.move)(ready()); } catch {} }
const BUZZ = { move: 8, capture: 16, check: [10, 30, 14], win: [14, 50, 14, 50, 30], loss: 40, draw: 24, right: [10, 40, 10], wrong: 45, start: 20 };
export function buzz(kind) { try { if (navigator.vibrate) navigator.vibrate(BUZZ[kind] || 8); } catch {} }
