// Achterbahn-Simulator – Streckenbau, Fahrphysik und Bewertung.
// Wird vom Browser (/achterbahn/) und von den Tests (test/coaster.test.js) benutzt.
//
// Eine Strecke ist eine Liste von Bauteil-Namen (z. B. ['lift', 'abfahrt', 'rechts', 'looping']).
// Jedes Bauteil beginnt und endet waagerecht. Es besteht aus Abschnitten, in denen sich
// Richtung (yaw), Steigung (pitch) und Neigung (roll) gleichmäßig ändern. Daraus werden
// alle 25 cm Punkte mit Lage und Richtung berechnet, auf denen der Zug dann fährt.

export const G = 9.81;
export const STEP = 0.25; // Abstand der Streckenpunkte in Metern
export const CARS = 4;
export const CAR_GAP = 2.4; // Abstand der Wagen
export const START = { x: 0, y: 1.2, z: -40, yaw: 0 };
export const AREA = 170; // Bauplatz: -170 … +170 m
export const MIN_Y = 0.8;
export const MAX_Y = 75;
export const LIFT_V = 5; // Tempo der Kette am Lifthügel (m/s)
export const CLEARANCE = 2.8; // Mindestabstand zu anderen Schienen

const D = Math.PI / 180;
const TAU = Math.PI * 2;
const smooth = (u) => u * u * (3 - 2 * u);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// Anstieg/Abfahrt: Bogen mit Radius R bis zum Winkel a, gerades Stück, Bogen zurück.
function ramp(dir, H, a, R) {
  const b = R * (1 - Math.cos(a));
  let ls = 0;
  if (H < 2 * b) a = Math.acos(1 - H / (2 * R));
  else ls = (H - 2 * b) / Math.sin(a);
  return [{ len: R * a, pitch: dir * a }, { len: ls }, { len: R * a, pitch: -dir * a }].filter((s) => s.len > 0.01);
}
// Airtime-Hügel: hoch, flache Kuppe mit großem Radius, wieder runter (endet auf gleicher Höhe)
function hill(H, a, R1, R2) {
  const ls = Math.max(0, (H - R1 * (1 - Math.cos(a)) - R2 * (1 - Math.cos(a))) / Math.sin(a));
  return [{ len: R1 * a, pitch: a }, { len: ls }, { len: R2 * 2 * a, pitch: -2 * a }, { len: ls }, { len: R1 * a, pitch: a }].filter((s) => s.len > 0.01);
}
// Kurven mit Übergangsbogen: die Krümmung wächst langsam an und nimmt wieder ab
const curve = (dir, ang, R, bank) => [{ len: R * ang, yaw: dir * ang, bank: dir * bank, ease: 'trap' }];
const spiral = (dir) => [{ len: 4, pitch: -7 * D }, { len: TAU * 12, yaw: dir * TAU, bank: dir * 38 * D, ease: 'trap' }, { len: 4, pitch: 7 * D }];

// Verlauf des Winkels innerhalb eines Abschnitts (0 … 1)
const R_TRAP = 0.3;
const EASE = {
  // Trapez: Krümmung steigt in den ersten 30 % an und fällt in den letzten 30 % ab
  trap: [(u) => (u < R_TRAP ? (u * u) / (2 * R_TRAP) : u < 1 - R_TRAP ? R_TRAP / 2 + u - R_TRAP : 1 - R_TRAP - ((1 - u) ** 2) / (2 * R_TRAP)) / (1 - R_TRAP),
    (u) => Math.min(1, u / R_TRAP, (1 - u) / R_TRAP) / (1 - R_TRAP)],
  // Tropfen-Looping: unten weit, oben eng (wie bei echten Loopings)
  loop: [(u) => u - (0.55 * Math.sin(TAU * u)) / TAU, (u) => 1 - 0.55 * Math.cos(TAU * u)],
  lin: [(u) => u, () => 1],
};

