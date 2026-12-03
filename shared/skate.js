// Skate-Simulator: Park, Fahrphysik (Höhenfeld), Grinds, Tricks, Combos, Ziele.
// Läuft im Browser und in den Tests (Node), darum ohne DOM und ohne Babylon.

export const G = 9.81;
export const PARK_HALF = 37.5;

// ---------------------------------------------------------------------
// Park
// ---------------------------------------------------------------------
const QP_ANGLE = (78 * Math.PI) / 180;
/** Elemente des Höhenfelds. Höhe an einer Stelle = Maximum aller Elemente (mind. 0). */
export const ELEMENTS = [
  // Quarterpipes an Nord- und Ostwand
  { id: 'qpN', type: 'qp', axis: 'z', sign: 1, base: 30, from: -38, to: 38, R: 3.0, deck: 5 },
  { id: 'qpE', type: 'qp', axis: 'x', sign: 1, base: 30, from: -38, to: 24, R: 3.0, deck: 5 },
  // Halfpipe im Süden (offen an beiden Enden)
  { id: 'hpN', type: 'qp', axis: 'z', sign: 1, base: -27, from: 2, to: 24, R: 3.0, deck: 1.6 },
  { id: 'hpS', type: 'qp', axis: 'z', sign: -1, base: -31, from: 2, to: 24, R: 3.0, deck: 4 },
  // Funbox in der Mitte: Kicker hoch, Plateau, Kicker runter
  { id: 'fbW', type: 'ramp', axis: 'x', sign: 1, base: -7, len: 2.4, H: 0.7, pow: 1.4, from: -2, to: 2 },
  { id: 'fbT', type: 'box', x0: -4.6, x1: 4.6, z0: -2, z1: 2, H: 0.7 },
  { id: 'fbE', type: 'ramp', axis: 'x', sign: -1, base: 7, len: 2.4, H: 0.7, pow: 1.4, from: -2, to: 2 },
  // Kicker
  { id: 'k1', type: 'ramp', axis: 'z', sign: 1, base: 14, len: 2.4, H: 0.85, pow: 1.8, from: -12, to: -8 },
  { id: 'k2', type: 'ramp', axis: 'x', sign: 1, base: 12, len: 2.4, H: 0.85, pow: 1.8, from: 8, to: 11 },
  // Ledges
  { id: 'l1', type: 'box', x0: -16, x1: -9, z0: -8.3, z1: -7.6, H: 0.45 },
  { id: 'l2', type: 'box', x0: 7.6, x1: 8.3, z0: 14, z1: 22, H: 0.5 },
  // Plattform im Westen mit Treppe (Süden) und Bank-Rampe (Norden)
  { id: 'plat', type: 'box', x0: -38, x1: -26, z0: -20, z1: 10, H: 1.4 },
  { id: 'stairs', type: 'stairs', axis: 'x', sign: 1, base: -26, n: 5, run: 0.7, H: 1.4, from: -20, to: -12 },
  { id: 'bank', type: 'ramp', axis: 'x', sign: -1, base: -17, len: 9, H: 1.4, pow: 1, from: 0, to: 10 },
];

export function elemHeight(e, x, z) {
  if (e.type === 'box') return x >= e.x0 && x <= e.x1 && z >= e.z0 && z <= e.z1 ? e.H : -1;
  const along = e.axis === 'x' ? x : z, across = e.axis === 'x' ? z : x;
  if (across < e.from || across > e.to) return -1;
  const d = (along - e.base) * e.sign;
  if (e.type === 'qp') {
    if (d < 0) return -1;
    const dmax = e.R * Math.sin(QP_ANGLE);
    if (d <= dmax) return e.R * (1 - Math.sqrt(Math.max(0, 1 - (d / e.R) ** 2)));
    return d <= dmax + e.deck ? e.R * (1 - Math.cos(QP_ANGLE)) : -1;
  }
  if (e.type === 'ramp') return d >= 0 && d <= e.len ? e.H * Math.pow(d / e.len, e.pow) : -1;
  if (e.type === 'stairs') {
    if (d < 0 || d >= e.n * e.run) return -1;
    const k = Math.floor(d / e.run);
    return e.H - (e.H / e.n) * (k + 1);
  }
  return -1;
}
export const qpTop = (e) => e.R * (1 - Math.cos(QP_ANGLE));
export const qpCoping = (e) => e.base + e.sign * e.R * Math.sin(QP_ANGLE);

