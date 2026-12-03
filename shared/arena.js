// Blitzfeld – gemeinsame Regeln für Client und Server:
// Karte (Quader), Waffen, Bewegung mit Kollision, Strahl-Treffer.
// Alles deterministisch, damit Client-Vorhersage und Server-Prüfung übereinstimmen.

export const ARENA_HALF = 32;          // Spielfeld: -32 … 32 in x und z
export const PLAYER_R = 0.35;          // halbe Breite (Kollision)
export const PLAYER_H = 1.8;           // Körperhöhe
export const EYE_H = 1.62;             // Augenhöhe über den Füßen
export const STEP_H = 0.55;            // so hohe Kanten steigt man einfach hoch
export const GRAVITY = 22;
export const JUMP_V = 7.6;             // reicht für Kisten (1,2 m)
export const WALK = 6.0;
export const SPRINT = 8.6;
export const MAX_HP = 100;
export const RESPAWN_MS = 3000;
export const SPAWN_SHIELD_MS = 1500;
export const ROOM_SIZE = 8;
export const KILL_LIMIT = 20;
export const MATCH_MS = 5 * 60 * 1000;

/** Farben der Spieler (Visier/Streifen). */
export const COLORS = ['#38e1ff', '#ff4fa3', '#ffd23f', '#7cff5b', '#ff7a2f', '#b07bff', '#ffffff', '#ff3b3b'];

/**
 * Waffen. dmg pro Kugel, rate = Schüsse pro Sekunde, spread in Radiant,
 * head = Faktor bei Kopftreffer, falloff = ab wo der Schaden abnimmt.
 */
export const WEAPONS = [
  { key: 'puls', name: 'Pulsgewehr', dmg: 14, rate: 9, mag: 30, reload: 1.6, spread: 0.012, moveSpread: 0.03, pellets: 1, range: 160, head: 1.6, auto: true, falloff: [40, 90, 0.6], kick: 0.012 },
  { key: 'streu', name: 'Streuer', dmg: 10, rate: 1.15, mag: 6, reload: 2.1, spread: 0.075, moveSpread: 0.02, pellets: 8, range: 45, head: 1.4, auto: false, falloff: [8, 30, 0.35], kick: 0.06 },
  { key: 'lang', name: 'Langlauf', dmg: 72, rate: 0.85, mag: 5, reload: 2.4, spread: 0.0015, moveSpread: 0.06, pellets: 1, range: 300, head: 2.0, auto: false, falloff: [300, 300, 1], kick: 0.08, zoom: 3.2 },
];

