// Achterbahn-Simulator – Client (Babylon.js). Strecke, Physik und Bewertung: /shared/coaster.js
import {
  PIECES, PIECE_IDS, TEMPLATES, GOALS, CARS, CAR_GAP, START, AREA,
  buildTrack, checkAdd, pointAt, newTrain, stepTrain, rateRide, simulateRide,
} from '/shared/coaster.js';
import { setupAdmin } from '/admin.js';
import { createRainbow, confetti, fireworks } from '/adminFx.js';

const B = window.BABYLON;
const V3 = B.Vector3, Q4 = B.Quaternion, C3 = B.Color3;
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const isTouch = matchMedia('(pointer: coarse)').matches;
if (isTouch) document.body.classList.add('touch');
const fmt = (n) => Math.round(n).toLocaleString('de-DE');
const fmt1 = (n) => n.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const v3 = (a) => new V3(a[0], a[1], a[2]);
// Drehung, bei der +Z nach „vorne“ (F) und +Y nach „oben“ (U) zeigt
function lookQuat(F, U) {
  const f = F.normalizeToNew();
  const r = V3.Cross(U, f).normalize();
  const u = V3.Cross(f, r);
  return Q4.FromRotationMatrix(B.Matrix.FromValues(r.x, r.y, r.z, 0, u.x, u.y, u.z, 0, f.x, f.y, f.z, 0, 0, 0, 0, 1));
}

// =====================================================================
// Spielstand
// =====================================================================
const DEFAULT = { money: 300, unlocked: [], track: [], tpl: null, goals: {}, best: 0, rides: 0, color: '#e0294f' };
let save;
try { save = { ...DEFAULT, ...JSON.parse(localStorage.getItem('ab_save') || '{}') }; } catch { save = { ...DEFAULT }; }
save.goals = save.goals || {};
save.unlocked = Array.isArray(save.unlocked) ? save.unlocked : [];
save.track = Array.isArray(save.track) ? save.track.filter((id) => PIECES[id] && !PIECES[id].hidden) : [];
const persist = () => { try { localStorage.setItem('ab_save', JSON.stringify(save)); } catch {} };
const setting = (k, d) => { try { return localStorage.getItem('ab_' + k) || d; } catch { return d; } };
const setSetting = (k, v) => { try { localStorage.setItem('ab_' + k, v); } catch {} };
const QUAL = setting('quality', isTouch ? 'low' : 'medium');
let soundOn = setting('sound', 'on') === 'on';
const isUnlocked = (id) => PIECES[id].cost === 0 || save.unlocked.includes(id) || cheat.all;

// Admin-Kräfte
const cheat = { grav: 1, rocket: false, noStuck: false, time: 1, all: false, bigHeads: false, night: false };

// =====================================================================
// Engine & Szene
// =====================================================================
const canvas = $('c');
const engine = new B.Engine(canvas, true, { stencil: false, antialias: true, powerPreference: 'high-performance' }, true);
engine.setHardwareScalingLevel(QUAL === 'low' ? Math.max(1, 1.4 / devicePixelRatio) : 1 / Math.min(devicePixelRatio, QUAL === 'high' ? 2 : 1.3));
addEventListener('resize', () => engine.resize());
const scene = new B.Scene(engine);
scene.skipPointerMovePicking = true;
const FOG = new C3(0.78, 0.84, 0.92);
scene.fogMode = B.Scene.FOGMODE_EXP2; scene.fogDensity = 0.0022; scene.fogColor = FOG;
scene.clearColor = new B.Color4(FOG.r, FOG.g, FOG.b, 1);

const SUN_DIR = new V3(-0.5, -0.7, 0.45).normalize();
const sky = new B.SkyMaterial('sky', scene);
sky.backFaceCulling = false; sky.useSunPosition = true; sky.sunPosition = SUN_DIR.scale(-500);
sky.turbidity = 5; sky.rayleigh = 1.6; sky.mieCoefficient = 0.005; sky.luminance = 1;
const skybox = B.MeshBuilder.CreateBox('skybox', { size: 2400 }, scene);
skybox.material = sky; skybox.infiniteDistance = true; skybox.applyFog = false; skybox.isPickable = false;

const hemi = new B.HemisphericLight('hemi', new V3(0, 1, 0), scene);
hemi.intensity = 0.65; hemi.groundColor = new C3(0.35, 0.4, 0.3);
const sun = new B.DirectionalLight('sun', SUN_DIR, scene);
sun.intensity = 1.6; sun.position = SUN_DIR.scale(-200);
let shadows = null;
if (QUAL !== 'low') {
  shadows = new B.ShadowGenerator(QUAL === 'high' ? 2048 : 1024, sun);
  shadows.usePercentageCloserFiltering = true; shadows.bias = 0.002; shadows.normalBias = 0.02;
  sun.autoCalcShadowZBounds = true;
}

const mat = (name, hex, spec = 0.1, emissive = null) => {
  const m = new B.StandardMaterial(name, scene);
  m.diffuseColor = C3.FromHexString(hex); m.specularColor = new C3(spec, spec, spec);
  if (emissive) m.emissiveColor = C3.FromHexString(emissive);
  return m;
};

// --- Boden ---
function grassTexture() {
  const t = new B.DynamicTexture('grass', { width: 256, height: 256 }, scene, true);
  const ctx = t.getContext();
  ctx.fillStyle = '#4f8a3a'; ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5000; i++) {
    const g = 110 + Math.random() * 70;
    ctx.fillStyle = `rgba(${g * 0.45 | 0},${g | 0},${g * 0.3 | 0},0.35)`;
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2 + Math.random() * 3);
  }
  t.update(); t.wrapU = t.wrapV = B.Texture.WRAP_ADDRESSMODE;
  t.uScale = t.vScale = 90;
  return t;
}
const ground = B.MeshBuilder.CreateGround('ground', { width: 1400, height: 1400 }, scene);
const groundMat = new B.StandardMaterial('groundMat', scene);
groundMat.diffuseTexture = grassTexture(); groundMat.specularColor = C3.Black();
ground.material = groundMat; ground.receiveShadows = true; ground.isPickable = false;

// Bauplatz-Rand (heller Weg)
const pathMat = mat('path', '#d8c9a3');
for (const [x, z, w, d] of [[0, AREA + 3, AREA * 2 + 12, 5], [0, -AREA - 3, AREA * 2 + 12, 5], [AREA + 3, 0, 5, AREA * 2 + 12], [-AREA - 3, 0, 5, AREA * 2 + 12]]) {
  const p = B.MeshBuilder.CreateBox('weg', { width: w, height: 0.06, depth: d }, scene);
  p.position.set(x, 0.03, z); p.material = pathMat; p.receiveShadows = true; p.isPickable = false;
}
// See
const lake = B.MeshBuilder.CreateDisc('see', { radius: 60, tessellation: 48 }, scene);
lake.rotation.x = Math.PI / 2; lake.position.set(AREA + 90, 0.05, 40);
lake.material = mat('wasser', '#3f86c8', 0.8); lake.material.alpha = 0.92; lake.isPickable = false;