export function heightAt(x, z) {
  let h = 0;
  for (const e of ELEMENTS) { const v = elemHeight(e, x, z); if (v > h) h = v; }
  return h;
}

/** Steigung; an Kanten wird die stetige Seite genommen. */
export function gradAt(x, z, e = 0.03) {
  const h = heightAt(x, z);
  const fx = (heightAt(x + e, z) - h) / e, bx = (h - heightAt(x - e, z)) / e;
  const fz = (heightAt(x, z + e) - h) / e, bz = (h - heightAt(x, z - e)) / e;
  return [Math.abs(fx) < Math.abs(bx) ? fx : bx, Math.abs(fz) < Math.abs(bz) ? fz : bz];
}

// Grindbare Linien: Rails (frei stehend) und Kanten (Ledges, Funbox, Plattform, Coping)
function line(a, b, kind, name) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len = Math.hypot(dx, dy, dz);
  return { a, b, kind, name, len, dir: [dx / len, dy / len, dz / len] };
}
export const RAILS = (() => {
  const out = [
    line([-21, 0.42, 23], [-7, 0.42, 23], 'rail', 'Flachrail'),
    line([19, 0.4, -9], [19, 0.4, 5], 'rail', 'Flachrail'),
    line([-3.8, 1.05, 0], [3.8, 1.05, 0], 'rail', 'Funbox-Rail'),
    // Treppengeländer
    line([-26.2, 1.95, -12.4], [-22.4, 0.55, -12.4], 'rail', 'Geländer'),
  ];
  const box = (e, name) => {
    if (e.x1 - e.x0 > 3) out.push(line([e.x0 + 0.1, e.H, e.z0], [e.x1 - 0.1, e.H, e.z0], 'ledge', name), line([e.x0 + 0.1, e.H, e.z1], [e.x1 - 0.1, e.H, e.z1], 'ledge', name));
    if (e.z1 - e.z0 > 3) out.push(line([e.x0, e.H, e.z0 + 0.1], [e.x0, e.H, e.z1 - 0.1], 'ledge', name), line([e.x1, e.H, e.z0 + 0.1], [e.x1, e.H, e.z1 - 0.1], 'ledge', name));
  };
  const byId = Object.fromEntries(ELEMENTS.map((e) => [e.id, e]));
  box(byId.l1, 'Ledge'); box(byId.l2, 'Ledge');
  out.push(line([-4.5, 0.7, -2], [4.5, 0.7, -2], 'ledge', 'Funbox'), line([-4.5, 0.7, 2], [4.5, 0.7, 2], 'ledge', 'Funbox'));
  out.push(line([-26, 1.4, -11.8], [-26, 1.4, -0.2], 'ledge', 'Plattform-Kante'));
  // Coping der Quarterpipes
  for (const id of ['qpN', 'qpE', 'hpN', 'hpS']) {
    const e = byId[id], c = qpCoping(e), y = qpTop(e);
    const a = e.axis === 'z' ? [e.from + 0.5, y, c] : [c, y, e.from + 0.5];
    const b = e.axis === 'z' ? [e.to - 0.5, y, c] : [c, y, e.to - 0.5];
    out.push(line(a, b, 'coping', 'Coping'));
  }
  return out;
})();

export const SPAWN = { x: 0, z: 14, heading: Math.PI };
/** Goldene Rollen (Sammelobjekte in der Session). */
export const ROLLS = [
  { x: -14, y: qpTop(ELEMENTS[0]) + 0.7, z: qpCoping(ELEMENTS[0]) - 0.25, hint: 'hoch über der Nord-Quarterpipe' },
  { x: 0, y: 1.9, z: 0, hint: 'über der Funbox-Rail' },
  { x: -10, y: 2.3, z: 19.5, hint: 'hinter dem Kicker' },
  { x: -24.3, y: 1.7, z: -12.4, hint: 'am Treppengeländer' },
  { x: 14, y: qpTop(ELEMENTS[2]) + 0.6, z: qpCoping(ELEMENTS[2]) - 0.25, hint: 'über der Halfpipe' },
];

