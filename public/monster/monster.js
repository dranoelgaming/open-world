// Monster Morph – 3D-Runner: Monster wachsen lassen, verwandeln, Boss besiegen.
import {
  TRACK_HALF, RUN_SPEED, START_MASS, GENES, GENE_KEYS, emptyGenes, power, sizeOf, makeLevel,
  applyGate, gateLabel, isGood, obstacleDamage, eatResult, massForPower, coinsFor, UPGRADES, upgradeCost,
} from '/shared/monster.js';
import { ADMIN_NAME } from '/shared/world.js';

const B = window.BABYLON;
const V3 = B.Vector3, C3 = B.Color3;
const $ = (id) => document.getElementById(id);
const isTouch = matchMedia('(pointer: coarse)').matches;
if (isTouch) document.body.classList.add('touch');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (k, dt) => 1 - Math.exp(-k * dt);

// =====================================================================
// Spielstand (nur im Browser)
// =====================================================================
const DEFAULT_SAVE = { level: 1, coins: 0, up: { mass: 0, orb: 0, armor: 0 }, skin: 0, quality: isTouch ? 'medium' : 'high' };
function loadSave() {
  try {
    const s = JSON.parse(localStorage.getItem('mm_save') || 'null');
    if (s && typeof s === 'object') return { ...DEFAULT_SAVE, ...s, up: { ...DEFAULT_SAVE.up, ...(s.up || {}) } };
  } catch {}
  return structuredClone(DEFAULT_SAVE);
}
const save = loadSave();
const persist = () => { try { localStorage.setItem('mm_save', JSON.stringify(save)); } catch {} };
const Q = save.quality;

// =====================================================================
// Rauschen (für Haut, Lava, Felsen)
// =====================================================================
function hash3(i, j, k) {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const c = (a, b, d) => hash3(xi + a, yi + b, zi + d);
  const x00 = lerp(c(0, 0, 0), c(1, 0, 0), u), x10 = lerp(c(0, 1, 0), c(1, 1, 0), u);
  const x01 = lerp(c(0, 0, 1), c(1, 0, 1), u), x11 = lerp(c(0, 1, 1), c(1, 1, 1), u);
  return lerp(lerp(x00, x10, v), lerp(x01, x11, v), w);
}
function fbm3(x, y, z, oct = 3) {
  let s = 0, a = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, y * f, z * f); n += a; a *= 0.5; f *= 2.03; }
  return s / n;
}
/** Kachelbares 2D-Rauschen (Periode P Zellen). */
function pnoise(x, y, P, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const m = (a) => ((a % P) + P) % P;
  const c = (a, b) => hash3(m(xi + a), m(yi + b), seed);
  return lerp(lerp(c(0, 0), c(1, 0), u), lerp(c(0, 1), c(1, 1), u), v);
}
function pfbm(x, y, P, oct, seed) {
  let s = 0, a = 0.5, n = 0;
  for (let i = 0; i < oct; i++) { s += a * pnoise(x, y, P, seed + i); n += a; a *= 0.5; x *= 2; y *= 2; P *= 2; }
  return s / n;
}

// =====================================================================
// Engine, Szene, Licht
// =====================================================================
const canvas = $('c');
const engine = new B.Engine(canvas, true, { stencil: true, antialias: Q === 'low', powerPreference: 'high-performance' }, true);
const scene = new B.Scene(engine);
scene.skipPointerMovePicking = true;
scene.clearColor = new B.Color4(0.1, 0.05, 0.04, 1);
scene.fogMode = B.Scene.FOGMODE_EXP2;
scene.fogDensity = 0.0075;
scene.fogColor = new C3(0.42, 0.24, 0.16);

const camera = new B.UniversalCamera('cam', new V3(0, 6, -12), scene);
camera.minZ = 0.1; camera.maxZ = 1500; camera.fov = 0.95;
camera.inputs.clear();

const SUN_DIR = new V3(-0.82, -0.48, 0.32).normalize();
const sky = new B.SkyMaterial('sky', scene);
sky.backFaceCulling = false; sky.useSunPosition = true; sky.sunPosition = SUN_DIR.scale(-100);
sky.turbidity = 9; sky.rayleigh = 3.2; sky.mieCoefficient = 0.012; sky.mieDirectionalG = 0.9; sky.luminance = 0.55;
const skybox = B.MeshBuilder.CreateBox('skybox', { size: 1200 }, scene);
skybox.material = sky; skybox.infiniteDistance = true; skybox.isPickable = false; skybox.applyFog = false;

const probe = new B.ReflectionProbe('probe', 128, scene);
probe.renderList.push(skybox);
probe.refreshRate = B.RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
scene.environmentTexture = probe.cubeTexture;
scene.environmentIntensity = 0.6;

const sun = new B.DirectionalLight('sun', SUN_DIR, scene);
sun.intensity = 2.9; sun.diffuse = new C3(1, 0.8, 0.6);
sun.autoUpdateExtends = false; sun.shadowMinZ = 1; sun.shadowMaxZ = 140;
const hemi = new B.HemisphericLight('hemi', new V3(0, 1, 0), scene);
hemi.intensity = 0.5; hemi.diffuse = new C3(0.62, 0.66, 0.85); hemi.groundColor = new C3(0.75, 0.3, 0.1);

let shadowGen = null;
if (Q !== 'low') {
  shadowGen = new B.ShadowGenerator(Q === 'high' ? 2048 : 1024, sun);
  shadowGen.usePercentageCloserFiltering = true;
  shadowGen.filteringQuality = Q === 'high' ? B.ShadowGenerator.QUALITY_HIGH : B.ShadowGenerator.QUALITY_MEDIUM;
  shadowGen.bias = 0.0015; shadowGen.normalBias = 0.015;
}
const addCaster = (m) => { if (shadowGen) shadowGen.addShadowCaster(m, false); };
function disposeMesh(m) { if (shadowGen) shadowGen.removeShadowCaster(m, false); m.dispose(false, false); }

const pipeline = new B.DefaultRenderingPipeline('pp', true, scene, [camera]);
pipeline.samples = Q === 'high' ? 4 : 1;
pipeline.fxaaEnabled = Q !== 'high';
pipeline.imageProcessingEnabled = true;
pipeline.imageProcessing.toneMappingEnabled = true;
pipeline.imageProcessing.toneMappingType = B.ImageProcessingConfiguration.TONEMAPPING_ACES;
pipeline.imageProcessing.exposure = 1.2; pipeline.imageProcessing.contrast = 1.2;
pipeline.imageProcessing.vignetteEnabled = true; pipeline.imageProcessing.vignetteWeight = 1.6;
pipeline.imageProcessing.vignetteColor = new B.Color4(0.12, 0.02, 0, 0);
pipeline.bloomEnabled = Q !== 'low'; pipeline.bloomThreshold = 0.75; pipeline.bloomWeight = 0.45; pipeline.bloomKernel = 64; pipeline.bloomScale = 0.5;
pipeline.sharpenEnabled = Q !== 'low'; if (pipeline.sharpenEnabled) pipeline.sharpen.edgeAmount = 0.25;
pipeline.grainEnabled = Q === 'high'; if (pipeline.grainEnabled) { pipeline.grain.intensity = 3; pipeline.grain.animated = true; }
pipeline.chromaticAberrationEnabled = Q === 'high'; if (pipeline.chromaticAberrationEnabled) pipeline.chromaticAberration.aberrationAmount = 2.5;
if (Q === 'high') {
  const ssao = new B.SSAO2RenderingPipeline('ssao', scene, { ssaoRatio: 0.5, blurRatio: 0.5 }, [camera]);
  ssao.radius = 1.0; ssao.totalStrength = 1.1; ssao.samples = 12; ssao.maxZ = 90; ssao.expensiveBlur = true;
}
engine.setHardwareScalingLevel(Q === 'low' ? Math.max(1, 1.4 / devicePixelRatio) : 1 / Math.min(devicePixelRatio, Q === 'high' ? 2 : 1.25));
addEventListener('resize', () => engine.resize());

// =====================================================================
// Texturen & Materialien
// =====================================================================
const ph = (n, f) => `/ext/ph/${n}/${n}_${f}_1k.jpg`;
function tex(url, u = 1, v = u) {
  const t = new B.Texture(url, scene);
  t.uScale = u; t.vScale = v; t.anisotropicFilteringLevel = 8; t.wrapU = t.wrapV = B.Texture.WRAP_ADDRESSMODE;
  return t;
}
function rockPBR(name, base, u, v, tint = new C3(1, 1, 1)) {
  const m = new B.PBRMaterial(name, scene);
  m.albedoTexture = tex(ph(base, 'diff'), u, v);
  m.bumpTexture = tex(ph(base, 'nor_gl'), u, v); m.bumpTexture.level = 1.1;
  m.metallicTexture = tex(ph(base, 'rough'), u, v);
  m.useRoughnessFromMetallicTextureGreen = true; m.useMetallnessFromMetallicTextureBlue = false; m.useAmbientOcclusionFromMetallicTextureRed = false;
  m.metallic = 0; m.roughness = 1; m.albedoColor = tint; m.environmentIntensity = 0.6;
  return m;
}

// Prozedurale Schuppenhaut (Voronoi), kachelbar: Graustufen-Albedo + Normalmap
function makeSkinTextures(S) {
  const N = 22, pts = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) pts.push([0.15 + 0.7 * hash3(i, j, 1), 0.15 + 0.7 * hash3(i, j, 2), hash3(i, j, 3)]);
  const H = new Float32Array(S * S), A = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S, ci = Math.floor(u * N), cj = Math.floor(v * N);
    let d1 = 9, d2 = 9, rid = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const ii = (ci + a + N) % N, jj = (cj + b + N) % N, p = pts[jj * N + ii];
      const d = Math.hypot(u - (ci + a + p[0]) / N, v - (cj + b + p[1]) / N);
      if (d < d1) { d2 = d1; d1 = d; rid = p[2]; } else if (d < d2) d2 = d;
    }
    const edge = (d2 - d1) * N;
    const dome = Math.sqrt(clamp(1 - (d1 * N * 1.25) ** 2, 0, 1));
    const fine = pfbm(u * 48, v * 48, 48, 2, 7);
    H[y * S + x] = smooth(0, 0.22, edge) * (0.55 + 0.45 * dome) + fine * 0.12;
    A[y * S + x] = lerp(0.32, 0.86 - rid * 0.22, smooth(0.0, 0.25, edge)) * (0.85 + 0.3 * fine);
  }
  const alb = new B.DynamicTexture('skinA', { width: S, height: S }, scene, true);
  const nrm = new B.DynamicTexture('skinN', { width: S, height: S }, scene, true);
  const ia = alb.getContext().createImageData(S, S), inn = nrm.getContext().createImageData(S, S);
  const h = (x, y) => H[((y + S) % S) * S + ((x + S) % S)];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4, a = A[y * S + x] * 255;
    ia.data[i] = a; ia.data[i + 1] = a; ia.data[i + 2] = a; ia.data[i + 3] = 255;
    let nx = (h(x - 1, y) - h(x + 1, y)) * 3.2, ny = (h(x, y - 1) - h(x, y + 1)) * 3.2, nz = 1;
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    inn.data[i] = (nx * 0.5 + 0.5) * 255; inn.data[i + 1] = (ny * 0.5 + 0.5) * 255; inn.data[i + 2] = (nz * 0.5 + 0.5) * 255; inn.data[i + 3] = 255;
  }
  alb.getContext().putImageData(ia, 0, 0); alb.update();
  nrm.getContext().putImageData(inn, 0, 0); nrm.update();
  for (const t of [alb, nrm]) { t.wrapU = t.wrapV = B.Texture.WRAP_ADDRESSMODE; t.anisotropicFilteringLevel = 8; }
  return { alb, nrm };
}

// Lava: Kruste (Albedo) + glühende Adern (Emissive), kachelbar
function makeLavaTextures(S) {
  const em = new B.DynamicTexture('lavaE', { width: S, height: S }, scene, true);
  const al = new B.DynamicTexture('lavaA', { width: S, height: S }, scene, true);
  const ie = em.getContext().createImageData(S, S), ib = al.getContext().createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S * 4, v = y / S * 4;
    const n = pfbm(u + pfbm(u, v, 4, 3, 11) * 1.5, v, 4, 5, 3);
    const ridge = 1 - Math.abs(n * 2 - 1);
    const g = clamp(Math.pow(ridge, 7) * 1.6 + Math.pow(clamp(0.42 - n, 0, 1) * 2.2, 2), 0, 1);
    const i = (y * S + x) * 4;
    ie.data[i] = 255 * Math.min(1, g * 1.2); ie.data[i + 1] = 255 * g * g * 0.55; ie.data[i + 2] = 255 * g * g * g * 0.12; ie.data[i + 3] = 255;
    const c = (0.08 + 0.12 * n) * (1 - g);
    ib.data[i] = 255 * c * 1.1; ib.data[i + 1] = 255 * c * 0.85; ib.data[i + 2] = 255 * c * 0.75; ib.data[i + 3] = 255;
  }
  em.getContext().putImageData(ie, 0, 0); em.update();
  al.getContext().putImageData(ib, 0, 0); al.update();
  for (const t of [em, al]) t.wrapU = t.wrapV = B.Texture.WRAP_ADDRESSMODE;
  return { em, al };
}

function particleTexture() {
  const t = new B.DynamicTexture('spark', { width: 64, height: 64 }, scene, false), c = t.getContext();
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,0.7)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g; c.fillRect(0, 0, 64, 64); t.update(); t.hasAlpha = true;
  return t;
}
const SPARK = particleTexture();

const skinTex = makeSkinTextures(Q === 'high' ? 1024 : 512);
const lavaTex = makeLavaTextures(Q === 'low' ? 256 : 512);

const skinMat = new B.PBRMaterial('skin', scene);
skinMat.albedoTexture = skinTex.alb; skinMat.albedoTexture.uScale = skinMat.albedoTexture.vScale = 2;
skinMat.bumpTexture = skinTex.nrm; skinMat.bumpTexture.uScale = skinMat.bumpTexture.vScale = 2; skinMat.bumpTexture.level = 1.0;
skinMat.metallic = 0; skinMat.roughness = 0.58;
skinMat.clearCoat.isEnabled = true; skinMat.clearCoat.intensity = 0.45; skinMat.clearCoat.roughness = 0.32;
skinMat.environmentIntensity = 0.8;

const pbr = (name, col, rough, metal = 0, extra = {}) => {
  const m = new B.PBRMaterial(name, scene);
  m.albedoColor = col; m.roughness = rough; m.metallic = metal;
  Object.assign(m, extra);
  return m;
};
const boneMat = pbr('bone', new C3(0.85, 0.8, 0.72), 0.42);
boneMat.bumpTexture = skinTex.nrm;
boneMat.clearCoat.isEnabled = true; boneMat.clearCoat.intensity = 0.3;
const armorMat = pbr('armor', new C3(0.075, 0.062, 0.052), 0.5);
armorMat.bumpTexture = tex(ph('rock_face', 'nor_gl'), 2, 2); armorMat.bumpTexture.level = 1.2;
armorMat.clearCoat.isEnabled = true; armorMat.clearCoat.intensity = 0.35; armorMat.clearCoat.roughness = 0.4;
const clawMat = pbr('claw', new C3(0.05, 0.045, 0.04), 0.22);
clawMat.clearCoat.isEnabled = true;
const toothMat = pbr('tooth', new C3(0.62, 0.57, 0.45), 0.3);
toothMat.clearCoat.isEnabled = true; toothMat.clearCoat.intensity = 0.7;
const mouthMat = pbr('mouth', new C3(0.22, 0.02, 0.03), 0.35);
const pupilMat = pbr('pupil', new C3(0.005, 0.005, 0.005), 0.05);
pupilMat.clearCoat.isEnabled = true;
const ironMat = pbr('iron', new C3(0.32, 0.29, 0.27), 0.5, 0.85);
ironMat.bumpTexture = tex(ph('rock_face', 'nor_gl'), 3, 3); ironMat.bumpTexture.level = 0.4;
const bladeMat = pbr('blade', new C3(0.62, 0.6, 0.58), 0.28, 1);

const membraneMat = new B.PBRMaterial('membrane', scene);
membraneMat.albedoColor = new C3(1, 1, 1); membraneMat.roughness = 0.65; membraneMat.metallic = 0;
membraneMat.backFaceCulling = false; membraneMat.twoSidedLighting = true;
membraneMat.subSurface.isTranslucencyEnabled = true; membraneMat.subSurface.translucencyIntensity = 0.9;
membraneMat.subSurface.tintColor = new C3(1, 0.35, 0.2);
membraneMat.bumpTexture = skinTex.nrm;

const hex = (h) => C3.FromHexString(h).toLinearSpace();
const SKINS = [
  { name: 'Sumpf-Echse', unlock: 1, base: hex('#4f6b2c'), back: hex('#1c2a12'), belly: hex('#c9b27c'), stripe: 0.55, eye: new C3(1, 0.62, 0.08), preview: '#4f6b2c' },
  { name: 'Lava-Bestie', unlock: 3, base: hex('#7a2412'), back: hex('#1e0806'), belly: hex('#d68a4a'), stripe: 0.7, eye: new C3(1, 0.28, 0.02), preview: '#a3341a' },
  { name: 'Eis-Titan', unlock: 6, base: hex('#5d7f98'), back: hex('#1a2a3c'), belly: hex('#dfe8ee'), stripe: 0.45, eye: new C3(0.25, 0.75, 1), preview: '#7fa6c4' },
  { name: 'Schatten', unlock: 10, base: hex('#3c2a4e'), back: hex('#0c0812'), belly: hex('#8e7a9a'), stripe: 0.6, eye: new C3(0.85, 0.2, 1), preview: '#5a3e74' },
];
const eyeMats = SKINS.map((s, i) => {
  const m = pbr('eye' + i, s.eye, 0.15, 0, { emissiveColor: s.eye, emissiveIntensity: 3.2 });
  m.clearCoat.isEnabled = true; m.clearCoat.intensity = 1;
  return m;
});