// Bäume rund um den Bauplatz
function seeded(seed) { let s = seed; return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646; }
{
  const rnd = seeded(7);
  const trunk = B.MeshBuilder.CreateCylinder('stamm', { height: 1, diameter: 0.5, tessellation: 6 }, scene);
  trunk.material = mat('stammMat', '#6b4a2b');
  const crown = B.MeshBuilder.CreateCylinder('krone', { height: 1, diameterTop: 0, diameterBottom: 1, tessellation: 7 }, scene);
  crown.material = mat('kroneMat', '#2f6b2a');
  const mt = [], mc = [];
  for (let i = 0; i < 320; i++) {
    const a = rnd() * Math.PI * 2, r = AREA + 18 + rnd() * 260;
    const x = Math.cos(a) * r * (0.9 + rnd() * 0.2), z = Math.sin(a) * r;
    if (Math.hypot(x - lake.position.x, z - lake.position.z) < 68) continue;
    if (Math.max(Math.abs(x), Math.abs(z)) < AREA + 12) continue;
    const h = 5 + rnd() * 7, w = 3 + rnd() * 3;
    mt.push(B.Matrix.Compose(new V3(0.6, h * 0.4, 0.6), Q4.Identity(), new V3(x, h * 0.2, z)));
    mc.push(B.Matrix.Compose(new V3(w, h, w), Q4.Identity(), new V3(x, h * 0.4 + h * 0.5, z)));
  }
  const buf = (list) => { const f = new Float32Array(list.length * 16); list.forEach((m, i) => m.copyToArray(f, i * 16)); return f; };
  trunk.thinInstanceSetBuffer('matrix', buf(mt), 16, true);
  crown.thinInstanceSetBuffer('matrix', buf(mc), 16, true);
  trunk.isPickable = crown.isPickable = false;
}

// Riesenrad in der Ferne
const wheel = new B.TransformNode('riesenrad', scene);
{
  wheel.position.set(-AREA - 70, 28, -60);
  const steel = mat('stahl', '#e8e8f0', 0.5);
  const ring = B.MeshBuilder.CreateTorus('ring', { diameter: 50, thickness: 0.8, tessellation: 48 }, scene);
  ring.rotation.z = Math.PI / 2; ring.parent = wheel; ring.material = steel;
  const colors = ['#ff4a5a', '#ffb020', '#3fd0ff', '#6dff8f', '#b27aff', '#ff7ad9'];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const sp = B.MeshBuilder.CreateBox('speiche', { width: 0.3, height: 25, depth: 0.3 }, scene);
    sp.parent = wheel; sp.rotation.x = a; sp.position.set(0, Math.cos(a) * 12.5, Math.sin(a) * 12.5); sp.material = steel;
    const gond = B.MeshBuilder.CreateBox('gondel', { width: 2.2, height: 2, depth: 2 }, scene);
    gond.parent = wheel; gond.position.set(0, Math.cos(a) * 25, Math.sin(a) * 25);
    gond.material = mat('g' + i, colors[i % colors.length]);
  }
  for (const s of [-1, 1]) {
    const leg = B.MeshBuilder.CreateCylinder('bein', { height: 32, diameter: 0.8 }, scene);
    leg.position.set(wheel.position.x + s * 2, 14, wheel.position.z - 8); leg.rotation.x = 0.28; leg.material = steel;
    const leg2 = leg.clone('bein2'); leg2.position.z = wheel.position.z + 8; leg2.rotation.x = -0.28;
  }
}

// Station mit Dach und Schild
{
  const len = 16, z0 = START.z + len / 2;
  const plat = B.MeshBuilder.CreateBox('bahnsteig', { width: 3, height: 1.0, depth: len + 2 }, scene);
  plat.position.set(START.x - 2.4, 0.5, z0); plat.material = mat('platMat', '#9a8f80'); plat.receiveShadows = true;
  const roofMat = mat('dach', '#c0392b');
  const roof = B.MeshBuilder.CreateBox('dach', { width: 7, height: 0.3, depth: len + 4 }, scene);
  roof.position.set(START.x - 0.8, 5.2, z0); roof.material = roofMat;
  for (const dz of [-len / 2 - 1, len / 2 + 1]) for (const dx of [-3.6, 2.4]) {
    const post = B.MeshBuilder.CreateCylinder('pfosten', { height: 4.6, diameter: 0.25 }, scene);
    post.position.set(START.x + dx, 2.8, z0 + dz); post.material = mat('pfostenMat', '#eeeeee');
  }
  const sign = B.MeshBuilder.CreatePlane('schild', { width: 8, height: 1.6, sideOrientation: B.Mesh.DOUBLESIDE }, scene);
  sign.position.set(START.x - 0.8, 6.3, START.z - 1.5);
  const st = new B.DynamicTexture('schildTex', { width: 512, height: 100 }, scene, true);
  const c = st.getContext();
  c.fillStyle = '#1b1f3a'; c.fillRect(0, 0, 512, 100);
  c.fillStyle = '#ffd34a'; c.font = 'bold 58px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText('ACHTERBAHN', 256, 52); st.update();
  const sm = new B.StandardMaterial('schildMat', scene); sm.diffuseTexture = st; sm.emissiveColor = new C3(0.5, 0.5, 0.5);
  sign.material = sm;
}

// =====================================================================
// Strecke zeichnen
// =====================================================================
const railMat = mat('schiene', '#ff8a1c', 0.4);
const spineMat = mat('rueckgrat', '#2b5fae', 0.3);
const tieMat = mat('schwelle', '#3a3f4a');
const supportMat = mat('stuetze', '#e9e9ee', 0.2);
const chainMat = mat('kette', '#1a1a1a', 0.6);
const boostMat = mat('booster', '#ffd21f', 0.3, '#5a4400');
const brakeMat = mat('bremseMat', '#d83a2a', 0.3, '#300000');
const endMat = mat('endeMat', '#ff4a3a', 0.2);
let trackRoot = null;
let cursor = null;

