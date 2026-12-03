// Fahrrad-Simulator: Fahrphysik, Welt (Stadt + Landstraße), Aufträge, Laden.
// Läuft im Browser und in den Tests (Node), darum ohne DOM und ohne Babylon.

export const G = 9.81;
export const RHO = 1.2; // Luftdichte kg/m³
export const RIDER_MASS = 70;

// ---------------------------------------------------------------------
// Fahrräder
// ---------------------------------------------------------------------
// gears: Übersetzung Kette (Kettenblatt / Ritzel). Radumfang ~2,1 m.
export const BIKES = {
  stadt: {
    name: 'Hollandrad', price: 0, mass: 19, cdA: 0.62, crr: 0.0075, wheel: 0.34, steer: 1.0, grip: 0.8,
    gears: [38 / 26, 38 / 22, 38 / 19], color: '#2f6f4f', desc: 'Gemütlich, 3 Gänge, schwer',
  },
  trekking: {
    name: 'Trekkingrad', price: 450, mass: 15, cdA: 0.5, crr: 0.006, wheel: 0.35, steer: 1.05, grip: 0.85,
    gears: [38 / 32, 38 / 28, 38 / 24, 38 / 21, 38 / 18, 38 / 16, 38 / 14], color: '#2a5d9e', desc: '7 Gänge, Allrounder',
  },
  mtb: {
    name: 'Mountainbike', price: 900, mass: 13, cdA: 0.55, crr: 0.009, wheel: 0.37, steer: 1.15, grip: 1.0, offroad: true,
    gears: [32 / 46, 32 / 40, 32 / 34, 32 / 28, 32 / 24, 32 / 21, 32 / 18, 32 / 15, 32 / 13, 32 / 11], color: '#d8541e', desc: '10 Gänge, gut am Berg und im Gelände',
  },
  rennrad: {
    name: 'Rennrad', price: 1600, mass: 8, cdA: 0.36, crr: 0.004, wheel: 0.34, steer: 0.9, grip: 0.9,
    gears: [34 / 30, 34 / 26, 34 / 23, 50 / 28, 50 / 25, 50 / 22, 50 / 19, 50 / 17, 50 / 15, 50 / 13, 50 / 12], color: '#c81d3a', desc: '11 Gänge, leicht und schnell',
  },
  ebike: {
    name: 'E-Bike', price: 2400, mass: 24, cdA: 0.55, crr: 0.006, wheel: 0.35, steer: 1.0, grip: 0.9, assist: 250,
    gears: [38 / 32, 38 / 28, 38 / 24, 38 / 21, 38 / 18, 38 / 16, 38 / 14, 38 / 12], color: '#3bb0a0', desc: 'Motor hilft bis 25 km/h',
  },
};
export const BIKE_ORDER = ['stadt', 'trekking', 'mtb', 'rennrad', 'ebike'];
export const ASSIST_LIMIT = 25 / 3.6;

export const UPGRADES = {
  legs: { name: 'Training (Beinkraft)', max: 5, cost: (lv) => 150 + lv * 150, desc: '+8 % Kraft pro Stufe' },
  lungs: { name: 'Ausdauer-Training', max: 5, cost: (lv) => 120 + lv * 130, desc: 'Ausdauer hält länger' },
  basket: { name: 'Gepäckträger-Korb', max: 1, cost: () => 300, desc: 'Pakete gehen beim Sturz nicht mehr kaputt' },
};

/** Grundkraft der Fahrerin/des Fahrers in Watt (Dauerleistung, Sprint mehr). */
export function riderPower(up = {}) { return 190 * (1 + 0.08 * (up.legs || 0)); }

/** Anteil der Beinkraft, der bei einer Trittfrequenz (rpm) ankommt: langsam = viel Kraft, wenig Leistung. */
export function cadenceEfficiency(rpm) {
  if (rpm < 70) return 0.4 + 0.6 * Math.max(0, rpm) / 70;
  if (rpm <= 100) return 1;
  return Math.max(0, 1 - (rpm - 100) / 60);
}