const trackMat = rockPBR('trackMat', 'rocky_trail', 3.2, 3.2, new C3(0.82, 0.68, 0.6));
const stoneMat = rockPBR('stoneMat', 'rock_face', 1, 1, new C3(0.75, 0.66, 0.6));
const wallMat = rockPBR('wallMat', 'cliff_side', 1, 1, new C3(0.7, 0.6, 0.55));
const spireMat = rockPBR('spireMat', 'cliff_side', 1, 3, new C3(0.62, 0.52, 0.48));

// Canyon-Wände: Triplanar-Projektion, damit steile Hänge nicht verzerrt aussehen
const canyonMat = new B.PBRCustomMaterial('canyon', scene);
canyonMat.metallic = 0; canyonMat.roughness = 0.95; canyonMat.environmentIntensity = 0.45;
canyonMat.AddUniform('cliffTex', 'sampler2D', tex(ph('cliff_side', 'diff')));
canyonMat.AddUniform('topTex', 'sampler2D', tex(ph('rocky_terrain_02', 'diff')));
canyonMat.Fragment_Custom_Albedo(`
  vec3 nw = abs(normalize(vNormalW)); nw = pow(nw, vec3(5.0)); nw /= (nw.x + nw.y + nw.z);
  vec3 wp = vPositionW / 14.0;
  vec3 cx = texture2D(cliffTex, wp.zy).rgb, cz = texture2D(cliffTex, wp.xy).rgb;
  vec3 cy = mix(texture2D(topTex, wp.xz * 1.7).rgb, texture2D(cliffTex, wp.xz * 0.5).rgb, 0.35);
  vec3 col = cx * nw.x + cy * nw.y + cz * nw.z;
  col *= mix(vec3(0.62, 0.5, 0.44), vec3(0.82, 0.68, 0.58), clamp(vPositionW.y / 40.0, 0.0, 1.0));
  surfaceAlbedo = pow(col, vec3(2.2));
`);

const lavaMat = new B.PBRMaterial('lava', scene);
lavaMat.albedoTexture = lavaTex.al; lavaMat.albedoTexture.uScale = lavaMat.albedoTexture.vScale = 14;
lavaMat.emissiveTexture = lavaTex.em; lavaMat.emissiveTexture.uScale = lavaMat.emissiveTexture.vScale = 14;
lavaMat.emissiveColor = new C3(1, 1, 1); lavaMat.emissiveIntensity = 3.2;
lavaMat.roughness = 0.75; lavaMat.metallic = 0;
lavaMat.bumpTexture = tex(ph('rocky_terrain_02', 'nor_gl'), 60); lavaMat.bumpTexture.level = 0.7;

// =====================================================================
// Hilfen für Geometrie
// =====================================================================
const node = (name, parent, x = 0, y = 0, z = 0) => { const n = new B.TransformNode(name, scene); n.parent = parent; n.position.set(x, y, z); return n; };
const UP = new V3(0, 1, 0);
function orient(m, dir) { m.rotationQuaternion = new B.Quaternion(); B.Quaternion.FromUnitVectorsToRef(UP, dir.normalizeToNew(), m.rotationQuaternion); }

/** Organische Verformung + Vertex-Farben (Rücken dunkel, Bauch hell, Streifen, Flecken). */
function organic(mesh, pal, o = {}) {
  const amp = o.amp ?? 0.04, freq = o.freq ?? 4, seed = o.seed ?? 0;
  const pos = mesh.getVerticesData(B.VertexBuffer.PositionKind);
  const nrm = mesh.getVerticesData(B.VertexBuffer.NormalKind);
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    const d = (fbm3(x * freq + seed, y * freq, z * freq, 3) - 0.5) * 2 * amp;
    pos[i] += nrm[i] * d; pos[i + 1] += nrm[i + 1] * d; pos[i + 2] += nrm[i + 2] * d;
  }
  B.VertexData.ComputeNormals(pos, mesh.getIndices(), nrm);
  mesh.updateVerticesData(B.VertexBuffer.PositionKind, pos);
  mesh.updateVerticesData(B.VertexBuffer.NormalKind, nrm);
  if (pal) paint(mesh, pal, o, pos, nrm);
  mesh.refreshBoundingInfo();
}
function paint(mesh, pal, o = {}, pos = mesh.getVerticesData(B.VertexBuffer.PositionKind), nrm = mesh.getVerticesData(B.VertexBuffer.NormalKind)) {
  const col = new Float32Array((pos.length / 3) * 4);
  const bellyY = o.bellyY ?? 0.8, bellyZ = o.bellyZ ?? 0.6, belly = o.belly ?? 1, dark = o.dark ?? 0;
  const seed = o.seed ?? 0;
  for (let i = 0, j = 0; i < pos.length; i += 3, j += 4) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2], ny = nrm[i + 1], nz = nrm[i + 2];
    const backF = clamp(ny * 0.6 - nz * 0.5 + 0.35, 0, 1);
    const bellyF = smooth(0.15, 0.85, -ny * bellyY + nz * bellyZ) * belly;
    const stripe = smooth(0.56, 0.66, fbm3(x * 2 + seed, y * 9, z * 2, 2)) * pal.stripe * backF;
    const mottle = 0.8 + 0.4 * fbm3(x * 11 + seed, y * 11, z * 11, 2);
    let r = lerp(pal.base.r, pal.back.r, backF * 0.75), g = lerp(pal.base.g, pal.back.g, backF * 0.75), b = lerp(pal.base.b, pal.back.b, backF * 0.75);
    r = lerp(r, pal.belly.r, bellyF); g = lerp(g, pal.belly.g, bellyF); b = lerp(b, pal.belly.b, bellyF);
    const k = mottle * (1 - stripe * 0.7) * (1 - dark);
    col[j] = r * k; col[j + 1] = g * k; col[j + 2] = b * k; col[j + 3] = 1;
  }
  mesh.setVerticesData(B.VertexBuffer.ColorKind, col);
}
/** Farbverlauf entlang einer Achse (für Hörner, Krallen, Zähne). */
function gradient(mesh, from, c0, c1, maxD) {
  const pos = mesh.getVerticesData(B.VertexBuffer.PositionKind), col = new Float32Array((pos.length / 3) * 4);
  for (let i = 0, j = 0; i < pos.length; i += 3, j += 4) {
    const t = clamp(Math.hypot(pos[i] - from.x, pos[i + 1] - from.y, pos[i + 2] - from.z) / maxD, 0, 1);
    const n = 0.9 + 0.2 * vnoise(pos[i] * 40, pos[i + 1] * 40, pos[i + 2] * 40);
    col[j] = lerp(c0.r, c1.r, t) * n; col[j + 1] = lerp(c0.g, c1.g, t) * n; col[j + 2] = lerp(c0.b, c1.b, t) * n; col[j + 3] = 1;
  }
  mesh.setVerticesData(B.VertexBuffer.ColorKind, col);
}
function tube(parent, pts, r0, mat, opt = {}) {
  const path = B.Curve3.CreateCatmullRomSpline(pts, opt.seg ?? 6, false).getPoints();
  const n = path.length - 1, ribs = opt.ribs ?? 0;
  const m = B.MeshBuilder.CreateTube('tube', {
    path, tessellation: opt.tess ?? 14, cap: B.Mesh.CAP_START,
    radiusFunction: (i) => { const t = i / n; return Math.max(0.003, r0 * Math.pow(1 - t, opt.pow ?? 1.1)) * (1 + ribs * Math.sin(i * 2.4)); },
  }, scene);
  m.parent = parent; m.material = mat;
  if (opt.c0) gradient(m, pts[0], opt.c0, opt.c1, opt.len ?? 1);
  return m;
}
const BONE_BASE = hex('#5a3e2a'), BONE_TIP = hex('#d9ccae'), CLAW_BASE = hex('#3a322c'), CLAW_TIP = hex('#0a0908');

// =====================================================================
// Monster (prozedural aus Körperteilen, mit Lauf-, Angriffs- und Brüll-Animation)
// =====================================================================
class Monster {
  constructor(genes, skin, opts = {}) {
    this.pal = SKINS[skin % SKINS.length];
    this.skin = skin % SKINS.length;
    this.seed = opts.seed ?? Math.random() * 100;
    this.root = new B.TransformNode('monster', scene);
    this.body = node('body', this.root);
    this.meshes = []; this.geneMeshes = [];
    this.size = 1; this.pop = 0;
    this.phase = Math.random() * 6; this.t = Math.random() * 10;
    this.attackT = 0; this.attackSide = 1; this.roarT = 0; this.hitT = 0; this.fall = 0; this.shrink = 1;
    this.tail = []; this.wings = [];
    this.buildBase();
    this.genes = emptyGenes();
    this.setGenes(genes || emptyGenes());
  }
  add(mesh, mat, list = this.meshes) {
    mesh.material = mat; mesh.isPickable = false; mesh.receiveShadows = true;
    list.push(mesh); addCaster(mesh);
    return mesh;
  }
  sph(parent, sx, sy, sz, x, y, z, o = {}, list) {
    const m = B.MeshBuilder.CreateSphere('s', { diameter: 1, segments: o.seg ?? (Q === 'low' ? 14 : 22) }, scene);
    m.parent = parent; m.scaling.set(sx, sy, sz); m.position.set(x, y, z);
    if (o.mat) this.add(m, o.mat, list);
    else { organic(m, this.pal, { seed: this.seed + x * 3 + y * 7, ...o }); this.add(m, skinMat, list); }
    return m;
  }
  cap(parent, rTop, rBot, h, y, o = {}, list) {
    const m = B.MeshBuilder.CreateCapsule('c', { height: h, radius: Math.max(rTop, rBot), radiusTop: rTop, radiusBottom: rBot, tessellation: Q === 'low' ? 12 : 18, subdivisions: 4, capSubdivisions: 5 }, scene);
    m.parent = parent; m.position.y = y;
    organic(m, this.pal, { seed: this.seed + y * 5 + rTop * 11, amp: 0.025, freq: 7, ...o });
    return this.add(m, skinMat, list);
  }

  buildBase() {
    const b = this.body;
    this.hips = node('hips', b, 0, 0.96, 0);
    this.torso = node('torso', this.hips, 0, 0.04, 0); this.torso.rotation.x = 0.35;
    const T = this.torso;
    this.sph(T, 0.95, 1.05, 0.82, 0, 0.5, 0, { amp: 0.05 });
    this.sph(T, 0.86, 0.66, 0.78, 0, 0.16, 0.05, { amp: 0.04 });
    this.sph(T, 1.28, 0.74, 0.92, 0, 0.88, -0.04, { amp: 0.06, freq: 5 });
    for (const s of [-1, 1]) this.sph(T, 0.5, 0.44, 0.34, s * 0.22, 0.74, 0.3, { amp: 0.03, bellyZ: 0.9 });
    // Hals & Kopf
    this.sph(T, 0.6, 0.52, 0.6, 0, 1.06, 0.24, { amp: 0.04 });
    this.neck = node('neck', T, 0, 1.12, 0.36);
    this.head = node('head', this.neck, 0, 0.1, 0.12); this.head.rotation.x = -0.28;
    const H = this.head;
    this.sph(H, 0.56, 0.48, 0.62, 0, 0.05, 0, { amp: 0.035, freq: 6 });
    this.sph(H, 0.62, 0.16, 0.26, 0, 0.16, 0.2, { amp: 0.03, freq: 9, dark: 0.15 });
    this.sph(H, 0.44, 0.3, 0.52, 0, -0.03, 0.33, { amp: 0.025, freq: 8, bellyY: 1.2 });
    this.sph(H, 0.34, 0.12, 0.42, 0, -0.11, 0.3, { mat: mouthMat });
    for (const s of [-1, 1]) this.sph(H, 0.07, 0.05, 0.06, s * 0.08, 0.03, 0.58, { mat: pupilMat, seg: 8 });
    this.jaw = node('jaw', H, 0, -0.1, 0.06);
    this.sph(this.jaw, 0.4, 0.16, 0.56, 0, -0.06, 0.24, { amp: 0.025, freq: 8, bellyY: 1.4 });
    // Zähne
    for (let i = 0; i < 7; i++) {
      const s = i % 2 ? 1 : -1, k = Math.floor(i / 2), x = s * (0.05 + k * 0.045), z = 0.52 - k * 0.07;
      if (i === 6) continue;
      const up = B.MeshBuilder.CreateCylinder('t', { diameterTop: 0, diameterBottom: 0.045, height: 0.11, tessellation: 7 }, scene);
      up.parent = H; up.position.set(x, -0.12, z); up.rotation.x = Math.PI; this.add(up, toothMat);
      const lo = B.MeshBuilder.CreateCylinder('t', { diameterTop: 0, diameterBottom: 0.04, height: 0.09, tessellation: 7 }, scene);
      lo.parent = this.jaw; lo.position.set(x * 0.95, 0.0, z - 0.08); this.add(lo, toothMat);
    }
    for (const s of [-1, 1]) {
      const f = B.MeshBuilder.CreateCylinder('fang', { diameterTop: 0, diameterBottom: 0.06, height: 0.2, tessellation: 8 }, scene);
      f.parent = H; f.position.set(s * 0.14, -0.15, 0.4); f.rotation.x = Math.PI - 0.15; this.add(f, toothMat);
    }
    // Augen (glühend) unter der Stirnwulst
    for (const s of [-1, 1]) {
      const e = B.MeshBuilder.CreateSphere('eye', { diameter: 0.12, segments: 12 }, scene);
      e.parent = H; e.position.set(s * 0.17, 0.08, 0.27); this.add(e, eyeMats[this.skin]);
      const p = B.MeshBuilder.CreateSphere('pupil', { diameter: 1, segments: 8 }, scene);
      p.parent = e; p.scaling.set(0.018, 0.085, 0.02); p.position.set(0, 0, 0.052); this.add(p, pupilMat);
    }
    // Arme
    this.shoulders = []; this.elbows = []; this.hands = []; this.fores = [];
    for (const s of [-1, 1]) {
      const sh = node('sh', T, s * 0.62, 0.86, 0.04);
      this.sph(sh, 0.44, 0.42, 0.44, 0, 0, 0, { amp: 0.04 });
      this.cap(sh, 0.18, 0.14, 0.72, -0.3);
      this.sph(sh, 0.3, 0.42, 0.3, 0, -0.26, 0.06, { amp: 0.03, bellyZ: 0.2 });
      const el = node('el', sh, 0, -0.6, 0);
      this.sph(el, 0.27, 0.27, 0.27, 0, 0, 0, { amp: 0.02 });
      const fore = node('fore', el); this.fores.push(fore);
      this.cap(fore, 0.14, 0.18, 0.66, -0.28);
      this.sph(fore, 0.3, 0.38, 0.3, 0, -0.3, 0, { amp: 0.03 });
      const hand = node('hand', el, 0, -0.62, 0.02);
      this.sph(hand, 0.27, 0.2, 0.3, 0, 0, 0.04, { amp: 0.03 });
      this.shoulders.push(sh); this.elbows.push(el); this.hands.push(hand);
    }
    // Beine
    this.legs = [];
    for (const s of [-1, 1]) {
      const hip = node('hip', this.hips, s * 0.32, 0, 0);
      this.sph(hip, 0.46, 0.4, 0.5, 0, 0, 0, { amp: 0.03 });
      this.cap(hip, 0.25, 0.16, 0.6, -0.22);
      this.sph(hip, 0.42, 0.5, 0.44, 0, -0.2, 0.02, { amp: 0.03 });
      const knee = node('knee', hip, 0, -0.46, 0);
      this.sph(knee, 0.29, 0.29, 0.29, 0, 0, 0, { amp: 0.02 });
      this.cap(knee, 0.16, 0.12, 0.52, -0.22);
      this.sph(knee, 0.28, 0.34, 0.3, 0, -0.14, -0.04, { amp: 0.02 });
      const ankle = node('ankle', knee, 0, -0.46, 0);
      this.sph(ankle, 0.26, 0.13, 0.42, 0, -0.01, 0.1, { amp: 0.02 });
      for (let k = -1; k <= 1; k++) {
        const c = tube(ankle, [new V3(k * 0.07, 0, 0.27), new V3(k * 0.08, -0.01, 0.33), new V3(k * 0.085, -0.05, 0.37)], 0.03, clawMat, { tess: 8, c0: CLAW_BASE, c1: CLAW_TIP, len: 0.12 });
        this.add(c, clawMat);
      }
      this.legs.push({ hip, knee, ankle });
    }
    this.meshes = this.merge(this.meshes);
  }