function frameMatrix(p, sx, sy, sz, off) {
  const R = p.R, U = p.U, F = p.F;
  const px = p.x + R[0] * off[0] + U[0] * off[1] + F[0] * off[2];
  const py = p.y + R[1] * off[0] + U[1] * off[1] + F[1] * off[2];
  const pz = p.z + R[2] * off[0] + U[2] * off[1] + F[2] * off[2];
  return [R[0] * sx, R[1] * sx, R[2] * sx, 0, U[0] * sy, U[1] * sy, U[2] * sy, 0, F[0] * sz, F[1] * sz, F[2] * sz, 0, px, py, pz, 1];
}
function thin(mesh, list) {
  if (!list.length) { mesh.setEnabled(false); return mesh; }
  mesh.thinInstanceSetBuffer('matrix', new Float32Array(list.flat()), 16, true);
  mesh.isPickable = false;
  return mesh;
}

function renderTrack(track, nUser) {
  trackRoot?.dispose(false, false);
  trackRoot = new B.TransformNode('strecke', scene);
  const S = track.samples;
  const stopAt = track.ends[nUser] ?? S.length - 1; // ab hier Endbremse
  const path = (off, up, from = 0, to = S.length - 1) => {
    const out = [];
    for (let i = from; i <= to; i += 2) { const p = S[i]; out.push(new V3(p.x + p.R[0] * off + p.U[0] * up, p.y + p.R[1] * off + p.U[1] * up, p.z + p.R[2] * off + p.U[2] * up)); }
    const p = S[to];
    if ((to - from) % 2) out.push(new V3(p.x + p.R[0] * off + p.U[0] * up, p.y + p.R[1] * off + p.U[1] * up, p.z + p.R[2] * off + p.U[2] * up));
    return out;
  };
  const tube = (name, pts, radius, m) => {
    if (pts.length < 2) return null;
    const t = B.MeshBuilder.CreateTube(name, { path: pts, radius, tessellation: 8, cap: B.Mesh.CAP_ALL }, scene);
    t.material = m; t.parent = trackRoot; t.isPickable = false;
    return t;
  };
  tube('schieneL', path(-0.55, 0, 0, stopAt), 0.08, railMat);
  tube('schieneR', path(0.55, 0, 0, stopAt), 0.08, railMat);
  tube('rueckgrat', path(0, -0.45, 0, stopAt), 0.2, spineMat);
  if (stopAt < S.length - 1) {
    tube('endeL', path(-0.55, 0, stopAt, S.length - 1), 0.08, endMat);
    tube('endeR', path(0.55, 0, stopAt, S.length - 1), 0.08, endMat);
    tube('endeM', path(0, -0.45, stopAt, S.length - 1), 0.2, endMat);
  }

  // Schwellen, Kette, Booster- und Bremsflossen
  const ties = [], chain = [], boost = [], brake = [];
  for (let i = 0; i < S.length; i += 6) ties.push(frameMatrix(S[i], 1.25, 0.1, 0.18, [0, -0.12, 0]));
  for (let i = 0; i < S.length; i++) {
    const p = S[i];
    if (p.kind === 'lift' && i % 2 === 0) chain.push(frameMatrix(p, 0.22, 0.06, 0.42, [0, 0.02, 0]));
    if (p.kind === 'boost' && i % 3 === 0) boost.push(frameMatrix(p, 0.08, 0.3, 0.6, [0, 0.1, 0]));
    if ((p.kind === 'brake' || p.kind === 'final') && i % 3 === 0) brake.push(frameMatrix(p, 0.08, 0.28, 0.6, [0, 0.08, 0]));
  }
  const tie = B.MeshBuilder.CreateBox('schwelle', { size: 1 }, scene); tie.material = tieMat; tie.parent = trackRoot; thin(tie, ties);
  const ch = B.MeshBuilder.CreateBox('kette', { size: 1 }, scene); ch.material = chainMat; ch.parent = trackRoot; thin(ch, chain);
  const bo = B.MeshBuilder.CreateBox('boost', { size: 1 }, scene); bo.material = boostMat; bo.parent = trackRoot; thin(bo, boost);
  const br = B.MeshBuilder.CreateBox('bremse', { size: 1 }, scene); br.material = brakeMat; br.parent = trackRoot; thin(br, brake);

  // Stützen bis zum Boden
  const sup = [], feet = [];
  let last = -99;
  for (let i = 0; i < S.length; i++) {
    const p = S[i];
    if (i - last < 28 || p.piece === 0) continue;
    if (p.U[1] < 0.6 || p.y < 1.6) continue;
    const top = p.y - 0.6;
    last = i;
    sup.push(Array.from(B.Matrix.Compose(new V3(1, top, 1), Q4.Identity(), new V3(p.x - p.U[0] * 0.6, top / 2, p.z - p.U[2] * 0.6)).asArray()));
    feet.push(Array.from(B.Matrix.Compose(new V3(1, 1, 1), Q4.Identity(), new V3(p.x - p.U[0] * 0.6, 0.15, p.z - p.U[2] * 0.6)).asArray()));
  }
  const col = B.MeshBuilder.CreateCylinder('stuetze', { height: 1, diameter: 0.36, tessellation: 8 }, scene);
  col.material = supportMat; col.parent = trackRoot; thin(col, sup);
  const foot = B.MeshBuilder.CreateBox('fuss', { width: 0.9, height: 0.3, depth: 0.9 }, scene);
  foot.material = supportMat; foot.parent = trackRoot; thin(foot, feet);
}

// Pfeil am Ende der Bahn: hier wird angebaut
function makeCursor() {
  const n = new B.TransformNode('cursor', scene);
  const cone = B.MeshBuilder.CreateCylinder('pfeil', { height: 2, diameterTop: 0, diameterBottom: 1.4, tessellation: 12 }, scene);
  cone.rotation.x = Math.PI / 2; cone.position.z = 1.5; cone.parent = n;
  const ring = B.MeshBuilder.CreateTorus('ring', { diameter: 3.2, thickness: 0.18, tessellation: 32 }, scene);
  ring.parent = n; ring.rotation.x = Math.PI / 2;
  const m = mat('cursorMat', '#6dff8f', 0, '#2a9a40'); m.alpha = 0.85;
  cone.material = ring.material = m; cone.isPickable = ring.isPickable = false;
  return n;
}
cursor = makeCursor();

let preview = null;
const previewMat = mat('vorschau', '#6dff8f', 0, '#2a9a40'); previewMat.alpha = 0.45;
function showPreview(id) {
  hidePreview();
  if (mode !== 'build') return;
  const err = isUnlocked(id) ? checkAdd(save.track, id) : null;
  if (!isUnlocked(id)) { setCheck(`🔒 ${PIECES[id].name}: ${fmt(PIECES[id].cost)} € zum Freischalten`, ''); return; }
  if (err) { setCheck('❌ ' + err, 'bad'); return; }
  const t = buildTrack([...save.track, id], { bank: false });
  const n = save.track.length;
  const S = t.samples, a = t.ends[n], b = t.ends[n + 1];
  const pts = [];
  for (let i = a; i <= b; i += 2) pts.push(new V3(S[i].x, S[i].y, S[i].z));
  if (pts.length > 1) {
    preview = B.MeshBuilder.CreateTube('vorschau', { path: pts, radius: 0.7, tessellation: 10 }, scene);
    preview.material = previewMat; preview.isPickable = false;
  }
  setCheck(`${PIECES[id].icon} ${PIECES[id].name}: ${PIECES[id].desc}`, '');
}
function hidePreview() { preview?.dispose(); preview = null; }