/** Trittfrequenz aus Tempo (m/s) und Gang. */
export function cadenceOf(speed, bike, gear) {
  const wheelRpm = (speed / (2 * Math.PI * bike.wheel)) * 60;
  return wheelRpm / bike.gears[gear];
}

/** Bester Gang für eine Wunsch-Trittfrequenz (Automatik). */
export function autoGear(speed, bike, gear, target = 82) {
  let best = gear, bd = Infinity;
  for (let g = 0; g < bike.gears.length; g++) {
    const d = Math.abs(cadenceOf(speed, bike, g) - target) - (g === gear ? 6 : 0); // etwas träge, damit es nicht flattert
    if (d < bd) { bd = d; best = g; }
  }
  // nur einen Gang pro Schritt wechseln
  return gear + Math.sign(best - gear);
}

export function newRider(bikeId = 'stadt') {
  return { bike: bikeId, speed: 0, gear: 0, stamina: 1, cadence: 0, power: 0, crank: 0, wheelRot: 0 };
}

/**
 * Ein Physikschritt entlang der Fahrtrichtung.
 * input: { pedal 0..1, sprint bool, brake 0..1 }
 * env: { slope (Steigung als sin), surface (Rollwiderstand-Faktor), up (Upgrades), offroadPenalty }
 */
export function stepRider(r, input, dt, env = {}) {
  const bike = BIKES[r.bike];
  const up = env.up || {};
  const mass = bike.mass + RIDER_MASS;
  const slope = env.slope || 0;
  const surface = env.surface || 1;
  const cadence = cadenceOf(Math.max(0, r.speed), bike, r.gear);

  // Treten
  const pedal = Math.max(0, Math.min(1, input.pedal || 0));
  const tiredness = 0.35 + 0.65 * Math.min(1, r.stamina / 0.35); // unter 35 % Ausdauer wird es zäh
  const sprint = input.sprint && r.stamina > 0.05 ? 2.2 : 1;
  const boost = env.boost || 1; // Admin: Superkraft
  const power = pedal * 0.8 * riderPower(up) * sprint * cadenceEfficiency(cadence) * tiredness * boost;
  let motor = 0;
  if (bike.assist && pedal > 0 && r.speed < ASSIST_LIMIT) motor = bike.assist * Math.min(1, (ASSIST_LIMIT - r.speed) / 1.5);
  const v = Math.max(r.speed, 0);
  // Bei wenig Tempo begrenzt das Drehmoment an der Kurbel (kleiner Gang = mehr Kraft am Rad)
  const torque = 58 * pedal * (sprint > 1 ? 1.6 : 1) * (1 + 0.08 * (up.legs || 0)) * tiredness * boost;
  const drive = Math.min(power / Math.max(v, 0.3), torque / (bike.gears[r.gear] * bike.wheel)) + motor / Math.max(v, 1.5);

  // Widerstände
  const roll = bike.crr * surface * mass * G * Math.sqrt(1 - slope * slope);
  const air = 0.5 * RHO * bike.cdA * v * v;
  const grav = mass * G * slope;
  const brake = Math.max(0, Math.min(1, input.brake || 0)) * 0.75 * mass * G * bike.grip;
  let F = drive - grav;
  let speed = r.speed + (F / mass) * dt;
  // Roll-, Luft- und Bremswiderstand wirken gegen die Bewegung, drehen sie aber nicht um
  const resist = ((roll + air + brake) / mass) * dt;
  if (speed > 0) speed = Math.max(0, speed - resist);
  else if (speed < 0) speed = Math.min(0, speed + resist);
  if (speed < 0 && (input.brake || 0) > 0.1) speed = 0;
  speed = Math.max(-3, speed);

  // Ausdauer: Verbrauch je nach Leistung, Erholung beim Rollen
  const lungs = 1 + 0.18 * (up.lungs || 0);
  // Normales Treten (80 %) ist auf Dauer machbar, Sprinten kostet viel.
  const use = power / riderPower(up);
  let stamina = r.stamina - (Math.max(0, use - 0.85) * 0.05 + (sprint > 1 && pedal > 0 ? 0.04 : 0)) * dt / lungs;
  if (use < 0.85) stamina += (0.85 - use) * 0.035 * dt * lungs;
  stamina = Math.max(0, Math.min(1, stamina));

  const newCad = pedal > 0 && power > 0 ? cadenceOf(Math.max(speed, 0.3), bike, r.gear) : 0;
  return {
    ...r, speed, stamina, power, motor,
    cadence: newCad,
    crank: r.crank + (newCad / 60) * 2 * Math.PI * dt,
    wheelRot: r.wheelRot + (speed / bike.wheel) * dt,
  };
}