  setGenes(genes) {
    this.buildGenes(genes);
    this.geneMeshes = this.merge(this.geneMeshes, new Set([this.tailMesh, ...this.tailDeco.map((d) => d.m)]));
  }
  buildGenes(genes) {
    for (const m of this.geneMeshes) disposeMesh(m);
    for (const n of [...this.tail, ...this.wings]) n.dispose();
    this.geneMeshes = []; this.tail = []; this.wings = [];
    this.genes = { ...genes };
    const g = this.genes, L = this.geneMeshes, add = (m, mat) => this.add(m, mat, L);
    const H = this.head, T = this.torso;

    // Krallen (immer, länger mit Gen)
    const cl = g.claws;
    for (let i = 0; i < 2; i++) {
      this.fores[i].scaling.setAll(1 + cl * 0.1);
      for (let k = -1; k <= 1; k++) {
        const len = 0.1 + cl * 0.13, base = new V3(k * 0.08, -0.06, 0.15);
        add(tube(this.hands[i], [base, base.add(new V3(0, -0.02, len * 0.5)), base.add(new V3(0, -len * 0.55, len * 0.85))], 0.034 * (1 + cl * 0.25), clawMat,
          { tess: 10, c0: CLAW_BASE, c1: CLAW_TIP, len: len * 1.1 }), clawMat);
      }
    }
    // Hörner
    if (g.horns > 0) {
      for (const s of [-1, 1]) {
        const base = new V3(s * 0.16, 0.2, -0.02);
        let pts, r0;
        if (g.horns === 1) { const k = 0.9; pts = [base, base.add(new V3(s * 0.1, 0.16, -0.05).scale(k)), base.add(new V3(s * 0.2, 0.28, -0.22).scale(k)), base.add(new V3(s * 0.22, 0.32, -0.42).scale(k))]; r0 = 0.06; }
        else { const k = g.horns === 2 ? 1.2 : 1.5; pts = [base, base.add(new V3(s * 0.25, 0.04, -0.02).scale(k)), base.add(new V3(s * 0.46, 0.2, 0.04).scale(k)), base.add(new V3(s * 0.5, 0.45, 0.15).scale(k)), base.add(new V3(s * 0.4, 0.62, 0.32).scale(k))]; r0 = 0.085 * k; }
        add(tube(H, pts, r0, boneMat, { ribs: 0.06, c0: BONE_BASE, c1: BONE_TIP, len: 0.9, seg: 8 }), boneMat);
        if (g.horns === 3) {
          const c = new V3(s * 0.3, 0.02, -0.08), spiral = [];
          for (let i = 0; i <= 12; i++) { const a = i * 0.48, R = 0.22 * (1 - i / 16); spiral.push(c.add(new V3(s * i * 0.012, Math.sin(a) * R, -Math.cos(a) * R + 0.2))); }
          add(tube(H, spiral, 0.08, boneMat, { ribs: 0.08, c0: BONE_BASE, c1: BONE_TIP, len: 0.6, seg: 4 }), boneMat);
        }
      }
      if (g.horns === 3) add(tube(H, [new V3(0, 0.05, 0.5), new V3(0, 0.15, 0.56), new V3(0, 0.3, 0.55)], 0.06, boneMat, { c0: BONE_BASE, c1: BONE_TIP, len: 0.3 }), boneMat);
    }
    // Rückenstacheln
    if (g.spikes > 0) {
      const back = [[0, 1.3, -0.12], [0, 1.22, -0.32], [0, 1.06, -0.45], [0, 0.86, -0.47], [0, 0.64, -0.44], [0, 0.42, -0.4], [0, 0.22, -0.34]];
      const ctr = new V3(0, 0.6, 0.15), size = 0.16 + g.spikes * 0.1;
      const rows = g.spikes >= 2 ? [-1, 0, 1] : [0];
      for (const row of rows) {
        back.forEach(([x, y, z], i) => {
          if (row !== 0 && (i % 2 === 0)) return;
          const p = new V3(x + row * 0.26, y - Math.abs(row) * 0.08, z + Math.abs(row) * 0.06);
          const h = size * (row === 0 ? 1 : 0.7) * (1 - Math.abs(i - 2.5) * 0.08);
          const m = B.MeshBuilder.CreateCylinder('spike', { diameterTop: 0, diameterBottom: h * 0.45, height: h, tessellation: 9 }, scene);
          m.parent = T; const dir = p.subtract(ctr).normalize().add(new V3(0, 0.25, -0.35)).normalize();
          m.position = p.add(dir.scale(h * 0.4)); orient(m, dir);
          gradient(m, new V3(0, -h / 2, 0), BONE_BASE, BONE_TIP, h); add(m, boneMat);
        });
      }
      if (g.spikes === 3) for (const sh of this.shoulders) for (let k = 0; k < 3; k++) {
        const m = B.MeshBuilder.CreateCylinder('spike', { diameterTop: 0, diameterBottom: 0.1, height: 0.3, tessellation: 9 }, scene);
        m.parent = sh; const dir = new V3(Math.sign(sh.position.x) * (0.4 + k * 0.3), 1, (k - 1) * 0.4).normalize();
        m.position = dir.scale(0.3); orient(m, dir); gradient(m, new V3(0, -0.15, 0), BONE_BASE, BONE_TIP, 0.3); add(m, boneMat);
      }
    }
    // Panzerplatten
    if (g.armor > 0) {
      for (const sh of this.shoulders) { const m = this.sph(sh, 0.56, 0.3, 0.54, 0, 0.12, 0, { mat: armorMat }, L); m.rotation.z = Math.sign(sh.position.x) * -0.35; organic(m, null, { amp: 0.04, freq: 5 }); }
      const hp = this.sph(H, 0.5, 0.2, 0.5, 0, 0.2, 0.0, { mat: armorMat }, L); organic(hp, null, { amp: 0.03, freq: 6 });
      if (g.armor >= 2) {
        [[1.15, -0.32, 0.9], [0.92, -0.46, 1.0], [0.65, -0.46, 0.95], [0.38, -0.42, 0.85]].forEach(([y, z, w]) => {
          const m = this.sph(T, 0.75 * w, 0.2, 0.42, 0, y, z, { mat: armorMat }, L); m.rotation.x = -0.4 + y * 0.2; organic(m, null, { amp: 0.04, freq: 5 });
        });
        for (const f of this.fores) { const m = this.sph(f, 0.34, 0.5, 0.3, 0, -0.28, -0.04, { mat: armorMat }, L); organic(m, null, { amp: 0.03, freq: 6 }); }
      }
    }
    // Schwanz: ein durchgehender Schlauch, der jedes Bild neu gebogen wird
    this.tailMesh = null; this.tailDeco = [];
    if (g.tail > 0) {
      this.tailN = g.tail === 1 ? 12 : 16; this.tailSeg = g.tail === 1 ? 0.19 : 0.21;
      const n = this.tailN;
      this.tailR = (i) => 0.27 * Math.pow(1 - i / (n + 1), 1.3) + 0.012;
      const m = B.MeshBuilder.CreateTube('tail', { path: this.tailPath(0), radiusFunction: this.tailR, tessellation: 18, cap: B.Mesh.CAP_END, updatable: true }, scene);
      m.parent = this.hips; m.alwaysSelectAsActiveMesh = true;
      paint(m, this.pal, { seed: this.seed, bellyY: 1.3, bellyZ: 0 });
      add(m, skinMat); this.tailMesh = m;
      if (g.tail === 2) {
        for (let i = 3; i < n - 1; i += 2) {
          const r = this.tailR(i);
          const sp = B.MeshBuilder.CreateCylinder('tspike', { diameterTop: 0, diameterBottom: r * 0.9, height: r * 2, tessellation: 8 }, scene);
          sp.parent = this.hips; gradient(sp, new V3(0, -r, 0), BONE_BASE, BONE_TIP, r * 2); add(sp, boneMat);
          this.tailDeco.push({ m: sp, i, up: r * 1.15 });
        }
        const club = this.sph(this.hips, 0.3, 0.24, 0.36, 0, 0, 0, { mat: armorMat }, L); organic(club, null, { amp: 0.05, freq: 6 });
        this.tailDeco.push({ m: club, i: n - 1, up: 0 });
      }
    }
    // Flügel (Knochen + durchscheinende Flughaut)
    if (g.wings > 0) {
      const W = g.wings === 1 ? 1.0 : 1.55;
      for (const s of [-1, 1]) {
        const root = node('wing', T, s * 0.3, 1.08, -0.36); this.wings.push(root);
        const P = (x, y, z) => new V3(s * x * W, y * W, z * W);
        const wrist = P(0.85, 0.5, -0.3), t1 = wrist.add(P(0.95, 0.3, -0.25)), t2 = wrist.add(P(0.8, -0.4, -0.45)), t3 = wrist.add(P(0.3, -0.85, -0.5)), att = P(0.05, -0.55, -0.05);
        const o = V3.Zero();
        add(tube(root, [o, P(0.4, 0.35, -0.1), wrist], 0.07 * W, boneMat, { pow: 0.4, c0: BONE_BASE, c1: BONE_BASE, len: 1 }), boneMat);
        for (const tp of [t1, t2, t3]) add(tube(root, [wrist, V3.Lerp(wrist, tp, 0.5).add(new V3(0, 0.05, 0)), tp], 0.035 * W, boneMat, { pow: 0.8, c0: BONE_BASE, c1: BONE_TIP, len: W }), boneMat);
        const claw = tube(root, [wrist, wrist.add(P(0.02, 0.15, 0.08))], 0.03 * W, clawMat, { tess: 8 }); add(claw, clawMat);
        const pull = (a, b) => V3.Lerp(V3.Lerp(a, b, 0.5), wrist, 0.28);
        const poly = [wrist, t1, pull(t1, t2), t2, pull(t2, t3), t3, pull(t3, att), att, o];
        const positions = [], indices = [], uvs = [];
        for (const p of poly) { positions.push(p.x, p.y, p.z); uvs.push(p.x / W, p.y / W); }
        for (let i = 1; i < poly.length - 1; i++) indices.push(0, i, i + 1);
        if (s < 0) for (let i = 0; i < indices.length; i += 3) { const tmp = indices[i + 1]; indices[i + 1] = indices[i + 2]; indices[i + 2] = tmp; }
        const vd = new B.VertexData(); vd.positions = positions; vd.indices = indices; vd.uvs = uvs;
        const normals = []; B.VertexData.ComputeNormals(positions, indices, normals); vd.normals = normals;
        const mem = new B.Mesh('membrane', scene); vd.applyToMesh(mem); mem.parent = root;
        const c = this.pal.back.scale(1.6), cb = this.pal.base;
        mem.setVerticesData(B.VertexBuffer.ColorKind, poly.flatMap((p, i) => { const k = i === 0 || i === 8 ? 0 : 1; const cc = k ? c : cb; return [cc.r, cc.g, cc.b, 1]; }));
        add(mem, membraneMat);
      }
    }
  }

  tailPath(t) {
    const n = this.tailN, seg = this.tailSeg, pts = [];
    for (let i = 0; i < n; i++) {
      const k = i / (n - 1);
      pts.push(new V3(Math.sin(t * 3 - i * 0.45 + this.phase * 0.5) * 0.35 * k * k, 0.12 - i * seg * 0.42 + k * k * 0.75 + Math.sin(t * 2 - i * 0.3) * 0.04 * k, -0.24 - i * seg));
    }
    return pts;
  }
  /** Teile am selben Gelenk mit gleichem Material zu einem Mesh zusammenfassen (weniger Zeichenaufrufe). */
  merge(list, skip = new Set()) {
    const groups = new Map(), keep = [];
    for (const m of list) {
      const par = m.parent;
      if (skip.has(m) || m.getChildMeshes().length || !par || par instanceof B.AbstractMesh) { keep.push(m); continue; }
      const key = par.uniqueId + '|' + m.material.uniqueId;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(m);
    }
    for (const g of groups.values()) {
      if (g.length < 2 || !g.every((m) => m.isVerticesDataPresent(B.VertexBuffer.UVKind))) { keep.push(...g); continue; }
      const anyCol = g.some((m) => m.isVerticesDataPresent(B.VertexBuffer.ColorKind));
      let vd = null;
      for (const m of g) {
        if (anyCol && !m.isVerticesDataPresent(B.VertexBuffer.ColorKind)) m.setVerticesData(B.VertexBuffer.ColorKind, new Float32Array(m.getTotalVertices() * 4).fill(1));
        const q = m.rotationQuaternion || B.Quaternion.FromEulerVector(m.rotation);
        const d = B.VertexData.ExtractFromMesh(m, true, true);
        d.transform(B.Matrix.Compose(m.scaling, q, m.position));
        if (vd) vd.merge(d, true); else vd = d;
      }
      const nm = new B.Mesh('part', scene);
      vd.applyToMesh(nm); nm.parent = g[0].parent;
      const mat = g[0].material;
      for (const m of g) disposeMesh(m);
      this.add(nm, mat, keep);
    }
    return keep;
  }
  setSize(s) { this.size = s; }
  get radius() { return 0.6 * this.size; }
  attack() { this.attackT = 0.32; this.attackSide = -this.attackSide; const e = this.ev || 0; this.ev = (e & 0xc0) | ((e + 1) & 63); }
  roar(d = 1.3) { this.roarT = d; this.roarD = d; this.ev = ((this.ev || 0) + 64) & 0xff; }
  hit() { this.hitT = 0.3; }

  /** speed: Laufgeschwindigkeit in m/s (0 = steht). */
  animate(dt, speed) {
    this.t += dt;
    const s = this.size * (1 + this.pop) * this.shrink;
    this.pop = Math.max(0, this.pop - dt * 1.2);
    this.body.scaling.setAll(s);
    const run = clamp(speed / 6, 0, 1);
    this.phase += dt * (speed / (2.6 * this.size)) * Math.PI * 2 + dt * (1 - run) * 0;
    const ph = this.phase, t = this.t;
    const breath = Math.sin(t * 2.2);

    // Beine
    this.legs.forEach((L, i) => {
      const p = ph + i * Math.PI, sw = Math.sin(p);
      L.hip.rotation.x = sw * 0.75 * run - 0.05;
      L.knee.rotation.x = (0.15 + Math.max(0, Math.cos(p)) * 1.15) * run + 0.08;
      L.ankle.rotation.x = -L.hip.rotation.x - L.knee.rotation.x + 0.1 * run;
    });
    this.hips.position.y = 0.96 - 0.03 * run - Math.abs(Math.cos(ph)) * 0.07 * run + breath * 0.008;
    this.torso.rotation.x = 0.35 + 0.08 * run + Math.sin(ph * 2) * 0.03 * run;
    this.torso.rotation.y = Math.sin(ph) * 0.12 * run;
    this.torso.rotation.z = Math.sin(ph) * 0.05 * run;
    this.torso.scaling.set(1 + breath * 0.012, 1 + breath * 0.015, 1 + breath * 0.012);

    // Arme
    this.shoulders.forEach((sh, i) => {
      const side = i === 0 ? -1 : 1;
      sh.rotation.x = -0.38 - Math.sin(ph + i * Math.PI) * 0.6 * run + breath * 0.03;
      sh.rotation.z = side * (0.18 + 0.05 * run);
      this.elbows[i].rotation.x = -0.45 - 0.35 * run;
    });
    // Kopf & Kiefer
    this.head.rotation.x = -0.28 - this.torso.rotation.x * 0.3 + 0.1 + Math.sin(ph * 2) * 0.04 * run;
    this.head.rotation.y = -this.torso.rotation.y * 0.8;
    this.jaw.rotation.x = 0.08 + 0.04 * Math.sin(t * 3.1);

    // Angriff: Ausholen, Schlag, Ausfallschritt
    let lunge = 0;
    if (this.attackT > 0) {
      this.attackT = Math.max(0, this.attackT - dt);
      const u = 1 - this.attackT / 0.32, i = this.attackSide > 0 ? 1 : 0;
      const a = u < 0.35 ? -2.6 * (u / 0.35) : lerp(-2.6, -0.9, smooth(0.35, 1, u));
      this.shoulders[i].rotation.x = a;
      this.shoulders[i].rotation.z = (i ? 1 : -1) * (0.3 - u * 0.5);
      this.elbows[i].rotation.x = u < 0.35 ? -1.4 : lerp(-1.4, -0.2, smooth(0.35, 0.6, u));
      this.torso.rotation.y += (i ? -1 : 1) * Math.sin(u * Math.PI) * 0.45;
      this.jaw.rotation.x = 0.5 * Math.sin(u * Math.PI);
      lunge = Math.sin(u * Math.PI) * 0.35;
    }
    // Brüllen: Kopf hoch, Maul weit auf, Arme raus
    if (this.roarT > 0) {
      this.roarT = Math.max(0, this.roarT - dt);
      const e = clamp(Math.min(this.roarT * 3, (this.roarD - this.roarT) * 5), 0, 1);
      this.jaw.rotation.x = lerp(this.jaw.rotation.x, 0.75 + Math.sin(t * 40) * 0.04, e);
      this.head.rotation.x -= 0.45 * e;
      this.torso.rotation.x -= 0.2 * e;
      this.shoulders.forEach((sh, i) => { sh.rotation.z = (i ? 1 : -1) * lerp(0.2, 1.1, e); sh.rotation.x = lerp(sh.rotation.x, -0.9, e); this.elbows[i].rotation.x = lerp(this.elbows[i].rotation.x, -1.3, e); });
    }
    // Treffer: Zurückzucken
    let recoil = 0;
    if (this.hitT > 0) { this.hitT = Math.max(0, this.hitT - dt); recoil = Math.sin(this.hitT / 0.3 * Math.PI) * 0.25; this.torso.rotation.x -= recoil; }
    this.body.position.z = lunge - recoil * 0.6;
    // Schwanz & Flügel
    if (this.tailMesh) {
      const path = this.tailPath(t);
      B.MeshBuilder.CreateTube('tail', { path, radiusFunction: this.tailR, instance: this.tailMesh });
      for (const d of this.tailDeco) d.m.position.set(path[d.i].x, path[d.i].y + d.up, path[d.i].z);
    }
    this.wings.forEach((w, i) => {
      const side = i === 0 ? -1 : 1, flap = Math.sin(t * (4 + run * 3)) * (0.18 + run * 0.25) + (this.roarT > 0 ? 0.5 : 0);
      w.rotation.z = side * (-0.15 + flap); w.rotation.y = side * (0.35 - run * 0.2);
    });
    // Umfallen
    if (this.fall > 0) {
      this.body.rotation.z = smooth(0, 1, this.fall) * 1.45;
      this.body.position.y = -smooth(0, 1, this.fall) * 0.35 * s;
    }
  }
  setFlash(on, color = new C3(1, 0.1, 0.05)) {
    for (const m of [...this.meshes, ...this.geneMeshes]) { m.renderOverlay = on; if (on) { m.overlayColor = color; m.overlayAlpha = 0.45; } }
  }
  dispose() {
    for (const m of [...this.meshes, ...this.geneMeshes]) disposeMesh(m);
    this.root.dispose();
  }
}

