// Blitzfeld – 3D-Arena-Shooter im Browser (Babylon.js).
// Eigene Bewegung wird sofort berechnet (shared/arena.js), der Server prüft Position, Treffer, Leben und Munition.
import * as A from '/shared/arena.js';
import { ADMIN_NAME } from '/shared/world.js';

const $ = (id) => document.getElementById(id);
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
if (isTouch) document.body.classList.add('touch');

// ------------------------------------------------------------ Einstellungen
const SAVE_KEY = 'blitzfeld';
let save = { name: '', color: A.COLORS[0], sens: 1, fov: 80, quality: isTouch ? 'medium' : 'high', vol: 0.7 };
try { Object.assign(save, JSON.parse(localStorage.getItem(SAVE_KEY) || '{}')); } catch {}
const persist = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch {} };

// ------------------------------------------------------------ Engine & Szene
const canvas = $('c');
const engine = new BABYLON.Engine(canvas, true, { stencil: true, preserveDrawingBuffer: false, antialias: save.quality !== 'low' }, true);
const Q = save.quality;
engine.setHardwareScalingLevel(Q === 'high' ? 1 / Math.min(window.devicePixelRatio || 1, 1.5) : Q === 'medium' ? 1 : 1.4);
const scene = new BABYLON.Scene(engine);
scene.clearColor = new BABYLON.Color4(0.03, 0.05, 0.1, 1);
scene.ambientColor = new BABYLON.Color3(0.25, 0.28, 0.35);
scene.fogMode = BABYLON.Scene.FOGMODE_EXP2;
scene.fogDensity = 0.008;
scene.fogColor = new BABYLON.Color3(0.08, 0.1, 0.18);
scene.skipPointerMovePicking = true;
scene.setRenderingAutoClearDepthStencil(1, true, true, false);

const cam = new BABYLON.FreeCamera('cam', new BABYLON.Vector3(0, 10, -20), scene);
cam.minZ = 0.05; cam.maxZ = 400;
cam.fovMode = BABYLON.Camera.FOVMODE_HORIZONTAL_FIXED;
cam.fov = (save.fov * Math.PI) / 180;
cam.inputs.clear();

const hemi = new BABYLON.HemisphericLight('hemi', new BABYLON.Vector3(0.2, 1, 0.1), scene);
hemi.intensity = 0.6; hemi.groundColor = new BABYLON.Color3(0.12, 0.1, 0.18); hemi.diffuse = new BABYLON.Color3(0.75, 0.85, 1);
const sun = new BABYLON.DirectionalLight('sun', new BABYLON.Vector3(-0.45, -1, 0.35), scene);
sun.position = new BABYLON.Vector3(30, 60, -25); sun.intensity = 1.2; sun.diffuse = new BABYLON.Color3(1, 0.88, 0.75);
let shadows = null;
if (Q !== 'low') {
  shadows = new BABYLON.ShadowGenerator(Q === 'high' ? 2048 : 1024, sun);
  shadows.usePercentageCloserFiltering = true;
  shadows.filteringQuality = Q === 'high' ? BABYLON.ShadowGenerator.QUALITY_MEDIUM : BABYLON.ShadowGenerator.QUALITY_LOW;
  shadows.bias = 0.002; shadows.normalBias = 0.02;
  sun.shadowMinZ = 1; sun.shadowMaxZ = 140;
  sun.autoUpdateExtends = false;
  sun.orthoLeft = -40; sun.orthoRight = 40; sun.orthoTop = 40; sun.orthoBottom = -40;
}
const glow = new BABYLON.GlowLayer('glow', scene, { mainTextureSamples: Q === 'high' ? 2 : 1, blurKernelSize: Q === 'low' ? 16 : 32 });
glow.intensity = 0.85;
scene.imageProcessingConfiguration.toneMappingEnabled = true;
scene.imageProcessingConfiguration.toneMappingType = BABYLON.ImageProcessingConfiguration.TONEMAPPING_ACES;
scene.imageProcessingConfiguration.exposure = 1.0;
scene.imageProcessingConfiguration.contrast = 1.15;
if (Q === 'high') {
  const pipe = new BABYLON.DefaultRenderingPipeline('pipe', true, scene, [cam]);
  pipe.fxaaEnabled = true;
  pipe.sharpenEnabled = true; pipe.sharpen.edgeAmount = 0.25;
}