// =====================================================================
// Zug
// =====================================================================
const SKIN = ['#f1c7a0', '#d9a477', '#a86f45', '#6e4529', '#ffdcbc'];
const SHIRT = ['#2c7be5', '#ffb020', '#6dff8f', '#b27aff', '#ff4a5a', '#ffffff', '#30c0b0'];
const bodyMat = mat('wagen', save.color, 0.5);
const darkMat = mat('dunkel', '#22252c', 0.3);
const seatMat = mat('sitz', '#151820', 0.1);
const barMat = mat('buegel', '#ffd34a', 0.5);
const cars = [];
function makeCar(i) {
  const root = new B.TransformNode('wagen' + i, scene);
  const parts = [];
  const box = (w, h, d, x, y, z, m, name = 'teil') => {
    const b = B.MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene);
    b.position.set(x, y, z); b.material = m; b.parent = root; parts.push(b); return b;
  };
  box(1.3, 0.25, 1.7, 0, 0.12, 0, darkMat); // Fahrgestell
  box(1.55, 0.5, 2.1, 0, 0.5, 0, bodyMat); // Wagen
  if (i === 0) {
    const nose = box(1.55, 0.45, 0.7, 0, 0.62, 1.25, bodyMat);
    nose.rotation.x = -0.35;
    const lamp = B.MeshBuilder.CreateSphere('lampe', { diameter: 0.25 }, scene);
    lamp.parent = root; lamp.position.set(0, 0.6, 1.55); lamp.material = mat('lampeMat', '#ffffcc', 0, '#ffffaa');
  }
  const riders = [];
  for (const rz of [-0.45, 0.45]) {
    box(1.4, 0.75, 0.15, 0, 1.0, rz - 0.38, seatMat); // Rückenlehne
    box(1.3, 0.08, 0.08, 0, 1.15, rz + 0.25, barMat); // Bügel
    for (const rx of [-0.36, 0.36]) {
      const r = new B.TransformNode('fahrgast', scene); r.parent = root; r.position.set(rx, 0.75, rz - 0.1);
      const shirt = mat('shirt', SHIRT[(i * 4 + (rz > 0 ? 2 : 0) + (rx > 0 ? 1 : 0)) % SHIRT.length]);
      const skin = mat('haut', SKIN[(i * 3 + (rx > 0 ? 1 : 0) + (rz > 0 ? 2 : 0)) % SKIN.length]);
      const torso = B.MeshBuilder.CreateBox('koerper', { width: 0.4, height: 0.5, depth: 0.25 }, scene);
      torso.parent = r; torso.position.y = 0.3; torso.material = shirt; parts.push(torso);
      const head = B.MeshBuilder.CreateSphere('kopf', { diameter: 0.34, segments: 8 }, scene);
      head.parent = r; head.position.y = 0.72; head.material = skin; parts.push(head);
      const arms = [];
      for (const s of [-1, 1]) {
        const sh = new B.TransformNode('schulter', scene); sh.parent = r; sh.position.set(s * 0.25, 0.5, 0);
        const arm = B.MeshBuilder.CreateBox('arm', { width: 0.11, height: 0.5, depth: 0.11 }, scene);
        arm.parent = sh; arm.position.y = -0.22; arm.material = shirt; parts.push(arm);
        sh.rotation.x = -0.8; arms.push(sh);
      }
      riders.push({ node: r, front: rz > 0, head, arms, phase: Math.random() * 6 });
    }
  }
  if (shadows) for (const p of parts) shadows.addShadowCaster(p);
  return { root, riders };
}
for (let i = 0; i < CARS; i++) cars.push(makeCar(i));
const rainbowNode = new B.TransformNode('regenbogen', scene);
rainbowNode.parent = cars[CARS - 1].root; rainbowNode.position.set(0, 0.4, -1.2);
const rainbow = createRainbow(scene, rainbowNode, 1.4);

function placeTrain(train, dt) {
  const up = train.gv < 0.55 || Math.abs(train.v) > 17;
  for (let c = 0; c < CARS; c++) {
    const p = pointAt(track, train.s - c * CAR_GAP);
    const car = cars[c];
    car.root.position.set(p.x, p.y, p.z);
    car.root.rotationQuaternion = lookQuat(v3(p.F).normalize(), v3(p.U).normalize());
    const firstPerson = c === 0 && mode === 'ride' && CAMS[camMode] === 'vorne';
    for (const r of car.riders) {
      if (r.front) r.node.setEnabled(!firstPerson);
      r.phase += dt * 8;
      const target = up ? -2.9 + Math.sin(r.phase) * 0.15 : -0.8;
      for (const a of r.arms) a.rotation.x = lerp(a.rotation.x, target, Math.min(1, dt * 6));
      r.head.scaling.setAll(cheat.bigHeads ? 2.6 : 1);
    }
  }
}

// =====================================================================
// Kameras
// =====================================================================
const arc = new B.ArcRotateCamera('bau', -Math.PI / 2 - 0.6, 1.05, 80, new V3(0, 5, -20), scene);
arc.lowerRadiusLimit = 8; arc.upperRadiusLimit = 420; arc.upperBetaLimit = 1.52; arc.lowerBetaLimit = 0.15;
arc.wheelDeltaPercentage = 0.01; arc.pinchDeltaPercentage = 0.004; arc.panningSensibility = 60; arc.angularSensibilityX = arc.angularSensibilityY = 700;
arc.minZ = 0.3; arc.maxZ = 3000;
arc.attachControl(canvas, true);
const rideCam = new B.UniversalCamera('fahrt', new V3(0, 5, 0), scene);
rideCam.inputs.clear(); rideCam.minZ = 0.05; rideCam.maxZ = 3000;
rideCam.rotationQuaternion = Q4.Identity();
scene.activeCamera = arc;
let focusTo = null;
const CAMS = ['vorne', 'hinterher', 'zuschauer'];
const CAM_NAMES = { vorne: '📷 Vorne sitzen', hinterher: '📷 Hinterher', zuschauer: '📷 Zuschauer' };
let camMode = 0;
let watchPos = null;