// =====================================================================
// Partikel
// =====================================================================
function burst(pos, c1, c2, count = 40, speed = 6, size = 0.3, gravity = -9, life = 0.8) {
  const ps = new B.ParticleSystem('burst', count, scene);
  ps.particleTexture = SPARK; ps.emitter = pos.clone();
  ps.minEmitBox = ps.maxEmitBox = V3.Zero();
  ps.createSphereEmitter(0.3 * size / 0.3);
  ps.color1 = c1; ps.color2 = c2; ps.colorDead = new B.Color4(c2.r * 0.3, c2.g * 0.3, c2.b * 0.3, 0);
  ps.minSize = size * 0.5; ps.maxSize = size * 1.4; ps.minLifeTime = life * 0.5; ps.maxLifeTime = life;
  ps.minEmitPower = speed * 0.4; ps.maxEmitPower = speed; ps.gravity = new V3(0, gravity, 0);
  ps.blendMode = B.ParticleSystem.BLENDMODE_ADD; ps.manualEmitCount = count; ps.targetStopDuration = 0.2; ps.disposeOnStop = true;
  ps.start();
}
const embers = new B.ParticleSystem('embers', Q === 'high' ? 1400 : Q === 'medium' ? 700 : 250, scene);
embers.particleTexture = SPARK;
const emberAnchor = new B.TransformNode('emberAnchor', scene);
embers.emitter = emberAnchor;
embers.minEmitBox = new V3(-45, -9, -20); embers.maxEmitBox = new V3(45, -6, 80);
embers.color1 = new B.Color4(1, 0.55, 0.15, 1); embers.color2 = new B.Color4(1, 0.25, 0.05, 1); embers.colorDead = new B.Color4(0.3, 0.05, 0, 0);
embers.minSize = 0.05; embers.maxSize = 0.16; embers.minLifeTime = 3; embers.maxLifeTime = 6;
embers.emitRate = embers.getCapacity() / 4.5;
embers.direction1 = new V3(-0.4, 1, -0.2); embers.direction2 = new V3(0.4, 1.6, 0.4);
embers.minEmitPower = 1.2; embers.maxEmitPower = 3; embers.gravity = new V3(0.5, 0.6, 0);
embers.blendMode = B.ParticleSystem.BLENDMODE_ADD; embers.start();

const dust = new B.ParticleSystem('dust', 300, scene);
dust.particleTexture = SPARK;
const dustAnchor = new B.TransformNode('dustAnchor', scene); dust.emitter = dustAnchor;
dust.minEmitBox = new V3(-0.6, 0, -0.4); dust.maxEmitBox = new V3(0.6, 0.1, 0.3);
dust.color1 = new B.Color4(0.55, 0.42, 0.33, 0.45); dust.color2 = new B.Color4(0.4, 0.3, 0.24, 0.3); dust.colorDead = new B.Color4(0.3, 0.22, 0.18, 0);
dust.minSize = 0.4; dust.maxSize = 1.2; dust.minLifeTime = 0.6; dust.maxLifeTime = 1.3;
dust.direction1 = new V3(-1, 0.4, -2); dust.direction2 = new V3(1, 1, -0.5); dust.minEmitPower = 0.5; dust.maxEmitPower = 1.5;
dust.gravity = new V3(0, 0.3, 0); dust.blendMode = B.ParticleSystem.BLENDMODE_STANDARD; dust.emitRate = 0; dust.start();

function fire(pos, scale = 1) {
  const ps = new B.ParticleSystem('fire', 260, scene);
  ps.particleTexture = SPARK; ps.emitter = pos;
  ps.minEmitBox = new V3(-0.35, 0, -0.35).scale(scale); ps.maxEmitBox = new V3(0.35, 0.1, 0.35).scale(scale);
  ps.color1 = new B.Color4(1, 0.6, 0.15, 1); ps.color2 = new B.Color4(1, 0.3, 0.05, 1); ps.colorDead = new B.Color4(0.2, 0.02, 0, 0);
  ps.minSize = 0.3 * scale; ps.maxSize = 0.9 * scale; ps.minLifeTime = 0.3; ps.maxLifeTime = 0.8;
  ps.emitRate = 160; ps.direction1 = new V3(-0.2, 2.5, -0.2); ps.direction2 = new V3(0.2, 4, 0.2);
  ps.minEmitPower = 0.6; ps.maxEmitPower = 1.2; ps.gravity = new V3(0, 2, 0); ps.blendMode = B.ParticleSystem.BLENDMODE_ADD;
  ps.start(); return ps;
}

// =====================================================================
// Ton (synthetisch, WebAudio)
// =====================================================================
let AC = null, master = null, noiseBuf = null;
function initAudio() {
  if (AC) { AC.resume(); return; }
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    master = AC.createGain(); master.gain.value = save.muted ? 0 : 0.7; master.connect(AC.destination);
    noiseBuf = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate);
    const d = noiseBuf.getChannelData(0); let last = 0;
    for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
    // Lava-Grollen
    const n = AC.createBufferSource(); n.buffer = noiseBuf; n.loop = true;
    const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 160;
    const g = AC.createGain(); g.gain.value = 0.22; n.connect(f).connect(g).connect(master); n.start();
  } catch { AC = null; }
}
function env(g, t0, a, peak, dcy) { g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(peak, t0 + a); g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + dcy); }
function noise(t0, dur, freq, q, peak, type = 'lowpass') {
  const s = AC.createBufferSource(); s.buffer = noiseBuf;
  const f = AC.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = AC.createGain(); env(g, t0, 0.01, peak, dur);
  s.connect(f).connect(g).connect(master); s.start(t0, Math.random()); s.stop(t0 + dur + 0.1);
  return f;
}
function tone(t0, f0, f1, dur, peak, type = 'sine') {
  const o = AC.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
  const g = AC.createGain(); env(g, t0, 0.008, peak, dur); o.connect(g).connect(master); o.start(t0); o.stop(t0 + dur + 0.05);
}
// Trommel-Rhythmus: ruhiger beim Laufen, schneller im Boss-Kampf
let nextBeat = 0, beatIdx = 0;
function musicTick() {
  if (!AC || save.muted) return;
  const bpm = state === 'fight' ? 150 : state === 'run' ? 116 : state === 'arena' ? 90 : 0;
  if (!bpm) { nextBeat = 0; return; }
  const step = 60 / bpm / 2;
  if (nextBeat < AC.currentTime) nextBeat = AC.currentTime + 0.05;
  while (nextBeat < AC.currentTime + 0.2) {
    const i = beatIdx % 16, t = nextBeat;
    if (i === 0 || i === 6 || i === 8 || i === 11) tone(t, 70, 38, 0.32, 0.32);
    if (i === 4 || i === 12) { noise(t, 0.16, 900, 0.8, 0.13, 'bandpass'); tone(t, 180, 110, 0.12, 0.08, 'triangle'); }
    if (i % 2 === 1) noise(t, 0.04, 6000, 0.5, 0.025, 'highpass');
    if (i === 14 || i === 15) tone(t, i === 14 ? 140 : 105, 70, 0.22, 0.14);
    if (state === 'fight' && i % 4 === 2) tone(t, 55, 52, 0.2, 0.12, 'sawtooth');
    nextBeat += step; beatIdx++;
  }
}
const buzz = (ms) => { try { if (isTouch && navigator.vibrate) navigator.vibrate(ms); } catch {} };
const sfx = {
  step(size) { if (!AC) return; const t = AC.currentTime; tone(t, 90 / Math.sqrt(size), 40, 0.18, 0.25 * Math.min(1.5, size)); noise(t, 0.12, 300, 1, 0.15); },
  orb() { if (!AC) return; const t = AC.currentTime; tone(t, 700 + Math.random() * 200, 1500, 0.15, 0.12, 'triangle'); },
  good() { if (!AC) return; const t = AC.currentTime; [523, 659, 784, 1046].forEach((f, i) => tone(t + i * 0.06, f, f * 1.01, 0.3, 0.12, 'triangle')); },
  bad() { if (!AC) return; const t = AC.currentTime; tone(t, 220, 80, 0.45, 0.2, 'sawtooth'); noise(t, 0.3, 500, 2, 0.2); },
  hit() { buzz(40); if (!AC) return; const t = AC.currentTime; tone(t, 120, 35, 0.3, 0.5); noise(t, 0.25, 1400, 0.8, 0.45); },
  chomp() { buzz(20); if (!AC) return; const t = AC.currentTime; noise(t, 0.08, 900, 2, 0.4, 'bandpass'); noise(t + 0.09, 0.1, 600, 2, 0.4, 'bandpass'); tone(t, 140, 60, 0.2, 0.3); },
  roar(size = 1) {
    if (!AC) return; const t = AC.currentTime, base = 110 / Math.sqrt(size);
    const o = AC.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(base * 0.8, t); o.frequency.linearRampToValueAtTime(base * 1.3, t + 0.3); o.frequency.linearRampToValueAtTime(base * 0.6, t + 1.3);
    const lfo = AC.createOscillator(); lfo.frequency.value = 23; const lg = AC.createGain(); lg.gain.value = base * 0.25; lfo.connect(lg).connect(o.frequency);
    const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(300, t); f.frequency.linearRampToValueAtTime(1400, t + 0.3); f.frequency.linearRampToValueAtTime(250, t + 1.3); f.Q.value = 4;
    const g = AC.createGain(); env(g, t, 0.08, 0.35, 1.3);
    o.connect(f).connect(g).connect(master); o.start(t); lfo.start(t); o.stop(t + 1.5); lfo.stop(t + 1.5);
    const nf = noise(t, 1.3, 700, 1.5, 0.3, 'bandpass'); nf.frequency.linearRampToValueAtTime(300, t + 1.3);
  },
  win() { if (!AC) return; const t = AC.currentTime; [392, 523, 659, 784, 1046].forEach((f, i) => tone(t + i * 0.12, f, f, 0.5, 0.15, 'triangle')); },
};

// =====================================================================
// Umgebung: Canyon, Lava, Felssäulen (einmal), Strecke + Arena (pro Level)
// =====================================================================
const WORLD_LEN = 720;
function buildWorld() {
  // Canyon-Gelände
  const cw = 360, sub = Q === 'low' ? 90 : 160;
  const canyon = B.MeshBuilder.CreateGround('canyon', { width: cw, height: WORLD_LEN + 400, subdivisionsX: sub, subdivisionsY: Math.round(sub * 2.5), updatable: true }, scene);
  canyon.position.z = WORLD_LEN / 2;
  const pos = canyon.getVerticesData(B.VertexBuffer.PositionKind);
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], z = pos[i + 2] + WORLD_LEN / 2, d = Math.abs(x);
    const wob = (fbm3(z / 60, 0.5, x > 0 ? 3 : 7, 3) - 0.5) * 24;
    const e = d - 40 - wob;
    const n = fbm3(x / 22, z / 22, 1.7, 4);
    let h = -16;
    if (e > 0) h = -16 + Math.min(e, 10) * 3.4 + Math.max(0, e - 10) * 0.8 + n * 26 + Math.pow(fbm3(x / 70, z / 70, 4, 3), 2) * 70;
    pos[i + 1] = h;
  }
  canyon.updateVerticesData(B.VertexBuffer.PositionKind, pos);
  const nrm = []; B.VertexData.ComputeNormals(pos, canyon.getIndices(), nrm); canyon.updateVerticesData(B.VertexBuffer.NormalKind, nrm);
  canyon.material = canyonMat; canyon.receiveShadows = true; canyon.isPickable = false; canyon.freezeWorldMatrix();

  // Lava-See
  const lava = B.MeshBuilder.CreateGround('lava', { width: 220, height: WORLD_LEN + 400, subdivisions: 2 }, scene);
  lava.position.set(0, -9, WORLD_LEN / 2); lava.material = lavaMat; lava.isPickable = false;
  lavaMat.albedoTexture.uScale = lavaMat.emissiveTexture.uScale = 220 / 16; lavaMat.albedoTexture.vScale = lavaMat.emissiveTexture.vScale = (WORLD_LEN + 400) / 16;

  // Felssäulen in der Lava
  const spire = B.MeshBuilder.CreateCylinder('spire', { height: 1, diameterTop: 0.35, diameterBottom: 1, tessellation: 14, subdivisions: 10 }, scene);
  organic(spire, null, { amp: 0.13, freq: 3 });
  spire.material = spireMat; spire.isVisible = false;
  const r = (i) => hash3(i, 99, 5);
  for (let i = 0; i < 70; i++) {
    const inst = spire.createInstance('sp' + i);
    const side = i % 2 ? 1 : -1, h = 10 + r(i) * 26, w = 3 + r(i + 7) * 6;
    inst.position.set(side * (17 + r(i + 3) * 22), -9 + h / 2 - 2, -60 + r(i + 11) * (WORLD_LEN + 120));
    inst.scaling.set(w, h, w * (0.7 + r(i + 5) * 0.6)); inst.rotation.y = r(i + 9) * 6; inst.freezeWorldMatrix();
  }
  addCaster(spire);
}

let levelMeshes = [];
const keepLevel = (m) => { levelMeshes.push(m); return m; };
let arena = null;
const ROCK_TEMPLATES = [];
function rockTemplates() {
  if (ROCK_TEMPLATES.length) return ROCK_TEMPLATES;
  for (let k = 0; k < 4; k++) {
    const m = B.MeshBuilder.CreateIcoSphere('rock' + k, { radius: 1, subdivisions: Q === 'low' ? 2 : 3 }, scene);
    m.scaling.set(1, 0.7, 1);
    organic(m, null, { amp: 0.35, freq: 1.4, seed: k * 13 });
    m.bakeCurrentTransformIntoVertices();
    m.material = stoneMat; m.isVisible = false; m.receiveShadows = true; addCaster(m);
    ROCK_TEMPLATES.push(m);
  }
  return ROCK_TEMPLATES;
}

function buildLevelGeometry(L) {
  for (const m of levelMeshes) m.dispose();
  levelMeshes = [];
  const len = L + 6;
  // Damm-Oberfläche
  const top = keepLevel(B.MeshBuilder.CreateGround('track', { width: TRACK_HALF * 2 + 1.4, height: len + 40, subdivisionsX: 8, subdivisionsY: 60 }, scene));
  top.position.set(0, 0, (len - 40) / 2);
  top.material = trackMat; top.receiveShadows = true; top.isPickable = false;
  for (const t of [trackMat.albedoTexture, trackMat.bumpTexture, trackMat.metallicTexture]) { t.uScale = (TRACK_HALF * 2 + 1.4) / 5; t.vScale = (len + 40) / 5; }
  // Seitenwände des Damms
  for (const s of [-1, 1]) {
    const w = keepLevel(B.MeshBuilder.CreateBox('wall', { width: 1.6, height: 16, depth: len + 40 }, scene));
    w.position.set(s * (TRACK_HALF + 0.9), -8.05, (len - 40) / 2);
    w.material = wallMat; w.receiveShadows = true;
  }
  wallMat.albedoTexture.uScale = wallMat.bumpTexture.uScale = wallMat.metallicTexture.uScale = 30;
  wallMat.albedoTexture.vScale = wallMat.bumpTexture.vScale = wallMat.metallicTexture.vScale = 2.5;
  // Felsbrocken an den Rändern
  const tpl = rockTemplates();
  let i = 0;
  for (let z = -40; z < len; z += 1.3) {
    for (const s of [-1, 1]) {
      const h = (k) => hash3(i, k, 77);
      const inst = keepLevel(tpl[i % 4].createInstance('r'));
      const sc = 0.55 + h(1) * 0.9;
      inst.position.set(s * (TRACK_HALF + 0.55 + h(2) * 0.7), -0.25 + h(3) * 0.2, z + h(4));
      inst.scaling.set(sc * (0.8 + h(5) * 0.5), sc * (0.6 + h(6) * 0.5), sc);
      inst.rotation.y = h(7) * 6.3; inst.freezeWorldMatrix(); i++;
    }
  }
  buildArena(L);
}

