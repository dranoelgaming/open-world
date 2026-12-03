// Fahrrad-Simulator – Client (Babylon.js). Logik/Physik: /shared/fahrrad.js
import {
  BIKES, BIKE_ORDER, UPGRADES, WORLD, CITY_HALF, streetPos, newRider, stepRider, autoGear, cadenceOf, maxSteer, leanAngle,
  buildWorld, collideBuildings, makeJob, jobReward, raceReward, fmtTime, rng, fbm,
} from '/shared/fahrrad.js';
import { setupAdmin } from '/admin.js';
import { createRocket, createRainbow, confetti, holdButtons, fireworks } from '/adminFx.js';

const B = window.BABYLON;
const V3 = B.Vector3, Q4 = B.Quaternion, C3 = B.Color3, M4 = B.Matrix;
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const isTouch = matchMedia('(pointer: coarse)').matches;
if (isTouch) document.body.classList.add('touch');
const WATER = -2.2;

// =====================================================================
// Spielstand
// =====================================================================
const DEFAULT = { money: 50, owned: ['stadt'], bike: 'stadt', colors: {}, up: { legs: 0, lungs: 0, basket: 0 }, km: 0, jobs: 0, bestRace: 0 };
let save;
try { save = { ...DEFAULT, ...JSON.parse(localStorage.getItem('fs_save') || '{}') }; } catch { save = { ...DEFAULT }; }
save.up = { ...DEFAULT.up, ...save.up };
const persist = () => { try { localStorage.setItem('fs_save', JSON.stringify(save)); } catch {} };
const setting = (k, d) => { try { return localStorage.getItem('fs_' + k) || d; } catch { return d; } };
const setSetting = (k, v) => { try { localStorage.setItem('fs_' + k, v); } catch {} };
const QUAL = setting('quality', isTouch ? 'medium' : 'high');
const HI = QUAL === 'high' || QUAL === 'ultra', ULTRA = QUAL === 'ultra';
let daytime = setting('daytime', 'noon');
let weather = setting('weather', 'clear'); // clear | cloudy | rain
let look = setting('look', 'real');        // real (Film-Look) | bunt
let shiftMode = setting('shift', 'auto');
let trafficCount = Number(setting('traffic', '16'));

// =====================================================================
// Engine & Szene
// =====================================================================
const canvas = $('c');
const engine = new B.Engine(canvas, true, { stencil: false, antialias: true, powerPreference: 'high-performance' }, true);
// Mehr Pixel: höhere Stufen rendern in voller Bildschirm-Auflösung (Ultra sogar darüber, für glattere Kanten)
engine.setHardwareScalingLevel(QUAL === 'low' ? Math.max(1, 1.4 / devicePixelRatio) : 1 / (ULTRA ? Math.min(devicePixelRatio * 1.5, 3) : Math.min(devicePixelRatio, HI ? 2 : 1.5)));
addEventListener('resize', () => engine.resize());
const scene = new B.Scene(engine);
scene.skipPointerMovePicking = true;
scene.fogMode = B.Scene.FOGMODE_EXP2;
scene.fogDensity = 0.0016;

const camera = new B.UniversalCamera('cam', new V3(0, 5, -10), scene);
camera.minZ = 0.08; camera.maxZ = 2600; camera.fov = 1.0;
camera.inputs.clear();

const sky = new B.SkyMaterial('sky', scene);
sky.backFaceCulling = false; sky.useSunPosition = true;
sky.turbidity = 6; sky.rayleigh = 2.2; sky.mieCoefficient = 0.006; sky.mieDirectionalG = 0.88; sky.luminance = 0.9;
const skybox = B.MeshBuilder.CreateBox('skybox', { size: 2400 }, scene);
skybox.material = sky; skybox.infiniteDistance = true; skybox.isPickable = false; skybox.applyFog = false;

const sun = new B.DirectionalLight('sun', new V3(-0.5, -0.6, 0.4), scene);
sun.autoUpdateExtends = false; sun.shadowMinZ = 1; sun.shadowMaxZ = 260;
sun.orthoLeft = sun.orthoBottom = -40; sun.orthoRight = sun.orthoTop = 40;
const hemi = new B.HemisphericLight('hemi', new V3(0, 1, 0), scene);
hemi.groundColor = new C3(0.42, 0.4, 0.34);

const probe = new B.ReflectionProbe('probe', 128, scene);
probe.renderList.push(skybox);
probe.refreshRate = B.RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
scene.environmentTexture = probe.cubeTexture;
scene.environmentIntensity = 0.7;

const DAY = {
  morning: { dir: [0.75, -0.38, 0.55], sun: [1, 0.86, 0.72], int: 2.5, hemi: 0.75, sky: [0.66, 0.78, 0.92], fog: [0.75, 0.8, 0.86] },
  noon: { dir: [-0.35, -0.85, 0.4], sun: [1, 0.97, 0.9], int: 3.0, hemi: 0.85, sky: [0.55, 0.72, 0.95], fog: [0.72, 0.8, 0.9] },
  evening: { dir: [-0.8, -0.34, 0.52], sun: [1, 0.74, 0.5], int: 2.8, hemi: 0.6, sky: [0.85, 0.7, 0.55], fog: [0.86, 0.74, 0.62] },
  night: { dir: [0.3, -0.7, 0.4], sun: [0.55, 0.65, 1], int: 0.45, hemi: 0.38, sky: [0.25, 0.3, 0.55], fog: [0.04, 0.05, 0.1] }, // nur Admin
};
let nightOn = false; // Admin-Schalter
const isNight = () => nightOn || daytime === 'night';
let nightHook = null; // wird später gesetzt: Lichter an Autos, Rad, Fenstern
const lampMat = new B.StandardMaterial('lampGlow', scene);
lampMat.diffuseColor = new C3(0.35, 0.36, 0.38); lampMat.specularColor = new C3(0.2, 0.2, 0.2);
function applyDaytime() {
  const d0 = isNight() ? DAY.night : DAY[daytime] || DAY.evening;
  // Wolken/Regen: Sonne schwach, Himmel und Nebel grau
  const wet = weather === 'rain' ? 1 : weather === 'cloudy' ? 0.6 : 0;
  const grey = (c, k) => c.map((x) => lerp(x, (c[0] + c[1] + c[2]) / 3 * 0.82, k));
  const d = { ...d0, int: d0.int * (1 - wet * 0.8), hemi: d0.hemi * (1 + wet * 0.25), sky: grey(d0.sky, wet), fog: grey(d0.fog, wet * 0.9) };
  sun.direction = new V3(...d.dir).normalize();
  sun.diffuse = new C3(...d.sun); sun.intensity = d.int;
  hemi.intensity = d.hemi; hemi.diffuse = new C3(...d.sky);
  scene.fogDensity = 0.0016 + wet * 0.0038;
  sky.turbidity = 6 + wet * 14; sky.rayleigh = 2.2 - wet * 1.7; sky.mieCoefficient = 0.006 + wet * 0.03;
  sky.sunPosition = isNight() ? new V3(0, -60, 500) : sun.direction.scale(-500);
  sky.luminance = isNight() ? 0.05 : 0.9 - wet * 0.5;
  lampMat.emissiveColor = isNight() ? new C3(1, 0.85, 0.45) : C3.Black();
  nightHook?.(isNight());
  sky.inclination = 0;
  scene.fogColor = new C3(...d.fog);
  scene.clearColor = new B.Color4(d.fog[0], d.fog[1], d.fog[2], 1);
  probe.refreshRate = B.RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
  probe.cubeTexture.resetRefreshCounter?.();
}
applyDaytime();

let shadowGen = null;
if (QUAL !== 'low') {
  shadowGen = new B.ShadowGenerator(ULTRA ? 4096 : HI ? 2048 : 1024, sun);
  shadowGen.usePercentageCloserFiltering = true;
  shadowGen.filteringQuality = HI ? B.ShadowGenerator.QUALITY_HIGH : B.ShadowGenerator.QUALITY_MEDIUM;
  shadowGen.bias = 0.002; shadowGen.normalBias = 0.02;
}
const caster = (m) => { if (shadowGen) shadowGen.addShadowCaster(m, false); return m; };

const pipeline = new B.DefaultRenderingPipeline('pp', true, scene, [camera]);
pipeline.samples = ULTRA ? 8 : HI ? 4 : 1;
pipeline.fxaaEnabled = !HI;
pipeline.imageProcessingEnabled = true;
pipeline.imageProcessing.toneMappingEnabled = true;
pipeline.imageProcessing.toneMappingType = B.ImageProcessingConfiguration.TONEMAPPING_ACES;
pipeline.imageProcessing.exposure = 1.05; pipeline.imageProcessing.contrast = 1.15;
pipeline.imageProcessing.vignetteEnabled = true; pipeline.imageProcessing.vignetteWeight = 1.2;
pipeline.bloomEnabled = HI; pipeline.bloomThreshold = 0.85; pipeline.bloomWeight = 0.25;
pipeline.sharpenEnabled = QUAL !== 'low'; if (pipeline.sharpenEnabled) pipeline.sharpen.edgeAmount = 0.2;
if (HI) {
  const ssao = new B.SSAO2RenderingPipeline('ssao', scene, { ssaoRatio: 0.5, blurRatio: 0.5 }, [camera]);
  ssao.radius = 1.2; ssao.totalStrength = 0.9; ssao.samples = 12; ssao.maxZ = 80; ssao.expensiveBlur = true;
}

// =====================================================================
// Texturen & Materialien
// =====================================================================
const TEXRES = HI ? '2k' : '1k'; // mehr Pixel in den Fototexturen
const ph = (n, f) => `/ext/ph/${n}/${n}_${f}_${TEXRES}.jpg`;
function tex(url, u = 1, v = u) {
  const t = new B.Texture(url, scene);
  t.uScale = u; t.vScale = v; t.anisotropicFilteringLevel = 8; t.wrapU = t.wrapV = B.Texture.WRAP_ADDRESSMODE;
  return t;
}
function pbr(name, color, rough = 0.8, metal = 0) {
  const m = new B.PBRMaterial(name, scene);
  m.albedoColor = typeof color === 'string' ? C3.FromHexString(color).toLinearSpace() : color;
  m.roughness = rough; m.metallic = metal;
  return m;
}
/** Kachelbare Leinwand-Textur. */
function canvasTex(name, w, h, draw, alpha = false) {
  const t = new B.DynamicTexture(name, { width: w, height: h }, scene, true);
  const ctx = t.getContext();
  draw(ctx, w, h);
  t.update();
  t.wrapU = t.wrapV = B.Texture.WRAP_ADDRESSMODE; t.anisotropicFilteringLevel = 8; t.hasAlpha = alpha;
  return t;
}
const R0 = rng(99);
function speckle(ctx, w, h, n, colors, size = 2) {
  for (let i = 0; i < n; i++) { ctx.fillStyle = colors[Math.floor(R0() * colors.length)]; ctx.fillRect(R0() * w, R0() * h, size * (0.5 + R0()), size * (0.5 + R0())); }
}

const asphaltTex = canvasTex('asphalt', 256, 256, (c, w, h) => {
  c.fillStyle = '#4a4b4e'; c.fillRect(0, 0, w, h);
  speckle(c, w, h, 9000, ['#3c3d40', '#56575a', '#606164', '#444548', '#35363a'], 2);
  c.globalAlpha = 0.18; c.strokeStyle = '#222'; c.lineWidth = 1.2;
  for (let i = 0; i < 5; i++) { c.beginPath(); let x = R0() * w, y = R0() * h; c.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (R0() - 0.5) * 40; y += (R0() - 0.5) * 40; c.lineTo(x, y); } c.stroke(); }
  c.globalAlpha = 1;
});
const asphaltMat = pbr('asphalt', '#ffffff', 0.92);
// Echte Foto-Texturen (Poly Haven, CC0) für Straße und Gehweg; auf „Niedrig“ die gemalten
const asphaltPhoto = QUAL !== 'low' ? tex(ph('asphalt_02', 'diff')) : null;
asphaltMat.albedoTexture = asphaltPhoto || asphaltTex;
if (asphaltPhoto) { asphaltMat.bumpTexture = tex(ph('asphalt_02', 'nor_gl')); asphaltMat.bumpTexture.level = 0.7; asphaltMat.albedoColor = new C3(0.95, 0.95, 0.95); }

// Landstraße mit Mittel- und Randlinien (u quer, v längs)
const countryTex = canvasTex('countryRoad', 256, 512, (c, w, h) => {
  c.fillStyle = '#4a4b4e'; c.fillRect(0, 0, w, h);
  speckle(c, w, h, 16000, ['#3c3d40', '#56575a', '#606164', '#444548'], 2);
  c.fillStyle = '#e8e8e2'; c.fillRect(12, 0, 7, h); c.fillRect(w - 19, 0, 7, h);
  c.fillRect(w / 2 - 4, 0, 8, h * 0.45);
});
const countryMat = pbr('countryMat', '#ffffff', 0.9);
countryMat.albedoTexture = countryTex; countryMat.zOffset = -1;

const dashTex = canvasTex('dash', 16, 128, (c, w, h) => { c.clearRect(0, 0, w, h); c.fillStyle = '#f0f0ea'; c.fillRect(0, 0, w, h * 0.5); }, true);
const markMat = pbr('mark', '#ffffff', 0.7);
markMat.albedoTexture = dashTex; markMat.useAlphaFromAlbedoTexture = true; markMat.transparencyMode = B.PBRMaterial.PBRMATERIAL_ALPHATEST; markMat.alphaCutOff = 0.5;
markMat.zOffset = -2;
const zebraTex = canvasTex('zebra', 128, 16, (c, w, h) => { c.clearRect(0, 0, w, h); c.fillStyle = '#f0f0ea'; for (let i = 0; i < 8; i++) c.fillRect(i * 16 + 3, 0, 9, h); }, true);
const zebraMat = pbr('zebra', '#ffffff', 0.7);
zebraMat.albedoTexture = zebraTex; zebraMat.useAlphaFromAlbedoTexture = true; zebraMat.transparencyMode = B.PBRMaterial.PBRMATERIAL_ALPHATEST; zebraMat.alphaCutOff = 0.5; zebraMat.zOffset = -2;

const pavingTex = canvasTex('paving', 256, 256, (c, w, h) => {
  c.fillStyle = '#a7a39b'; c.fillRect(0, 0, w, h);
  const n = 8, s = w / n;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const v = 150 + Math.floor(R0() * 30);
    c.fillStyle = `rgb(${v + 12},${v + 8},${v})`; c.fillRect(i * s + 1.5, j * s + 1.5, s - 3, s - 3);
  }
  speckle(c, w, h, 2500, ['rgba(0,0,0,0.08)', 'rgba(255,255,255,0.08)'], 2);
});
const pavingMat = pbr('paving', '#ffffff', 0.85);
if (QUAL !== 'low') {
  pavingMat.albedoTexture = tex(ph('concrete_pavers', 'diff'), 2, 2);
  pavingMat.bumpTexture = tex(ph('concrete_pavers', 'nor_gl'), 2, 2); pavingMat.bumpTexture.level = 0.8;
} else pavingMat.albedoTexture = pavingTex;

const grassMat = new B.PBRMaterial('grass', scene);
grassMat.albedoTexture = tex(ph('leafy_grass', 'diff'), 1, 1);
grassMat.bumpTexture = tex(ph('sparse_grass', 'nor_gl'), 1, 1); grassMat.bumpTexture.level = 0.6;
grassMat.metallic = 0; grassMat.roughness = 0.95; grassMat.environmentIntensity = 0.5;

// Fassade: Fenster-Raster, eine Kachel = ein Fenster (ca. 3,2 × 3,2 m)
const facadeTex = canvasTex('facade', 128, 128, (c, w, h) => {
  c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h);
  speckle(c, w, h, 900, ['rgba(0,0,0,0.05)', 'rgba(0,0,0,0.03)'], 3);
  c.fillStyle = '#e9e9e9'; c.fillRect(26, 22, 76, 82);
  const g = c.createLinearGradient(0, 26, 0, 98); g.addColorStop(0, '#5b7186'); g.addColorStop(1, '#253543');
  c.fillStyle = g; c.fillRect(31, 27, 66, 72);
  c.fillStyle = '#f3f3f3'; c.fillRect(62, 27, 4, 72); c.fillRect(31, 56, 66, 4);
  c.fillStyle = 'rgba(255,255,255,0.18)'; c.beginPath(); c.moveTo(31, 99); c.lineTo(60, 27); c.lineTo(66, 27); c.lineTo(37, 99); c.fill();
  c.fillStyle = '#cfcfcf'; c.fillRect(22, 100, 84, 6);
});
const facadeEmTex = canvasTex('facadeEm', 128, 128, (c, w, h) => {
  c.fillStyle = '#000'; c.fillRect(0, 0, w, h);
});
// Nachts: zufällig erleuchtete Fenster (eigenes Muster je Hausfarbe, 8×8 Fenster pro Kachel)
function nightWinTex(name) {
  return canvasTex('nightWin' + name, 256, 256, (c, w, h) => {
    c.fillStyle = '#000'; c.fillRect(0, 0, w, h);
    const s = w / 8, cols = ['#ffd27a', '#ffc35a', '#ffe2a8', '#9fc4ff', '#ffb86b'];
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
      if (R0() > 0.32) continue;
      c.fillStyle = cols[Math.floor(R0() * cols.length)];
      c.globalAlpha = 0.55 + R0() * 0.45;
      c.fillRect(i * s + s * 0.25, j * s + s * 0.22, s * 0.5, s * 0.55);
    }
    c.globalAlpha = 1;
  });
}
const buildingMats = new Map();
function buildingMat(color) {
  if (!buildingMats.has(color)) {
    const m = pbr('bld' + color, color, 0.85);
    m.albedoTexture = facadeTex; m.environmentIntensity = 0.55;
    const em = nightWinTex(color); em.uScale = em.vScale = 1 / 8;
    m.emissiveTexture = em; m.emissiveColor = C3.Black();
    buildingMats.set(color, m);
  }
  return buildingMats.get(color);
}
const roofMat = pbr('roof', '#9c3d28', 0.75);
roofMat.albedoTexture = canvasTex('tiles', 128, 128, (c, w, h) => {
  c.fillStyle = '#b0b0b0'; c.fillRect(0, 0, w, h);
  for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
    const v = 190 + Math.floor(R0() * 50);
    c.fillStyle = `rgb(${v},${v},${v})`; c.fillRect(i * 16 + (j % 2) * 8, j * 16, 15, 14);
  }
});
const flatRoofMat = pbr('flatRoof', '#6d6a66', 0.9);
const bark = pbr('bark', '#5a4330', 0.95);
bark.albedoTexture = tex(ph('pine_bark', 'diff'), 1, 2);
const leafA = pbr('leafA', '#3f7a2c', 0.85), leafB = pbr('leafB', '#5c8f2f', 0.85), needle = pbr('needle', '#2a5232', 0.9);
for (const m of [leafA, leafB, needle]) { m.albedoTexture = canvasTex('leafTex' + m.name, 64, 64, (c, w, h) => { c.fillStyle = '#d8d8d8'; c.fillRect(0, 0, w, h); speckle(c, w, h, 700, ['#ffffff', '#9a9a9a', '#bdbdbd', '#efefef'], 3); }); m.albedoTexture.uScale = m.albedoTexture.vScale = 3; }
const metalGrey = pbr('metalGrey', '#5f6368', 0.45, 0.7);
const black = pbr('black', '#141414', 0.6);
const rubber = pbr('rubber', '#1b1b1b', 0.9);
const chrome = pbr('chrome', '#d9dde2', 0.2, 1);
const glass = pbr('glass', '#20303d', 0.08, 0.2); glass.alpha = 0.85;

// =====================================================================
// Welt bauen
// =====================================================================
const world = buildWorld(7);
const H = world.heightAt;
const cityWide = CITY_HALF + WORLD.road / 2;