// ---------------------------------------------------------------- Karte
// Jeder Quader: [minX, minY, minZ, maxX, maxY, maxZ, art]
// art: 'wall' Außenmauer, 'block' Gebäude, 'plat' Plattform/Treppe, 'crate' Kiste, 'cover' Deckungsmauer, 'pillar' Säule, 'bridge' Brücke
function buildMap() {
  const B = [];
  const box = (a, b, c, d, e, f, k) => B.push([Math.min(a, d), Math.min(b, e), Math.min(c, f), Math.max(a, d), Math.max(b, e), Math.max(c, f), k]);
  const H = ARENA_HALF;
  // Außenmauern
  box(-H - 1, 0, -H - 1, H + 1, 7, -H, 'wall');
  box(-H - 1, 0, H, H + 1, 7, H + 1, 'wall');
  box(-H - 1, 0, -H, -H, 7, H, 'wall');
  box(H, 0, -H, H + 1, 7, H, 'wall');

  // Mittelturm (3 m) mit Treppen nach Norden und Süden
  box(-5, 0, -5, 5, 3, 5, 'block');
  for (let i = 0; i < 6; i++) {
    const h = 3 - 0.5 * i;
    box(-1.6, 0, 5 + i, 1.6, h, 6 + i, 'plat');
    box(-1.6, 0, -6 - i, 1.6, h, -5 - i, 'plat');
  }
  // Ost- und Westhaus (3 m) mit Treppe
  box(20, 0, -6, 30, 3, 6, 'block');
  box(-30, 0, -6, -20, 3, 6, 'block');
  for (let i = 0; i < 6; i++) {
    const h = 3 - 0.5 * i;
    box(23.5, 0, 6 + i, 26.5, h, 7 + i, 'plat');
    box(-26.5, 0, -7 - i, -23.5, h, -6 - i, 'plat');
  }
  // Brücken vom Turm zu den Häusern (darunter kann man durchlaufen)
  box(5, 2.6, -1.3, 20, 3, 1.3, 'bridge');
  box(-20, 2.6, -1.3, -5, 3, 1.3, 'bridge');
  // Säulen
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(sx * 11, 0, sz * 13, sx * 13, 5.5, sz * 15, 'pillar');
  // L-Mauern in zwei Ecken
  box(14, 0, 19, 24, 2.2, 20, 'cover'); box(23, 0, 20, 24, 2.2, 28, 'cover');
  box(-24, 0, -20, -14, 2.2, -19, 'cover'); box(-24, 0, -28, -23, 2.2, -20, 'cover');
  // Deckungsmauern auf der Mittelachse
  box(-4, 0, 18, 4, 1.3, 19, 'cover'); box(-4, 0, -19, 4, 1.3, -18, 'cover');
  box(-15, 0, 4, -14, 1.3, 10, 'cover'); box(14, 0, -10, 15, 1.3, -4, 'cover');
  // Kisten (manche gestapelt)
  const crate = (x, z, s = 1.2, y = 0) => box(x - s / 2, y, z - s / 2, x + s / 2, y + s, z + s / 2, 'crate');
  crate(29.6, 22); crate(29.6, 23.3); crate(29.6, 22.6, 1.2, 1.2);
  crate(-29.6, -22); crate(-29.6, -23.3); crate(-29.6, -22.6, 1.2, 1.2);
  crate(-26, 26, 1.6); crate(-24, 27.5); crate(-28, 22);
  crate(26, -26, 1.6); crate(24, -27.5); crate(28, -22);
  crate(8, 10); crate(-8, -10); crate(9.2, 10); crate(-9.2, -10); crate(8.6, 10, 1.2, 1.2); crate(-8.6, -10, 1.2, 1.2);
  crate(-9, 9); crate(9, -9);
  crate(17, 12); crate(-17, -12); crate(17, -14, 1.6); crate(-17, 14, 1.6);
  crate(6, -24); crate(-6, 24); crate(6, -25.2, 1.2); crate(-6, 25.2, 1.2);
  crate(0, 8.8, 0.9); crate(0, -8.8, 0.9);
  return B;
}
export const MAP = buildMap();

export const SPAWNS = [
  [-28, -28], [28, 28], [-28, 28], [28, -28], [0, 27], [0, -27],
  [-15, -26], [15, 26], [-26, 15], [26, -15], [-10, 2], [10, -2],
  [17, 2], [-17, -2],
].map(([x, z]) => ({ x, y: 0, z, yaw: Math.atan2(-x, -z) }));

/** Heilpakete: +50 Leben, kommen nach 20 s wieder. */
export const PICKUPS = [
  // Turmspitze, Dächer von Ost- und Westhaus, Nord- und Südgang
  { x: 0, y: 3, z: 0 }, { x: -27, y: 3, z: 0 }, { x: 27, y: 3, z: 0 }, { x: 0, y: 0, z: 22 }, { x: 0, y: 0, z: -22 },
].map((p) => ({ ...p, heal: 50, respawn: 20000 }));

/** Wegpunkte für Bots (Bodenhöhe, frei begehbar). */
export const WAYPOINTS = [
  [-28, -28], [28, 28], [-28, 28], [28, -28], [0, 27], [0, -27], [-15, -26], [15, 26], [-26, 15], [26, -15],
  [-10, 2], [10, -2], [12, 0], [-12, 0], [0, 15], [0, -15], [-20, 20], [20, -20], [-8, 14], [8, -14],
  [18, 16], [-18, -16], [-27, -12], [27, 12], [-6, -28], [6, 28],
].map(([x, z]) => ({ x, z }));

// ---------------------------------------------------------------- Bewegung

const overlaps = (x, y, z, b) =>
  x + PLAYER_R > b[0] && x - PLAYER_R < b[3] && y + PLAYER_H > b[1] && y < b[4] && z + PLAYER_R > b[2] && z - PLAYER_R < b[5];

function hitBox(x, y, z) {
  for (const b of MAP) if (overlaps(x, y, z, b)) return b;
  return null;
}
const freeAt = (x, y, z) => !hitBox(x, y, z);

