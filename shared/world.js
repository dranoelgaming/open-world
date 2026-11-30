// Gemeinsame Welt-Definition für Client und Server (deterministisch über Seed).
export const WORLD = {
  size: 2400,        // Kantenlänge in Metern
  subdivisions: 400, // Terrain-Auflösung (~6 m Raster)
  seaLevel: 0,
  seed: 1337,
};

export const MOUNTS = {
  car:   { maxSpeed: 80, accel: 9,  brake: 18, reverse: 10, turn: 0.9, label: 'Auto' },
  horse: { maxSpeed: 17, accel: 6,  brake: 10, reverse: 2,  turn: 2.2, label: 'Pferd' },
};

export const ADMIN_NAME = 'dranoelgaming';

function hash(x, y, s = WORLD.seed) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
const smooth = (t) => t * t * (3 - 2 * t);

function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const u = smooth(x - xi), v = smooth(y - yi);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function fbm(x, y, oct = 5) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, y * f); f *= 2.03; a *= 0.5; }
  return s;
}

/** Analytische Terrainhöhe (Meter) an Weltposition x/z. */
export function heightAt(x, z) {
  const nx = x / 420, nz = z / 420;
  const d = Math.hypot(x, z);
  // Sanfte Hügel überall
  let h = fbm(x / 700 + 3.7, z / 700 - 1.2, 4) * 55 - 14 + fbm(x / 40, z / 40, 2) * 1.2;
  // Berge erst außerhalb des Zentrums, weich ansteigend
  const r = 1 - Math.abs(fbm(nx * 0.45 + 17.3, nz * 0.45 - 4.1, 4) * 2 - 1);
  const m = Math.min(1, Math.max(0, (d - 380) / 520));
  h += Math.pow(r, 2.5) * 160 * smooth(m);
  // Insel: zum Rand hin ins Meer abfallen
  h -= Math.max(0, d / (WORLD.size * 0.5) - 0.72) * 420;
  // Flache Spawn-Wiese mit weichem Übergang
  if (d < 140) { const t = smooth(Math.min(1, d / 140)); h = 7 * (1 - t) + h * t; }
  return h;
}

/** Deterministische Baumpositionen (identisch auf allen Clients). */
export function generateTrees(count = 7000) {
  const trees = [];
  const half = WORLD.size * 0.5;
  for (let i = 0; i < count * 4 && trees.length < count; i++) {
    const x = (hash(i, 1, 77) * 2 - 1) * half;
    const z = (hash(i, 2, 77) * 2 - 1) * half;
    const h = heightAt(x, z);
    if (h < 3 || h > 95) continue;
    const slope = Math.abs(heightAt(x + 2, z) - h) + Math.abs(heightAt(x, z + 2) - h);
    if (slope > 2.2) continue;
    if (Math.hypot(x, z) < 60) continue;
    if (fbm(x / 160 + 50, z / 160, 3) < 0.45) continue; // Waldgebiete statt Gleichverteilung
    trees.push({ x, z, s: 0.7 + hash(i, 3, 77) * 0.8, r: hash(i, 4, 77) * Math.PI * 2 });
  }
  return trees;
}
