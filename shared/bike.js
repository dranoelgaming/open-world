// Mountainbike 3D – gemeinsame Definitionen für Client und Server:
// 100 deterministische Strecken (12 Themen), Tricks und Punkte.
import { fbm } from './world.js';

export const TRACK_COUNT = 100;
export const ARENA = 300; // Kantenlänge einer Strecke in Metern
export const BIKE_MAX_SPEED = 28; // m/s, Obergrenze (auch für die Server-Plausibilitätsprüfung)

export const THEMES = [
  { key: 'hills', icon: '🌄', name: 'Hügelland' },
  { key: 'park', icon: '🏜️', name: 'Sprung-Park' },
  { key: 'bowl', icon: '🛹', name: 'Skate-Bowl' },
  { key: 'waves', icon: '🌊', name: 'Wellenbahn' },
  { key: 'downhill', icon: '⛰️', name: 'Berg-Abfahrt' },
  { key: 'spooky', icon: '🎃', name: 'Gruselnacht' },
  { key: 'circuit', icon: '🏁', name: 'Rundstrecke', race: true },
  { key: 'trail', icon: '🌲', name: 'MTB-Trail (Zeitfahren)', race: true },
  { key: 'dunes', icon: '🏜️', name: 'Wüsten-Dünen' },
  { key: 'snow', icon: '❄️', name: 'Schnee-Hügel' },
  { key: 'halfpipe', icon: '🌅', name: 'Halfpipe-Canyon' },
  { key: 'rocks', icon: '🌋', name: 'Felsen-Rücken' },
];

// Tricks, die man in der Luft per Knopf auslöst (dur = Sekunden bis der Trick "steht").
export const TRICKS = [
  { id: 'nohander', name: 'No-Hander', pts: 200, dur: 0.45 },
  { id: 'nofooter', name: 'No-Footer', pts: 200, dur: 0.45 },
  { id: 'superman', name: 'Superman', pts: 500, dur: 0.75 },
  { id: 'cancan', name: 'Can-Can', pts: 300, dur: 0.5 },
  { id: 'nacnac', name: 'Nac-Nac', pts: 350, dur: 0.55 },
  { id: 'tabletop', name: 'Tabletop', pts: 400, dur: 0.6 },
  { id: 'whip', name: 'Whip', pts: 350, dur: 0.55 },
  { id: 'tailwhip', name: 'Tailwhip', pts: 700, dur: 0.7 },
  { id: 'barspin', name: 'Barspin', pts: 400, dur: 0.45 },
  { id: 'seatgrab', name: 'Seat-Grab', pts: 250, dur: 0.5 },
  { id: 'heelclicker', name: 'Heel-Clicker', pts: 450, dur: 0.6 },
  { id: 'cliffhanger', name: 'Cliffhanger', pts: 600, dur: 0.8 },
  { id: 'lazyboy', name: 'Lazy Boy', pts: 550, dur: 0.75 },
  { id: 'indian', name: 'Indian Air', pts: 450, dur: 0.6 },
  { id: 'turndown', name: 'Turndown', pts: 450, dur: 0.55 },
  { id: 'rocksolid', name: 'Rock Solid', pts: 800, dur: 0.9 },
  { id: 'kissofdeath', name: 'Kiss of Death', pts: 700, dur: 0.85 },
  { id: 'candybar', name: 'Candybar', pts: 400, dur: 0.55 },
  { id: 'doublebar', name: 'Doppel-Barspin', pts: 750, dur: 0.8 },
  { id: 'supermanseat', name: 'Superman Seat-Grab', pts: 650, dur: 0.85 },
];