// ---------------------------------------------------------------------
// Tricks & Upgrades
// ---------------------------------------------------------------------
export const FLIPS = {
  kickflip: { name: 'Kickflip', pts: 200, dur: 0.42, roll: 1, yaw: 0, pitch: 0 },
  heelflip: { name: 'Heelflip', pts: 200, dur: 0.42, roll: -1, yaw: 0, pitch: 0 },
  shove: { name: 'Pop Shove-it', pts: 150, dur: 0.36, roll: 0, yaw: 0.5, pitch: 0 },
  varial: { name: 'Varial Kickflip', pts: 300, dur: 0.5, roll: 1, yaw: 0.5, pitch: 0 },
  hardflip: { name: 'Hardflip', pts: 350, dur: 0.52, roll: 1, yaw: 0, pitch: 0.5 },
  treflip: { name: '360 Flip', pts: 450, dur: 0.6, roll: 1, yaw: 1, pitch: 0 },
};
export const GRABS = {
  indy: { name: 'Indy Grab', pts: 150, perSec: 150 },
  melon: { name: 'Melon Grab', pts: 150, perSec: 150 },
};
export const UPGRADES = {
  speed: { name: 'Tempo', desc: 'schneller anschieben', max: 5 },
  pop: { name: 'Pop', desc: 'höhere Ollies', max: 5 },
  spin: { name: 'Drehen', desc: 'schneller drehen in der Luft', max: 5 },
  balance: { name: 'Gleichgewicht', desc: 'ruhiger bei Grinds und Manuals', max: 5 },
};
export const upgradeCost = (lv) => 120 + lv * 110;
export const DECKS = [
  { id: 'holz', name: 'Ahorn natur', price: 0 },
  { id: 'streifen', name: 'Streifen', price: 150 },
  { id: 'flammen', name: 'Flammen', price: 300 },
  { id: 'schach', name: 'Schachbrett', price: 300 },
  { id: 'sterne', name: 'Sternennacht', price: 500 },
  { id: 'gold', name: 'Gold', price: 1200 },
];

export const maxPushSpeed = (up = {}) => 7.2 + 0.45 * (up.speed || 0);
export const popSpeed = (up = {}) => 3.7 + 0.18 * (up.pop || 0);
export const spinRate = (up = {}) => 6.2 + 0.6 * (up.spin || 0);
const balanceDrift = (up = {}) => 1.5 - 0.17 * (up.balance || 0);

// ---------------------------------------------------------------------
// Combo & Punkte
// ---------------------------------------------------------------------
export function newCombo() { return { list: [], base: 0 }; }
/** Trick zur Combo hinzufügen. Wiederholungen bringen immer weniger. */
export function addTrick(c, name, pts) {
  const rep = c.list.filter((t) => t.name === name).length;
  const p = Math.max(5, Math.round((pts * Math.pow(0.5, rep)) / 5) * 5);
  c.list.push({ name, pts: p });
  c.base += p;
  return p;
}
export const comboMult = (c) => c.list.length;
export const comboValue = (c) => c.base * comboMult(c);
export function spinName(deg) { return deg >= 180 ? `${deg}` : ''; }