function buildArena(L) {
  if (arena) { arena.lights.forEach((l) => l.dispose()); arena.fires.forEach((f) => f.dispose()); arena.meshes.forEach((m) => m.dispose()); arena.floorMat.dispose(false, true); }
  const c = L + 20, R = 17;
  const meshes = [], fires = [], lights = [];
  const floor = B.MeshBuilder.CreateDisc('arenaFloor', { radius: R, tessellation: 72 }, scene);
  floor.rotation.x = Math.PI / 2; floor.position.set(0, 0.02, c);
  const fm = rockPBR('arenaMat', 'dry_riverbed_rock', 5, 5, new C3(0.78, 0.66, 0.58));
  floor.material = fm; floor.receiveShadows = true; meshes.push(floor);
  const base = B.MeshBuilder.CreateCylinder('arenaBase', { diameterTop: R * 2, diameterBottom: R * 2.3, height: 16, tessellation: 72, subdivisions: 6 }, scene);
  base.position.set(0, -8.02, c); organic(base, null, { amp: 0.3, freq: 0.6 });
  base.material = wallMat; base.receiveShadows = true; meshes.push(base);
  // Ring aus Steinplatten
  const ring = B.MeshBuilder.CreateTorus('ring', { diameter: R * 2 - 0.6, thickness: 0.8, tessellation: 96 }, scene);
  ring.position.set(0, 0.1, c); ring.scaling.y = 0.4; ring.material = stoneMat; ring.receiveShadows = true; meshes.push(ring);
  // Säulen mit Feuerschalen
  for (let k = 0; k < 8; k++) {
    const a = (k + 0.5) / 8 * Math.PI * 2;
    if (Math.abs(Math.sin(a)) < 0.2 && Math.cos(a) < 0) continue;
    const x = Math.sin(a) * (R - 1.5), z = c - Math.cos(a) * (R - 1.5);
    const p = B.MeshBuilder.CreateCylinder('pillar', { height: 8, diameterTop: 1.1, diameterBottom: 1.6, tessellation: 18, subdivisions: 8 }, scene);
    organic(p, null, { amp: 0.12, freq: 2, seed: k });
    p.position.set(x, 4, z); p.material = stoneMat; p.receiveShadows = true; addCaster(p); meshes.push(p);
    const bowl = B.MeshBuilder.CreateCylinder('bowl', { height: 0.6, diameterTop: 2, diameterBottom: 0.9, tessellation: 20 }, scene);
    bowl.position.set(x, 8.3, z); bowl.material = ironMat; meshes.push(bowl);
    fires.push(fire(new V3(x, 8.6, z), 1.4));
  }
  for (const s of [-1, 1]) {
    const l = new B.PointLight('fireLight', new V3(s * 11, 9, c), scene);
    l.diffuse = new C3(1, 0.5, 0.15); l.intensity = 0; l.range = 40; lights.push(l);
  }
  arena = { c, R, meshes, fires, lights, floorMat: fm };
}

// =====================================================================
// Strecken-Objekte (werden erst kurz vorher gebaut)
// =====================================================================
const orbMat = pbr('orb', new C3(0.1, 0.5, 0.2), 0.1, 0, { emissiveColor: new C3(0.25, 1, 0.45), emissiveIntensity: 2.4, alpha: 0.92 });
orbMat.clearCoat.isEnabled = true;
const orbTpl = B.MeshBuilder.CreateSphere('orb', { diameter: 0.55, segments: 16 }, scene);
orbTpl.material = orbMat; orbTpl.isVisible = false;
const helixTpl = (() => {
  const pts1 = [], pts2 = [];
  for (let i = 0; i <= 24; i++) { const a = i / 24 * Math.PI * 3, y = (i / 24 - 0.5) * 1.1; pts1.push(new V3(Math.cos(a) * 0.42, y, Math.sin(a) * 0.42)); pts2.push(new V3(-Math.cos(a) * 0.42, y, -Math.sin(a) * 0.42)); }
  const a = B.MeshBuilder.CreateTube('h1', { path: pts1, radius: 0.035, tessellation: 6 }, scene);
  const b = B.MeshBuilder.CreateTube('h2', { path: pts2, radius: 0.035, tessellation: 6 }, scene);
  const m = B.Mesh.MergeMeshes([a, b], true);
  m.material = pbr('helix', new C3(0.6, 1, 0.7), 0.2, 0, { emissiveColor: new C3(0.5, 1, 0.6), emissiveIntensity: 1.6 });
  m.isVisible = false; return m;
})();

