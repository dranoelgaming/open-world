// Skate-Simulator – Client (Babylon.js). Physik/Regeln: /shared/skate.js
import {
  ELEMENTS, RAILS, ROLLS, SPAWN, PARK_HALF, FLIPS, GRABS, UPGRADES, DECKS, GOALS, SESSION_TIME,
  heightAt, gradAt, elemHeight, qpTop, newSkater, stepSkater, newCombo, addTrick, comboValue, comboMult,
  upgradeCost, sessionMoney,
} from '/shared/skate.js';
import { setupAdmin } from '/admin.js';
import { createRocket, createRainbow, confetti, holdButtons, fireworks } from '/adminFx.js';

const B = window.BABYLON;
const V3 = B.Vector3, Q4 = B.Quaternion, C3 = B.Color3;
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const isTouch = matchMedia('(pointer: coarse)').matches;
if (isTouch) document.body.classList.add('touch');
const fmt = (n) => Math.round(n).toLocaleString('de-DE');

// =====================================================================
// Spielstand
// =====================================================================
const DEFAULT = { money: 0, up: { speed: 0, pop: 0, spin: 0, balance: 0 }, decks: ['holz'], deck: 'holz', shirt: '#2c7be5', cap: '#e0294f', goals: {}, best: 0 };
let save;
try { save = { ...DEFAULT, ...JSON.parse(localStorage.getItem('sk_save') || '{}') }; } catch { save = { ...DEFAULT }; }
save.up = { ...DEFAULT.up, ...save.up }; save.goals = save.goals || {};
const persist = () => { try { localStorage.setItem('sk_save', JSON.stringify(save)); } catch {} };
const setting = (k, d) => { try { return localStorage.getItem('sk_' + k) || d; } catch { return d; } };
const setSetting = (k, v) => { try { localStorage.setItem('sk_' + k, v); } catch {} };
const QUAL = setting('quality', isTouch ? 'low' : 'medium');
let musicOn = setting('music', 'on') === 'on';
let stance = setting('stance', 'regular') === 'goofy' ? -1 : 1;

// =====================================================================
// Engine & Szene
// =====================================================================
const canvas = $('c');
const engine = new B.Engine(canvas, true, { stencil: false, antialias: true, powerPreference: 'high-performance' }, true);
engine.setHardwareScalingLevel(QUAL === 'low' ? Math.max(1, 1.4 / devicePixelRatio) : 1 / Math.min(devicePixelRatio, QUAL === 'high' ? 2 : 1.3));
addEventListener('resize', () => engine.resize());
const scene = new B.Scene(engine);
scene.skipPointerMovePicking = true;
scene.fogMode = B.Scene.FOGMODE_EXP2; scene.fogDensity = 0.004; scene.fogColor = new C3(0.8, 0.78, 0.74);
scene.clearColor = new B.Color4(0.8, 0.78, 0.74, 1);

const camera = new B.UniversalCamera('cam', new V3(0, 3, 20), scene);
camera.minZ = 0.05; camera.maxZ = 1200; camera.fov = 1.0;
camera.inputs.clear();

const SUN_DIR = new V3(-0.55, -0.62, 0.55).normalize();
const sky = new B.SkyMaterial('sky', scene);
sky.backFaceCulling = false; sky.useSunPosition = true; sky.sunPosition = SUN_DIR.scale(-500);
sky.turbidity = 7; sky.rayleigh = 2; sky.mieCoefficient = 0.006; sky.luminance = 0.95;
const skybox = B.MeshBuilder.CreateBox('skybox', { size: 1000 }, scene);
skybox.material = sky; skybox.infiniteDistance = true; skybox.applyFog = false; skybox.isPickable = false;
const probe = new B.ReflectionProbe('probe', 128, scene);
probe.renderList.push(skybox); probe.refreshRate = B.RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
scene.environmentTexture = probe.cubeTexture; scene.environmentIntensity = 0.7;

const sun = new B.DirectionalLight('sun', SUN_DIR, scene);
sun.intensity = 3; sun.diffuse = new C3(1, 0.93, 0.82);
sun.autoUpdateExtends = false; sun.shadowMinZ = 1; sun.shadowMaxZ = 200;
sun.orthoLeft = sun.orthoBottom = -45; sun.orthoRight = sun.orthoTop = 45;
sun.position = SUN_DIR.scale(-90);
const hemi = new B.HemisphericLight('hemi', new V3(0, 1, 0), scene);
hemi.intensity = 0.75; hemi.diffuse = new C3(0.62, 0.72, 0.9); hemi.groundColor = new C3(0.45, 0.43, 0.4);

let shadowGen = null;
if (QUAL !== 'low') {
  shadowGen = new B.ShadowGenerator(QUAL === 'high' ? 4096 : 2048, sun);
  shadowGen.usePercentageCloserFiltering = true;
  shadowGen.filteringQuality = QUAL === 'high' ? B.ShadowGenerator.QUALITY_HIGH : B.ShadowGenerator.QUALITY_MEDIUM;
  shadowGen.bias = 0.0015; shadowGen.normalBias = 0.01;
}
const caster = (m) => { if (shadowGen) shadowGen.addShadowCaster(m, false); return m; };

const pipeline = new B.DefaultRenderingPipeline('pp', true, scene, [camera]);
pipeline.samples = QUAL === 'high' ? 4 : 1;
pipeline.fxaaEnabled = QUAL !== 'high';
pipeline.imageProcessingEnabled = true;
pipeline.imageProcessing.toneMappingEnabled = true;
pipeline.imageProcessing.toneMappingType = B.ImageProcessingConfiguration.TONEMAPPING_ACES;
pipeline.imageProcessing.exposure = 1.05; pipeline.imageProcessing.contrast = 1.2;
pipeline.imageProcessing.vignetteEnabled = true; pipeline.imageProcessing.vignetteWeight = 1.5;
pipeline.bloomEnabled = QUAL === 'high'; pipeline.bloomThreshold = 0.85; pipeline.bloomWeight = 0.3;
pipeline.sharpenEnabled = QUAL !== 'low'; if (pipeline.sharpenEnabled) pipeline.sharpen.edgeAmount = 0.25;
if (QUAL === 'high') {
  const ssao = new B.SSAO2RenderingPipeline('ssao', scene, { ssaoRatio: 0.5, blurRatio: 0.5 }, [camera]);
  ssao.radius = 0.9; ssao.totalStrength = 1.0; ssao.samples = 12; ssao.maxZ = 60; ssao.expensiveBlur = true;
}

// =====================================================================
// Materialien
// =====================================================================
let seed = 7;
const R = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const ph = (n, f) => `/ext/ph/${n}/${n}_${f}_1k.jpg`;
function pbr(name, color, rough = 0.8, metal = 0) {
  const m = new B.PBRMaterial(name, scene);
  m.albedoColor = typeof color === 'string' ? C3.FromHexString(color).toLinearSpace() : color;
  m.roughness = rough; m.metallic = metal;
  return m;
}
function canvasTex(name, w, h, draw, alpha = false) {
  const t = new B.DynamicTexture(name, { width: w, height: h }, scene, true);
  draw(t.getContext(), w, h); t.update();
  t.wrapU = t.wrapV = B.Texture.WRAP_ADDRESSMODE; t.anisotropicFilteringLevel = 8; t.hasAlpha = alpha;
  return t;
}
function speckle(c, w, h, n, colors, size = 2) {
  for (let i = 0; i < n; i++) { c.fillStyle = colors[Math.floor(R() * colors.length)]; c.fillRect(R() * w, R() * h, size * (0.5 + R()), size * (0.5 + R())); }
}
function concreteTex(name, seams) {
  return canvasTex(name, 512, 512, (c, w, h) => {
    c.fillStyle = '#bdbab3'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 40; i++) { const cx = R() * w, cy = R() * h; const g = c.createRadialGradient(cx, cy, 0, cx, cy, 40 + R() * 120); g.addColorStop(0, `rgba(${R() < 0.5 ? '90,88,84' : '235,232,225'},0.12)`); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(0, 0, w, h); }
    speckle(c, w, h, 22000, ['rgba(0,0,0,0.12)', 'rgba(255,255,255,0.12)', 'rgba(60,55,50,0.15)', 'rgba(140,135,128,0.3)'], 1.6);
    if (seams) { c.strokeStyle = 'rgba(40,38,35,0.55)'; c.lineWidth = 2.5; c.strokeRect(1, 1, w - 2, h - 2); }
  });
}
const floorTex = concreteTex('floorTex', true);
const floorMat = pbr('floor', '#ffffff', 0.85); floorMat.albedoTexture = floorTex;
const rampTex = concreteTex('rampTex', false);
const rampMat = pbr('ramp', '#e8e6e2', 0.6); rampMat.albedoTexture = rampTex; rampMat.twoSidedLighting = true; rampMat.backFaceCulling = false;
rampMat.clearCoat.isEnabled = true; rampMat.clearCoat.intensity = 0.25; rampMat.clearCoat.roughness = 0.5;
const steel = pbr('steel', '#c9ced6', 0.25, 1);
const darkSteel = pbr('darkSteel', '#3a3d44', 0.45, 0.8);
const grass = new B.PBRMaterial('grass', scene);
grass.albedoTexture = new B.Texture(ph('leafy_grass', 'diff'), scene); grass.albedoTexture.uScale = grass.albedoTexture.vScale = 80;
grass.roughness = 0.95; grass.metallic = 0; grass.albedoColor = new C3(0.85, 0.95, 0.8);

// =====================================================================
// Park bauen
// =====================================================================
const floor = B.MeshBuilder.CreateGround('floor', { width: PARK_HALF * 2 + 1, height: PARK_HALF * 2 + 1 }, scene);
floor.material = floorMat; floor.receiveShadows = true;
floorTex.uScale = floorTex.vScale = (PARK_HALF * 2 + 1) / 4;
const lawn = B.MeshBuilder.CreateGround('lawn', { width: 500, height: 500 }, scene);
lawn.position.y = -0.03; lawn.material = grass; lawn.receiveShadows = true;