/** Maximaler Lenkwinkel (rad) abhängig vom Tempo – schnell = kleiner. */
export function maxSteer(speed, bike) {
  return (0.55 / (1 + Math.max(0, speed) * 0.22)) * bike.steer;
}
/** Kurvenlage (rad) aus Tempo und Kurvenradius-Kehrwert. */
export function leanAngle(speed, curvature) {
  return Math.atan((speed * speed * curvature) / G);
}

// ---------------------------------------------------------------------
// Zufall (deterministisch)
// ---------------------------------------------------------------------
export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function hash2(x, y) { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, y, oct = 4) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, y * f); a *= 0.5; f *= 2; } return s; }
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------------
// Welt
// ---------------------------------------------------------------------
export const WORLD = {
  size: 1400,          // Kantenlänge des Geländes
  block: 64,           // Abstand der Straßen in der Stadt (Mitte zu Mitte)
  grid: 7,             // Straßen pro Richtung
  road: 10,            // Straßenbreite Stadt
  country: 8,          // Breite Landstraße
};
export const CITY_HALF = (WORLD.grid - 1) * WORLD.block / 2; // 192 m

/** Koordinate der i-ten Stadtstraße. */
export const streetPos = (i) => -CITY_HALF + i * WORLD.block;

/** Landstraße: geschlossene Schleife durch die Hügel, startet/endet an der Stadt. */
export function countryLoop() {
  const pts = [];
  const N = 480;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const r = 470 + 70 * Math.sin(a * 3 + 0.6) + 35 * Math.sin(a * 7 + 1.3);
    pts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return pts;
}

/** Zufahrten Stadt → Landstraße: vier gerade Straßen in Verlängerung der Mittelachsen. */
export function connectors(loop) {
  const mid = streetPos((WORLD.grid - 1) / 2);
  const out = [];
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    // Schnittpunkt Strahl ↔ Schleife: nächster Punkt in Richtung
    let best = null, bd = Infinity;
    for (const p of loop) {
      const along = p[0] * dx + p[1] * dz, side = Math.abs(p[0] * dz - p[1] * dx);
      if (along > 0 && side < bd) { bd = side; best = p; }
    }
    const start = [dx * (CITY_HALF), dz * (CITY_HALF)];
    if (dx === 0) start[0] = mid; else start[1] = mid;
    out.push([start, [best[0], best[1]]]);
  }
  return out;
}

function segDist(px, pz, ax, az, bx, bz) {
  const vx = bx - ax, vz = bz - az, wx = px - ax, wz = pz - az;
  const t = Math.max(0, Math.min(1, (wx * vx + wz * vz) / (vx * vx + vz * vz || 1)));
  const dx = wx - t * vx, dz = wz - t * vz;
  return { d: Math.hypot(dx, dz), t };
}

/** Rohes Hügelgelände (ohne Straßen). */
export function rawHeight(x, z) {
  const r = Math.max(Math.abs(x), Math.abs(z));
  const city = smooth(CITY_HALF + 30, CITY_HALF + 140, r);
  const hills = (fbm(x / 260 + 7, z / 260 + 3, 4) - 0.35) * 95 + fbm(x / 60, z / 60, 2) * 6;
  const edge = smooth(560, 690, Math.hypot(x, z)) * 40; // Berge am Rand
  return Math.max(-6, hills * city + edge * city);
}