function updateRideCam(dt) {
  const mode = CAMS[camMode];
  if (mode === 'vorne') {
    const p = pointAt(track, train.s + 0.2);
    const F = v3(p.F).normalize(), U = v3(p.U).normalize();
    const shake = Math.min(0.03, Math.abs(train.v) * 0.0012);
    rideCam.position.set(p.x + p.U[0] * 1.6 + (Math.random() - 0.5) * shake, p.y + p.U[1] * 1.6 + (Math.random() - 0.5) * shake, p.z + p.U[2] * 1.6);
    const look = F.add(U.scale(-0.12)).normalize();
    rideCam.rotationQuaternion = lookQuat(look, U);
    rideCam.fov = lerp(rideCam.fov, 1.05 + Math.min(0.25, Math.abs(train.v) / 120), 0.05);
  } else if (mode === 'hinterher') {
    const p = pointAt(track, train.s - (CARS - 1) * CAR_GAP - 1);
    const F = v3(p.F);
    const flat = new V3(F.x, 0, F.z);
    if (flat.lengthSquared() < 0.01) flat.copyFrom(rideCam.getDirection(V3.Forward()).multiplyByFloats(1, 0, 1));
    flat.normalize();
    const want = new V3(p.x, Math.max(p.y, 0) + 4.5, p.z).subtract(flat.scale(10));
    want.y = Math.max(want.y, 1.5);
    rideCam.position = V3.Lerp(rideCam.position, want, Math.min(1, dt * 4));
    const mid = pointAt(track, train.s - 1.5 * CAR_GAP);
    const dir = new V3(mid.x, mid.y + 1, mid.z).subtract(rideCam.position);
    rideCam.rotationQuaternion = lookQuat(dir.normalize(), V3.Up());
    rideCam.fov = lerp(rideCam.fov, 0.95, 0.05);
  } else {
    const mid = pointAt(track, train.s - 1.5 * CAR_GAP);
    const m = new V3(mid.x, mid.y, mid.z);
    if (!watchPos || V3.Distance(watchPos, m) > 70) {
      const ahead = pointAt(track, train.s + 35);
      const side = (Math.random() < 0.5 ? -1 : 1) * (16 + Math.random() * 10);
      watchPos = new V3(ahead.x + ahead.R[0] * side, 0, ahead.z + ahead.R[2] * side);
      watchPos.y = Math.max(1.8, ahead.y * 0.5 + 2 + Math.random() * 6);
      rideCam.position.copyFrom(watchPos);
    }
    const dir = m.add(new V3(0, 0.8, 0)).subtract(rideCam.position);
    rideCam.rotationQuaternion = lookQuat(dir.normalize(), V3.Up());
    rideCam.fov = lerp(rideCam.fov, clamp(14 / Math.max(10, dir.length()), 0.35, 1.0), 0.08);
  }
}

// =====================================================================
// Ton (Fahrtwind, Rumpeln, Kette)
// =====================================================================
const audio = { ctx: null };
function initAudio() {
  if (audio.ctx || !soundOn) return;
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const noise = () => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; };
    const wf = ctx.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 500; wf.Q.value = 0.6;
    const wg = ctx.createGain(); wg.gain.value = 0;
    noise().connect(wf).connect(wg).connect(ctx.destination);
    const rf = ctx.createBiquadFilter(); rf.type = 'lowpass'; rf.frequency.value = 140;
    const rg = ctx.createGain(); rg.gain.value = 0;
    noise().connect(rf).connect(rg).connect(ctx.destination);
    Object.assign(audio, { ctx, wf, wg, rg, clack: 0 });
  } catch { audio.ctx = null; }
}
function click(freq = 900, vol = 0.12) {
  const { ctx } = audio; if (!ctx) return;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'square'; o.frequency.value = freq;
  g.gain.setValueAtTime(vol, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.04);
  o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.05);
}
function updateAudio(dt, on) {
  if (!audio.ctx) return;
  const v = on && soundOn ? Math.abs(train.v) : 0;
  const t = audio.ctx.currentTime;
  audio.wg.gain.setTargetAtTime(Math.min(0.45, (v / 28) ** 2 * 0.45), t, 0.1);
  audio.wf.frequency.setTargetAtTime(250 + v * 45, t, 0.1);
  audio.rg.gain.setTargetAtTime(Math.min(0.5, v / 35), t, 0.1);
  if (on && soundOn && train.wasLift) {
    audio.clack -= dt;
    if (audio.clack <= 0) { click(700 + Math.random() * 80, 0.1); audio.clack = 0.22; }
  }
}

// =====================================================================
// Oberfläche
// =====================================================================
let toastTimer = 0;
function toast(text, cls = 'info', secs = 1.6, small = false) {
  const t = $('toast');
  t.textContent = text; t.className = `show ${cls}${small ? ' small' : ''}`;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.className = ''), secs * 1000);
}
function setCheck(text, cls) { const c = $('bCheck'); c.textContent = text; c.className = cls; }

let mode = 'menu';
let track = buildTrack(save.track);
if (!track.ok) { save.track = save.track.slice(0, Math.max(0, track.badPiece)); track = buildTrack(save.track); persist(); }
let train = newTrain();
let forecast = null;

function refreshTrack(focus = true) {
  track = buildTrack(save.track);
  renderTrack(track, save.track.length);
  const n = save.track.length;
  const end = track.samples[track.ends[n]];
  cursor.position.set(end.x, end.y, end.z);
  cursor.rotation.y = end.yaw;
  if (focus) focusTo = new V3(end.x, end.y, end.z);
  train = newTrain();
  placeTrain(train, 0.016);
  forecast = n ? simulateRide(track) : null;
  updateBuildUi();
}

function updateBuildUi() {
  $('money').textContent = fmt(save.money) + ' €';
  $('bInfo').textContent = `${save.track.length} Teile · ${fmt(track.length)} m · höchster Punkt ${fmt(track.maxY)} m`;
  updateBuildUiCheck();
  const pal = $('palette');
  pal.innerHTML = '';
  for (const id of PIECE_IDS) {
    const pc = PIECES[id];
    const b = document.createElement('button');
    const locked = !isUnlocked(id);
    const err = locked ? null : checkAdd(save.track, id);
    b.className = (locked ? 'lock' : '') + (err ? ' no' : '');
    b.innerHTML = `<span class="ic">${pc.icon}</span><span>${pc.name}<small>${pc.desc}</small></span>${locked ? `<span class="price">🔒 ${fmt(pc.cost)} €</span>` : ''}`;
    b.title = err || pc.desc;
    b.onclick = () => addPiece(id);
    if (!isTouch) { b.onpointerenter = () => showPreview(id); b.onpointerleave = () => { hidePreview(); updateBuildUiCheck(); }; }
    pal.append(b);
  }
}
function updateBuildUiCheck() {
  if (!save.track.length) setCheck('👉 Fang mit einem ⛓️ Kettenlift an – der zieht den Zug nach oben!', '');
  else if (forecast?.train.done) setCheck(`✅ Der Zug kommt ins Ziel · Aufregung ≈ ${fmt1(forecast.rating.exc)}${forecast.rating.wild ? ' · 😱 zu heftig!' : ''}`, 'ok');
  else if (forecast) {
    const p = pointAt(track, forecast.train.maxS);
    const id = p.piece > 0 ? save.track[p.piece - 1] : null;
    setCheck(`⚠️ Zu wenig Schwung${id ? ` bei Teil ${p.piece} (${PIECES[id].name})` : ''} – baue vorher mehr Höhe!`, 'bad');
  }
}