function labelPlane(text, color, w = 2.4) {
  const dt = new B.DynamicTexture('lbl', { width: 256, height: 128 }, scene, true);
  const plane = B.MeshBuilder.CreatePlane('label', { width: w, height: w / 2 }, scene);
  const m = new B.StandardMaterial('lblM', scene);
  m.diffuseTexture = dt; m.emissiveTexture = dt; m.opacityTexture = dt; m.disableLighting = true; m.backFaceCulling = false; m.fogEnabled = false;
  plane.material = m; plane.billboardMode = B.Mesh.BILLBOARDMODE_ALL; plane.isPickable = false;
  const draw = (t, c) => {
    const ctx = dt.getContext(); ctx.clearRect(0, 0, 256, 128);
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.beginPath(); ctx.roundRect(28, 22, 200, 84, 26); ctx.fill();
    ctx.lineWidth = 6; ctx.strokeStyle = c; ctx.stroke();
    ctx.font = '900 62px system-ui, sans-serif';
    const fs = Math.min(62, Math.floor(62 * 180 / Math.max(1, ctx.measureText(t).width)));
    ctx.font = `900 ${fs}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = c;
    ctx.fillText(t, 128, 68); dt.update();
  };
  draw(text, color);
  return { plane, draw, dispose: () => { plane.dispose(); m.dispose(); dt.dispose(); } };
}

function gateTexture(effect, maxed) {
  const W = 512, H = 600, dt = new B.DynamicTexture('gate', { width: W, height: H }, scene, true), c = dt.getContext();
  const gene = effect.t === 'gene', good = isGood(effect);
  const rgb = gene ? '255,190,40' : good ? '40,170,255' : '255,55,40';
  const g = c.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, `rgba(${rgb},0.08)`); g.addColorStop(0.6, `rgba(${rgb},0.3)`); g.addColorStop(1, `rgba(${rgb},0.6)`);
  c.fillStyle = g; c.fillRect(0, 0, W, H);
  c.strokeStyle = `rgba(${rgb},0.18)`; c.lineWidth = 2;
  for (let y = 0; y < H; y += 14) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
  c.strokeStyle = `rgba(${rgb},0.95)`; c.lineWidth = 14; c.strokeRect(7, 7, W - 14, H - 14);
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.shadowColor = `rgba(${rgb},1)`; c.shadowBlur = 30; c.fillStyle = '#fff';
  if (gene) {
    c.font = '150px serif'; c.fillText(GENES[effect.g].icon, W / 2, 230);
    c.font = '900 78px system-ui, sans-serif'; c.fillText(GENES[effect.g].name, W / 2, 400);
    if (maxed) { c.font = '700 44px system-ui, sans-serif'; c.fillText('MAX → +12', W / 2, 480); }
  } else {
    c.font = '900 170px system-ui, sans-serif'; c.fillText(gateLabel(effect), W / 2, 300);
  }
  dt.update(); dt.hasAlpha = true;
  return dt;
}

function spawnEvent(ev) {
  const o = { meshes: [], nodes: [], extra: [] };
  const M = (m, mat, cast = true) => { m.material = mat; m.isPickable = false; m.receiveShadows = true; if (cast) addCaster(m); o.meshes.push(m); return m; };
  if (ev.type === 'gates') {
    o.panels = {};
    for (const x of [-TRACK_HALF - 0.2, 0, TRACK_HALF + 0.2]) {
      const p = B.MeshBuilder.CreateCylinder('gp', { height: 8, diameterTop: 0.8, diameterBottom: 1.1, tessellation: 14, subdivisions: 6 }, scene);
      organic(p, null, { amp: 0.06, freq: 3, seed: x }); p.position.set(x, 4, ev.z); M(p, stoneMat);
      const cap = B.MeshBuilder.CreateBox('gc', { width: 1.4, height: 0.5, depth: 1.4 }, scene); cap.position.set(x, 8.1, ev.z); M(cap, ironMat);
    }
    for (const side of ['left', 'right']) {
      const eff = ev[side], sx = side === 'left' ? -1 : 1;
      const maxed = eff.t === 'gene' && player && player.genes[eff.g] >= GENES[eff.g].max;
      const dt = gateTexture(eff, maxed);
      const mat = new B.StandardMaterial('gateM', scene);
      mat.diffuseColor = C3.Black(); mat.emissiveTexture = dt; mat.opacityTexture = dt; mat.disableLighting = true; mat.backFaceCulling = false; mat.fogEnabled = false;
      const panel = B.MeshBuilder.CreatePlane('panel', { width: TRACK_HALF - 0.5, height: 7.2 }, scene);
      panel.position.set(sx * TRACK_HALF / 2, 3.95, ev.z); panel.material = mat; panel.isPickable = false; o.meshes.push(panel);
      const beam = B.MeshBuilder.CreateBox('beam', { width: TRACK_HALF + 0.4, height: 0.45, depth: 0.7 }, scene);
      beam.position.set(sx * TRACK_HALF / 2, 7.75, ev.z); M(beam, ironMat);
      o.panels[side] = { panel, mat, dt };
      o.extra.push(dt, mat);
    }
  } else if (ev.type === 'orbs') {
    o.orbs = ev.orbs.map((p) => {
      const m = orbTpl.createInstance('o'); m.position.set(p.x, 1.1, p.z);
      const h = helixTpl.createInstance('h'); h.parent = m;
      o.meshes.push(m, h);
      return { ...p, mesh: m, taken: false };
    });
  } else if (ev.type === 'enemy') {
    const mon = ev.pre || buildEnemy(ev);
    ev.pre = null; mon.root.setEnabled(true);
    o.mon = mon; o.label = labelPlane(String(ev.power), '#fff');
    o.label.plane.position.set(ev.x, mon.size * 2.65 + 0.6, ev.z);
    o.state = 'idle'; o.labelState = '';
  } else if (ev.type === 'blade') {
    const x = ev.side * TRACK_HALF / 2;
    const spin = node('spin', null, x, 1.0, ev.z); o.nodes.push(spin); o.spin = spin;
    const log = B.MeshBuilder.CreateCylinder('log', { height: TRACK_HALF + 0.4, diameter: 1.3, tessellation: 24 }, scene);
    log.parent = spin; log.rotation.z = Math.PI / 2; M(log, ironMat);
    for (let a = 0; a < 8; a++) for (let k = 0; k < 5; k++) {
      const sp = B.MeshBuilder.CreateCylinder('bs', { diameterTop: 0, diameterBottom: 0.32, height: 0.9, tessellation: 4 }, scene);
      const ang = a / 8 * Math.PI * 2 + k * 0.4;
      sp.parent = spin; sp.position.set((k - 2) * 1.15, Math.cos(ang) * 0.95, Math.sin(ang) * 0.95); sp.rotation.x = ang;
      M(sp, bladeMat);
    }
    for (const ex of [x - ev.side * (TRACK_HALF / 2 + 0.2), x + ev.side * (TRACK_HALF / 2 + 0.2)]) {
      const post = B.MeshBuilder.CreateBox('post', { width: 0.5, height: 2.2, depth: 0.8 }, scene); post.position.set(ex, 1.1, ev.z); M(post, ironMat);
    }
  } else if (ev.type === 'hammer') {
    const frame = [];
    for (const s of [-1, 1]) { const p = B.MeshBuilder.CreateCylinder('hp', { height: 11, diameter: 0.9, tessellation: 12 }, scene); p.position.set(s * (TRACK_HALF + 0.3), 5.5, ev.z); frame.push(M(p, ironMat)); }
    const beam = B.MeshBuilder.CreateBox('hb', { width: TRACK_HALF * 2 + 1.5, height: 0.8, depth: 0.9 }, scene); beam.position.set(0, 11, ev.z); M(beam, ironMat);
    const pivot = node('pivot', null, 0, 10.6, ev.z); o.nodes.push(pivot); o.pivot = pivot;
    const arm = B.MeshBuilder.CreateCylinder('ha', { height: 8, diameter: 0.35, tessellation: 10 }, scene); arm.parent = pivot; arm.position.y = -4; M(arm, ironMat);
    const head = B.MeshBuilder.CreateCylinder('hh', { height: 3, diameter: 2.2, tessellation: 20 }, scene); head.parent = pivot; head.position.y = -8.6; head.rotation.x = Math.PI / 2;
    organic(head, null, { amp: 0.08, freq: 2 }); M(head, stoneMat);
    for (const s of [-1, 1]) { const band = B.MeshBuilder.CreateTorus('band', { diameter: 2.25, thickness: 0.25, tessellation: 24 }, scene); band.parent = head; band.position.y = s * 1.1; M(band, ironMat); }
  } else if (ev.type === 'spikes') {
    const cx = ev.lane * 4;
    const plate = B.MeshBuilder.CreateBox('plate', { width: 3.9, height: 0.12, depth: 3.2 }, scene); plate.position.set(cx, 0.06, ev.z); M(plate, ironMat, false);
    const warn = pbr('warn', new C3(0.1, 0.01, 0), 0.4, 0, { emissiveColor: new C3(1, 0.15, 0.02), emissiveIntensity: 0 });
    plate.material = warn; o.extra.push(warn); o.warn = warn;
    const spikes = node('spikes', null, cx, 0, ev.z); o.nodes.push(spikes); o.spikeNode = spikes;
    for (let i = 0; i < 6; i++) for (let j = 0; j < 5; j++) {
      const sp = B.MeshBuilder.CreateCylinder('fs', { diameterTop: 0, diameterBottom: 0.3, height: 1.4, tessellation: 6 }, scene);
      sp.parent = spikes; sp.position.set(-1.6 + i * 0.64, 0, -1.3 + j * 0.65); M(sp, bladeMat);
    }
  }
  ev.obj = o;
}
/** Gegner schon beim Level-Start bauen, damit es beim Laufen nicht ruckelt. */
function buildEnemy(ev) {
  const mon = new Monster(ev.genes, ev.skin);
  mon.setSize(sizeOf(massForPower(ev.power, ev.genes)));
  mon.root.position.set(ev.x, 0, ev.z); mon.root.rotation.y = Math.PI + (hash3(ev.z * 10, 3, 9) - 0.5) * 0.3;
  mon.animate(0, 0);
  mon.root.setEnabled(false);
  return mon;
}
function despawnEvent(ev) {
  const o = ev.obj; if (!o) return;
  for (const m of o.meshes) disposeMesh(m);
  for (const n of o.nodes) n.dispose();
  for (const x of o.extra) x.dispose();
  if (o.mon) o.mon.dispose();
  if (o.label) o.label.dispose();
  ev.obj = null;
}

// =====================================================================
// Spielzustand
// =====================================================================
let state = 'loading';
let player = null, level = null, boss = null, fight = null;
let T = 0, shake = 0, endTimer = 0, outcome = null, outcome_text = '';
const input = { tx: 0, dragging: false, lastX: 0, keys: {} };
let displayPower = 0;
const online = { ws: null, id: 0, admin: false, who: [], giftTo: '', giftMax: 500, giftDaily: 1000, sentToday: 0, racing: false, level: 1, others: new Map(), queued: false, sendT: 0, rankT: 0, board: [], showingResults: false, finished: false };
const curLevel = () => (online.racing ? online.level : save.level);

function makePlayerMonster() {
  if (player?.mon) player.mon.dispose();
  const mon = new Monster(emptyGenes(), save.skin, { seed: 42 });
  player = { mon, x: 0, z: 0, mass: START_MASS + (online.racing ? 0 : save.up.mass * 5), genes: emptyGenes(), invuln: 0, size: 1, lastStep: 0, speed: 0 };
  player.size = sizeOf(player.mass); mon.setSize(player.size);
}
const pPower = () => power(player.mass, player.genes);

function setupLevel() {
  if (level) for (const ev of level.events) { despawnEvent(ev); if (ev.pre) { ev.pre.dispose(); ev.pre = null; } }
  if (boss) { boss.mon.dispose(); boss.label?.dispose(); boss = null; }
  const lv = curLevel();
  level = makeLevel(lv); fight = null;
  applyTheme(THEMES[(lv - 1) % THEMES.length]);
  buildLevelGeometry(level.length);
  for (const ev of level.events) if (ev.type === 'enemy') ev.pre = buildEnemy(ev);
  makePlayerMonster();
  player.z = 0; player.x = 0; input.tx = 0;
  // Boss steht schon in der Arena
  const bm = new Monster(level.boss.genes, level.boss.skin, { seed: 7 });
  const bmass = massForPower(level.boss.power, level.boss.genes);
  bm.setSize(sizeOf(bmass) * 1.3);
  bm.root.position.set(0, 0, arena.c + 4); bm.root.rotation.y = Math.PI;
  boss = { mon: bm, power: level.boss.power, name: bossName(lv), label: labelPlane(String(level.boss.power), '#ff6a4a', 3.2) };
  boss.label.plane.position.set(0, bm.size * 2.7 + 1.2, arena.c + 4);
  bm.root.setEnabled(!online.racing); boss.label.plane.setEnabled(!online.racing);
  $('lvlTag').textContent = online.racing ? `🌐 Online · ${theme.name}` : `Level ${lv} · ${theme.name}`;
  updateGenesHud();
}

// =====================================================================
// Stimmungen pro Level (Licht, Himmel, Nebel, Lava)
// =====================================================================
const THEMES = [
  { name: 'Abendrot', dir: [-0.82, -0.48, 0.32], sun: [1, 0.8, 0.6], sunI: 2.9, sky: [9, 3.2, 0.012, 0.55], skySun: null, fog: [0.42, 0.24, 0.16], dens: 0.0075, hemi: [0.62, 0.66, 0.85], hemiI: 0.5, ground: [0.75, 0.3, 0.1], lava: 3.2, exp: 1.2, embers: 1 },
  { name: 'Aschesturm', dir: [-0.55, -0.4, 0.73], sun: [1, 0.55, 0.3], sunI: 1.9, sky: [20, 4, 0.03, 0.3], skySun: null, fog: [0.26, 0.17, 0.14], dens: 0.017, hemi: [0.5, 0.42, 0.4], hemiI: 0.6, ground: [0.8, 0.25, 0.06], lava: 4, exp: 1.6, embers: 2.2 },
  { name: 'Mondnacht', dir: [0.45, -0.62, 0.64], sun: [0.55, 0.65, 1], sunI: 1.1, sky: [2, 0.3, 0.003, 0.05], skySun: [0, -0.15, 1], fog: [0.07, 0.05, 0.09], dens: 0.009, hemi: [0.3, 0.35, 0.6], hemiI: 0.5, ground: [0.9, 0.3, 0.08], lava: 4.6, exp: 1.95, embers: 1.4 },
  { name: 'Glutmittag', dir: [-0.35, -0.88, 0.32], sun: [1, 0.93, 0.84], sunI: 3.3, sky: [6, 1.8, 0.006, 0.85], skySun: null, fog: [0.62, 0.44, 0.33], dens: 0.0055, hemi: [0.7, 0.75, 0.9], hemiI: 0.55, ground: [0.6, 0.3, 0.15], lava: 2.6, exp: 1.05, embers: 0.6 },
];
let theme = THEMES[0];
function applyTheme(t) {
  theme = t;
  SUN_DIR.set(...t.dir).normalize(); sun.direction.copyFrom(SUN_DIR);
  sun.diffuse.set(...t.sun); sun.intensity = t.sunI;
  [sky.turbidity, sky.rayleigh, sky.mieCoefficient, sky.luminance] = t.sky;
  sky.sunPosition = (t.skySun ? new V3(...t.skySun) : SUN_DIR.scale(-1)).scale(100);
  scene.fogColor.set(...t.fog); scene.fogDensity = t.dens;
  hemi.diffuse.set(...t.hemi); hemi.intensity = t.hemiI; hemi.groundColor.set(...t.ground);
  pipeline.imageProcessing.exposure = t.exp;
  embers.emitRate = embers.getCapacity() / 4.5 * Math.min(1, t.embers); embers.maxSize = 0.16 * Math.max(1, t.embers * 0.8);
  probe.cubeTexture.resetRefreshCounter();
}
const BOSS_A = ['Gor', 'Brak', 'Zul', 'Mor', 'Kra', 'Thar', 'Vex', 'Grom', 'Skal', 'Drau'];
const BOSS_B = ['gath', 'zor', 'mok', 'rax', 'thul', 'nox', 'grim', 'ven', 'dak'];
const bossName = (lv) => BOSS_A[Math.floor(hash3(lv, 1, 2) * BOSS_A.length)] + BOSS_B[Math.floor(hash3(lv, 3, 4) * BOSS_B.length)];

// =====================================================================
// HUD & Menü
// =====================================================================
let popupTimer = 0;
function popup(text, cls, sub = '') {
  const p = $('popup'); p.className = 'show ' + cls; p.innerHTML = text + (sub ? `<small>${sub}</small>` : '');
  popupTimer = sub.length > 30 ? 2.2 : 1.3;
}
function bump(cls) { const b = $('power'); b.className = cls; setTimeout(() => (b.className = ''), 180); }
function updateGenesHud() {
  $('genes').innerHTML = GENE_KEYS.filter((k) => player?.genes[k]).map((k) => `<div>${GENES[k].icon} ${GENES[k].name} <i>${'●'.repeat(player.genes[k])}${'○'.repeat(GENES[k].max - player.genes[k])}</i></div>`).join('');
}
function renderMenu() {
  $('mLevel').textContent = save.level; $('mCoins').textContent = save.coins;
  $('mBest').textContent = save.best || 0;
  $('skins').innerHTML = SKINS.map((s, i) => {
    const locked = save.level < s.unlock;
    return `<button data-i="${i}" class="${i === save.skin ? 'sel' : ''}" ${locked ? 'disabled' : ''}><i style="background:${locked ? '#333' : s.preview}">${locked ? '🔒' : ''}</i>${locked ? 'ab Level ' + s.unlock : s.name}</button>`;
  }).join('');
  $('shop').innerHTML = Object.entries(UPGRADES).map(([k, u]) => {
    const lv = save.up[k], max = lv >= u.max, cost = upgradeCost(k, lv);
    return `<div class="item"><div><b>${u.name}</b> <small>${u.desc} · Stufe ${lv}/${u.max}</small></div><button data-k="${k}" ${max || save.coins < cost ? 'disabled' : ''}>${max ? 'MAX' : '🪙 ' + cost}</button></div>`;
  }).join('');
  $('quality').value = Q;
}
$('skins').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  save.skin = +b.dataset.i; persist(); renderMenu();
  makePlayerMonster(); player.mon.roar(1); initAudio(); sfx.roar(1);
});
$('shop').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  const k = b.dataset.k, cost = upgradeCost(k, save.up[k]);
  if (save.coins < cost) return;
  save.coins -= cost; save.up[k]++; persist(); renderMenu();
  if (k === 'mass') { player.mass = START_MASS + save.up.mass * 5; player.size = sizeOf(player.mass); player.mon.pop = 0.25; }
  initAudio(); sfx.good();
});
const syncMute = () => { $('mute').textContent = save.muted ? '🔇' : '🔊'; if (master) master.gain.value = save.muted ? 0 : 0.7; };
$('mute').addEventListener('click', () => { save.muted = !save.muted; persist(); initAudio(); syncMute(); });
syncMute();
$('quality').addEventListener('change', () => { save.quality = $('quality').value; persist(); location.reload(); });
$('play').addEventListener('click', () => { initAudio(); startRun(); });
$('resNext').addEventListener('click', () => {
  $('result').hidden = true;
  if (online.showingResults) { online.showingResults = false; queueOnline(); return; }
  setupLevel(); startRun();
});
$('resMenu').addEventListener('click', () => {
  $('result').hidden = true;
  if (online.showingResults) { online.showingResults = false; online.racing = false; clearOthers(); }
  setupLevel(); toMenu();
});

function toMenu() {
  state = 'menu'; renderMenu();
  $('menu').hidden = false; $('hud').hidden = true;
}
function startRun() {
  $('menu').hidden = true; $('hud').hidden = false; $('fight').hidden = true; $('tapHint').hidden = true;
  state = 'run'; outcome = null; popup('LOS!', 'good', 'Wachse und verwandle dich!');
  player.mon.roar(0.9); sfx.roar(player.size);
}

// =====================================================================
// Eingabe
// =====================================================================
canvas.addEventListener('pointerdown', (e) => {
  input.dragging = true; input.lastX = e.clientX; input.startX = e.clientX;
  try { canvas.setPointerCapture(e.pointerId); } catch {}
  if (state === 'fight') playerAttack();
});
canvas.addEventListener('pointermove', (e) => {
  if (input.dragging && state === 'fight' && Math.abs(e.clientX - input.startX) > 40) { dodge(Math.sign(e.clientX - input.startX)); input.startX = e.clientX; return; }
  if (!input.dragging || state !== 'run') return;
  input.tx = clamp(input.tx + (e.clientX - input.lastX) / Math.min(innerWidth, 900) * 22, -TRACK_HALF + 0.5, TRACK_HALF - 0.5);
  input.lastX = e.clientX;
});
const endDrag = () => { input.dragging = false; };
canvas.addEventListener('pointerup', endDrag); canvas.addEventListener('pointercancel', endDrag);
const typing = () => document.activeElement?.tagName === 'INPUT';
addEventListener('keydown', (e) => {
  if (typing()) return;
  input.keys[e.code] = true;
  if ((e.code === 'Space' || e.code === 'Enter') && state === 'fight' && !e.repeat) { playerAttack(); e.preventDefault(); }
  if (state === 'fight' && !e.repeat) {
    if (e.code === 'KeyA' || e.code === 'ArrowLeft') dodge(-1);
    if (e.code === 'KeyD' || e.code === 'ArrowRight') dodge(1);
  }
});
addEventListener('keyup', (e) => { input.keys[e.code] = false; });

// =====================================================================
// Spiel-Update
// =====================================================================
function changeMass(newMass, reason) {
  const before = pPower();
  player.mass = Math.max(0, newMass);
  const after = pPower();
  player.peak = Math.max(player.peak || 0, after);
  if (after > before) bump('up'); else if (after < before) bump('down');
  if (player.mass < 2 && state === 'run') lose(reason || 'Zu schwach!');
}

function updateRun(dt) {
  const p = player;
  const k = (input.keys.KeyA || input.keys.ArrowLeft ? -1 : 0) + (input.keys.KeyD || input.keys.ArrowRight ? 1 : 0);
  input.tx = clamp(input.tx + k * dt * 13, -TRACK_HALF + 0.5, TRACK_HALF - 0.5);
  const lim = TRACK_HALF - p.mon.radius * 0.6;
  const tx = clamp(input.tx, -lim, lim);
  const oldX = p.x;
  p.x = lerp(p.x, tx, damp(9, dt));
  const prevZ = p.z;
  p.speed = RUN_SPEED; p.z += RUN_SPEED * dt;
  p.invuln = Math.max(0, p.invuln - dt);
  p.mon.root.rotation.y = lerp(p.mon.root.rotation.y, clamp((p.x - oldX) / dt * 0.05, -0.5, 0.5), damp(8, dt));

  // Hinweise in den ersten Leveln
  if (save.level <= 2 && !p.hints) p.hints = {};
  if (p.hints) for (const ev of level.events) {
    const d = ev.z - p.z;
    if (d < 0 || d > 22 || p.hints[ev.type] || popupTimer > 0) continue;
    const msg = { gates: ['Wähle ein Tor!', 'Blau = gut · Rot = schlecht · Gold = neues Körperteil'], enemy: ['Monster voraus!', 'Grüne Zahl fressen · roter Zahl ausweichen'], orbs: ['DNA einsammeln!', 'Jede Kugel macht dich größer'], blade: ['Falle!', 'Weiche der Walze aus'], hammer: ['Pendelhammer!', 'Pass den richtigen Moment ab'], spikes: ['Bodenstacheln!', 'Achte auf das rote Blinken'] }[ev.type];
    if (msg) { p.hints[ev.type] = true; popup(msg[0], ev.type === 'gates' || ev.type === 'orbs' ? 'gene' : 'bad', msg[1]); }
  }

  // Events bauen/abbauen/prüfen
  for (const ev of level.events) {
    if (!ev.obj && !ev.done && ev.z - p.z < 120 && ev.z - p.z > -10) spawnEvent(ev);
    if (ev.obj && ev.z < p.z - 30) despawnEvent(ev);
    if (!ev.obj) continue;
    const o = ev.obj, r = p.mon.radius;
    if (ev.type === 'gates' && !ev.done && prevZ < ev.z && p.z >= ev.z) {
      ev.done = true;
      const side = p.x < 0 ? 'left' : 'right', eff = ev[side];
      const res = applyGate(eff, p.mass, p.genes);
      const geneChanged = GENE_KEYS.some((g) => res.genes[g] !== p.genes[g]);
      p.genes = res.genes; changeMass(res.mass, 'Zu schwach geworden!');
      o.passed = side; o.passT = 0;
      const good = isGood(eff);
      if (geneChanged) {
        p.mon.setGenes(p.genes); p.mon.pop = 0.35; p.mon.roar(1.1); sfx.roar(p.size); updateGenesHud();
        slowmo = 0.25; zoom = 1; p.mon.setFlash(true, new C3(1, 0.75, 0.2)); setTimeout(() => player?.mon.setFlash(false), 450);
        popup(`${GENES[eff.g].icon} ${GENES[eff.g].name}!`, 'gene', `Kraft ×${(1 + GENE_KEYS.reduce((s, g) => s + p.genes[g], 0) * 0.2).toFixed(1)}`);
        burst(new V3(p.x, p.size * 1.4, p.z + 1), new B.Color4(1, 0.8, 0.2, 1), new B.Color4(1, 0.4, 0.05, 1), 90, 9, 0.45, -4);
      } else {
        popup(gateLabel(eff), good ? 'good' : 'bad');
        if (good) { p.mon.pop = 0.2; sfx.good(); burst(new V3(p.x, p.size * 1.3, p.z + 1), new B.Color4(0.3, 0.8, 1, 1), new B.Color4(0.1, 0.4, 1, 1), 60, 7, 0.35, -4); }
        else { sfx.bad(); p.mon.hit(); burst(new V3(p.x, p.size * 1.3, p.z + 1), new B.Color4(1, 0.2, 0.1, 1), new B.Color4(0.4, 0, 0, 1), 50, 6, 0.35, -6); }
      }
    }
    if (ev.type === 'gates' && o.passed) {
      o.passT += dt / slowmo;
      for (const side of ['left', 'right']) {
        const pn = o.panels[side];
        if (side === o.passed) { pn.mat.alpha = Math.max(0, 1 - o.passT * 5); pn.panel.scaling.set(1 + o.passT * 2, 1 + o.passT, 1); }
        else pn.mat.alpha = Math.max(0, 1 - o.passT * 3);
        pn.panel.isVisible = pn.mat.alpha > 0.01;
      }
    }
    if (ev.type === 'orbs') {
      const t = T;
      for (const orb of o.orbs) {
        if (orb.taken) continue;
        orb.mesh.position.y = 1.1 + Math.sin(t * 3 + orb.z) * 0.15; orb.mesh.rotation.y = t * 2;
        if (Math.abs(orb.z - p.z) < 0.6 + r * 0.5 && Math.abs(orb.x - p.x) < 0.5 + r) {
          orb.taken = true; orb.mesh.isVisible = false; orb.mesh.getChildMeshes().forEach((m) => (m.isVisible = false));
          changeMass(p.mass + ev.value + (online.racing ? 0 : save.up.orb)); sfx.orb();
          burst(orb.mesh.position, new B.Color4(0.4, 1, 0.5, 1), new B.Color4(0.1, 0.8, 0.3, 1), 18, 3, 0.25, 0, 0.5);
        }
      }
    }
    if (ev.type === 'enemy' && o.state !== 'gone') {
      const mon = o.mon, P = pPower();
      const ls = ev.power <= P ? 'weak' : 'strong';
      if (ls !== o.labelState) { o.labelState = ls; o.label.draw(String(ev.power), ls === 'weak' ? '#5dff9c' : '#ff5a4a'); }
      const d = ev.z - p.z;
      if (o.state === 'idle') {
        mon.animate(dt, 0);
        if (d < 16 && !o.roared) { o.roared = true; mon.roar(1); }
        if (Math.abs(d) < r + mon.radius * 0.8 && Math.abs(ev.x - p.x) < r + mon.radius) {
          const res = eatResult(P, ev.power, p.mass);
          if (res.win) {
            o.state = 'eaten'; o.t = 0; p.mon.attack(); sfx.chomp(); changeMass(res.mass); slowmo = Math.min(slowmo, 0.55);
            popup(`+${Math.round(ev.power * 0.3)}`, 'good', 'Gefressen!');
            burst(mon.root.position.add(new V3(0, mon.size, 0)), new B.Color4(1, 0.6, 0.2, 1), new B.Color4(0.6, 0.1, 0.05, 1), 70, 7, 0.4, -9);
          } else {
            o.state = 'won'; mon.attack(); p.mon.hit(); sfx.hit(); shake = 0.5; p.mon.setFlash(true); setTimeout(() => player?.mon.setFlash(false), 220);
            input.tx = clamp(p.x + (p.x > ev.x ? 3 : -3), -TRACK_HALF + 0.5, TRACK_HALF - 0.5);
            popup(`−${Math.round(ev.power * 0.45)}`, 'bad', 'Zu stark!');
            burst(new V3(p.x, p.size * 1.2, p.z + 0.5), new B.Color4(1, 0.9, 0.6, 1), new B.Color4(1, 0.3, 0.1, 1), 50, 6, 0.3, -9);
            changeMass(res.mass, 'Vom Monster besiegt!');
          }
        }
      } else if (o.state === 'eaten') {
        o.t += dt; mon.shrink = Math.max(0.001, 1 - o.t * 3.2);
        mon.root.position = V3.Lerp(mon.root.position, new V3(p.x, p.size * 1.6, p.z + 0.8), damp(10, dt));
        o.label.plane.isVisible = false; mon.animate(dt, 0);
        if (mon.shrink <= 0.01) { o.state = 'gone'; mon.root.setEnabled(false); }
      } else { mon.animate(dt, 0); }
      if (o.state !== 'gone') o.label.plane.position.set(mon.root.position.x, mon.size * mon.shrink * 2.65 + 0.6, mon.root.position.z);
    }
    if (ev.type === 'blade') {
      o.spin.rotation.x += dt * 7;
      if (!ev.done && Math.abs(ev.z - p.z) < 1.1 + r * 0.3 && Math.abs(p.x - ev.side * TRACK_HALF / 2) < TRACK_HALF / 2 + r * 0.45) { ev.done = true; trap(); }
    }
    if (ev.type === 'hammer') {
      const ang = Math.sin(T * 1.7 + ev.phase) * 1.05;
      o.pivot.rotation.z = ang;
      const hx = Math.sin(ang) * 8.6, hy = 10.6 - Math.cos(ang) * 8.6;
      if (!ev.done && Math.abs(ev.z - p.z) < 1.6 + r * 0.3 && Math.abs(hx - p.x) < 1.6 + r * 0.6 && hy < 2.6 * p.size + 1.1) { ev.done = true; trap(true); }
    }
    if (ev.type === 'spikes') {
      const cyc = (T + ev.phase) % 2.6, up = smooth(1.1, 1.3, cyc) * (1 - smooth(2.3, 2.5, cyc));
      o.spikeNode.position.y = lerp(-0.8, 0.55, up);
      o.warn.emissiveIntensity = cyc > 0.6 && cyc < 1.3 ? 2.5 * (0.5 + 0.5 * Math.sin(T * 30)) : up * 1.5;
      if (!ev.done && up > 0.4 && Math.abs(ev.z - p.z) < 1.6 + r * 0.3 && Math.abs(p.x - ev.lane * 4) < 1.95 + r * 0.5) { ev.done = true; trap(); }
    }
  }

  if (p.z >= level.length && online.racing) { finishOnline(); return; }
  if (p.z >= level.length) {
    state = 'arena'; popup(boss.name.toUpperCase(), 'bad', `Boss · Kraft ${boss.power}`);
    boss.mon.roar(1.6); sfx.roar(boss.mon.size);
    for (const l of arena.lights) l.intensity = 60;
  }
}

function trap(big = false) {
  const p = player;
  if (p.invuln > 0) return;
  p.invuln = 0.8; p.mon.hit(); sfx.hit(); shake = big ? 0.8 : 0.5;
  p.mon.setFlash(true); setTimeout(() => player?.mon.setFlash(false), 220);
  burst(new V3(p.x, p.size * 1.1, p.z + 0.5), new B.Color4(1, 0.85, 0.5, 1), new B.Color4(1, 0.3, 0.05, 1), 60, 8, 0.3, -12);
  const loss = obstacleDamage(p.genes, online.racing ? 0 : save.up.armor);
  popup(`−${Math.round(loss * 100)} %`, 'bad', 'Autsch!');
  changeMass(p.mass * (1 - loss), 'Von einer Falle erwischt!');
}

function updateArena(dt) {
  const p = player, b = boss.mon;
  const gap = (p.size + b.size) * 1.45 + 1;
  const pz = arena.c + 4 - gap;
  p.speed = Math.min(RUN_SPEED, Math.max(0, (pz - p.z) * 3));
  p.z = Math.min(pz, p.z + p.speed * dt);
  p.x = lerp(p.x, 0, damp(3, dt));
  p.mon.root.rotation.y = lerp(p.mon.root.rotation.y, 0, damp(5, dt));
  if (pz - p.z < 0.05 && b.roarT <= 0) {
    state = 'fight';
    const P = pPower();
    fight = { hpP: P, hpB: boss.power, maxP: P, maxB: boss.power, cd: 0, auto: 0.8, bossT: 1.4, pending: [], heavyT: 3.5 + Math.random() * 2, charge: 0, dodged: false, dodgeX: 0, dodgeT: 0 };
    $('fight').hidden = false; $('tapHint').hidden = false;
    boss.label.plane.isVisible = false;
    popup('KAMPF!', 'gene', isTouch ? 'Schnell tippen!' : 'Leertaste / Klick hämmern!');
    updateFightHud();
  }
}

function playerAttack(auto = false) {
  if (state !== 'fight' || !fight) return;
  if (!auto) { if (fight.cd > 0) return; fight.cd = 0.11; }
  player.mon.attack();
  fight.pending.push({ t: 0.13, who: 'p', dmg: fight.maxP * 0.07 * (0.85 + Math.random() * 0.3) });
}
function updateFight(dt) {
  const f = fight;
  f.cd -= dt; f.auto -= dt;
  if (f.charge <= 0) { f.bossT -= dt; f.heavyT -= dt; }
  if (f.auto <= 0) { f.auto = 1.05; playerAttack(true); }
  // Schwerer Schlag: Boss holt aus, Spieler kann ausweichen
  if (f.heavyT <= 0 && f.charge <= 0) {
    f.charge = 1.0; f.dodged = false; f.heavyT = 4 + Math.random() * 2.5;
    boss.mon.roar(1.0); sfx.roar(boss.mon.size * 1.3);
    boss.mon.setFlash(true, new C3(1, 0.5, 0)); setTimeout(() => boss?.mon.setFlash(false), 900);
    popup('⚠️ AUSWEICHEN!', 'bad', isTouch ? 'Nach links oder rechts wischen' : 'A / D drücken');
  }
  if (f.charge > 0) {
    f.charge -= dt;
    if (f.charge <= 0) {
      boss.mon.attack();
      if (f.dodged) { popup('AUSGEWICHEN!', 'good', 'Konter!'); f.pending.push({ t: 0.2, who: 'p', dmg: f.maxP * 0.12 }); }
      else f.pending.push({ t: 0.12, who: 'b', dmg: f.maxB * 0.24, heavy: true });
    }
  }
  f.dodgeT -= dt;
  if (f.dodgeT <= 0) f.dodgeX = 0;
  player.x = lerp(player.x, f.dodgeX, damp(10, dt));
  if (f.bossT <= 0 && f.charge <= 0) { f.bossT = 0.95 + Math.random() * 0.35; boss.mon.attack(); f.pending.push({ t: 0.16, who: 'b', dmg: f.maxB * 0.09 * (0.85 + Math.random() * 0.3) }); }
  const mid = new V3(0, 0, (player.z + boss.mon.root.position.z) / 2);
  for (const h of f.pending) {
    h.t -= dt; if (h.t > 0) continue; h.done = true;
    if (h.who === 'p') {
      f.hpB -= h.dmg; boss.mon.hit(); sfx.hit();
      burst(mid.add(new V3(0, boss.mon.size * 1.4, 0.4)), new B.Color4(1, 0.9, 0.5, 1), new B.Color4(1, 0.35, 0.05, 1), 30, 7, 0.3, -9, 0.5);
    } else {
      f.hpP -= h.dmg; player.mon.hit(); sfx.hit(); shake = h.heavy ? 0.9 : 0.35;
      if (h.heavy) { popup('VOLLTREFFER!', 'bad'); player.mon.setFlash(true); setTimeout(() => player?.mon.setFlash(false), 250); }
      burst(mid.add(new V3(0, player.size * 1.4, -0.4)), new B.Color4(1, 0.6, 0.4, 1), new B.Color4(0.8, 0.1, 0.05, 1), 30, 7, 0.3, -9, 0.5);
    }
  }
  f.pending = f.pending.filter((h) => !h.done);
  updateFightHud();
  if (f.hpB <= 0 || f.hpP <= 0) {
    const won = f.hpB <= 0;
    state = 'end'; endTimer = 0; outcome = won ? 'win' : 'lose';
    $('tapHint').hidden = true;
    (won ? player.mon : boss.mon).roar(1.8);
    sfx.roar(won ? player.size : boss.mon.size);
    if (won) setTimeout(() => sfx.win(), 500);
  }
}
function dodge(dir) {
  const f = fight;
  if (state !== 'fight' || !f || f.dodgeT > 0) return;
  f.dodgeX = dir * (1.6 + player.size * 0.8); f.dodgeT = 0.7;
  if (f.charge > 0) f.dodged = true;
}
function updateFightHud() {
  const f = fight;
  $('hpP').style.width = `${clamp(f.hpP / f.maxP, 0, 1) * 100}%`; $('hpB').style.width = `${clamp(f.hpB / f.maxB, 0, 1) * 100}%`;
  $('hpPn').textContent = Math.max(0, Math.round(f.hpP)); $('hpBn').textContent = Math.max(0, Math.round(f.hpB));
}

function lose(text) {
  state = 'end'; outcome = 'dead'; endTimer = 0; outcome_text = text;
  player.mon.fall = 0.001;
  sfx.bad();
  if (online.racing) { net({ t: 'state', ...myState() }); net({ t: 'dead' }); popup('AUSGESCHIEDEN', 'bad', 'Warte auf das Ergebnis …'); }
}

function updateEnd(dt) {
  endTimer += dt;
  const loser = outcome === 'win' ? boss.mon : outcome === 'lose' ? player.mon : outcome === 'dead' ? player.mon : null;
  if (loser) loser.fall = Math.min(1, loser.fall + dt * 1.4);
  if (online.racing) return; // Ergebnis kommt vom Server
  if (endTimer > 2.6 && $('result').hidden) {
    const peak = Math.max(player.peak || 0, fight?.maxP || 0);
    if (peak > (save.best || 0)) save.best = peak;
    persist();
    $('fight').hidden = true;
    const P = pPower();
    if (outcome === 'win') {
      const coins = coinsFor(save.level, P);
      save.coins += coins; save.level++;
      const unlocked = SKINS.find((s) => s.unlock === save.level);
      persist();
      $('resTitle').textContent = '🏆 SIEG!';
      $('resText').innerHTML = `${boss.name} besiegt!<br>Deine Kraft ${P} gegen ${boss.power}<br>+${coins} 🪙 Münzen${unlocked ? `<br><b>🔓 Neues Monster: ${unlocked.name}</b>` : ''}`;
      $('resNext').textContent = `Weiter zu Level ${save.level}`;
    } else {
      const consolation = Math.round(coinsFor(save.level, P) * 0.25);
      save.coins += consolation; persist();
      $('resTitle').textContent = outcome === 'dead' ? '💀 ' + outcome_text : '💀 NIEDERLAGE';
      $('resText').innerHTML = outcome === 'dead' ? 'Weiche Fallen und zu starken Monstern aus.' : `${boss.name} war zu stark: ${P} gegen ${boss.power}<br>Tipp: mehr Gene sammeln und schneller tippen!`;
      $('resText').innerHTML += `<br>+${consolation} 🪙 Trost-Münzen · im Labor aufrüsten!`;
      $('resNext').textContent = 'Nochmal versuchen';
    }
    $('result').hidden = false;
  }
}

// =====================================================================
// Online-Rennen
// =====================================================================
const net = (m) => { if (online.ws && online.ws.readyState === 1) online.ws.send(JSON.stringify(m)); };
const myState = () => ({ z: +player.z.toFixed(2), x: +player.x.toFixed(2), m: +player.mass.toFixed(2), g: GENE_KEYS.map((k) => player.genes[k]), a: player.mon.ev || 0 });
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
let lobbyTimer = null, lobbyEnd = 0;

$('mpName').value = (() => { try { return localStorage.getItem('mm_name') || ''; } catch { return ''; } })();
const syncPw = () => ($('mpPwRow').hidden = $('mpName').value.trim().toLowerCase() !== ADMIN_NAME);
$('mpName').addEventListener('input', syncPw); syncPw();
$('online').addEventListener('click', () => {
  const name = $('mpName').value.trim();
  if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) { $('mpErr').textContent = 'Name: 3–16 Zeichen, nur Buchstaben, Zahlen, _'; return; }
  try { localStorage.setItem('mm_name', name); } catch {}
  $('mpErr').textContent = ''; initAudio();
  showLobby('Verbinde …', []);
  if (online.ws && online.ws.readyState === 1) queueOnline();
  else connectOnline(name);
});
$('lobbyCancel').addEventListener('click', () => { net({ t: 'leave' }); online.queued = false; hideLobby(); toMenu(); });

function connectOnline(name) {
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/monster-ws`);
  online.ws = ws;
  ws.onopen = () => ws.send(JSON.stringify({ t: 'join', name, password: $('mpPw').value, skin: save.skin, level: save.level }));
  online.name = name;
  ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } onNet(m); };
  ws.onclose = () => {
    if (online.ws !== ws) return;
    online.ws = null; setSocial(false);
    if (online.racing || online.queued) {
      online.racing = false; online.queued = false; clearOthers(); hideLobby();
      $('result').hidden = true; setupLevel(); toMenu();
      $('mpErr').textContent = 'Verbindung zum Server verloren.';
    } else if (!$('lobby').hidden) { hideLobby(); $('mpErr').textContent = 'Server nicht erreichbar.'; }
  };
}
function queueOnline() {
  online.queued = true;
  showLobby('Suche Gegner …', []);
  net({ t: 'queue', skin: save.skin, level: save.level });
}
function showLobby(info, list) {
  $('menu').hidden = true; $('lobby').hidden = false;
  $('lobbyInfo').textContent = info;
  renderLobbyList(list);
  renderBoard();
}
function hideLobby() { $('lobby').hidden = true; clearInterval(lobbyTimer); lobbyTimer = null; }
function renderLobbyList(list) {
  const rows = list.map((p) => `<div class="${p.id === online.id ? 'me' : ''}"><i style="background:${SKINS[p.skin]?.preview || '#888'}"></i><b>${esc(p.name)}</b><small>Level ${p.level}</small></div>`);
  for (let i = list.length; i < 6; i++) rows.push('<div class="empty"><i style="background:#333"></i><b>frei</b></div>');
  $('lobbyList').innerHTML = rows.join('');
}
function renderBoard() {
  const medal = ['gold', 'silver', 'bronze'];
  $('boardList').innerHTML = online.board.length ? online.board.slice(0, 5).map((r, i) => `<div><span class="${medal[i] || ''}">${i + 1}.</span><b>${esc(r.display)}</b><small>${r.wins} 🏆 · ${r.best_power} 💪</small></div>`).join('') : '<div class="empty"><b>Noch keine Rennen</b></div>';
}