/**
 * Baut die Welt: Straßenverlauf mit Höhenprofil, Häuser, Bäume, Aufträge.
 * Ergebnis ist deterministisch.
 */
export function buildWorld(seed = 7) {
  const R = rng(seed);
  const loop = countryLoop();
  const conns = connectors(loop);

  // Höhenprofil der Landstraße: Gelände entlang der Schleife glätten (max ~8 % Steigung)
  const raw = loop.map(([x, z]) => rawHeight(x, z));
  let prof = raw.slice();
  for (let pass = 0; pass < 12; pass++) {
    prof = prof.map((_, i) => {
      let s = 0; for (let k = -9; k <= 9; k++) s += prof[(i + k + prof.length) % prof.length];
      return s / 19;
    });
  }
  const loopPts = loop.map(([x, z], i) => [x, Math.max(0.5, prof[i]), z]);

  // Zufahrten: linear von Stadthöhe (0) zur Höhe der Schleife
  const connPts = conns.map(([a, b]) => {
    const n = 24, pts = [];
    let hb = 0, bd = Infinity;
    for (const p of loopPts) { const d = Math.hypot(p[0] - b[0], p[2] - b[1]); if (d < bd) { bd = d; hb = p[1]; } }
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      pts.push([a[0] + (b[0] - a[0]) * t, hb * smooth(0, 1, t), a[1] + (b[1] - a[1]) * t]);
    }
    return pts;
  });

  // Segmente für Abstandsabfragen (Raster-Index)
  const segs = [];
  const addPoly = (pts, closed, width) => {
    for (let i = 0; i < pts.length - (closed ? 0 : 1); i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      segs.push({ ax: a[0], ay: a[1], az: a[2], bx: b[0], by: b[1], bz: b[2], w: width });
    }
  };
  addPoly(loopPts, true, WORLD.country);
  for (const c of connPts) addPoly(c, false, WORLD.country);
  const CELL = 40, idx = new Map();
  const key = (i, j) => i * 10007 + j;
  for (const s of segs) {
    const pad = 40;
    const i0 = Math.floor((Math.min(s.ax, s.bx) - pad) / CELL), i1 = Math.floor((Math.max(s.ax, s.bx) + pad) / CELL);
    const j0 = Math.floor((Math.min(s.az, s.bz) - pad) / CELL), j1 = Math.floor((Math.max(s.az, s.bz) + pad) / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const k = key(i, j); if (!idx.has(k)) idx.set(k, []); idx.get(k).push(s);
    }
  }
  /** Nächstes Landstraßen-Segment: Abstand und Straßenhöhe dort. */
  const nearRoad = (x, z) => {
    const list = idx.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    let best = { d: Infinity, y: 0 };
    if (list) for (const s of list) {
      const { d, t } = segDist(x, z, s.ax, s.az, s.bx, s.bz);
      if (d < best.d) best = { d, y: s.ay + (s.by - s.ay) * t };
    }
    return best;
  };

  /** Endgültige Bodenhöhe: Gelände, an der Landstraße auf deren Profil geebnet. */
  const heightAt = (x, z) => {
    const h = rawHeight(x, z);
    const n = nearRoad(x, z);
    if (n.d === Infinity) return h;
    const w = 1 - smooth(WORLD.country / 2 + 1, WORLD.country / 2 + 16, n.d);
    return h + (n.y - h) * w;
  };

  const inCity = (x, z) => Math.abs(x) < CITY_HALF + WORLD.road && Math.abs(z) < CITY_HALF + WORLD.road;
  /** Liegt der Punkt auf einer Straße (Stadt oder Land)? */
  const onRoad = (x, z) => {
    if (inCity(x, z)) {
      const fx = ((x + CITY_HALF) % WORLD.block + WORLD.block) % WORLD.block;
      const fz = ((z + CITY_HALF) % WORLD.block + WORLD.block) % WORLD.block;
      const half = WORLD.road / 2;
      if (fx < half || fx > WORLD.block - half || fz < half || fz > WORLD.block - half) return true;
    }
    return nearRoad(x, z).d < WORLD.country / 2 + 0.5;
  };

  // Häuser: pro Block 2–4 Gebäude mit Abstand zum Bürgersteig, ein Park in der Mitte
  const buildings = [], parks = [], trees = [];
  const PALETTE = ['#e8d8c3', '#d9b38c', '#c77b5b', '#f0e6d2', '#a9b8c9', '#e3c46e', '#b4c7a5', '#d7a6a0', '#ffffff', '#c9c0b5'];
  const sidewalk = 3;
  for (let bi = 0; bi < WORLD.grid - 1; bi++) for (let bj = 0; bj < WORLD.grid - 1; bj++) {
    const x0 = streetPos(bi) + WORLD.road / 2 + sidewalk, x1 = streetPos(bi + 1) - WORLD.road / 2 - sidewalk;
    const z0 = streetPos(bj) + WORLD.road / 2 + sidewalk, z1 = streetPos(bj + 1) - WORLD.road / 2 - sidewalk;
    const central = (bi === 2 || bi === 3) && (bj === 2 || bj === 3);
    if (central && bi === 3 && bj === 2) { parks.push({ x0, x1, z0, z1 }); for (let k = 0; k < 7; k++) trees.push({ x: x0 + 6 + R() * (x1 - x0 - 12), z: z0 + 6 + R() * (z1 - z0 - 12), s: 0.8 + R() * 0.5, kind: 0 }); continue; }
    const distC = Math.hypot(bi - 2.5, bj - 2.5);
    const tall = Math.max(1, 4 - distC); // in der Mitte höher
    // Block in 2x2 Grundstücke teilen, manche zusammenlegen
    const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
    const lots = R() < 0.3 ? [[x0, mx, z0, z1], [mx, x1, z0, z1]] : [[x0, mx, z0, mz], [mx, x1, z0, mz], [x0, mx, mz, z1], [mx, x1, mz, z1]];
    for (const [a, b, c, d] of lots) {
      const gap = 1 + R() * 1.5;
      const floors = Math.max(2, Math.round(tall * (1.2 + R() * 1.6)));
      buildings.push({
        x: (a + b) / 2, z: (c + d) / 2, w: b - a - gap, d: d - c - gap, h: floors * 3.2 + 0.8,
        floors, color: PALETTE[Math.floor(R() * PALETTE.length)], roof: R() < 0.45 && floors <= 4 ? 'gable' : 'flat', seed: Math.floor(R() * 1e6),
      });
    }
  }
  // Alleebäume am Straßenrand der Stadt
  for (let i = 0; i < WORLD.grid; i++) for (let k = 0; k < WORLD.grid - 1; k++) {
    for (const side of [-1, 1]) {
      const along = streetPos(k) + WORLD.block / 2 + (R() - 0.5) * 10;
      const off = streetPos(i) + side * (WORLD.road / 2 + 1.3);
      if (R() < 0.55) trees.push({ x: off, z: along, s: 0.7 + R() * 0.3, kind: 0, street: true });
      if (R() < 0.55) trees.push({ x: along, z: off, s: 0.7 + R() * 0.3, kind: 0, street: true });
    }
  }
  // Wälder draußen (nicht auf Straßen, nicht in der Stadt)
  let tries = 0;
  while (trees.length < 1100 && tries++ < 20000) {
    const x = (R() - 0.5) * (WORLD.size - 120), z = (R() - 0.5) * (WORLD.size - 120);
    if (Math.max(Math.abs(x), Math.abs(z)) < CITY_HALF + 40) continue;
    if (nearRoad(x, z).d < WORLD.country / 2 + 5) continue;
    const forest = fbm(x / 140 + 11, z / 140 - 4, 3);
    if (R() > forest * forest * 2.2) continue;
    trees.push({ x, z, s: 0.8 + R() * 0.7, kind: R() < 0.6 ? 1 : 0 });
  }

  // Orte für Aufträge: Läden (Abholung) und Adressen (Haustüren an der Straße)
  const doors = buildings.map((b, i) => {
    // Tür an der Seite zur nächsten Straße
    const sides = [
      [b.x, b.z - b.d / 2 - 2.2], [b.x, b.z + b.d / 2 + 2.2], [b.x - b.w / 2 - 2.2, b.z], [b.x + b.w / 2 + 2.2, b.z],
    ];
    let best = sides[0], bd = Infinity;
    for (const s of sides) {
      const dx = Math.min(...Array.from({ length: WORLD.grid }, (_, k) => Math.abs(s[0] - streetPos(k))));
      const dz = Math.min(...Array.from({ length: WORLD.grid }, (_, k) => Math.abs(s[1] - streetPos(k))));
      const d = Math.min(dx, dz); if (d < bd) { bd = d; best = s; }
    }
    return { x: best[0], z: best[1], b: i };
  });
  const SHOP_NAMES = ['Bäckerei Krume', 'Pizza Bella', 'Apotheke Linde', 'Blumen Rosa', 'Buchladen Seite 9', 'Café Kurbel', 'Spielzeug Klotz', 'Fischmarkt Möwe'];
  const shopIdx = new Set();
  while (shopIdx.size < SHOP_NAMES.length) shopIdx.add(Math.floor(R() * doors.length));
  const shops = [...shopIdx].map((i, k) => ({ ...doors[i], name: SHOP_NAMES[k] }));
  for (const s of shops) buildings[s.b].shop = s.name;
  // Bauernhöfe an der Landstraße (weite Lieferungen)
  const farms = [];
  const FARM_NAMES = ['Hof Sonnenblick', 'Mühle am Hang', 'Gasthof Waldrast', 'Imkerei Summ', 'Aussichtsturm'];
  for (let k = 0; k < FARM_NAMES.length; k++) {
    const i = Math.floor(((k + 0.5) / FARM_NAMES.length) * loopPts.length + 9) % loopPts.length;
    const p = loopPts[i], q = loopPts[(i + 1) % loopPts.length];
    const dx = q[0] - p[0], dz = q[2] - p[2], l = Math.hypot(dx, dz);
    const nx = -dz / l, nz = dx / l, side = Math.hypot(p[0] + nx, p[2] + nz) > Math.hypot(p[0], p[2]) ? 1 : -1;
    farms.push({ x: p[0] + nx * side * 9, z: p[2] + nz * side * 9, name: FARM_NAMES[k], hx: p[0] + nx * side * 22, hz: p[2] + nz * side * 22, rot: Math.atan2(dx, dz) });
  }
  // Trinkflaschen an Stellen entlang der Straßen
  const bottles = [];
  for (let k = 0; k < 10; k++) { const p = loopPts[Math.floor((k / 10) * loopPts.length + 5) % loopPts.length]; bottles.push({ x: p[0], z: p[2] }); }
  for (let k = 0; k < 6; k++) bottles.push({ x: streetPos(Math.floor(R() * WORLD.grid)), z: streetPos(0) + WORLD.block * (0.5 + Math.floor(R() * (WORLD.grid - 1))) });

  // Zeitfahren: Checkpoints entlang der Schleife, Start an der Ost-Zufahrt
  const east = conns[0][1];
  let si = 0, sd = Infinity;
  loopPts.forEach((p, i) => { const d = Math.hypot(p[0] - east[0], p[2] - east[1]); if (d < sd) { sd = d; si = i; } });
  const checkpoints = [];
  const CP = 12;
  for (let k = 1; k <= CP; k++) { const p = loopPts[(si + Math.round((k / CP) * loopPts.length)) % loopPts.length]; checkpoints.push({ x: p[0], z: p[2] }); }

  return {
    seed, loopPts, connPts, buildings, parks, trees, shops, farms, doors, bottles, checkpoints,
    raceStart: { x: loopPts[si][0], z: loopPts[si][2], i: si },
    heightAt, nearRoad, onRoad, inCity,
    spawn: { x: streetPos(3) + 2.5, z: streetPos(3) - 20, heading: 0 },
  };
}