export const PIECES = {
  station: { name: 'Station', icon: '🚉', cost: 0, hidden: true, kind: 'station', segs: [{ len: 16 }] },
  gerade: { name: 'Gerade', icon: '⬆️', cost: 0, desc: '8 m geradeaus', segs: [{ len: 8 }] },
  links: { name: 'Kurve links', icon: '↰', cost: 0, desc: '90° mit Schräglage', segs: curve(-1, 90 * D, 18, 32 * D) },
  rechts: { name: 'Kurve rechts', icon: '↱', cost: 0, desc: '90° mit Schräglage', segs: curve(1, 90 * D, 18, 32 * D) },
  lift: { name: 'Kettenlift', icon: '⛓️', cost: 0, kind: 'lift', desc: 'Kette zieht den Zug 16 m hoch', segs: ramp(1, 16, 35 * D, 12) },
  anstieg: { name: 'Anstieg', icon: '↗️', cost: 0, desc: '6 m hoch (braucht Schwung)', segs: ramp(1, 6, 20 * D, 16) },
  abfahrt: { name: 'Abfahrt', icon: '↘️', cost: 0, desc: '8 m runter', segs: ramp(-1, 8, 30 * D, 22) },
  huegel: { name: 'Airtime-Hügel', icon: '🐫', cost: 0, desc: '7 m hoch und runter – Bauchkribbeln!', segs: hill(7, 30 * D, 14, 26) },
  bremse: { name: 'Bremse', icon: '🛑', cost: 0, kind: 'brake', desc: 'bremst auf 20 km/h', segs: [{ len: 10 }] },
  linksS: { name: 'Kurve links 45°', icon: '↖️', cost: 150, desc: 'halbe Kurve', segs: curve(-1, 45 * D, 20, 22 * D) },
  rechtsS: { name: 'Kurve rechts 45°', icon: '↗', cost: 150, desc: 'halbe Kurve', segs: curve(1, 45 * D, 20, 22 * D) },
  steil: { name: 'Steilabfahrt', icon: '⏬', cost: 300, desc: '20 m fast senkrecht runter', segs: ramp(-1, 20, 62 * D, 18) },
  spiraleL: { name: 'Spirale links', icon: '🌀', cost: 400, desc: '360° nach unten (10 m)', segs: spiral(-1) },
  spiraleR: { name: 'Spirale rechts', icon: '🌀', cost: 400, desc: '360° nach unten (10 m)', segs: spiral(1) },
  looping: { name: 'Looping', icon: '➰', cost: 600, inv: 1, desc: 'Überschlag! Braucht ca. 60 km/h', segs: [{ len: 2 }, { len: TAU * 8, pitch: TAU, side: 3.2, ease: 'loop' }, { len: 2 }] },
  schraube: { name: 'Schraube', icon: '🔩', cost: 800, inv: 1, desc: 'Der Zug dreht sich einmal um sich selbst', segs: [{ len: 18, roll: TAU }] },
  booster: { name: 'Booster', icon: '⚡', cost: 1000, kind: 'boost', desc: 'schießt den Zug auf über 100 km/h', segs: [{ len: 14 }] },
  ende: { name: 'Endbremse', icon: '🏁', cost: 0, hidden: true, kind: 'final', segs: [{ len: 16 }] },
};
export const PIECE_IDS = Object.keys(PIECES).filter((k) => !PIECES[k].hidden);

// Rechnet ein Bauteil ab einem Startzustand in Punkte um.
function trace(state, id, idx) {
  const piece = PIECES[id];
  const out = [];
  let { x, y, z, yaw, pitch } = state;
  for (const seg of piece.segs) {
    const n = Math.max(1, Math.round(seg.len / STEP));
    const ds = seg.len / n;
    const y0 = yaw, p0 = pitch;
    const [E, dE] = EASE[seg.ease || 'lin'];
    const rx = Math.cos(y0), rz = -Math.sin(y0);
    let side = 0;
    for (let i = 1; i <= n; i++) {
      const u = i / n, um = (i - 0.5) / n;
      const yy = y0 + (seg.yaw || 0) * E(um), pp = p0 + (seg.pitch || 0) * E(um);
      x += Math.cos(pp) * Math.sin(yy) * ds;
      y += Math.sin(pp) * ds;
      z += Math.cos(pp) * Math.cos(yy) * ds;
      if (seg.side) { const sh = seg.side * smooth(u) - side; side += sh; x += rx * sh; z += rz * sh; }
      yaw = y0 + (seg.yaw || 0) * E(u);
      pitch = p0 + (seg.pitch || 0) * E(u);
      let roll = 0;
      if (seg.bank) roll = seg.bank * Math.min(1, dE(u) * (1 - R_TRAP));
      if (seg.roll) roll = seg.roll * smooth(u);
      out.push({ x, y, z, yaw, pitch, roll, turn: seg.bank ? (seg.yaw * dE(u)) / seg.len : 0, kind: piece.kind || '', piece: idx });
    }
  }
  return { out, state: { x, y, z, yaw: wrap(yaw), pitch: 0 } };
}