function onNet(m) {
  switch (m.t) {
    case 'error': hideLobby(); toMenu(); $('mpErr').textContent = m.text; online.ws?.close(); online.ws = null; setSocial(false); break;
    case 'welcome':
      online.id = m.id; online.board = m.board || []; online.admin = !!m.admin;
      online.giftMax = m.giftMax; online.giftDaily = m.giftDaily; online.sentToday = m.sentToday || 0;
      setSocial(true); queueOnline();
      if (online.admin) chatLine('sys', '', '👑 Admin: /kick · /ban · /unban · /bans · /say · /coins Name Anzahl');
      break;
    case 'chat': chatLine(m.sys ? 'sys' : m.admin ? 'admin' : '', m.sys ? '' : m.from, m.text); break;
    case 'announce': announce(m.text); break;
    case 'who': online.who = m.players; $('onlineCount').textContent = m.players.length; renderPeople(); break;
    case 'kicked': {
      const ws = online.ws; online.ws = null; ws?.close(); setSocial(false);
      online.racing = false; online.queued = false; online.showingResults = false; clearOthers(); hideLobby();
      $('result').hidden = true; setupLevel(); toMenu(); $('mpErr').textContent = m.text;
      break;
    }
    case 'gift_in':
      save.coins += m.amount; persist(); renderMenu();
      chatLine('gift', '', `🎁 ${m.from} hat dir ${m.amount} Münzen geschenkt${m.offline ? ' (während du offline warst)' : ''}!`);
      popup(`🎁 +${m.amount}`, 'gene', `Münzen von ${esc(m.from)}`); sfx.good();
      break;
    case 'gift_ok':
      if (!m.free) { save.coins = Math.max(0, save.coins - m.amount); persist(); renderMenu(); }
      online.sentToday = m.sentToday ?? online.sentToday;
      chatLine('gift', '', `🎁 Du hast ${m.to} ${m.amount} Münzen geschenkt${m.offline ? ' (kommt beim nächsten Login an)' : ''}.`);
      $('giftForm').hidden = true; online.giftTo = ''; renderPeople();
      break;
    case 'gift_fail': chatLine('sys', '', '🎁 ' + m.text); $('giftInfo').textContent = m.text; break;
    case 'lobby': {
      if (!online.queued) break;
      renderLobbyList(m.players);
      clearInterval(lobbyTimer); lobbyTimer = null;
      if (m.startIn == null) $('lobbyInfo').textContent = `Warte auf Gegner … (${m.players.length}/${m.size})`;
      else {
        lobbyEnd = performance.now() + m.startIn;
        const upd = () => { $('lobbyInfo').textContent = `Start in ${Math.max(0, Math.ceil((lobbyEnd - performance.now()) / 1000))} s · ${m.players.length}/${m.size} Spieler`; };
        upd(); lobbyTimer = setInterval(upd, 250);
      }
      break;
    }
    case 'start': startOnline(m); break;
    case 'snap': for (const r of m.p) applySnap(r); break;
    case 'player_leave': { const o = online.others.get(m.id); if (o) { o.left = true; o.mon.root.setEnabled(false); o.label.plane.setEnabled(false); } break; }
    case 'finished': if (m.id !== online.id) popup(`🏁 ${esc(m.name)}`, 'gene', `ist im Ziel · Kraft ${m.power}`); { const o = online.others.get(m.id); if (o) o.done = 1; } break;
    case 'out': if (m.id !== online.id) popup(`💀 ${esc(m.name)}`, 'bad', 'ist ausgeschieden'); { const o = online.others.get(m.id); if (o) o.done = 2; } break;
    case 'results': showOnlineResults(m); break;
    case 'stats': break;
  }
}