// Gelände
const SUB = QUAL === 'low' ? 200 : ULTRA ? 420 : 300;
const ground = B.MeshBuilder.CreateGround('ground', { width: WORLD.size, height: WORLD.size, subdivisions: SUB, updatable: true }, scene);
{
  const pos = ground.getVerticesData(B.VertexBuffer.PositionKind);
  const cols = new Float32Array((pos.length / 3) * 4);
  for (let i = 0, k = 0; i < pos.length; i += 3, k += 4) {
    const x = pos[i], z = pos[i + 2];
    const inCity = Math.abs(x) < cityWide + 2 && Math.abs(z) < cityWide + 2;
    const h = inCity ? -0.05 : H(x, z);
    pos[i + 1] = h;
    const e = 2;
    const ny = inCity ? 1 : 2 * e / Math.hypot(H(x - e, z) - H(x + e, z), 2 * e, H(x, z - e) - H(x, z + e));
    const steep = clamp((0.95 - ny) * 5, 0, 1), sand = clamp(1 - (h - WATER) / 1.6, 0, 1), dry = fbm(x / 90, z / 90, 3);
    let r = lerp(0.62, 0.95, dry), g = lerp(0.95, 0.92, dry), b = lerp(0.5, 0.45, dry);
    r = lerp(r, 0.85, steep); g = lerp(g, 0.68, steep); b = lerp(b, 0.5, steep);
    r = lerp(r, 1.6, sand); g = lerp(g, 1.4, sand); b = lerp(b, 1.0, sand);
    cols[k] = r; cols[k + 1] = g; cols[k + 2] = b; cols[k + 3] = 1;
  }
  ground.updateVerticesData(B.VertexBuffer.PositionKind, pos);
  ground.setVerticesData(B.VertexBuffer.ColorKind, cols);
  const normals = [];
  B.VertexData.ComputeNormals(pos, ground.getIndices(), normals);
  ground.updateVerticesData(B.VertexBuffer.NormalKind, normals);
  ground.material = grassMat; ground.receiveShadows = true; ground.isPickable = false;
  grassMat.albedoTexture.uScale = grassMat.albedoTexture.vScale = WORLD.size / 6;
  grassMat.bumpTexture.uScale = grassMat.bumpTexture.vScale = WORLD.size / 6;
}

// Wasser
const water = B.MeshBuilder.CreateGround('water', { width: WORLD.size * 1.6, height: WORLD.size * 1.6 }, scene);
water.position.y = WATER;
{
  const m = pbr('water', '#1f4d63', 0.06, 0.1);
  m.alpha = 0.9; m.environmentIntensity = 1.2;
  m.bumpTexture = canvasTex('waves', 256, 256, (c, w, h) => {
    const img = c.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const nx = Math.sin(x / w * Math.PI * 8 + Math.sin(y / h * Math.PI * 4) * 1.5) * 0.25, ny = Math.cos(y / h * Math.PI * 10 + Math.cos(x / w * Math.PI * 6)) * 0.25;
      img.data[i] = (nx * 0.5 + 0.5) * 255; img.data[i + 1] = (ny * 0.5 + 0.5) * 255; img.data[i + 2] = 255; img.data[i + 3] = 255;
    }
    c.putImageData(img, 0, 0);
  });
  m.bumpTexture.uScale = m.bumpTexture.vScale = 120; m.bumpTexture.level = 0.35;
  water.material = m;
  scene.onBeforeRenderObservable.add(() => { m.bumpTexture.uOffset += 0.00025; m.bumpTexture.vOffset += 0.00015; });
}

// Stadt: Asphaltfläche, Fahrbahnmarkierungen, Bürgersteig-Blöcke
const cityGround = B.MeshBuilder.CreateGround('city', { width: cityWide * 2 + 1, height: cityWide * 2 + 1 }, scene);
cityGround.position.y = 0.0;
cityGround.material = asphaltMat; cityGround.receiveShadows = true;
for (const t of [asphaltMat.albedoTexture, asphaltMat.bumpTexture]) if (t) t.uScale = t.vScale = (cityWide * 2) / (asphaltPhoto ? 6 : 8);
const CURB = 0.15;
{
  const slabs = [], marks = [], zebras = [];
  for (let i = 0; i < WORLD.grid - 1; i++) for (let j = 0; j < WORLD.grid - 1; j++) {
    const x0 = streetPos(i) + WORLD.road / 2, x1 = streetPos(i + 1) - WORLD.road / 2;
    const z0 = streetPos(j) + WORLD.road / 2, z1 = streetPos(j + 1) - WORLD.road / 2;
    const park = world.parks.find((p) => p.x0 > x0 && p.x1 < x1 && p.z0 > z0 && p.z1 < z1);
    const s = B.MeshBuilder.CreateBox('slab', { width: x1 - x0, depth: z1 - z0, height: CURB, wrap: true, faceUV: Array(6).fill(new B.Vector4(0, 0, (x1 - x0) / 4, (z1 - z0) / 4)) }, scene);
    s.position.set((x0 + x1) / 2, CURB / 2, (z0 + z1) / 2);
    slabs.push(s);
    if (park) {
      const g = B.MeshBuilder.CreateGround('park', { width: park.x1 - park.x0, height: park.z1 - park.z0 }, scene);
      g.position.set((park.x0 + park.x1) / 2, CURB + 0.02, (park.z0 + park.z1) / 2);
      const gm = pbr('parkGrass', '#6f9a4a', 0.95); gm.albedoTexture = tex(ph('leafy_grass', 'diff'), 6, 6);
      g.material = gm; g.receiveShadows = true;
    }
  }
  const slab = B.Mesh.MergeMeshes(slabs, true, true);
  slab.material = pavingMat; slab.receiveShadows = true;
  // Mittellinien zwischen den Kreuzungen
  for (let i = 0; i < WORLD.grid; i++) for (let k = 0; k < WORLD.grid - 1; k++) {
    const a = streetPos(k) + WORLD.road / 2 + 3, b = streetPos(k + 1) - WORLD.road / 2 - 3, len = b - a;
    for (const vert of [true, false]) {
      const m = B.MeshBuilder.CreateGround('mark', { width: 0.16, height: len }, scene);
      const uvs = m.getVerticesData(B.VertexBuffer.UVKind);
      for (let u = 1; u < uvs.length; u += 2) uvs[u] *= len / 6;
      m.setVerticesData(B.VertexBuffer.UVKind, uvs);
      if (vert) m.position.set(streetPos(i), 0.02, (a + b) / 2);
      else { m.rotation.y = Math.PI / 2; m.position.set((a + b) / 2, 0.02, streetPos(i)); }
      marks.push(m);
    }
  }
  const mk = B.Mesh.MergeMeshes(marks, true, true); mk.material = markMat; mk.receiveShadows = true;
  // Zebrastreifen an einigen Kreuzungen
  const R = rng(5);
  for (let i = 1; i < WORLD.grid - 1; i++) for (let j = 1; j < WORLD.grid - 1; j++) {
    if (R() > 0.4) continue;
    const z = B.MeshBuilder.CreateGround('zebra', { width: WORLD.road - 1, height: 3 }, scene);
    z.position.set(streetPos(i), 0.025, streetPos(j) + WORLD.road / 2 + 1.6);
    zebras.push(z);
  }
  if (zebras.length) { const zb = B.Mesh.MergeMeshes(zebras, true, true); zb.material = zebraMat; zb.receiveShadows = true; }
}

// Landstraße + Zufahrten als Band-Mesh
function roadRibbon(pts, closed, width, name) {
  const P = [], I = [], UV = [];
  const n = pts.length;
  let dist = 0;
  const count = closed ? n + 1 : n;
  for (let k = 0; k < count; k++) {
    const i = k % n;
    const p = pts[i], prev = pts[(i - 1 + n) % n], next = pts[(i + 1) % n];
    const a = closed || i > 0 ? prev : p, b = closed || i < n - 1 ? next : p;
    let dx = b[0] - a[0], dz = b[2] - a[2]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    if (k > 0) { const q = pts[(k - 1) % n]; dist += Math.hypot(p[0] - q[0], p[2] - q[2]); }
    const rx = dz * width / 2, rz = -dx * width / 2;
    P.push(p[0] - rx, p[1] + 0.06, p[2] - rz, p[0] + rx, p[1] + 0.06, p[2] + rz);
    UV.push(0, dist / 12, 1, dist / 12);
    if (k > 0) { const o = (k - 1) * 2; I.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
  }
  const m = new B.Mesh(name, scene);
  const vd = new B.VertexData();
  vd.positions = P; vd.indices = I; vd.uvs = UV;
  const N = []; B.VertexData.ComputeNormals(P, I, N); vd.normals = N;
  vd.applyToMesh(m);
  m.material = countryMat; m.receiveShadows = true;
  return m;
}
roadRibbon(world.loopPts, true, WORLD.country, 'loop');
for (const c of world.connPts) {
  const pts = c.slice(), a = pts[0], b = pts[1], l = Math.hypot(b[0] - a[0], b[2] - a[2]);
  pts[0] = [a[0] + (b[0] - a[0]) / l * (WORLD.road / 2 - 0.4), 0, a[2] + (b[2] - a[2]) / l * (WORLD.road / 2 - 0.4)];
  roadRibbon(pts, false, WORLD.country, 'conn');
}

// Häuser
{
  const groups = new Map(), roofs = [], flats = [];
  for (const b of world.buildings) {
    const fu = Math.max(1, Math.round(b.w / 3.4)), fd = Math.max(1, Math.round(b.d / 3.4));
    const top = new B.Vector4(0.02, 0.02, 0.05, 0.05);
    // faceUV-Reihenfolge: hinten, vorne, rechts, links, oben, unten
    const box = B.MeshBuilder.CreateBox('b', { width: b.w, depth: b.d, height: b.h, wrap: true, faceUV: [
      new B.Vector4(0, 0, fu, b.floors), new B.Vector4(0, 0, fu, b.floors), new B.Vector4(0, 0, fd, b.floors), new B.Vector4(0, 0, fd, b.floors), top, top,
    ] }, scene);
    box.position.set(b.x, CURB + b.h / 2, b.z);
    if (!groups.has(b.color)) groups.set(b.color, []);
    groups.get(b.color).push(box);
    if (b.roof === 'gable') {
      const alongX = b.w >= b.d;
      const span = alongX ? b.d : b.w, len = alongX ? b.w : b.d;
      const r = B.MeshBuilder.CreateCylinder('roof', { tessellation: 3, height: len + 0.6, diameter: span * 1.18, faceUV: [new B.Vector4(0, 0, 4, 2), new B.Vector4(0, 0, 4, 2), new B.Vector4(0, 0, 4, 2)] }, scene);
      // Dreiecks-Prisma liegend, Spitze nach oben
      r.rotation.set(0, alongX ? 0 : Math.PI / 2, Math.PI / 2);
      r.position.set(b.x, CURB + b.h + span * 1.18 / 4, b.z);
      roofs.push(r);
    } else {
      const p = B.MeshBuilder.CreateBox('parapet', { width: b.w + 0.3, depth: b.d + 0.3, height: 0.5 }, scene);
      p.position.set(b.x, CURB + b.h + 0.25, b.z);
      flats.push(p);
    }
  }
  for (const [color, list] of groups) {
    const m = B.Mesh.MergeMeshes(list, true, true);
    m.material = buildingMat(color); m.receiveShadows = true; caster(m);
  }
  if (roofs.length) { const m = B.Mesh.MergeMeshes(roofs, true, true); m.material = roofMat; m.receiveShadows = true; caster(m); }
  if (flats.length) { const m = B.Mesh.MergeMeshes(flats, true, true); m.material = flatRoofMat; m.receiveShadows = true; }
}

// Ladenschilder
for (const s of world.shops) {
  const b = world.buildings[s.b];
  let ox = s.x - b.x, oz = s.z - b.z;
  if (Math.abs(ox) > Math.abs(oz)) { ox = Math.sign(ox); oz = 0; } else { oz = Math.sign(oz); ox = 0; }
  const face = ox ? b.w / 2 : b.d / 2;
  const t = new B.DynamicTexture('sign' + s.name, { width: 512, height: 96 }, scene, true);
  const c = t.getContext();
  c.fillStyle = '#1d3b55'; c.fillRect(0, 0, 512, 96);
  c.fillStyle = '#ffc02e'; c.fillRect(0, 86, 512, 10);
  c.fillStyle = '#ffffff'; c.font = 'bold 46px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(s.name, 256, 46); t.update();
  const m = new B.PBRMaterial('signM' + s.name, scene);
  m.albedoTexture = t; m.emissiveTexture = t; m.emissiveColor = new C3(0.35, 0.35, 0.35); m.roughness = 0.6; m.metallic = 0;
  const p = B.MeshBuilder.CreatePlane('sign', { width: 5.4, height: 1 }, scene);
  p.material = m;
  p.position.set(b.x + ox * (face + 0.08), CURB + 3.6, b.z + oz * (face + 0.08));
  p.rotation.y = Math.atan2(-ox, -oz);
  const aw = B.MeshBuilder.CreateBox('awning', { width: 5, height: 0.12, depth: 1.4 }, scene);
  aw.material = pbr('awn' + s.name, ['#c0392b', '#2e86c1', '#27ae60', '#f39c12'][s.b % 4], 0.8);
  aw.position.set(b.x + ox * (face + 0.7), CURB + 2.9, b.z + oz * (face + 0.7));
  aw.rotation.y = p.rotation.y; aw.rotation.x = 0.15 * 0; caster(aw);
}

// Bauernhöfe an der Landstraße
const circles = []; // runde Hindernisse { x, z, r }
for (const f of world.farms) {
  const y = H(f.hx, f.hz);
  const house = B.MeshBuilder.CreateBox('farm', { width: 8, depth: 10, height: 4.5 }, scene);
  house.material = buildingMat('#efe3cf');
  house.position.set(f.hx, y + 2.25, f.hz); house.rotation.y = f.rot;
  const roof = B.MeshBuilder.CreateCylinder('farmRoof', { tessellation: 3, height: 10.6, diameter: 9.6 }, scene);
  roof.material = roofMat; roof.rotation.set(0, f.rot + Math.PI / 2, Math.PI / 2);
  roof.position.set(f.hx, y + 4.5 + 2.4, f.hz);
  caster(house); caster(roof); house.receiveShadows = true;
  circles.push({ x: f.hx, z: f.hz, r: 6 });
  // Briefkasten an der Straße
  const post = B.MeshBuilder.CreateBox('mailbox', { width: 0.4, height: 1.3, depth: 0.3 }, scene);
  post.material = pbr('mail', '#e3b51f', 0.6);
  post.position.set(f.x, H(f.x, f.z) + 0.65, f.z);
}

// Bäume (Thin Instances)
{
  const trunk = B.MeshBuilder.CreateCylinder('trunk', { height: 1, diameterTop: 0.22, diameterBottom: 0.34, tessellation: 7 }, scene);
  trunk.material = bark;
  const crownA = B.MeshBuilder.CreateIcoSphere('crownA', { radius: 1, subdivisions: 2, flat: false }, scene); crownA.material = leafA;
  const crownB = B.MeshBuilder.CreateIcoSphere('crownB', { radius: 1, subdivisions: 2, flat: false }, scene); crownB.material = leafB;
  const cone = B.MeshBuilder.CreateCylinder('cone', { height: 1, diameterTop: 0, diameterBottom: 1, tessellation: 8 }, scene); cone.material = needle;
  const bufs = { trunk: [], crownA: [], crownB: [], cone: [] };
  const R = rng(11), q = new Q4(), m = new M4();
  const add = (list, sx, sy, sz, x, y, z, rot) => { Q4.RotationYawPitchRollToRef(rot, 0, 0, q); M4.ComposeToRef(new V3(sx, sy, sz), q, new V3(x, y, z), m); list.push(...m.toArray()); };
  for (const t of world.trees) {
    const y = world.inCity(t.x, t.z) ? CURB : H(t.x, t.z);
    if (y < WATER + 0.3) continue;
    const s = t.s, rot = R() * 6.28;
    if (t.kind === 1) {
      add(bufs.trunk, s, 2.2 * s, s, t.x, y + 1.1 * s, t.z, rot);
      add(bufs.cone, 4.2 * s, 9 * s, 4.2 * s, t.x, y + 6 * s, t.z, rot);
      add(bufs.cone, 3.2 * s, 6 * s, 3.2 * s, t.x, y + 8.6 * s, t.z, rot);
    } else {
      add(bufs.trunk, s, 3.4 * s, s, t.x, y + 1.7 * s, t.z, rot);
      add(R() < 0.5 ? bufs.crownA : bufs.crownB, 2.6 * s * (0.9 + R() * 0.2), 2.3 * s, 2.6 * s, t.x, y + 4.6 * s, t.z, rot);
    }
    circles.push({ x: t.x, z: t.z, r: 0.35 * s + 0.05 });
  }
  for (const [mesh, list] of [[trunk, bufs.trunk], [crownA, bufs.crownA], [crownB, bufs.crownB], [cone, bufs.cone]]) {
    mesh.thinInstanceSetBuffer('matrix', new Float32Array(list), 16, true);
    mesh.receiveShadows = true; caster(mesh);
    mesh.alwaysSelectAsActiveMesh = true;
  }
}

// Laternen in der Stadt
const lampSpots = []; // Lichtflecken unter den Laternen (nachts)
{
  const pole = B.MeshBuilder.CreateCylinder('pole', { height: 5.5, diameterTop: 0.1, diameterBottom: 0.16, tessellation: 8 }, scene);
  pole.material = metalGrey; pole.setPivotPoint(new V3(0, -2.75, 0));
  const head = B.MeshBuilder.CreateBox('lampHead', { width: 0.3, height: 0.18, depth: 0.9 }, scene);
  head.material = lampMat;
  const pm = [], hm = [], m = new M4(), q = new Q4();
  for (let i = 0; i < WORLD.grid; i++) for (let k = 0; k < WORLD.grid - 1; k++) for (const off of [16, 48]) {
    const along = streetPos(k) + off, side = (k + i + (off > 20 ? 1 : 0)) % 2 ? 1 : -1;
    const across = streetPos(i) + side * (WORLD.road / 2 + 0.55);
    for (const vert of [true, false]) {
      const x = vert ? across : along, z = vert ? along : across;
      M4.ComposeToRef(V3.One(), Q4.Identity(), new V3(x, CURB + 2.75, z), m); pm.push(...m.toArray());
      const yaw = vert ? (side > 0 ? -Math.PI / 2 : Math.PI / 2) : (side > 0 ? Math.PI : 0);
      Q4.RotationYawPitchRollToRef(yaw, 0, 0, q);
      M4.ComposeToRef(V3.One(), q, new V3(x - (vert ? side * 0.4 : 0), CURB + 5.45, z - (vert ? 0 : side * 0.4)), m); hm.push(...m.toArray());
      lampSpots.push([x - (vert ? side * 2.2 : 0), z - (vert ? 0 : side * 2.2)]);
      circles.push({ x, z, r: 0.15 });
    }
  }
  pole.thinInstanceSetBuffer('matrix', new Float32Array(pm), 16, true); caster(pole); pole.alwaysSelectAsActiveMesh = true;
  head.thinInstanceSetBuffer('matrix', new Float32Array(hm), 16, true); head.alwaysSelectAsActiveMesh = true;
}

// Ampeln an den Kreuzungen: Nord-Süd und Ost-West wechseln sich ab
let sigT = 0;
const SIG_CYCLE = 24;
/** Ampel-Zustand für eine Fahrtrichtung ('x' = Ost-West, 'z' = Nord-Süd): 'g', 'y' oder 'r'. */
let sigOverride = null; // Admin: 'g' = alle grün, 'r' = alle rot
function sigState(axis) {
  if (sigOverride) return sigOverride;
  const t = ((sigT % SIG_CYCLE) + SIG_CYCLE) % SIG_CYCLE;
  if (axis === 'z') return t < 9 ? 'g' : t < 11 ? 'y' : 'r';
  return t >= 12 && t < 21 ? 'g' : t >= 21 && t < 23 ? 'y' : 'r';
}
const signals = { heads: [], lamps: null, key: '' };
{
  const pole = B.MeshBuilder.CreateCylinder('sigPole', { height: 3.4, diameter: 0.12, tessellation: 8 }, scene);
  pole.material = metalGrey;
  const box = B.MeshBuilder.CreateBox('sigBox', { width: 0.36, height: 1.0, depth: 0.28 }, scene);
  box.material = black;
  // je Lampenfarbe ein Netz für „an“ und eins für „aus“; beim Umschalten werden die Positionen neu verteilt
  const lampMesh = (name, col) => {
    const l = B.MeshBuilder.CreateSphere(name, { diameter: 0.26, segments: 6 }, scene);
    const mm = new B.StandardMaterial(name + 'M', scene); mm.disableLighting = true; mm.diffuseColor = C3.Black(); mm.specularColor = C3.Black(); mm.emissiveColor = C3.FromHexString(col);
    l.material = mm; l.alwaysSelectAsActiveMesh = true; l.thinInstanceSetBuffer('matrix', new Float32Array(16), 16, false);
    return l;
  };
  signals.on = { r: lampMesh('sigR', '#ff2a14'), y: lampMesh('sigY', '#ffb21a'), g: lampMesh('sigG', '#2bff8a') };
  signals.off = { r: lampMesh('sigRo', '#2a0806'), y: lampMesh('sigYo', '#2a2006'), g: lampMesh('sigGo', '#062a14') };
  const pm = [], bm = [], m = new M4(), q = new Q4(), half = WORLD.road / 2 + 0.6;
  for (let i = 0; i < WORLD.grid; i++) for (let j = 0; j < WORLD.grid; j++) {
    const nx = streetPos(i), nz = streetPos(j);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const pi = i - dx, pj = j - dz; // Herkunfts-Kreuzung muss existieren
      if (pi < 0 || pj < 0 || pi >= WORLD.grid || pj >= WORLD.grid) continue;
      const rx = dz, rz = -dx;
      const x = nx - dx * half + rx * half, z = nz - dz * half + rz * half;
      M4.ComposeToRef(V3.One(), Q4.Identity(), new V3(x, CURB + 1.7, z), m); pm.push(...m.toArray());
      Q4.RotationYawPitchRollToRef(Math.atan2(dx, dz), 0, 0, q);
      M4.ComposeToRef(V3.One(), q, new V3(x, CURB + 3.0, z), m); bm.push(...m.toArray());
      const lp = [0, 1, 2].map((k) => M4.Translation(x - dx * 0.2, CURB + 3.32 - k * 0.32, z - dz * 0.2).toArray());
      signals.heads.push({ axis: dx ? 'x' : 'z', lp });
      circles.push({ x, z, r: 0.12 });
    }
  }
  pole.thinInstanceSetBuffer('matrix', new Float32Array(pm), 16, true); caster(pole); pole.alwaysSelectAsActiveMesh = true;
  box.thinInstanceSetBuffer('matrix', new Float32Array(bm), 16, true); caster(box); box.alwaysSelectAsActiveMesh = true;
}
function updateSignals() {
  const key = sigState('x') + sigState('z');
  if (key === signals.key) return;
  signals.key = key;
  const lists = { on: { r: [], y: [], g: [] }, off: { r: [], y: [], g: [] } };
  for (const h of signals.heads) {
    const st = sigState(h.axis);
    ['r', 'y', 'g'].forEach((l, k) => lists[st === l ? 'on' : 'off'][l].push(...h.lp[k]));
  }
  for (const w of ['on', 'off']) for (const l of ['r', 'y', 'g']) {
    const mesh = signals[w][l], arr = lists[w][l];
    mesh.thinInstanceSetBuffer('matrix', arr.length ? new Float32Array(arr) : null, 16, false);
    mesh.setEnabled(arr.length > 0);
  }
}
updateSignals();