// Automatisch erkannte Tricks (Salti, Drehungen, Drift, Flugzeit).
export const AUTO_TRICKS = {
  backflip: { name: 'Backflip', pts: 1000 },
  double_backflip: { name: 'Doppel-Backflip', pts: 2500 },
  triple_backflip: { name: 'Dreifach-Backflip', pts: 5000 },
  frontflip: { name: 'Frontflip', pts: 1100 },
  double_frontflip: { name: 'Doppel-Frontflip', pts: 2800 },
  triple_frontflip: { name: 'Dreifach-Frontflip', pts: 5500 },
  spin180: { name: '180', pts: 200 },
  spin360: { name: '360', pts: 500 },
  spin540: { name: '540', pts: 800 },
  spin720: { name: '720', pts: 1200 },
  spin900: { name: '900', pts: 1800 },
  bigair: { name: 'Big Air', pts: 400 },
  drift: { name: 'Drift', pts: 300 },
  longdrift: { name: 'Langer Drift', pts: 700 },
  revert: { name: 'Fakie-Revert', pts: 150 },
};

const TRICK_PTS = Object.fromEntries([...TRICKS.map((t) => [t.id, t.pts]), ...Object.entries(AUTO_TRICKS).map(([k, v]) => [k, v.pts])]);
export const trickName = (id) => (TRICKS.find((t) => t.id === id) || AUTO_TRICKS[id] || { name: id }).name;

/** Punkte einer Combo. Gleiche Formel auf Client und Server (der Server rechnet selbst nach). */
export function comboScore(ids, airTime = 0) {
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 12) return 0;
  let sum = 0;
  for (const id of ids) { if (!(id in TRICK_PTS)) return 0; sum += TRICK_PTS[id]; }
  const air = Math.min(6, Math.max(0, Number(airTime) || 0));
  return Math.round(sum * (1 + 0.5 * (ids.length - 1)) + air * 100);
}

// ---------------------------------------------------------------------
// Strecken
// ---------------------------------------------------------------------
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Höhe eines Absprungs (kicker), einer Landung oder eines Hügels an x/z. Liefert [Höhe, Rampenanteil]. */
function featureHeight(f, x, z) {
  const dx = x - f.x, dz = z - f.z;
  if (f.type === 'mound') {
    const d = Math.hypot(dx, dz);
    if (d >= f.r) return 0;
    return f.h * smooth(1 - d / f.r);
  }
  const s = Math.sin(f.yaw), c = Math.cos(f.yaw);
  const u = dx * s + dz * c, v = dx * c - dz * s;
  const a = Math.abs(v) - f.w / 2;
  if (a > 1.5) return 0;
  const side = a <= 0 ? 1 : 1 - smooth(a / 1.5);
  let p = 0;
  if (f.type === 'kicker') {
    if (u >= 0 && u <= f.len) p = f.h * Math.pow(u / f.len, 1.7);
    else if (u > f.len && u < f.len + 0.8) p = f.h * (1 - (u - f.len) / 0.8);
  } else { // landing: steiler Aufgang, lange Abfahrt in Fahrtrichtung
    if (u >= 0 && u < 2) p = f.h * smooth(u / 2);
    else if (u >= 2 && u < 2 + f.len) p = f.h * (1 - smooth((u - 2) / f.len));
  }
  return p * side;
}

// Viertelrohr (Quarterpipe-Profil): d = Abstand vom flachen Boden in die Wand hinein
function quarter(d, R) {
  if (d <= 0) return 0;
  const dm = R * Math.sin(1.31); // max. ~75° Steigung
  if (d < dm) return R - Math.sqrt(R * R - d * d);
  return R - Math.sqrt(R * R - dm * dm);
}