// Richtung (F), oben (U), rechts (R) und Krümmung (K) für jeden Punkt.
function addFrames(samples) {
  for (const p of samples) {
    const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw), sp = Math.sin(p.pitch), cp = Math.cos(p.pitch);
    const F = [cp * sy, sp, cp * cy];
    const U0 = [-sp * sy, cp, -sp * cy];
    const R0 = [cy, 0, -sy];
    const sr = Math.sin(p.roll), cr = Math.cos(p.roll);
    p.F = F;
    p.U = [U0[0] * cr + R0[0] * sr, U0[1] * cr + R0[1] * sr, U0[2] * cr + R0[2] * sr];
    p.R = [R0[0] * cr - U0[0] * sr, R0[1] * cr - U0[1] * sr, R0[2] * cr - U0[2] * sr];
  }
  const n = samples.length, k = 4;
  for (let i = 0; i < n; i++) {
    const a = samples[Math.max(0, i - k)], b = samples[Math.min(n - 1, i + k)];
    const len = (Math.min(n - 1, i + k) - Math.max(0, i - k)) * STEP || 1;
    samples[i].K = [(b.F[0] - a.F[0]) / len, (b.F[1] - a.F[1]) / len, (b.F[2] - a.F[2]) / len];
  }
}

function cellKey(x, y, z) { return `${Math.floor(x / 4)},${Math.floor(y / 4)},${Math.floor(z / 4)}`; }

/**
 * Baut die ganze Strecke (Station + Bauteile + Endbremse).
 * bank: Kurven passend zum Tempo neigen (braucht eine Probefahrt, für reine Prüfungen abschalten).
 * Rückgabe: { samples, length, pieces, inversions, ok, error, badPiece }
 * Ist ein Bauteil ungültig (zu tief, zu hoch, außerhalb, trifft andere Schiene),
 * wird bis dahin gebaut und error/badPiece gesetzt.
 */
export function buildTrack(ids, { bank = true } = {}) {
  const all = ['station', ...ids.filter((id) => PIECES[id] && !PIECES[id].hidden), 'ende'];
  const samples = [{ x: START.x, y: START.y, z: START.z, yaw: START.yaw, pitch: 0, roll: 0, kind: 'station', piece: 0 }];
  const grid = new Map();
  const ends = [];
  let state = { ...START, pitch: 0 };
  let error = null, badPiece = -1, inversions = 0;
  const addToGrid = (i) => {
    const p = samples[i], key = cellKey(p.x, p.y, p.z);
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(i);
  };
  addToGrid(0);
  for (let idx = 0; idx < all.length; idx++) {
    const id = all[idx];
    const { out, state: next } = trace(state, id, idx);
    const startIdx = samples.length;
    const final = id === 'ende';
    for (const p of out) {
      if (Math.abs(p.x) > AREA || Math.abs(p.z) > AREA) { error = 'Das ist außerhalb vom Bauplatz!'; break; }
      if (p.y < MIN_Y) { error = 'Zu tief – die Schiene würde in den Boden gehen. Bau vorher einen Lift oder Anstieg.'; break; }
      if (p.y > MAX_Y) { error = 'Zu hoch – höher als 75 m geht nicht.'; break; }
      if (!final) {
        const cx = Math.floor(p.x / 4), cy = Math.floor(p.y / 4), cz = Math.floor(p.z / 4);
        let hit = false;
        for (let a = -1; a <= 1 && !hit; a++) for (let b = -1; b <= 1 && !hit; b++) for (let c = -1; c <= 1 && !hit; c++) {
          const list = grid.get(`${cx + a},${cy + b},${cz + c}`);
          if (!list) continue;
          for (const j of list) {
            if (j > startIdx - 40) continue; // direkt davor liegende Schiene zählt nicht
            const q = samples[j];
            if ((q.x - p.x) ** 2 + (q.y - p.y) ** 2 + (q.z - p.z) ** 2 < CLEARANCE * CLEARANCE) { hit = true; break; }
          }
        }
        if (hit) { error = 'Da liegt schon Schiene im Weg!'; break; }
      }
    }
    if (error) {
      if (final) { error = null; } // Endbremse darf überall hin – sie fährt einfach aus
      else { badPiece = idx - 1; break; }
    }
    for (const p of out) samples.push(p);
    for (let i = startIdx; i < samples.length; i++) addToGrid(i);
    ends.push(samples.length - 1);
    inversions += PIECES[id].inv || 0;
    state = next;
  }
  addFrames(samples);
  let stationEnd = 0;
  while (stationEnd < samples.length && samples[stationEnd].piece === 0) stationEnd++;
  const track = {
    ids: ids.slice(),
    samples,
    length: (samples.length - 1) * STEP,
    stationLen: stationEnd * STEP,
    ends,
    inversions,
    maxY: samples.reduce((m, p) => Math.max(m, p.y), 0),
    end: { ...state },
    ok: !error,
    error,
    badPiece,
  };
  if (bank) autoBank(track);
  return track;
}