// Raster für runde Hindernisse
const CELL = 8, circleGrid = new Map();
for (const c of circles) {
  const k = Math.floor(c.x / CELL) * 10007 + Math.floor(c.z / CELL);
  if (!circleGrid.has(k)) circleGrid.set(k, []);
  circleGrid.get(k).push(c);
}
function collideCircles(x, z, r) {
  let hit = false;
  const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL);
  for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) {
    const list = circleGrid.get(i * 10007 + j); if (!list) continue;
    for (const c of list) {
      const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz), min = c.r + r;
      if (d < min && d > 1e-6) { x = c.x + dx / d * min; z = c.z + dz / d * min; hit = true; }
    }
  }
  return { x, z, hit };
}

// =====================================================================
// Fahrrad + Fahrer
// =====================================================================
const bikeRoot = new B.TransformNode('bikeRoot', scene);
const bikeBody = new B.TransformNode('bikeBody', scene); // Kurvenlage + Sturz
bikeBody.parent = bikeRoot;
// Fahrer hängt an eigenen Knoten: normal fest am Rad, beim Sturz fliegt er als „Puppe“ davon
const rag = new B.TransformNode('ragdoll', scene);      // Drehpunkt an der Hüfte
const ragInner = new B.TransformNode('ragInner', scene); ragInner.parent = rag;
rag.parent = bikeBody;
let bikeParts = [];
const frameMat = pbr('frame', '#2f6f4f', 0.35, 0.4);
frameMat.clearCoat.isEnabled = true; frameMat.clearCoat.intensity = 0.6;
const skinMat = pbr('skin', '#e0ac85', 0.6);
const shirtMat = pbr('shirt', '#e8e8e8', 0.85), pantsMat = pbr('pants', '#2b3a55', 0.85), helmetMat = pbr('helmet', '#ffd23a', 0.35);
helmetMat.clearCoat.isEnabled = true;
const shoeMat = pbr('shoe', '#222222', 0.7);

function tube(a, b, d, mat, parent = bikeBody, name = 'tube') {
  const m = B.MeshBuilder.CreateCylinder(name, { height: 1, diameter: d, tessellation: 10 }, scene);
  m.material = mat; m.parent = parent;
  placeTube(m, a, b);
  bikeParts.push(m); caster(m);
  return m;
}
const _dir = new V3(), _q = new Q4();
function placeTube(m, a, b) {
  b.subtractToRef(a, _dir);
  const len = _dir.length();
  _dir.scaleInPlace(1 / (len || 1));
  m.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  if (!m.rotationQuaternion) m.rotationQuaternion = new Q4();
  Q4.FromUnitVectorsToRef(V3.Up(), _dir, m.rotationQuaternion);
  m.scaling.y = len;
}
function makeWheel(r, parent) {
  const node = new B.TransformNode('wheel', scene); node.parent = parent;
  const tire = B.MeshBuilder.CreateTorus('tire', { diameter: r * 2 - 0.035, thickness: 0.05, tessellation: 36 }, scene);
  tire.rotation.z = Math.PI / 2; tire.material = rubber; tire.parent = node;
  const rim = B.MeshBuilder.CreateTorus('rim', { diameter: r * 2 - 0.09, thickness: 0.018, tessellation: 36 }, scene);
  rim.rotation.z = Math.PI / 2; rim.material = chrome; rim.parent = node;
  const spokes = [];
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    const s = B.MeshBuilder.CreateCylinder('spoke', { height: r - 0.06, diameter: 0.004, tessellation: 3 }, scene);
    s.rotation.x = a;
    s.position.set(0, Math.cos(a) * (r - 0.06) / 2, Math.sin(a) * (r - 0.06) / 2);
    spokes.push(s);
  }
  const sp = B.Mesh.MergeMeshes(spokes, true); sp.material = chrome; sp.parent = node;
  const hub = B.MeshBuilder.CreateCylinder('hub', { height: 0.1, diameter: 0.05 }, scene);
  hub.rotation.z = Math.PI / 2; hub.material = metalGrey; hub.parent = node;
  for (const m of [tire, rim, sp, hub]) { caster(m); bikeParts.push(m); }
  return node;
}

let rig = null; // aktuelle Fahrrad-Geometrie
function buildBike(id) {
  for (const m of bikeParts) m.dispose();
  bikeParts = [];
  if (rig) { for (const n of rig.nodes) n.dispose(); }
  const bk = BIKES[id];
  const r = bk.wheel;
  frameMat.albedoColor = C3.FromHexString(save.colors[id] || bk.color).toLinearSpace();
  const race = id === 'rennrad', dutch = id === 'stadt';
  const wb = race ? 0.99 : 1.06;
  const rearZ = -wb / 2, frontZ = wb / 2;
  const bb = new V3(0, r - 0.06 + (id === 'mtb' ? 0.03 : 0), -0.04);
  const seatTop = new V3(0, race ? 0.93 : dutch ? 0.86 : 0.9, -0.2);
  const head = new V3(0, race ? 0.84 : dutch ? 0.9 : 0.86, frontZ - 0.17);
  const headLow = new V3(0, head.y - 0.16, head.z + 0.03);
  const rearAx = new V3(0, r, rearZ), frontAx = new V3(0, r, frontZ);
  const seatTube = seatTop.add(new V3(0, -0.07, 0.02));

  const steer = new B.TransformNode('steer', scene); steer.parent = bikeBody; steer.position.copyFrom(head);
  const rear = makeWheel(r, bikeBody); rear.position.copyFrom(rearAx);
  const front = makeWheel(r, steer); front.position.copyFrom(frontAx.subtract(head));

  const d = race ? 0.032 : 0.04;
  // Rahmen
  if (dutch) tube(seatTube, new V3(0, bb.y + 0.15, bb.z + 0.18), d, frameMat); // tiefer Einstieg
  if (dutch) tube(new V3(0, bb.y + 0.15, bb.z + 0.18), headLow, d, frameMat);
  else tube(seatTube, head.add(new V3(0, -0.04, 0)), d * 0.95, frameMat);
  tube(bb, headLow, d * 1.1, frameMat);
  tube(bb, seatTube, d, frameMat);
  tube(bb, rearAx.add(new V3(0.06, 0, 0)), d * 0.6, frameMat); tube(bb, rearAx.add(new V3(-0.06, 0, 0)), d * 0.6, frameMat);
  tube(seatTube, rearAx.add(new V3(0.06, 0, 0)), d * 0.55, frameMat); tube(seatTube, rearAx.add(new V3(-0.06, 0, 0)), d * 0.55, frameMat);
  tube(headLow, head, d * 1.2, frameMat);
  // Gabel (lenkt mit)
  const fo = frontAx.subtract(head);
  tube(new V3(0.05, -0.16, 0.03), fo.add(new V3(0.05, 0, 0)), 0.026, id === 'mtb' ? chrome : frameMat, steer);
  tube(new V3(-0.05, -0.16, 0.03), fo.add(new V3(-0.05, 0, 0)), 0.026, id === 'mtb' ? chrome : frameMat, steer);
  // Lenker
  const stem = new V3(0, race ? 0.08 : dutch ? 0.2 : 0.12, race ? 0.1 : dutch ? -0.05 : 0.06);
  tube(V3.Zero(), stem, 0.03, metalGrey, steer);
  const gripW = id === 'mtb' ? 0.36 : race ? 0.21 : 0.3;
  const gl = new V3(-gripW, stem.y + (dutch ? 0.02 : 0), stem.z - (dutch ? 0.18 : 0)), gr = new V3(gripW, gl.y, gl.z);
  if (dutch) { tube(stem, gl, 0.024, chrome, steer); tube(stem, gr, 0.024, chrome, steer); }
  else tube(gl, gr, 0.024, race ? black : metalGrey, steer);
  if (race) for (const s of [-1, 1]) { tube(new V3(s * gripW, stem.y, stem.z), new V3(s * gripW, stem.y - 0.08, stem.z + 0.1), 0.024, black, steer); tube(new V3(s * gripW, stem.y - 0.08, stem.z + 0.1), new V3(s * gripW, stem.y - 0.14, stem.z), 0.024, black, steer); }
  for (const g of [gl, gr]) { const gm = B.MeshBuilder.CreateCylinder('grip', { height: 0.11, diameter: 0.034 }, scene); gm.rotation.z = Math.PI / 2; gm.position.copyFrom(g.add(new V3(Math.sign(g.x) * -0.04, 0, 0))); gm.material = black; gm.parent = steer; bikeParts.push(gm); }
  // Sattel
  const saddle = B.MeshBuilder.CreateBox('saddle', { width: 0.15, height: 0.05, depth: 0.27 }, scene);
  saddle.material = black; saddle.parent = bikeBody; saddle.position.copyFrom(seatTop.add(new V3(0, 0.02, 0.02))); bikeParts.push(saddle); caster(saddle);
  // Kurbel, Kettenblatt
  const crank = new B.TransformNode('crank', scene); crank.parent = bikeBody; crank.position.copyFrom(bb);
  const ring = B.MeshBuilder.CreateCylinder('ring', { height: 0.012, diameter: 0.2, tessellation: 24 }, scene);
  ring.rotation.z = Math.PI / 2; ring.position.x = 0.06; ring.material = chrome; ring.parent = crank; bikeParts.push(ring);
  const armR = B.MeshBuilder.CreateBox('armR', { width: 0.02, height: 0.17, depth: 0.03 }, scene); armR.position.set(0.08, 0.085, 0); armR.material = metalGrey; armR.parent = crank;
  const armL = armR.clone('armL'); armL.position.set(-0.08, -0.085, 0); armL.parent = crank;
  bikeParts.push(armR, armL);
  // Kette
  tube(bb.add(new V3(0.06, 0.1, 0)), rearAx.add(new V3(0.06, 0.04, 0)), 0.01, metalGrey);
  tube(bb.add(new V3(0.06, -0.1, 0)), rearAx.add(new V3(0.06, -0.04, 0)), 0.01, metalGrey);
  // Extras
  if (dutch || id === 'trekking' || id === 'ebike') {
    // Schutzbleche + Gepäckträger
    const rack = B.MeshBuilder.CreateBox('rack', { width: 0.14, height: 0.015, depth: 0.42 }, scene);
    rack.position.set(0, r + 0.12 + (dutch ? 0.04 : 0), rearZ + 0.05); rack.material = metalGrey; rack.parent = bikeBody; bikeParts.push(rack);
    tube(new V3(0, rack.position.y, rearZ + 0.25), seatTube.add(new V3(0, -0.08, -0.02)), 0.012, metalGrey);
    tube(new V3(0.06, rack.position.y, rearZ - 0.12), rearAx.add(new V3(0.06, 0, 0)), 0.012, metalGrey);
    tube(new V3(-0.06, rack.position.y, rearZ - 0.12), rearAx.add(new V3(-0.06, 0, 0)), 0.012, metalGrey);
    // Schutzbleche: Bogen über dem Rad (a0..a1 = Winkel ab „oben“, positiv = nach vorne)
    for (const [node, cy, cz, a0, a1] of [[bikeBody, r, rearZ, -2.1, 0.5], [steer, frontAx.y - head.y, frontAx.z - head.z, -0.6, 1.3]]) {
      const path = [];
      for (let k = 0; k <= 16; k++) { const a = lerp(a0, a1, k / 16); path.push(new V3(0, cy + Math.cos(a) * (r + 0.04), cz + Math.sin(a) * (r + 0.04))); }
      const fender = B.MeshBuilder.CreateTube('fender', { path, radius: 0.028, tessellation: 8, cap: B.Mesh.CAP_ALL }, scene);
      fender.scaling.x = 1.6; fender.material = black; fender.parent = node; bikeParts.push(fender);
    }
  }
  if (id === 'ebike') {
    const bat = B.MeshBuilder.CreateBox('battery', { width: 0.08, height: 0.09, depth: 0.42 }, scene);
    bat.material = black; bat.parent = bikeBody;
    const mid = bb.add(headLow).scale(0.5);
    bat.position.copyFrom(mid.add(new V3(0, 0.05, 0)));
    bat.rotation.x = -Math.atan2(headLow.y - bb.y, headLow.z - bb.z) + Math.PI / 2 - Math.PI / 2;
    bat.rotation.x = -Math.atan2(headLow.y - bb.y, headLow.z - bb.z);
    bikeParts.push(bat);
    const motor = B.MeshBuilder.CreateCylinder('motor', { height: 0.1, diameter: 0.16 }, scene);
    motor.rotation.z = Math.PI / 2; motor.position.copyFrom(bb); motor.material = metalGrey; motor.parent = bikeBody; bikeParts.push(motor);
  }
  let basket = null;
  if (save.up.basket) {
    basket = B.MeshBuilder.CreateBox('basket', { width: 0.36, height: 0.24, depth: 0.32 }, scene);
    basket.material = pbr('wicker', '#a3753f', 0.9); basket.parent = steer;
    basket.position.set(0, stem.y - 0.08, stem.z + 0.25); bikeParts.push(basket); caster(basket);
  }
  // Lieferpaket hinten
  const pkg = B.MeshBuilder.CreateBox('pkg', { width: 0.32, height: 0.24, depth: 0.34 }, scene);
  pkg.material = pbr('cardboard', '#b8875a', 0.9); pkg.parent = bikeBody;
  pkg.position.set(0, r + 0.27, rearZ + 0.05); pkg.setEnabled(false); bikeParts.push(pkg); caster(pkg);

  // ---------- Fahrer ----------
  const lean = race ? 0.95 : id === 'mtb' ? 0.62 : dutch ? 0.12 : 0.42; // Oberkörper-Neigung
  const hip = seatTop.add(new V3(0, 0.07, -0.02));
  const torsoLen = 0.56;
  const shoulder = hip.add(new V3(0, Math.cos(lean) * torsoLen, Math.sin(lean) * torsoLen));
  const limbs = {};
  attachRag(hip);
  const mk = (name, d, mat) => { const m = B.MeshBuilder.CreateCylinder(name, { height: 1, diameter: d, tessellation: 10 }, scene); m.material = mat; m.parent = ragInner; bikeParts.push(m); caster(m); return m; };
  limbs.torso = mk('torso', 0.3, shirtMat); limbs.torso.scaling.x = 1.15;
  placeTube(limbs.torso, hip, shoulder);
  const neck = shoulder.add(new V3(0, 0.12, 0.03));
  const headM = B.MeshBuilder.CreateSphere('head', { diameter: 0.21, segments: 12 }, scene);
  headM.material = skinMat; headM.parent = ragInner; headM.position.copyFrom(neck.add(new V3(0, 0.08, 0.04))); bikeParts.push(headM); caster(headM);
  const helmet = B.MeshBuilder.CreateSphere('helmet', { diameter: 0.25, segments: 12, slice: 0.55 }, scene);
  helmet.material = helmetMat; helmet.parent = headM; helmet.position.y = 0.02; helmet.scaling.z = 1.2; bikeParts.push(helmet);
  const hips = mk('pelvis', 0.27, pantsMat); placeTube(hips, hip.add(new V3(-0.12, 0, 0)), hip.add(new V3(0.12, 0, 0)));
  for (const s of ['L', 'R']) {
    limbs['thigh' + s] = mk('thigh', 0.14, pantsMat);
    limbs['shin' + s] = mk('shin', 0.11, pantsMat);
    limbs['foot' + s] = (() => { const f = B.MeshBuilder.CreateBox('foot', { width: 0.09, height: 0.07, depth: 0.24 }, scene); f.material = shoeMat; f.parent = ragInner; bikeParts.push(f); return f; })();
    limbs['upper' + s] = mk('upperArm', 0.09, shirtMat);
    limbs['fore' + s] = mk('foreArm', 0.075, skinMat);
  }
  rig = { id, r, rearZ, frontZ, wb, bb, hip, shoulder, steer, front, rear, crank, gl, gr, limbs, pkg, basket, nodes: [steer, front, rear, crank], lean, headM };
  return rig;
}