function closedSpline(pts, perSeg) {
  const out = [], n = pts.length;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    for (let k = 0; k < perSeg; k++) {
      const t = k / perSeg, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  return out;
}

const cache = new Map();
/** Liefert die (zwischengespeicherte) Strecke Nr. id (0..99). */
export function getTrack(id) {
  id = clamp(Math.floor(Number(id) || 0), 0, TRACK_COUNT - 1);
  if (!cache.has(id)) cache.set(id, buildTrack(id));
  return cache.get(id);
}

function buildTrack(id) {
  const themeIdx = id % THEMES.length, theme = THEMES[themeIdx], v = Math.floor(id / THEMES.length);
  const R = rng(id * 7919 + 13);
  const ox = R() * 500, oz = R() * 500; // Rauschen-Versatz pro Strecke
  const half = ARENA / 2;
  const features = [], decor = [];
  let checkpoints = null, path = null;
  let spawn = { x: 0, z: -half + 30, yaw: 0 };
  let base;

  const noise = (x, z, scale, oct = 4) => fbm(x / scale + ox, z / scale + oz, oct);
  const addJump = (x, z, yaw, size) => { // Kicker + Landung im passenden Abstand
    const h = 1.1 + size * 1.3, len = 3.5 + size * 2.5, gap = 3 + size * 5;
    const s = Math.sin(yaw), c = Math.cos(yaw);
    features.push({ type: 'kicker', x, z, yaw, len, h, w: 4 });
    const d = len + gap;
    features.push({ type: 'landing', x: x + s * d, z: z + c * d, yaw, len: 7 + size * 4, h: h * 0.9, w: 5 });
  };
  const farFromSpawn = (x, z, d = 22) => Math.hypot(x - spawn.x, z - spawn.z) > d;
  const randomJumps = (n, sizeMax, minR = 0) => {
    for (let i = 0, tries = 0; i < n && tries < 400; tries++) {
      const x = (R() * 2 - 1) * (half - 45), z = (R() * 2 - 1) * (half - 45);
      if (!farFromSpawn(x, z) || Math.hypot(x, z) < minR) continue;
      if (features.some((f) => Math.hypot(f.x - x, f.z - z) < 28)) continue;
      addJump(x, z, R() * Math.PI * 2, 0.3 + R() * sizeMax); i++;
    }
  };
  const scatter = (type, n, test = () => true, sMin = 0.7, sMax = 1.4) => {
    for (let i = 0, tries = 0; i < n && tries < n * 8; tries++) {
      const x = (R() * 2 - 1) * (half - 8), z = (R() * 2 - 1) * (half - 8);
      if (!farFromSpawn(x, z, 14) || !test(x, z)) continue;
      if (features.some((f) => Math.hypot(f.x - x, f.z - z) < 16)) continue;
      decor.push({ type, x, z, s: sMin + R() * (sMax - sMin), r: R() * Math.PI * 2 }); i++;
    }
  };

  switch (theme.key) {
    case 'hills':
      base = (x, z) => noise(x, z, 70) * (9 + v * 2);
      randomJumps(6 + v, 0.6 + v * 0.1);
      scatter('tree', 90); scatter('rock', 25, undefined, 0.5, 1);
      break;
    case 'park': {
      base = (x, z) => noise(x, z, 90, 3) * 1.5;
      spawn = { x: 0, z: -half + 25, yaw: 0 };
      const lanes = 3 + (v > 4 ? 1 : 0), gapX = 34;
      for (let l = 0; l < lanes; l++) {
        const x = (l - (lanes - 1) / 2) * gapX;
        let z = -half + 55;
        let k = 0;
        while (z < half - 50) { const size = 0.4 + (k % 3) * 0.25 + v * 0.06; addJump(x, z, 0, size); z += 34 + size * 10; k++; }
      }
      for (let i = 0; i < 6; i++) features.push({ type: 'mound', x: (R() * 2 - 1) * 110, z: (R() * 2 - 1) * 110, r: 7, h: 1.2 + R() });
      scatter('cone', 40, (x, z) => !features.some((f) => Math.abs(f.x - x) < 6));
      break;
    }
    case 'bowl': {
      const rb = 42 + v * 2, qr = 5.5 + v * 0.3;
      base = (x, z) => {
        const r = Math.hypot(x, z * 0.85);
        return quarter(r - rb, qr) + noise(x, z, 60, 2) * 0.6;
      };
      spawn = { x: 0, z: -20, yaw: 0 };
      features.push({ type: 'mound', x: 0, z: 12, r: 10, h: 2.2 + v * 0.2 });
      features.push({ type: 'kicker', x: -22, z: -6, yaw: -Math.PI / 2, len: 4, h: 1.4, w: 4 });
      features.push({ type: 'kicker', x: 22, z: 6, yaw: Math.PI / 2, len: 4, h: 1.4, w: 4 });
      scatter('cone', 20, (x, z) => Math.hypot(x, z * 0.85) > rb + 16);
      break;
    }
    case 'waves': {
      const lam = 9 - v * 0.3, amp = 0.8 + v * 0.15;
      base = (x, z) => amp * Math.sin((z / lam) * Math.PI * 2) * (0.75 + 0.25 * Math.cos(x / 25)) + noise(x, z, 80, 2) * 2;
      spawn = { x: 0, z: -half + 25, yaw: 0 };
      randomJumps(2 + (v >> 1), 0.6);
      scatter('palm', 30);
      break;
    }
    case 'downhill': {
      const grade = 0.17 + v * 0.015;
      base = (x, z) => {
        let h = -z * grade + noise(x, z, 25, 3) * (1.5 + v * 0.3);
        if (z > half - 40) h = -(half - 40) * grade + Math.pow(z - (half - 40), 2) * 0.02;
        return h + Math.pow(Math.abs(x) / half, 2) * 25;
      };
      spawn = { x: 0, z: -half + 22, yaw: 0 };
      for (let z = -half + 60; z < half - 60; z += 28 - v) addJump((R() * 2 - 1) * 50, z, (R() - 0.5) * 0.4, 0.4 + R() * (0.4 + v * 0.08));
      scatter('pine', 110, (x) => Math.abs(x) > 18);
      break;
    }
    case 'spooky':
      base = (x, z) => noise(x, z, 55) * (8 + v * 1.5);
      randomJumps(6 + v, 0.7);
      for (let i = 0; i < 6; i++) features.push({ type: 'mound', x: (R() * 2 - 1) * 110, z: (R() * 2 - 1) * 110, r: 9, h: 2 + R() * 2 });
      scatter('pumpkin', 60, undefined, 0.6, 1.3); scatter('grave', 40); scatter('deadtree', 45);
      break;
    case 'circuit': {
      const a = 105 + v * 3, b = 62 + v * 2, pts = [];
      for (let i = 0; i < 16; i++) { const t = (i / 16) * Math.PI * 2; const w = 1 + (R() - 0.5) * 0.18 * (1 + v * 0.2); pts.push([Math.cos(t) * a * w, Math.sin(t) * b * w]); }
      path = closedSpline(pts, 12);
      base = (x, z) => noise(x, z, 80, 3) * 3;
      buildRaceExtras(path, 8, v);
      scatter('cone', 60, (x, z) => distToPath(path, x, z) > 9 && distToPath(path, x, z) < 14, 0.8, 1);
      scatter('tree', 50, (x, z) => distToPath(path, x, z) > 20);
      break;
    }
    case 'trail': {
      const pts = [], n = 9;
      for (let i = 0; i < n; i++) { const t = (i / n) * Math.PI * 2; const r = 80 + R() * 45; pts.push([Math.cos(t) * r, Math.sin(t) * r]); }
      path = closedSpline(pts, 16);
      base = (x, z) => noise(x, z, 55) * (10 + v * 1.5);
      buildRaceExtras(path, 8, v + 2);
      scatter('tree', 260, (x, z) => distToPath(path, x, z) > 6);
      scatter('rock', 30, (x, z) => distToPath(path, x, z) > 6, 0.5, 1.1);
      break;
    }
    case 'dunes':
      base = (x, z) => { const r = 1 - Math.abs(noise(x, z, 45, 4) * 2 - 1); return r * r * (10 + v * 1.6) + noise(x, z, 120, 2) * 4; };
      randomJumps(4 + v, 0.6);
      scatter('cactus', 50, undefined, 0.7, 1.3); scatter('rock', 15, undefined, 0.4, 0.9);
      break;
    case 'snow':
      base = (x, z) => noise(x, z, 65) * (12 + v * 1.5);
      randomJumps(6 + v, 0.8);
      scatter('snowpine', 120);
      break;
    case 'halfpipe': {
      const fw = 6, qr = 6 + v * 0.35;
      base = (x, z) => {
        const d = Math.abs(x + Math.sin(z / 40) * 6) - fw;
        return quarter(d, qr) + Math.max(0, Math.abs(x) - 45) * 1.6 + noise(x, z, 30, 2) * 0.5;
      };
      spawn = { x: 0, z: -half + 25, yaw: 0.35 };
      for (let z = -half + 70; z < half - 40; z += 60) features.push({ type: 'mound', x: Math.sin(z / 40) * -6, z, r: 5, h: 1 + v * 0.15 });
      scatter('rock', 40, (x) => Math.abs(x) > 26, 0.8, 2);
      break;
    }
    case 'rocks':
    default:
      base = (x, z) => { const r = 1 - Math.abs(noise(x, z, 50, 5) * 2 - 1); return Math.pow(r, 3) * (14 + v * 2) + noise(x, z, 100, 2) * 6; };
      randomJumps(5 + v, 0.8);
      scatter('rock', 70, undefined, 0.6, 2.2);
      break;
  }

  function buildRaceExtras(p, n, size) {
    const N = p.length;
    checkpoints = [];
    for (let i = 0; i < n; i++) {
      const k = Math.floor((i / n) * N), a = p[k], b = p[(k + 1) % N];
      checkpoints.push({ x: a[0], z: a[1], yaw: Math.atan2(b[0] - a[0], b[1] - a[1]) });
    }
    spawn = { x: checkpoints[0].x - Math.sin(checkpoints[0].yaw) * 8, z: checkpoints[0].z - Math.cos(checkpoints[0].yaw) * 8, yaw: checkpoints[0].yaw };
    // Sprünge auf der Strecke, jeweils mittig zwischen zwei Checkpoints
    const jumps = Math.min(n, 2 + Math.floor(size / 2));
    for (let j = 0; j < jumps; j++) {
      const k = Math.floor(((j * Math.floor(n / jumps) + 0.45) / n) * N), a = p[k], b = p[(k + 3) % N];
      const yaw = Math.atan2(b[0] - a[0], b[1] - a[1]);
      addJump(a[0], a[1], yaw, 0.3 + (size % 4) * 0.12);
    }
  }

  const fbase = base;
  const sH = fbase(spawn.x, spawn.z);
  const heightAt = (x, z) => {
    let h = fbase(x, z);
    for (const f of features) h += featureHeight(f, x, z);
    // ebener Startplatz
    const ds = Math.hypot(x - spawn.x, z - spawn.z);
    if (ds < 18) h = sH + (h - sH) * smooth((ds - 6) / 12);
    // Randwälle halten alle in der Arena
    const ex = Math.max(0, Math.abs(x) - (half - 14)), ez = Math.max(0, Math.abs(z) - (half - 14));
    return h + (ex * ex + ez * ez) * 0.1;
  };
  const rampAt = (x, z) => {
    let r = 0;
    for (const f of features) if (f.type !== 'mound') r = Math.max(r, featureHeight(f, x, z) > 0.05 ? 1 : 0);
    return r;
  };
  spawn.y = heightAt(spawn.x, spawn.z);
  for (const d of decor) d.y = heightAt(d.x, d.z);
  return {
    id, themeIdx, theme: theme.key, name: `${theme.name} ${v + 1}`, icon: theme.icon, race: !!theme.race, variant: v,
    size: ARENA, spawn, features, decor, checkpoints, path, heightAt, rampAt,
  };
}

export function distToPath(path, x, z) {
  let best = Infinity;
  for (let i = 0; i < path.length; i++) {
    const a = path[i], b = path[(i + 1) % path.length];
    const abx = b[0] - a[0], abz = b[1] - a[1];
    const t = clamp(((x - a[0]) * abx + (z - a[1]) * abz) / (abx * abx + abz * abz || 1), 0, 1);
    const d = Math.hypot(x - a[0] - abx * t, z - a[1] - abz * t);
    if (d < best) best = d;
  }
  return best;
}

/** Feste Hindernisse (Radius in Metern) für Kollisionen. */
export const SOLID = { tree: 0.5, pine: 0.45, snowpine: 0.45, deadtree: 0.35, rock: 1.1, cactus: 0.4, palm: 0.35, grave: 0.5, pumpkin: 0, cone: 0 };
