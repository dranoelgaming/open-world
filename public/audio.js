// Synthetischer Sound (WebAudio): Motor, Reifen, Wind, Hufe. Startet erst nach einem Klick.
let ctx = null, master, eng, tire, wind;

function noiseBuffer() {
  const b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = b.getChannelData(0);
  let last = 0;
  for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5 + w * 0.15; }
  return b;
}
function noiseSource(filterType, freq, q = 1) {
  const src = ctx.createBufferSource(); src.buffer = noiseBuffer(); src.loop = true;
  const f = ctx.createBiquadFilter(); f.type = filterType; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain(); g.gain.value = 0;
  src.connect(f).connect(g).connect(master); src.start();
  return { f, g };
}

export function initAudio() {
  if (ctx) return;
  try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return; }
  master = ctx.createGain(); master.gain.value = 0.6; master.connect(ctx.destination);
  // Motor: zwei Oszillatoren + Tiefpass
  const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), sub = ctx.createOscillator();
  o1.type = 'sawtooth'; o2.type = 'square'; sub.type = 'sine';
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 3;
  const g = ctx.createGain(); g.gain.value = 0;
  const g2 = ctx.createGain(); g2.gain.value = 0.35;
  o1.connect(lp); o2.connect(g2).connect(lp); sub.connect(lp); lp.connect(g).connect(master);
  o1.start(); o2.start(); sub.start();
  eng = { o1, o2, sub, lp, g };
  tire = noiseSource('bandpass', 1500, 4);
  wind = noiseSource('lowpass', 500);
}

const set = (param, v, t = 0.05) => param.setTargetAtTime(v, ctx.currentTime, t);

export function updateCarAudio({ rpm, throttle, slip, speed }) {
  if (!ctx) return;
  const f = rpm / 60 * 2; // Vierzylinder: 2 Zündungen pro Umdrehung
  set(eng.o1.frequency, f); set(eng.o2.frequency, f * 0.5); set(eng.sub.frequency, f * 0.25);
  set(eng.lp.frequency, 300 + throttle * 1800 + rpm * 0.15);
  set(eng.g.gain, 0.05 + throttle * 0.11);
  set(tire.g.gain, Math.min(0.5, Math.max(0, slip - 0.25) * 0.8) * Math.min(1, Math.abs(speed) / 3));
  set(wind.g.gain, Math.min(0.35, Math.abs(speed) * Math.abs(speed) * 0.00012));
}

export function updateHorseAudio(speed) {
  if (!ctx) return;
  set(eng.g.gain, 0);
  set(tire.g.gain, 0);
  set(wind.g.gain, Math.min(0.2, speed * speed * 0.0008));
}

/** Hufschlag als kurzer, gefilterter Knack. */
export function hoof(strength = 1) {
  if (!ctx) return;
  const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
  o.type = 'triangle'; o.frequency.setValueAtTime(180 + Math.random() * 60, t); o.frequency.exponentialRampToValueAtTime(60, t + 0.08);
  f.type = 'lowpass'; f.frequency.value = 900;
  g.gain.setValueAtTime(0.18 * strength, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
  o.connect(f).connect(g).connect(master); o.start(t); o.stop(t + 0.13);
}

export function muteVehicle() { if (ctx) { set(eng.g.gain, 0); set(tire.g.gain, 0); } }