/** Ein Spielerzustand: Position (Füße), Geschwindigkeit, am Boden? */
export function newBody(x = 0, y = 0, z = 0) { return { x, y, z, vx: 0, vy: 0, vz: 0, ground: true }; }

/**
 * Bewegt einen Körper um dt Sekunden.
 * input: { f: -1..1 vor/zurück, s: -1..1 rechts/links, yaw, jump: bool, sprint: bool }
 */
export function stepBody(b, input, dt) {
  const n = Math.max(1, Math.ceil(dt / (1 / 120)));
  const h = dt / n;
  for (let i = 0; i < n; i++) subStep(b, input, h);
  return b;
}

function subStep(b, inp, dt) {
  let f = clamp(inp.f || 0, -1, 1), s = clamp(inp.s || 0, -1, 1);
  const len = Math.hypot(f, s);
  if (len > 1) { f /= len; s /= len; }
  const speed = inp.sprint && f > 0.3 ? SPRINT : WALK;
  const sin = Math.sin(inp.yaw || 0), cos = Math.cos(inp.yaw || 0);
  // Vorwärts = +z bei yaw 0 (Babylon), rechts = +x
  const wx = (sin * f + cos * s) * speed, wz = (cos * f - sin * s) * speed;
  const acc = b.ground ? 70 : 14;
  const dvx = wx - b.vx, dvz = wz - b.vz;
  const dl = Math.hypot(dvx, dvz), maxDv = acc * dt;
  if (dl > maxDv) { b.vx += (dvx / dl) * maxDv; b.vz += (dvz / dl) * maxDv; } else { b.vx = wx; b.vz = wz; }
  if (inp.jump && b.ground) { b.vy = JUMP_V; b.ground = false; }
  b.vy -= GRAVITY * dt;
  if (b.vy < -40) b.vy = -40;

  moveAxis(b, 'x', b.vx * dt);
  moveAxis(b, 'z', b.vz * dt);

  // senkrecht
  const ny = b.y + b.vy * dt;
  const wasGround = b.ground;
  b.ground = false;
  if (ny <= 0) { b.y = 0; b.vy = 0; b.ground = true; return; }
  const hit = hitBox(b.x, ny, b.z);
  if (!hit) {
    b.y = ny;
    // kleine Kante nach unten "kleben" (Treppe runter laufen)
    if (wasGround && b.vy <= 0) {
      const below = groundBelow(b.x, b.y, b.z);
      if (b.y - below <= STEP_H) { b.y = below; b.vy = 0; b.ground = true; }
    }
    return;
  }
  if (b.vy <= 0) { b.y = hit[4]; b.ground = true; } else b.y = hit[1] - PLAYER_H - 1e-4;
  b.vy = 0;
}

function moveAxis(b, ax, d) {
  if (!d) return;
  const nx = ax === 'x' ? b.x + d : b.x, nz = ax === 'z' ? b.z + d : b.z;
  const hit = hitBox(nx, b.y, nz);
  if (!hit) { b.x = nx; b.z = nz; return; }
  // Stufe hochsteigen
  const up = hit[4] - b.y;
  if (b.ground && up > 0 && up <= STEP_H && freeAt(nx, hit[4] + 1e-3, nz)) { b.x = nx; b.z = nz; b.y = hit[4]; return; }
  // an die Kante schieben
  if (ax === 'x') { b.x = d > 0 ? hit[0] - PLAYER_R - 1e-4 : hit[3] + PLAYER_R + 1e-4; b.vx = 0; }
  else { b.z = d > 0 ? hit[2] - PLAYER_R - 1e-4 : hit[5] + PLAYER_R + 1e-4; b.vz = 0; }
  // Falls trotzdem noch drin (Ecken), zurück auf alt
  if (hitBox(b.x, b.y, b.z)) { if (ax === 'x') b.x = nx - d; else b.z = nz - d; }
}

/** Höhe des Bodens unter (x, z), höchstens bis y. */
export function groundBelow(x, y, z) {
  let g = 0;
  for (const b of MAP) {
    if (x + PLAYER_R > b[0] && x - PLAYER_R < b[3] && z + PLAYER_R > b[2] && z - PLAYER_R < b[5] && b[4] <= y + 1e-3 && b[4] > g) g = b[4];
  }
  return g;
}