let pendingBuy = null, pendingTimer = 0;
function addPiece(id) {
  initAudio();
  const pc = PIECES[id];
  if (!isUnlocked(id)) {
    if (save.money < pc.cost) { toast(`🔒 ${pc.name} kostet ${fmt(pc.cost)} € – fahr mit deiner Bahn, um Geld zu verdienen!`, 'bad', 2.6, true); return; }
    if (pendingBuy !== id) {
      pendingBuy = id; clearTimeout(pendingTimer); pendingTimer = setTimeout(() => (pendingBuy = null), 4000);
      toast(`${pc.icon} ${pc.name} für ${fmt(pc.cost)} € kaufen? Nochmal tippen!`, 'gold', 3, true);
      return;
    }
    pendingBuy = null;
    save.money -= pc.cost; save.unlocked.push(id); persist();
    toast(`🎉 ${pc.name} freigeschaltet!`, 'good');
    click(1200, 0.15);
    updateBuildUi();
    return;
  }
  const err = checkAdd(save.track, id);
  if (err) { toast('❌ ' + err, 'bad', 2.4, true); click(200, 0.15); return; }
  hidePreview();
  save.track.push(id); save.tpl = null; persist();
  click(500, 0.1);
  refreshTrack();
}
function undo() {
  if (!save.track.length) return;
  save.track.pop(); save.tpl = null; persist();
  hidePreview(); refreshTrack();
}
function clearTrack() {
  if (!save.track.length) return;
  if (!confirm('Ganze Bahn abreißen?')) return;
  save.track = []; save.tpl = null; persist(); refreshTrack();
}
function loadTemplate(tpl) {
  if (save.track.length && !confirm(`„${tpl.name}“ laden? Deine jetzige Bahn wird ersetzt.`)) return;
  save.track = tpl.pieces.slice(); save.tpl = tpl.id; persist();
  refreshTrack();
  enterBuild();
  toast(`📋 ${tpl.name} geladen`, 'good');
}

// --- Menü ---
function renderMenu() {
  $('mMoney').textContent = fmt(save.money) + ' €';
  $('mBest').textContent = fmt1(save.best || 0);
  $('mGoals').textContent = `${GOALS.filter((g) => save.goals[g.id]).length}/${GOALS.length}`;
  $('ride').disabled = !save.track.length;
  $('goals').innerHTML = GOALS.map((g) => `<div class="item${save.goals[g.id] ? ' done' : ''}"><div>${g.text}</div>${save.goals[g.id] ? '<span class="ok">✔</span>' : `<span class="rw">+${fmt(g.reward)} €</span>`}</div>`).join('');
  const tl = $('tpls'); tl.innerHTML = '';
  for (const t of TEMPLATES) {
    const it = document.createElement('div'); it.className = 'item';
    it.innerHTML = `<div><b>${t.name}</b><small>${t.desc} · ${t.pieces.length} Teile</small></div>`;
    const b = document.createElement('button'); b.textContent = 'Laden'; b.onclick = () => loadTemplate(t);
    it.append(b); tl.append(it);
  }
}
for (const b of document.querySelectorAll('.tabs button')) {
  b.onclick = () => {
    for (const o of document.querySelectorAll('.tabs button')) o.classList.toggle('sel', o === b);
    for (const t of document.querySelectorAll('.tab')) t.hidden = t.id !== 'tab-' + b.dataset.tab;
  };
}
$('quality').value = QUAL; $('quality').onchange = (e) => setSetting('quality', e.target.value);
$('sound').value = soundOn ? 'on' : 'off';
$('sound').onchange = (e) => { soundOn = e.target.value === 'on'; setSetting('sound', e.target.value); if (soundOn) initAudio(); };
$('color').value = save.color;
$('color').oninput = (e) => { save.color = e.target.value; bodyMat.diffuseColor = C3.FromHexString(save.color); persist(); };

function show(id) { for (const s of ['menu', 'result', 'buildUi', 'rideUi']) $(s).hidden = s !== id; }
function enterMenu() {
  mode = 'menu'; hidePreview(); show('menu'); renderMenu();
  scene.activeCamera = arc; arc.attachControl(canvas, true);
  cursor.setEnabled(false);
  train = newTrain(); placeTrain(train, 0.016);
  updateAudio(0, false);
}
function enterBuild() {
  initAudio();
  mode = 'build'; show('buildUi');
  scene.activeCamera = arc; arc.attachControl(canvas, true);
  cursor.setEnabled(true);
  train = newTrain(); placeTrain(train, 0.016);
  updateBuildUi();
  updateAudio(0, false);
}

// --- Fahrt ---
let rideAcc = 0, wasInv = false, airToast = 0, lastKmh = 0, endTimer = 0;
function startRide() {
  if (!save.track.length) { toast('Bau zuerst eine Bahn!', 'bad'); return; }
  initAudio(); audio.ctx?.resume?.();
  hidePreview();
  mode = 'ride'; show('rideUi');
  cursor.setEnabled(false);
  arc.detachControl();
  scene.activeCamera = rideCam;
  train = newTrain(); rideAcc = 0; wasInv = false; airToast = 0; endTimer = 0; watchPos = null;
  $('rCam').textContent = '📷';
  toast('🎢 Los geht’s!', 'gold');
}
function stopRide() { enterBuild(); }