/** Ziele: check(stats) → erreicht? */
export const GOALS = [
  { id: 's2k', text: '2.000 Punkte in einer Session', reward: 60, check: (s) => s.session >= 2000 },
  { id: 's8k', text: '8.000 Punkte in einer Session', reward: 120, check: (s) => s.session >= 8000 },
  { id: 's25k', text: '25.000 Punkte in einer Session', reward: 250, check: (s) => s.session >= 25000 },
  { id: 's60k', text: '60.000 Punkte in einer Session', reward: 500, check: (s) => s.session >= 60000 },
  { id: 'rolls', text: 'Alle 5 goldenen Rollen in einer Session', reward: 300, check: (s) => s.rolls >= 5 },
  { id: 'grind8', text: '8 m am Stück grinden', reward: 100, check: (s) => s.grindDist >= 8 },
  { id: 'spin540', text: 'Einen 540 landen', reward: 150, check: (s) => s.spin >= 540 },
  { id: 'combo6', text: 'Combo mit 6 Tricks', reward: 200, check: (s) => s.comboLen >= 6 },
  { id: 'manual5', text: '5 Sekunden Manual', reward: 100, check: (s) => s.manual >= 5 },
  { id: 'air1', text: '1 m hoch über die Kante (Quarterpipe)', reward: 150, check: (s) => s.vertAir >= 1 },
  { id: 'rail', text: 'Das Treppengeländer runtergrinden', reward: 150, check: (s) => s.handrail },
];
export const SESSION_TIME = 120;
export const sessionMoney = (score) => Math.floor(score / 100);

// ---------------------------------------------------------------------
// Fahrphysik
// ---------------------------------------------------------------------
export function newSkater(up = {}) {
  return {
    x: SPAWN.x, y: 0, z: SPAWN.z, vx: 0, vy: 0, vz: 0, heading: SPAWN.heading,
    mode: 'ground', pushT: 0, pushCool: 0, airT: 0, spin: 0, takeoffY: 0, maxY: 0, vert: null,
    flip: null, grab: null, grind: null, manual: null, bailT: 0, land: 0,
    safe: { x: SPAWN.x, z: SPAWN.z, heading: SPAWN.heading }, up,
  };
}
export const speed3 = (s) => Math.hypot(s.vx, s.vy, s.vz);
const fwd = (h) => [Math.sin(h), Math.cos(h)];

function bail(s, ev, reason) {
  s.mode = 'bail'; s.bailT = 1.7; s.flip = null; s.grab = null; s.grind = null; s.manual = null;
  ev.push({ type: 'bail', reason });
}

function goAir(s, ev, vy, kind) {
  s.mode = 'air'; s.vy = vy; s.airT = 0; s.spin = 0; s.takeoffY = s.y; s.maxY = s.y; s.manual = null;
  if (kind) ev.push({ type: kind });
}

function land(s, ev) {
  const [gx, gz] = gradAt(s.x, s.z);
  const n = [-gx, 1, -gz], nl = Math.hypot(...n);
  n[0] /= nl; n[1] /= nl; n[2] /= nl;
  const vn = s.vx * n[0] + s.vy * n[1] + s.vz * n[2];
  const safe = s.cheat && s.cheat.noBail;
  // Trick nicht fertig?
  if (!safe && s.flip && s.flip.t < s.flip.dur * 0.82) { s.y = heightAt(s.x, s.z); bail(s, ev, 'Trick nicht fertig'); return; }
  if (!safe && s.grab) { s.y = heightAt(s.x, s.z); bail(s, ev, 'Grab nicht losgelassen'); return; }
  if (!safe && -vn > 11) { s.y = heightAt(s.x, s.z); bail(s, ev, 'Zu hart gelandet'); return; }
  let tx = s.vx - vn * n[0], tz = s.vz - vn * n[2];
  const sp = Math.hypot(tx, tz);
  const [fx, fz] = fwd(s.heading);
  if (sp > 1.2) {
    const c = (tx * fx + tz * fz) / sp;
    if (!safe && Math.abs(c) < 0.62) { s.y = heightAt(s.x, s.z); bail(s, ev, 'Schief gelandet'); return; }
  }
  s.mode = 'ground'; s.y = heightAt(s.x, s.z); s.vx = tx; s.vz = tz; s.vy = 0; s.land = 0.25;
  const spinDeg = Math.round(Math.abs(s.spin) / Math.PI) * 180;
  ev.push({ type: 'land', spin: spinDeg, airT: s.airT, height: s.maxY - s.takeoffY, vert: s.vert, vertAir: s.vert ? s.maxY - s.vert.top : 0, flips: s.airFlips || 0 });
  s.flip = null; s.vert = null; s.airFlips = 0;
}