function setSocial(on) {
  $('social').hidden = !on; document.body.classList.toggle('online', on);
  if (!on) { $('people').hidden = true; $('chatRow').hidden = true; $('social').classList.remove('open'); }
  $('adminBox').hidden = !online.admin;
}
function chatLine(cls, from, text) {
  const d = document.createElement('div');
  d.className = cls;
  d.innerHTML = from ? `<b>${online.who.find((w) => w.name === from)?.admin || cls === 'admin' ? '👑 ' : ''}${esc(from)}:</b> ${esc(text)}` : esc(text);
  $('chatLog').append(d);
  while ($('chatLog').children.length > 30) $('chatLog').firstChild.remove();
}
let announceTimer = null;
function announce(text) {
  $('announce').textContent = '📢 ' + text; $('announce').hidden = false;
  chatLine('sys', '', '📢 ' + text);
  clearTimeout(announceTimer); announceTimer = setTimeout(() => ($('announce').hidden = true), 6000);
}
function openChat(on = $('chatRow').hidden) {
  $('chatRow').hidden = !on; $('social').classList.toggle('open', on);
  if (on) $('chatInput').focus(); else $('chatInput').blur();
}
$('chatBtn').addEventListener('click', () => openChat());
$('chatRow').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('chatInput').value.trim();
  if (text) {
    const g = /^\/(gift|schenken)\s+(\S+)\s+(\d+)/.exec(text);
    if (g) sendGift(g[2], +g[3]);
    else net({ t: 'chat', text });
  }
  $('chatInput').value = ''; openChat(false);
});
addEventListener('keydown', (e) => {
  if (!online.ws || $('social').hidden) return;
  if (e.code === 'Enter' && !typing()) { openChat(true); e.preventDefault(); }
  else if (e.code === 'Escape' && document.activeElement === $('chatInput')) openChat(false);
});
$('peopleBtn').addEventListener('click', () => { $('people').hidden = !$('people').hidden; renderPeople(); });
$('peopleClose').addEventListener('click', () => ($('people').hidden = true));
function renderPeople() {
  if ($('people').hidden) return;
  $('peopleList').innerHTML = online.who.map((w) => {
    const me = w.name.toLowerCase() === (online.name || '').toLowerCase();
    const adminBtns = online.admin && !me && !w.admin ? `<button class="ghost" data-act="kick" data-name="${esc(w.name)}" title="Kicken">👢</button><button class="ghost" data-act="ban" data-name="${esc(w.name)}" title="Bannen">⛔</button>` : '';
    return `<div class="${me ? 'me' : ''}"><b>${w.admin ? '👑 ' : ''}${esc(w.name)}</b>${w.racing ? '<small>🏃</small>' : ''}${me ? '<small>du</small>' : `<button data-act="gift" data-name="${esc(w.name)}" title="Münzen schenken">🎁</button>${adminBtns}`}</div>`;
  }).join('');
  const left = Math.max(0, online.giftDaily - online.sentToday);
  $('giftInfo').textContent = online.admin ? '👑 Als Admin verschenkst du Münzen ohne Limit (sie kosten dich nichts).' : `Du hast ${save.coins} 🪙 · heute noch ${left} verschenkbar (max. ${online.giftMax} pro Geschenk)`;
}
$('peopleList').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const name = b.dataset.name;
  if (b.dataset.act === 'gift') { online.giftTo = name; $('giftTo').textContent = `An ${name}:`; $('giftForm').hidden = false; $('giftAmount').max = online.admin ? 100000 : online.giftMax; $('giftAmount').focus(); }
  else if (b.dataset.act === 'kick' && confirm(`${name} kicken?`)) net({ t: 'kick', name });
  else if (b.dataset.act === 'ban' && confirm(`${name} bannen?`)) net({ t: 'ban', name });
});
$('giftForm').addEventListener('submit', (e) => { e.preventDefault(); sendGift(online.giftTo, Math.floor(+$('giftAmount').value)); });
function sendGift(to, amount) {
  if (!online.admin && amount > save.coins) { $('giftInfo').textContent = `Du hast nur ${save.coins} Münzen.`; chatLine('sys', '', `🎁 Du hast nur ${save.coins} Münzen.`); return; }
  net({ t: 'gift', to, amount });
}
$('adminBox').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const name = $('adminName').value.trim();
  if (b.dataset.cmd === 'unban' && name) net({ t: 'chat', text: `/unban ${name}` });
  if (b.dataset.cmd === 'bans') net({ t: 'chat', text: '/bans' });
  if (b.dataset.cmd === 'say' && $('adminSay').value.trim()) { net({ t: 'chat', text: `/say ${$('adminSay').value.trim()}` }); $('adminSay').value = ''; }
});

function clearOthers() {
  for (const o of online.others.values()) { o.mon.dispose(); o.label.dispose(); }
  online.others.clear();
  $('ranking').hidden = true;
}

function startOnline(m) {
  online.queued = false; online.racing = true; online.level = m.level; online.finished = false;
  hideLobby(); $('result').hidden = true;
  clearOthers();
  setupLevel();
  for (const p of m.players) {
    if (p.id === online.id) continue;
    const mon = new Monster(emptyGenes(), p.skin, { seed: p.id * 3 });
    mon.setSize(sizeOf(START_MASS));
    const label = labelPlane(p.name, '#9fd8ff', 3.4);
    online.others.set(p.id, { id: p.id, name: p.name, mon, label, z: 0, x: 0, tz: 0, tx: 0, mass: START_MASS, genes: emptyGenes(), gkey: '000000', ev: 0, done: 0, speed: 0, labelText: '' });
  }
  $('menu').hidden = true; $('hud').hidden = false; $('fight').hidden = true; $('tapHint').hidden = true; $('ranking').hidden = false;
  state = 'ready'; outcome = null;
  const steps = Math.round(m.in / 1000);
  for (let i = 0; i < steps; i++) setTimeout(() => { if (state === 'ready') { popup(String(steps - i), 'gene', 'Online-Rennen'); sfx.orb(); } }, i * 1000);
  setTimeout(() => { if (state === 'ready' && online.racing) startRun(); }, m.in);
}

function applySnap(r) {
  const [id, z, x, mass, g, ev, done] = r;
  if (id === online.id) return;
  const o = online.others.get(id); if (!o || o.left) return;
  o.tz = z; o.tx = x; o.mass = mass; o.done = done;
  const key = g.join('');
  if (key !== o.gkey) {
    const grew = g.some((v, i) => v > (+o.gkey[i] || 0));
    o.gkey = key; GENE_KEYS.forEach((k, i) => (o.genes[k] = g[i]));
    o.mon.setGenes(o.genes); if (grew) o.mon.pop = 0.3;
  }
  if (ev !== o.ev) {
    if ((ev & 63) !== (o.ev & 63)) o.mon.attack();
    if ((ev >> 6) !== (o.ev >> 6)) o.mon.roar(1);
    o.ev = ev;
  }
  if (done === 2 && !o.mon.fall) o.mon.fall = 0.001;
}

function updateOnline(dt, rdt) {
  online.sendT -= rdt;
  if (online.sendT <= 0 && (state === 'run' || state === 'finish')) { online.sendT = 0.1; net({ t: 'state', ...myState() }); }
  for (const o of online.others.values()) {
    if (o.left) continue;
    const pz = o.z;
    o.z = lerp(o.z, o.tz, damp(8, dt)); o.x = lerp(o.x, o.tx, damp(8, dt));
    o.speed = lerp(o.speed, Math.max(0, (o.z - pz) / Math.max(dt, 1e-3)), damp(6, dt));
    o.mon.setSize(lerp(o.mon.size, sizeOf(o.mass), damp(4, dt)));
    o.mon.root.position.set(o.x, 0, o.z);
    if (o.mon.fall) o.mon.fall = Math.min(1, o.mon.fall + dt * 1.4);
    o.mon.animate(dt, o.done ? 0 : o.speed);
    const pw = power(o.mass, o.genes), text = `${o.name} · ${pw}`;
    if (text !== o.labelText) { o.labelText = text; o.label.draw(text, o.done === 2 ? '#888' : '#9fd8ff'); }
    o.label.plane.position.set(o.x, o.mon.size * 2.7 + 0.7, o.z);
  }
  online.rankT -= rdt;
  if (online.rankT <= 0) {
    online.rankT = 0.3;
    const rows = [{ name: $('mpName').value.trim() || 'Du', z: player.z, pw: pPower(), me: true, out: outcome === 'dead', fin: online.finished },
      ...[...online.others.values()].filter((o) => !o.left).map((o) => ({ name: o.name, z: o.z, pw: power(o.mass, o.genes), out: o.done === 2, fin: o.done === 1 }))];
    rows.sort((a, b) => (b.out ? -1 : 0) - (a.out ? -1 : 0) || b.pw - a.pw);
    $('ranking').innerHTML = rows.map((r, i) => `<div class="${r.me ? 'me' : ''} ${r.out ? 'out' : ''}"><span>${i + 1}.</span><b>${r.fin ? '🏁 ' : ''}${esc(r.name)}</b><span>${r.pw}</span></div>`).join('');
  }
}

function finishOnline() {
  const p = player;
  state = 'finish'; online.finished = true;
  net({ t: 'state', ...myState() }); net({ t: 'finish' });
  p.mon.roar(1.6); sfx.roar(p.size); sfx.win();
  popup('🏁 IM ZIEL!', 'gene', `Kraft ${pPower()} · warte auf die anderen …`);
  for (const l of arena.lights) l.intensity = 60;
}
function updateFinish(dt) {
  const p = player, tz = arena.c - 2;
  p.speed = Math.min(RUN_SPEED, Math.max(0, (tz - p.z) * 2));
  p.z = Math.min(tz, p.z + p.speed * dt);
  p.x = lerp(p.x, clamp(p.x, -5, 5), damp(3, dt));
}

function showOnlineResults(m) {
  if (state !== 'end') state = 'results';
  online.racing = false; online.showingResults = true; online.board = m.board || online.board;
  const mine = m.results.find((r) => r.id === online.id);
  if (mine) { save.coins += mine.coins; if (mine.power > (save.best || 0)) save.best = mine.power; persist(); }
  const medal = ['🥇', '🥈', '🥉'];
  $('resTitle').textContent = mine?.place === 1 ? '🏆 DU GEWINNST!' : mine ? `Platz ${mine.place}` : 'Ergebnis';
  $('resText').innerHTML = `<div class="plist">${m.results.map((r) => `<div class="${r.id === online.id ? 'me' : ''}"><span>${medal[r.place - 1] || r.place + '.'}</span><b>${esc(r.name)}</b><small>${r.finished ? r.power + ' 💪' : 'ausgeschieden'}</small></div>`).join('')}</div>${mine ? `<p>+${mine.coins} 🪙 Münzen</p>` : ''}`;
  $('resNext').textContent = '🌐 Nächstes Rennen';
  $('result').hidden = false;
  if (mine?.place === 1) { player.mon.roar(1.8); sfx.win(); }
}

// =====================================================================
// Kamera & Hauptschleife
// =====================================================================
const camPos = new V3(0, 6, -12), camLook = new V3(0, 1, 0);
function updateCamera(dt) {
  const p = player, s = p.size;
  let pos, look;
  if (state === 'menu' || state === 'loading') {
    const a = T * 0.18 + 0.6, d = 4.2 + s * 2.6;
    pos = new V3(p.x + Math.sin(a) * d, 1.2 + s * 1.3, p.z + Math.cos(a) * d);
    look = new V3(p.x, s * 1.35, p.z);
  } else if (state === 'finish' || state === 'results') {
    const a = T * 0.25 + 2.4, d = 6 + s * 3;
    pos = new V3(p.x + Math.sin(a) * d, 2 + s * 1.8, p.z + Math.cos(a) * d);
    look = new V3(p.x, s * 1.3, p.z);
  } else if (state === 'run' || state === 'ready' || outcome === 'dead') {
    const zk = 1 - smooth(0, 1, zoom) * 0.25;
    pos = new V3(p.x * 0.5 + zoom * 1.5, (3.6 + s * 3.0) * zk, p.z - (6.5 + s * 3.4) * zk);
    look = new V3(p.x * 0.75, s * 1.0, p.z + 9);
  } else {
    const bz = boss.mon.root.position.z, mid = new V3(0, 0, (p.z + bz) / 2);
    const big = Math.max(s, boss.mon.size);
    const a = -1.05 + Math.sin(T * 0.15) * 0.25, d = 7 + big * 3.4;
    pos = mid.add(new V3(Math.sin(a) * d, 1.5 + big * 1.6, -Math.cos(a) * d * 0.75));
    look = mid.add(new V3(0, big * 1.4, 0));
  }
  camPos.copyFrom(V3.Lerp(camPos, pos, damp(state === 'run' || outcome === 'dead' ? 6 : 2.5, dt)));
  camLook.copyFrom(V3.Lerp(camLook, look, damp(state === 'run' ? 8 : 3, dt)));
  shake = Math.max(0, shake - dt * 1.6);
  const sh = shake * shake * 0.6;
  camera.position.set(camPos.x + (Math.random() - 0.5) * sh, camPos.y + (Math.random() - 0.5) * sh, camPos.z);
  camera.setTarget(camLook);
}

let hwScale = engine.getHardwareScalingLevel(), perfT = 0;
const maxScale = Math.max(1.5, hwScale * 2);
let slowmo = 1, zoom = 0, paused = false;
function setPaused(on) {
  if (on && (!['run', 'arena', 'fight'].includes(state) || online.racing)) return;
  paused = on; $('pause').hidden = !on; $('pauseBtn').textContent = on ? '▶' : '⏸';
  if (AC) on ? AC.suspend() : AC.resume();
}
$('pauseBtn').addEventListener('click', () => setPaused(!paused));
$('pause').addEventListener('click', () => setPaused(false));
document.addEventListener('visibilitychange', () => { if (document.hidden) setPaused(true); });
addEventListener('keydown', (e) => { if (!typing() && (e.code === 'Escape' || e.code === 'KeyP')) setPaused(!paused); });
function frame() {
  if (paused) { scene.render(); return; }
  const rdt = Math.min(0.05, engine.getDeltaTime() / 1000);
  slowmo = Math.min(1, slowmo + rdt * 1.4);
  zoom = Math.max(0, zoom - rdt * 0.9);
  const dt = rdt * slowmo;
  T += dt;
  const portrait = engine.getRenderHeight() > engine.getRenderWidth() * 1.05;
  camera.fovMode = portrait ? B.Camera.FOVMODE_HORIZONTAL_FIXED : B.Camera.FOVMODE_VERTICAL_FIXED;
  camera.fov = portrait ? 1.3 : 0.95;
  // Läuft es zu langsam, wird die Auflösung schrittweise gesenkt
  if (state === 'run' || state === 'fight') {
    perfT += dt;
    if (perfT > 3) {
      perfT = 0;
      if (engine.getFps() < 28 && hwScale < maxScale) { hwScale = Math.min(maxScale, hwScale + 0.25); engine.setHardwareScalingLevel(hwScale); }
    }
  }
  if (player) {
    if (state === 'run') updateRun(dt);
    else if (state === 'arena') updateArena(dt);
    else if (state === 'fight') updateFight(dt);
    else if (state === 'end') updateEnd(dt);
    else if (state === 'finish') updateFinish(dt);
    else player.speed = 0;
    if (online.racing) updateOnline(dt, rdt);

    const p = player;
    if (state === 'end' && outcome === 'dead') p.speed = 0;
    p.size = lerp(p.size, sizeOf(p.mass), damp(4, dt));
    p.mon.setSize(p.size);
    p.mon.root.position.set(p.x, 0, p.z);
    const ph0 = p.mon.phase;
    p.mon.animate(dt, p.speed);
    if (p.speed > 1 && Math.floor(p.mon.phase / Math.PI) !== Math.floor(ph0 / Math.PI)) sfx.step(p.size);
    if (boss && (state !== 'run' || p.z > level.length - 80)) boss.mon.animate(dt, 0);
    dustAnchor.position.set(p.x, 0.05, p.z);
    dust.emitRate = p.speed > 1 ? 18 + p.size * 10 : 0;
    dust.minSize = 0.3 * p.size; dust.maxSize = 0.9 * p.size;
    emberAnchor.position.set(0, 0, p.z);
    // Schatten folgen dem Spieler
    const target = new V3(p.x, 0, p.z + 6), ext = 16 + p.size * 4;
    sun.position = target.subtract(SUN_DIR.scale(60));
    sun.orthoLeft = sun.orthoBottom = -ext; sun.orthoRight = sun.orthoTop = ext;
    // HUD
    const P = pPower();
    displayPower = lerp(displayPower, P, damp(10, dt));
    $('power').textContent = Math.round(displayPower);
    $('progressFill').style.width = `${clamp(p.z / level.length, 0, 1) * 100}%`;
    updateCamera(dt);
  }
  if (arena) for (const l of arena.lights) if (l.intensity > 0) l.intensity = 55 + Math.sin(T * 13) * 6 + Math.sin(T * 7.3) * 5;
  lavaMat.emissiveTexture.uOffset = T * 0.004; lavaMat.albedoTexture.uOffset = T * 0.004;
  lavaMat.emissiveIntensity = theme.lava + Math.sin(T * 0.8) * 0.4;
  musicTick();
  if (popupTimer > 0) { popupTimer -= dt; if (popupTimer <= 0) $('popup').className = ''; }
  scene.render();
}

if (location.search.includes('debug')) window.mm = {
  get state() { return state; }, get player() { return player; }, get level() { return level; }, get boss() { return boss; }, get fight() { return fight; },
  setGenes(g) { player.genes = { ...player.genes, ...g }; player.mon.setGenes(player.genes); updateGenesHud(); },
  setMass(m) { player.mass = m; player.size = sizeOf(m); }, jump(z) { player.z = z; }, attack: () => playerAttack(),
  T: (t) => (T = t), scene, setup: () => setupLevel(), steer: (x) => { input.tx = x; player.x = x; }, newMonster: (g) => new Monster(g, 0),
};

// =====================================================================
// Start
// =====================================================================
buildWorld();
setupLevel();
renderMenu();
state = 'menu';
$('play').disabled = true;
engine.runRenderLoop(frame);
scene.whenReadyAsync().catch(() => {}).then(() => { $('play').disabled = false; $('play').textContent = 'Spielen'; });
setTimeout(() => { $('play').disabled = false; $('play').textContent = 'Spielen'; }, 12000);