/** Kollision mit Häusern: schiebt einen Kreis (Radius r) aus allen Gebäuden heraus. */
export function collideBuildings(world, x, z, r = 0.5) {
  let hit = false;
  for (const b of world.buildings) {
    const hx = b.w / 2 + r, hz = b.d / 2 + r;
    const dx = x - b.x, dz = z - b.z;
    if (Math.abs(dx) >= hx || Math.abs(dz) >= hz) continue;
    hit = true;
    const px = hx - Math.abs(dx), pz = hz - Math.abs(dz);
    if (px < pz) x = b.x + Math.sign(dx || 1) * hx; else z = b.z + Math.sign(dz || 1) * hz;
  }
  return { x, z, hit };
}

// ---------------------------------------------------------------------
// Aufträge
// ---------------------------------------------------------------------
const ITEMS = ['🥐 Brötchen', '🍕 Pizza', '💊 Medizin', '💐 Blumenstrauß', '📚 Bücherpaket', '☕ Kaffee', '🧸 Teddy', '🐟 Fisch', '📦 Paket', '🎂 Torte'];
const FRAGILE = new Set(['🎂 Torte', '☕ Kaffee', '💐 Blumenstrauß']);

/** Neuer Lieferauftrag (n = laufende Nummer, für Abwechslung). */
export function makeJob(world, n, rand = Math.random) {
  const shop = world.shops[Math.floor(rand() * world.shops.length)];
  const far = n >= 2 && rand() < 0.3;
  let dest, name;
  if (far) { const f = world.farms[Math.floor(rand() * world.farms.length)]; dest = { x: f.x, z: f.z }; name = f.name; }
  else {
    let d;
    do { d = world.doors[Math.floor(rand() * world.doors.length)]; } while (Math.hypot(d.x - shop.x, d.z - shop.z) < 90);
    dest = { x: d.x, z: d.z }; name = `Hausnr. ${(d.b % 40) + 1}, Block ${String.fromCharCode(65 + (d.b % 26))}`;
  }
  const item = ITEMS[Math.floor(rand() * ITEMS.length)];
  // Weg grob: Manhattan-Abstand (Stadt) bzw. Luftlinie ×1,4 (Land)
  const dist = far ? Math.hypot(dest.x - shop.x, dest.z - shop.z) * 1.5 : Math.abs(dest.x - shop.x) + Math.abs(dest.z - shop.z);
  const time = Math.round(25 + dist / 5.2);
  const pay = Math.round(20 + dist * 0.09 + (FRAGILE.has(item) ? 15 : 0));
  return { from: { x: shop.x, z: shop.z, name: shop.name }, to: { ...dest, name }, far, item, fragile: FRAGILE.has(item), time, pay, dist };
}

/** Bezahlung bei Abgabe: Zeitbonus, Abzug für Schäden. */
export function jobReward(job, timeUsed, damage) {
  const late = timeUsed > job.time;
  const bonus = late ? 0 : Math.round(job.pay * 0.5 * (1 - timeUsed / job.time));
  const base = late ? Math.round(job.pay * 0.5) : job.pay;
  const total = Math.max(0, Math.round((base + bonus) * (1 - Math.min(1, damage))));
  return { base, bonus, total, late };
}

/** Zeitfahren-Belohnung (bessere Zeit = mehr). */
export function raceReward(time, best) {
  const base = Math.max(40, Math.round(380 - time * 0.9));
  return best && time < best ? base + 100 : base;
}

export const fmtTime = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