/** Rails, die beim Rollen im Weg stehen (nur freistehende Stangen). */
function railBlocks(s, nx, nz) {
  for (const r of RAILS) {
    if (r.kind !== 'rail') continue;
    const ax = r.a[0], az = r.a[2], bx = r.b[0], bz = r.b[2];
    const d1x = nx - s.x, d1z = nz - s.z, d2x = bx - ax, d2z = bz - az;
    const den = d1x * d2z - d1z * d2x;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((ax - s.x) * d2z - (az - s.z) * d2x) / den, u = ((ax - s.x) * d1z - (az - s.z) * d1x) / den;
    if (t < 0 || t > 1 || u < 0 || u > 1) continue;
    const ry = r.a[1] + (r.b[1] - r.a[1]) * u;
    if (ry - s.y > 0.2 && ry - s.y < 1.4) return true;
  }
  return false;
}

function tryGrind(s, ev, input) {
  if (s.vy > 2.5) return false;
  const [fx, fz] = fwd(s.heading);
  for (let i = 0; i < RAILS.length; i++) {
    const r = RAILS[i];
    const hx = r.b[0] - r.a[0], hz = r.b[2] - r.a[2], hl2 = hx * hx + hz * hz;
    const u = ((s.x - r.a[0]) * hx + (s.z - r.a[2]) * hz) / hl2;
    const ul = Math.sqrt(hl2);
    if (u * ul < 0.25 || (1 - u) * ul < 0.25) continue;
    const cx = r.a[0] + hx * u, cz = r.a[2] + hz * u, cy = r.a[1] + (r.b[1] - r.a[1]) * u;
    if (Math.hypot(s.x - cx, s.z - cz) > 0.5) continue;
    const dy = s.y - cy;
    if (dy < -0.3 || dy > 0.4 || s.prevY < cy - 0.08) continue;
    const rdx = hx / ul, rdz = hz / ul;
    const cosA = Math.abs(fx * rdx + fz * rdz);
    let name;
    if (cosA > 0.72) name = input.down ? '5-0' : input.up ? 'Nosegrind' : input.steer ? 'Crooked' : '50-50';
    else if (cosA < 0.5) name = r.kind === 'rail' ? 'Boardslide' : 'Lipslide';
    else continue;
    if (r.kind === 'coping' && s.vert) continue; // aus der Vert-Luft nicht ins Coping
    let sp = s.vx * r.dir[0] + s.vy * r.dir[1] + s.vz * r.dir[2];
    const hs = s.vx * rdx + s.vz * rdz;
    if (Math.abs(sp) < 1.6) sp = (Math.sign(hs) || 1) * 1.6;
    s.mode = 'grind';
    s.grind = { rail: i, t: u * r.len, s: sp, bal: (Math.random() - 0.5) * 0.2, time: 0, dist: 0, name: name + (r.kind === 'coping' ? ' (Coping)' : '') };
    s.flip = null; s.vert = null;
    if (s.grab) s.grab = null;
    ev.push({ type: 'grindStart', name: s.grind.name, kind: r.kind, rail: i });
    return true;
  }
  return false;
}

/**
 * Ein Physikschritt (dt ≈ 1/120 s).
 * input: { steer -1..1, push, brake, ollie (gedrückt in diesem Schritt), up, down, flip (Trick-ID), grab (ID oder null), manual }
 * Gibt eine Liste von Ereignissen zurück (ollie, land, bail, push, grindStart, grindEnd, manualStart, …).
 */