// Kurven so schräg legen, dass die Fahrgäste kaum zur Seite gedrückt werden
// (wie bei echten Achterbahnen). Dafür einmal probefahren und das Tempo messen.
function autoBank(track) {
  const S = track.samples;
  if (!S.some((p) => p.turn)) return;
  const speed = new Float32Array(S.length);
  const tr = newTrain();
  const mid = 1.5 * CAR_GAP;
  while (!tr.done && !tr.stuck && tr.t < 300) {
    stepTrain(tr, track, 1 / 60);
    const i = Math.round((tr.s - mid) / STEP);
    if (i >= 0 && i < S.length) speed[i] = Math.max(speed[i], Math.abs(tr.v));
  }
  for (let i = 1; i < S.length; i++) if (!speed[i]) speed[i] = speed[i - 1];
  for (const [i, p] of S.entries()) {
    if (!p.turn) continue;
    const want = Math.atan2(speed[i] * speed[i] * Math.abs(p.turn) * Math.cos(p.pitch), G);
    p.roll = Math.sign(p.turn) * Math.min(want, 80 * D);
  }
  addFrames(S);
}

/** Prüft, ob ein weiteres Bauteil passt. Gibt null oder eine Fehlermeldung zurück. */
export function checkAdd(ids, id) {
  if (!PIECES[id] || PIECES[id].hidden) return 'Unbekanntes Bauteil';
  if (ids.length >= 120) return 'Die Bahn ist lang genug (höchstens 120 Teile).';
  const t = buildTrack([...ids, id], { bank: false });
  return t.ok ? null : t.error;
}

// Punkt auf der Strecke bei Weg s (linear zwischen zwei Messpunkten).
export function pointAt(track, s) {
  const n = track.samples.length;
  const f = clamp(s / STEP, 0, n - 1);
  const i = Math.min(n - 2, Math.floor(f)), t = f - i;
  const a = track.samples[i], b = track.samples[i + 1];
  const mix = (u, v) => [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t, u[2] + (v[2] - u[2]) * t];
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t, F: mix(a.F, b.F), U: mix(a.U, b.U), R: mix(a.R, b.R), K: a.K, kind: a.kind, piece: a.piece };
}
const sampleAt = (track, s) => track.samples[clamp(Math.round(s / STEP), 0, track.samples.length - 1)];

// =====================================================================
// Zug & Physik
// =====================================================================
export function newTrain() {
  return {
    s: (CARS - 1) * CAR_GAP + 2, v: 0, a: 0, t: 0, done: false, stuck: false,
    maxS: 0, stall: 0, gv: 1, gl: 0,
    st: { maxV: 0, maxH: 0, maxG: 1, minG: 1, maxLat: 0, air: 0 },
  };
}