/** Zweigelenk-IK in der Ebene (y,z): Knie/Ellbogen zeigt nach vorne (+1) oder hinten (−1). */
function ik2(a, b, l1, l2, bend, out) {
  const dy = b.y - a.y, dz = b.z - a.z;
  let d = Math.hypot(dy, dz);
  d = Math.min(d, l1 + l2 - 1e-4);
  const t = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - t * t));
  const uy = dy / d, uz = dz / d;
  let py = -uz, pz = uy;
  if (pz * bend < 0) { py = -py; pz = -pz; }
  out.set(lerp(a.x, b.x, t / d), a.y + uy * t + py * h, a.z + uz * t + pz * h);
  return out;
}
const _foot = new V3(), _knee = new V3(), _hipS = new V3(), _hand = new V3(), _elb = new V3(), _sh = new V3();
function animateRider(crankAngle, steerAng) {
  const L = rig.limbs;
  rig.crank.rotation.x = crankAngle;
  for (const [s, sign, off] of [['R', 1, 0], ['L', -1, Math.PI]]) {
    const a = crankAngle + off;
    _foot.set(sign * 0.13, rig.bb.y + Math.cos(a) * 0.17, rig.bb.z + Math.sin(a) * 0.17);
    _hipS.set(sign * 0.1, rig.hip.y, rig.hip.z);
    ik2(_hipS, _foot, 0.45, 0.46, 1, _knee);
    _knee.x = sign * 0.12;
    placeTube(L['thigh' + s], _hipS, _knee);
    placeTube(L['shin' + s], _knee, _foot);
    L['foot' + s].position.set(_foot.x, _foot.y + 0.02, _foot.z + 0.03);
    // Hände am Lenker (dreht mit)
    const g = sign > 0 ? rig.gr : rig.gl;
    const cs = Math.cos(steerAng), sn = Math.sin(steerAng);
    _hand.set(rig.steer.position.x + g.x * cs + g.z * sn, rig.steer.position.y + g.y, rig.steer.position.z - g.x * sn + g.z * cs);
    _sh.set(sign * 0.19, rig.shoulder.y - 0.02, rig.shoulder.z);
    ik2(_sh, _hand, 0.3, 0.3, -1, _elb);
    _elb.x = lerp(_sh.x, _hand.x, 0.5) + sign * 0.05;
    placeTube(L['upper' + s], _sh, _elb);
    placeTube(L['fore' + s], _elb, _hand);
  }
}

// =====================================================================
// Verkehr
// =====================================================================
const CAR_COLORS = ['#c0392b', '#2471a3', '#f4f6f7', '#1c2833', '#7d8c8d', '#d4ac0d', '#117a65', '#6c3483', '#a04000', '#d5d8dc'];
const wheelTpl = B.MeshBuilder.CreateCylinder('carWheel', { height: 0.24, diameter: 0.66, tessellation: 14 }, scene);
wheelTpl.rotation.z = Math.PI / 2; wheelTpl.material = rubber; wheelTpl.bakeCurrentTransformIntoVertices(); wheelTpl.setEnabled(false);
const lightMat = pbr('headlight', '#fff8e0', 0.2); lightMat.emissiveColor = new C3(0.9, 0.85, 0.7);
const tailMat = pbr('taillight', '#ff2a1a', 0.3); tailMat.emissiveColor = new C3(0.45, 0.04, 0.02);
const brakeMat = pbr('brakelight', '#ff2a1a', 0.3); brakeMat.emissiveColor = new C3(2.2, 0.1, 0.05);
const blinkMat = pbr('blinker', '#ffa21a', 0.3); blinkMat.emissiveColor = new C3(2.2, 1.0, 0.05);
const trimMat = pbr('carTrim', '#1d1f22', 0.55);
const plateMat = pbr('plate', '#f2f2ec', 0.5);
const beamTex = new B.DynamicTexture('beamTex', { width: 64, height: 128 }, scene, false);
{
  const c = beamTex.getContext(), g = c.createRadialGradient(32, 128, 4, 32, 128, 128);
  g.addColorStop(0, 'rgba(255,240,200,0.75)'); g.addColorStop(0.6, 'rgba(255,230,180,0.25)'); g.addColorStop(1, 'rgba(255,230,180,0)');
  c.fillStyle = g; c.fillRect(0, 0, 64, 128); beamTex.update(); beamTex.hasAlpha = true;
}
const beamMat = new B.StandardMaterial('beamM', scene);
beamMat.diffuseTexture = beamTex; beamMat.emissiveTexture = beamTex; beamMat.disableLighting = true; beamMat.useAlphaFromDiffuseTexture = true;
beamMat.alphaMode = B.Engine.ALPHA_ADD; beamMat.zOffset = -3; beamMat.backFaceCulling = false;
const cars = [];
function makeCarMesh(color, kind) {
  const root = new B.TransformNode('car', scene);
  const van = kind === 1, L = van ? 2.35 : 2.15;
  const box = (w, h, d, x, y, z) => { const b = B.MeshBuilder.CreateBox('cp', { width: w, height: h, depth: d }, scene); b.position.set(x, y, z); return b; };
  // Karosserie in Wagenfarbe
  const bodyParts = van
    ? [box(1.86, 1.5, 4.7, 0, 1.05, 0), box(0.14, 0.1, 0.22, 0.98, 1.3, 1.55), box(0.14, 0.1, 0.22, -0.98, 1.3, 1.55)]
    : [box(1.8, 0.62, 4.3, 0, 0.64, 0), box(1.62, 0.07, 1.7, 0, 1.5, -0.3), box(0.14, 0.1, 0.22, 0.95, 1.02, 0.55), box(0.14, 0.1, 0.22, -0.95, 1.02, 0.55),
      box(0.08, 0.52, 0.1, 0.77, 1.22, 0.62), box(0.08, 0.52, 0.1, -0.77, 1.22, 0.62), box(0.08, 0.52, 0.12, 0.77, 1.22, -1.12), box(0.08, 0.52, 0.12, -0.77, 1.22, -1.12)];
  const m = pbr('car' + color, color, 0.28, 0.6); m.clearCoat.isEnabled = true; m.clearCoat.intensity = 0.9;
  const bodyM = B.Mesh.MergeMeshes(bodyParts, true); bodyM.material = m; bodyM.parent = root;
  // Scheiben
  const cabin = van ? box(1.7, 0.6, 0.5, 0, 1.45, 2.12) : box(1.56, 0.54, 1.78, 0, 1.22, -0.25);
  cabin.material = glass; cabin.parent = root;
  // Stoßstangen, Kühlergrill, Kennzeichen
  const trim = B.Mesh.MergeMeshes([box(1.86, 0.22, 0.16, 0, 0.42, L + 0.02), box(1.86, 0.22, 0.16, 0, 0.42, -L - 0.02), box(0.8, 0.16, 0.03, 0, van ? 0.9 : 0.72, L + 0.01)], true);
  trim.material = trimMat; trim.parent = root;
  const plate = B.Mesh.MergeMeshes([box(0.52, 0.12, 0.02, 0, 0.45, L + 0.11), box(0.52, 0.12, 0.02, 0, 0.62, -L - 0.01)], true); plate.material = plateMat; plate.parent = root;
  for (const [x, z] of [[-0.85, 1.35], [0.85, 1.35], [-0.85, -1.35], [0.85, -1.35]]) {
    const w = wheelTpl.createInstance('w'); w.parent = root; w.position.set(x, 0.33, z * (van ? 1.08 : 1));
  }
  const ly = van ? 0.95 : 0.76;
  const hl = B.Mesh.MergeMeshes([box(0.36, 0.13, 0.03, 0.6, ly, L + 0.005), box(0.36, 0.13, 0.03, -0.6, ly, L + 0.005)], true); hl.material = lightMat; hl.parent = root;
  const tl = B.Mesh.MergeMeshes([box(0.34, 0.14, 0.03, 0.62, ly + 0.04, -L - 0.005), box(0.34, 0.14, 0.03, -0.62, ly + 0.04, -L - 0.005)], true); tl.material = tailMat; tl.parent = root;
  const br = B.Mesh.MergeMeshes([box(0.3, 0.1, 0.02, 0.62, ly + 0.04, -L - 0.03), box(0.3, 0.1, 0.02, -0.62, ly + 0.04, -L - 0.03)], true); br.material = brakeMat; br.parent = root; br.setEnabled(false);
  const blink = (sx) => { const b = B.Mesh.MergeMeshes([box(0.12, 0.1, 0.03, sx * 0.86, ly, L + 0.01), box(0.12, 0.1, 0.03, sx * 0.86, ly + 0.04, -L - 0.03), box(0.03, 0.06, 0.12, sx * 0.95, 1.02, van ? 1.55 : 0.55)], true); b.material = blinkMat; b.parent = root; b.setEnabled(false); return b; };
  const beam = B.MeshBuilder.CreateGround('beam', { width: 3.4, height: 9 }, scene);
  beam.material = beamMat; beam.parent = root; beam.position.set(0, 0.05, L + 4.6); beam.rotation.y = Math.PI; beam.setEnabled(isNight());
  caster(bodyM); caster(cabin); bodyM.receiveShadows = true;
  root.metadata = { brake: br, blinkR: blink(1), blinkL: blink(-1), beam, wheels: root.getChildren((n) => n.name === 'w') };
  return root;
}
const nodeXZ = (n) => [streetPos(n[0]), streetPos(n[1])];
function neighbors(n) {
  const out = [];
  for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const i = n[0] + di, j = n[1] + dj;
    if (i >= 0 && j >= 0 && i < WORLD.grid && j < WORLD.grid) out.push([i, j]);
  }
  return out;
}
const LANE = 2.5, TURN = 6.5;
function pickNext(a, b) {
  const opts = neighbors(b).filter((n) => n[0] !== a[0] || n[1] !== a[1]);
  // geradeaus etwas wahrscheinlicher
  const dir = [b[0] - a[0], b[1] - a[1]];
  const straight = opts.find((n) => n[0] - b[0] === dir[0] && n[1] - b[1] === dir[1]);
  if (straight && Math.random() < 0.45) return straight;
  return opts[Math.floor(Math.random() * opts.length)];
}
function carSegment(c) {
  const A = nodeXZ(c.a), Bn = nodeXZ(c.b);
  const dx = Math.sign(Bn[0] - A[0]), dz = Math.sign(Bn[1] - A[1]);
  const rx = dz, rz = -dx;
  c.d = [dx, dz]; c.r = [rx, rz];
  c.S = [A[0] + dx * TURN + rx * LANE, A[1] + dz * TURN + rz * LANE];
  c.len = WORLD.block - 2 * TURN;
}
function carCorner(c) {
  const Bn = nodeXZ(c.b), Nn = nodeXZ(c.next);
  const d1 = c.d, r1 = c.r;
  const d2 = [Math.sign(Nn[0] - Bn[0]), Math.sign(Nn[1] - Bn[1])], r2 = [d2[1], -d2[0]];
  c.P1 = [Bn[0] - d1[0] * TURN + r1[0] * LANE, Bn[1] - d1[1] * TURN + r1[1] * LANE];
  c.P2 = [Bn[0] + d2[0] * TURN + r2[0] * LANE, Bn[1] + d2[1] * TURN + r2[1] * LANE];
  const straight = d1[0] === d2[0] && d1[1] === d2[1];
  c.C = straight ? [(c.P1[0] + c.P2[0]) / 2, (c.P1[1] + c.P2[1]) / 2] : [Bn[0] + LANE * (r1[0] + r2[0]), Bn[1] + LANE * (r1[1] + r2[1])];
  c.clen = Math.hypot(c.C[0] - c.P1[0], c.C[1] - c.P1[1]) + Math.hypot(c.P2[0] - c.C[0], c.P2[1] - c.C[1]);
  c.turn = !straight;
}
function spawnCars(n) {
  for (const c of cars) c.mesh.dispose();
  cars.length = 0;
  const R = rng(1234);
  const used = new Set();
  for (let k = 0; k < n; k++) {
    let a, b, key;
    let guard = 0;
    do {
      a = [Math.floor(R() * WORLD.grid), Math.floor(R() * WORLD.grid)];
      const nb = neighbors(a); b = nb[Math.floor(R() * nb.length)];
      key = a.join() + '>' + b.join();
    } while (used.has(key) && guard++ < 50);
    used.add(key);
    const c = { a, b, phase: 'straight', t: R() * 30, speed: 7, cruise: 8 + R() * 3, honk: 0, blocked: 0, x: 0, z: 0, yaw: 0, fwd: [0, 1] };
    c.mesh = makeCarMesh(CAR_COLORS[k % CAR_COLORS.length], k % 5 === 4 ? 1 : 0);
    carSegment(c);
    cars.push(c);
  }
}
function carPose(c) {
  if (c.phase === 'straight') return { x: c.S[0] + c.d[0] * c.t, z: c.S[1] + c.d[1] * c.t, fx: c.d[0], fz: c.d[1] };
  const u = c.t, a = c.P1, m = c.C, b = c.P2;
  const x = (1 - u) * (1 - u) * a[0] + 2 * u * (1 - u) * m[0] + u * u * b[0];
  const z = (1 - u) * (1 - u) * a[1] + 2 * u * (1 - u) * m[1] + u * u * b[1];
  let fx = 2 * (1 - u) * (m[0] - a[0]) + 2 * u * (b[0] - m[0]), fz = 2 * (1 - u) * (m[1] - a[1]) + 2 * u * (b[1] - m[1]);
  const l = Math.hypot(fx, fz) || 1;
  return { x, z, fx: fx / l, fz: fz / l };
}
const inBox = (x, z, n) => { const [nx, nz] = nodeXZ(n); return Math.abs(x - nx) < WORLD.road / 2 + 1 && Math.abs(z - nz) < WORLD.road / 2 + 1; };
// Admin: Auto-Bowling – angefahrene Autos fliegen durch die Luft
function bowl(c, v) {
  const fx = Math.sin(player.heading), fz = Math.cos(player.heading), p = Math.max(6, v) * 0.9;
  c.fly = { x: c.x, y: 0, z: c.z, vx: fx * p + (Math.random() - 0.5) * 4, vy: 7 + p * 0.5, vz: fz * p + (Math.random() - 0.5) * 4, rx: 0, rz: 0, sx: (Math.random() - 0.5) * 8, sz: (Math.random() - 0.5) * 8, t: 0 };
  audio.thump(1); shake = Math.max(shake, 0.25);
  addMoney(5);
  toast('🎳 STRIKE!', 'good', '+5 €');
}
function updateFlyingCar(c, dt) {
  const f = c.fly;
  f.t += dt; f.vy -= 9.81 * dt;
  f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt; f.rx += f.sx * dt; f.rz += f.sz * dt;
  const gy = Math.max(groundY(f.x, f.z) - CURB, 0);
  if (f.y < gy) { f.y = gy; f.vy = Math.abs(f.vy) * 0.35; f.vx *= 0.6; f.vz *= 0.6; f.sx *= 0.5; f.sz *= 0.5; }
  c.mesh.position.set(f.x, f.y, f.z);
  c.mesh.rotation.x = f.rx; c.mesh.rotation.z = f.rz;
  if (f.t > 3.5) { // Auto taucht wieder auf seiner Straße auf
    c.fly = null; c.mesh.rotation.x = 0; c.mesh.rotation.z = 0; c.speed = 0;
  }
}
function updateCars(dt) {
  sigT += dt; updateSignals();
  for (const c of cars) {
    if (c.fly) { updateFlyingCar(c, dt); continue; }
    // Wie schnell darf ich? Hindernis vorne (Auto oder Fahrrad)
    let target = cheat.carsStop ? 0 : c.phase === 'corner' && c.turn ? 4.5 : c.cruise * (cheat.carFast ? 2.3 : 1);
    let gap = Infinity, bikeBlock = false;
    const check = (x, z, isBike) => {
      const rx = x - c.x, rz = z - c.z;
      const along = rx * c.fwd[0] + rz * c.fwd[1], lat = Math.abs(rx * c.fwd[1] - rz * c.fwd[0]);
      if (along > 0.5 && along < 16 && lat < (isBike ? 1.9 : 1.6)) { if (along < gap) { gap = along; bikeBlock = isBike; } }
    };
    for (const o of cars) if (o !== c && o.fwd[0] * c.fwd[0] + o.fwd[1] * c.fwd[1] > 0.3) check(o.x, o.z, false);
    if (!player.crashed && !cheat.ghost) check(player.x, player.z, true);
    if (gap < 16) target = Math.min(target, Math.max(0, (gap - 5.5) * 0.9));
    // Kreuzung frei?
    if (c.phase === 'straight' && c.len - c.t < 4 && c.len - c.t > 0.5) {
      const busy = cars.some((o) => o !== c && o.phase === 'corner' && sameNode(o.b, c.b));
      if (busy) target = Math.min(target, Math.max(0, (c.len - c.t - 1) * 1.5));
    }
    c.blocked = bikeBlock && target < 1 ? c.blocked + dt : 0;
    if (c.blocked > 1.6 && c.honk <= 0) { c.honk = 5; audio.honk(Math.hypot(c.x - player.x, c.z - player.z)); }
    c.honk -= dt;
    // Rote Ampel: vor der Haltelinie stehen bleiben
    if (c.phase === 'straight') {
      const dist = c.len - c.t, st = sigState(c.d[0] ? 'x' : 'z');
      if (dist > 0.6 && (st === 'r' || (st === 'y' && dist > 5))) target = Math.min(target, Math.max(0, (dist - 0.8) * 1.1));
      // rechtzeitig entscheiden, wohin es geht, und blinken
      if (!c.next && dist < 24) {
        c.next = pickNext(c.a, c.b);
        const Bn = nodeXZ(c.b), Nn = nodeXZ(c.next), d2 = [Math.sign(Nn[0] - Bn[0]), Math.sign(Nn[1] - Bn[1])];
        c.blink = d2[0] === c.d[0] && d2[1] === c.d[1] ? 0 : d2[0] === c.r[0] && d2[1] === c.r[1] ? 1 : -1;
      }
    }
    const acc = target > c.speed ? 2.6 : 7;
    const md = c.mesh.metadata;
    md.brake.setEnabled(target < c.speed - 0.15 || (c.speed < 0.2 && target < 0.3));
    const blinkOn = Math.floor(sigT * 2.8) % 2 === 0;
    md.blinkR.setEnabled(c.blink === 1 && blinkOn); md.blinkL.setEnabled(c.blink === -1 && blinkOn);
    for (const w of md.wheels) w.rotation.x += c.speed * dt / 0.33;
    c.speed += clamp(target - c.speed, -acc * dt, acc * dt);
    // Vorwärts
    if (c.phase === 'straight') {
      c.t += c.speed * dt;
      if (c.t >= c.len) { c.next = c.next || pickNext(c.a, c.b); carCorner(c); c.phase = 'corner'; c.t = 0; }
    } else {
      c.t += (c.speed * dt) / c.clen;
      if (c.t >= 1) { c.a = c.b; c.b = c.next; c.next = null; c.blink = 0; carSegment(c); c.phase = 'straight'; c.t = 0; }
    }
    const p = carPose(c);
    c.x = p.x; c.z = p.z; c.fwd = [p.fx, p.fz];
    c.mesh.position.set(p.x, 0, p.z);
    c.mesh.rotation.y = Math.atan2(p.fx, p.fz);
  }
}
const sameNode = (a, b) => a && b && a[0] === b[0] && a[1] === b[1];

// =====================================================================
// Ziel-Markierungen
// =====================================================================
function beam(color) {
  const root = new B.TransformNode('beam', scene);
  const m = new B.StandardMaterial('beamM', scene);
  m.emissiveColor = C3.FromHexString(color); m.diffuseColor = C3.Black(); m.alpha = 0.32; m.disableLighting = true; m.backFaceCulling = false;
  const cyl = B.MeshBuilder.CreateCylinder('beamC', { height: 60, diameterTop: 2.2, diameterBottom: 3.2, tessellation: 24, cap: B.Mesh.NO_CAP }, scene);
  cyl.material = m; cyl.position.y = 30; cyl.parent = root; cyl.applyFog = false;
  const ring = B.MeshBuilder.CreateTorus('beamR', { diameter: 4, thickness: 0.18, tessellation: 40 }, scene);
  const rm = m.clone('beamRM'); rm.alpha = 0.9; ring.material = rm; ring.parent = root; ring.position.y = 0.25;
  root.setEnabled(false);
  root.ring = ring;
  return root;
}
const targetBeam = beam('#ffc02e');
const raceStartBeam = beam('#3fd0ff');
const gate = (() => {
  const g = B.MeshBuilder.CreateTorus('gate', { diameter: 10, thickness: 0.4, tessellation: 48 }, scene);
  const m = new B.StandardMaterial('gateM', scene);
  m.emissiveColor = new C3(0.25, 0.85, 1); m.disableLighting = true; m.alpha = 0.85;
  g.material = m; g.rotation.x = Math.PI / 2; g.setEnabled(false);
  return g;
})();
// Trinkflaschen
const bottleMesh = (() => {
  const body = B.MeshBuilder.CreateCylinder('bottle', { height: 0.5, diameter: 0.2, tessellation: 12 }, scene);
  const cap = B.MeshBuilder.CreateCylinder('cap', { height: 0.1, diameter: 0.1 }, scene); cap.position.y = 0.3;
  const m = B.Mesh.MergeMeshes([body, cap], true);
  const mt = pbr('bottleM', '#25a4ff', 0.25); mt.emissiveColor = new C3(0.05, 0.25, 0.5);
  m.material = mt; m.setEnabled(false);
  return m;
})();
const bottles = world.bottles.map((b) => {
  const m = bottleMesh.createInstance('b');
  const y = world.inCity(b.x, b.z) && !world.onRoad(b.x, b.z) ? CURB : H(b.x, b.z);
  m.position.set(b.x, y + 0.9, b.z);
  return { ...b, y, mesh: m, cool: 0 };
});