/** Höchster Punkt, auf dem man stehen kann (für Plausibilitätsprüfung). */
export const MAX_FLOOR = Math.max(...MAP.filter((b) => b[6] !== 'wall' && b[6] !== 'pillar').map((b) => b[4]));

// ---------------------------------------------------------------- Strahlen

/** Strahl gegen Quader (Slab-Methode). Gibt t (Abstand) oder Infinity zurück. */
export function rayBox(o, d, b) {
  let tmin = 0, tmax = Infinity;
  for (let a = 0; a < 3; a++) {
    const lo = b[a], hi = b[a + 3];
    if (Math.abs(d[a]) < 1e-9) { if (o[a] < lo || o[a] > hi) return Infinity; continue; }
    let t1 = (lo - o[a]) / d[a], t2 = (hi - o[a]) / d[a];
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return Infinity;
  }
  return tmin;
}

/** Nächster Treffer mit der Karte (inkl. Boden y=0). */
export function rayWorld(o, d, maxT = 1000) {
  let best = maxT;
  if (d[1] < -1e-6) { const t = -o[1] / d[1]; if (t >= 0 && t < best) best = t; }
  for (const b of MAP) { const t = rayBox(o, d, b); if (t < best) best = t; }
  return best;
}

export const HEAD_Y = 1.42; // ab hier zählt Kopftreffer
/** Trefferzonen eines Spielers bei Position p (Füße). */
export function playerBoxes(p) {
  return {
    body: [p.x - 0.4, p.y, p.z - 0.4, p.x + 0.4, p.y + HEAD_Y, p.z + 0.4],
    head: [p.x - 0.26, p.y + HEAD_Y, p.z - 0.26, p.x + 0.26, p.y + 1.88, p.z + 0.26],
  };
}
/** Strahl gegen Spieler: { t, head } oder null. */
export function rayPlayer(o, d, p) {
  const { body, head } = playerBoxes(p);
  const th = rayBox(o, d, head), tb = rayBox(o, d, body);
  if (th === Infinity && tb === Infinity) return null;
  return th <= tb ? { t: th, head: true } : { t: tb, head: false };
}

/** Schaden einer Kugel abhängig von Entfernung und Kopf. */
export function damageAt(w, t, head) {
  const [near, far, minF] = w.falloff;
  const k = t <= near ? 1 : t >= far ? minF : 1 - ((t - near) / (far - near)) * (1 - minF);
  return Math.round(w.dmg * k * (head ? w.head : 1));
}

/** Blickrichtung aus yaw/pitch (pitch > 0 = nach unten, wie Babylon). */
export function dirFrom(yaw, pitch) {
  const c = Math.cos(pitch);
  return [Math.sin(yaw) * c, -Math.sin(pitch), Math.cos(yaw) * c];
}

/** Sichtlinie zwischen zwei Punkten frei? */
export function lineOfSight(a, b) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = Math.hypot(d[0], d[1], d[2]) || 1;
  return rayWorld(a, [d[0] / len, d[1] / len, d[2] / len], len) >= len - 0.05;
}

export function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

/** Kleiner deterministischer Zufall (für Streuung). */
export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

/** Streut eine Richtung zufällig im Kegel 'spread'. */
export function spreadDir(d, spread, rand) {
  if (spread <= 0) return d.slice();
  // zwei Achsen senkrecht zu d
  const up = Math.abs(d[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0];
  let ax = [d[1] * up[2] - d[2] * up[1], d[2] * up[0] - d[0] * up[2], d[0] * up[1] - d[1] * up[0]];
  let l = Math.hypot(...ax); ax = ax.map((v) => v / l);
  const ay = [d[1] * ax[2] - d[2] * ax[1], d[2] * ax[0] - d[0] * ax[2], d[0] * ax[1] - d[1] * ax[0]];
  const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * spread;
  const ca = Math.cos(a) * r, sa = Math.sin(a) * r;
  const out = [d[0] + ax[0] * ca + ay[0] * sa, d[1] + ax[1] * ca + ay[1] * sa, d[2] + ax[2] * ca + ay[2] * sa];
  l = Math.hypot(...out);
  return out.map((v) => v / l);
}