/**
 * Ein Physik-Schritt. cheat: { grav (Faktor), rocket (bool, Extra-Schub), noStuck }
 * Gibt Ereignisse zurück: 'lift', 'boost', 'brake', 'done', 'stuck'.
 */
export function stepTrain(tr, track, dt, cheat = {}) {
  if (tr.done || tr.stuck) return [];
  const ev = [];
  const L = track.length;
  const grav = G * (cheat.grav ?? 1);
  let slope = 0, lift = false, boost = false, brake = false, station = false, final = false;
  for (let c = 0; c < CARS; c++) {
    const p = sampleAt(track, tr.s - c * CAR_GAP);
    slope += p.F[1];
    if (p.kind === 'lift') lift = true;
    if (p.kind === 'boost') boost = true;
    if (p.kind === 'brake') brake = true;
    if (p.kind === 'station') station = true;
    if (p.kind === 'final') final = true;
  }
  slope /= CARS;
  let a = -grav * slope - Math.sign(tr.v) * (0.1 + 0.0009 * tr.v * tr.v);
  if (boost && tr.v < 32) a += 22;
  if (brake && tr.v > 5.5) a -= 12;
  if (cheat.rocket) a += 9;
  tr.v += a * dt;
  if (lift && tr.v < LIFT_V) tr.v = LIFT_V;
  if (station && tr.v >= 0 && tr.v < 3 && tr.s < track.stationLen + (CARS - 1) * CAR_GAP) tr.v = 3;
  if (final) { tr.v = Math.max(1.5, tr.v - 9 * dt); a = 0; }
  tr.a = a;
  tr.s += tr.v * dt;
  tr.t += dt;

  // Was spüren die Fahrgäste? (Mitte des Zuges)
  const m = pointAt(track, tr.s - 1.5 * CAR_GAP);
  const v2 = tr.v * tr.v;
  const f = [a * m.F[0] + v2 * m.K[0], a * m.F[1] + v2 * m.K[1] + grav, a * m.F[2] + v2 * m.K[2]];
  const gV = (f[0] * m.U[0] + f[1] * m.U[1] + f[2] * m.U[2]) / G;
  const gL = (f[0] * m.R[0] + f[1] * m.R[1] + f[2] * m.R[2]) / G;
  const k = Math.min(1, dt / 0.12);
  tr.gv += (gV - tr.gv) * k;
  tr.gl += (gL - tr.gl) * k;

  const st = tr.st;
  if (!final && tr.s > track.stationLen) {
    st.maxV = Math.max(st.maxV, Math.abs(tr.v));
    st.maxG = Math.max(st.maxG, tr.gv);
    st.minG = Math.min(st.minG, tr.gv);
    st.maxLat = Math.max(st.maxLat, Math.abs(tr.gl));
    if (tr.gv < 0.2 && Math.abs(tr.v) > 2) st.air += dt;
  }
  st.maxH = Math.max(st.maxH, sampleAt(track, tr.s).y);

  if (lift && !tr.wasLift) ev.push('lift');
  if (boost && !tr.wasBoost) ev.push('boost');
  if (brake && !tr.wasBrake) ev.push('brake');
  tr.wasLift = lift; tr.wasBoost = boost; tr.wasBrake = brake;

  if (tr.s >= L - 0.3) { tr.s = L - 0.3; tr.v = 0; tr.done = true; ev.push('done'); return ev; }
  if (tr.s - (CARS - 1) * CAR_GAP < 0.3) { tr.s = (CARS - 1) * CAR_GAP + 0.3; tr.v = 0; tr.stuck = true; ev.push('stuck'); return ev; }
  if (tr.s > tr.maxS + 0.05) { tr.maxS = tr.s; tr.stall = 0; } else tr.stall += dt;
  if (tr.stall > 6 && !cheat.noStuck) { tr.stuck = true; ev.push('stuck'); }
  return ev;
}