const QP_DMAX = (e) => e.R * Math.sin((78 * Math.PI) / 180);
/** Rampen-Mesh aus dem Höhenprofil (Fläche + Seitenwände + Rückwand). */
function profileMesh(e) {
  const prof = [];
  if (e.type === 'qp') {
    const N = 30;
    for (let i = 0; i <= N; i++) { const a = (i / N) * (78 * Math.PI / 180); prof.push([e.R * Math.sin(a), e.R * (1 - Math.cos(a))]); }
    prof.push([QP_DMAX(e) + e.deck, qpTop(e)]);
  } else {
    const N = e.pow === 1 ? 1 : 16;
    for (let i = 0; i <= N; i++) { const d = (i / N) * e.len; prof.push([d, e.H * Math.pow(d / e.len, e.pow)]); }
  }
  const P = [], I = [], UV = [];
  const W = (d, across, y) => {
    const along = e.base + e.sign * d;
    return e.axis === 'x' ? [along, y, across] : [across, y, along];
  };
  const quad = (a, b, c, d, uvs) => { const o = P.length / 3; P.push(...a, ...b, ...c, ...d); UV.push(...uvs); I.push(o, o + 1, o + 2, o, o + 2, o + 3); };
  // Fläche (Bogenlänge als v)
  let arc = 0;
  for (let i = 0; i < prof.length - 1; i++) {
    const [d0, h0] = prof[i], [d1, h1] = prof[i + 1];
    const seg = Math.hypot(d1 - d0, h1 - h0);
    quad(W(d0, e.from, h0), W(d0, e.to, h0), W(d1, e.to, h1), W(d1, e.from, h1), [e.from / 3, arc / 3, e.to / 3, arc / 3, e.to / 3, (arc + seg) / 3, e.from / 3, (arc + seg) / 3]);
    arc += seg;
  }
  // Seitenwände
  for (const side of [e.from, e.to]) for (let i = 0; i < prof.length - 1; i++) {
    const [d0, h0] = prof[i], [d1, h1] = prof[i + 1];
    quad(W(d0, side, 0), W(d1, side, 0), W(d1, side, h1), W(d0, side, h0), [d0 / 3, 0, d1 / 3, 0, d1 / 3, h1 / 3, d0 / 3, h0 / 3]);
  }
  const [dl, hl] = prof[prof.length - 1];
  quad(W(dl, e.from, 0), W(dl, e.to, 0), W(dl, e.to, hl), W(dl, e.from, hl), [e.from / 3, 0, e.to / 3, 0, e.to / 3, hl / 3, e.from / 3, hl / 3]);
  const m = new B.Mesh(e.id, scene);
  const vd = new B.VertexData();
  vd.positions = P; vd.indices = I; vd.uvs = UV;
  const N = []; B.VertexData.ComputeNormals(P, I, N); vd.normals = N;
  vd.applyToMesh(m);
  return m;
}
const parkMeshes = [];
for (const e of ELEMENTS) {
  if (e.type === 'box') {
    const w = e.x1 - e.x0, d = e.z1 - e.z0;
    const m = B.MeshBuilder.CreateBox(e.id, { width: w, depth: d, height: e.H, wrap: true, faceUV: [
      new B.Vector4(0, 0, w / 3, e.H / 3), new B.Vector4(0, 0, w / 3, e.H / 3), new B.Vector4(0, 0, d / 3, e.H / 3), new B.Vector4(0, 0, d / 3, e.H / 3), new B.Vector4(0, 0, w / 3, d / 3), new B.Vector4(0, 0, w / 3, d / 3)] }, scene);
    m.position.set((e.x0 + e.x1) / 2, e.H / 2, (e.z0 + e.z1) / 2);
    parkMeshes.push(m);
  } else if (e.type === 'stairs') {
    for (let k = 0; k < e.n; k++) {
      const h = e.H - (e.H / e.n) * (k + 1);
      if (h <= 0) continue;
      const d0 = k * e.run, len = e.run;
      const m = B.MeshBuilder.CreateBox('step', { width: len, depth: e.to - e.from, height: h }, scene);
      m.position.set(e.base + e.sign * (d0 + len / 2), h / 2, (e.from + e.to) / 2);
      parkMeshes.push(m);
    }
  } else parkMeshes.push(profileMesh(e));
}
for (const m of parkMeshes) { m.material = rampMat; m.receiveShadows = true; caster(m); }

// Coping, Rails, Kanten aus Metall
for (const r of RAILS) {
  const a = new V3(...r.a), b = new V3(...r.b);
  if (r.kind === 'coping') {
    const pipe = B.MeshBuilder.CreateTube('coping', { path: [a.add(new V3(0, -0.02, 0)), b.add(new V3(0, -0.02, 0))], radius: 0.035, tessellation: 12 }, scene);
    pipe.material = steel; caster(pipe);
  } else if (r.kind === 'ledge') {
    const angle = B.MeshBuilder.CreateTube('ledgeEdge', { path: [a.add(new V3(0, -0.012, 0)), b.add(new V3(0, -0.012, 0))], radius: 0.018, tessellation: 6 }, scene);
    angle.material = steel;
  } else {
    const bar = B.MeshBuilder.CreateTube('rail', { path: [a, b], radius: 0.028, tessellation: 12, cap: B.Mesh.CAP_ALL }, scene);
    bar.material = steel; caster(bar);
    const n = Math.max(2, Math.round(r.len / 2.5));
    for (let k = 0; k <= n; k++) {
      const t = 0.04 + (k / n) * 0.92;
      const p = V3.Lerp(a, b, t), gy = heightAt(p.x, p.z);
      const post = B.MeshBuilder.CreateCylinder('post', { height: p.y - gy, diameter: 0.045 }, scene);
      post.position.set(p.x, (p.y + gy) / 2, p.z); post.material = darkSteel; caster(post);
    }
  }
}