function rideStep(dt) {
  rideAcc += dt * cheat.time;
  const h = 1 / 120;
  let n = 0;
  while (rideAcc >= h && n < 40) {
    rideAcc -= h; n++;
    const ev = stepTrain(train, track, h, cheat);
    for (const e of ev) {
      if (e === 'lift') toast('⛓️ Klack, klack, klack …', 'info', 1.4, true);
      if (e === 'boost') { toast('⚡ BOOST!', 'gold'); click(300, 0.2); }
      if (e === 'brake') toast('🛑 Bremse', 'info', 1, true);
      if (e === 'stuck') { toast('😬 Zu wenig Schwung – der Zug bleibt hängen!', 'bad', 2.5, true); endTimer = 2.2; }
      if (e === 'done') endTimer = 0.8;
    }
  }
  const f = pointAt(track, train.s);
  if (f.U[1] < -0.3 && !wasInv) toast('🙃 Überschlag!', 'gold', 1.2);
  wasInv = f.U[1] < -0.3;
  airToast -= dt;
  if (train.gv < 0.1 && Math.abs(train.v) > 6 && airToast <= 0) { toast('🪶 Airtime!', 'good', 1); airToast = 3; }
  placeTrain(train, dt);
  updateRideCam(dt);
  updateAudio(dt, true);
  // Anzeigen
  const kmh = Math.abs(train.v) * 3.6;
  lastKmh = lerp(lastKmh, kmh, 0.3);
  $('kmh').textContent = Math.round(lastKmh);
  const g = train.gv;
  $('gval').textContent = `${fmt1(g)} g`;
  $('gval').style.color = g > 4.5 || g < -1 ? '#ff5a4a' : g < 0.3 ? '#3fd0ff' : '#fff';
  $('gfill').style.top = `${clamp((5 - g) / 7, 0, 1) * 100}%`;
  document.querySelector('#gbar .one').style.top = `${((5 - 1) / 7) * 100}%`;
  $('rInfo').textContent = `Höhe ${Math.round(f.y)} m · ${Math.round(train.t)} s · ${CAM_NAMES[CAMS[camMode]]}`;
  if (endTimer > 0) { endTimer -= dt; if (endTimer <= 0) finishRide(); }
}

function finishRide() {
  const r = rateRide(train, track);
  const fromTpl = !!save.tpl;
  const money = Math.round(r.money * (fromTpl ? 0.5 : 1));
  save.money += money; save.rides++;
  const newGoals = [];
  if (!fromTpl) {
    for (const g of GOALS) if (!save.goals[g.id] && g.ok(r)) { save.goals[g.id] = true; save.money += g.reward; newGoals.push(g); }
    if (r.done) save.best = Math.max(save.best || 0, r.exc);
  }
  persist();
  mode = 'result'; show('result');
  updateAudio(0, false);
  const words = r.exc < 3 ? 'Etwas langweilig …' : r.exc < 5 ? 'Ganz nett!' : r.exc < 7 ? 'Richtig gut!' : r.exc < 9 ? 'MEGA!' : 'LEGENDÄR!!!';
  $('resTitle').innerHTML = r.done ? `FAHRT <span>BEENDET</span>` : `STECKEN<span>GEBLIEBEN</span>`;
  let text = r.done ? `${words} ${r.guests} Gäste wollen mitfahren.` : 'Der Zug hatte zu wenig Schwung. Tipp: Vor Hügeln und Loopings mehr Höhe bauen (Kettenlift) oder einen Booster einsetzen.';
  if (fromTpl) text += ' (Vorlage: halbes Geld, keine Ziele)';
  $('resText').textContent = text;
  const bar = (name, v, col) => `<div class="bar"><span>${name}</span><i><em style="width:${v * 10}%;background:${col}"></em></i><b>${fmt1(v)}</b></div>`;
  let bars = bar('Aufregung', r.exc, 'linear-gradient(90deg,#6dff8f,#ffd34a)') + bar('Intensität', r.inten, 'linear-gradient(90deg,#ffd34a,#ff7a2a)') + bar('Übelkeit', r.nausea, 'linear-gradient(90deg,#b27aff,#6b3cff)');
  if (r.wild) {
    const why = r.maxG > 5.5 ? `zu starker Druck nach unten (${fmt1(r.maxG)} g) – Täler, Kurven oder Loopings bei hohem Tempo` : r.minG < -1.6 ? `zu starke Kuppen (${fmt1(r.minG)} g) – man hebt fast aus dem Sitz ab` : `zu starke Seitenkraft (${fmt1(r.maxLat)} g)`;
    bars += `<div class="wild">😱 Zu heftig: ${why}. Die Aufregung zählt nur halb.</div>`;
  }
  $('resBars').innerHTML = bars;
  const stat = (k, v) => `<div><span>${k}</span><b>${v}</b></div>`;
  $('resStats').innerHTML = stat('Höchsttempo', `${fmt(r.kmh)} km/h`) + stat('Höhe', `${fmt(r.maxH)} m`) + stat('Länge', `${fmt(r.length)} m`) + stat('Fahrzeit', `${fmt(r.time)} s`)
    + stat('Max. g', `${fmt1(r.maxG)} g`) + stat('Min. g', `${fmt1(r.minG)} g`) + stat('Airtime', `${fmt1(r.air)} s`) + stat('Überschläge', r.inv);
  $('resMoney').innerHTML = `+${fmt(money)} €<small>Kontostand ${fmt(save.money)} €</small>`;
  $('resGoals').innerHTML = newGoals.map((g) => `<div class="item new"><div>🎯 ${g.text}</div><span class="rw">+${fmt(g.reward)} €</span></div>`).join('');
  if (newGoals.length || (r.done && r.exc >= 8)) confetti(scene, cars[0].root.position.add(new V3(0, 2, 0)), 400);
}

// --- Knöpfe ---
$('build').onclick = enterBuild;
$('ride').onclick = startRide;
$('bMenu').onclick = enterMenu;
$('bUndo').onclick = undo;
$('bClear').onclick = clearTrack;
$('bFocus').onclick = () => { const e = track.samples[track.ends[save.track.length]]; focusTo = new V3(e.x, e.y, e.z); arc.radius = Math.min(arc.radius, 90); };
$('bRide').onclick = startRide;
$('rCam').onclick = () => { camMode = (camMode + 1) % CAMS.length; watchPos = null; toast(CAM_NAMES[CAMS[camMode]], 'info', 1, true); };
$('rStop').onclick = stopRide;
$('resAgain').onclick = startRide;
$('resBuild').onclick = enterBuild;

addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (mode === 'build') {
    if (e.code === 'Backspace' || e.code === 'KeyZ') { e.preventDefault(); undo(); }
    if (e.code === 'Enter') startRide();
    if (e.code === 'Escape') enterMenu();
  } else if (mode === 'ride') {
    if (e.code === 'KeyC') $('rCam').onclick();
    if (e.code === 'Escape') stopRide();
  } else if (mode === 'result') {
    if (e.code === 'Enter') startRide();
    if (e.code === 'Escape') enterBuild();
  } else if (mode === 'menu' && e.code === 'Enter') enterBuild();
});