// ------------------------------------------------------------ Texturen (prozedural)
function tex(name, size, draw, opts = {}) {
  const t = new BABYLON.DynamicTexture(name, { width: size, height: size }, scene, true);
  const g = t.getContext();
  draw(g, size);
  t.update();
  t.wrapU = t.wrapV = BABYLON.Texture.WRAP_ADDRESSMODE;
  t.anisotropicFilteringLevel = 8;
  if (opts.alpha) t.hasAlpha = true;
  return t;
}
function noise(g, s, a, n = 2500) {
  for (let i = 0; i < n; i++) {
    const v = Math.random();
    g.fillStyle = `rgba(${v > 0.5 ? 255 : 0},${v > 0.5 ? 255 : 0},${v > 0.5 ? 255 : 0},${a * Math.random()})`;
    g.fillRect(Math.random() * s, Math.random() * s, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
}
const floorTex = tex('floor', 512, (g, s) => {
  g.fillStyle = '#2a3140'; g.fillRect(0, 0, s, s);
  noise(g, s, 0.08, 6000);
  g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 4;
  for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * s / 4, 0); g.lineTo(i * s / 4, s); g.stroke(); g.beginPath(); g.moveTo(0, i * s / 4); g.lineTo(s, i * s / 4); g.stroke(); }
  g.strokeStyle = 'rgba(255,255,255,0.05)'; g.lineWidth = 2;
  for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * s / 4 + 3, 0); g.lineTo(i * s / 4 + 3, s); g.stroke(); }
  g.fillStyle = 'rgba(255,210,63,0.5)';
  for (let i = 0; i < 4; i++) g.fillRect(s / 2 - 3, i * s / 4 + 20, 6, s / 4 - 40);
});
const concreteTex = tex('concrete', 512, (g, s) => {
  g.fillStyle = '#4a5160'; g.fillRect(0, 0, s, s);
  noise(g, s, 0.12, 9000);
  g.fillStyle = 'rgba(0,0,0,0.25)';
  for (let y = 0; y < s; y += 128) g.fillRect(0, y, s, 3);
  for (let i = 0; i < 18; i++) { g.fillStyle = `rgba(0,0,0,${0.04 + Math.random() * 0.06})`; g.beginPath(); g.arc(Math.random() * s, Math.random() * s, 10 + Math.random() * 50, 0, 7); g.fill(); }
});
const metalTex = tex('metal', 256, (g, s) => {
  g.fillStyle = '#5a6475'; g.fillRect(0, 0, s, s);
  noise(g, s, 0.1, 3000);
  g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 2;
  for (let y = 0; y < s; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke(); }
  g.fillStyle = 'rgba(255,255,255,0.08)';
  for (let y = 0; y < s; y += 32) g.fillRect(0, y + 2, s, 1);
});
const crateTex = tex('crate', 256, (g, s) => {
  g.fillStyle = '#3d4a5c'; g.fillRect(0, 0, s, s);
  noise(g, s, 0.1, 2000);
  g.strokeStyle = '#ff7a2f'; g.lineWidth = 14; g.strokeRect(7, 7, s - 14, s - 14);
  g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 3; g.strokeRect(16, 16, s - 32, s - 32);
  g.beginPath(); g.moveTo(16, 16); g.lineTo(s - 16, s - 16); g.moveTo(s - 16, 16); g.lineTo(16, s - 16); g.stroke();
  g.fillStyle = 'rgba(255,122,47,0.85)'; g.font = 'bold 34px sans-serif'; g.textAlign = 'center'; g.fillText('BF-07', s / 2, s / 2 + 12);
});
const skyTex = tex('sky', 512, (g, s) => {
  const gr = g.createLinearGradient(0, 0, 0, s);
  gr.addColorStop(0, '#04060f'); gr.addColorStop(0.35, '#13234a'); gr.addColorStop(0.48, '#7a3c6e'); gr.addColorStop(0.52, '#ff8a5a'); gr.addColorStop(0.6, '#1a1530'); gr.addColorStop(1, '#05060c');
  g.fillStyle = gr; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.8})`; g.fillRect(Math.random() * s, Math.random() * s * 0.4, 1, 1); }
});

function mat(name, t, scale, opts = {}) {
  const m = new BABYLON.StandardMaterial(name, scene);
  if (t) m.diffuseTexture = t;
  m.diffuseColor = opts.color || new BABYLON.Color3(1, 1, 1);
  m.specularColor = opts.spec || new BABYLON.Color3(0.15, 0.15, 0.18);
  m.specularPower = opts.power || 32;
  m.emissiveColor = opts.emissive || new BABYLON.Color3(0.035, 0.04, 0.06);
  m._uvScale = scale;
  return m;
}
const MATS = {
  wall: mat('m_wall', concreteTex, 6, { color: new BABYLON.Color3(0.75, 0.78, 0.85) }),
  block: mat('m_block', concreteTex, 5),
  plat: mat('m_plat', metalTex, 2, { spec: new BABYLON.Color3(0.4, 0.4, 0.45), power: 64 }),
  bridge: mat('m_bridge', metalTex, 2, { spec: new BABYLON.Color3(0.4, 0.4, 0.45), power: 64 }),
  pillar: mat('m_pillar', concreteTex, 4, { color: new BABYLON.Color3(0.65, 0.7, 0.8) }),
  cover: mat('m_cover', metalTex, 2, { color: new BABYLON.Color3(0.8, 0.85, 0.95) }),
  crate: mat('m_crate', crateTex, 1.2),
};
const neonCyan = new BABYLON.StandardMaterial('neonC', scene);
neonCyan.emissiveColor = new BABYLON.Color3(0.2, 0.85, 1); neonCyan.disableLighting = true;
const neonPink = new BABYLON.StandardMaterial('neonP', scene);
neonPink.emissiveColor = new BABYLON.Color3(1, 0.3, 0.65); neonPink.disableLighting = true;

// ------------------------------------------------------------ Karte bauen
function buildWorld() {
  const ground = BABYLON.MeshBuilder.CreateGround('ground', { width: 2 * A.ARENA_HALF + 2, height: 2 * A.ARENA_HALF + 2 }, scene);
  const gm = mat('m_floor', floorTex, 8, { spec: new BABYLON.Color3(0.2, 0.2, 0.25) });
  floorTex.uScale = floorTex.vScale = (2 * A.ARENA_HALF + 2) / 8;
  ground.material = gm; ground.receiveShadows = true; ground.isPickable = false;

  const groups = {};
  const neonParts = { c: [], p: [] };
  for (const b of A.MAP) {
    const [x0, y0, z0, x1, y1, z1, kind] = b;
    const sx = x1 - x0, sy = y1 - y0, sz = z1 - z0;
    const s = MATS[kind]._uvScale;
    const fu = (w, h) => new BABYLON.Vector4(0, 0, w / s, h / s);
    const faceUV = kind === 'crate' ? undefined : [fu(sx, sy), fu(sx, sy), fu(sz, sy), fu(sz, sy), fu(sx, sz), fu(sx, sz)];
    const m = BABYLON.MeshBuilder.CreateBox('b', { width: sx, height: sy, depth: sz, faceUV, wrap: true }, scene);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    (groups[kind] ||= []).push(m);
    // Leuchtkanten oben an Gebäuden, Brücken und Deckung
    if (kind === 'block' || kind === 'bridge' || kind === 'cover' || kind === 'pillar') {
      const col = kind === 'cover' || kind === 'pillar' ? neonParts.p : neonParts.c;
      const t = 0.06, y = y1 + 0.01;
      const strip = (w, d, px, pz) => { const n = BABYLON.MeshBuilder.CreateBox('n', { width: w, height: t, depth: d }, scene); n.position.set(px, y, pz); col.push(n); };
      strip(sx + 0.02, t, (x0 + x1) / 2, z0); strip(sx + 0.02, t, (x0 + x1) / 2, z1);
      strip(t, sz + 0.02, x0, (z0 + z1) / 2); strip(t, sz + 0.02, x1, (z0 + z1) / 2);
    }
    if (kind === 'wall') {
      // Leuchtband an der Innenseite der Außenmauer
      const n = BABYLON.MeshBuilder.CreateBox('n', { width: sx > sz ? sx : 0.05, height: 0.12, depth: sz > sx ? sz : 0.05 }, scene);
      n.position.set((x0 + x1) / 2 + (sx < sz ? (x0 < 0 ? sx / 2 + 0.03 : -sx / 2 - 0.03) : 0), 1.2, (z0 + z1) / 2 + (sz < sx ? (z0 < 0 ? sz / 2 + 0.03 : -sz / 2 - 0.03) : 0));
      neonParts.c.push(n);
    }
  }
  for (const [kind, list] of Object.entries(groups)) {
    const merged = BABYLON.Mesh.MergeMeshes(list, true, true);
    merged.material = MATS[kind];
    merged.receiveShadows = true; merged.isPickable = false; merged.freezeWorldMatrix();
    if (shadows && kind !== 'wall') shadows.addShadowCaster(merged);
  }
  for (const [k, list] of Object.entries(neonParts)) {
    if (!list.length) continue;
    const merged = BABYLON.Mesh.MergeMeshes(list, true, true);
    merged.material = k === 'c' ? neonCyan : neonPink; merged.isPickable = false; merged.freezeWorldMatrix();
  }
  // Himmel
  const sky = BABYLON.MeshBuilder.CreateSphere('sky', { diameter: 700, segments: 16, sideOrientation: BABYLON.Mesh.BACKSIDE }, scene);
  const sm = new BABYLON.StandardMaterial('skyM', scene);
  sm.emissiveTexture = skyTex; sm.disableLighting = true; sm.fogEnabled = false; sm.backFaceCulling = false;
  sky.material = sm; sky.infiniteDistance = true; sky.isPickable = false;
  // Ferne Türme als Silhouette
  const far = new BABYLON.StandardMaterial('far', scene);
  far.diffuseColor = new BABYLON.Color3(0.05, 0.06, 0.1); far.specularColor = BABYLON.Color3.Black(); far.emissiveColor = new BABYLON.Color3(0.02, 0.03, 0.06);
  const towers = [];
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2 + Math.random() * 0.1, r = 90 + Math.random() * 70, h = 15 + Math.random() * 55;
    const t = BABYLON.MeshBuilder.CreateBox('t', { width: 6 + Math.random() * 12, height: h, depth: 6 + Math.random() * 12 }, scene);
    t.position.set(Math.cos(a) * r, h / 2 - 2, Math.sin(a) * r);
    towers.push(t);
    if (Math.random() < 0.6) {
      const l = BABYLON.MeshBuilder.CreateBox('tl', { width: 0.6, height: 0.6, depth: 0.6 }, scene);
      l.position.set(t.position.x, h - 2, t.position.z); towers.push(l);
    }
  }
  const tm = BABYLON.Mesh.MergeMeshes(towers, true, true); tm.material = far; tm.isPickable = false;
  // Lampen-Lichter (nur Optik): Leuchtpunkte an Mauerecken
  for (const [x, z] of [[-31.5, -31.5], [31.5, 31.5], [-31.5, 31.5], [31.5, -31.5]]) {
    const l = BABYLON.MeshBuilder.CreateCylinder('lamp', { height: 7, diameter: 0.25 }, scene);
    l.position.set(x, 3.5, z); l.material = neonPink;
  }
}
buildWorld();

// Heilpakete
const pickupMeshes = A.PICKUPS.map((p, i) => {
  const root = new BABYLON.TransformNode('pk' + i, scene);
  root.position.set(p.x, p.y + 0.8, p.z);
  const m = new BABYLON.StandardMaterial('pkm' + i, scene);
  m.emissiveColor = new BABYLON.Color3(0.35, 1, 0.45); m.disableLighting = true;
  const a = BABYLON.MeshBuilder.CreateBox('pka', { width: 0.7, height: 0.22, depth: 0.22 }, scene);
  const b = BABYLON.MeshBuilder.CreateBox('pkb', { width: 0.22, height: 0.7, depth: 0.22 }, scene);
  a.parent = b.parent = root; a.material = b.material = m;
  const base = BABYLON.MeshBuilder.CreateCylinder('pkbase', { height: 0.08, diameter: 1.2 }, scene);
  base.position.set(p.x, p.y + 0.04, p.z); base.material = neonCyan;
  return root;
});

// ------------------------------------------------------------ Waffen-Modelle
const gunDark = new BABYLON.StandardMaterial('gunDark', scene);
gunDark.diffuseColor = new BABYLON.Color3(0.13, 0.14, 0.17); gunDark.specularColor = new BABYLON.Color3(0.5, 0.5, 0.55); gunDark.specularPower = 80;
const gunMid = new BABYLON.StandardMaterial('gunMid', scene);
gunMid.diffuseColor = new BABYLON.Color3(0.22, 0.24, 0.29); gunMid.specularColor = new BABYLON.Color3(0.6, 0.6, 0.65); gunMid.specularPower = 64;
const colorMats = new Map();
function glowMat(hex) {
  if (colorMats.has(hex)) return colorMats.get(hex);
  const m = new BABYLON.StandardMaterial('glow' + hex, scene);
  m.emissiveColor = BABYLON.Color3.FromHexString(hex); m.disableLighting = true;
  colorMats.set(hex, m);
  return m;
}

/** Baut eine Waffe aus Grundkörpern. Lauf zeigt nach +z. Gibt { root, muzzle } zurück. */
function makeGun(kind, color, group = 0) {
  const root = new BABYLON.TransformNode('gun', scene);
  const parts = [];
  const box = (w, h, d, x, y, z, m = gunDark) => { const b = BABYLON.MeshBuilder.CreateBox('g', { width: w, height: h, depth: d }, scene); b.position.set(x, y, z); b.material = m; b.parent = root; parts.push(b); return b; };
  const cyl = (dia, h, x, y, z, m = gunDark, rotX = Math.PI / 2) => { const c = BABYLON.MeshBuilder.CreateCylinder('g', { diameter: dia, height: h, tessellation: 12 }, scene); c.rotation.x = rotX; c.position.set(x, y, z); c.material = m; c.parent = root; parts.push(c); return c; };
  const glowM = glowMat(color);
  let muzzleZ;
  if (kind === 0) { // Pulsgewehr
    box(0.09, 0.11, 0.5, 0, 0, 0.05, gunMid);
    box(0.07, 0.07, 0.3, 0, 0.01, 0.42);
    cyl(0.04, 0.2, 0, 0.01, 0.65);
    box(0.06, 0.16, 0.08, 0, -0.12, 0.1);           // Magazin
    box(0.06, 0.14, 0.07, 0, -0.1, -0.1, gunDark).rotation.x = -0.25; // Griff
    box(0.07, 0.09, 0.2, 0, 0.0, -0.28);            // Schaft
    box(0.095, 0.015, 0.34, 0, 0.035, 0.08, glowM); // Leuchtstreifen
    box(0.03, 0.04, 0.08, 0, 0.08, 0.0);            // Visier
    muzzleZ = 0.76;
  } else if (kind === 1) { // Streuer
    box(0.13, 0.12, 0.45, 0, 0, 0.0, gunMid);
    cyl(0.055, 0.5, -0.032, 0.02, 0.45); cyl(0.055, 0.5, 0.032, 0.02, 0.45);
    box(0.12, 0.06, 0.22, 0, -0.07, 0.35, gunDark);  // Pumpe
    box(0.07, 0.14, 0.07, 0, -0.11, -0.12).rotation.x = -0.3;
    box(0.09, 0.1, 0.22, 0, -0.01, -0.32);
    box(0.135, 0.02, 0.3, 0, 0.07, 0.02, glowM);
    muzzleZ = 0.72;
  } else { // Langlauf
    box(0.08, 0.1, 0.55, 0, 0, 0.0, gunMid);
    cyl(0.035, 0.6, 0, 0.01, 0.55);
    cyl(0.06, 0.06, 0, 0.01, 0.86);                  // Mündung
    cyl(0.06, 0.3, 0, 0.1, 0.05);                     // Zielfernrohr
    cyl(0.075, 0.04, 0, 0.1, 0.21, glowM);
    box(0.05, 0.12, 0.07, 0, -0.1, 0.06);
    box(0.06, 0.13, 0.07, 0, -0.1, -0.14).rotation.x = -0.25;
    box(0.07, 0.11, 0.26, 0, -0.01, -0.38);
    box(0.085, 0.012, 0.4, 0, 0.055, -0.05, glowM);
    muzzleZ = 0.9;
  }
  const muzzle = new BABYLON.TransformNode('muzzle', scene);
  muzzle.parent = root; muzzle.position.set(0, 0.01, muzzleZ);
  for (const p of parts) { p.renderingGroupId = group; p.isPickable = false; }
  return { root, muzzle, parts };
}

// Mündungsfeuer
const flashMat = new BABYLON.StandardMaterial('flash', scene);
flashMat.emissiveColor = new BABYLON.Color3(1, 0.85, 0.4); flashMat.disableLighting = true;
flashMat.opacityTexture = tex('flashT', 128, (g, s) => {
  const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,0.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, s, s);
  g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 6;
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; g.beginPath(); g.moveTo(s / 2, s / 2); g.lineTo(s / 2 + Math.cos(a) * s / 2, s / 2 + Math.sin(a) * s / 2); g.stroke(); }
}, { alpha: true });
flashMat.backFaceCulling = false;
function makeFlash(parent, group, size) {
  const f = BABYLON.MeshBuilder.CreatePlane('fl', { size }, scene);
  f.material = flashMat; f.parent = parent; f.renderingGroupId = group; f.isVisible = false; f.isPickable = false;
  f.billboardMode = BABYLON.Mesh.BILLBOARDMODE_ALL;
  return f;
}

// ------------------------------------------------------------ Ich-Waffe (Viewmodel)
const vmRoot = new BABYLON.TransformNode('vm', scene);
vmRoot.parent = cam;
const VM_BASE = new BABYLON.Vector3(0.2, -0.19, 0.5);
vmRoot.scaling.setAll(0.68);
let vmGuns = [];
function buildViewmodels() {
  for (const g of vmGuns) g.root.dispose();
  vmGuns = A.WEAPONS.map((_, i) => {
    const g = makeGun(i, save.color, 1);
    g.root.parent = vmRoot;
    g.root.setEnabled(false);
    g.flash = makeFlash(g.muzzle, 1, i === 1 ? 0.35 : 0.25);
    return g;
  });
}
buildViewmodels();
const muzzleLight = new BABYLON.PointLight('ml', BABYLON.Vector3.Zero(), scene);
muzzleLight.diffuse = new BABYLON.Color3(1, 0.75, 0.4); muzzleLight.intensity = 0; muzzleLight.range = 9;

// ------------------------------------------------------------ Spielerfiguren (Droiden)
const droidMetal = new BABYLON.StandardMaterial('droid', scene);
droidMetal.diffuseColor = new BABYLON.Color3(0.32, 0.35, 0.42); droidMetal.specularColor = new BABYLON.Color3(0.55, 0.55, 0.6); droidMetal.specularPower = 48;
const droidDark = new BABYLON.StandardMaterial('droidD', scene);
droidDark.diffuseColor = new BABYLON.Color3(0.1, 0.11, 0.14); droidDark.specularColor = new BABYLON.Color3(0.3, 0.3, 0.35);

function nameTag(text, color) {
  const t = new BABYLON.DynamicTexture('tag', { width: 256, height: 64 }, scene, false);
  t.hasAlpha = true;
  const g = t.getContext();
  g.clearRect(0, 0, 256, 64);
  g.font = 'bold 30px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,0.85)'; g.strokeText(text, 128, 32);
  g.fillStyle = color; g.fillText(text, 128, 32);
  t.update();
  const m = new BABYLON.StandardMaterial('tagM', scene);
  m.diffuseTexture = t; m.emissiveColor = BABYLON.Color3.White(); m.disableLighting = true; m.useAlphaFromDiffuseTexture = true; m.backFaceCulling = false;
  m.fogEnabled = false;
  const p = BABYLON.MeshBuilder.CreatePlane('tagP', { width: 1.6, height: 0.4 }, scene);
  p.material = m; p.billboardMode = BABYLON.Mesh.BILLBOARDMODE_ALL; p.isPickable = false;
  glow.addExcludedMesh(p);
  return p;
}

function makeDroid(info) {
  const root = new BABYLON.TransformNode('droid' + info.id, scene);
  const accent = glowMat(info.color);
  const meshes = [];
  const add = (m, parent, mat) => { m.parent = parent; m.material = mat; m.isPickable = false; meshes.push(m); if (shadows) shadows.addShadowCaster(m); return m; };
  const hips = new BABYLON.TransformNode('hips', scene); hips.parent = root; hips.position.y = 0.9;
  const legs = [-1, 1].map((s) => {
    const pivot = new BABYLON.TransformNode('leg', scene); pivot.parent = hips; pivot.position.x = s * 0.15;
    const upper = add(BABYLON.MeshBuilder.CreateBox('lu', { width: 0.17, height: 0.5, depth: 0.2 }, scene), pivot, droidMetal); upper.position.y = -0.25;
    const lower = add(BABYLON.MeshBuilder.CreateBox('ll', { width: 0.15, height: 0.42, depth: 0.17 }, scene), pivot, droidDark); lower.position.y = -0.66;
    const foot = add(BABYLON.MeshBuilder.CreateBox('lf', { width: 0.17, height: 0.08, depth: 0.3 }, scene), pivot, droidDark); foot.position.set(0, -0.86, 0.05);
    return pivot;
  });
  const torso = add(BABYLON.MeshBuilder.CreateCapsule('torso', { height: 0.78, radius: 0.28, tessellation: 12, subdivisions: 2 }, scene), root, droidMetal);
  torso.position.y = 1.2; torso.scaling.z = 0.75;
  const chest = add(BABYLON.MeshBuilder.CreateBox('chest', { width: 0.36, height: 0.06, depth: 0.05 }, scene), root, accent);
  chest.position.set(0, 1.3, 0.21);
  const back = add(BABYLON.MeshBuilder.CreateBox('pack', { width: 0.34, height: 0.42, depth: 0.14 }, scene), root, droidDark);
  back.position.set(0, 1.25, -0.25);
  const neck = new BABYLON.TransformNode('neck', scene); neck.parent = root; neck.position.y = 1.56;
  const head = add(BABYLON.MeshBuilder.CreateSphere('head', { diameter: 0.4, segments: 12 }, scene), neck, droidMetal);
  head.position.y = 0.1; head.scaling.set(1, 0.9, 1);
  const visor = add(BABYLON.MeshBuilder.CreateBox('visor', { width: 0.32, height: 0.09, depth: 0.12 }, scene), neck, accent);
  visor.position.set(0, 0.12, 0.15);
  const antenna = add(BABYLON.MeshBuilder.CreateCylinder('ant', { height: 0.22, diameter: 0.025 }, scene), neck, droidDark);
  antenna.position.set(0.12, 0.35, -0.05);
  const tip = add(BABYLON.MeshBuilder.CreateSphere('tip', { diameter: 0.05 }, scene), neck, accent); tip.position.set(0.12, 0.47, -0.05);
  // Arme + Waffe hängen an der Schulter und folgen dem Blick nach oben/unten
  const aim = new BABYLON.TransformNode('aim', scene); aim.parent = root; aim.position.set(0, 1.42, 0);
  const armR = add(BABYLON.MeshBuilder.CreateBox('ar', { width: 0.12, height: 0.12, depth: 0.42 }, scene), aim, droidMetal); armR.position.set(0.22, -0.08, 0.18);
  const armL = add(BABYLON.MeshBuilder.CreateBox('al', { width: 0.11, height: 0.11, depth: 0.5 }, scene), aim, droidMetal); armL.position.set(-0.13, -0.1, 0.25); armL.rotation.y = 0.45;
  const guns = A.WEAPONS.map((_, i) => {
    const g = makeGun(i, info.color, 0);
    g.root.parent = aim; g.root.position.set(0.1, -0.08, 0.35); g.root.scaling.setAll(1.15);
    g.root.setEnabled(false);
    g.flash = makeFlash(g.muzzle, 0, 0.5);
    for (const p of g.parts) if (shadows) shadows.addShadowCaster(p);
    return g;
  });
  const tag = nameTag(info.name + (info.bot ? ' 🤖' : ''), info.color);
  tag.parent = root; tag.position.y = 2.2;
  const shield = BABYLON.MeshBuilder.CreateSphere('shield', { diameter: 2.3, segments: 12 }, scene);
  const shm = new BABYLON.StandardMaterial('shm', scene); shm.emissiveColor = BABYLON.Color3.FromHexString(info.color); shm.alpha = 0.12; shm.disableLighting = true;
  shield.material = shm; shield.parent = root; shield.position.y = 1; shield.isPickable = false; shield.isVisible = false;
  root.setEnabled(false);
  return { root, legs, neck, aim, guns, tag, shield, phase: 0, w: -1 };
}

// ------------------------------------------------------------ Effekte
const tracerMats = A.WEAPONS.map((w, i) => {
  const m = new BABYLON.StandardMaterial('tr' + i, scene);
  m.emissiveColor = [new BABYLON.Color3(0.4, 0.95, 1), new BABYLON.Color3(1, 0.7, 0.35), new BABYLON.Color3(1, 0.3, 0.6)][i];
  m.disableLighting = true; m.alpha = 0.9;
  return m;
});
const tracers = [];
function tracer(from, to, wi) {
  const len = BABYLON.Vector3.Distance(from, to);
  if (len < 0.5) return;
  let t = tracers.find((x) => !x.mesh.isEnabled());
  if (!t) {
    if (tracers.length > 60) return;
    const mesh = BABYLON.MeshBuilder.CreateBox('tr', { width: 1, height: 1, depth: 1 }, scene);
    mesh.isPickable = false;
    t = { mesh, life: 0, max: 0 };
    tracers.push(t);
  }
  const m = t.mesh;
  m.material = tracerMats[wi];
  const thick = wi === 2 ? 0.05 : wi === 1 ? 0.02 : 0.03;
  m.scaling.set(thick, thick, len);
  m.position.copyFrom(from).addInPlace(to).scaleInPlace(0.5);
  m.lookAt(to);
  m.setEnabled(true);
  t.life = t.max = wi === 2 ? 0.35 : 0.08;
}
const sparkMat = new BABYLON.StandardMaterial('spark', scene);
sparkMat.emissiveColor = new BABYLON.Color3(1, 0.85, 0.5); sparkMat.disableLighting = true;
const sparks = [];
function spark(p, big = false, color = null) {
  let s = sparks.find((x) => !x.mesh.isEnabled());
  if (!s) {
    if (sparks.length > 40) return;
    const mesh = BABYLON.MeshBuilder.CreateSphere('sp', { diameter: 1, segments: 4 }, scene);
    mesh.isPickable = false;
    s = { mesh, life: 0 };
    sparks.push(s);
  }
  s.mesh.material = color ? glowMat(color) : sparkMat;
  s.mesh.position.copyFrom(p);
  s.size = big ? 0.5 : 0.18; s.life = s.max = big ? 0.3 : 0.15;
  s.mesh.scaling.setAll(s.size);
  s.mesh.setEnabled(true);
}
function updateEffects(dt) {
  for (const t of tracers) if (t.mesh.isEnabled()) {
    t.life -= dt;
    if (t.life <= 0) t.mesh.setEnabled(false);
    else t.mesh.visibility = t.life / t.max;
  }
  for (const s of sparks) if (s.mesh.isEnabled()) {
    s.life -= dt;
    if (s.life <= 0) s.mesh.setEnabled(false);
    else { s.mesh.scaling.setAll(s.size * (1 + (1 - s.life / s.max) * 1.5)); s.mesh.visibility = s.life / s.max; }
  }
}

// ------------------------------------------------------------ Ton (WebAudio, synthetisch)
let actx = null, master = null, noiseBuf = null;
function audio() {
  if (actx) return actx;
  try {
    actx = new (window.AudioContext || window.webkitAudioContext)();
    master = actx.createGain(); master.gain.value = save.vol; master.connect(actx.destination);
    noiseBuf = actx.createBuffer(1, actx.sampleRate, actx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  } catch { actx = null; }
  return actx;
}
function noiseHit({ freq = 1000, q = 1, dur = 0.1, vol = 0.5, type = 'bandpass', pan = 0, delay = 0 }) {
  if (!actx || !master) return;
  const t = actx.currentTime + delay;
  const src = actx.createBufferSource(); src.buffer = noiseBuf;
  const f = actx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = actx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  let out = g;
  if (actx.createStereoPanner) { const p = actx.createStereoPanner(); p.pan.value = pan; g.connect(p); out = p; }
  src.connect(f); f.connect(g); out.connect(master);
  src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05);
}
function tone({ f0 = 440, f1 = f0, dur = 0.1, vol = 0.3, type = 'sine', delay = 0 }) {
  if (!actx || !master) return;
  const t = actx.currentTime + delay;
  const o = actx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = actx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
}
const SFX = {
  shot(wi, vol = 1, pan = 0) {
    if (wi === 0) { noiseHit({ freq: 2400, q: 0.8, dur: 0.07, vol: 0.45 * vol, pan }); tone({ f0: 900, f1: 180, dur: 0.06, vol: 0.18 * vol, type: 'square' }); }
    else if (wi === 1) { noiseHit({ freq: 600, q: 0.5, dur: 0.28, vol: 0.9 * vol, type: 'lowpass', pan }); noiseHit({ freq: 3000, q: 0.7, dur: 0.06, vol: 0.4 * vol, pan }); tone({ f0: 120, f1: 40, dur: 0.25, vol: 0.4 * vol }); }
    else { noiseHit({ freq: 4500, q: 0.6, dur: 0.05, vol: 0.6 * vol, pan }); noiseHit({ freq: 300, q: 0.4, dur: 0.6, vol: 0.5 * vol, type: 'lowpass', pan }); tone({ f0: 1600, f1: 200, dur: 0.18, vol: 0.2 * vol, type: 'sawtooth' }); }
  },
  hit(head) { tone({ f0: head ? 1900 : 1300, f1: head ? 2400 : 1200, dur: 0.06, vol: 0.25, type: 'triangle' }); },
  kill() { tone({ f0: 880, dur: 0.08, vol: 0.25, type: 'square' }); tone({ f0: 1320, dur: 0.14, vol: 0.25, type: 'square', delay: 0.08 }); },
  hurt() { tone({ f0: 160, f1: 60, dur: 0.18, vol: 0.5 }); noiseHit({ freq: 400, dur: 0.12, vol: 0.3, type: 'lowpass' }); },
  reload() { noiseHit({ freq: 3000, q: 4, dur: 0.04, vol: 0.3 }); noiseHit({ freq: 2000, q: 4, dur: 0.05, vol: 0.3, delay: 0.25 }); },
  ready() { noiseHit({ freq: 2600, q: 5, dur: 0.05, vol: 0.35 }); tone({ f0: 600, f1: 900, dur: 0.05, vol: 0.12, type: 'square', delay: 0.04 }); },
  empty() { noiseHit({ freq: 5000, q: 6, dur: 0.03, vol: 0.25 }); },
  step() { noiseHit({ freq: 180 + Math.random() * 80, q: 1.2, dur: 0.07, vol: 0.18, type: 'lowpass' }); },
  jump() { noiseHit({ freq: 300, dur: 0.08, vol: 0.15, type: 'lowpass' }); },
  land() { noiseHit({ freq: 160, dur: 0.12, vol: 0.35, type: 'lowpass' }); },
  heal() { [523, 659, 784, 1046].forEach((f, i) => tone({ f0: f, dur: 0.1, vol: 0.15, type: 'triangle', delay: i * 0.06 })); },
  spawn() { tone({ f0: 300, f1: 1200, dur: 0.35, vol: 0.15, type: 'sawtooth' }); },
  die() { tone({ f0: 400, f1: 50, dur: 0.7, vol: 0.3, type: 'sawtooth' }); },
};

// ------------------------------------------------------------ Zustand
const me = {
  id: 0, admin: false, life: 0, alive: false, body: A.newBody(0, 0, -20), yaw: 0, pitch: 0, hp: A.MAX_HP,
  w: 0, prevW: 1, ammo: A.WEAPONS.map((w) => w.mag), reloadEnd: 0, reloadW: -1, nextShot: 0, swapEnd: 0,
  zoom: false, recoil: 0, bob: 0, stepT: 0, deadAt: 0, killer: null, deathPos: null, wasGround: true,
};
const others = new Map();   // id -> { info, model, snaps: [], alive, ... }
let room = null;            // letzte 'room'-Nachricht
let scores = new Map();     // id -> [kills, deaths]
let ws = null, connected = false, inGame = false, playing = false;
let serverOffset = null;    // Serverzeit - lokale Zeit
let rtt = 80, lastSend = 0, lastPing = 0;
const keys = new Set();
let mouseDown = false, chatOpen = false, boardOpen = false;
const INTERP = 100;

// ------------------------------------------------------------ Menü
const ROOM_FROM_URL = (new URLSearchParams(location.search).get('raum') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
function setupMenu() {
  $('name').value = save.name;
  const syncPw = () => ($('pwRow').hidden = $('name').value.trim().toLowerCase() !== ADMIN_NAME);
  $('name').addEventListener('input', syncPw); syncPw();
  const cols = $('colors');
  for (const c of A.COLORS) {
    const b = document.createElement('button');
    b.style.background = c; b.style.color = c; b.title = c;
    if (c === save.color) b.classList.add('sel');
    b.onclick = () => { save.color = c; persist(); [...cols.children].forEach((x) => x.classList.toggle('sel', x === b)); buildViewmodels(); showWeapon(); if (connected) sendMsg({ t: 'color', color: c }); };
    cols.appendChild(b);
  }
  for (const id of ['sens', 'sens2']) {
    $(id).value = save.sens;
    $(id).addEventListener('input', (e) => { save.sens = +e.target.value; $('sens').value = $('sens2').value = save.sens; persist(); });
  }
  $('fov').value = save.fov; $('fov').addEventListener('input', (e) => { save.fov = +e.target.value; persist(); });
  $('quality').value = save.quality; $('quality').addEventListener('change', (e) => { save.quality = e.target.value; persist(); location.reload(); });
  $('vol').value = save.vol; $('vol').addEventListener('input', (e) => { save.vol = +e.target.value; persist(); if (master) master.gain.value = save.vol; });
  if (ROOM_FROM_URL.length === 4) { $('inviteRow').hidden = false; $('inviteCode').textContent = ROOM_FROM_URL; $('code').value = ROOM_FROM_URL; }
  $('quick').onclick = () => start({ t: 'quick' });
  $('create').onclick = () => start({ t: 'create' });
  $('joinCode').onclick = () => start({ t: 'code', code: $('code').value });
  $('joinInvite').onclick = () => start({ t: 'code', code: ROOM_FROM_URL });
  $('code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('joinCode').click(); });
  $('resume').onclick = () => resume();
  $('leave').onclick = () => { sendMsg({ t: 'leave' }); };
  $('pInvite').onclick = $('inviteBtn').onclick = copyInvite;
  $('botMinus').onclick = () => room && sendMsg({ t: 'bots', n: room.bots - 1 });
  $('botPlus').onclick = () => room && sendMsg({ t: 'bots', n: room.bots + 1 });
}

function inviteLink() { return room ? `${location.origin}/arena/?raum=${room.code}` : location.href; }
async function copyInvite() {
  const link = inviteLink();
  try {
    if (navigator.share && isTouch) { await navigator.share({ title: 'Blitzfeld', text: `Komm in meinen Blitzfeld-Raum ${room?.code}!`, url: link }); return; }
    await navigator.clipboard.writeText(link);
    toast(`Link kopiert: ${link}`);
  } catch { toast(link, 6000); }
}

let toastTimer = 0;
function toast(text, ms = 2500) { $('toast').textContent = text; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => ($('toast').hidden = true), ms); }

function start(action) {
  audio();
  const name = $('name').value.trim();
  if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) { $('err').textContent = 'Name: 3–16 Zeichen, nur Buchstaben, Zahlen, _'; return; }
  if (action.t === 'code' && !/^[A-Za-z0-9]{4}$/.test(String(action.code || '').trim())) { $('err').textContent = 'Der Code hat 4 Zeichen.'; return; }
  save.name = name; persist();
  $('err').textContent = '';
  pendingAction = action;
  if (connected) { sendMsg(action); return; }
  connect(name, $('pw').value);
}
let pendingAction = null;

function renderStats(stats) {
  if (!stats) return;
  const kd = stats.deaths ? (stats.kills / stats.deaths).toFixed(2) : stats.kills;
  $('myStats').innerHTML = `<div><small>Runden</small><b>${stats.matches}</b></div><div><small>Siege</small><b>${stats.wins}</b></div><div><small>Treffer</small><b>${stats.kills}</b></div><div><small>K/D</small><b>${kd}</b></div>`;
}
function renderBest(board) {
  if (!board) return;
  $('best').innerHTML = '<tr><th>#</th><th>Name</th><th class="n">Siege</th><th class="n">Ausgeschaltet</th></tr>' +
    board.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.display)}</td><td class="n">${r.wins}</td><td class="n">${r.kills}</td></tr>`).join('');
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ------------------------------------------------------------ Netzwerk
function sendMsg(m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }
function connect(name, password) {
  $('err').textContent = 'Verbinde …';
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/arena-ws`);
  ws.onopen = () => sendMsg({ t: 'join', name, password, color: save.color });
  ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } onMsg(m); };
  ws.onclose = () => {
    const was = connected;
    connected = false; ws = null;
    if (inGame) leaveGame();
    if (was) $('err').textContent = 'Verbindung getrennt.';
    else if (!$('err').textContent || $('err').textContent === 'Verbinde …') $('err').textContent = 'Keine Verbindung zum Server.';
  };
}

function onMsg(m) {
  switch (m.t) {
    case 'error':
      if (!connected) { $('err').textContent = m.text; ws?.close(); }
      else if (inGame) toast(m.text); else $('err').textContent = m.text;
      return;
    case 'welcome':
      connected = true; me.id = m.id; me.admin = m.admin;
      $('err').textContent = '';
      renderStats(m.stats); renderBest(m.board);
      if (pendingAction) sendMsg(pendingAction);
      return;
    case 'joined': enterGame(m); return;
    case 'left': leaveGame(); return;
    case 'room': onRoom(m); return;
    case 'spawn': onSpawn(m); return;
    case 'snap': onSnap(m); return;
    case 'shot': onShot(m); return;
    case 'hit': onHit(m); return;
    case 'dmg': onDmg(m); return;
    case 'kill': onKill(m); return;
    case 'leave': { const o = others.get(m.id); if (o) { disposeOther(o); others.delete(m.id); } scores.delete(m.id); return; }
    case 'correct': if (m.life === me.life) { me.body.x = m.p[0]; me.body.y = m.p[1]; me.body.z = m.p[2]; me.body.vx = me.body.vz = me.body.vy = 0; } return;
    case 'pk': onPickup(m); return;
    case 'ammo': me.ammo[m.w] = m.n; return;
    case 'end': onEnd(m); return;
    case 'stats': renderStats(m.stats); return;
    case 'pong': rtt = rtt * 0.7 + (performance.now() - m.c) * 0.3; $('netInfo').textContent = `${Math.round(rtt)} ms`; return;
    case 'chat': chatLine(m.from, m.text, m.sys, m.color); return;
    case 'announce': centerMsg('📢 ' + m.text, 4000); chatLine('Durchsage', m.text, true); return;
    case 'kicked': toast(m.text, 6000); $('err').textContent = m.text; return;
  }
}

function enterGame(m) {
  inGame = true;
  history.replaceState(null, '', `/arena/?raum=${m.code}`);
  $('menu').hidden = true; $('hud').hidden = false; $('loading').hidden = true;
  $('touch').hidden = !isTouch;
  me.life = m.life;
  scores.clear();
  showWeapon();
  if (!isTouch) { $('pause').hidden = false; $('resume').textContent = '▶ Los geht’s (Klick)'; } else playing = true;
}

function leaveGame() {
  inGame = false; playing = false; me.alive = false;
  for (const o of others.values()) disposeOther(o);
  others.clear(); room = null;
  if (document.pointerLockElement) document.exitPointerLock();
  $('hud').hidden = true; $('pause').hidden = true; $('dead').hidden = true; $('results').hidden = true; $('board').hidden = true;
  $('menu').hidden = false;
  history.replaceState(null, '', '/arena/');
}

function onRoom(m) {
  const prevState = room?.state;
  room = m;
  room.receivedAt = performance.now();
  $('roomCode').textContent = `RAUM ${m.code}`;
  $('pCode').textContent = m.code;
  $('pPriv').textContent = m.priv ? '(privat)' : '(öffentlich)';
  $('botNum').textContent = m.bots;
  const canBots = m.host === me.id || me.admin;
  $('botMinus').disabled = $('botPlus').disabled = !canBots;
  for (const p of m.players) {
    scores.set(p.id, [p.k, p.d]);
    if (p.id === me.id) continue;
    let o = others.get(p.id);
    if (!o) { o = { info: p, model: makeDroid(p), snaps: [], alive: false }; others.set(p.id, o); }
    else if (o.info.color !== p.color) { disposeOther(o); o.model = makeDroid(p); o.info = p; }
    o.info = p;
  }
  for (const [id, o] of others) if (!m.players.some((p) => p.id === id)) { disposeOther(o); others.delete(id); }
  $('pPlayers').innerHTML = m.players.map((p) => `<span class="dot" style="color:${p.color};background:${p.color}"></span>${esc(p.name)}${p.bot ? ' 🤖' : ''}${p.id === m.host ? ' 👑' : ''}`).join(' · ');
  if (prevState === 'end' && m.state === 'play') $('results').hidden = true;
  m.pk.forEach((on, i) => pickupMeshes[i]?.setEnabled(!!on));
  updateBoard();
}

function onSpawn(m) {
  if (m.id === me.id) {
    me.life = m.life; me.alive = true; me.hp = m.hp;
    me.body = A.newBody(m.p[0], m.p[1], m.p[2]);
    me.yaw = m.yaw; me.pitch = 0;
    me.ammo = A.WEAPONS.map((w) => w.mag); me.reloadEnd = 0; me.reloadW = -1; me.zoom = false;
    $('dead').hidden = true; $('results').hidden = true;
    setHp(me.hp); showWeapon();
    SFX.spawn();
    return;
  }
  const o = others.get(m.id);
  if (!o) return;
  o.alive = true; o.snaps = [{ t: serverNow() - INTERP - 1, x: m.p[0], y: m.p[1], z: m.p[2], yaw: m.yaw, pitch: 0, w: 0, f: 1 }];
  o.model.root.setEnabled(true);
}

function serverNow() { return performance.now() + (serverOffset ?? 0); }
function onSnap(m) {
  const now = performance.now();
  const off = m.st - now;
  // kleinste Verzögerung bevorzugen, langsam anpassen
  if (serverOffset == null) serverOffset = off;
  else serverOffset = off > serverOffset ? serverOffset + (off - serverOffset) * 0.02 : serverOffset + (off - serverOffset) * 0.2;
  for (const p of m.p) {
    const [id, x, y, z, yaw, pitch, w, f] = p;
    if (id === me.id) continue;
    const o = others.get(id);
    if (!o) continue;
    if (!o.alive) { o.alive = true; o.model.root.setEnabled(true); }
    o.snaps.push({ t: m.st, x, y, z, yaw, pitch, w, f });
    if (o.snaps.length > 30) o.snaps.shift();
  }
}

function disposeOther(o) {
  const md = o.model;
  md.tag.material.diffuseTexture?.dispose(); md.tag.material.dispose(); md.shield.material.dispose();
  md.root.dispose(false, false); // gemeinsame Materialien behalten
}

// ------------------------------------------------------------ Schüsse
const v3 = (a) => new BABYLON.Vector3(a[0], a[1], a[2]);
function onShot(m) {
  const o = others.get(m.id);
  let from = v3(m.o);
  if (o && o.model.root.isEnabled()) {
    const g = o.model.guns[m.w];
    if (g) { from = g.muzzle.getAbsolutePosition().clone(); g.flash.isVisible = true; g.flashT = 0.05; g.flash.rotation.z = Math.random() * 6; }
  }
  for (const e of m.e) {
    const to = v3(e);
    tracer(from, to, m.w);
    spark(to, false, e[3] ? '#ff3b55' : null);
  }
  const d = BABYLON.Vector3.Distance(from, cam.position);
  const right = cam.getDirection(BABYLON.Axis.X);
  const pan = BABYLON.Vector3.Dot(from.subtract(cam.position).normalize(), right);
  SFX.shot(m.w, Math.min(1, 6 / (d + 4)), Math.max(-1, Math.min(1, pan)));
}

let hitTimer = 0;
function onHit(m) {
  const h = $('hitmark');
  h.className = 'on' + (m.kill ? ' kill' : m.head ? ' head' : '');
  hitTimer = 0.18;
  SFX.hit(m.head);
}
function onDmg(m) {
  me.hp = m.hp; setHp(me.hp);
  $('vignette').style.opacity = String(Math.min(0.9, 0.3 + m.dmg / 60));
  setTimeout(() => ($('vignette').style.opacity = me.hp < 30 ? '0.35' : '0'), 250);
  // Richtung zum Schützen
  const ang = Math.atan2(m.p[0] - me.body.x, m.p[2] - me.body.z) - me.yaw;
  const i = document.createElement('i');
  i.style.transform = `rotate(${ang}rad)`;
  $('dmgDirs').appendChild(i);
  setTimeout(() => (i.style.opacity = '0'), 400);
  setTimeout(() => i.remove(), 1500);
  SFX.hurt();
  if (navigator.vibrate && isTouch) navigator.vibrate(30);
}

const nameOf = (id) => (id === me.id ? save.name : others.get(id)?.info.name || '?');
const colorOf = (id) => (id === me.id ? save.color : others.get(id)?.info.color || '#fff');
const STREAKS = { 2: 'DOPPELT!', 3: 'DREIFACH!', 5: 'UNAUFHALTSAM!', 8: 'LEGENDÄR!' };
function onKill(m) {
  for (const [id, k, d] of m.s) scores.set(id, [k, d]);
  const icon = ['⚡', '💥', '🎯'][m.w] || '•';
  const div = document.createElement('div');
  if (m.k === me.id || m.v === me.id) div.className = 'mine';
  div.innerHTML = m.k && m.k !== m.v
    ? `<span style="color:${colorOf(m.k)}">${esc(nameOf(m.k))}</span><em>${icon}${m.head ? ' 🎯' : ''}</em><span style="color:${colorOf(m.v)}">${esc(nameOf(m.v))}</span>`
    : `<span style="color:${colorOf(m.v)}">${esc(nameOf(m.v))}</span><em>☠</em>`;
  $('feed').prepend(div);
  while ($('feed').children.length > 5) $('feed').lastChild.remove();
  setTimeout(() => div.remove(), 6000);
  if (m.k === me.id && m.v !== me.id) {
    SFX.kill();
    centerMsg(`${m.head ? '🎯 KOPFTREFFER · ' : ''}Ausgeschaltet: ${nameOf(m.v)}`, 1800, STREAKS[m.streak]);
  }
  if (m.v === me.id) {
    me.alive = false; me.deadAt = performance.now(); me.zoom = false;
    me.killer = m.k && m.k !== me.id ? m.k : null;
    me.deathPos = new BABYLON.Vector3(me.body.x, me.body.y + A.EYE_H, me.body.z);
    $('deadBy').innerHTML = me.killer ? `Ausgeschaltet von <span style="color:${colorOf(me.killer)}">${esc(nameOf(me.killer))}</span>` : 'Ausgeschaltet';
    $('dead').hidden = false;
    SFX.die();
  } else {
    const o = others.get(m.v);
    if (o) { o.alive = false; spark(o.model.root.position.add(new BABYLON.Vector3(0, 1.1, 0)), true, o.info.color); o.model.root.setEnabled(false); }
  }
  updateBoard();
}

function onPickup(m) {
  pickupMeshes[m.i].setEnabled(!!m.on);
  if (!m.on && m.by === me.id) { me.hp = m.hp; setHp(me.hp); SFX.heal(); centerMsg('+ Leben', 900); }
}

function onEnd(m) {
  me.alive = false; $('dead').hidden = true;
  const mine = m.ranking.find((r) => r.id === me.id);
  $('resTitle').textContent = mine?.place === 1 ? '🏆 Du hast gewonnen!' : `Runde vorbei – Platz ${mine?.place ?? '?'}`;
  $('resTable').innerHTML = '<tr><th>#</th><th>Name</th><th class="n">Ausgeschaltet</th><th class="n">Erwischt</th></tr>' +
    m.ranking.map((r) => `<tr class="${r.id === me.id ? 'me' : ''}${r.bot ? ' bot' : ''}"><td>${r.place}</td><td><span class="dot" style="color:${colorOf(r.id)};background:${colorOf(r.id)}"></span>${esc(r.name)}${r.bot ? ' 🤖' : ''}</td><td class="n">${r.k}</td><td class="n">${r.d}</td></tr>`).join('');
  $('results').hidden = false;
  endNextAt = performance.now() + m.next;
  renderBest(m.board);
  for (const o of others.values()) { o.alive = false; o.model.root.setEnabled(false); }
}
let endNextAt = 0;

// ------------------------------------------------------------ HUD
function setHp(hp) {
  $('hpNum').textContent = Math.max(0, Math.round(hp));
  $('hpBar').firstElementChild.style.width = `${Math.max(0, hp)}%`;
  $('hpBar').classList.toggle('low', hp < 35);
}
function showWeapon() {
  vmGuns.forEach((g, i) => g.root.setEnabled(i === me.w));
  const w = A.WEAPONS[me.w];
  $('wName').textContent = w.name;
  $('ammoMax').textContent = `/ ${w.mag}`;
  $('slots').innerHTML = A.WEAPONS.map((x, i) => `<span class="${i === me.w ? 'on' : ''}">${i + 1} ${x.name}</span>`).join('');
}
function centerMsg(text, ms = 1500, big = null) {
  const c = $('center');
  c.innerHTML = (big ? `<div class="big">${big}</div>` : '') + `<div>${esc(text)}</div>`;
  clearTimeout(centerMsg.t);
  centerMsg.t = setTimeout(() => (c.innerHTML = ''), ms);
}
function chatLine(from, text, sys, color) {
  const d = document.createElement('div');
  if (sys) d.className = 'sys';
  d.innerHTML = sys ? esc(text) : `<b style="color:${color || '#fff'}">${esc(from)}:</b> ${esc(text)}`;
  $('chatLog').appendChild(d);
  while ($('chatLog').children.length > 7) $('chatLog').firstChild.remove();
  setTimeout(() => (d.style.opacity = '0'), 9000);
  setTimeout(() => d.remove(), 10000);
}
function updateBoard() {
  if (!room) return;
  const rows = room.players.map((p) => ({ ...p, k: scores.get(p.id)?.[0] ?? 0, d: scores.get(p.id)?.[1] ?? 0 }))
    .sort((a, b) => b.k - a.k || a.d - b.d);
  $('boardTable').innerHTML = '<tr><th>#</th><th>Name</th><th class="n">Ausgeschaltet</th><th class="n">Erwischt</th></tr>' +
    rows.map((r, i) => `<tr class="${r.id === me.id ? 'me' : ''}${r.bot ? ' bot' : ''}"><td>${i + 1}</td><td><span class="dot" style="color:${r.color};background:${r.color}"></span>${esc(r.name)}${r.bot ? ' 🤖' : ''}${r.id === room.host ? ' 👑' : ''}</td><td class="n">${r.k}</td><td class="n">${r.d}</td></tr>`).join('');
  $('boardInfo').textContent = `· Raum ${room.code} · bis ${room.limit}`;
  const lead = rows[0];
  const myPlace = rows.findIndex((r) => r.id === me.id) + 1;
  $('lead').textContent = lead ? `Führung: ${lead.name} ${lead.k}/${room.limit} · Du: Platz ${myPlace} (${scores.get(me.id)?.[0] ?? 0})` : '';
}

// ------------------------------------------------------------ Eingabe
function lockPointer() { if (!isTouch && canvas.requestPointerLock) { try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch {} } }
function resume() { audio(); actx?.resume?.(); $('pause').hidden = true; playing = true; lockPointer(); }
function pause() { if (!inGame) return; playing = false; mouseDown = false; me.zoom = false; $('pause').hidden = false; $('resume').textContent = '▶ Weiter'; keys.clear(); }

document.addEventListener('pointerlockchange', () => {
  if (!document.pointerLockElement && inGame && !chatOpen && !isTouch) pause();
});
canvas.addEventListener('click', () => { if (inGame && playing && !document.pointerLockElement && !isTouch) lockPointer(); });
document.addEventListener('mousemove', (e) => {
  if (!playing || !document.pointerLockElement) return;
  look(e.movementX, e.movementY, 0.0022);
});
function look(dx, dy, k) {
  const z = me.zoom ? (me.w === 2 ? 1 / A.WEAPONS[2].zoom : 0.75) : 1;
  me.yaw += dx * k * save.sens * z;
  me.pitch = Math.max(-1.5, Math.min(1.5, me.pitch + dy * k * save.sens * z));
}
document.addEventListener('mousedown', (e) => {
  if (!playing || !document.pointerLockElement) return;
  if (e.button === 0) { mouseDown = true; tryFire(true); }
  if (e.button === 2) me.zoom = true;
});
document.addEventListener('mouseup', (e) => { if (e.button === 0) mouseDown = false; if (e.button === 2) me.zoom = false; });
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('wheel', (e) => { if (playing) switchWeapon((me.w + (e.deltaY > 0 ? 1 : 2)) % 3); });

document.addEventListener('keydown', (e) => {
  if (!inGame) return;
  if (chatOpen) {
    if (e.key === 'Enter') { const t = $('chatIn').value.trim(); if (t) sendMsg({ t: 'chat', text: t }); closeChat(); }
    else if (e.key === 'Escape') closeChat();
    return;
  }
  if (e.code === 'Tab') { e.preventDefault(); boardOpen = true; $('board').hidden = false; return; }
  if (!playing) return;
  if (e.key === 'Enter' || e.code === 'KeyT') { e.preventDefault(); openChat(); return; }
  keys.add(e.code);
  if (e.code === 'KeyR') startReload();
  if (e.code === 'Digit1') switchWeapon(0);
  if (e.code === 'Digit2') switchWeapon(1);
  if (e.code === 'Digit3') switchWeapon(2);
  if (e.code === 'KeyQ') switchWeapon(me.prevW);
  if (e.code === 'KeyP') pause();
});
document.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  if (e.code === 'Tab') { boardOpen = false; $('board').hidden = true; }
});
window.addEventListener('blur', () => { keys.clear(); mouseDown = false; });

function openChat() {
  chatOpen = true; $('chatIn').hidden = false; $('chatIn').value = ''; keys.clear(); mouseDown = false;
  if (document.pointerLockElement) document.exitPointerLock();
  setTimeout(() => $('chatIn').focus(), 0);
}
function closeChat() {
  chatOpen = false; $('chatIn').hidden = true; $('chatIn').blur();
  if (inGame && !isTouch) { $('pause').hidden = true; playing = true; lockPointer(); }
}

// Touch-Steuerung
const touchState = { move: null, look: null, fire: null, mx: 0, my: 0, sprint: false };
function setupTouch() {
  if (!isTouch) return;
  const stick = $('stick'), knob = stick.firstElementChild;
  const STICK_R = 55;
  const hud = $('hud');
  hud.style.pointerEvents = 'none';
  canvas.addEventListener('touchstart', (e) => {
    for (const t of e.changedTouches) {
      if (t.clientX < innerWidth * 0.42 && !touchState.move) {
        touchState.move = { id: t.identifier, x: t.clientX, y: t.clientY };
        stick.style.left = `${t.clientX - 60}px`; stick.style.top = `${t.clientY - 60}px`; stick.style.bottom = 'auto'; stick.style.opacity = '0.9';
      } else if (!touchState.look) touchState.look = { id: t.identifier, x: t.clientX, y: t.clientY };
    }
    e.preventDefault();
  }, { passive: false });
  const moveTouch = (e) => {
    for (const t of e.changedTouches) {
      if (touchState.move && t.identifier === touchState.move.id) {
        let dx = t.clientX - touchState.move.x, dy = t.clientY - touchState.move.y;
        const l = Math.hypot(dx, dy);
        touchState.sprint = -dy > STICK_R * 1.15;
        if (l > STICK_R) { dx *= STICK_R / l; dy *= STICK_R / l; }
        touchState.mx = dx / STICK_R; touchState.my = -dy / STICK_R;
        knob.style.transform = `translate(${dx}px, ${dy}px)`;
      }
      for (const k of ['look', 'fire']) {
        const s = touchState[k];
        if (s && t.identifier === s.id) { look(t.clientX - s.x, t.clientY - s.y, 0.0055); s.x = t.clientX; s.y = t.clientY; }
      }
    }
  };
  const endTouch = (e) => {
    for (const t of e.changedTouches) {
      if (touchState.move && t.identifier === touchState.move.id) {
        touchState.move = null; touchState.mx = touchState.my = 0; touchState.sprint = false;
        knob.style.transform = ''; stick.style.opacity = '0.5';
      }
      if (touchState.look && t.identifier === touchState.look.id) touchState.look = null;
      if (touchState.fire && t.identifier === touchState.fire.id) { touchState.fire = null; mouseDown = false; $('tFire').classList.remove('on'); }
    }
  };
  window.addEventListener('touchmove', moveTouch, { passive: false });
  window.addEventListener('touchend', endTouch);
  window.addEventListener('touchcancel', endTouch);
  const btn = (id, down, up) => {
    const b = $(id);
    b.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); audio(); down(e.changedTouches[0]); b.classList.add('on'); }, { passive: false });
    b.addEventListener('touchend', (e) => { e.preventDefault(); up?.(); if (id !== 'tZoom') b.classList.remove('on'); }, { passive: false });
  };
  btn('tFire', (t) => { touchState.fire = { id: t.identifier, x: t.clientX, y: t.clientY }; mouseDown = true; tryFire(true); });
  btn('tJump', () => keys.add('Space'), () => keys.delete('Space'));
  btn('tReload', () => startReload());
  btn('tSwap', () => switchWeapon((me.w + 1) % 3));
  btn('tZoom', () => { me.zoom = !me.zoom; $('tZoom').classList.toggle('on', me.zoom); });
  btn('tMenu', () => { if ($('pause').hidden) pause(); else resume(); });
  btn('tBoard', () => { boardOpen = !boardOpen; $('board').hidden = !boardOpen; });
  btn('tChat', () => { const t = prompt('Nachricht'); if (t) sendMsg({ t: 'chat', text: t }); });
}

// ------------------------------------------------------------ Waffen-Logik
function canAct() { return me.alive && playing && room?.state !== 'end'; }
function switchWeapon(i) {
  if (i === me.w || !A.WEAPONS[i]) return;
  me.prevW = me.w; me.w = i;
  me.reloadEnd = 0; me.reloadW = -1;
  me.swapEnd = performance.now() + 300;
  me.nextShot = Math.max(me.nextShot, me.swapEnd);
  $('reloadHint').hidden = true;
  showWeapon();
  SFX.ready();
}
function startReload() {
  const w = A.WEAPONS[me.w];
  if (!canAct() || me.reloadEnd || me.ammo[me.w] >= w.mag) return;
  me.reloadW = me.w; me.reloadEnd = performance.now() + w.reload * 1000;
  sendMsg({ t: 'reload', w: me.w });
  $('reloadHint').hidden = false;
  SFX.reload();
}
const fireRand = Math.random;
function currentSpread() {
  const w = A.WEAPONS[me.w];
  const moving = Math.hypot(me.body.vx, me.body.vz) / A.SPRINT;
  let s = w.spread + w.moveSpread * moving + (me.body.ground ? 0 : 0.04);
  if (me.zoom) s *= me.w === 2 ? 0.2 : 0.55;
  else if (me.w === 2) s += 0.045; // Langlauf ohne Zielfernrohr ungenau
  return s;
}
function tryFire(click) {
  if (!canAct()) return;
  const now = performance.now();
  const w = A.WEAPONS[me.w];
  if (!w.auto && !click) return;
  if (now < me.nextShot) return;
  if (me.reloadEnd) return;
  if (me.ammo[me.w] <= 0) { SFX.empty(); startReload(); me.nextShot = now + 250; return; }
  me.nextShot = now + 1000 / w.rate;
  me.ammo[me.w]--;
  const eye = [me.body.x, me.body.y + A.EYE_H, me.body.z];
  const base = A.dirFrom(me.yaw, me.pitch);
  const spread = currentSpread();
  const dirs = [];
  for (let i = 0; i < w.pellets; i++) dirs.push(A.spreadDir(base, spread, fireRand).map((v) => Math.round(v * 10000) / 10000));
  sendMsg({ t: 'fire', l: me.life, w: me.w, o: eye.map((v) => Math.round(v * 100) / 100), d: dirs, p: [me.body.x, me.body.y, me.body.z], yaw: me.yaw, pitch: me.pitch, g: me.body.ground });
  // Effekte lokal
  const g = vmGuns[me.w];
  const from = g.muzzle.getAbsolutePosition().clone();
  for (const d of dirs) {
    let t = Math.min(w.range, A.rayWorld(eye, d, w.range));
    let hitPlayer = false;
    for (const o of others.values()) {
      if (!o.alive || !o.model.root.isEnabled()) continue;
      const h = A.rayPlayer(eye, d, o.model.root.position);
      if (h && h.t < t) { t = h.t; hitPlayer = true; }
    }
    const end = new BABYLON.Vector3(eye[0] + d[0] * t, eye[1] + d[1] * t, eye[2] + d[2] * t);
    tracer(from, end, me.w);
    if (t < w.range) spark(end, false, hitPlayer ? '#ff3b55' : null);
  }
  g.flash.isVisible = true; g.flashT = 0.045; g.flash.rotation.z = Math.random() * 6;
  muzzleLight.position.copyFrom(from); muzzleLight.intensity = Q === 'low' ? 0 : 2.2;
  me.recoil += w.kick * 1.4;
  me.pitch -= w.kick * (me.zoom ? 0.5 : 1);
  me.yaw += (Math.random() - 0.5) * w.kick * 0.4;
  SFX.shot(me.w, 0.9);
  if (me.ammo[me.w] === 0) setTimeout(startReload, 200);
}

// ------------------------------------------------------------ Hauptschleife
let lastFrame = performance.now();
function frame() {
  const now = performance.now();
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  if (inGame) updateGame(dt, now);
  else menuCamera(now);
  updateEffects(dt);
  // Heilpakete drehen
  for (const p of pickupMeshes) { p.rotation.y += dt * 1.8; p.position.y = p.position.y + Math.sin(now / 300) * 0.002; }
  scene.render();
}

function menuCamera(now) {
  const a = now / 9000;
  cam.position.set(Math.sin(a) * 30, 14, Math.cos(a) * 30);
  cam.setTarget(new BABYLON.Vector3(0, 2, 0));
  vmRoot.setEnabled(false);
}

function updateGame(dt, now) {
  // Eingabe -> Bewegung
  let f = 0, s = 0, jump = false, sprint = false;
  if (playing && me.alive && room?.state !== 'end') {
    if (keys.has('KeyW') || keys.has('ArrowUp')) f += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) f -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) s += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) s -= 1;
    jump = keys.has('Space');
    sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
    if (isTouch) { f += touchState.my; s += touchState.mx; sprint = sprint || touchState.sprint; }
    if (me.zoom || mouseDown) sprint = false;
  }
  if (me.alive) {
    const wasGround = me.body.ground;
    const vyBefore = me.body.vy;
    A.stepBody(me.body, { f, s, yaw: me.yaw, jump, sprint }, dt);
    if (jump && wasGround && !me.body.ground) SFX.jump();
    if (!wasGround && me.body.ground && vyBefore < -6) SFX.land();
    const speed = Math.hypot(me.body.vx, me.body.vz);
    if (me.body.ground && speed > 1) {
      me.stepT -= dt * speed;
      if (me.stepT <= 0) { me.stepT = 2.4; SFX.step(); }
    }
    me.bob += dt * speed * (me.body.ground ? 1.6 : 0);
    if (me.body.y < -5) { me.body.y = 0; }
    // Nachladen fertig?
    if (me.reloadEnd && now >= me.reloadEnd) {
      me.ammo[me.reloadW] = A.WEAPONS[me.reloadW].mag; me.reloadEnd = 0; me.reloadW = -1;
      $('reloadHint').hidden = true; SFX.ready();
    }
    if (mouseDown) tryFire(false);
    // senden (15 Hz)
    if (now - lastSend > 66) {
      lastSend = now;
      sendMsg({ t: 'st', l: me.life, p: [r2(me.body.x), r2(me.body.y), r2(me.body.z)], vy: r2(me.body.vy), g: me.body.ground, yaw: r3(me.yaw), pitch: r3(me.pitch), w: me.w, s: sprint && f > 0.3 });
    }
  }
  if (now - lastPing > 2000) { lastPing = now; sendMsg({ t: 'ping', c: now, rtt: Math.round(rtt) }); }

  // Kamera
  me.recoil *= Math.exp(-dt * 12);
  const targetFov = (save.fov * Math.PI) / 180 / (me.zoom ? (me.w === 2 ? A.WEAPONS[2].zoom : 1.25) : 1);
  cam.fov += (targetFov - cam.fov) * Math.min(1, dt * 18);
  if (me.alive) {
    const bobY = Math.sin(me.bob * 2) * 0.035, bobX = Math.cos(me.bob) * 0.02;
    cam.position.set(me.body.x, me.body.y + A.EYE_H + bobY * 0.5, me.body.z);
    cam.rotation.set(me.pitch - me.recoil * 0.3, me.yaw, 0);
    vmRoot.setEnabled(!(me.zoom && me.w === 2));
    const swap = Math.max(0, (me.swapEnd - now) / 300);
    const reloadDip = me.reloadEnd ? Math.sin(Math.min(1, 1 - (me.reloadEnd - now) / (A.WEAPONS[me.w].reload * 1000)) * Math.PI) : 0;
    const ads = me.zoom && me.w !== 2;
    vmRoot.position.set(
      (ads ? 0 : VM_BASE.x) + bobX,
      (ads ? -0.13 : VM_BASE.y) + bobY - swap * 0.3 - reloadDip * 0.12,
      VM_BASE.z - me.recoil * 1.5,
    );
    vmRoot.rotation.set(-me.recoil * 2 + reloadDip * 0.6, 0, reloadDip * 0.3);
  } else {
    vmRoot.setEnabled(false);
    // Todeskamera: hochziehen und zum Gegner schauen
    if (me.deathPos) {
      const k = Math.min(1, (now - me.deadAt) / 800);
      cam.position.set(me.deathPos.x, me.deathPos.y + k * 2.5, me.deathPos.z);
      const killer = me.killer && others.get(me.killer);
      if (killer && killer.model.root.isEnabled()) cam.setTarget(killer.model.root.position.add(new BABYLON.Vector3(0, 1.2, 0)));
    }
    if (!$('dead').hidden) {
      const left = Math.max(0, 3 - (now - me.deadAt) / 1000);
      $('deadIn').textContent = left > 0 ? `Zurück in ${left.toFixed(1)} s …` : 'Gleich geht’s weiter …';
    }
  }
  muzzleLight.intensity *= Math.exp(-dt * 40);
  for (const g of vmGuns) if (g.flashT > 0) { g.flashT -= dt; if (g.flashT <= 0) g.flash.isVisible = false; }

  // Andere Spieler (interpoliert)
  const rt = serverNow() - INTERP;
  for (const o of others.values()) {
    const md = o.model;
    for (const g of md.guns) if (g.flashT > 0) { g.flashT -= dt; if (g.flashT <= 0) g.flash.isVisible = false; }
    if (!o.alive || !o.snaps.length) continue;
    let a = o.snaps[0], b = a;
    for (let i = o.snaps.length - 1; i >= 0; i--) if (o.snaps[i].t <= rt) { a = o.snaps[i]; b = o.snaps[i + 1] || a; break; }
    const k = b.t > a.t ? Math.min(1, Math.max(0, (rt - a.t) / (b.t - a.t))) : 0;
    const x = a.x + (b.x - a.x) * k, y = a.y + (b.y - a.y) * k, z = a.z + (b.z - a.z) * k;
    let dy = b.yaw - a.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    const yaw = a.yaw + dy * k, pitch = a.pitch + (b.pitch - a.pitch) * k;
    const prev = md.root.position.clone();
    md.root.position.set(x, y, z);
    md.root.rotation.y = yaw;
    md.neck.rotation.x = pitch * 0.6;
    md.aim.rotation.x = pitch;
    const speed = BABYLON.Vector3.Distance(prev, md.root.position) / Math.max(dt, 1e-3);
    const grounded = b.f & 1;
    md.phase += dt * Math.min(speed, 9) * 2.1;
    const amp = grounded ? Math.min(1, speed / 6) * 0.7 : 0;
    md.legs[0].rotation.x = grounded ? Math.sin(md.phase) * amp : -0.5;
    md.legs[1].rotation.x = grounded ? -Math.sin(md.phase) * amp : 0.3;
    md.shield.isVisible = !!(b.f & 8);
    if (md.w !== b.w) { md.w = b.w; md.guns.forEach((g, i) => g.root.setEnabled(i === b.w)); }
  }

  // HUD
  if (hitTimer > 0) { hitTimer -= dt; if (hitTimer <= 0) $('hitmark').className = ''; }
  $('ammoNum').textContent = me.ammo[me.w];
  const gap = 5 + currentSpread() * 260;
  $('cross').style.setProperty('--g', `${Math.min(60, gap)}px`);
  $('cross').style.display = me.zoom && me.w === 2 ? 'none' : '';
  $('scope').hidden = !(me.zoom && me.w === 2 && me.alive);
  if (room) {
    const left = room.state === 'end' ? 0 : Math.max(0, room.endsIn - (now - room.receivedAt));
    const sec = Math.ceil(left / 1000);
    $('timer').textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  }
  if (!$('results').hidden && endNextAt) $('resNext').textContent = `Nächste Runde in ${Math.max(0, Math.ceil((endNextAt - now) / 1000))} s …`;
}
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;

// ------------------------------------------------------------ Start
setupMenu();
setupTouch();
window.addEventListener('resize', () => engine.resize());
scene.executeWhenReady(() => { $('loading').hidden = true; });
engine.runRenderLoop(frame);
if (location.search.includes('debug')) window.bf = { me, others, scene, A, cam, makeDroid, get room() { return room; } };