export function stepSkater(s, input, dt) {
  const ev = [];
  const up = s.up || {};
  const cheat = s.cheat || {};
  const g = G * (cheat.grav || 1);
  s.prevY = s.y;
  s.pushCool = Math.max(0, s.pushCool - dt);
  s.land = Math.max(0, s.land - dt);

  if (s.mode === 'bail') {
    s.bailT -= dt;
    const k = Math.exp(-dt * 2.5);
    s.vx *= k; s.vz *= k; s.vy = 0;
    const nx = s.x + s.vx * dt, nz = s.z + s.vz * dt;
    if (Math.abs(heightAt(nx, nz) - s.y) < 0.3) { s.x = nx; s.z = nz; }
    s.y = heightAt(s.x, s.z);
    if (s.bailT <= 0) {
      const [gx, gz] = gradAt(s.x, s.z);
      if (Math.hypot(gx, gz) > 0.15) { s.x = s.safe.x; s.z = s.safe.z; s.heading = s.safe.heading; }
      s.y = heightAt(s.x, s.z); s.vx = s.vz = s.vy = 0; s.mode = 'ground';
      ev.push({ type: 'recover' });
    }
    return ev;
  }

  if (s.mode === 'grind') {
    const gr = s.grind, r = RAILS[gr.rail];
    gr.s += -g * r.dir[1] * dt;
    gr.s -= Math.sign(gr.s) * (r.kind === 'rail' ? 0.6 : 1.1) * dt;
    gr.t += gr.s * dt; gr.time += dt; gr.dist += Math.abs(gr.s) * dt;
    // Gleichgewicht: kippt von allein, mit Lenken ausgleichen
    gr.bal += (gr.bal * balanceDrift(up) + (Math.random() - 0.5) * 1.6 + (input.steer || 0) * 2.8) * dt;
    s.x = r.a[0] + r.dir[0] * gr.t; s.y = r.a[1] + r.dir[1] * gr.t; s.z = r.a[2] + r.dir[2] * gr.t;
    s.vx = r.dir[0] * gr.s; s.vy = r.dir[1] * gr.s; s.vz = r.dir[2] * gr.s;
    if (cheat.noBail) gr.bal = Math.max(-0.9, Math.min(0.9, gr.bal));
    if (Math.abs(gr.bal) > 1) { ev.push({ type: 'grindEnd', name: gr.name, time: gr.time, dist: gr.dist, rail: gr.rail }); s.grind = null; bail(s, ev, 'Gleichgewicht verloren'); return ev; }
    const end = gr.t < 0 || gr.t > r.len;
    if (input.ollie || end || Math.abs(gr.s) < 0.25) {
      ev.push({ type: 'grindEnd', name: gr.name, time: gr.time, dist: gr.dist, rail: gr.rail });
      s.grind = null;
      goAir(s, ev, s.vy + (input.ollie ? popSpeed(up) * 0.85 : 0.4), input.ollie ? 'ollie' : null);
      // vom Coping ein Stück nach innen springen, damit man auf der Rampe landet
      if (r.kind === 'coping') {
        const [gx, gz] = gradAt(s.x - r.dir[2] * 0.3, s.z + r.dir[0] * 0.3);
        const gl = Math.hypot(gx, gz) || 1;
        s.vx -= (gx / gl) * 1.2; s.vz -= (gz / gl) * 1.2;
      }
    }
    return ev;
  }

  if (s.mode === 'air') {
    s.vy -= g * dt;
    const ox = s.x, oz = s.z;
    s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
    s.airT += dt; s.maxY = Math.max(s.maxY, s.y);
    const rot = (input.steer || 0) * spinRate(up) * dt;
    s.heading += rot; s.spin += rot;
    // Flip-Tricks
    if (s.flip) { s.flip.t += dt; if (s.flip.t >= s.flip.dur) { ev.push({ type: 'flipDone', id: s.flip.id }); s.flip = null; } }
    if (!s.flip && input.flip && FLIPS[input.flip] && !s.grab) { s.flip = { id: input.flip, t: 0, dur: FLIPS[input.flip].dur }; s.airFlips = (s.airFlips || 0) + 1; ev.push({ type: 'flip', id: input.flip }); }
    // Grabs (halten)
    if (input.grab && !s.flip && GRABS[input.grab]) { if (!s.grab) { s.grab = { id: input.grab, t: 0 }; ev.push({ type: 'grab', id: input.grab }); } s.grab.t += dt; }
    else if (s.grab) { ev.push({ type: 'grabEnd', id: s.grab.id, t: s.grab.t }); s.grab = null; }
    // Parkgrenzen
    if (Math.abs(s.x) > PARK_HALF) { s.x = Math.sign(s.x) * PARK_HALF; s.vx *= -0.3; }
    if (Math.abs(s.z) > PARK_HALF) { s.z = Math.sign(s.z) * PARK_HALF; s.vz *= -0.3; }
    if (tryGrind(s, ev, input)) return ev;
    const h = heightAt(s.x, s.z);
    if (s.y <= h) {
      if (h - s.y > 0.4 && h - s.prevY > 0.25) {
        // gegen eine Seitenwand geflogen: zurück, weiter fallen
        s.x = ox; s.z = oz; s.vx *= -0.25; s.vz *= -0.25;
        if (s.y <= heightAt(s.x, s.z)) land(s, ev);
      } else land(s, ev);
    }
    return ev;
  }

  // ----- am Boden -----
  const [gx, gz] = gradAt(s.x, s.z);
  const steep = Math.hypot(gx, gz);
  // Lenken: Brett und Geschwindigkeit drehen gemeinsam
  const steer = (input.steer || 0) * (s.manual ? 1.2 : 2.3) * dt;
  s.heading += steer;
  const cs = Math.cos(steer), sn = Math.sin(steer);
  [s.vx, s.vz] = [s.vx * cs + s.vz * sn, -s.vx * sn + s.vz * cs];
  const [fx, fz] = fwd(s.heading);
  const along = s.vx * fx + s.vz * fz, lat = s.vx * fz - s.vz * fx;
  const dir = Math.abs(along) > 0.3 ? Math.sign(along) : 1; // 1 = vorwärts, −1 = fakie
  // Anschieben
  const sp3 = Math.hypot(s.vx, s.vz, s.vx * gx + s.vz * gz);
  if (input.push && s.pushCool <= 0 && steep < 0.35 && !s.manual && sp3 < maxPushSpeed(up)) { s.pushT = 0.3; s.pushCool = 0.55; ev.push({ type: 'push' }); }
  let ax = 0, az = 0;
  // Pumpen: in der Rundung Schwung holen (Anschieben gedrückt halten)
  if (input.push && steep > 0.25 && steep < 2.4 && (s.vx * gx + s.vz * gz) < -0.5) {
    const v = Math.hypot(s.vx, s.vz) || 1;
    ax += (s.vx / v) * 2.4; az += (s.vz / v) * 2.4;
    s.pumping = true;
  } else s.pumping = false;
  if (s.pushT > 0) { s.pushT -= dt; const a = sp3 < maxPushSpeed(up) ? 5 : 0; ax += fx * dir * a; az += fz * dir * a; }
  // Schwerkraft auf dem Höhenfeld (Perle auf der Fläche), inkl. Krümmung
  const vh = Math.hypot(s.vx, s.vz);
  let curv = 0;
  if (vh > 0.05) {
    const ux = s.vx / vh, uz = s.vz / vh, e = 0.06, h0 = heightAt(s.x, s.z);
    const hp = heightAt(s.x + ux * e, s.z + uz * e), hm = heightAt(s.x - ux * e, s.z - uz * e);
    const d2 = (hp - 2 * h0 + hm) / (e * e);
    if (Math.abs(hp - h0) < 0.5 && Math.abs(h0 - hm) < 0.5) curv = d2 * vh * vh;
  }
  const k = (g + curv) / (1 + gx * gx + gz * gz);
  ax -= k * gx; az -= k * gz;
  s.vx += ax * dt; s.vz += az * dt;
  // Seitlich rutscht das Brett kaum
  {
    const al = s.vx * fx + s.vz * fz, la = (s.vx * fz - s.vz * fx) * Math.exp(-dt * 14);
    s.vx = fx * al + fz * la; s.vz = fz * al - fx * la;
  }
  void lat;
  // Rollwiderstand, Luft, Bremse
  {
    const v = Math.hypot(s.vx, s.vz);
    if (v > 1e-4) {
      const dec = (0.012 * g + 0.006 * v * v + (input.brake ? 3.2 : 0)) * dt / Math.sqrt(1 + (s.vx * gx + s.vz * gz) ** 2 / (v * v));
      const nv = Math.max(0, v - dec);
      s.vx *= nv / v; s.vz *= nv / v;
    }
  }
  // Manual
  if (input.manual && steep < 0.6 && Math.hypot(s.vx, s.vz) > 1) {
    if (!s.manual) { s.manual = { bal: (Math.random() - 0.5) * 0.2, time: 0 }; ev.push({ type: 'manualStart' }); }
    const m = s.manual;
    m.time += dt;
    if (cheat.noBail) m.bal = Math.max(-0.9, Math.min(0.9, m.bal));
    m.bal += (m.bal * balanceDrift(up) + (Math.random() - 0.5) * 1.4 + ((input.up ? 1 : 0) - (input.down ? 1 : 0)) * 2.6) * dt;
    if (Math.abs(m.bal) > 1) { ev.push({ type: 'manualEnd', time: m.time }); bail(s, ev, 'Manual verloren'); return ev; }
  } else if (s.manual) { ev.push({ type: 'manualEnd', time: s.manual.time }); s.manual = null; }

  // Bewegen
  const vy0 = s.vx * gx + s.vz * gz;
  let nx = s.x + s.vx * dt, nz = s.z + s.vz * dt;
  if (Math.abs(nx) > PARK_HALF || Math.abs(nz) > PARK_HALF) {
    if (Math.abs(nx) > PARK_HALF) s.vx *= -0.3;
    if (Math.abs(nz) > PARK_HALF) s.vz *= -0.3;
    nx = Math.max(-PARK_HALF, Math.min(PARK_HALF, nx)); nz = Math.max(-PARK_HALF, Math.min(PARK_HALF, nz));
  }
  if (railBlocks(s, nx, nz)) {
    const v = Math.hypot(s.vx, s.vz);
    if (v > 2.2 && !cheat.noBail) { bail(s, ev, 'An der Stange hängen geblieben'); return ev; }
    s.vx *= -0.3; s.vz *= -0.3; return ev;
  }
  const h1 = heightAt(nx, nz), expect = s.y + vy0 * dt;
  if (h1 - expect > 0.12) {
    // Wand / Kante: abprallen
    const v = Math.hypot(s.vx, s.vz);
    if (v > 3.5 && !cheat.noBail) { bail(s, ev, 'Gegen die Kante gefahren'); return ev; }
    s.vx *= -0.3; s.vz *= -0.3;
    return ev;
  }
  // Abheben: Boden fällt weg, oder die Fläche krümmt sich stärker weg, als die Schwerkraft nachziehen kann
  const [gx1, gz1] = gradAt(nx, nz);
  const vy1 = s.vx * gx1 + s.vz * gz1;
  if (expect - h1 > 0.035 || ((vy0 - vy1) / dt > g * 1.05 && vy0 > 0.4)) {
    // Boden fällt weg (Kicker-Ende, Kante, Coping): abheben
    if (steep > 2.4 && vy0 > 0) {
      // Vert: senkrecht hoch, landet wieder auf derselben Rampe
      const gl = steep, ux = gx / gl, uz = gz / gl;
      const out = s.vx * ux + s.vz * uz;
      s.vx -= ux * (out + 0.2); s.vz -= uz * (out + 0.2);
      s.vert = { top: s.y, ux, uz };
      goAir(s, ev, vy0, 'vert');
      return ev;
    }
    s.x = nx; s.z = nz;
    goAir(s, ev, vy0, 'drop');
    return ev;
  }
  s.x = nx; s.z = nz; s.y = h1;
  if (steep < 0.05 && s.y < 0.05) s.safe = { x: s.x, z: s.z, heading: s.heading };
  // Ollie
  if (input.ollie) {
    const [gx2, gz2] = gradAt(s.x, s.z);
    const vys = s.vx * gx2 + s.vz * gz2;
    const pop = popSpeed(up) * (s.manual ? 0.9 : 1);
    if (s.manual) { ev.push({ type: 'manualEnd', time: s.manual.time }); s.manual = null; }
    goAir(s, ev, vys + pop, 'ollie');
    if (Math.hypot(gx2, gz2) > 2.4) {
      const gl = Math.hypot(gx2, gz2), ux = gx2 / gl, uz = gz2 / gl;
      s.vert = { top: s.y, ux, uz };
    }
  }
  return ev;
}
