// Second Look: small synthesised move sounds (no audio files). License: GPL-3.0-or-later.
let ctx = null;
function tap(t0, freq, dur, gain) {
  const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
  o.type = 'triangle'; o.frequency.setValueAtTime(freq, t0); o.frequency.exponentialRampToValueAtTime(freq * 0.55, t0 + dur);
  f.type = 'lowpass'; f.frequency.value = 2400;
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(gain, t0 + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(f); f.connect(g); g.connect(ctx.destination);
  o.start(t0); o.stop(t0 + dur + 0.02);
}
export function playMove(kind) {
  try {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    const t = ctx.currentTime + 0.01;
    if (kind === 'capture') { tap(t, 420, 0.09, 0.22); tap(t + 0.05, 300, 0.1, 0.18); }
    else if (kind === 'check') { tap(t, 620, 0.08, 0.2); tap(t + 0.07, 820, 0.12, 0.16); }
    else tap(t, 360, 0.1, 0.2);
  } catch {}
}