// =====================================================================
// Admin
// =====================================================================
let glow = null;
function setNight(on) {
  cheat.night = on;
  sky.luminance = on ? 0.02 : 1; sky.inclination = on ? -0.3 : 0;
  hemi.intensity = on ? 0.18 : 0.65; sun.intensity = on ? 0.15 : 1.6;
  scene.fogColor = on ? new C3(0.03, 0.04, 0.08) : FOG; scene.clearColor = new B.Color4(scene.fogColor.r, scene.fogColor.g, scene.fogColor.b, 1);
  railMat.emissiveColor = on ? new C3(1, 0.45, 0.1) : C3.Black();
  spineMat.emissiveColor = on ? new C3(0.1, 0.3, 0.8) : C3.Black();
  if (on && !glow) { glow = new B.GlowLayer('glow', scene); glow.intensity = 0.6; }
  if (glow) glow.isEnabled = on;
  return on ? '🌙 Nachtfahrt mit Lichtern' : '☀️ Tag';
}
const flip = (k, label) => { cheat[k] = !cheat[k]; return `${label} ${cheat[k] ? 'an' : 'aus'}`; };
const here = () => (mode === 'ride' ? cars[0].root.position.clone() : new V3(START.x, 2, START.z));
function party() {
  cheat.rocket = true; rainbow.on = true; cheat.bigHeads = true; setNight(true);
  fireworks(scene, here(), 10); confetti(scene, here().add(new V3(0, 2, 0)), 600);
  return '🎉 PARTY-MODUS!';
}
setupAdmin({
  moneyEl: $('money'),
  combo: party,
  secrets: [
    { code: 'rakete', label: 'Raketen-Zug', run: () => flip('rocket', '🚀 Raketen-Zug') },
    { code: 'mond', label: 'Mondschwerkraft', run: () => { cheat.grav = cheat.grav < 1 ? 1 : 0.45; return `🌙 Mondschwerkraft ${cheat.grav < 1 ? 'an' : 'aus'}`; } },
    { code: 'nacht', label: 'Nachtfahrt', run: () => setNight(!cheat.night) },
    { code: 'regenbogen', label: 'Regenbogen-Zug', run: () => { rainbow.on = !rainbow.on; return '🌈 Regenbogen'; } },
    { code: 'riesenkopf', label: 'Riesenköpfe', run: () => flip('bigHeads', '🗿 Riesenköpfe') },
    { code: 'zeitlupe', label: 'Zeitlupe', run: () => { cheat.time = cheat.time < 1 ? 1 : 0.35; return `🐌 Zeitlupe ${cheat.time < 1 ? 'an' : 'aus'}`; } },
    { code: 'turbo', label: 'Doppelte Zeit', run: () => { cheat.time = cheat.time > 1 ? 1 : 2; return `⏩ Turbo ${cheat.time > 1 ? 'an' : 'aus'}`; } },
    { code: 'geld', label: '+5.000 €', run: () => { save.money += 5000; persist(); renderMenu(); if (mode === 'build') updateBuildUi(); return '💰 +5.000 €'; } },
    { code: 'konfetti', label: 'Konfetti', run: () => { confetti(scene, here().add(new V3(0, 2, 0)), 500); return '🎉 Konfetti'; } },
    { code: 'feuerwerk', label: 'Feuerwerk', run: () => { fireworks(scene, here()); return '🎆 Feuerwerk'; } },
  ],
  menuCard: document.querySelector('#menu .card'),
  notify: (m) => toast(m, 'gold'),
  tools: [
    { section: 'Geld & Sachen' },
    { label: '💶 +1.000 €', run: () => { save.money += 1000; persist(); renderMenu(); if (mode === 'build') updateBuildUi(); return '+1.000 €'; } },
    { label: '💰 +10.000 €', run: () => { save.money += 10000; persist(); renderMenu(); if (mode === 'build') updateBuildUi(); return '+10.000 €'; } },
    { label: '🔓 Alle Bauteile', run: () => { save.unlocked = PIECE_IDS.slice(); persist(); if (mode === 'build') updateBuildUi(); return 'Alle Bauteile freigeschaltet'; } },
    { label: '🎯 Alle Ziele', run: () => { for (const g of GOALS) save.goals[g.id] = true; persist(); renderMenu(); return 'Alle Ziele erledigt (ohne Belohnung)'; } },
    { section: 'Kräfte' },
    { label: '🌙 Mondschwerkraft', toggle: true, get: () => cheat.grav < 1, set: (v) => (cheat.grav = v ? 0.45 : 1) },
    { label: '🚀 Raketen-Zug', toggle: true, get: () => cheat.rocket, set: (v) => (cheat.rocket = v) },
    { label: '🧲 Nie stecken bleiben', toggle: true, get: () => cheat.noStuck, set: (v) => (cheat.noStuck = v) },
    { label: '🐌 Zeitlupe', toggle: true, get: () => cheat.time < 1, set: (v) => (cheat.time = v ? 0.35 : 1) },
    { label: '⏩ Turbo-Zeit', toggle: true, get: () => cheat.time > 1, set: (v) => (cheat.time = v ? 2 : 1) },
    { section: 'Spaß' },
    { label: '🌈 Regenbogen-Zug', toggle: true, get: () => rainbow.on, set: (v) => (rainbow.on = v) },
    { label: '🌙 Nachtfahrt mit Lichtern', toggle: true, get: () => cheat.night, set: (v) => setNight(v) },
    { label: '🗿 Riesenköpfe', toggle: true, get: () => cheat.bigHeads, set: (v) => (cheat.bigHeads = v) },
    { label: '🎉 Konfetti', run: () => { confetti(scene, here().add(new V3(0, 2, 0)), 500); return 'Konfetti!'; } },
    { label: '🎆 Feuerwerk', run: () => { fireworks(scene, here(), 9); return 'Feuerwerk!'; } },
    { label: '🎉 Party-Modus', run: () => party() },
    { section: 'Spielstand' },
    { label: '🧹 Spielstand zurücksetzen', owner: true, run: () => { if (!confirm('Wirklich alles zurücksetzen?')) return 'Abgebrochen'; save = { ...DEFAULT, goals: {}, unlocked: [], track: [] }; persist(); refreshTrack(); renderMenu(); return 'Zurückgesetzt'; } },
  ],
});
const st = document.createElement('style');
st.textContent = '@media (min-width: 761px) { #admBtn { right: 256px !important; } }';
document.head.append(st);

// =====================================================================
// Hauptschleife
// =====================================================================
refreshTrack(false);
{
  const e = track.samples[track.ends[save.track.length]];
  arc.target = new V3((e.x + START.x) / 2, Math.max(4, e.y / 2), (e.z + START.z) / 2);
}
enterMenu();

engine.runRenderLoop(() => {
  const dt = Math.min(0.05, engine.getDeltaTime() / 1000);
  wheel.rotation.x += dt * 0.08;
  if (focusTo) {
    arc.target = V3.Lerp(arc.target, focusTo, Math.min(1, dt * 4));
    if (V3.Distance(arc.target, focusTo) < 0.2) focusTo = null;
  }
  if (mode === 'menu') arc.alpha += dt * 0.04;
  if (mode === 'ride') rideStep(dt);
  scene.render();
});