// Graffiti an Rück- und Seitenwänden (frei erfundene Schriftzüge)
const TAGS = ['ROLL ON', 'SKATE!', 'PARK LIFE', 'KICKFLIP', 'FLOW', 'GRIND', 'OLLIE', 'RAMPE 7', 'NO COMPLY', 'SK8'];
function graffiti(text, w, h) {
  const t = canvasTex('graf' + text, 512, 256, (c, W, H) => {
    c.clearRect(0, 0, W, H);
    const hue = Math.floor(R() * 360);
    c.font = `italic 900 ${Math.floor(H * 0.42)}px system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineJoin = 'round'; c.lineWidth = 22; c.strokeStyle = '#111'; c.strokeText(text, W / 2, H / 2);
    c.lineWidth = 10; c.strokeStyle = `hsl(${(hue + 180) % 360},90%,60%)`; c.strokeText(text, W / 2, H / 2);
    const g = c.createLinearGradient(0, H * 0.25, 0, H * 0.75); g.addColorStop(0, `hsl(${hue},95%,65%)`); g.addColorStop(1, `hsl(${(hue + 40) % 360},95%,50%)`);
    c.fillStyle = g; c.fillText(text, W / 2, H / 2);
    c.fillStyle = 'rgba(255,255,255,0.85)'; for (let i = 0; i < 6; i++) { c.beginPath(); c.arc(W * (0.2 + R() * 0.6), H * (0.3 + R() * 0.2), 4 + R() * 6, 0, 7); c.fill(); }
  }, true);
  const m = pbr('grafM' + text, '#ffffff', 0.7); m.albedoTexture = t; m.useAlphaFromAlbedoTexture = true; m.transparencyMode = B.PBRMaterial.PBRMATERIAL_ALPHATEST; m.alphaCutOff = 0.4; m.zOffset = -2;
  const p = B.MeshBuilder.CreatePlane('graf', { width: w, height: h }, scene); p.material = m;
  return p;
}
{
  // Plattform-Seite (Ost, x = −26), zwischen Treppe und Bank
  const g1 = graffiti(TAGS[0], 6, 1.3); g1.position.set(-25.98, 0.72, -6); g1.rotation.y = -Math.PI / 2;
  // Funbox-Seiten
  const g2 = graffiti(TAGS[3], 5, 0.62); g2.position.set(0, 0.35, -2.01); g2.rotation.y = 0;
  const g3 = graffiti(TAGS[4], 5, 0.62); g3.position.set(0, 0.35, 2.01); g3.rotation.y = Math.PI;
  // Halfpipe-Seitenwand (Westende)
  const g4 = graffiti(TAGS[1], 6, 1.6); g4.position.set(1.99, 1.0, -29); g4.rotation.y = Math.PI / 2;
  const g5 = graffiti(TAGS[9], 4, 1.4); g5.position.set(24.01, 1.0, -29); g5.rotation.y = -Math.PI / 2;
}

// Zaun, Bäume, Häuser, Bänke rundherum
{
  const fenceTex = canvasTex('fence', 128, 128, (c, w, h) => {
    c.clearRect(0, 0, w, h); c.strokeStyle = '#9aa0a8'; c.lineWidth = 3;
    for (let i = -w; i < w * 2; i += 16) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i + h, h); c.stroke(); c.beginPath(); c.moveTo(i + h, 0); c.lineTo(i, h); c.stroke(); }
  }, true);
  const fm = pbr('fenceM', '#ffffff', 0.4, 0.8); fm.albedoTexture = fenceTex; fm.useAlphaFromAlbedoTexture = true; fm.transparencyMode = B.PBRMaterial.PBRMATERIAL_ALPHATEST; fm.alphaCutOff = 0.3; fm.backFaceCulling = false;
  const F = PARK_HALF + 0.9, H = 2.2;
  for (const [x, z, rot, len] of [[0, F, 0, F * 2], [0, -F, 0, F * 2], [F, 0, Math.PI / 2, F * 2], [-F, 0, Math.PI / 2, F * 2]]) {
    const p = B.MeshBuilder.CreatePlane('fence', { width: len, height: H }, scene);
    const base = Math.max(heightAt(clamp(x, -PARK_HALF, PARK_HALF), clamp(z, -PARK_HALF, PARK_HALF)), 0);
    p.position.set(x, H / 2 + (z > 0 || x > 0 ? base : 0), z); p.rotation.y = rot; p.material = fm;
    fenceTex.uScale = len / 2.2; fenceTex.vScale = 1;
  }
  // Bäume
  const trunk = B.MeshBuilder.CreateCylinder('trunk', { height: 1, diameterTop: 0.25, diameterBottom: 0.4, tessellation: 7 }, scene);
  trunk.material = pbr('bark', '#5b4632', 0.95);
  const crown = B.MeshBuilder.CreateIcoSphere('crown', { radius: 1, subdivisions: 2 }, scene);
  crown.material = pbr('leaf', '#4a7f34', 0.85);
  const tm = [], cm = [];
  for (let i = 0; i < 90; i++) {
    const a = R() * Math.PI * 2, r = 46 + R() * 70;
    const x = Math.cos(a) * r, z = Math.sin(a) * r, s = 0.8 + R() * 0.6;
    tm.push(...B.Matrix.Compose(new V3(s, 3.5 * s, s), Q4.Identity(), new V3(x, 1.75 * s, z)).toArray());
    cm.push(...B.Matrix.Compose(new V3(3 * s, 2.6 * s, 3 * s), Q4.Identity(), new V3(x, 5 * s, z)).toArray());
  }
  trunk.thinInstanceSetBuffer('matrix', new Float32Array(tm), 16, true);
  crown.thinInstanceSetBuffer('matrix', new Float32Array(cm), 16, true);
  caster(trunk); caster(crown);
  // Häuser am Horizont
  const facade = canvasTex('facade', 128, 128, (c, w, h) => {
    c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); speckle(c, w, h, 600, ['rgba(0,0,0,0.05)'], 3);
    c.fillStyle = '#3d4f60'; c.fillRect(30, 26, 68, 70); c.fillStyle = '#eee'; c.fillRect(62, 26, 4, 70);
  });
  const cols = ['#d9c4a8', '#c98d6d', '#e8e1d4', '#a9b6c2', '#d6b85f', '#b9c7a8'];
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + R() * 0.1, r = 135 + R() * 40;
    const w = 14 + R() * 14, d = 12 + R() * 10, fl = 3 + Math.floor(R() * 6), h = fl * 3.2;
    const m = B.MeshBuilder.CreateBox('house', { width: w, depth: d, height: h, wrap: true, faceUV: [new B.Vector4(0, 0, w / 3.4, fl), new B.Vector4(0, 0, w / 3.4, fl), new B.Vector4(0, 0, d / 3.4, fl), new B.Vector4(0, 0, d / 3.4, fl), new B.Vector4(0, 0, 0.02, 0.02), new B.Vector4(0, 0, 0.02, 0.02)] }, scene);
    m.position.set(Math.cos(a) * r, h / 2, Math.sin(a) * r); m.rotation.y = -a + Math.PI / 2;
    const mt = pbr('house' + i, cols[i % cols.length], 0.85); mt.albedoTexture = facade; m.material = mt;
  }
  // Bänke
  const bench = (x, z, rot) => {
    const seat = B.MeshBuilder.CreateBox('bench', { width: 2, height: 0.08, depth: 0.45 }, scene);
    seat.material = pbr('wood', '#8a5a33', 0.8); seat.position.set(x, 0.45, z); seat.rotation.y = rot;
    const legs = B.MeshBuilder.CreateBox('benchLegs', { width: 1.8, height: 0.45, depth: 0.08 }, scene);
    legs.material = darkSteel; legs.position.set(x, 0.22, z); legs.rotation.y = rot;
    caster(seat);
  };
  bench(-PARK_HALF - 3, 20, Math.PI / 2); bench(-PARK_HALF - 3, -25, Math.PI / 2); bench(10, -PARK_HALF - 3, 0);
}

// Goldene Rollen
const rollMat = pbr('rollGold', '#ffcc33', 0.25, 1); rollMat.emissiveColor = new C3(0.35, 0.25, 0.02);
const rollMeshes = ROLLS.map((r) => {
  const m = B.MeshBuilder.CreateCylinder('roll', { height: 0.22, diameter: 0.5, tessellation: 24 }, scene);
  const hub = B.MeshBuilder.CreateCylinder('rollHub', { height: 0.24, diameter: 0.2, tessellation: 12 }, scene);
  const mm = B.Mesh.MergeMeshes([m, hub], true); mm.material = rollMat;
  mm.rotation.z = Math.PI / 2; mm.position.set(r.x, r.y, r.z); mm.setEnabled(false);
  return mm;
});

// =====================================================================
// Skateboard & Skater
// =====================================================================
const root = new B.TransformNode('root', scene);       // Position + Blickrichtung
const base = new B.TransformNode('base', scene);       // Neigung zur Fläche, Fahrer hängt hier dran
base.parent = root;
const boardNode = new B.TransformNode('board', scene); // Brett (dreht sich bei Flips)
boardNode.parent = base;
const riderNode = new B.TransformNode('rider', scene); // Fahrer (fällt beim Sturz)
riderNode.parent = base;

const DECK_Y = 0.085;
const deckGfx = {};
function deckTexture(id) {
  if (deckGfx[id]) return deckGfx[id];
  const t = canvasTex('deck_' + id, 256, 64, (c, w, h) => drawDeck(c, w, h, id));
  t.wrapU = t.wrapV = B.Texture.CLAMP_ADDRESSMODE;
  deckGfx[id] = t; return t;
}
function drawDeck(c, w, h, id) {
  c.fillStyle = '#d8b07a'; c.fillRect(0, 0, w, h);
  if (id === 'holz') { c.strokeStyle = 'rgba(120,80,40,0.35)'; for (let i = 0; i < 14; i++) { c.beginPath(); c.moveTo(0, R() * h); c.bezierCurveTo(w / 3, R() * h, w * 2 / 3, R() * h, w, R() * h); c.stroke(); } }
  if (id === 'streifen') { const cs = ['#ff3d7f', '#ffd34a', '#36e0ff', '#6dff8f']; for (let i = 0; i < 12; i++) { c.fillStyle = cs[i % 4]; c.fillRect(i * w / 12, 0, w / 12, h); } }
  if (id === 'flammen') { c.fillStyle = '#111'; c.fillRect(0, 0, w, h); for (let i = 0; i < 9; i++) { const g = c.createLinearGradient(0, 0, w * 0.6, 0); g.addColorStop(0, '#ffd34a'); g.addColorStop(0.5, '#ff6a00'); g.addColorStop(1, 'rgba(200,0,0,0)'); c.fillStyle = g; c.beginPath(); c.moveTo(0, h * (i / 9)); c.quadraticCurveTo(w * 0.3, h * (i / 9) - 8, w * (0.35 + R() * 0.3), h * ((i + 0.5) / 9)); c.quadraticCurveTo(w * 0.3, h * ((i + 1) / 9) + 8, 0, h * ((i + 1) / 9)); c.fill(); } }
  if (id === 'schach') { for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) { c.fillStyle = (i + j) % 2 ? '#111' : '#f4f4f4'; c.fillRect(i * w / 16, j * h / 4, w / 16, h / 4); } }
  if (id === 'sterne') { const g = c.createLinearGradient(0, 0, w, 0); g.addColorStop(0, '#120a3a'); g.addColorStop(1, '#4b1d7a'); c.fillStyle = g; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; for (let i = 0; i < 60; i++) c.fillRect(R() * w, R() * h, 1.5, 1.5); c.fillStyle = '#ffd34a'; c.font = 'bold 30px system-ui'; c.fillText('★', w * 0.45, h * 0.7); }
  if (id === 'gold') { const g = c.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#fff2a8'); g.addColorStop(0.5, '#d4a017'); g.addColorStop(1, '#fff2a8'); c.fillStyle = g; c.fillRect(0, 0, w, h); }
}
const deckMat = pbr('deckMat', '#ffffff', 0.55);
const gripMat = pbr('grip', '#1a1a1a', 0.95);
gripMat.albedoTexture = canvasTex('gripTex', 64, 64, (c, w, h) => { c.fillStyle = '#202020'; c.fillRect(0, 0, w, h); speckle(c, w, h, 800, ['#2c2c2c', '#141414', '#3a3a3a'], 1.5); });
const wheelMat = pbr('wheelMat', '#f2f0e8', 0.4);
let wheels = [];
function buildBoard() {
  for (const m of boardNode.getChildMeshes()) m.dispose();
  wheels = [];
  const parts = [];
  const mid = B.MeshBuilder.CreateBox('deckMid', { width: 0.21, height: 0.014, depth: 0.56 }, scene);
  mid.position.y = DECK_Y; parts.push(mid);
  for (const s of [1, -1]) {
    const kick = B.MeshBuilder.CreateBox('kick', { width: 0.21, height: 0.014, depth: 0.15 }, scene);
    kick.rotation.x = -s * 0.32; kick.position.set(0, DECK_Y + 0.023, s * (0.28 + 0.07));
    parts.push(kick);
  }
  const deck = B.Mesh.MergeMeshes(parts, true); deck.material = gripMat; deck.parent = boardNode; caster(deck);
  // Unterseite mit Grafik
  const gfx = B.MeshBuilder.CreateGround('deckGfx', { width: 0.8, height: 0.2 }, scene);
  deckMat.albedoTexture = deckTexture(save.deck);
  gfx.material = deckMat; gfx.parent = boardNode;
  gfx.rotation.set(0, Math.PI / 2, Math.PI); gfx.position.y = DECK_Y - 0.0075;
  for (const z of [0.2, -0.2]) {
    const truck = B.MeshBuilder.CreateBox('truck', { width: 0.2, height: 0.035, depth: 0.05 }, scene);
    truck.material = steel; truck.parent = boardNode; truck.position.set(0, DECK_Y - 0.03, z); caster(truck);
    for (const x of [-0.105, 0.105]) {
      const w = B.MeshBuilder.CreateCylinder('wheel', { height: 0.035, diameter: 0.054, tessellation: 14 }, scene);
      w.rotation.z = Math.PI / 2; w.material = wheelMat; w.parent = boardNode; w.position.set(x, 0.027, z);
      wheels.push(w);
    }
  }
}

const skin = pbr('skin', '#d9a37c', 0.6);
const shirtMat = pbr('shirt', save.shirt, 0.9);
const pantsMat = pbr('pants', '#3b4b63', 0.9);
const shoeMat = pbr('shoes', '#efefef', 0.7);
const capMat = pbr('cap', save.cap, 0.8);
const limb = (name, d, mat) => { const m = B.MeshBuilder.CreateCylinder(name, { height: 1, diameter: d, tessellation: 10 }, scene); m.material = mat; m.parent = riderNode; m.rotationQuaternion = new Q4(); caster(m); return m; };
const L = {
  torso: limb('torso', 0.3, shirtMat), pelvis: limb('pelvis', 0.27, pantsMat),
  thighF: limb('thigh', 0.15, pantsMat), shinF: limb('shin', 0.12, pantsMat), thighB: limb('thigh', 0.15, pantsMat), shinB: limb('shin', 0.12, pantsMat),
  upF: limb('upper', 0.09, shirtMat), loF: limb('fore', 0.075, skin), upB: limb('upper', 0.09, shirtMat), loB: limb('fore', 0.075, skin),
};
L.torso.scaling.x = 1.1;
const shoe = () => { const m = B.MeshBuilder.CreateBox('shoe', { width: 0.27, height: 0.08, depth: 0.1 }, scene); m.material = shoeMat; m.parent = riderNode; caster(m); return m; };
const footF = shoe(), footB = shoe();
const head = B.MeshBuilder.CreateSphere('head', { diameter: 0.22, segments: 14 }, scene); head.material = skin; head.parent = riderNode; caster(head);
const capTop = B.MeshBuilder.CreateSphere('cap', { diameter: 0.235, segments: 14, slice: 0.5 }, scene); capTop.material = capMat; capTop.parent = head; capTop.position.y = 0.025;
const brim = B.MeshBuilder.CreateBox('brim', { width: 0.16, height: 0.012, depth: 0.12 }, scene); brim.material = capMat; brim.parent = head; brim.position.set(0, 0.03, 0.12);
const handF = B.MeshBuilder.CreateSphere('hand', { diameter: 0.07 }, scene), handB = handF.clone('handB');
handF.material = handB.material = skin; handF.parent = handB.parent = riderNode;

const _d = new V3();
function placeTube(m, a, b) {
  b.subtractToRef(a, _d);
  const len = _d.length(); _d.scaleInPlace(1 / (len || 1));
  m.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  Q4.FromUnitVectorsToRef(V3.Up(), _d, m.rotationQuaternion);
  m.scaling.y = len;
}
/** Zweigelenk-IK im Raum: Knie/Ellbogen zeigt Richtung pole. */
function ik3(a, b, l1, l2, pole) {
  const d = b.subtract(a); let dist = d.length();
  const u = d.scale(1 / (dist || 1));
  dist = clamp(dist, 0.02, l1 + l2 - 1e-4);
  const t = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist), h = Math.sqrt(Math.max(0, l1 * l1 - t * t));
  const p = pole.subtract(u.scale(V3.Dot(pole, u))).normalize();
  return a.add(u.scale(t)).add(p.scale(h));
}

// Pose: alle Werte in base-Koordinaten (Brett nach +z, Fahrer schaut nach +x·stance)
const pose = { crouch: 0, feetLift: 0, armUp: 0, bal: 0, grab: null, push: 0, lean: 0 };
function animateSkater(s, dt, t) {
  const st = stance;
  const crouch = pose.crouch;
  const hipY = DECK_Y + 0.9 - crouch * 0.32;
  const lean = pose.bal * 0.25 + pose.lean;
  const hip = new V3(0.02 * st + Math.sin(lean) * 0.1, hipY, -0.01);
  const fz = 0.21, bz = -0.19;
  const ffoot = new V3(0.01 * st, DECK_Y + 0.045 + pose.feetLift, fz);
  let bfoot = new V3(0.01 * st, DECK_Y + 0.045 + pose.feetLift, bz);
  if (pose.push > 0) {
    // Hinterer Fuß schiebt am Boden an
    const p = pose.push;
    bfoot = new V3(-0.03 * st, 0.05 + Math.max(0, Math.sin(p * Math.PI * 2)) * 0.06, lerp(0.1, -0.45, p));
  }
  const pole = new V3(st, 0, 0);
  for (const [foot, z, th, sh, sm] of [[ffoot, 0.09, L.thighF, L.shinF, footF], [bfoot, -0.09, L.thighB, L.shinB, footB]]) {
    const hp = hip.add(new V3(0, 0, z));
    const k = ik3(hp, foot, 0.45, 0.46, pole.add(new V3(0, 0, z * 2)));
    placeTube(th, hp, k); placeTube(sh, k, foot);
    sm.position.set(foot.x, foot.y - 0.01, foot.z);
    sm.rotation.y = foot === ffoot ? -0.3 * st : 0.15 * st;
  }
  placeTube(L.pelvis, hip.add(new V3(0, 0, 0.13)), hip.add(new V3(0, 0, -0.13)));
  const shoulder = hip.add(new V3((0.12 + crouch * 0.12) * st + Math.sin(lean) * 0.25, 0.5 - crouch * 0.06, 0));
  placeTube(L.torso, hip, shoulder);
  head.position.copyFrom(shoulder.add(new V3(0.03 * st, 0.2, 0.03)));
  head.rotation.y = 0; // schaut zur Nase
  // Arme
  const shF = shoulder.add(new V3(0, 0, 0.19)), shB = shoulder.add(new V3(0, 0, -0.19));
  const wave = Math.sin(t * 2.2) * 0.04;
  let hf = shoulder.add(new V3(0.1 * st, -0.32 + pose.armUp * 0.3 + pose.bal * 0.35 + wave, 0.52));
  let hb = shoulder.add(new V3(0.05 * st, -0.38 + pose.armUp * 0.25 - pose.bal * 0.35 - wave, -0.5));
  if (pose.grab === 'indy') hb = new V3(0.11 * st, DECK_Y + pose.feetLift + 0.02, -0.02);
  if (pose.grab === 'melon') hf = new V3(-0.11 * st, DECK_Y + pose.feetLift + 0.02, 0.04);
  const ePole = new V3(-0.4 * st, -1, 0);
  for (const [a, h, up, lo, hand] of [[shF, hf, L.upF, L.loF, handF], [shB, hb, L.upB, L.loB, handB]]) {
    const e = ik3(a, h, 0.3, 0.29, ePole);
    placeTube(up, a, e); placeTube(lo, e, h); hand.position.copyFrom(h);
  }
}

// =====================================================================
// Spielzustand
// =====================================================================
let sk = newSkater(save.up);
let mode = 'menu'; // menu | free | session | result
let sessionT = 0, sessionScore = 0, freeScore = 0, rollsGot = new Set();
let combo = null, bankT = 0, airAdded = false, comboShowT = 0;
let paused = true;
let camMode = 0;
const cheat = { grav: 1, noBail: false, mega: false, rocket: false, hover: false, size: 1, board: 1, time: 1, x10: false };
const CAMS = ['Verfolger', 'Weit', 'Fischauge', 'Übersicht'];
const stats = { session: 0, rolls: 0, grindDist: 0, spin: 0, comboLen: 0, manual: 0, vertAir: 0, handrail: false };

// =====================================================================
// Eingabe
// =====================================================================
const keys = new Set();
const touch = { left: false, right: false, push: false, brake: false, manual: false, grab: false };
let ollieQ = false, flipQ = null, flipQT = 0;
const FLIP_KEYS = { KeyJ: 'kickflip', KeyK: 'heelflip', KeyL: 'shove', KeyU: 'treflip', KeyI: 'varial', KeyO: 'hardflip' };
function doOllie() { if (!paused) { ollieQ = true; audio.init(); } }
function doFlip(id) {
  if (paused) return;
  audio.init();
  if (sk.mode === 'ground') { ollieQ = true; flipQ = id; flipQT = -0.06; }
  else if (sk.mode === 'air') { flipQ = id; flipQT = 0; }
}
addEventListener('keydown', (e) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === 'Escape' || e.code === 'KeyP') { if (mode === 'free' || mode === 'session') setPaused(!paused); return; }
  if (paused) return;
  if (e.code === 'Space') doOllie();
  if (FLIP_KEYS[e.code]) doFlip(FLIP_KEYS[e.code]);
  if (e.code === 'KeyC') cycleCam();
  if (e.code === 'KeyM') toggleMusic();
  if (e.code === 'KeyR') resetSkater();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
document.addEventListener('visibilitychange', () => { if (document.hidden && !paused) setPaused(true); });
function hold(id, key) {
  const el = $(id);
  const on = (e) => { e.preventDefault(); touch[key] = true; el.classList.add('on'); audio.init(); };
  const off = (e) => { e.preventDefault(); touch[key] = false; el.classList.remove('on'); };
  el.addEventListener('pointerdown', on); el.addEventListener('pointerup', off); el.addEventListener('pointercancel', off); el.addEventListener('pointerleave', off);
}
hold('tLeft', 'left'); hold('tRight', 'right'); hold('tPush', 'push'); hold('tBrake', 'brake'); hold('tManual', 'manual'); hold('tGrab', 'grab');
const tap = (id, fn) => $(id).addEventListener('pointerdown', (e) => { e.preventDefault(); audio.init(); fn(); });
tap('tOllie', doOllie);
for (const id of ['tFlip', 'tHeel', 'tShove', 'tTre']) tap(id, () => doFlip($(id).dataset.flip));
tap('tMenu', () => setPaused(true)); tap('tCam', () => cycleCam()); tap('tMusic', () => toggleMusic());

function readInput() {
  const k = (a, b) => keys.has(a) || keys.has(b);
  const steer = (k('KeyD', 'ArrowRight') || touch.right ? 1 : 0) - (k('KeyA', 'ArrowLeft') || touch.left ? 1 : 0);
  const grab = keys.has('KeyH') || touch.grab ? 'indy' : keys.has('KeyG') ? 'melon' : null;
  return {
    steer, push: k('KeyW', 'ArrowUp') || touch.push, brake: k('KeyS', 'ArrowDown') || touch.brake,
    up: k('KeyW', 'ArrowUp'), down: k('KeyS', 'ArrowDown'), grab,
    manual: keys.has('KeyE') || keys.has('ShiftLeft') || keys.has('ShiftRight') || touch.manual,
  };
}
function cycleCam() { camMode = (camMode + 1) % CAMS.length; toast('📷 ' + CAMS[camMode], 'info'); }
function resetSkater() {
  sk = { ...newSkater(save.up), x: sk.safe.x, z: sk.safe.z, heading: sk.safe.heading, safe: sk.safe };
  combo = null; renderCombo();
}

// =====================================================================
// HUD
// =====================================================================
let toastT = 0;
function toast(text, kind = 'info', small = '') {
  const t = $('toast'); t.className = kind; t.innerHTML = text + (small ? `<small>${small}</small>` : '');
  void t.offsetWidth; t.classList.add('show'); toastT = 2.2;
}
function renderCombo(state) {
  const el = $('combo');
  el.className = state || '';
  if (!combo || !combo.list.length) { if (!state) { $('comboNames').textContent = ''; $('comboVal').textContent = ''; } return; }
  const names = combo.list.map((t) => t.name);
  $('comboNames').textContent = names.length > 7 ? '… + ' + names.slice(-7).join(' + ') : names.join(' + ');
  $('comboVal').textContent = `${fmt(combo.base)} × ${comboMult(combo)}`;
}
function trick(name, pts) {
  if (!combo) combo = newCombo();
  addTrick(combo, name, pts);
  airAdded = true; bankT = 0;
  renderCombo();
}
function bankCombo() {
  if (!combo || !combo.list.length) { combo = null; return; }
  const v = comboValue(combo) * (cheat.x10 ? 10 : 1); // Admin: Punkte ×10
  if (mode === 'session') sessionScore += v; else freeScore += v;
  stats.comboLen = Math.max(stats.comboLen, combo.list.length);
  stats.session = mode === 'session' ? sessionScore : 0;
  $('comboVal').textContent = `+${fmt(v)}`;
  renderCombo('bank');
  if (combo.list.length >= 3) audio.bank();
  comboShowT = 1.2;
  combo = null;
  checkGoals();
}
function loseCombo(reason) {
  if (combo && combo.list.length) { renderCombo('lost'); comboShowT = 1.2; }
  combo = null;
  toast('💥 ' + reason, 'bad');
}
function checkGoals() {
  for (const g of GOALS) {
    if (save.goals[g.id] || !g.check(stats)) continue;
    save.goals[g.id] = true; save.money += g.reward; persist();
    toast('🎯 Ziel geschafft!', 'gold', `${g.text} · +${g.reward} €`);
    audio.goal();
  }
  $('money').textContent = `${fmt(save.money)} €`;
}

// =====================================================================
// Ereignisse aus der Physik → Punkte, Töne
// =====================================================================
function handleEvents(evs) {
  for (const e of evs) {
    switch (e.type) {
      case 'push': audio.push(); pose.push = 0.001; break;
      case 'ollie': audio.pop(); airAdded = false; break;
      case 'vert': case 'drop': airAdded = false; break;
      case 'flipDone': trick(FLIPS[e.id].name, FLIPS[e.id].pts); audio.flipDone(); break;
      case 'grabEnd': if (e.t >= 0.2) trick(GRABS[e.id].name, GRABS[e.id].pts + GRABS[e.id].perSec * e.t); break;
      case 'grindStart': audio.grind(true, RAILS[e.rail].kind); bankT = 0; break;
      case 'grindEnd': {
        audio.grind(false);
        stats.grindDist = Math.max(stats.grindDist, e.dist);
        if (RAILS[e.rail].name === 'Geländer' && e.dist > 2.5) stats.handrail = true;
        if (sk.mode !== 'bail') trick(e.name, 100 + 90 * e.time);
        break;
      }
      case 'manualEnd': stats.manual = Math.max(stats.manual, e.time); if (sk.mode !== 'bail' && e.time > 0.4) trick('Manual', 40 + 70 * e.time); break;
      case 'land': {
        audio.land(e.airT);
        pose.crouch = Math.min(1, pose.crouch + 0.6 + e.airT * 0.2);
        if (e.spin >= 180) { trick(`${e.spin}`, (e.spin / 180) * 120); stats.spin = Math.max(stats.spin, e.spin); }
        if (e.vert && e.vertAir > 0.25) { trick('Air', 80 + 220 * e.vertAir); stats.vertAir = Math.max(stats.vertAir, e.vertAir); }
        if (!airAdded && e.airT > 0.35) trick('Ollie', 40);
        bankT = 0.0001;
        break;
      }
      case 'bail': audio.grind(false); audio.bail(); loseCombo(e.reason); if (navigator.vibrate) navigator.vibrate(150); break;
    }
  }
}

// =====================================================================
// Kamera
// =====================================================================
const camPos = new V3(0, 3, 20), camLook = new V3();
let camYaw = SPAWN.heading;
function updateCamera(dt) {
  const vh = Math.hypot(sk.vx, sk.vz);
  if (vh > 0.8 && !(sk.mode === 'air' && sk.vert)) camYaw = wrapA(camYaw + wrapA(Math.atan2(sk.vx, sk.vz) - camYaw) * (1 - Math.exp(-dt * 3.5)));
  const p = new V3(sk.x, sk.y, sk.z);
  const fx = Math.sin(camYaw), fz = Math.cos(camYaw);
  const S = Math.max(0.6, root.scaling.x); // Admin: Riese / Mini
  let want, look = p.add(new V3(0, 0.9 * S, 0)), fov = 1.0;
  if (camMode === 0) want = new V3(p.x - fx * 4.2 * S, Math.max(p.y, heightAt(p.x, p.z)) + 1.9 * S, p.z - fz * 4.2 * S);
  else if (camMode === 1) want = new V3(p.x - fx * 8 * S, Math.max(p.y, heightAt(p.x, p.z)) + 4.2 * S, p.z - fz * 8 * S);
  else if (camMode === 2) { const rx = fz, rz = -fx; want = new V3(p.x - fx * 1.8 + rx * 1.4, p.y + 0.45, p.z - fz * 1.8 + rz * 1.4); look = p.add(new V3(fx * 0.8, 0.7, fz * 0.8)); fov = 1.55; }
  else { want = new V3(clamp(p.x * 0.6, -30, 30) + 14, 13, clamp(p.z * 0.6, -30, 30) - 16); fov = 0.8; }
  // nicht in Rampen/Boxen
  const gh = heightAt(clamp(want.x, -PARK_HALF, PARK_HALF), clamp(want.z, -PARK_HALF, PARK_HALF)) + 0.35;
  if (want.y < gh) want.y = gh;
  const k = 1 - Math.exp(-dt * (camMode === 2 ? 10 : 5));
  V3.LerpToRef(camPos, want, k, camPos);
  V3.LerpToRef(camLook, look, 1 - Math.exp(-dt * 14), camLook);
  camera.position.copyFrom(camPos);
  camera.setTarget(camLook);
  camera.fov = lerp(camera.fov, fov + Math.min(0.15, Math.hypot(sk.vx, sk.vz, sk.vy) * 0.01), 0.08);
}

// =====================================================================
// Ton & Musik (WebAudio, synthetisch)
// =====================================================================
const audio = (() => {
  let ac = null, master, sfx, musicGain, noise, rollG, rollF, grindG, grindF, grindOsc, grindOscG;
  let nextNote = 0, step = 0, timer = null;
  function init() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch { return; }
    master = ac.createGain(); master.gain.value = 0.85; master.connect(ac.destination);
    sfx = ac.createGain(); sfx.connect(master);
    musicGain = ac.createGain(); musicGain.gain.value = musicOn ? 0.32 : 0; musicGain.connect(master);
    noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const loop = (type, f, q) => { const s = ac.createBufferSource(); s.buffer = noise; s.loop = true; const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = ac.createGain(); g.gain.value = 0; s.connect(fl); fl.connect(g); g.connect(sfx); s.start(); return [g, fl]; };
    [rollG, rollF] = loop('lowpass', 500, 1);
    [grindG, grindF] = loop('bandpass', 2600, 2);
    grindOsc = ac.createOscillator(); grindOsc.type = 'sawtooth'; grindOsc.frequency.value = 1240;
    grindOscG = ac.createGain(); grindOscG.gain.value = 0; grindOsc.connect(grindOscG); grindOscG.connect(sfx); grindOsc.start();
    nextNote = ac.currentTime + 0.1;
    timer = setInterval(schedule, 25);
  }
  function burst(dur, freq, vol, type = 'highpass', when = 0, dest) {
    if (!ac) return;
    const s = ac.createBufferSource(); s.buffer = noise;
    const f = ac.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = ac.createGain(); const t = ac.currentTime + when;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest || sfx); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  function tone(freq, when, dur, vol, type = 'sine', dest, slide) {
    if (!ac) return;
    const o = ac.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, when);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, when + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, when); g.gain.exponentialRampToValueAtTime(vol, when + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    o.connect(g); g.connect(dest || sfx); o.start(when); o.stop(when + dur + 0.05);
  }
  // Kleiner Hip-Hop-Beat, 92 BPM
  const BPM = 92, S16 = 60 / BPM / 4;
  const BASS = [45, 45, 41, 43]; // MIDI: A, A, F, G
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  function schedule() {
    if (!ac) return;
    while (nextNote < ac.currentTime + 0.12) {
      const st = step % 16, bar = Math.floor(step / 16) % 4, t = nextNote;
      if (musicOn && !paused) {
        if (st === 0 || st === 7 || st === 10) tone(110, t, 0.28, 0.9, 'sine', musicGain, 42);
        if (st === 4 || st === 12) { burst(0.18, 1800, 0.55, 'bandpass', t - ac.currentTime, musicGain); tone(190, t, 0.1, 0.25, 'triangle', musicGain); }
        if (st % 2 === 0) burst(st % 4 === 2 ? 0.07 : 0.03, 8000, st % 4 === 2 ? 0.22 : 0.12, 'highpass', t - ac.currentTime, musicGain);
        if (st === 0 || st === 6 || st === 8 || st === 14) tone(mtof(BASS[bar] - 12 + (st === 14 ? 7 : 0)), t, S16 * 1.8, 0.45, 'triangle', musicGain);
        if (st === 0) for (const iv of [12, 15, 19]) tone(mtof(BASS[bar] + iv + (bar === 2 ? 1 : 0)), t, S16 * 14, 0.05, 'sine', musicGain);
      }
      nextNote += S16; step++;
    }
  }
  return {
    init,
    setMusic(on) { if (musicGain) musicGain.gain.setTargetAtTime(on ? 0.32 : 0, ac.currentTime, 0.1); },
    update(speed, grounded, grinding) {
      if (!ac) return;
      const t = ac.currentTime;
      rollG.gain.setTargetAtTime(grounded && !paused ? Math.min(0.32, speed * 0.05) : 0, t, 0.05);
      rollF.frequency.setTargetAtTime(250 + speed * 70, t, 0.1);
      if (!grinding || paused) { grindG.gain.setTargetAtTime(0, t, 0.03); grindOscG.gain.setTargetAtTime(0, t, 0.03); }
    },
    grind(on, kind) {
      if (!ac) return;
      const t = ac.currentTime;
      grindF.frequency.value = kind === 'rail' || kind === 'coping' ? 3200 : 1500;
      grindG.gain.setTargetAtTime(on ? 0.35 : 0, t, 0.02);
      grindOscG.gain.setTargetAtTime(on && (kind === 'rail' || kind === 'coping') ? 0.015 : 0, t, 0.02);
      if (on) burst(0.08, 2500, 0.4, 'bandpass');
    },
    pop() { if (!ac) return; burst(0.05, 2200, 0.6, 'bandpass'); tone(160, ac.currentTime, 0.12, 0.5, 'triangle', null, 70); },
    land(air) { if (!ac) return; const v = Math.min(0.9, 0.35 + air * 0.4); burst(0.14, 400, v, 'lowpass'); burst(0.04, 3000, v * 0.4); },
    push() { burst(0.22, 900, 0.12, 'bandpass'); },
    flipDone() { burst(0.03, 4000, 0.15, 'highpass'); },
    bail() { if (!ac) return; burst(0.6, 500, 0.8, 'lowpass'); burst(0.3, 2500, 0.3); tone(120, ac.currentTime, 0.3, 0.4, 'triangle', null, 60); },
    bank() { if (!ac) return; [784, 988, 1175].forEach((f, i) => tone(f, ac.currentTime + i * 0.06, 0.25, 0.12, 'triangle')); },
    coin() { if (!ac) return; [1047, 1319, 1568, 2093].forEach((f, i) => tone(f, ac.currentTime + i * 0.05, 0.25, 0.14, 'triangle')); },
    goal() { if (!ac) return; [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, ac.currentTime + i * 0.09, 0.3, 0.14, 'square')); },
  };
})();
function toggleMusic() { musicOn = !musicOn; setSetting('music', musicOn ? 'on' : 'off'); $('music').value = musicOn ? 'on' : 'off'; audio.setMusic(musicOn); toast(musicOn ? '🎵 Musik an' : '🔇 Musik aus', 'info'); }

// =====================================================================
// Menü, Shop, Session
// =====================================================================
function renderMenu() {
  $('mMoney').textContent = `${fmt(save.money)} €`;
  $('mBest').textContent = fmt(save.best);
  const done = GOALS.filter((g) => save.goals[g.id]).length;
  $('mGoals').textContent = `${done}/${GOALS.length}`;
  $('money').textContent = `${fmt(save.money)} €`;
  const gl = $('goals'); gl.innerHTML = '';
  for (const g of GOALS) {
    const ok = save.goals[g.id];
    const el = document.createElement('div'); el.className = 'item' + (ok ? ' done' : '');
    el.innerHTML = `<div><b>${g.text}</b></div>${ok ? '<span class="ok">✓</span>' : `<span class="rw">+${g.reward} €</span>`}`;
    gl.append(el);
  }
  const dl = $('decks'); dl.innerHTML = '';
  for (const d of DECKS) {
    const own = save.decks.includes(d.id), sel = save.deck === d.id;
    const el = document.createElement('div'); el.className = 'item' + (sel ? ' sel' : '');
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 32; drawDeck(cv.getContext('2d'), 128, 32, d.id);
    const info = document.createElement('div'); info.innerHTML = `<b>${d.name}</b>`;
    const btn = document.createElement('button');
    if (sel) { btn.textContent = 'Gewählt'; btn.disabled = true; btn.className = 'ghost'; }
    else if (own) { btn.textContent = 'Nehmen'; btn.className = 'ghost'; btn.onclick = () => { save.deck = d.id; persist(); deckMat.albedoTexture = deckTexture(d.id); renderMenu(); }; }
    else { btn.textContent = `${d.price} €`; btn.disabled = save.money < d.price; btn.onclick = () => { save.money -= d.price; save.decks.push(d.id); save.deck = d.id; persist(); deckMat.albedoTexture = deckTexture(d.id); renderMenu(); }; }
    el.append(cv, info, btn); dl.append(el);
  }
  const ul = $('upgrades'); ul.innerHTML = '';
  for (const [k, u] of Object.entries(UPGRADES)) {
    const lv = save.up[k] || 0, cost = upgradeCost(lv);
    const el = document.createElement('div'); el.className = 'item';
    el.innerHTML = `<div><b>${u.name}</b><small>${u.desc} · Stufe ${lv}/${u.max}</small></div>`;
    const btn = document.createElement('button');
    if (lv >= u.max) { btn.textContent = '✔'; btn.disabled = true; btn.className = 'ghost'; }
    else { btn.textContent = `${cost} €`; btn.disabled = save.money < cost; btn.onclick = () => { save.money -= cost; save.up[k] = lv + 1; sk.up = save.up; persist(); renderMenu(); }; }
    el.append(btn); ul.append(el);
  }
  $('shirt').value = save.shirt; $('cap').value = save.cap;
  $('session').textContent = mode === 'session' && paused ? '▶ Session weiter' : '⏱ Session (2 Minuten)';
  $('free').textContent = mode === 'free' && paused ? '▶ Weiterfahren' : '🛹 Freies Fahren';
}
for (const b of document.querySelectorAll('.tabs button')) b.onclick = () => {
  for (const o of document.querySelectorAll('.tabs button')) o.classList.toggle('sel', o === b);
  for (const t of ['goals', 'shop', 'settings', 'help']) $('tab-' + t).hidden = t !== b.dataset.tab;
};
$('shirt').oninput = () => { save.shirt = $('shirt').value; shirtMat.albedoColor = C3.FromHexString(save.shirt).toLinearSpace(); persist(); };
$('cap').oninput = () => { save.cap = $('cap').value; capMat.albedoColor = C3.FromHexString(save.cap).toLinearSpace(); persist(); };
$('quality').value = QUAL; $('music').value = musicOn ? 'on' : 'off'; $('stance').value = stance < 0 ? 'goofy' : 'regular';
$('quality').onchange = () => { setSetting('quality', $('quality').value); if (confirm('Für die neue Grafik-Stufe muss die Seite neu laden. Jetzt neu laden?')) location.reload(); };
$('music').onchange = () => { musicOn = $('music').value === 'on'; setSetting('music', $('music').value); audio.setMusic(musicOn); };
$('stance').onchange = () => { stance = $('stance').value === 'goofy' ? -1 : 1; setSetting('stance', $('stance').value); };

function setPaused(p) {
  paused = p;
  $('menu').hidden = !p;
  $('hud').hidden = p;
  $('touch').hidden = p || !isTouch;
  if (p) { keys.clear(); for (const k of Object.keys(touch)) touch[k] = false; renderMenu(); }
}
function startSession() {
  mode = 'session'; sessionT = SESSION_TIME; sessionScore = 0; rollsGot = new Set();
  stats.session = 0; stats.rolls = 0;
  sk = newSkater(save.up); combo = null; renderCombo();
  rollMeshes.forEach((m) => m.setEnabled(true));
  $('result').hidden = true;
  setPaused(false);
  toast('⏱ Los!', 'good', 'Sammle Punkte und die 5 goldenen Rollen');
}
function startFree() {
  if (mode !== 'free') { mode = 'free'; sk = newSkater(save.up); freeScore = 0; combo = null; renderCombo(); }
  rollMeshes.forEach((m) => m.setEnabled(false));
  setPaused(false);
}
$('session').onclick = () => { audio.init(); if (mode === 'session') setPaused(false); else startSession(); };
$('free').onclick = () => { audio.init(); startFree(); };
$('resAgain').onclick = () => startSession();
$('resMenu').onclick = () => { $('result').hidden = true; mode = 'menu'; setPaused(true); };
function endSession() {
  if (combo && sk.mode !== 'bail') bankCombo();
  const money = sessionMoney(sessionScore);
  const best = sessionScore > save.best;
  if (best) save.best = sessionScore;
  save.money += money; persist();
  stats.session = sessionScore; checkGoals();
  mode = 'result'; paused = true;
  $('hud').hidden = true; $('touch').hidden = true;
  $('resScore').textContent = fmt(sessionScore);
  $('resText').innerHTML = `${best ? '🏆 Neuer Bestwert!<br>' : ''}+${money} € · Rollen: ${rollsGot.size}/5`;
  $('result').hidden = false;
  rollMeshes.forEach((m) => m.setEnabled(false));
  audio.bank();
}

// =====================================================================
// Hauptschleife
// =====================================================================
buildBoard();
const DT = 1 / 120;
let acc = 0, time = 0;
const _q = new Q4();
scene.onBeforeRenderObservable.add(() => {
  const dt = Math.min(0.05, engine.getDeltaTime() / 1000);
  time += dt;
  const running = !paused && (mode === 'free' || mode === 'session');
  if (running) {
    acc += dt * cheat.time;
    const inp = readInput();
    sk.cheat = cheat.rocket || cheat.hover ? { ...cheat, noBail: true } : cheat; // Rakete/Hoverboard: kein Sturz
    sk.up = cheat.mega ? { ...save.up, pop: 14, speed: 8, spin: 8, balance: 8 } : save.up;
    if (cheat.spin) sk.up = { ...sk.up, spin: 24 }; // Admin: Kreisel
    while (acc >= DT) {
      flipQT += DT;
      const flip = flipQ && flipQT >= 0 ? flipQ : null;
      const ev = stepSkater(sk, { ...inp, ollie: ollieQ, flip }, DT);
      adminPowers(inp, DT);
      if (ollieQ) ollieQ = false;
      if (flip && (sk.flip || flipQT > 0.3)) flipQ = null;
      handleEvents(ev);
      acc -= DT;
    }
    // Combo gutschreiben, wenn man sauber auf dem Boden steht
    if (bankT > 0 && sk.mode === 'ground' && !sk.manual) { bankT += dt; if (bankT > 0.55) { bankT = 0; bankCombo(); } }
    if (sk.manual) bankT = 0.0001;
    // Session
    if (mode === 'session') {
      if (!cheat.endless) sessionT -= dt;
      for (let i = 0; i < ROLLS.length; i++) {
        if (rollsGot.has(i)) continue;
        const r = ROLLS[i];
        if (Math.hypot(sk.x - r.x, sk.y + 0.6 - r.y, sk.z - r.z) < 1.1) { rollsGot.add(i); rollMeshes[i].setEnabled(false); stats.rolls = rollsGot.size; audio.coin(); toast(`🛞 Goldene Rolle ${rollsGot.size}/5`, 'gold'); checkGoals(); }
      }
      if (sessionT <= 0 && (sk.mode === 'ground' || sk.mode === 'bail' || sessionT < -6)) endSession();
    }
  }
  // Pose
  const target = sk.mode === 'air' ? (sk.flip || sk.grab ? 0.75 : 0.45) : sk.mode === 'grind' ? 0.45 : sk.manual ? 0.15 : 0.12;
  pose.crouch = lerp(pose.crouch, target, 1 - Math.exp(-dt * 7));
  if (ollieQ) pose.crouch = 0.7;
  pose.feetLift = sk.mode === 'air' && sk.flip ? Math.sin(Math.PI * clamp(sk.flip.t / sk.flip.dur, 0, 1)) * 0.22 : sk.mode === 'air' ? 0.05 : 0;
  pose.armUp = lerp(pose.armUp, sk.mode === 'air' || sk.mode === 'grind' ? 1 : 0.2, 1 - Math.exp(-dt * 6));
  pose.bal = sk.grind ? sk.grind.bal : sk.manual ? sk.manual.bal * 0.6 : lerp(pose.bal, 0, 0.1);
  pose.grab = sk.grab ? sk.grab.id : null;
  if (pose.push > 0) { pose.push += dt / 0.5; if (pose.push >= 1) pose.push = 0; }
  if (sk.mode !== 'ground') pose.push = 0;
  pose.lean = lerp(pose.lean, sk.mode === 'ground' ? -(readInput().steer || 0) * 0.15 * stance : 0, 0.1);
  // Skater-Transform
  root.position.set(sk.x, sk.y, sk.z);
  root.rotation.y = sk.heading;
  // Neigung zur Fläche (am Boden) bzw. zur Rail
  let pitch = 0, roll = 0;
  if (sk.mode === 'ground' || sk.mode === 'bail') {
    const [gx, gz] = gradAt(sk.x, sk.z);
    const fx = Math.sin(sk.heading), fz = Math.cos(sk.heading);
    pitch = -Math.atan(gx * fx + gz * fz); roll = Math.atan(gx * fz - gz * fx);
  } else if (sk.mode === 'grind') {
    const r = RAILS[sk.grind.rail];
    const fx = Math.sin(sk.heading), fz = Math.cos(sk.heading);
    const sl = r.dir[1] / Math.hypot(r.dir[0], r.dir[2]);
    pitch = -Math.atan(sl * (fx * r.dir[0] + fz * r.dir[2]));
  } else if (sk.vert) {
    // in der Vert-Luft bleibt man zur Wand geneigt
    pitch = base.rotation.x * 0.96;
  }
  base.rotation.x = lerp(base.rotation.x, pitch, sk.mode === 'air' ? 1 - Math.exp(-dt * 2.5) : 0.5);
  base.rotation.z = lerp(base.rotation.z, roll, 0.5);
  // Brett: Flips
  boardNode.position.set(0, 0, 0);
  boardNode.rotationQuaternion = boardNode.rotationQuaternion || new Q4();
  if (sk.flip) {
    const f = FLIPS[sk.flip.id], p = clamp(sk.flip.t / sk.flip.dur, 0, 1);
    Q4.RotationYawPitchRollToRef(f.yaw * Math.PI * 2 * p * stance, f.pitch * Math.PI * 2 * p, -f.roll * Math.PI * 2 * p * stance, _q);
    boardNode.rotationQuaternion.copyFrom(_q);
    boardNode.position.y = Math.sin(Math.PI * p) * 0.25;
  } else boardNode.rotationQuaternion.copyFromFloats(0, 0, 0, 1);
  if (sk.grab) boardNode.position.y = 0.12;
  // Grinds: Brett quer bei Boardslides
  if (sk.mode === 'grind' && /slide/i.test(sk.grind.name)) boardNode.position.y = -0.06;
  // Sturz
  if (sk.mode === 'bail') {
    const k = clamp((1.7 - sk.bailT) / 0.45, 0, 1);
    riderNode.rotation.z = -k * 1.4 * stance; riderNode.position.set(-k * 0.5 * stance, -k * 0.25, 0);
    boardNode.position.set(k * 0.6 * stance, 0, k * 0.4); boardNode.rotationQuaternion = Q4.RotationYawPitchRoll(k * 1.2, 0, k * Math.PI * 0.9);
  } else { riderNode.rotation.z = 0; riderNode.position.set(0, 0, 0); }
  // Admin-Effekte: Größe, Riesen-Board, Rakete
  root.scaling.setAll(lerp(root.scaling.x, cheat.size, 1 - Math.exp(-dt * 5)));
  const bs = lerp(boardNode.scaling.x, cheat.board, 1 - Math.exp(-dt * 5));
  boardNode.scaling.setAll(bs);
  riderNode.position.y += (DECK_Y + 0.03) * (bs - 1);
  rocket.on = cheat.rocket;
  if (cheat.rocket) rocket.thrust(running ? rocketT : 0);
  hoverBtns.show(cheat.hover && isTouch && running);
  animateSkater(sk, dt, time);
  const v = Math.hypot(sk.vx, sk.vz);
  for (const w of wheels) w.rotation.x += (sk.mode === 'ground' ? v : 0) / 0.027 * dt * 0.2;
  for (const m of rollMeshes) m.rotation.y += dt * 2;
  // Balance-Anzeige
  const balEl = $('balance');
  const bal = sk.grind ? sk.grind.bal : sk.manual ? sk.manual.bal : null;
  balEl.hidden = bal === null || paused;
  if (bal !== null) $('needle').style.left = `${50 + clamp(bal, -1, 1) * 48}%`;
  // HUD
  if (mode === 'session') {
    $('score').textContent = fmt(sessionScore);
    const left = Math.max(0, sessionT);
    $('timer').textContent = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
    $('timer').className = left < 15 ? 'late' : '';
    $('rolls').textContent = `🛞 ${rollsGot.size}/5`;
  } else if (mode === 'free') { $('score').textContent = fmt(freeScore); $('timer').textContent = 'Freies Fahren'; $('timer').className = ''; $('rolls').textContent = ''; }
  comboShowT -= dt; if (comboShowT <= 0 && !combo) { $('comboNames').textContent = ''; $('comboVal').textContent = ''; $('combo').className = ''; }
  toastT -= dt; if (toastT <= 0) $('toast').classList.remove('show');
  audio.update(Math.hypot(sk.vx, sk.vz, sk.vy), sk.mode === 'ground', sk.mode === 'grind');
  // Kamera
  if (mode === 'menu' || (paused && mode !== 'result' && mode !== 'session' && mode !== 'free')) {
    const t = time * 0.12;
    camera.position.set(Math.sin(t) * 26, 9, Math.cos(t) * 26);
    camera.setTarget(new V3(0, 0, 0));
    camPos.copyFrom(camera.position);
  } else updateCamera(dt);
});

engine.runRenderLoop(() => scene.render());
renderMenu();
$('session').disabled = $('free').disabled = true;
scene.executeWhenReady(() => { $('session').disabled = $('free').disabled = false; });
window.__skate = { get sk() { return sk; }, set sk(v) { sk = v; }, cheat }; // zum Testen

// =====================================================================
// 👑 Admin-Werkzeuge (nur dranoelgaming mit Admin-Code)
// =====================================================================
// Rakete auf dem Rücken, Regenbogen hinter dem Brett, Touch-Knopf zum Schweben
const rocket = createRocket(scene, riderNode, new V3(0, 1.05, -0.22), 1.3);
const trailNode = new B.TransformNode('trailNode', scene); trailNode.parent = base; trailNode.position.set(0, 0.06, -0.45);
const rainbow = createRainbow(scene, trailNode, 0.7);
const hoverBtns = holdButtons([{ key: 'up', label: '⬆' }]);
let rocketT = 0;
function adminPowers(inp, dt) {
  const fx = Math.sin(sk.heading), fz = Math.cos(sk.heading);
  rocketT = 0;
  if (sk.mode === 'bail' || sk.mode === 'grind') return;
  // 🚀 Rakete: W / Schieben = starker Schub nach vorn (bis ~90 km/h)
  if (cheat.rocket && inp.push) {
    rocketT = 1;
    const v = sk.vx * fx + sk.vz * fz;
    if (v < 25) { sk.vx += fx * 14 * dt; sk.vz += fz * 14 * dt; }
  }
  // 🛸 Hoverboard: Leertaste gedrückt halten = in der Luft nach oben schweben
  if (cheat.hover && sk.mode === 'air' && (keys.has('Space') || hoverBtns.state.up || touch.manual)) {
    if (sk.y < 40) sk.vy = Math.min(sk.vy + 9.81 * cheat.grav * 1.6 * dt, 6);
    if (inp.push && Math.hypot(sk.vx, sk.vz) < 12) { sk.vx += fx * 6 * dt; sk.vz += fz * 6 * dt; }
    // Lenken im Schweben: Flugrichtung folgt der Blickrichtung (A/D dreht)
    if (inp.steer) { const h = Math.hypot(sk.vx, sk.vz); sk.vx = fx * h; sk.vz = fz * h; }
    sk.vert = null;
  }
}
function teleport(x, z, heading) {
  Object.assign(sk, { x, z, y: heightAt(x, z), vx: 0, vy: 0, vz: 0, heading, mode: 'ground', flip: null, grab: null, grind: null, manual: null, vert: null });
  sk.safe = { x, z, heading }; camYaw = heading; combo = null; renderCombo();
}
const here = () => root.position.clone();
const flip = (k, label) => { cheat[k] = !cheat[k]; return `${label} ${cheat[k] ? 'an' : 'aus'}`; };
function randomLook() {
  const hex = () => '#' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0');
  save.shirt = hex(); save.cap = hex(); persist();
  shirtMat.albedoColor = C3.FromHexString(save.shirt).toLinearSpace(); capMat.albedoColor = C3.FromHexString(save.cap).toLinearSpace();
  const d = DECKS[Math.floor(Math.random() * DECKS.length)]; deckMat.albedoTexture = deckTexture(d.id);
  return '🎨 Neuer Look!';
}
function party() {
  cheat.rocket = true; cheat.hover = true; rainbow.on = true; cheat.x10 = true;
  confetti(scene, here().add(new V3(0, 2, 0)), 600); fireworks(scene, here(), 9); audio.goal();
  return '🎉 PARTY-MODUS! Rakete, Hoverboard, Regenbogen, Punkte ×10';
}
setupAdmin({
  moneyEl: $('money'),
  combo: party,
  secrets: [
    { code: 'rakete', label: 'Raketen-Board', run: () => flip('rocket', '🚀 Raketen-Board') },
    { code: 'hover', label: 'Hoverboard', run: () => flip('hover', '🛸 Hoverboard') },
    { code: 'mond', label: 'Mondschwerkraft', run: () => { cheat.grav = cheat.grav < 1 ? 1 : 0.4; return `🌙 Mondschwerkraft ${cheat.grav < 1 ? 'an' : 'aus'}`; } },
    { code: 'unfallfrei', label: 'Kein Sturz', run: () => flip('noBail', '🛡️ Kein Sturz') },
    { code: 'kreisel', label: 'Super-Drehen', run: () => flip('spin', '🌀 Super-Drehen') },
    { code: 'riese', label: 'Riesen-Skater', run: () => { cheat.size = cheat.size > 1 ? 1 : 2.5; return '🦖 Riese'; } },
    { code: 'mini', label: 'Mini-Skater', run: () => { cheat.size = cheat.size < 1 ? 1 : 0.45; return '🐭 Mini'; } },
    { code: 'brett', label: 'Riesen-Board', run: () => { cheat.board = cheat.board > 1 ? 1 : 2.6; return '🛹 Riesen-Board'; } },
    { code: 'punkte', label: 'Punkte ×10', run: () => flip('x10', '✨ Punkte ×10') },
    { code: 'zeitlupe', label: 'Zeitlupe', run: () => { cheat.time = cheat.time < 1 ? 1 : 0.35; return `🐌 Zeitlupe ${cheat.time < 1 ? 'an' : 'aus'}`; } },
    { code: 'endlos', label: 'Session ohne Zeitlimit', run: () => flip('endless', '♾️ Endlos-Session') },
    { code: 'geld', label: '+5.000 €', run: () => { save.money += 5000; persist(); checkGoals(); renderMenu(); return '💰 +5.000 €'; } },
    { code: 'konfetti', label: 'Konfetti', run: () => { confetti(scene, here().add(new V3(0, 2, 0)), 500); return '🎉 Konfetti'; } },
    { code: 'feuerwerk', label: 'Feuerwerk', run: () => { fireworks(scene, here()); return '🎆 Feuerwerk'; } },
    { code: 'farbe', label: 'Zufalls-Look', run: () => randomLook() },
  ],
  menuCard: document.querySelector('#menu .card'),
  notify: (m) => toast(m, 'gold'),
  tools: [
    { section: 'Geld & Sachen' },
    { label: '💶 +1.000 €', run: () => { save.money += 1000; persist(); renderMenu(); return '+1.000 €'; } },
    { label: '💰 +10.000 €', run: () => { save.money += 10000; persist(); renderMenu(); return '+10.000 €'; } },
    { label: '🛹 Alle Boards', run: () => { save.decks = DECKS.map((d) => d.id); persist(); renderMenu(); return 'Alle Boards freigeschaltet'; } },
    { label: '💪 Können max', run: () => { for (const [k, u] of Object.entries(UPGRADES)) save.up[k] = u.max; persist(); renderMenu(); return 'Alles auf Maximum'; } },
    { label: '🎯 Alle Ziele', run: () => { for (const g of GOALS) save.goals[g.id] = true; persist(); renderMenu(); return 'Alle Ziele erledigt (ohne Belohnung)'; } },
    { section: 'Kräfte' },
    { label: 'Mondschwerkraft', toggle: true, get: () => cheat.grav < 1, set: (v) => (cheat.grav = v ? 0.4 : 1) },
    { label: 'Kein Sturz', toggle: true, get: () => cheat.noBail, set: (v) => (cheat.noBail = v) },
    { label: 'Mega-Sprung & Tempo', toggle: true, get: () => cheat.mega, set: (v) => (cheat.mega = v) },
    { label: '🚀 Raketen-Board (W)', toggle: true, get: () => cheat.rocket, set: (v) => (cheat.rocket = v) },
    { label: '🛸 Hoverboard (Leertaste halten)', toggle: true, get: () => cheat.hover, set: (v) => (cheat.hover = v) },
    { label: '✨ Punkte ×10', toggle: true, get: () => cheat.x10, set: (v) => (cheat.x10 = v) },
    { section: 'Spaß' },
    { label: '🦖 Riesen-Skater', toggle: true, get: () => cheat.size > 1, set: (v) => (cheat.size = v ? 2.5 : 1) },
    { label: '🐭 Mini-Skater', toggle: true, get: () => cheat.size < 1, set: (v) => (cheat.size = v ? 0.45 : 1) },
    { label: '🛹 Riesen-Board', toggle: true, get: () => cheat.board > 1, set: (v) => (cheat.board = v ? 2.6 : 1) },
    { label: '🌈 Regenbogen-Spur', toggle: true, get: () => rainbow.on, set: (v) => (rainbow.on = v) },
    { label: '🐌 Zeitlupe', toggle: true, get: () => cheat.time < 1, set: (v) => (cheat.time = v ? 0.35 : 1) },
    { label: '🎉 Konfetti!', close: true, run: () => { confetti(scene, root.position.add(new V3(0, 2 * cheat.size, 0)), 500); audio.goal(); } },
    { label: '🎆 Feuerwerk', close: true, run: () => { fireworks(scene, here()); } },
    { label: '🌀 Super-Drehen', toggle: true, get: () => !!cheat.spin, set: (v) => (cheat.spin = v) },
    { label: '♾️ Endlos-Session', toggle: true, get: () => !!cheat.endless, set: (v) => (cheat.endless = v) },
    { label: '🎨 Zufalls-Look', run: () => randomLook() },
    { label: '🎉 Party-Modus', close: true, run: () => party() },
    { label: '💸 Geldregen', close: true, run: () => { save.money += 2500; persist(); checkGoals(); for (let k = 0; k < 3; k++) confetti(scene, root.position.add(new V3((k - 1) * 2, 4, 1)), 300); return '💸 +2.500 €'; } },
    { section: 'Session' },
    { label: '⏱ +60 Sekunden', run: () => { if (mode !== 'session') return 'Keine Session aktiv'; sessionT += 60; return '+60 s'; } },
    { label: '🛞 Alle Rollen', run: () => { if (mode !== 'session') return 'Keine Session aktiv'; ROLLS.forEach((_, i) => { rollsGot.add(i); rollMeshes[i].setEnabled(false); }); stats.rolls = 5; checkGoals(); return 'Alle 5 Rollen'; } },
    { section: 'Teleport' },
    { label: '⬆️ Nord-Quarterpipe', close: true, run: () => teleport(-5, 22, 0) },
    { label: '🌊 Halfpipe', close: true, run: () => teleport(13, -29, 0) },
    { label: '🪜 Oben an der Treppe', close: true, run: () => teleport(-30, -16, Math.PI / 2) },
    { label: '📦 Funbox', close: true, run: () => teleport(-14, 0, Math.PI / 2) },
    { section: 'Spielstand' },
    { label: '🗑️ Zurücksetzen', run: () => { if (!confirm('Wirklich den ganzen Spielstand löschen?')) return ''; save = { ...DEFAULT, up: { ...DEFAULT.up }, decks: ['holz'], goals: {} }; persist(); deckMat.albedoTexture = deckTexture('holz'); renderMenu(); return 'Spielstand zurückgesetzt'; } },
  ],
});