// =====================================================================
// Bewertung
// =====================================================================
export function rateRide(tr, track) {
  const st = tr.st;
  const kmh = st.maxV * 3.6;
  const done = tr.done;
  const inv = done ? track.inversions : 0;
  const wild = st.maxG > 5.5 || st.minG < -1.6 || st.maxLat > 2.2;
  let exc = 0.3 + kmh / 24 + Math.min(st.air, 8) * 0.45 + inv * 0.8 + Math.min(track.length / 400, 2) + st.maxH / 35;
  if (wild) exc *= 0.55;
  if (!done) exc *= 0.3;
  const inten = Math.max(0, st.maxG - 1) * 0.9 + Math.max(0, -st.minG) * 1.6 + st.maxLat * 1.5 + kmh / 60;
  const r1 = (v) => Math.round(clamp(v, 0, 10) * 10) / 10;
  const result = {
    done, wild, kmh, inv,
    maxH: st.maxH, maxG: st.maxG, minG: st.minG, maxLat: st.maxLat, air: st.air,
    length: track.length, time: tr.t,
    exc: r1(exc), inten: r1(inten), nausea: r1(inten * 0.5 + inv * 0.6),
  };
  result.guests = done ? Math.round(10 + result.exc * result.exc * 4) : 0;
  result.money = done ? Math.round(20 + result.exc * result.exc * 6) : 0;
  return result;
}

/** Ganze Fahrt ohne Grafik durchrechnen (für Tests und Vorschau). */
export function simulateRide(track, cheat = {}, dt = 1 / 120) {
  const tr = newTrain();
  while (!tr.done && !tr.stuck && tr.t < 600) stepTrain(tr, track, dt, cheat);
  return { train: tr, rating: rateRide(tr, track) };
}

// =====================================================================
// Ziele & Vorlagen
// =====================================================================
export const GOALS = [
  { id: 'first', text: 'Fahre deine erste Runde bis ins Ziel', reward: 100, ok: (r) => r.done },
  { id: 'kmh60', text: 'Schneller als 60 km/h', reward: 150, ok: (r) => r.done && r.kmh >= 60 },
  { id: 'h30', text: 'Höher als 30 m', reward: 200, ok: (r) => r.done && r.maxH >= 30 },
  { id: 'air2', text: '2 Sekunden Airtime (schweben)', reward: 250, ok: (r) => r.done && r.air >= 2 },
  { id: 'loop', text: 'Fahre durch einen Überschlag', reward: 300, ok: (r) => r.done && r.inv >= 1 },
  { id: 'exc6', text: 'Aufregung 6 oder mehr', reward: 400, ok: (r) => r.done && r.exc >= 6 },
  { id: 'kmh100', text: 'Schneller als 100 km/h', reward: 500, ok: (r) => r.done && r.kmh >= 100 },
  { id: 'len700', text: 'Strecke länger als 700 m', reward: 400, ok: (r) => r.done && r.length >= 700 },
  { id: 'inv3', text: '3 Überschläge in einer Fahrt', reward: 700, ok: (r) => r.done && r.inv >= 3 },
  { id: 'air5', text: '5 Sekunden Airtime', reward: 700, ok: (r) => r.done && r.air >= 5 },
  { id: 'exc9', text: 'Aufregung 9 oder mehr (ohne „zu heftig“)', reward: 1500, ok: (r) => r.done && !r.wild && r.exc >= 9 },
];

export const TEMPLATES = [
  { id: 'familie', name: 'Familienbahn', desc: 'Gemütlich mit Hügeln und Kurven',
    pieces: ['lift', 'rechts', 'abfahrt', 'abfahrt', 'rechts', 'huegel', 'rechts', 'gerade', 'bremse'] },
  { id: 'looping', name: 'Looping-Blitz', desc: 'Hoch, steil runter, Looping, Schraube',
    pieces: ['lift', 'lift', 'gerade', 'rechts', 'steil', 'gerade', 'looping', 'gerade', 'rechts', 'schraube', 'abfahrt', 'gerade', 'rechts', 'huegel', 'bremse'] },
  { id: 'hyper', name: 'Hyper-Coaster', desc: 'Sehr hoch und sehr schnell, viel Airtime',
    pieces: ['lift', 'lift', 'lift', 'gerade', 'links', 'steil', 'abfahrt', 'huegel', 'links', 'huegel', 'abfahrt', 'links', 'huegel', 'abfahrt', 'links', 'bremse'] },
];