// =====================================================================
// Spielerzustand
// =====================================================================
const player = {
  x: world.spawn.x, z: world.spawn.z, y: 0, heading: world.spawn.heading, steer: 0, lean: 0, pitch: 0,
  rider: newRider(save.bike), crashed: 0, fall: 0, safe: null, bump: 0, distAcc: 0, alt: 0, altV: 0, thrust: 0,
};
player.rider.bike = save.bike;
let mode = 'free'; // free | pickup | deliver | race
const cheat = { boost: false, stamina: false, god: false, rocket: false, fly: false, jump: false, size: 1, rainbow: false, time: 1, bowling: false, grav: 1, ghost: false, carFast: false, freeze: false };
let job = null, jobTimer = 0, damage = 0, jobsDone = 0, offer = null;
let race = null;
let camMode = 0; // 0 Verfolger, 1 Weit, 2 Helm, 3 Seite
const CAM_NAMES = ['Verfolger', 'Weit', 'Helm', 'Seite'];
let paused = true, started = false;

// =====================================================================
// Eingabe
// =====================================================================
const keys = new Set();
const touchIn = { left: false, right: false, pedal: false, brake: false, sprint: false };
addEventListener('keydown', (e) => {
  if (e.repeat) { if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault(); return; }
  keys.add(e.code);
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.code === 'Escape' || e.code === 'KeyP') { if (!$('bigmap').hidden) toggleMap(false); else setPaused(!paused); return; }
  if (paused) return;
  audio.init();
  if (e.code === 'KeyQ') shift(-1);
  if (e.code === 'KeyE') shift(1);
  if (e.code === 'KeyB') audio.bell();
  if (e.code === 'KeyC') cycleCam();
  if (e.code === 'KeyM') toggleMap();
  if (e.code === 'KeyR') respawn(false);
  if (e.code === 'Space' && cheat.jump && !cheat.fly && player.alt < 0.05 && !player.crashed) { player.altV = 7.5; audio.thump(0.3); }
  if (e.code === 'KeyJ') { if (offer) acceptOffer(); else requestJob(); }
  if (e.code === 'KeyN' && offer) requestJob();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
document.addEventListener('visibilitychange', () => { if (document.hidden && started) setPaused(true); });

function hold(id, key) {
  const el = $(id);
  const on = (e) => { e.preventDefault(); touchIn[key] = true; el.classList.add('on'); audio.init(); };
  const off = (e) => { e.preventDefault(); touchIn[key] = false; el.classList.remove('on'); };
  el.addEventListener('pointerdown', on); el.addEventListener('pointerup', off); el.addEventListener('pointercancel', off); el.addEventListener('pointerleave', off);
}
hold('tLeft', 'left'); hold('tRight', 'right'); hold('tPedal', 'pedal'); hold('tBrake', 'brake');
const tap = (id, fn) => $(id).addEventListener('pointerdown', (e) => { e.preventDefault(); audio.init(); fn(); });
tap('tSprint', () => { touchIn.sprint = !touchIn.sprint; $('tSprint').classList.toggle('on', touchIn.sprint); });
tap('tGearUp', () => shift(1)); tap('tGearDn', () => shift(-1));
tap('tBell', () => audio.bell()); tap('tCam', () => cycleCam()); tap('tMap', () => toggleMap());
tap('tMenu', () => setPaused(true));
tap('tJob', () => { if (offer) acceptOffer(); else requestJob(); });
$('bigmap').addEventListener('pointerdown', (e) => {
  // Admin: Klick auf die große Karte = dorthin teleportieren
  const cv = $('bigmapC'), r = cv.getBoundingClientRect();
  if (admin?.isAdmin() && e.target === cv) {
    const u = (e.clientX - r.left) / r.width, v = (e.clientY - r.top) / r.height;
    const x = (u - 0.5) * WORLD.size, z = (0.5 - v) * WORLD.size, lim = WORLD.size / 2 - 32;
    teleport(clamp(x, -lim, lim), clamp(z, -lim, lim));
    toast('🌀 Teleportiert!', 'info');
  }
  toggleMap(false);
});
$('offerOk').onclick = () => acceptOffer();
$('offerNo').onclick = () => requestJob();

function shift(d) {
  const bk = BIKES[player.rider.bike];
  const g = clamp(player.rider.gear + d, 0, bk.gears.length - 1);
  if (g !== player.rider.gear) { player.rider.gear = g; audio.click(); }
  if (shiftMode === 'auto') { shiftMode = 'manual'; setSetting('shift', 'manual'); $('shift').value = 'manual'; toast('Selbst schalten', 'info', 'Automatik im Menü wieder einschalten'); }
}
function cycleCam() { camMode = (camMode + 1) % CAM_NAMES.length; toast('📷 ' + CAM_NAMES[camMode], 'info'); }

// =====================================================================
// HUD-Helfer
// =====================================================================
let toastT = 0;
function toast(text, kind = 'info', small = '') {
  const t = $('toast');
  t.className = kind; t.innerHTML = text + (small ? `<small>${small}</small>` : '');
  void t.offsetWidth; t.classList.add('show');
  toastT = 2.4;
}
const fmtMoney = (n) => `${Math.round(n).toLocaleString('de-DE')} €`;
function addMoney(n) { save.money += n; persist(); $('money').textContent = fmtMoney(save.money); }

// =====================================================================
// Aufträge
// =====================================================================
const jobRand = rng(Date.now() & 0xffff);
function requestJob() {
  if (mode === 'race') { toast('Erst das Rennen beenden', 'bad'); return; }
  if (mode === 'pickup' || mode === 'deliver') { toast('Du hast schon einen Auftrag', 'info', `${job.item} → ${job.to.name}`); return; }
  offer = makeJob(world, jobsDone, jobRand);
  $('offerText').innerHTML = `${offer.item}${offer.fragile ? ' <b style="color:#ff9a7a">(zerbrechlich!)</b>' : ''}<br>von <b>${offer.from.name}</b><br>nach <b>${offer.to.name}</b><br>⏱ ${offer.time} s · 💶 ${offer.pay} €${offer.far ? ' · weit draußen' : ''}`;
  $('offer').hidden = false;
}
function acceptOffer() {
  if (!offer) return;
  job = offer; offer = null; $('offer').hidden = true;
  mode = 'pickup'; damage = 0;
  toast('📦 Abholen bei', 'info', job.from.name);
  audio.ding();
}
function cancelJob() {
  job = null; mode = 'free'; targetBeam.setEnabled(false); rig.pkg.setEnabled(false);
}
function startRace() {
  if (mode !== 'free') return;
  race = { cp: 0, t: 0, start: true };
  mode = 'race';
  toast('🏁 Zeitfahren!', 'good', 'Fahre durch alle 12 Tore');
  audio.ding();
}

function updateMissions(dt) {
  const px = player.x, pz = player.z, spd = player.rider.speed;
  // Zeitfahr-Start
  const rs = world.raceStart;
  raceStartBeam.setEnabled(mode === 'free');
  if (mode === 'free' && Math.hypot(px - rs.x, pz - rs.z) < 5) startRace();
  let tgt = null;
  if (mode === 'pickup') {
    tgt = job.from;
    if (Math.hypot(px - tgt.x, pz - tgt.z) < 4.5 && spd < 4) {
      mode = 'deliver'; jobTimer = 0; rig.pkg.setEnabled(!save.up.basket);
      if (rig.basket) rig.pkg.setEnabled(false);
      toast('Abgeholt! ' + job.item, 'good', 'Bring es zu ' + job.to.name); audio.ding();
    }
  } else if (mode === 'deliver') {
    tgt = job.to; jobTimer += dt;
    if (Math.hypot(px - tgt.x, pz - tgt.z) < 4.5 && spd < 4) {
      const r = jobReward(job, jobTimer, damage);
      addMoney(r.total); save.jobs++; jobsDone++; persist();
      toast(`+${r.total} €`, r.total > 0 ? 'good' : 'bad', r.late ? 'Zu spät – nur halber Lohn' : damage > 0 ? `Beschädigt (−${Math.round(damage * 100)} %)` : `Pünktlich! Bonus ${r.bonus} €`);
      audio.coins();
      cancelJob();
    }
  } else if (mode === 'race') {
    race.t += dt;
    const cp = world.checkpoints[race.cp];
    tgt = cp;
    if (Math.hypot(px - cp.x, pz - cp.z) < 6.5) {
      race.cp++; audio.ding();
      if (race.cp >= world.checkpoints.length) {
        const best = save.bestRace;
        const reward = raceReward(race.t, best);
        if (!best || race.t < best) save.bestRace = race.t;
        addMoney(reward); persist();
        toast(`🏁 ${fmtTime(race.t)}`, 'good', `${!best || race.t < best ? 'Neuer Rekord! ' : ''}+${reward} €`);
        audio.coins();
        mode = 'free'; race = null; gate.setEnabled(false);
      } else toast(`Tor ${race.cp}/${world.checkpoints.length}`, 'info', fmtTime(race.t));
    }
  }
  // Marker
  if (tgt && mode !== 'race') {
    targetBeam.setEnabled(true);
    const y = world.inCity(tgt.x, tgt.z) && !world.onRoad(tgt.x, tgt.z) ? CURB : H(tgt.x, tgt.z);
    targetBeam.position.set(tgt.x, y, tgt.z);
    targetBeam.ring.scaling.setAll(1 + 0.12 * Math.sin(performance.now() / 200));
  } else targetBeam.setEnabled(false);
  if (mode === 'race') {
    const cp = world.checkpoints[race.cp], nx = world.checkpoints[(race.cp + 1) % world.checkpoints.length];
    gate.setEnabled(true); gate.position.set(cp.x, H(cp.x, cp.z) + 0.2, cp.z);
    gate.rotation.set(0, Math.atan2(nx.x - cp.x, nx.z - cp.z) + Math.PI / 2, Math.PI / 2);
  }
  raceStartBeam.position.set(rs.x, H(rs.x, rs.z), rs.z);
  // HUD
  const mis = $('mission');
  if (mode === 'free') {
    mis.hidden = false;
    $('misTitle').textContent = 'Freie Fahrt';
    $('misText').textContent = isTouch ? '📦 = Lieferauftrag · Blauer Strahl = Zeitfahren' : 'J = Lieferauftrag · Blauer Strahl = Zeitfahren';
    $('misTime').textContent = save.bestRace ? `Rekord ${fmtTime(save.bestRace)}` : '';
    $('misTime').className = '';
  } else if (mode === 'race') {
    mis.hidden = false;
    $('misTitle').textContent = `🏁 Zeitfahren – Tor ${race.cp + 1}/${world.checkpoints.length}`;
    $('misText').textContent = save.bestRace ? `Rekord ${fmtTime(save.bestRace)}` : 'Erste Runde!';
    $('misTime').textContent = fmtTime(race.t); $('misTime').className = save.bestRace && race.t > save.bestRace ? 'late' : '';
  } else {
    mis.hidden = false;
    $('misTitle').textContent = mode === 'pickup' ? `📦 Abholen: ${job.from.name}` : `${job.item} → ${job.to.name}`;
    $('misText').textContent = mode === 'pickup' ? `${job.item} · ${job.pay} €` : damage > 0 ? `Schaden ${Math.round(damage * 100)} %` : job.fragile ? 'Zerbrechlich – nicht stürzen!' : 'Langsam an der Markierung anhalten';
    if (mode === 'deliver') { const left = job.time - jobTimer; $('misTime').textContent = left >= 0 ? `${Math.ceil(left)} s` : `+${Math.floor(-left)} s zu spät`; $('misTime').className = left < 10 ? 'late' : ''; }
    else { $('misTime').textContent = `${job.time} s`; $('misTime').className = ''; }
  }
  // Navi-Pfeil
  const nav = $('nav');
  if (tgt) {
    nav.hidden = false;
    const ang = wrapA(Math.atan2(tgt.x - px, tgt.z - pz) - player.heading);
    $('navArrow').style.transform = `rotate(${ang - Math.PI / 2}rad)`;
    const d = Math.hypot(tgt.x - px, tgt.z - pz);
    $('navDist').textContent = d > 1000 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d)} m`;
  } else nav.hidden = true;
  return tgt;
}

// =====================================================================
// Fahrphysik (Spieler)
// =====================================================================
function groundY(x, z) {
  if (Math.abs(x) < cityWide && Math.abs(z) < cityWide) return world.onRoad(x, z) ? 0 : CURB;
  return H(x, z);
}
function respawn(crash) {
  const s = player.safe || { x: world.spawn.x, z: world.spawn.z, heading: world.spawn.heading };
  player.x = s.x; player.z = s.z; player.heading = s.heading;
  player.alt = 0; player.altV = 0;
  player.rider = { ...player.rider, speed: 0, cadence: 0 };
  player.steer = 0; player.lean = 0; player.crashed = 0; player.fall = 0;
  attachRag();
  if (!crash) toast('Zurück auf der Straße', 'info');
}
function crash(reason) {
  if (player.crashed) return;
  if (cheat.god) { player.rider.speed = 0; if (reason.includes('Wasser')) respawn(false); return; }
  player.crashed = 3.4; player.fallDir = player.steer >= 0 ? 1 : -1;
  startRagdoll(Math.abs(player.rider.speed));
  audio.crash();
  if (navigator.vibrate) navigator.vibrate(120);
  let extra = '';
  if (mode === 'deliver') {
    const d = save.up.basket ? 0 : job.fragile ? 0.5 : 0.25;
    damage = Math.min(1, damage + d);
    if (d) extra = `${job.item} beschädigt (${Math.round(damage * 100)} %)`;
  }
  toast('💥 ' + reason, 'bad', extra);
}

const FIXED = 1 / 60;
let acc = 0;
function physics(dt) {
  const r = player.rider;
  const bk = BIKES[r.bike];
  if (player.crashed > 0) {
    player.crashed -= dt;
    player.fall = Math.min(1, player.fall + dt * 3);
    player.rider = { ...r, speed: r.speed * Math.max(0, 1 - dt * 4), cadence: 0 };
    if (player.crashed <= 0) respawn(true);
    return;
  }
  const kb = (a, b) => keys.has(a) || keys.has(b);
  const pedal = kb('KeyW', 'ArrowUp') || touchIn.pedal ? 1 : 0;
  const brake = kb('KeyS', 'ArrowDown') || touchIn.brake ? 1 : 0;
  const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight') || touchIn.sprint;
  const steerIn = (kb('KeyD', 'ArrowRight') || touchIn.right ? 1 : 0) - (kb('KeyA', 'ArrowLeft') || touchIn.left ? 1 : 0);

  // Untergrund
  const city = world.inCity(player.x, player.z);
  const road = world.onRoad(player.x, player.z);
  const surface = road ? 1 : city ? 1.3 : bk.offroad ? 2.2 : 4.5;
  // Steigung
  const fx = Math.sin(player.heading), fz = Math.cos(player.heading);
  const h1 = groundY(player.x + fx * 0.8, player.z + fz * 0.8), h0 = groundY(player.x - fx * 0.8, player.z - fz * 0.8);
  let slope = clamp((h1 - h0) / 1.6, -0.4, 0.4);
  if (Math.abs(h1 - h0) > 0.1 && Math.abs(h1 - h0) < 0.2 && city) slope = 0; // Bordstein: keine Steigung
  if (shiftMode === 'auto' && pedal) {
    player.shiftCool = (player.shiftCool || 0) - dt;
    if (player.shiftCool <= 0) { const g = autoGear(Math.max(r.speed, 0), bk, r.gear); if (g !== r.gear) { r.gear = g; player.shiftCool = 0.45; audio.click(); } }
  }
  const before = r.speed;
  player.rider = stepRider(r, { pedal, brake, sprint }, dt, { slope: slope / Math.sqrt(1 + slope * slope), surface, up: save.up, boost: cheat.boost ? 3 : 1 });
  if (cheat.stamina) player.rider.stamina = 1;
  // Admin: Raketen-Antrieb (Shift / Sprint)
  player.thrust = cheat.rocket && sprint ? 1 : 0;
  if (player.thrust) player.rider.speed = Math.min(45, player.rider.speed + 16 * dt);
  // Admin: Fliegen (Leertaste hoch, X runter) und Hüpfen
  const upIn = keys.has('Space') || flyBtns.state.up, downIn = keys.has('KeyX') || flyBtns.state.down;
  if (cheat.fly) {
    const vy = (upIn ? 7 : 0) - (downIn ? 7 : 0);
    player.altV = lerp(player.altV, vy, 1 - Math.exp(-dt * 4));
  } else player.altV -= 9.81 * (cheat.grav || 1) * dt;
  player.alt = Math.max(0, Math.min(250, player.alt + player.altV * dt));
  if (player.alt <= 0 && player.altV < 0) { if (player.altV < -6 && !cheat.fly) { player.bump = 0.12; audio.thump(0.5); } player.altV = 0; }
  const high = player.alt > 1.2;
  const v = player.rider.speed;
  // Lenkung
  const target = steerIn * maxSteer(Math.abs(v), bk);
  player.steer += clamp(target - player.steer, -2.2 * dt, 2.2 * dt);
  const wobble = Math.abs(v) < 2.5 && Math.abs(v) > 0.2 ? Math.sin(performance.now() / 260) * 0.05 * (2.5 - Math.abs(v)) : 0;
  const steerEff = player.steer + wobble;
  const curv = Math.tan(steerEff) / rig.wb;
  player.heading = wrapA(player.heading + v * curv * dt);
  // Kurvenlage
  const leanT = clamp(leanAngle(Math.max(0, v), curv), -0.75, 0.75);
  player.lean = lerp(player.lean, leanT, 1 - Math.exp(-dt * 8));
  // Bewegen
  let nx = player.x + Math.sin(player.heading) * v * dt, nz = player.z + Math.cos(player.heading) * v * dt;
  // Bordstein: schnell und schräg drauf = Sturz, sonst nur ein Hüpfer
  const gyOld = groundY(player.x, player.z), gyNew = groundY(nx, nz);
  if (high) { /* in der Luft: keine Hindernisse */ } else if (gyNew - gyOld > 0.1 && city) { player.bump = 0.12; audio.thump(0.4); if (v > 9.5) { crash('Über den Bordstein gestürzt'); return; } }
  if (!high && gyOld - gyNew > 0.1 && city) { player.bump = 0.08; audio.thump(0.3); }
  // Häuser
  const hb = high ? { hit: false } : collideBuildings(world, nx, nz, 0.45);
  if (hb.hit) { nx = hb.x; nz = hb.z; if (v > 4.5) { crash('Gegen die Hauswand!'); return; } player.rider.speed = Math.min(player.rider.speed, 0.5); }
  const hc = high ? { hit: false } : collideCircles(nx, nz, 0.35);
  if (hc.hit) { nx = hc.x; nz = hc.z; if (v > 4.5) { crash('Gegen ein Hindernis!'); return; } player.rider.speed = Math.min(player.rider.speed, 0.5); }
  // Autos
  for (const c of high || cheat.ghost ? [] : cars) {
    if (c.fly) continue;
    const rx = nx - c.x, rz = nz - c.z;
    const along = rx * c.fwd[0] + rz * c.fwd[1], lat = rx * c.fwd[1] - rz * c.fwd[0];
    if (Math.abs(along) < 2.5 && Math.abs(lat) < 1.25) {
      const rel = Math.hypot(Math.sin(player.heading) * v - c.fwd[0] * c.speed, Math.cos(player.heading) * v - c.fwd[1] * c.speed);
      if (cheat.bowling) { bowl(c, v); continue; }
      if (rel > 3) { crash('Vom Auto erwischt!'); c.speed = 0; return; }
      // seitlich wegschieben
      const s = Math.sign(lat) || 1;
      nx = c.x + c.fwd[0] * along + c.fwd[1] * s * 1.25;
      nz = c.z + c.fwd[1] * along - c.fwd[0] * s * 1.25;
      player.rider.speed *= 0.5;
    }
  }
  // Weltrand
  const lim = WORLD.size / 2 - 30;
  if (Math.abs(nx) > lim || Math.abs(nz) > lim) { nx = clamp(nx, -lim, lim); nz = clamp(nz, -lim, lim); player.rider.speed *= 0.5; }
  const dist = Math.hypot(nx - player.x, nz - player.z);
  player.x = nx; player.z = nz;
  // Über eine rote Ampel gefahren?
  const ix = Math.round((nx + CITY_HALF) / WORLD.block), iz = Math.round((nz + CITY_HALF) / WORLD.block);
  const inX = ix >= 0 && iz >= 0 && ix < WORLD.grid && iz < WORLD.grid && Math.abs(nx - streetPos(ix)) < WORLD.road / 2 && Math.abs(nz - streetPos(iz)) < WORLD.road / 2;
  if (inX && !player.inX && !high && Math.abs(v) > 2) {
    const axis = Math.abs(Math.sin(player.heading)) > Math.abs(Math.cos(player.heading)) ? 'x' : 'z';
    if (sigState(axis) === 'r') toast('🚦 Rote Ampel!', 'bad', 'Bei Rot musst du warten');
  }
  player.inX = inX;
  player.distAcc += dist;
  if (player.distAcc > 100) { save.km += player.distAcc / 1000; player.distAcc = 0; persist(); }
  player.y = groundY(nx, nz) + player.alt;
  player.pitch = lerp(player.pitch, player.alt > 0.3 ? -player.altV * 0.04 : Math.atan(slope), 1 - Math.exp(-dt * 10));
  // Wasser
  if (!high && player.y < WATER - 0.35) { crash('Ins Wasser gefallen!'); return; }
  // Sicherer Punkt zum Zurücksetzen
  if (road && Math.abs(v) > 1) {
    player.safeT = (player.safeT || 0) + dt;
    if (player.safeT > 1) { player.safeT = 0; player.safe = { x: player.x, z: player.z, heading: player.heading }; }
  }
  // Harte Bremsung bei Tempo + Lenken: Rutschen/Sturz im Gelände
  if (!high && !cheat.rocket && !road && !city && Math.abs(player.lean) > 0.6 && v > 8 && !bk.offroad) crash('Im Gras weggerutscht');
  player.braking = brake && Math.abs(before) > 3;
  player.offroad = !road && !city;
  player.pedal = pedal;
  // Trinkflaschen
  for (const b of bottles) {
    if (b.cool > 0) continue;
    if (Math.hypot(b.x - nx, b.z - nz) < 2) {
      b.cool = 60; b.mesh.setEnabled(false);
      player.rider.stamina = Math.min(1, player.rider.stamina + 0.6);
      toast('💧 Erfrischt!', 'good', '+60 % Ausdauer'); audio.drink();
    }
  }
}

// =====================================================================
// Kamera
// =====================================================================
const camPos = new V3(player.x, 3, player.z - 6), camLook = new V3();
let shake = 0;
function updateCamera(dt) {
  const fx = Math.sin(player.heading), fz = Math.cos(player.heading);
  const p = rd.on ? V3.Lerp(bikeRoot.position, rag.position.subtract(new V3(0, 0.9, 0)), 0.5) : bikeRoot.position;
  const v = player.rider.speed;
  let want, look;
  if (camMode === 2) {
    // Helm-Kamera: am Kopf des Fahrers
    const hw = rig.headM.getAbsolutePosition();
    camera.position.copyFrom(hw.add(new V3(fx * 0.12, 0.08, fz * 0.12)));
    const tgt = camera.position.add(new V3(fx * 10, -1.4 + Math.tan(player.pitch) * 10, fz * 10));
    camera.upVector = new V3(Math.cos(player.heading) * Math.sin(player.lean) * 0.6, 1, -Math.sin(player.heading) * Math.sin(player.lean) * 0.6).normalize();
    camera.setTarget(tgt);
    camera.fov = 1.15;
    camPos.copyFrom(camera.position);
    return;
  }
  camera.upVector = V3.Up();
  if (camMode === 3) {
    const rx = Math.cos(player.heading), rz = -Math.sin(player.heading);
    want = new V3(p.x + rx * 4.2 + fx * 0.6, p.y + 1.3, p.z + rz * 4.2 + fz * 0.6);
    look = new V3(p.x, p.y + 0.8, p.z);
  } else {
    const S = bikeRoot.scaling.x; // Admin: Riesen-/Mini-Rad
    const back = (rd.on ? 3.5 : 0) + (camMode === 1 ? 8.5 + v * 0.15 : 3.6 + v * 0.06) * Math.max(0.6, S) + Math.min(v, 45) * (cheat.rocket ? 0.05 : 0), up = (camMode === 1 ? 3.6 : 1.75) * Math.max(0.5, S);
    want = new V3(p.x - fx * back, p.y + up, p.z - fz * back);
    const gy = groundY(want.x, want.z) + 0.6;
    if (want.y < gy) want.y = gy;
    look = new V3(p.x + fx * 2.5 * S, p.y + 0.9 * S, p.z + fz * 2.5 * S);
  }
  // Kamera nicht in Häusern
  const hb = collideBuildings(world, want.x, want.z, 0.4);
  if (hb.hit) { want.x = lerp(want.x, p.x, 0.6); want.z = lerp(want.z, p.z, 0.6); }
  const k = 1 - Math.exp(-dt * (camMode === 3 ? 6 : 5.5));
  B.Vector3.LerpToRef(camPos, want, k, camPos);
  B.Vector3.LerpToRef(camLook, look, 1 - Math.exp(-dt * 12), camLook);
  shake = Math.max(0, shake - dt * 2);
  const bumpy = player.offroad ? Math.min(1, v / 10) * 0.05 : 0;
  camera.position.set(camPos.x + (Math.random() - 0.5) * (shake + bumpy), camPos.y + (Math.random() - 0.5) * (shake + bumpy), camPos.z);
  camera.setTarget(camLook);
  camera.fov = lerp(camera.fov, 0.95 + Math.min(0.25, v * 0.012), 0.05);
}

// =====================================================================
// Minikarte
// =====================================================================
const MAP_SCALE = 0.5; // px pro m im Offscreen-Bild
const mapImg = document.createElement('canvas');
mapImg.width = mapImg.height = WORLD.size * MAP_SCALE;
{
  const c = mapImg.getContext('2d'), S = MAP_SCALE, o = WORLD.size / 2;
  const img = c.createImageData(mapImg.width, mapImg.height);
  for (let j = 0; j < mapImg.height; j++) for (let i = 0; i < mapImg.width; i++) {
    const x = i / S - o, z = o - j / S;
    const h = world.inCity(x, z) ? 0 : H(x, z), k = (j * mapImg.width + i) * 4;
    if (h < WATER) { img.data[k] = 60; img.data[k + 1] = 120; img.data[k + 2] = 170; }
    else { const t = clamp(h / 60, 0, 1); img.data[k] = 86 + t * 70; img.data[k + 1] = 130 + t * 30; img.data[k + 2] = 74 + t * 40; }
    img.data[k + 3] = 255;
  }
  c.putImageData(img, 0, 0);
  const P = (x, z) => [(x + o) * S, (o - z) * S];
  c.fillStyle = '#6b6b6b';
  c.fillRect(...P(-CITY_HALF - 6, CITY_HALF + 6), (CITY_HALF * 2 + 12) * S, (CITY_HALF * 2 + 12) * S);
  c.fillStyle = '#cfc7b8';
  for (let i = 0; i < WORLD.grid - 1; i++) for (let j = 0; j < WORLD.grid - 1; j++) {
    const x0 = streetPos(i) + 5, z1 = streetPos(j + 1) - 5;
    c.fillRect(...P(x0, z1), (WORLD.block - 10) * S, (WORLD.block - 10) * S);
  }
  c.fillStyle = '#9a8f80';
  for (const b of world.buildings) c.fillRect(...P(b.x - b.w / 2, b.z + b.d / 2), b.w * S, b.d * S);
  c.strokeStyle = '#7a7a7a'; c.lineWidth = WORLD.country * S + 1; c.lineJoin = 'round';
  const poly = (pts, closed) => { c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo : c.moveTo).call(c, ...P(p[0], p[2]))); if (closed) c.closePath(); c.stroke(); };
  poly(world.loopPts, true); for (const cp of world.connPts) poly(cp, false);
  c.fillStyle = '#d98e3a';
  for (const f of world.farms) { c.beginPath(); c.arc(...P(f.hx, f.hz), 4, 0, 7); c.fill(); }
}
const mm = $('minimap'), mmc = mm.getContext('2d');
function drawMinimap(tgt) {
  const W = mm.width, R = 220; // Radius in m
  const s = (W / 2) / R;
  mmc.save();
  mmc.clearRect(0, 0, W, W);
  mmc.beginPath(); mmc.arc(W / 2, W / 2, W / 2, 0, 7); mmc.clip();
  mmc.translate(W / 2, W / 2);
  mmc.rotate(player.heading);
  const o = WORLD.size / 2;
  mmc.scale(s / MAP_SCALE, s / MAP_SCALE);
  mmc.drawImage(mapImg, -(player.x + o) * MAP_SCALE, -(o - player.z) * MAP_SCALE);
  mmc.restore();
  mmc.save(); mmc.beginPath(); mmc.arc(W / 2, W / 2, W / 2, 0, 7); mmc.clip();
  const toMap = (x, z) => {
    const dx = x - player.x, dz = z - player.z;
    const c = Math.cos(player.heading), sn = Math.sin(player.heading);
    return [W / 2 + (dx * c - dz * sn) * s, W / 2 - (dx * sn + dz * c) * s];
  };
  for (const c of cars) { const [x, y] = toMap(c.x, c.z); mmc.fillStyle = '#fff'; mmc.fillRect(x - 2, y - 2, 4, 4); }
  if (mode === 'free') { const [x, y] = toMap(world.raceStart.x, world.raceStart.z); mmc.fillStyle = '#3fd0ff'; mmc.beginPath(); mmc.arc(x, y, 5, 0, 7); mmc.fill(); }
  if (tgt) {
    let [x, y] = toMap(tgt.x, tgt.z);
    const dx = x - W / 2, dy = y - W / 2, d = Math.hypot(dx, dy);
    if (d > W / 2 - 8) { x = W / 2 + dx / d * (W / 2 - 8); y = W / 2 + dy / d * (W / 2 - 8); }
    mmc.fillStyle = mode === 'race' ? '#3fd0ff' : '#ffc02e'; mmc.strokeStyle = '#000'; mmc.lineWidth = 2;
    mmc.beginPath(); mmc.arc(x, y, 7, 0, 7); mmc.fill(); mmc.stroke();
  }
  mmc.restore();
  mmc.fillStyle = '#ff4a3a'; mmc.strokeStyle = '#fff'; mmc.lineWidth = 2;
  mmc.beginPath(); mmc.moveTo(W / 2, W / 2 - 10); mmc.lineTo(W / 2 + 7, W / 2 + 8); mmc.lineTo(W / 2, W / 2 + 4); mmc.lineTo(W / 2 - 7, W / 2 + 8); mmc.closePath(); mmc.fill(); mmc.stroke();
}
function toggleMap(force) {
  const el = $('bigmap');
  el.hidden = force === undefined ? !el.hidden : !force;
  if (el.hidden) return;
  const c = $('bigmapC').getContext('2d'), W = 800, s = W / WORLD.size, o = WORLD.size / 2;
  c.drawImage(mapImg, 0, 0, W, W);
  const P = (x, z) => [(x + o) * s, (o - z) * s];
  const dot = (x, z, col, r = 7) => { c.fillStyle = col; c.strokeStyle = '#000'; c.lineWidth = 2; c.beginPath(); c.arc(...P(x, z), r, 0, 7); c.fill(); c.stroke(); };
  c.font = 'bold 13px system-ui'; c.textAlign = 'center';
  for (const sh of world.shops) { dot(sh.x, sh.z, '#ffffff', 4); }
  for (const f of world.farms) { const [x, y] = P(f.hx, f.hz); c.fillStyle = '#fff'; c.fillText(f.name, x, y - 9); }
  dot(world.raceStart.x, world.raceStart.z, '#3fd0ff', 8);
  const [rx, ry] = P(world.raceStart.x, world.raceStart.z); c.fillStyle = '#3fd0ff'; c.fillText('🏁 Zeitfahren', rx, ry - 12);
  if (job) dot(mode === 'pickup' ? job.from.x : job.to.x, mode === 'pickup' ? job.from.z : job.to.z, '#ffc02e', 9);
  if (race) { const cp = world.checkpoints[race.cp]; dot(cp.x, cp.z, '#3fd0ff', 9); }
  const [px, py] = P(player.x, player.z);
  c.save(); c.translate(px, py); c.rotate(player.heading);
  c.fillStyle = '#ff4a3a'; c.strokeStyle = '#fff'; c.lineWidth = 2;
  c.beginPath(); c.moveTo(0, -12); c.lineTo(8, 9); c.lineTo(0, 5); c.lineTo(-8, 9); c.closePath(); c.fill(); c.stroke();
  c.restore();
}

// =====================================================================
// Ton (WebAudio, synthetisch)
// =====================================================================
const audio = (() => {
  let ac = null, master, wind, windGain, tireGain, rainGain, brakeOsc, brakeGain, engGain, engOsc, noiseBuf;
  let tickPhase = 0, pedalPhase = 0;
  function init() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch { return; }
    master = ac.createGain(); master.gain.value = 0.8; master.connect(ac.destination);
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const loopNoise = (type, freq, q) => {
      const s = ac.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
      const f = ac.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ac.createGain(); g.gain.value = 0;
      s.connect(f); f.connect(g); g.connect(master); s.start();
      return { g, f };
    };
    ({ g: windGain, f: wind } = loopNoise('bandpass', 500, 0.6));
    ({ g: tireGain } = loopNoise('lowpass', 900, 0.8));
    ({ g: rainGain } = loopNoise('highpass', 2200, 0.3));
    brakeOsc = ac.createOscillator(); brakeOsc.type = 'triangle'; brakeOsc.frequency.value = 2900;
    brakeGain = ac.createGain(); brakeGain.gain.value = 0; brakeOsc.connect(brakeGain); brakeGain.connect(master); brakeOsc.start();
    engOsc = ac.createOscillator(); engOsc.type = 'sawtooth'; engOsc.frequency.value = 52;
    const ef = ac.createBiquadFilter(); ef.type = 'lowpass'; ef.frequency.value = 260;
    engGain = ac.createGain(); engGain.gain.value = 0; engOsc.connect(ef); ef.connect(engGain); engGain.connect(master); engOsc.start();
  }
  function burst(dur, freq, vol, type = 'highpass') {
    if (!ac) return;
    const s = ac.createBufferSource(); s.buffer = noiseBuf;
    const f = ac.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = ac.createGain(); const t = ac.currentTime;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(master); s.start(t, Math.random()); s.stop(t + dur + 0.02);
  }
  function tone(freq, start, dur, vol, type = 'sine') {
    if (!ac) return;
    const o = ac.createOscillator(); o.type = type; o.frequency.value = freq;
    const g = ac.createGain(); const t = ac.currentTime + start;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
  }
  return {
    init,
    update(dt, v, pedaling, braking, offroad, carDist) {
      if (!ac || paused) { if (ac) { windGain.gain.value = 0; tireGain.gain.value = 0; rainGain.gain.value = 0; brakeGain.gain.value = 0; engGain.gain.value = 0; } return; }
      const sp = Math.abs(v);
      windGain.gain.setTargetAtTime(Math.min(0.22, (sp / 14) ** 2 * 0.22), ac.currentTime, 0.1);
      wind.frequency.setTargetAtTime(350 + sp * 40, ac.currentTime, 0.2);
      tireGain.gain.setTargetAtTime(Math.min(offroad ? 0.25 : 0.05, sp * (offroad ? 0.03 : 0.006)), ac.currentTime, 0.1);
      brakeGain.gain.setTargetAtTime(braking && sp > 3 ? Math.min(0.03, sp * 0.003) : 0, ac.currentTime, 0.04);
      rainGain.gain.setTargetAtTime(weather === 'rain' ? 0.1 : 0, ac.currentTime, 0.5);
      engGain.gain.setTargetAtTime(carDist < 40 ? 0.09 * (1 - carDist / 40) : 0, ac.currentTime, 0.2);
      // Freilauf-Ratschen beim Rollen
      if (!pedaling && sp > 0.6) {
        tickPhase += dt * (sp / (2 * Math.PI * 0.35)) * 24;
        while (tickPhase > 1) { tickPhase -= 1; burst(0.012, 5200, 0.05); }
      }
      // Kette beim Treten (leises Schnurren pro Kurbelumdrehung)
      if (pedaling && sp > 0.3) {
        pedalPhase += dt * Math.max(1, player.rider.cadence / 60) * 2;
        while (pedalPhase > 1) { pedalPhase -= 1; burst(0.05, 1800, 0.018, 'bandpass'); }
      }
    },
    bell() { init(); for (const k of [0, 0.16]) { tone(2150, k, 0.9, 0.18); tone(3230, k, 0.6, 0.07); } },
    click() { burst(0.03, 3000, 0.12, 'bandpass'); },
    thump(v) { burst(0.12, 300, v, 'lowpass'); },
    crash() { burst(0.5, 600, 0.6, 'lowpass'); burst(0.25, 2500, 0.3); tone(90, 0, 0.3, 0.4, 'triangle'); },
    ding() { tone(880, 0, 0.25, 0.15); tone(1320, 0.1, 0.35, 0.15); },
    coins() { [988, 1319, 1568, 1976].forEach((f, i) => tone(f, i * 0.07, 0.3, 0.12, 'triangle')); },
    drink() { [400, 520, 660].forEach((f, i) => tone(f, i * 0.06, 0.15, 0.1)); },
    honk(d) { const v = Math.max(0.03, 0.2 - d / 200); tone(370, 0, 0.35, v, 'square'); tone(466, 0, 0.35, v * 0.8, 'square'); },
  };
})();

// =====================================================================
// Menü, Laden, Einstellungen
// =====================================================================
function renderMenu() {
  $('mMoney').textContent = fmtMoney(save.money);
  $('mKm').textContent = `${save.km.toFixed(1).replace('.', ',')} km`;
  $('mJobs').textContent = save.jobs;
  $('money').textContent = fmtMoney(save.money);
  const bl = $('bikes'); bl.innerHTML = '';
  for (const id of BIKE_ORDER) {
    const b = BIKES[id], own = save.owned.includes(id), sel = save.bike === id;
    const el = document.createElement('div');
    el.className = 'item' + (sel ? ' sel' : '');
    el.innerHTML = `<i style="background:${save.colors[id] || b.color}"></i><div><b>${b.name}</b><small>${b.desc} · ${b.mass} kg</small></div>`;
    const btn = document.createElement('button');
    if (sel) { btn.textContent = 'Gewählt'; btn.disabled = true; btn.className = 'ghost'; }
    else if (own) { btn.textContent = 'Fahren'; btn.className = 'ghost'; btn.onclick = () => { selectBike(id); }; }
    else { btn.textContent = `${b.price} €`; btn.disabled = save.money < b.price; btn.onclick = () => { save.money -= b.price; save.owned.push(id); selectBike(id); }; }
    el.append(btn); bl.append(el);
  }
  const ul = $('upgrades'); ul.innerHTML = '';
  for (const [k, u] of Object.entries(UPGRADES)) {
    const lv = save.up[k] || 0, cost = u.cost(lv);
    const el = document.createElement('div'); el.className = 'item';
    el.innerHTML = `<div><b>${u.name}</b><small>${u.desc}${u.max > 1 ? ` · Stufe ${lv}/${u.max}` : ''}</small></div>`;
    const btn = document.createElement('button');
    if (lv >= u.max) { btn.textContent = '✔'; btn.disabled = true; btn.className = 'ghost'; }
    else { btn.textContent = `${cost} €`; btn.disabled = save.money < cost; btn.onclick = () => { save.money -= cost; save.up[k] = lv + 1; persist(); if (k === 'basket') buildBike(save.bike); renderMenu(); }; }
    el.append(btn); ul.append(el);
  }
  $('color').value = save.colors[save.bike] || BIKES[save.bike].color;
}
function selectBike(id) {
  save.bike = id; persist();
  const gear = Math.min(player.rider.gear, BIKES[id].gears.length - 1);
  player.rider = { ...player.rider, bike: id, gear };
  buildBike(id);
  if (mode === 'deliver') rig.pkg.setEnabled(!save.up.basket);
  renderMenu();
}
$('color').addEventListener('input', () => { save.colors[save.bike] = $('color').value; persist(); frameMat.albedoColor = C3.FromHexString($('color').value).toLinearSpace(); });
$('color').addEventListener('change', renderMenu);
for (const b of document.querySelectorAll('.tabs button')) b.onclick = () => {
  for (const o of document.querySelectorAll('.tabs button')) o.classList.toggle('sel', o === b);
  for (const t of ['shop', 'settings', 'help']) $('tab-' + t).hidden = t !== b.dataset.tab;
};
$('quality').value = QUAL; $('daytime').value = daytime; $('shift').value = shiftMode; $('traffic').value = String(trafficCount);
$('quality').onchange = () => { setSetting('quality', $('quality').value); if (confirm('Für die neue Grafik-Stufe muss die Seite neu laden. Jetzt neu laden?')) location.reload(); };
$('weather').value = weather; $('look').value = look;
$('weather').onchange = () => { weather = $('weather').value; setSetting('weather', weather); applyWeather(); };
$('look').onchange = () => { look = $('look').value; setSetting('look', look); applyLook(); };
$('daytime').onchange = () => { daytime = $('daytime').value; setSetting('daytime', daytime); applyLook(); applyDaytime(); };
$('shift').onchange = () => { shiftMode = $('shift').value; setSetting('shift', shiftMode); };
$('traffic').onchange = () => { trafficCount = Number($('traffic').value); setSetting('traffic', trafficCount); spawnCars(trafficCount); };

function setPaused(p) {
  paused = p;
  $('menu').hidden = !p;
  $('hud').hidden = p;
  $('touch').hidden = p || !isTouch;
  if (p) { keys.clear(); for (const k of Object.keys(touchIn)) if (k !== 'sprint') touchIn[k] = false; renderMenu(); $('play').textContent = started ? '▶ Weiterfahren' : '▶ Losfahren'; }
}
$('play').onclick = () => { audio.init(); started = true; setPaused(false); if (save.km < 0.05 && !save.jobs) toast('Los geht\'s! 🚲', 'info', isTouch ? 'TRETEN halten, mit ◀ ▶ lenken' : 'W = treten, A/D = lenken'); };

// =====================================================================
// Realismus: Sturz-Puppe, Wetter & Regen, Film-Look, Fußgänger
// =====================================================================
// ---------- Sturz: Fahrer fliegt vom Rad, überschlägt sich und bleibt liegen ----------
const rd = { on: false, vel: new V3(), ang: new V3(), t: 0, calm: 0 };
const _sc = new V3(), _rq = new Q4(), _rp = new V3();
function attachRag(hip = rig?.hip) {
  rd.on = false;
  rag.parent = bikeBody; rag.rotationQuaternion = Q4.Identity(); rag.scaling.setAll(1);
  if (hip) { rag.position.copyFrom(hip); ragInner.position.copyFrom(hip.negate()); }
}
function startRagdoll(v) {
  if (!rig || rd.on) return;
  rag.computeWorldMatrix(true);
  rag.getWorldMatrix().decompose(_sc, _rq, _rp);
  rag.parent = null; rag.position.copyFrom(_rp); rag.rotationQuaternion = _rq.clone(); rag.scaling.copyFrom(_sc);
  const h = player.heading, fx = Math.sin(h), fz = Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h);
  const side = (player.fallDir || 1) * (0.4 + Math.random() * 0.6);
  rd.vel.set(fx * v * 0.7 + rx * side, Math.min(5.5, 1.0 + v * 0.32), fz * v * 0.85 + rz * side);
  // Überschlag nach vorn (um die Querachse) und etwas zur Seite
  const flip = Math.min(9, 1.5 + v * 0.7);
  rd.ang.set(rx * flip + fx * side * 2, (Math.random() - 0.5) * 3, rz * flip + fz * side * 2);
  rd.t = 0; rd.calm = 0; rd.on = true;
}
const _up = new V3(), _dq = new Q4(), _axis = new V3(), _m4 = new M4();
function updateRagdoll(dt) {
  if (!dt) return;
  rd.t += dt;
  const p = rag.position, q = rag.rotationQuaternion;
  rd.vel.y -= 9.81 * (cheat.grav || 1) * dt;
  p.addInPlace(rd.vel.scale(dt));
  const w = rd.ang.length();
  if (w > 1e-4) { _axis.copyFrom(rd.ang).scaleInPlace(1 / w); Q4.RotationAxisToRef(_axis, w * dt, _dq); _dq.multiplyToRef(q, q); q.normalize(); }
  // Hauswände
  const hb = collideBuildings(world, p.x, p.z, 0.3);
  if (hb.hit) { p.x = hb.x; p.z = hb.z; rd.vel.x *= -0.25; rd.vel.z *= -0.25; rd.ang.scaleInPlace(0.6); audio.thump(0.5); }
  // Boden: Kopf, Hüfte und Füße dürfen nicht im Boden stecken
  q.toRotationMatrix(_m4); V3.TransformNormalToRef(V3.Up(), _m4, _up);
  const g = groundY(p.x, p.z) + 0.13;
  const low = Math.min(p.y, p.y + _up.y * 0.75, p.y - _up.y * 0.85);
  if (low < g) {
    p.y += g - low;
    if (rd.vel.y < 0) { if (rd.vel.y < -3) audio.thump(Math.min(1, -rd.vel.y / 8)); rd.vel.y *= -0.22; }
    const fr = Math.exp(-dt * 3.5);
    rd.vel.x *= fr; rd.vel.z *= fr;
    rd.ang.scaleInPlace(Math.exp(-dt * 5));
    // langsam flach hinlegen (Bauch oder Rücken, je nachdem was näher ist)
    const yaw = Math.atan2(_up.x, _up.z);
    let best = null, bd = -1;
    for (const [y2, p2] of [[yaw, Math.PI / 2], [yaw, -Math.PI / 2], [yaw + Math.PI, Math.PI / 2], [yaw + Math.PI, -Math.PI / 2]]) {
      const c = Q4.RotationYawPitchRoll(y2, p2, 0), d = Math.abs(Q4.Dot(c, q));
      if (d > bd) { bd = d; best = c; }
    }
    const slow = Math.hypot(rd.vel.x, rd.vel.z) < 2.5 ? 1 : 0.3;
    Q4.SlerpToRef(q, best, 1 - Math.exp(-dt * 3 * slow), q);
    rd.calm = Math.min(1, rd.calm + dt * (slow > 0.5 ? 1.2 : 0.3));
  }
}
/** Arme und Beine: in der Luft zappeln, am Boden locker ausgestreckt. */
function flailRider(t, calm) {
  const L = rig.limbs, wv = 1 - calm;
  for (const [s, sign] of [['R', 1], ['L', -1]]) {
    _hipS.set(sign * 0.1, rig.hip.y, rig.hip.z);
    const sw = Math.sin(t * 11 + sign * 1.7) * 0.6 * wv;
    _foot.set(sign * (0.15 + 0.12 * calm), rig.hip.y - 0.86 * Math.cos(sw), rig.hip.z + 0.86 * Math.sin(sw) + 0.08);
    ik2(_hipS, _foot, 0.45, 0.46, 1, _knee); _knee.x = sign * (0.13 + 0.1 * calm);
    placeTube(L['thigh' + s], _hipS, _knee);
    placeTube(L['shin' + s], _knee, _foot);
    L['foot' + s].position.set(_foot.x, _foot.y + 0.02, _foot.z + 0.03);
    _sh.set(sign * 0.19, rig.shoulder.y - 0.02, rig.shoulder.z);
    const a = t * 9 + (sign > 0 ? 0 : 2.1);
    _hand.set(_sh.x + sign * (0.28 + 0.22 * calm), _sh.y + wv * (0.25 + 0.3 * Math.sin(a)) - calm * 0.12, _sh.z + Math.cos(a) * 0.35 * wv + 0.05);
    _elb.set((_sh.x + _hand.x) / 2 + sign * 0.04, (_sh.y + _hand.y) / 2 - 0.06, (_sh.z + _hand.z) / 2);
    placeTube(L['upper' + s], _sh, _elb);
    placeTube(L['fore' + s], _elb, _hand);
  }
}

// ---------- Wetter: nasse Straßen und Regen ----------
const MAT_DRY = new Map([[asphaltMat, [0.92, 1]], [pavingMat, [0.85, 1]], [countryMat, [0.9, 1]], [markMat, [0.7, 1]], [zebraMat, [0.7, 1]]]);
const rainTex = new B.DynamicTexture('rainTex', { width: 8, height: 64 }, scene, false);
{
  const c = rainTex.getContext(), gr = c.createLinearGradient(0, 0, 0, 64);
  gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = gr; c.fillRect(2, 0, 4, 64); rainTex.update(); rainTex.hasAlpha = true;
}
const rainPS = new B.ParticleSystem('rain', QUAL === 'low' ? 1500 : 4000, scene);
rainPS.particleTexture = rainTex; rainPS.emitter = new V3();
rainPS.minEmitBox = new V3(-22, 6, -22); rainPS.maxEmitBox = new V3(22, 14, 22);
rainPS.direction1 = new V3(-0.8, -22, -0.8); rainPS.direction2 = new V3(0.8, -26, 0.8);
rainPS.minEmitPower = rainPS.maxEmitPower = 1; rainPS.updateSpeed = 1 / 60;
rainPS.minLifeTime = 0.5; rainPS.maxLifeTime = 0.75;
rainPS.minSize = 0.5; rainPS.maxSize = 0.8; rainPS.minScaleX = rainPS.maxScaleX = 0.09;
rainPS.billboardMode = B.ParticleSystem.BILLBOARDMODE_STRETCHED;
rainPS.color1 = new B.Color4(0.85, 0.9, 1, 0.55); rainPS.color2 = new B.Color4(0.75, 0.8, 0.9, 0.42); rainPS.colorDead = new B.Color4(0.7, 0.75, 0.85, 0);
rainPS.emitRate = QUAL === 'low' ? 2000 : 5000; rainPS.blendMode = B.ParticleSystem.BLENDMODE_STANDARD;
function applyWeather() {
  const rain = weather === 'rain', damp = rain ? 1 : 0;
  for (const [m, [rough]] of MAT_DRY) {
    m.roughness = lerp(rough, m === asphaltMat ? 0.22 : 0.4, damp);
    m.albedoColor = new C3(1, 1, 1).scale(1 - 0.38 * damp);
    m.environmentIntensity = 1 + damp * 0.8;
  }
  if (rain) rainPS.start(); else rainPS.stop();
  applyDaytime();
}

// ---------- Film-Look: entsättigt, warme Lichter, Körnung, mehr Glühen ----------
function applyLook() {
  const ip = pipeline.imageProcessing, real = look === 'real';
  ip.colorCurvesEnabled = real;
  if (real) {
    const c = new B.ColorCurves();
    c.globalSaturation = -30;
    c.highlightsHue = 42; c.highlightsDensity = 22; c.highlightsSaturation = 15;
    c.midtonesHue = 50; c.midtonesDensity = 8;
    c.shadowsHue = 170; c.shadowsDensity = 14; c.shadowsExposure = -10;
    ip.colorCurves = c;
  }
  ip.contrast = real ? 1.3 : 1.15; ip.exposure = (real ? 1.02 : 1.05) * (isNight() ? 1.35 : 1);
  ip.vignetteWeight = real ? 2.4 : 1.2;
  pipeline.bloomEnabled = HI || isNight() || (real && QUAL !== 'low');
  pipeline.bloomThreshold = real ? 0.72 : 0.85; pipeline.bloomWeight = real ? 0.38 : 0.25; pipeline.bloomKernel = 64;
  pipeline.grainEnabled = real && QUAL !== 'low';
  if (pipeline.grainEnabled) { pipeline.grain.intensity = 6; pipeline.grain.animated = true; }
  pipeline.chromaticAberrationEnabled = real && HI;
  if (pipeline.chromaticAberrationEnabled) pipeline.chromaticAberration.aberrationAmount = 4;
}

// ---------- Fußgänger auf den Gehwegen ----------
const pedMat = new B.PBRMaterial('pedM', scene);
pedMat.albedoColor = C3.White(); pedMat.roughness = 0.85; pedMat.metallic = 0;
function pedTpl(mesh, pivotDown = 0) {
  if (pivotDown) mesh.bakeTransformIntoVertices(M4.Translation(0, -pivotDown, 0));
  mesh.material = pedMat; mesh.registerInstancedBuffer('color', 4);
  mesh.instancedBuffers.color = new B.Color4(1, 1, 1, 1);
  mesh.position.y = -200; caster(mesh);
  return mesh;
}
const pedTorso = pedTpl(B.MeshBuilder.CreateBox('pedTorso', { width: 0.42, height: 0.6, depth: 0.24 }, scene));
const pedHead = pedTpl(B.MeshBuilder.CreateSphere('pedHead', { diameter: 0.23, segments: 8 }, scene));
const pedLeg = pedTpl(B.MeshBuilder.CreateCylinder('pedLeg', { height: 0.86, diameter: 0.14, tessellation: 8 }, scene), 0.43);
const pedArm = pedTpl(B.MeshBuilder.CreateCylinder('pedArm', { height: 0.6, diameter: 0.09, tessellation: 6 }, scene), 0.3);
const SHIRTS = ['#3b3f46', '#6b2f2a', '#2e4a62', '#8a8070', '#d9d4c7', '#4f5b3a', '#9b7b4a', '#1f1f22', '#7a2a44', '#c4c9cf'];
const PANTS = ['#22252b', '#3a3f4a', '#4b3b2b', '#2b3b52', '#5a5a5a'];
const SKINS = ['#f1c7a5', '#d8a27c', '#a86f4a', '#6e4630', '#e9b998'];
const peds = [];
{
  const R = rng(77), col = (h) => { const c = C3.FromHexString(h).toLinearSpace(); return new B.Color4(c.r, c.g, c.b, 1); };
  const n = QUAL === 'low' ? 24 : 48, off = WORLD.road / 2 + 2.2;
  for (let k = 0; k < n; k++) {
    const bi = Math.floor(R() * (WORLD.grid - 1)), bj = Math.floor(R() * (WORLD.grid - 1));
    const x0 = streetPos(bi) + off, x1 = streetPos(bi + 1) - off, z0 = streetPos(bj) + off, z1 = streetPos(bj + 1) - off;
    const root = new B.TransformNode('ped', scene);
    const shirt = col(SHIRTS[Math.floor(R() * SHIRTS.length)]), pants = col(PANTS[Math.floor(R() * PANTS.length)]), skin = col(SKINS[Math.floor(R() * SKINS.length)]);
    const part = (tpl, c, x, y, z) => { const m = tpl.createInstance('p'); m.parent = root; m.position.set(x, y, z); m.instancedBuffers.color = c; return m; };
    const s = 0.92 + R() * 0.16;
    root.scaling.setAll(s);
    const ped = {
      root, x0, x1, z0, z1, per: 2 * (x1 - x0 + z1 - z0), s: R() * 400, dir: R() < 0.5 ? 1 : -1, speed: 1.1 + R() * 0.6,
      phase: R() * 6, side: 0, down: 0, fallK: 0, fallYaw: 0, x: 0, z: 0, hx: 0, hz: 0,
      torso: part(pedTorso, shirt, 0, 1.17, 0), head: part(pedHead, skin, 0, 1.6, 0),
      legL: part(pedLeg, pants, -0.1, 0.87, 0), legR: part(pedLeg, pants, 0.1, 0.87, 0),
      armL: part(pedArm, shirt, -0.27, 1.43, 0), armR: part(pedArm, shirt, 0.27, 1.43, 0),
    };
    peds.push(ped);
  }
}
function pedPath(p) {
  const w = p.x1 - p.x0, h = p.z1 - p.z0;
  let s = ((p.s % p.per) + p.per) % p.per;
  if (s < w) return [p.x0 + s, p.z0, 1, 0, 0, 1];
  s -= w; if (s < h) return [p.x1, p.z0 + s, 0, 1, -1, 0];
  s -= h; if (s < w) return [p.x1 - s, p.z1, -1, 0, 0, -1];
  s -= w; return [p.x0, p.z1 - s, 0, -1, 1, 0];
}
let pedsOn = true;
function updatePeds(dt) {
  if (!pedsOn) return;
  const v = player.rider.speed;
  for (const p of peds) {
    if (p.down > 0) {
      p.down -= dt;
      p.fallK = p.down > 1 ? Math.min(1, p.fallK + dt * 4) : Math.max(0, p.down); // nach ein paar Sekunden wieder aufstehen
      if (p.down <= 0) { p.down = 0; p.fallK = 0; }
    } else {
      const dx = player.x - p.x, dz = player.z - p.z, d = Math.hypot(dx, dz);
      const near = d < 6 && Math.abs(v) > 2 && !player.crashed && player.alt < 1.2 && !cheat.ghost;
      p.side = lerp(p.side, near ? 1.3 : 0, 1 - Math.exp(-dt * 4)); // zur Seite ausweichen
      p.s += p.dir * p.speed * dt * (near ? 0.3 : 1);
      p.phase += dt * p.speed * 5.2 * (near ? 0.3 : 1);
    }
    const [bx, bz, fx, fz, nx, nz] = pedPath(p);
    if (!p.down) { p.x = bx + nx * p.side; p.z = bz + nz * p.side; }
    // Zusammenstoß mit dem Rad
    if (!p.down && !cheat.ghost && !player.crashed && player.alt < 1.2 && Math.abs(v) > 1.5 && Math.hypot(player.x - p.x, player.z - p.z) < 0.65) {
      p.down = 4.5; p.fallK = 0; p.fallYaw = player.heading;
      p.hx = p.x + Math.sin(player.heading) * Math.min(2, v * 0.2); p.hz = p.z + Math.cos(player.heading) * Math.min(2, v * 0.2);
      audio.thump(0.7); shake = Math.max(shake, 0.12);
      player.rider.speed *= 0.4;
      if (Math.abs(v) > 6 && !cheat.god) crash('Mit einem Fußgänger zusammengestoßen!');
      else toast('😠 He, pass doch auf!', 'bad');
    }
    // Darstellen
    const r = p.root;
    if (p.down) {
      const k = p.fallK;
      r.position.set(lerp(p.x, p.hx, k), CURB + k * 0.12, lerp(p.z, p.hz, k));
      r.rotation.set(k * Math.PI / 2, p.fallYaw, 0);
      p.legL.rotation.set(0, 0, -0.35 * k); p.legR.rotation.set(0, 0, 0.35 * k);
      p.armL.rotation.set(0, 0, -1.3 * k); p.armR.rotation.set(0, 0, 1.3 * k);
    } else {
      r.position.set(p.x, CURB, p.z);
      r.rotation.set(0, Math.atan2(fx * p.dir, fz * p.dir), 0);
      const sw = Math.sin(p.phase);
      p.legL.rotation.set(sw * 0.5, 0, 0); p.legR.rotation.set(-sw * 0.5, 0, 0);
      p.armL.rotation.set(-sw * 0.45, 0, -0.06); p.armR.rotation.set(sw * 0.45, 0, 0.06);
    }
  }
}
updatePeds(0);
applyWeather();
applyLook();

// =====================================================================
// Hauptschleife
// =====================================================================
buildBike(save.bike);
spawnCars(trafficCount);
renderMenu();
$('money').textContent = fmtMoney(save.money);

let crankVis = 0;
scene.onBeforeRenderObservable.add(() => {
  const dt = Math.min(0.05, engine.getDeltaTime() / 1000);
  if (!paused) {
    acc += dt * cheat.time;
    while (acc >= FIXED) { physics(FIXED); if (!cheat.freeze) { updateCars(FIXED); updatePeds(FIXED); } acc -= FIXED; }
  } else if (!started) {
    // Im Startmenü: Kamera kreist langsam um das Rad
    player.y = groundY(player.x, player.z);
  }
  // Fahrrad darstellen
  bikeRoot.position.set(player.x, player.y + (player.bump > 0 ? Math.sin(player.bump * 26) * 0.05 : 0), player.z);
  player.bump = Math.max(0, (player.bump || 0) - dt);
  bikeRoot.rotation.set(-player.pitch, player.heading, 0);
  const fallAng = player.crashed > 0 ? player.fall * 1.35 * (player.fallDir || 1) : 0;
  bikeBody.rotation.z = -player.lean - fallAng;
  // Admin-Effekte
  const sc = lerp(bikeRoot.scaling.x, cheat.size, 1 - Math.exp(-dt * 5));
  bikeRoot.scaling.setAll(sc);
  rocket.on = cheat.rocket;
  if (cheat.rocket) rocket.thrust(paused ? 0 : player.thrust);
  if (weather === 'rain') rainPS.emitter.copyFrom(camera.position);
  flyBtns.show(cheat.fly && isTouch && !paused);
  const r = player.rider;
  if (r.cadence > 0) crankVis = r.crank; // stehende Kurbel beim Rollen
  rig.front.rotation.x = r.wheelRot; rig.rear.rotation.x = r.wheelRot;
  rig.steer.rotation.y = player.steer * 1.4;
  if (rd.on) { updateRagdoll(paused ? 0 : dt * cheat.time); flailRider(rd.t, rd.calm); } else animateRider(crankVis, player.steer * 1.4);
  // Flaschen drehen/wieder auftauchen
  for (const b of bottles) {
    if (b.cool > 0 && !paused) { b.cool -= dt; if (b.cool <= 0) b.mesh.setEnabled(true); }
    b.mesh.rotation.y += dt * 2;
  }
  // Schatten folgt dem Rad
  sun.position = bikeRoot.position.subtract(sun.direction.scale(120));

  if (!started) {
    const t = performance.now() / 6000;
    camera.position.set(player.x + Math.sin(t) * 5, player.y + 1.8, player.z + Math.cos(t) * 5);
    camera.setTarget(new V3(player.x, player.y + 0.8, player.z));
    audio.update(dt, 0, false, false, false, 999);
    return;
  }
  updateCamera(dt);
  const tgt = updateMissions(paused ? 0 : dt);
  // HUD
  const kmh = Math.abs(r.speed) * 3.6;
  $('speed').textContent = Math.round(kmh);
  const bk = BIKES[r.bike];
  $('gear').textContent = `${r.gear + 1}`;
  const cad = Math.round(cadenceOf(Math.max(0, r.speed), bk, r.gear));
  const cadEl = $('cad');
  cadEl.textContent = `${player.pedal ? cad : 0} U/min · ${bk.gears.length}`;
  cadEl.className = player.pedal && r.speed > 1 ? (cad < 55 || cad > 115 ? 'bad' : cad >= 70 && cad <= 100 ? 'good' : '') : '';
  const st = $('stam'); st.style.width = `${r.stamina * 100}%`; st.classList.toggle('low', r.stamina < 0.3);
  $('pow').style.width = `${clamp((r.power + (r.motor || 0)) / 500, 0, 1) * 100}%`;
  $('powLabel').textContent = `Kraft ${Math.round(r.power)} W${r.motor ? ` + Motor ${Math.round(r.motor)} W` : ''}`;
  toastT -= dt; if (toastT <= 0) $('toast').classList.remove('show');
  let carDist = 999;
  for (const c of cars) carDist = Math.min(carDist, Math.hypot(c.x - player.x, c.z - player.z));
  audio.update(dt, r.speed, player.pedal && !player.crashed, player.braking, player.offroad, carDist);
  drawMinimap(tgt);
  if (player.crashed > 0) shake = Math.max(shake, 0.15);
});

engine.runRenderLoop(() => scene.render());
window.__fahrrad = { player, world, cars }; // zum Testen

// =====================================================================
// 👑 Admin-Werkzeuge (nur dranoelgaming mit Admin-Code)
// =====================================================================
const rocket = createRocket(scene, bikeBody, new V3(0, 0.98, -0.62), 1.5);
const trailNode = new B.TransformNode('trailNode', scene); trailNode.parent = bikeBody; trailNode.position.set(0, 0.25, -0.6);
const rainbow = createRainbow(scene, trailNode, 1.1);
const flyBtns = holdButtons([{ key: 'up', label: '⬆' }, { key: 'down', label: '⬇' }]);
const headlight = new B.SpotLight('headlight', new V3(0, 1.1, 0.7), new V3(0, -0.25, 1), 1.0, 2, scene);
headlight.parent = bikeRoot; headlight.diffuse = new C3(1, 0.95, 0.8); headlight.intensity = 0; headlight.range = 40;
// Nachts: Fahrradlicht, Autoscheinwerfer mit Lichtkegel, erleuchtete Fenster
const lampPools = B.MeshBuilder.CreateGround('lampPool', { width: 9, height: 9 }, scene);
{
  const pt = new B.DynamicTexture('poolTex', { width: 128, height: 128 }, scene, false), c = pt.getContext();
  const g = c.createRadialGradient(64, 64, 2, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,210,140,0.55)'); g.addColorStop(0.5, 'rgba(255,200,120,0.2)'); g.addColorStop(1, 'rgba(255,200,120,0)');
  c.fillStyle = g; c.fillRect(0, 0, 128, 128); pt.update(); pt.hasAlpha = true;
  const pm = new B.StandardMaterial('poolM', scene);
  pm.diffuseTexture = pt; pm.emissiveTexture = pt; pm.disableLighting = true; pm.useAlphaFromDiffuseTexture = true; pm.alphaMode = B.Engine.ALPHA_ADD; pm.zOffset = -3;
  lampPools.material = pm;
  const mats = new Float32Array(lampSpots.length * 16), m = new M4();
  lampSpots.forEach(([x, z], k) => { M4.TranslationToRef(x, CURB + 0.03, z, m); m.copyToArray(mats, k * 16); });
  lampPools.thinInstanceSetBuffer('matrix', mats, 16, true); lampPools.alwaysSelectAsActiveMesh = true;
}
nightHook = (n) => {
  headlight.intensity = n ? 180 : 0;
  lampPools.setEnabled(n);
  lightMat.emissiveColor = n ? new C3(2.2, 2.05, 1.7) : new C3(0.9, 0.85, 0.7);
  tailMat.emissiveColor = n ? new C3(1.3, 0.08, 0.04) : new C3(0.45, 0.04, 0.02);
  for (const c of cars) c.mesh.metadata.beam.setEnabled(n);
  for (const m of buildingMats.values()) m.emissiveColor = n ? new C3(1.1, 1.1, 1.1) : C3.Black();
};
nightHook(isNight());
function setNight(v) {
  nightOn = v;
  applyLook();
  applyDaytime();
}
function teleport(x, z, heading = player.heading) {
  player.alt = 0; player.altV = 0;
  player.x = x; player.z = z; player.heading = heading; player.crashed = 0; player.fall = 0;
  attachRag();
  player.rider = { ...player.rider, speed: 0 };
  player.safe = { x, z, heading };
  camPos.set(x - Math.sin(heading) * 4, groundY(x, z) + 2, z - Math.cos(heading) * 4);
}
const here = () => bikeRoot.position.clone();
const toggle = (k, label) => { cheat[k] = !cheat[k]; return `${label} ${cheat[k] ? 'an' : 'aus'}`; };
function party() {
  cheat.rocket = true; rainbow.on = true; cheat.jump = true;
  confetti(scene, here().add(new V3(0, 2, 0)), 600); fireworks(scene, here(), 9);
  audio.bell();
  return '🎉 PARTY-MODUS! Rakete, Regenbogen und Feuerwerk';
}
const admin = setupAdmin({
  moneyEl: $('money'),
  combo: party,
  secrets: [
    { code: 'rakete', label: 'Rakete an/aus', run: () => toggle('rocket', '🚀 Rakete') },
    { code: 'flieg', label: 'Fliegen an/aus', run: () => toggle('fly', '🕊️ Fliegen') },
    { code: 'huepf', label: 'Hüpf-Rad an/aus', run: () => toggle('jump', '🦘 Hüpf-Rad') },
    { code: 'geist', label: 'Unsichtbar an/aus', run: () => toggle('ghost', '👻 Unsichtbar') },
    { code: 'mond', label: 'Mond-Schwerkraft', run: () => { cheat.grav = cheat.grav === 0.3 ? 1 : 0.3; return `🌙 Mond-Schwerkraft ${cheat.grav < 1 ? 'an' : 'aus'}`; } },
    { code: 'bowling', label: 'Auto-Bowling', run: () => toggle('bowling', '🎳 Auto-Bowling') },
    { code: 'riese', label: 'Riesen-Rad', run: () => { cheat.size = cheat.size > 1 ? 1 : 3; return '🦖 Riese'; } },
    { code: 'mini', label: 'Mini-Rad', run: () => { cheat.size = cheat.size < 1 ? 1 : 0.4; return '🐭 Mini'; } },
    { code: 'nacht', label: 'Tag/Nacht', run: () => { setNight(!nightOn); return nightOn ? '🌙 Nacht' : '☀️ Tag'; } },
    { code: 'regen', label: 'Regen an/aus', run: () => { weather = weather === 'rain' ? 'clear' : 'rain'; $('weather').value = weather; applyWeather(); return weather === 'rain' ? '🌧️ Regen' : '☀️ Sonne'; } },
    { code: 'gruen', label: 'Alle Ampeln grün', run: () => { sigOverride = sigOverride === 'g' ? null : 'g'; updateSignals(); return sigOverride ? '🟢 Grüne Welle' : '🚦 Ampeln normal'; } },
    { code: 'geld', label: '+5.000 €', run: () => { addMoney(5000); renderMenu(); return '💰 +5.000 €'; } },
    { code: 'konfetti', label: 'Konfetti', run: () => { confetti(scene, here().add(new V3(0, 2, 0)), 500); return '🎉 Konfetti'; } },
    { code: 'feuerwerk', label: 'Feuerwerk', run: () => { fireworks(scene, here()); return '🎆 Feuerwerk'; } },
    { code: 'weltraum', label: 'Ab ins All', run: () => { cheat.fly = true; player.alt = 180; player.altV = 0; return '🚀 Ab ins All!'; } },
    { code: 'stopp', label: 'Zeit anhalten', run: () => toggle('freeze', '⏸️ Zeit anhalten') },
    { code: 'stunt', label: 'Stunt-Sturz', run: () => { const g = cheat.god; cheat.god = false; player.rider = { ...player.rider, speed: 14 }; crash('Stunt! 🤸'); cheat.god = g; return '🤸 Stunt!'; } },
  ],
  menuCard: document.querySelector('#menu .card'),
  notify: (m) => toast(m, 'info'),
  tools: [
    { section: 'Geld & Sachen' },
    { label: '💶 +1.000 €', run: () => { addMoney(1000); renderMenu(); return '+1.000 €'; } },
    { label: '💰 +10.000 €', run: () => { addMoney(10000); renderMenu(); return '+10.000 €'; } },
    { label: '🚲 Alle Räder', run: () => { save.owned = [...BIKE_ORDER]; persist(); renderMenu(); return 'Alle Räder freigeschaltet'; } },
    { label: '💪 Alles trainiert', run: () => { for (const [k, u] of Object.entries(UPGRADES)) save.up[k] = u.max; persist(); buildBike(save.bike); renderMenu(); return 'Alle Upgrades auf Maximum'; } },
    { section: 'Kräfte' },
    { label: 'Superkraft (×3)', toggle: true, get: () => cheat.boost, set: (v) => (cheat.boost = v) },
    { label: 'Unendliche Ausdauer', toggle: true, get: () => cheat.stamina, set: (v) => (cheat.stamina = v) },
    { label: 'Unverwundbar', toggle: true, get: () => cheat.god, set: (v) => (cheat.god = v) },
    { label: '🚀 Raketen-Antrieb (Shift)', toggle: true, get: () => cheat.rocket, set: (v) => (cheat.rocket = v) },
    { label: '🕊️ Fliegen (Leertaste/X)', toggle: true, get: () => cheat.fly, set: (v) => { cheat.fly = v; if (v) player.altV = 4; } },
    { label: '🦘 Hüpf-Rad (Leertaste)', toggle: true, get: () => cheat.jump, set: (v) => (cheat.jump = v) },
    { label: '🎳 Auto-Bowling', toggle: true, get: () => cheat.bowling, set: (v) => (cheat.bowling = v) },
    { label: 'Verkehr', toggle: true, get: () => cars.length > 0, set: (v) => { trafficCount = v ? 16 : 0; $('traffic').value = String(trafficCount); spawnCars(trafficCount); } },
    { section: 'Spaß' },
    { label: '🦖 Riesen-Rad', toggle: true, get: () => cheat.size > 1, set: (v) => (cheat.size = v ? 3 : 1) },
    { label: '🐭 Mini-Rad', toggle: true, get: () => cheat.size < 1, set: (v) => (cheat.size = v ? 0.4 : 1) },
    { label: '🌈 Regenbogen-Spur', toggle: true, get: () => rainbow.on, set: (v) => (rainbow.on = v) },
    { label: '🐌 Zeitlupe', toggle: true, get: () => cheat.time < 1, set: (v) => (cheat.time = v ? 0.3 : 1) },
    { label: '⏩ Zeitraffer', toggle: true, get: () => cheat.time > 1, set: (v) => (cheat.time = v ? 2 : 1) },
    { label: '🌙 Nacht', toggle: true, get: () => nightOn, set: (v) => setNight(v) },
    { label: '🎉 Konfetti!', close: true, run: () => { confetti(scene, bikeRoot.position.add(new V3(0, 1.6 * cheat.size, 0)), 500); audio.bell(); } },
    { label: '🎆 Feuerwerk', close: true, run: () => { fireworks(scene, here()); } },
    { label: '🌙 Mond-Schwerkraft', toggle: true, get: () => cheat.grav < 1, set: (v) => (cheat.grav = v ? 0.3 : 1) },
    { label: '🚀 Ab ins All', close: true, run: () => { cheat.fly = true; player.alt = 180; player.altV = 0; return '🚀 180 m hoch – Leertaste/X zum Fliegen'; } },
    { label: '🎉 Party-Modus', close: true, run: () => party() },
    { label: '💸 Geldregen', close: true, run: () => { addMoney(2500); renderMenu(); for (let k = 0; k < 3; k++) confetti(scene, bikeRoot.position.add(new V3((k - 1) * 2, 4, 2)), 300); return '💸 +2.500 €'; } },
    { section: 'Teleport' },
    { label: '🗺️ Karte: hinklicken', close: true, run: () => { if (paused) { started = true; setPaused(false); } toggleMap(true); return 'Klick auf die Karte = Teleport'; } },
    { label: '🏙️ Stadtmitte', close: true, run: () => teleport(world.spawn.x, world.spawn.z, 0) },
    { label: '🏁 Zeitfahr-Start', close: true, run: () => { const p = world.loopPts[(world.raceStart.i + world.loopPts.length - 6) % world.loopPts.length]; teleport(p[0], p[2], Math.atan2(world.raceStart.x - p[0], world.raceStart.z - p[2])); } },
    { label: '📦 Zum Auftrag', close: true, run: () => { if (!job) return 'Kein Auftrag aktiv'; const t = mode === 'pickup' ? job.from : job.to; teleport(t.x + 1, t.z + 1); } },
    { label: '⛰️ Höchster Punkt', close: true, run: () => { let b = world.loopPts[0]; for (const p of world.loopPts) if (p[1] > b[1]) b = p; teleport(b[0], b[2]); } },
    { section: 'Stadt & Verkehr' },
    { label: '🟢 Alle Ampeln grün', toggle: true, get: () => sigOverride === 'g', set: (v) => { sigOverride = v ? 'g' : null; updateSignals(); } },
    { label: '🔴 Alle Ampeln rot', toggle: true, get: () => sigOverride === 'r', set: (v) => { sigOverride = v ? 'r' : null; updateSignals(); } },
    { label: '🛑 Alle Autos anhalten', toggle: true, get: () => !!cheat.carsStop, set: (v) => (cheat.carsStop = v) },
    { label: '🚗 Stau (40 Autos)', run: () => { trafficCount = 40; spawnCars(40); nightHook?.(isNight()); return '40 Autos unterwegs'; } },
    { label: '🚶 Fußgänger', toggle: true, get: () => pedsOn, set: (v) => { pedsOn = v; for (const p of peds) p.root.setEnabled(v); } },
    { label: '🌧️ Wetter wechseln', run: () => { const o = ['clear', 'cloudy', 'rain']; weather = o[(o.indexOf(weather) + 1) % 3]; setSetting('weather', weather); $('weather').value = weather; applyWeather(); return { clear: '☀️ Sonnig', cloudy: '☁️ Bewölkt', rain: '🌧️ Regen' }[weather]; } },
    { label: '🎬 Film-Look an/aus', run: () => { look = look === 'real' ? 'bunt' : 'real'; setSetting('look', look); $('look').value = look; applyLook(); return look === 'real' ? 'Film-Look an' : 'Bunter Look'; } },
    { label: '👻 Unsichtbar (Autos sehen dich nicht)', toggle: true, get: () => !!cheat.ghost, set: (v) => (cheat.ghost = v) },
    { label: '🏎️ Turbo-Autos', toggle: true, get: () => !!cheat.carFast, set: (v) => (cheat.carFast = v) },
    { label: '⏸️ Zeit anhalten (nur du fährst)', toggle: true, get: () => !!cheat.freeze, set: (v) => (cheat.freeze = v) },
    { label: '🎳 Alle Fußgänger umwerfen', run: () => { for (const p of peds) { p.down = 4.5; p.fallK = 0; p.fallYaw = Math.random() * 6.28; p.hx = p.x; p.hz = p.z; } return '🎳 Alle liegen!'; } },
    { label: '🤸 Stunt-Sturz', close: true, run: () => { if (paused) { started = true; setPaused(false); } const g = cheat.god; cheat.god = false; player.rider = { ...player.rider, speed: 14 }; crash('Stunt! 🤸'); cheat.god = g; } },
    { section: 'Welt' },
    { label: '☀️ Tageszeit wechseln', run: () => { const o = ['morning', 'noon', 'evening', 'night']; daytime = o[(o.indexOf(daytime) + 1) % 4]; setSetting('daytime', daytime); $('daytime').value = daytime; applyLook(); applyDaytime(); return { morning: 'Morgen', noon: 'Mittag', evening: 'Abendsonne', night: 'Nacht' }[daytime]; } },
    { label: '✅ Auftrag erledigen', close: true, run: () => { if (!job) return 'Kein Auftrag aktiv'; mode = 'deliver'; jobTimer = 0; teleport(job.to.x, job.to.z); } },
    { section: 'Spielstand' },
    { label: '🗑️ Zurücksetzen', run: () => { if (!confirm('Wirklich den ganzen Spielstand löschen?')) return ''; save = { ...DEFAULT, up: { ...DEFAULT.up }, owned: ['stadt'], colors: {} }; persist(); selectBike('stadt'); renderMenu(); return 'Spielstand zurückgesetzt'; } },
  ],
});
Object.assign(window.__fahrrad, { cheat, rainbow, setNight, keys, crash, peds, rd, teleport, bikeRoot, rag, camera, setTime: (t) => { sigT = t; } });
scene.executeWhenReady(() => { $('play').disabled = false; $('play').textContent = '▶ Losfahren'; });
$('play').disabled = true;
