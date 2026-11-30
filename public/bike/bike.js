// Mountainbike 3D – Multiplayer-Client (Babylon.js)
import { ADMIN_NAME } from '/shared/world.js';
import { THEMES, TRACK_COUNT, TRICKS, AUTO_TRICKS, SOLID, BIKE_MAX_SPEED, getTrack, comboScore, trickName, distToPath } from '/shared/bike.js';

const B = window.BABYLON;
const V3 = B.Vector3, Q = B.Quaternion, C3 = B.Color3;
const $ = (id) => document.getElementById(id);
const isTouch = matchMedia('(pointer: coarse)').matches;
if (isTouch) document.body.classList.add('touch');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const hex = (h) => C3.FromHexString(h);
const fmtTime = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;
const fmtPts = (n) => Math.round(n).toLocaleString('de-DE');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// =====================================================================
// Start / Login
// =====================================================================
$('name').value = localStorage.getItem('mtb_name') || localStorage.getItem('ow_name') || '';
$('color').value = localStorage.getItem('mtb_color') || '#2a7de1';
$('quality').value = localStorage.getItem('mtb_quality') || (isTouch ? 'low' : 'medium');
const syncPw = () => ($('pwRow').hidden = $('name').value.trim().toLowerCase() !== ADMIN_NAME);
$('name').addEventListener('input', syncPw); syncPw();
$('go').onclick = () => {
  localStorage.setItem('mtb_name', $('name').value.trim());
  localStorage.setItem('mtb_color', $('color').value);
  localStorage.setItem('mtb_quality', $('quality').value);
  $('go').disabled = true; $('startErr').textContent = '';
  quality = $('quality').value;
  setupQuality();
  connect();
};
$('name').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('go').click(); });

// =====================================================================
// Engine & Szene
// =====================================================================
let quality = 'medium';
const canvas = $('c');
const engine = new B.Engine(canvas, true, { stencil: false, antialias: true, powerPreference: 'high-performance' }, true);
const scene = new B.Scene(engine);
scene.skipPointerMovePicking = true;
scene.clearColor = new B.Color4(0.5, 0.7, 0.9, 1);
scene.fogMode = B.Scene.FOGMODE_EXP2;

const camera = new B.UniversalCamera('cam', new V3(0, 5, -10), scene);
camera.minZ = 0.1; camera.maxZ = 2500; camera.fov = 1.0;
camera.inputs.clear();
camera.rotationQuaternion = new Q();

const hemi = new B.HemisphericLight('hemi', new V3(0.2, 1, 0.1), scene);
const sun = new B.DirectionalLight('sun', new V3(-0.4, -1, 0.5).normalize(), scene);
sun.autoUpdateExtends = false;
sun.orthoLeft = sun.orthoBottom = -28; sun.orthoRight = sun.orthoTop = 28;
sun.shadowMinZ = 1; sun.shadowMaxZ = 160;
let shadowGen = null, glow = null, pipeline = null;

function setupQuality() {
  engine.setHardwareScalingLevel(quality === 'low' ? Math.max(1, 1.4 / devicePixelRatio) : 1 / Math.min(devicePixelRatio, quality === 'high' ? 2 : 1.3));
  if (quality !== 'low') {
    shadowGen = new B.ShadowGenerator(quality === 'high' ? 2048 : 1024, sun);
    shadowGen.usePercentageCloserFiltering = true; shadowGen.filteringQuality = B.ShadowGenerator.QUALITY_MEDIUM;
    shadowGen.bias = 0.002; shadowGen.normalBias = 0.02;
    glow = new B.GlowLayer('glow', scene, { mainTextureRatio: 0.4 }); glow.intensity = 0.7;
    pipeline = new B.DefaultRenderingPipeline('pp', true, scene, [camera]);
    pipeline.fxaaEnabled = true; pipeline.imageProcessingEnabled = true;
    pipeline.imageProcessing.toneMappingEnabled = true; pipeline.imageProcessing.toneMappingType = B.ImageProcessingConfiguration.TONEMAPPING_ACES;
    pipeline.imageProcessing.exposure = 1.1; pipeline.imageProcessing.contrast = 1.15;
    pipeline.imageProcessing.vignetteEnabled = true; pipeline.imageProcessing.vignetteWeight = 1.0;
    pipeline.bloomEnabled = quality === 'high'; pipeline.bloomThreshold = 0.8; pipeline.bloomWeight = 0.3;
  }
}

// Himmel als Farbverlauf
B.Effect.ShadersStore.skyVertexShader = `precision highp float; attribute vec3 position; uniform mat4 worldViewProjection; varying float vY;
void main(){ vY = normalize(position).y; gl_Position = worldViewProjection * vec4(position, 1.0); }`;
B.Effect.ShadersStore.skyFragmentShader = `precision highp float; varying float vY; uniform vec3 top; uniform vec3 horizon; uniform vec3 bottom;
void main(){ vec3 c = vY > 0.0 ? mix(horizon, top, pow(vY, 0.55)) : mix(horizon, bottom, clamp(-vY * 4.0, 0.0, 1.0)); gl_FragColor = vec4(c, 1.0); }`;
const skyMat = new B.ShaderMaterial('sky', scene, { vertex: 'sky', fragment: 'sky' }, { attributes: ['position'], uniforms: ['worldViewProjection', 'top', 'horizon', 'bottom'] });
skyMat.backFaceCulling = false; skyMat.fogEnabled = false;
const sky = B.MeshBuilder.CreateSphere('sky', { diameter: 2000, segments: 16 }, scene);
sky.material = skyMat; sky.infiniteDistance = true; sky.isPickable = false;

// Aussehen je Thema
const LOOK = {
  hills: { top: '#3f7fd6', hor: '#cfe4f5', fog: 0.0028, g: ['#3f7a26', '#7c9a3a'], steep: '#6b6a5e', sun: 1.15, amb: 0.65, sunDir: [-0.4, -1, 0.5] },
  park: { top: '#4a8be0', hor: '#d8e8f2', fog: 0.0025, g: ['#8a6a44', '#a07c52'], steep: '#6e5236', sun: 1.2, amb: 0.65, sunDir: [-0.5, -1, 0.3] },
  bowl: { top: '#4a86d8', hor: '#dce6ee', fog: 0.0022, g: ['#9a9a98', '#b0b0ae'], steep: '#c4c4c0', sun: 1.2, amb: 0.7, sunDir: [-0.3, -1, 0.6] },
  waves: { top: '#2f8fe0', hor: '#d6f0fa', fog: 0.0025, g: ['#c9b27a', '#8fae58'], steep: '#a58f5e', sun: 1.25, amb: 0.7, sunDir: [-0.5, -1, 0.4] },
  downhill: { top: '#3a74c8', hor: '#dbe7f2', fog: 0.0022, g: ['#4b7a32', '#6c8a44'], steep: '#77746a', sun: 1.15, amb: 0.6, sunDir: [-0.3, -1, 0.7] },
  spooky: { top: '#05040e', hor: '#2a1a3c', bottom: '#0a0710', fog: 0.012, g: ['#1e2a1c', '#2c2a20'], steep: '#2a2630', sun: 0.25, amb: 0.28, sunDir: [0.4, -1, -0.3], sunCol: '#8fa4ff', night: true },
  circuit: { top: '#3a82dc', hor: '#d0e6f6', fog: 0.0026, g: ['#3d8a2e', '#5c9c3a'], steep: '#6a6a5e', sun: 1.2, amb: 0.65, sunDir: [-0.4, -1, 0.5], path: '#3a3a3e' },
  trail: { top: '#4a7fc0', hor: '#c8dbe6', fog: 0.006, g: ['#2c5a1e', '#3f6a26'], steep: '#5c5a4e', sun: 1.0, amb: 0.55, sunDir: [-0.3, -1, 0.4], path: '#6b4a2c' },
  dunes: { top: '#3d8be0', hor: '#f3dcb2', fog: 0.0035, g: ['#e0b878', '#d0a060'], steep: '#c08a4c', sun: 1.35, amb: 0.7, sunDir: [-0.6, -1, 0.2], sunCol: '#fff0d0' },
  snow: { top: '#6a92c8', hor: '#e8eef5', fog: 0.006, g: ['#f2f5fa', '#dfe7f0'], steep: '#9aa2ac', sun: 1.0, amb: 0.8, sunDir: [-0.3, -1, 0.5], snow: true },
  halfpipe: { top: '#3a2c66', hor: '#ff9e5a', bottom: '#5a2a1a', fog: 0.004, g: ['#b0603a', '#c27a48'], steep: '#c9b9a8', sun: 1.1, amb: 0.55, sunDir: [-0.9, -0.35, 0.2], sunCol: '#ffb070' },
  rocks: { top: '#4a3a3a', hor: '#c88a6a', bottom: '#301a14', fog: 0.0045, g: ['#4a4644', '#5a524c'], steep: '#2e2a28', sun: 1.0, amb: 0.55, sunDir: [-0.4, -1, 0.3], sunCol: '#ffd0b0' },
};

// =====================================================================
// Strecke aufbauen
// =====================================================================
let track = null, trackMeshes = [], solids = new Map(), snowPS = null, cpMeshes = [];
const groundMat = new B.StandardMaterial('groundMat', scene);
groundMat.specularColor = new C3(0.05, 0.05, 0.05);
groundMat.diffuseTexture = (() => {
  const N = 128, t = new B.DynamicTexture('detail', N, scene, true), ctx = t.getContext(), img = ctx.createImageData(N, N);
  for (let i = 0; i < N * N; i++) { const v = 205 + (Math.random() - 0.5) * 70; img.data.set([v, v, v, 255], i * 4); }
  ctx.putImageData(img, 0, 0); t.update(); t.wrapU = t.wrapV = B.Texture.WRAP_ADDRESSMODE; t.uScale = t.vScale = 120;
  return t;
})();

function vertexColored(mesh, hexCol) {
  const n = mesh.getTotalVertices(), c = hex(hexCol), cols = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) cols.set([c.r, c.g, c.b, 1], i * 4);
  mesh.setVerticesData(B.VertexBuffer.ColorKind, cols);
  return mesh;
}
function merged(name, parts, emissive) {
  const m = B.Mesh.MergeMeshes(parts, true, true);
  m.name = name;
  const mat = new B.StandardMaterial(name + 'Mat', scene);
  mat.specularColor = new C3(0.08, 0.08, 0.08);
  if (emissive) mat.emissiveColor = hex(emissive);
  m.material = mat; m.isPickable = false;
  return m;
}
const MB = B.MeshBuilder;
const DECOR_MODELS = {
  tree: () => {
    const t = vertexColored(MB.CreateCylinder('t', { height: 2.4, diameterTop: 0.25, diameterBottom: 0.4, tessellation: 6 }), '#5a3d24'); t.position.y = 1.2;
    const c = vertexColored(MB.CreateIcoSphere('c', { radius: 1.9, subdivisions: 1, flat: true }), '#2f6a24'); c.position.y = 3.4; c.scaling.y = 1.2;
    const c2 = vertexColored(MB.CreateIcoSphere('c2', { radius: 1.3, subdivisions: 1, flat: true }), '#3a7a2a'); c2.position.set(0.5, 4.6, 0.2);
    return merged('tree', [t, c, c2]);
  },
  pine: () => pineModel('#2a5a2a', '#2a5a2a'),
  snowpine: () => pineModel('#2a5038', '#f4f8ff'),
  deadtree: () => {
    const t = vertexColored(MB.CreateCylinder('t', { height: 3.5, diameterTop: 0.08, diameterBottom: 0.35, tessellation: 5 }), '#2a2420'); t.position.y = 1.75;
    const b1 = vertexColored(MB.CreateCylinder('b', { height: 1.6, diameterTop: 0.03, diameterBottom: 0.14, tessellation: 4 }), '#2a2420'); b1.position.set(0.45, 2.4, 0); b1.rotation.z = -0.9;
    const b2 = vertexColored(MB.CreateCylinder('b', { height: 1.3, diameterTop: 0.03, diameterBottom: 0.12, tessellation: 4 }), '#2a2420'); b2.position.set(-0.35, 2.0, 0.1); b2.rotation.z = 0.8;
    return merged('deadtree', [t, b1, b2]);
  },
  rock: () => { const r = vertexColored(MB.CreateIcoSphere('r', { radius: 1.2, subdivisions: 1, flat: true }), '#77736c'); r.scaling.set(1.3, 0.8, 1.1); r.position.y = 0.3; return merged('rock', [r]); },
  cactus: () => {
    const g = '#3d7a3a';
    const t = vertexColored(MB.CreateCylinder('t', { height: 3, diameter: 0.45, tessellation: 8 }), g); t.position.y = 1.5;
    const a = vertexColored(MB.CreateCylinder('a', { height: 1.1, diameter: 0.3, tessellation: 6 }), g); a.position.set(0.45, 1.9, 0);
    const b = vertexColored(MB.CreateCylinder('b', { height: 0.9, diameter: 0.28, tessellation: 6 }), g); b.position.set(-0.42, 1.6, 0);
    const c1 = vertexColored(MB.CreateCylinder('c', { height: 0.45, diameter: 0.28, tessellation: 6 }), g); c1.rotation.z = Math.PI / 2; c1.position.set(0.25, 1.45, 0);
    const c2 = vertexColored(MB.CreateCylinder('c', { height: 0.42, diameter: 0.26, tessellation: 6 }), g); c2.rotation.z = Math.PI / 2; c2.position.set(-0.22, 1.2, 0);
    return merged('cactus', [t, a, b, c1, c2]);
  },
  palm: () => {
    const t = vertexColored(MB.CreateCylinder('t', { height: 5, diameterTop: 0.2, diameterBottom: 0.35, tessellation: 6 }), '#8a6a44'); t.position.set(0.3, 2.5, 0); t.rotation.z = -0.12;
    const parts = [t];
    for (let i = 0; i < 6; i++) { const l = vertexColored(MB.CreateBox('l', { width: 2.4, height: 0.05, depth: 0.5 }), '#3d8a32'); const a = (i / 6) * Math.PI * 2; l.position.set(0.6 + Math.cos(a) * 1.1, 4.9, Math.sin(a) * 1.1); l.rotation.set(0, -a, -0.35); parts.push(l); }
    return merged('palm', parts);
  },
  pumpkin: () => {
    const p = vertexColored(MB.CreateSphere('p', { diameter: 0.9, segments: 8 }), '#ff7a10'); p.scaling.y = 0.75; p.position.y = 0.32;
    const s = vertexColored(MB.CreateCylinder('s', { height: 0.2, diameter: 0.08 }), '#3a5a20'); s.position.y = 0.72;
    return merged('pumpkin', [p, s], '#c04a00');
  },
  grave: () => { const g = vertexColored(MB.CreateBox('g', { width: 0.7, height: 1.0, depth: 0.18 }), '#6a6a72'); g.position.y = 0.45; g.rotation.x = 0.08; return merged('grave', [g]); },
  cone: () => {
    const c = vertexColored(MB.CreateCylinder('c', { height: 0.7, diameterTop: 0.04, diameterBottom: 0.38, tessellation: 10 }), '#ff6a10'); c.position.y = 0.35;
    const s = vertexColored(MB.CreateCylinder('s', { height: 0.12, diameterTop: 0.2, diameterBottom: 0.24, tessellation: 10 }), '#ffffff'); s.position.y = 0.42;
    return merged('cone', [c, s]);
  },
};
function pineModel(col, tip) {
  const t = vertexColored(MB.CreateCylinder('t', { height: 1.2, diameter: 0.3, tessellation: 6 }), '#4a3220'); t.position.y = 0.6;
  const c1 = vertexColored(MB.CreateCylinder('c', { height: 2.6, diameterTop: 0, diameterBottom: 2.4, tessellation: 7 }), col); c1.position.y = 2.2;
  const c2 = vertexColored(MB.CreateCylinder('c', { height: 2.0, diameterTop: 0, diameterBottom: 1.7, tessellation: 7 }), tip); c2.position.y = 3.6;
  return merged('pine', [t, c1, c2]);
}

function clearTrack() {
  for (const m of trackMeshes) m.dispose(false, m.material !== groundMat);
  trackMeshes = []; cpMeshes = []; solids = new Map();
  if (snowPS) { snowPS.dispose(); snowPS = null; }
  for (const id of [...remotes.keys()]) removeRemote(id);
}

function buildTrack(id) {
  clearTrack();
  track = getTrack(id);
  const L = LOOK[track.theme];
  // Himmel, Licht, Nebel
  skyMat.setColor3('top', hex(L.top)); skyMat.setColor3('horizon', hex(L.hor)); skyMat.setColor3('bottom', hex(L.bottom || L.g[0]));
  scene.fogColor = hex(L.hor); scene.fogDensity = L.fog;
  scene.clearColor = new B.Color4(...hex(L.hor).asArray(), 1);
  sun.direction = new V3(...L.sunDir).normalize(); sun.intensity = L.sun; sun.diffuse = hex(L.sunCol || '#fff6e8');
  hemi.intensity = L.amb; hemi.diffuse = L.night ? new C3(0.45, 0.45, 0.75) : new C3(0.9, 0.95, 1); hemi.groundColor = L.night ? new C3(0.05, 0.04, 0.08) : new C3(0.35, 0.3, 0.25);
  if (pipeline) pipeline.imageProcessing.exposure = L.night ? 1.4 : 1.1;

  // Boden
  const SUB = quality === 'high' ? 300 : quality === 'medium' ? 240 : 170;
  const ground = MB.CreateGround('ground', { width: track.size, height: track.size, subdivisions: SUB, updatable: true }, scene);
  const pos = ground.getVerticesData(B.VertexBuffer.PositionKind);
  for (let i = 0; i < pos.length; i += 3) pos[i + 1] = track.heightAt(pos[i], pos[i + 2]);
  ground.updateVerticesData(B.VertexBuffer.PositionKind, pos);
  const normals = [];
  B.VertexData.ComputeNormals(pos, ground.getIndices(), normals);
  ground.updateVerticesData(B.VertexBuffer.NormalKind, normals);
  const cols = new Float32Array((pos.length / 3) * 4);
  const g0 = hex(L.g[0]), g1 = hex(L.g[1]), steep = hex(L.steep), wood = hex('#b8834a'), pathC = L.path ? hex(L.path) : null;
  const lerp = (a, b, t) => C3.Lerp(a, b, clamp(t, 0, 1));
  for (let i = 0, v = 0; i < pos.length; i += 3, v += 4) {
    const x = pos[i], z = pos[i + 2], ny = normals[i + 1];
    const n = (Math.sin(x * 0.07 + Math.cos(z * 0.05) * 2) + Math.sin(z * 0.09 + x * 0.02)) * 0.25 + 0.5;
    let c = lerp(g0, g1, n);
    if (ny < 0.85) c = lerp(c, steep, (0.85 - ny) * 4);
    if (pathC) { const d = distToPath(track.path, x, z); if (d < 7) c = lerp(c, pathC, (7 - d) / 2); }
    if (track.rampAt(x, z)) c = wood;
    const k = 0.9 + Math.random() * 0.12;
    cols.set([c.r * k, c.g * k, c.b * k, 1], v);
  }
  ground.setVerticesData(B.VertexBuffer.ColorKind, cols);
  ground.material = groundMat; ground.receiveShadows = true; ground.isPickable = false;
  ground.freezeWorldMatrix();
  trackMeshes.push(ground);

  // Deko per Thin-Instances
  const byType = {};
  for (const d of track.decor) (byType[d.type] ||= []).push(d);
  for (const [type, list] of Object.entries(byType)) {
    const model = DECOR_MODELS[type](); model.receiveShadows = true;
    const m = new Float32Array(list.length * 16);
    list.forEach((d, i) => B.Matrix.Compose(new V3(d.s, d.s, d.s), Q.RotationAxis(V3.Up(), d.r), new V3(d.x, d.y - 0.05, d.z)).copyToArray(m, i * 16));
    model.thinInstanceSetBuffer('matrix', m, 16, true);
    model.alwaysSelectAsActiveMesh = true;
    if (shadowGen && quality === 'high') shadowGen.addShadowCaster(model);
    if (glow && type !== 'pumpkin') glow.addExcludedMesh(model);
    trackMeshes.push(model);
    const r = SOLID[type];
    if (r) for (const d of list) { const key = `${Math.floor(d.x / 8)},${Math.floor(d.z / 8)}`; if (!solids.has(key)) solids.set(key, []); solids.get(key).push({ x: d.x, z: d.z, r: r * d.s }); }
  }

  // Checkpoints
  if (track.checkpoints) {
    track.checkpoints.forEach((cp, i) => {
      const root = new B.TransformNode('cp' + i, scene);
      root.position.set(cp.x, track.heightAt(cp.x, cp.z), cp.z); root.rotation.y = cp.yaw;
      const mat = new B.StandardMaterial('cpMat' + i, scene);
      const tex = new B.DynamicTexture('cpTex' + i, { width: 256, height: 64 }, scene);
      tex.drawText(i === 0 ? 'START / ZIEL' : `CHECKPOINT ${i}`, null, 46, 'bold 34px sans-serif', '#ffffff', i === 0 ? '#111111' : '#1a5ad8', true);
      mat.diffuseTexture = tex; mat.emissiveColor = new C3(0.35, 0.35, 0.35);
      const postMat = new B.StandardMaterial('cpPost' + i, scene); postMat.diffuseColor = new C3(0.9, 0.9, 0.9);
      for (const sx of [-7, 7]) {
        const p = MB.CreateCylinder('post', { height: 4.6, diameter: 0.3, tessellation: 8 }, scene);
        p.position.set(sx, 2.3 + Math.max(0, track.heightAt(cp.x + Math.cos(cp.yaw) * sx, cp.z - Math.sin(cp.yaw) * sx) - root.position.y), 0);
        p.parent = root; p.material = postMat; trackMeshes.push(p);
      }
      const banner = MB.CreatePlane('banner', { width: 14.3, height: 1.4, sideOrientation: B.Mesh.DOUBLESIDE }, scene);
      banner.position.y = 4.6; banner.parent = root; banner.material = mat;
      trackMeshes.push(banner, root);
      cpMeshes.push({ root, mat, postMat });
    });
  }

  // Schnee
  if (L.snow) {
    snowPS = new B.ParticleSystem('snow', quality === 'low' ? 600 : 1800, scene);
    const t = new B.DynamicTexture('flake', 32, scene, false), ctx = t.getContext();
    const gr = ctx.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, 32, 32); t.hasAlpha = true; t.update();
    snowPS.particleTexture = t; snowPS.emitter = new V3(); snowPS.minEmitBox = new V3(-40, 15, -40); snowPS.maxEmitBox = new V3(40, 25, 40);
    snowPS.direction1 = new V3(-0.5, -1, -0.3); snowPS.direction2 = new V3(0.5, -1, 0.3); snowPS.minEmitPower = 2; snowPS.maxEmitPower = 3;
    snowPS.minSize = 0.06; snowPS.maxSize = 0.16; snowPS.minLifeTime = 6; snowPS.maxLifeTime = 9; snowPS.emitRate = quality === 'low' ? 100 : 300;
    snowPS.gravity = new V3(0, -0.5, 0); snowPS.blendMode = B.ParticleSystem.BLENDMODE_STANDARD; snowPS.color1 = snowPS.color2 = new B.Color4(1, 1, 1, 0.9);
    snowPS.start();
  }
  // Mond bei Nacht
  if (L.night) {
    const moon = MB.CreateSphere('moon', { diameter: 40, segments: 12 }, scene);
    moon.position.set(-300, 420, 600); moon.infiniteDistance = true;
    const mm = new B.StandardMaterial('moonMat', scene); mm.emissiveColor = new C3(0.9, 0.92, 1); mm.disableLighting = true; mm.fogEnabled = false;
    moon.material = mm; trackMeshes.push(moon);
  }
}

// =====================================================================
// Rad + Fahrer (aus Grundkörpern)
// =====================================================================
function tube(name, a, b, d, mat, parent) {
  const dir = b.subtract(a), len = dir.length();
  const m = MB.CreateCylinder(name, { height: len, diameter: d, tessellation: 8 }, scene);
  m.position = a.add(b).scaleInPlace(0.5);
  m.rotationQuaternion = new Q(); Q.FromUnitVectorsToRef(V3.Up(), dir.normalize(), m.rotationQuaternion);
  m.material = mat; m.parent = parent; return m;
}
function wheel(name, mat, rimMat, parent, z) {
  const w = new B.TransformNode(name, scene); w.parent = parent; w.position.set(0, 0.34, z);
  const tire = MB.CreateTorus(name + 't', { diameter: 0.62, thickness: 0.075, tessellation: 24 }, scene); tire.rotation.z = Math.PI / 2; tire.parent = w; tire.material = mat;
  const rim = MB.CreateTorus(name + 'r', { diameter: 0.56, thickness: 0.025, tessellation: 20 }, scene); rim.rotation.z = Math.PI / 2; rim.parent = w; rim.material = rimMat;
  for (let i = 0; i < 3; i++) { const s = MB.CreateBox('sp', { width: 0.012, height: 0.56, depth: 0.012 }, scene); s.rotation.x = (i / 3) * Math.PI; s.parent = w; s.material = rimMat; }
  const hub = MB.CreateCylinder('hub', { height: 0.1, diameter: 0.06 }, scene); hub.rotation.z = Math.PI / 2; hub.parent = w; hub.material = rimMat;
  return w;
}

const sharedMats = (() => {
  const mk = (n, c, spec = 0.1) => { const m = new B.StandardMaterial(n, scene); m.diffuseColor = hex(c); m.specularColor = new C3(spec, spec, spec); return m; };
  return { tire: mk('tire', '#1a1a1a', 0.05), rim: mk('rim', '#b8bcc2', 0.6), dark: mk('dark', '#222428', 0.3), skin: mk('skin', '#e8b48e', 0.05), pants: mk('pants', '#2a2e38', 0.05), shoe: mk('shoe', '#111111', 0.1), seat: mk('seat', '#151515', 0.2) };
})();

function createBikeModel(color) {
  const col = hex(color);
  const frameMat = new B.StandardMaterial('frame', scene); frameMat.diffuseColor = col; frameMat.specularColor = new C3(0.6, 0.6, 0.6); frameMat.specularPower = 64;
  const jerseyMat = new B.StandardMaterial('jersey', scene); jerseyMat.diffuseColor = col.scale(0.9); jerseyMat.specularColor = new C3(0.05, 0.05, 0.05);
  const helmetMat = new B.StandardMaterial('helmet', scene); helmetMat.diffuseColor = C3.Lerp(col, C3.White(), 0.35); helmetMat.specularColor = new C3(0.5, 0.5, 0.5);
  const M = sharedMats;

  const root = new B.TransformNode('bike', scene); root.rotationQuaternion = new Q();
  const model = new B.TransformNode('model', scene); model.parent = root; model.position.y = 0.6;
  const inner = new B.TransformNode('inner', scene); inner.parent = model; inner.position.y = -0.6;

  // Rahmen (dreht sich beim Tailwhip um das Steuerrohr)
  const HT = new V3(0, 0.9, 0.42);
  const frame = new B.TransformNode('frameP', scene); frame.parent = inner; frame.position.copyFrom(HT);
  const rel = (x, y, z) => new V3(x, y, z).subtract(HT);
  const BB = rel(0, 0.33, -0.02), ST = rel(0, 0.92, -0.2), HTt = rel(0, 0.98, 0.4), HTb = rel(0, 0.8, 0.45), RA = rel(0, 0.34, -0.52);
  tube('tt', ST, HTt, 0.05, frameMat, frame); tube('dt', BB, HTb, 0.06, frameMat, frame); tube('st', BB, ST, 0.045, frameMat, frame);
  tube('cs1', BB.add(new V3(0.05, 0, 0)), RA.add(new V3(0.05, 0, 0)), 0.03, frameMat, frame); tube('cs2', BB.add(new V3(-0.05, 0, 0)), RA.add(new V3(-0.05, 0, 0)), 0.03, frameMat, frame);
  tube('ss1', ST.add(new V3(0.04, -0.05, 0)), RA.add(new V3(0.05, 0, 0)), 0.025, frameMat, frame); tube('ss2', ST.add(new V3(-0.04, -0.05, 0)), RA.add(new V3(-0.05, 0, 0)), 0.025, frameMat, frame);
  tube('ht', HTb, HTt, 0.07, frameMat, frame);
  tube('sp', ST, ST.add(new V3(0, 0.12, -0.04)), 0.03, M.rim, frame);
  const seat = MB.CreateBox('seat', { width: 0.14, height: 0.06, depth: 0.28 }, scene); seat.position = ST.add(new V3(0, 0.15, -0.03)); seat.parent = frame; seat.material = M.seat;
  const crank = new B.TransformNode('crank', scene); crank.parent = frame; crank.position.copyFrom(BB);
  const ring = MB.CreateCylinder('ring', { height: 0.02, diameter: 0.2, tessellation: 16 }, scene); ring.rotation.z = Math.PI / 2; ring.position.x = 0.06; ring.parent = crank; ring.material = M.rim;
  for (const s of [1, -1]) { const arm = MB.CreateBox('crankArm', { width: 0.02, height: 0.34, depth: 0.03 }, scene); arm.position.x = 0.09 * s; arm.position.y = 0.0; arm.parent = crank; arm.material = M.dark; arm.rotation.x = s > 0 ? 0 : Math.PI; }
  const rearWheel = wheel('rw', M.tire, M.rim, frame, -0.52 - HT.z); rearWheel.position.y = 0.34 - HT.y;

  // Gabel + Vorderrad (bleibt beim Tailwhip), Lenker (dreht beim Barspin)
  const front = new B.TransformNode('front', scene); front.parent = inner;
  tube('fork1', new V3(0.05, 0.85, 0.44), new V3(0.05, 0.34, 0.56), 0.035, M.rim, front);
  tube('fork2', new V3(-0.05, 0.85, 0.44), new V3(-0.05, 0.34, 0.56), 0.035, M.rim, front);
  const frontWheel = wheel('fw', M.tire, M.rim, front, 0.56);
  const bar = new B.TransformNode('bar', scene); bar.parent = inner; bar.position.set(0, 1.03, 0.38);
  tube('stem', new V3(0, -0.06, 0.02), new V3(0, 0.03, -0.02), 0.05, M.dark, bar);
  tube('handlebar', new V3(-0.36, 0.05, -0.04), new V3(0.36, 0.05, -0.04), 0.03, M.dark, bar);

  // Fahrer: Hüfte -> Oberkörper -> Kopf/Arme, Hüfte -> Beine
  const rider = new B.TransformNode('rider', scene); rider.parent = inner;
  const hips = new B.TransformNode('hips', scene); hips.parent = rider;
  const torso = new B.TransformNode('torso', scene); torso.parent = hips;
  const tb = MB.CreateBox('torsoM', { width: 0.36, height: 0.56, depth: 0.22 }, scene); tb.position.y = 0.28; tb.parent = torso; tb.material = jerseyMat;
  const head = MB.CreateSphere('head', { diameter: 0.22, segments: 10 }, scene); head.position.y = 0.7; head.parent = torso; head.material = M.skin;
  const helmet = MB.CreateSphere('helmet', { diameter: 0.27, segments: 10, slice: 0.55 }, scene); helmet.position.y = 0.72; helmet.parent = torso; helmet.material = helmetMat;
  const limb = (name, parent, x, y, len, d, mat, endMat) => {
    const n = new B.TransformNode(name, scene); n.parent = parent; n.position.set(x, y, 0);
    const m = MB.CreateCapsule(name + 'M', { height: len, radius: d / 2, tessellation: 8 }, scene); m.position.y = -len / 2; m.parent = n; m.material = mat;
    if (endMat) { const e = MB.CreateBox('end', { width: d * 1.1, height: d * 0.7, depth: d * 2.2 }, scene); e.position.set(0, -len + d * 0.2, d * 0.5); e.parent = n; e.material = endMat; }
    return n;
  };
  const armL = limb('armL', torso, -0.21, 0.5, 0.58, 0.09, jerseyMat), armR = limb('armR', torso, 0.21, 0.5, 0.58, 0.09, jerseyMat);
  const legL = limb('legL', hips, -0.11, 0, 0.72, 0.13, M.pants, M.shoe), legR = limb('legR', hips, 0.11, 0, 0.72, 0.13, M.pants, M.shoe);

  const meshes = root.getChildMeshes();
  for (const m of meshes) { m.isPickable = false; if (shadowGen) shadowGen.addShadowCaster(m, false); }
  return {
    root, model, inner, frame, front, bar, rider, hips, torso, armL, armR, legL, legR, rearWheel, frontWheel, crank,
    wheelRot: 0, mats: [frameMat, jerseyMat, helmetMat],
    dispose() { if (shadowGen) for (const m of meshes) shadowGen.removeShadowCaster(m, false); rider.dispose(); root.dispose(); for (const m of this.mats) m.dispose(); },
  };
}

// ---------------------------------------------------------------------
// Posen für Tricks
// ---------------------------------------------------------------------
const DEFAULT_POSE = { hipY: 0.98, hipZ: -0.16, hipRx: 0, riderX: 0, torso: 0.6, armLx: -1.35, armLz: -0.12, armRx: -1.35, armRz: 0.12, legLx: -0.25, legLz: -0.04, legRx: -0.25, legRz: 0.04, bar: 0, whip: 0, roll: 0, pitch: 0 };
const POSES = {
  nohander: { armLx: -0.4, armLz: -2.2, armRx: -0.4, armRz: 2.2, torso: 0.15 },
  nofooter: { legLz: -1.2, legRz: 1.2, legLx: 0.2, legRx: 0.2, hipY: 1.08 },
  superman: { hipZ: -0.55, hipY: 1.18, torso: 1.45, legLx: 1.45, legRx: 1.45, legLz: -0.15, legRz: 0.15, armLx: -2.3, armRx: -2.3 },
  cancan: { legRz: -1.0, legRx: -0.9, hipY: 1.04 },
  nacnac: { legRx: 1.0, legRz: 1.25, riderX: -0.12, hipY: 1.05 },
  tabletop: { roll: 1.15, torso: 0.35, riderX: -0.1 },
  whip: { whip: 0.9, roll: 0.45 },
  tailwhip: { legLz: -0.8, legRz: 0.8, hipY: 1.12, $whip: 1 },
  barspin: { armLz: -0.9, armRz: 0.9, armLx: -0.8, armRx: -0.8, $bar: 1 },
  doublebar: { armLz: -0.9, armRz: 0.9, armLx: -0.8, armRx: -0.8, $bar: 2 },
  seatgrab: { armRx: 0.35, armRz: 0.35, torso: 0.35 },
  heelclicker: { legLx: -1.7, legRx: -1.7, legLz: 0.25, legRz: -0.25, hipY: 1.12, torso: 0.3 },
  cliffhanger: { torso: -0.2, hipY: 1.55, hipZ: 0.15, legLx: -1.3, legRx: -1.3, armLx: -0.2, armRx: -0.2, armLz: -0.5, armRz: 0.5 },
  lazyboy: { torso: -1.3, armLx: -2.9, armRx: -2.9, legLx: -1.2, legRx: -1.2, hipY: 1.12 },
  indian: { legLx: 1.15, legRx: 0.9, legLz: 0.45, legRz: -0.45, hipY: 1.06 },
  turndown: { bar: 1.2, whip: -0.4, torso: 0.3, roll: -0.5 },
  rocksolid: { hipY: 1.65, hipZ: -0.1, legLx: 1.6, legRx: 1.6, torso: 1.5, armLx: -1.05, armRx: -1.05, roll: 0.35 },
  kissofdeath: { pitch: 1.2, torso: -0.45, legLx: -0.6, legRx: -0.6, hipY: 1.05 },
  candybar: { legLx: -2.3, legLz: 0.35, hipY: 1.06 },
  supermanseat: { hipZ: -0.55, hipY: 1.18, torso: 1.45, legLx: 1.45, legRx: 1.45, armLx: -2.3, armRx: 0.4 },
};
const POSE_CRASH = { hipY: 0.35, hipZ: -0.6, hipRx: 1.3, riderX: -0.7, torso: 0.2, armLx: -2.5, armLz: -1.2, armRx: -0.5, armRz: 1.4, legLx: -0.8, legLz: -0.5, legRx: 0.5, legRz: 0.6, roll: 1.45 };
const POSE_STAND = { hipY: 0.94, hipZ: 0, torso: 0.05, armLx: 0, armLz: -0.1, armRx: 0, armRz: 0.1, legLx: 0, legLz: 0, legRx: 0, legRz: 0 };

function computePose(o) {
  const p = { ...DEFAULT_POSE };
  if (o.walk) { Object.assign(p, POSE_STAND); const s = Math.sin(o.walkPhase) * Math.min(1, o.walkSpeed / 2) * 0.6; p.legLx = s; p.legRx = -s; p.armLx = -s * 0.8; p.armRx = s * 0.8; return p; }
  if (o.crash) { const e = Math.min(1, o.crashT * 4); for (const k in POSE_CRASH) p[k] = p[k] + (POSE_CRASH[k] - p[k]) * e; return p; }
  // Treten
  const c = o.crank || 0;
  p.legLx += Math.sin(c) * 0.28; p.legRx += Math.sin(c + Math.PI) * 0.28;
  if (o.trick >= 0 && TRICKS[o.trick]) {
    const def = POSES[TRICKS[o.trick].id], t = clamp(o.trickT, 0, 1), e = Math.pow(Math.sin(Math.PI * t), 0.55);
    for (const k in def) if (k[0] !== '$') p[k] = p[k] + (def[k] - p[k]) * e;
    if (def.$whip) p.whip = t * Math.PI * 2 * def.$whip;
    if (def.$bar) p.bar = t * Math.PI * 2 * def.$bar;
  } else if (o.air) { p.hipY = 1.06; p.legLx = p.legRx = -0.4; }
  return p;
}
function applyPose(m, p, crankAngle) {
  m.hips.position.set(p.riderX, p.hipY, p.hipZ); m.hips.rotation.x = p.hipRx;
  m.torso.rotation.x = p.torso;
  m.armL.rotation.set(p.armLx, 0, p.armLz); m.armR.rotation.set(p.armRx, 0, p.armRz);
  m.legL.rotation.set(p.legLx, 0, p.legLz); m.legR.rotation.set(p.legRx, 0, p.legRz);
  m.bar.rotation.y = p.bar; m.frame.rotation.y = p.whip;
  m.model.rotation.set(-p.pitch, 0, p.roll);
  m.crank.rotation.x = crankAngle;
}

// =====================================================================
// Eingabe
// =====================================================================
const keys = new Set();
const input = { steer: 0, brake: false, jump: false, back: false, front: false, sprint: false, walkFwd: false };
let touchSteer = 0, chatOpen = false;
addEventListener('keydown', (e) => {
  if (chatOpen) { if (e.key === 'Escape') closeChat(); return; }
  if (!inGame()) return;
  if (e.code === 'Enter') { openChat(); e.preventDefault(); return; }
  if (e.code === 'Escape') { toggleMenu(); return; }
  if (!$('menu').hidden || !$('board').hidden || !$('help').hidden) return;
  if (e.repeat) return;
  keys.add(e.code);
  if (['Space', 'KeyW', 'ArrowUp'].includes(e.code)) jumpPressed = true;
  if (e.code === 'KeyC') cycleCam();
  if (e.code === 'KeyX') toggleWalk();
  if (e.code === 'KeyR') respawn(true);
  if (e.code === 'KeyT') toggleTrickPanel();
  const dig = /^Digit(\d)$/.exec(e.code); if (dig) startTrick((+dig[1] + 9) % 10);
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
let jumpPressed = false;

const steerEl = $('steer');
const releaseSteer = () => { steerEl.value = 0; touchSteer = 0; };
steerEl.addEventListener('input', () => (touchSteer = steerEl.value / 100));
for (const ev of ['pointerup', 'pointercancel', 'touchend', 'touchcancel', 'mouseup']) steerEl.addEventListener(ev, releaseSteer);
const holdBtn = (id, prop) => {
  const el = $(id);
  const on = (e) => { e.preventDefault(); input[prop] = true; el.classList.add('on'); if (prop === 'jump') jumpPressed = true; };
  const off = () => { input[prop] = false; el.classList.remove('on'); };
  el.addEventListener('pointerdown', on); el.addEventListener('pointerup', off); el.addEventListener('pointerleave', off); el.addEventListener('pointercancel', off);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
};
holdBtn('bBrake', 'brake'); holdBtn('bJump', 'jump'); holdBtn('bBack', 'back'); holdBtn('bFront', 'front');
$('bTricks').onclick = () => toggleTrickPanel();
$('bWalk').onclick = () => toggleWalk();
$('bCam').onclick = () => cycleCam();
$('menuBtn').onclick = () => toggleMenu();

function readInput() {
  const k = (...c) => c.some((x) => keys.has(x));
  const kbSteer = (k('KeyD', 'ArrowRight') ? 1 : 0) - (k('KeyA', 'ArrowLeft') ? 1 : 0);
  return {
    steer: clamp(kbSteer + touchSteer, -1, 1),
    brake: input.brake || k('KeyS', 'ArrowDown'),
    jumpHeld: input.jump || k('Space', 'KeyW', 'ArrowUp'),
    back: input.back || k('KeyQ'),
    front: input.front || k('KeyE'),
    sprint: k('ShiftLeft', 'ShiftRight'),
  };
}

// Trick-Liste
const trickPanel = $('trickPanel');
trickPanel.innerHTML = TRICKS.map((t, i) => `<button data-i="${i}">${esc(t.name)}<small>${t.pts}${i < 10 && !isTouch ? ` · [${(i + 1) % 10}]` : ''}</small></button>`).join('') +
  `<div class="info">Automatisch: Backflip ${AUTO_TRICKS.backflip.pts} · Frontflip ${AUTO_TRICKS.frontflip.pts} · Doppel-Flip ${AUTO_TRICKS.double_backflip.pts} · 180/360/540/720 Drehung (in der Luft lenken) · Drift (Bremse + scharf lenken) · Big Air · Combo-Bonus +50 % je weiterem Trick</div>`;
trickPanel.addEventListener('pointerdown', (e) => { const b = e.target.closest('button'); if (b) { e.preventDefault(); startTrick(+b.dataset.i); } });
function toggleTrickPanel() { trickPanel.hidden = !trickPanel.hidden; $('bTricks').classList.toggle('on', !trickPanel.hidden); }

// =====================================================================
// Physik (lokal, wie im Einzelspieler – der Server prüft Plausibilität)
// =====================================================================
const G = 9.81, DT = 1 / 120;
const me = {
  pos: new V3(), vel: new V3(), yaw: 0, q: new Q(), groundPitch: 0, groundRoll: 0, lean: 0,
  grounded: true, crashed: false, crashT: 0, walking: false, walker: { x: 0, y: 0, z: 0, yaw: 0, phase: 0, speed: 0 },
  air: { t: 0, flip: 0, spin: 0, vert: false, assist: 0, assistAxis: new V3(), assistDir: 1 },
  trick: null, combo: [], drift: 0, crank: 0, wheel: 0, safe: [], safeT: 0, steerS: 0, backT: 0,
  points: 0, bestCombo: 0, cpNext: 0, lapStart: 0, bestLap: null, respawnFlag: 0,
};
let model = null;

const H = (x, z) => track.heightAt(x, z);
function normalAt(x, z) {
  const e = 0.35;
  return new V3(H(x - e, z) - H(x + e, z), 2 * e, H(x, z - e) - H(x, z + e)).normalize();
}
const fwdOf = (q) => new V3(0, 0, 1).rotateByQuaternionToRef(q, new V3());
const upOf = (q) => new V3(0, 1, 0).rotateByQuaternionToRef(q, new V3());
const rightOf = (q) => new V3(1, 0, 0).rotateByQuaternionToRef(q, new V3());

function placeAt(x, z, yaw, speed = 0) {
  me.pos.set(x, H(x, z), z); me.yaw = yaw;
  me.vel.set(Math.sin(yaw) * speed, 0, Math.cos(yaw) * speed);
  me.grounded = true; me.crashed = false; me.crashT = 0; me.trick = null; me.combo = []; me.drift = 0;
  me.air.t = 0; me.steerS = 0;
  updateGroundOrientation(1);
}

function respawn(toStart) {
  if (!track || me.walking) return;
  const s = me.safe.length > 3 && !toStart ? me.safe[me.safe.length - 4] : null;
  if (s) placeAt(s.x, s.z, s.yaw, 3);
  else { placeAt(track.spawn.x, track.spawn.z, track.spawn.yaw, 0); me.safe = []; }
  me.respawnFlag = toStart || !s ? 2 : 1;
  if (toStart && track.checkpoints) { me.cpNext = 0; me.lapStart = 0; updateLapUi(); }
  sendState();
}

function updateGroundOrientation(k) {
  const s = Math.sin(me.yaw), c = Math.cos(me.yaw), x = me.pos.x, z = me.pos.z;
  const gp = Math.atan2(H(x + s * 0.55, z + c * 0.55) - H(x - s * 0.55, z - c * 0.55), 1.1);
  const gr = Math.atan2(H(x + c * 0.3, z - s * 0.3) - H(x - c * 0.3, z + s * 0.3), 0.6);
  me.groundPitch += (gp - me.groundPitch) * k; me.groundRoll += (gr - me.groundRoll) * k;
  Q.RotationYawPitchRollToRef(me.yaw, -me.groundPitch, me.groundRoll + me.lean, me.q);
}

function collideSolids(p, rad, onHit) {
  const cx = Math.floor(p.x / 8), cz = Math.floor(p.z / 8);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const list = solids.get(`${cx + i},${cz + j}`); if (!list) continue;
    for (const s of list) {
      const dx = p.x - s.x, dz = p.z - s.z, d = Math.hypot(dx, dz), min = s.r + rad;
      if (d < min && d > 1e-4) { p.x = s.x + (dx / d) * min; p.z = s.z + (dz / d) * min; onHit(dx / d, dz / d); }
    }
  }
}

function step(dt, inp) {
  const lim = track.size / 2 - 1.5;
  if (me.walking) return stepWalk(dt, inp);
  if (me.crashed) {
    me.crashT += dt;
    me.vel.scaleInPlace(Math.max(0, 1 - 3 * dt));
    me.pos.addInPlace(me.vel.scale(dt)); me.pos.y = H(me.pos.x, me.pos.z);
    if (me.crashT > 2.2) respawn(false);
    return;
  }
  // Lenkung glätten
  me.steerS += (inp.steer - me.steerS) * Math.min(1, dt * 10);
  if (me.grounded) stepGround(dt, inp); else stepAir(dt, inp);
  // Arena-Grenzen
  if (Math.abs(me.pos.x) > lim) { me.pos.x = Math.sign(me.pos.x) * lim; me.vel.x *= -0.3; }
  if (Math.abs(me.pos.z) > lim) { me.pos.z = Math.sign(me.pos.z) * lim; me.vel.z *= -0.3; }
  // Hindernisse
  if (me.pos.y - H(me.pos.x, me.pos.z) < 3) {
    collideSolids(me.pos, 0.35, (nx, nz) => {
      const vn = me.vel.x * nx + me.vel.z * nz;
      if (vn < 0) {
        if (-vn > 8) crash('Volle Wucht ins Hindernis!');
        me.vel.x -= nx * vn * 1.3; me.vel.z -= nz * vn * 1.3;
      }
    });
  }
  // sichere Respawn-Punkte merken
  me.safeT += dt;
  if (me.grounded && me.safeT > 0.5 && normalAt(me.pos.x, me.pos.z).y > 0.85) {
    me.safeT = 0; me.safe.push({ x: me.pos.x, z: me.pos.z, yaw: me.yaw }); if (me.safe.length > 12) me.safe.shift();
  }
}

function stepGround(dt, inp) {
  const n = normalAt(me.pos.x, me.pos.z);
  const hf = new V3(Math.sin(me.yaw), 0, Math.cos(me.yaw));
  const f = hf.subtract(n.scale(V3.Dot(hf, n))).normalize();
  const r = V3.Cross(n, f).normalize();
  const v = me.vel;
  v.y -= G * dt;
  let vf = V3.Dot(v, f);
  // Treten (automatisch), Bremse
  const target = inp.sprint ? 15.5 : 11.5;
  if (!inp.brake && vf < target) v.addInPlace(f.scale(Math.min((vf < 3 ? 6 : 4) * dt, target - vf)));
  if (inp.brake) { const d = Math.min(Math.abs(vf), 11 * dt) * Math.sign(vf); v.subtractInPlace(f.scale(d)); }
  // Rollwiderstand + Luft
  const sp = v.length();
  v.scaleInPlace(1 - (0.03 + 0.0035 * sp) * dt);
  // Drift: Bremse + scharf lenken bei Tempo
  const drifting = inp.brake && Math.abs(me.steerS) > 0.55 && Math.abs(vf) > 6;
  if (drifting) me.drift += dt;
  else if (me.drift > 0) { if (me.drift >= 1.2) landCombo([me.drift >= 3 ? 'longdrift' : 'drift'], 0); me.drift = 0; }
  // Seitenhaftung
  const vl = V3.Dot(v, r), grip = drifting ? 1.6 : 14;
  v.subtractInPlace(r.scale(vl * Math.min(1, grip * dt)));
  // Lenken
  vf = V3.Dot(v, f);
  const turn = me.steerS * (Math.min(1, Math.abs(vf) / 2.5) * 2.1) / (1 + Math.abs(vf) * 0.045) * (drifting ? 1.5 : 1) * Math.sign(vf || 1);
  me.yaw = wrapA(me.yaw + turn * dt);
  me.lean += ((-turn * Math.abs(vf) * 0.07) - me.lean) * Math.min(1, dt * 6); me.lean = clamp(me.lean, -0.65, 0.65);
  // Rückwärts rollen (z. B. an der Rampe) -> umdrehen
  if (vf < -1.2) { me.backT += dt; if (me.backT > 0.25) { me.yaw = wrapA(me.yaw + Math.PI); me.backT = 0; } } else me.backT = 0;
  // Sprung
  if (jumpPressed) { v.addInPlace(n.scale(5.2)); v.y += 0.6; }
  if (v.length() > BIKE_MAX_SPEED) v.scaleInPlace(BIKE_MAX_SPEED / v.length());
  const before = v.length();
  me.pos.addInPlace(v.scale(dt));
  const gh = H(me.pos.x, me.pos.z), gap = me.pos.y - gh;
  const n2 = normalAt(me.pos.x, me.pos.z), vn = V3.Dot(v, n2);
  if (gap < 0.04 && vn < 0.6 && !jumpPressed) { // bewegt sich das Rad deutlich von der Fläche weg -> abheben
    me.pos.y = gh;
    if (vn < 0) {
      v.subtractInPlace(n2.scale(vn));
      if (vn < -0.3) { const l = v.length(); if (l > 0.01) v.scaleInPlace(Math.sqrt(l * l + 0.85 * vn * vn) / l); } // Energie in Übergängen erhalten
      if (v.length() > before) v.scaleInPlace(before / v.length());
    }
    me.crank += vf * dt * 2.4 * (inp.brake ? 0 : 1);
    updateGroundOrientation(Math.min(1, dt * 18));
  } else {
    takeOff(n);
  }
  jumpPressed = false;
  me.wheel += vf * dt / 0.34;
}

function takeOff(n) {
  me.grounded = false;
  const a = me.air;
  a.t = 0; a.flip = 0; a.spin = 0; a.assist = 0;
  // Vert-Air: steil nach oben von einer steilen Wand (Normalenprobe etwas hinter dem Rad, nicht direkt auf der Kante)
  const vh = Math.hypot(me.vel.x, me.vel.z);
  if (vh > 0.1) { const wn = normalAt(me.pos.x - (me.vel.x / vh) * 0.9, me.pos.z - (me.vel.z / vh) * 0.9); if (wn.y < n.y) n = wn; }
  a.vert = n.y < 0.6 && me.vel.y > vh * 0.6 && me.vel.y > 2;
  me.combo = []; me.trick = null; me.lean = 0;
  Q.RotationYawPitchRollToRef(me.yaw, -me.groundPitch, me.groundRoll, me.q);
  if (a.vert) {
    // Vert-Air (Halfpipe/Bowl): gerade nach oben, automatisch 180° zurück in die Rampe drehen
    const nh = new V3(n.x, 0, n.z).normalize();
    const out = me.vel.x * nh.x + me.vel.z * nh.z;
    if (out < 0) { me.vel.x -= nh.x * out; me.vel.z -= nh.z * out; }
    me.vel.x += nh.x * 0.35; me.vel.z += nh.z * 0.35;
    a.assistAxis.copyFrom(n); a.assistDir = me.steerS < -0.2 ? -1 : 1;
  }
}

function stepAir(dt, inp) {
  const a = me.air;
  a.t += dt;
  jumpPressed = false;
  me.vel.y -= G * dt;
  me.pos.addInPlace(me.vel.scale(dt));
  // Salto: Drehung um die eigene Querachse (nose up = Backflip)
  const flipIn = (inp.back ? 1 : 0) - (inp.front ? 1 : 0);
  const R = rightOf(me.q);
  const rotUp = (ang) => { Q.RotationAxis(R, -ang).multiplyToRef(me.q, me.q); a.flip += ang; };
  if (flipIn) rotUp(flipIn * 6.2 * dt);
  else {
    // Nase folgt sanft der Flugrichtung (erleichtert die Landung)
    const F = fwdOf(me.q), U = upOf(me.q);
    const vp = me.vel.subtract(R.scale(V3.Dot(me.vel, R)));
    if (vp.length() > 1.5) {
      vp.normalize();
      const ang = Math.atan2(V3.Dot(vp, U), V3.Dot(vp, F));
      if (Math.abs(ang) < 1.5) rotUp(clamp(ang, -2.4 * dt, 2.4 * dt));
    }
  }
  // Drehung (Spin) mit Lenken bzw. Vert-Hilfe
  if (Math.abs(inp.steer) > 0.2) {
    const s = inp.steer * 6.5 * dt;
    Q.RotationAxis(V3.Up(), s).multiplyToRef(me.q, me.q); a.spin += s; a.assist = Math.PI;
  } else if (a.vert && a.assist < Math.PI) {
    const s = Math.min(Math.PI - a.assist, 4.2 * dt);
    Q.RotationAxis(a.assistAxis, s * a.assistDir).multiplyToRef(me.q, me.q); a.assist += s; a.spin += s;
  }
  me.q.normalize();
  // Trick-Fortschritt
  if (me.trick) {
    me.trick.t += dt;
    const def = TRICKS[me.trick.i];
    if (me.trick.t >= def.dur) { me.combo.push(def.id); showCombo(); me.trick = null; }
  }
  const F = fwdOf(me.q);
  me.yaw = Math.atan2(F.x, F.z);
  // Landung?
  const gh = H(me.pos.x, me.pos.z);
  if (me.pos.y <= gh) land(gh);
}

function land(gh) {
  me.pos.y = gh;
  const n = normalAt(me.pos.x, me.pos.z);
  const F = fwdOf(me.q), U = upOf(me.q);
  const a = me.air;
  if (me.trick) return crash('Trick nicht fertig!');
  if (Math.abs(V3.Dot(F, n)) > (a.vert ? 0.85 : 0.62) || V3.Dot(U, n) < (a.vert ? 0.3 : 0.45)) return crash(V3.Dot(U, n) < 0 ? 'Kopfüber gelandet!' : 'Schief gelandet!');
  // sauber gelandet
  const vn = V3.Dot(me.vel, n); if (vn < 0) me.vel.subtractInPlace(n.scale(vn));
  if (Math.hypot(F.x, F.z) > 0.25) me.yaw = Math.atan2(F.x, F.z);
  else me.yaw = F.y > 0 ? Math.atan2(-U.x, -U.z) : Math.atan2(U.x, U.z);
  const tricks = [...me.combo];
  const flips = Math.floor((Math.abs(a.flip) + 0.75) / (Math.PI * 2));
  if (flips > 0) { const k = Math.min(3, flips); tricks.unshift((k === 1 ? '' : k === 2 ? 'double_' : 'triple_') + (a.flip > 0 ? 'backflip' : 'frontflip')); }
  const halves = Math.floor((Math.abs(a.spin) + 0.6) / Math.PI);
  if (halves > 0) tricks.push('spin' + Math.min(900, halves * 180));
  const hv = me.vel.x * Math.sin(me.yaw) + me.vel.z * Math.cos(me.yaw);
  if (hv < -1.5 && !a.vert) { me.yaw = wrapA(me.yaw + Math.PI); tricks.push('revert'); }
  if (a.t > 2.2) tricks.push('bigair');
  me.grounded = true; me.combo = [];
  updateGroundOrientation(1);
  if (tricks.length) landCombo(tricks, a.t);
}

function crash(text) {
  if (me.crashed) return;
  me.crashed = true; me.crashT = 0; me.grounded = true; me.trick = null; me.combo = []; me.drift = 0;
  me.pos.y = H(me.pos.x, me.pos.z);
  me.vel.y = 0; me.vel.scaleInPlace(0.5);
  Q.RotationYawPitchRollToRef(me.yaw, 0, 0, me.q);
  popup('💥 Crash!', text, 'crash');
  $('combo').textContent = '';
}

function startTrick(i) {
  if (!track || me.grounded || me.crashed || me.walking || me.trick || !TRICKS[i]) return;
  me.trick = { i, t: 0 };
  for (const b of trickPanel.querySelectorAll('button')) b.classList.toggle('active', +b.dataset.i === i);
  setTimeout(() => trickPanel.querySelectorAll('button.active').forEach((b) => b.classList.remove('active')), TRICKS[i].dur * 1000);
}

function landCombo(ids, air) {
  const score = comboScore(ids, air);
  if (!score) return;
  me.points += score;
  popup(`+${fmtPts(score)}`, ids.map(trickName).join(' + ') + (ids.length > 1 ? ` (Combo ×${ids.length})` : ''), 'good');
  $('combo').textContent = '';
  send({ t: 'combo', tricks: ids, air });
  updateScoreUi();
}

function showCombo() {
  const names = me.combo.map(trickName);
  $('combo').textContent = names.join(' + ');
}

// Absteigen / Laufen
function toggleWalk() {
  if (!track || me.crashed) return;
  if (!me.walking) {
    if (!me.grounded || me.vel.length() > 3) return popup('Erst anhalten!', 'Bremse drücken, dann absteigen', '');
    me.walking = true;
    const s = Math.sin(me.yaw), c = Math.cos(me.yaw);
    Object.assign(me.walker, { x: me.pos.x + c * 0.9, z: me.pos.z - s * 0.9, yaw: me.yaw, speed: 0 });
    me.walker.y = H(me.walker.x, me.walker.z);
    me.vel.set(0, 0, 0);
    model.rider.parent = null;
    $('bWalk').textContent = '🚲 Aufsteigen';
  } else {
    const d = Math.hypot(me.walker.x - me.pos.x, me.walker.z - me.pos.z);
    if (d > 3.5) return popup('Zu weit weg', 'Geh zurück zu deinem Rad', '');
    me.walking = false;
    model.rider.parent = model.inner; model.rider.position.set(0, 0, 0); model.rider.rotationQuaternion = null; model.rider.rotation.set(0, 0, 0);
    $('bWalk').textContent = '🚶 Absteigen';
    updateGroundOrientation(1);
  }
}
function stepWalk(dt, inp) {
  const w = me.walker;
  w.yaw = wrapA(w.yaw + inp.steer * 2.5 * dt);
  const sp = inp.jumpHeld ? (inp.sprint ? 5 : 2.6) : inp.brake ? -1.5 : 0;
  w.speed += (sp - w.speed) * Math.min(1, dt * 8);
  const p = { x: w.x + Math.sin(w.yaw) * w.speed * dt, z: w.z + Math.cos(w.yaw) * w.speed * dt };
  const lim = track.size / 2 - 2;
  p.x = clamp(p.x, -lim, lim); p.z = clamp(p.z, -lim, lim);
  if (normalAt(p.x, p.z).y > 0.5) { collideSolids(p, 0.3, () => {}); w.x = p.x; w.z = p.z; }
  w.y = H(w.x, w.z); w.phase += w.speed * dt * 3.2;
  jumpPressed = false;
  me.pos.y = H(me.pos.x, me.pos.z);
}

// =====================================================================
// Kamera
// =====================================================================
const CAMS = ['Verfolger', 'Weit', 'Seite', 'Helm'];
let camMode = +(localStorage.getItem('mtb_cam') || 0) % CAMS.length, camYaw = 0, camPos = new V3();
function cycleCam() { camMode = (camMode + 1) % CAMS.length; localStorage.setItem('mtb_cam', camMode); popup('📷 ' + CAMS[camMode], '', ''); }
function updateCamera(dt) {
  const walking = me.walking;
  const focus = walking ? new V3(me.walker.x, me.walker.y, me.walker.z) : me.pos.clone();
  const hs = Math.hypot(me.vel.x, me.vel.z);
  let want = walking ? me.walker.yaw : me.grounded || hs < 2 ? me.yaw : Math.atan2(me.vel.x, me.vel.z);
  if (me.crashed) want = camYaw;
  camYaw += wrapA(want - camYaw) * Math.min(1, dt * (me.grounded ? 4 : 2));
  const fx = Math.sin(camYaw), fz = Math.cos(camYaw);
  if (camMode === 3 && !walking && !me.crashed) {
    const hp = model.torso.getAbsolutePosition().add(upOf(me.q).scale(0.75)).add(fwdOf(me.q).scale(0.12));
    camera.position.copyFrom(hp);
    const tilt = Q.RotationAxis(V3.Right(), 0.18);
    camera.rotationQuaternion.copyFrom(me.q.multiply(tilt));
    camPos.copyFrom(hp);
    return;
  }
  let desired, target;
  if (camMode === 2 && !walking) {
    desired = focus.add(new V3(fz * 8.5, 2.2, -fx * 8.5)); target = focus.add(new V3(fx * 1.5, 0.9, fz * 1.5));
  } else {
    const [dist, h] = walking ? [4.2, 2] : camMode === 1 ? [10, 4.5] : [5.2, 2.2];
    desired = focus.add(new V3(-fx * dist, h, -fz * dist)); target = focus.add(new V3(0, walking ? 1.4 : 1.1, 0));
  }
  const gh = H(desired.x, desired.z) + 0.6; if (desired.y < gh) desired.y = gh;
  if (camPos.lengthSquared() === 0 || V3.Distance(camPos, desired) > 40) camPos.copyFrom(desired);
  V3.LerpToRef(camPos, desired, Math.min(1, dt * 7), camPos);
  const g2 = H(camPos.x, camPos.z) + 0.4; if (camPos.y < g2) camPos.y = g2;
  camera.position.copyFrom(camPos);
  camera.setTarget(target);
}

// =====================================================================
// Netzwerk
// =====================================================================
let ws = null, myId = 0, isAdmin = false, counts = {}, online = 0, board = null, sendTimer = 0;
const remotes = new Map();
const names = new Map(); // id -> {name,color,admin}
const send = (m) => ws && ws.readyState === 1 && ws.send(JSON.stringify(m));

function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/bike-ws`);
  ws.onopen = () => send({ t: 'join', name: $('name').value.trim(), color: $('color').value, password: $('pw').value });
  ws.onmessage = (e) => onMsg(JSON.parse(e.data));
  ws.onclose = () => {
    if (!myId) { $('go').disabled = false; if (!$('startErr').textContent) $('startErr').textContent = 'Keine Verbindung zum Server.'; return; }
    announce('Verbindung getrennt – Seite neu laden.', 0);
  };
}

function onMsg(m) {
  switch (m.t) {
    case 'error': $('startErr').textContent = m.text; $('go').disabled = false; break;
    case 'welcome':
      myId = m.id; isAdmin = m.admin; counts = m.counts; online = m.online;
      me.points = m.stats ? m.stats.points : 0;
      $('start').hidden = true; showTrackSelect();
      break;
    case 'counts': counts = m.c; online = m.online; renderTrackSelect(); updateRoomInfo(); break;
    case 'room':
      for (const p of m.players) names.set(p.id, p);
      board = m.board; updateBestFromBoard(); updateRoomInfo();
      break;
    case 'player_join': names.set(m.player.id, m.player); feed(`👋 ${m.player.name} fährt jetzt hier.`); updateRoomInfo(); break;
    case 'player_leave': removeRemote(m.id); updateRoomInfo(); break;
    case 'snap': onSnap(m.p); break;
    case 'feed': if (m.id !== myId) feed(m.text); else if (m.text.includes('Rekord') || m.text.includes('🏁')) feed(m.text); break;
    case 'combo_ok': me.points = m.total; updateScoreUi(); if (m.best) { me.bestCombo = Math.max(me.bestCombo, m.score); updateScoreUi(); } if (m.record) popup('🏆 Streckenrekord!', `${fmtPts(m.score)} Punkte`, 'good'); break;
    case 'board': board = m.board; updateBestFromBoard(); if (!$('board').hidden) renderBoard(); break;
    case 'cp':
      me.cpNext = m.next;
      if (m.next === 1 && m.lapStart) me.lapStart = performance.now();
      updateLapUi();
      break;
    case 'lap':
      if (m.best) me.bestLap = m.time;
      popup(m.record ? '🏆 Streckenrekord!' : m.best ? '⏱️ Bestzeit!' : '🏁 Runde', fmtTime(m.time), 'good');
      me.lapStart = performance.now(); updateLapUi();
      break;
    case 'teleport': me.pos.set(...m.pos); me.vel.set(0, 0, 0); break;
    case 'chat': addChat(m); break;
    case 'announce': announce(m.text, 6000); break;
    case 'kicked': announce(m.text, 0); myId = 0; break;
  }
}

function sendState() {
  if (!track) return;
  const w = me.walking;
  const pos = w ? [me.walker.x, me.walker.y, me.walker.z] : [me.pos.x, me.pos.y, me.pos.z];
  const q = w ? Q.RotationAxis(V3.Up(), me.walker.yaw) : me.q;
  const f = (me.crashed ? 1 : 0) | (w ? 2 : 0) | (me.grounded ? 4 : 0) | (me.drift > 0 ? 8 : 0);
  const msg = {
    t: 'state', p: pos.map((v) => +v.toFixed(2)), r: [q.x, q.y, q.z, q.w].map((v) => +v.toFixed(4)),
    s: w ? me.walker.speed : me.vel.length(), k: me.trick ? me.trick.i : -1, kt: me.trick ? me.trick.t / TRICKS[me.trick.i].dur : 0, f,
  };
  if (w) msg.b = [me.pos.x, me.pos.y, me.pos.z, me.yaw];
  if (me.respawnFlag) { msg.rs = me.respawnFlag; me.respawnFlag = 0; }
  send(msg);
}

// Andere Fahrer: Interpolation ~120 ms in der Vergangenheit
function onSnap(list) {
  const now = performance.now();
  const seen = new Set();
  for (const e of list) {
    const id = e[0]; if (id === myId) continue;
    seen.add(id);
    let r = remotes.get(id);
    if (!r) {
      const info = names.get(id) || { name: '?', color: '#888888' };
      r = { id, info, model: createBikeModel(info.color), buf: [], tag: document.createElement('div'), walkPhase: 0, crashT: 0, wheel: 0 };
      r.tag.className = 'tag' + (info.admin ? ' admin' : ''); r.tag.textContent = info.name; r.tag.style.color = info.color;
      $('tags').appendChild(r.tag);
      remotes.set(id, r);
    }
    r.buf.push({ t: now, p: new V3(e[1], e[2], e[3]), q: new Q(e[4], e[5], e[6], e[7]), s: e[8], k: e[9], kt: e[10], f: e[11], b: e.length > 12 ? e.slice(12, 16) : null });
    if (r.buf.length > 20) r.buf.shift();
  }
  for (const id of [...remotes.keys()]) if (!seen.has(id)) removeRemote(id);
}
function removeRemote(id) {
  const r = remotes.get(id); if (!r) return;
  r.model.dispose(); r.tag.remove(); remotes.delete(id);
}
function updateRemotes(dt) {
  const rt = performance.now() - 120;
  for (const r of remotes.values()) {
    const b = r.buf; if (!b.length) continue;
    let a = b[0], c = b[b.length - 1];
    for (let i = 0; i < b.length - 1; i++) if (b[i].t <= rt && b[i + 1].t >= rt) { a = b[i]; c = b[i + 1]; break; }
    const t = c.t > a.t ? clamp((rt - a.t) / (c.t - a.t), 0, 1) : 1;
    const pos = V3.Lerp(a.p, c.p, t), q = Q.Slerp(a.q, c.q, t);
    const s = c, m = r.model;
    const walking = !!(s.f & 2), crashed = !!(s.f & 1);
    r.crashT = crashed ? r.crashT + dt : 0;
    if (walking) {
      if (m.rider.parent) m.rider.parent = null;
      m.rider.position.copyFrom(pos); m.rider.rotationQuaternion = q.clone();
      r.walkPhase += s.s * dt * 3.2;
      if (s.b) { m.root.position.set(s.b[0], s.b[1], s.b[2]); Q.RotationYawPitchRollToRef(s.b[3], 0, 0, m.root.rotationQuaternion); }
    } else {
      if (!m.rider.parent) { m.rider.parent = m.inner; m.rider.position.set(0, 0, 0); m.rider.rotationQuaternion = null; m.rider.rotation.set(0, 0, 0); }
      m.root.position.copyFrom(pos); if (crashed) { const F = fwdOf(q); Q.RotationYawPitchRollToRef(Math.atan2(F.x, F.z), 0, 0, m.root.rotationQuaternion); } else m.root.rotationQuaternion.copyFrom(q);
    }
    const air = !(s.f & 4);
    r.wheel += (walking ? 0 : s.s) * dt / 0.34;
    m.rearWheel.rotation.x = m.frontWheel.rotation.x = r.wheel;
    const kt = a.k === c.k ? a.kt + (c.kt - a.kt) * t : c.kt;
    applyPose(m, computePose({ walk: walking, walkPhase: r.walkPhase, walkSpeed: s.s, crash: crashed, crashT: r.crashT, trick: s.k, trickT: kt, air, crank: r.wheel * 0.7 }), r.wheel * 0.7);
    // Namensschild
    const head = (walking ? pos : m.root.position).add(new V3(0, 2.3, 0));
    const p = V3.Project(head, B.Matrix.Identity(), scene.getTransformMatrix(), camera.viewport.toGlobal(engine.getRenderWidth(), engine.getRenderHeight()));
    const vis = p.z > 0 && p.z < 1 && V3.Distance(head, camera.position) < 120;
    r.tag.hidden = !vis;
    if (vis) { const k = 1 / engine.getHardwareScalingLevel(); r.tag.style.left = `${p.x / k}px`; r.tag.style.top = `${p.y / k}px`; }
  }
}

// =====================================================================
// Streckenwahl & Menüs
// =====================================================================
let selTheme = -1;
const inGame = () => !!track && !$('ui').hidden;
function showTrackSelect() {
  $('tracks').hidden = false; $('ui').hidden = true; $('menu').hidden = true;
  renderTrackSelect();
}
function renderTrackSelect() {
  if ($('tracks').hidden) return;
  $('onlineCount').textContent = online;
  const themeCount = (ti) => Object.entries(counts).reduce((s, [t, n]) => s + (+t % THEMES.length === ti ? n : 0), 0);
  $('themeList').innerHTML = THEMES.map((th, i) => {
    const nTracks = Math.ceil((TRACK_COUNT - i) / THEMES.length), c = themeCount(i);
    return `<button class="theme${i === selTheme ? ' sel' : ''}" data-t="${i}"><span class="ic">${th.icon}</span><span>${esc(th.name)}<small>${nTracks} Strecken${c ? ` · 👥 ${c}` : ''}</small></span></button>`;
  }).join('');
  if (selTheme >= 0) {
    $('variantBox').hidden = false;
    $('variantTitle').textContent = `${THEMES[selTheme].icon} ${THEMES[selTheme].name}`;
    const ids = []; for (let id = selTheme; id < TRACK_COUNT; id += THEMES.length) ids.push(id);
    $('variantList').innerHTML = ids.map((id) => {
      const v = Math.floor(id / THEMES.length), c = counts[id] || 0;
      return `<button class="variant${c ? ' busy' : ''}" data-id="${id}">Strecke ${v + 1}<small>Nr. ${id + 1} · ${['leicht', 'leicht', 'mittel', 'mittel', 'schwer', 'schwer', 'extrem', 'extrem', 'extrem'][v]}${c ? ` · 👥 ${c}` : ''}</small></button>`;
    }).join('');
  }
}
$('themeList').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; selTheme = +b.dataset.t; renderTrackSelect(); $('variantBox').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); };
$('variantList').onclick = (e) => { const b = e.target.closest('button'); if (b) enterTrack(+b.dataset.id); };
$('randomTrack').onclick = () => enterTrack(Math.floor(Math.random() * TRACK_COUNT));
$('busiest').onclick = () => { const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]; enterTrack(best ? +best[0] : 0); };

function enterTrack(id) {
  $('loading').hidden = false;
  setTimeout(() => {
    buildTrack(id);
    if (!model) model = createBikeModel($('color').value);
    model.root.setEnabled(true); model.rider.setEnabled(true);
    if (me.walking) toggleWalkForce();
    placeAt(track.spawn.x, track.spawn.z, track.spawn.yaw, 0);
    me.safe = []; me.cpNext = 0; me.lapStart = 0; me.bestLap = null; me.bestCombo = 0;
    camPos.set(0, 0, 0); camYaw = track.spawn.yaw;
    send({ t: 'enter', track: id });
    $('tracks').hidden = true; $('ui').hidden = false; $('loading').hidden = true;
    $('trackName').textContent = `${track.icon} ${track.name}`;
    $('lapBox').hidden = !track.race;
    updateLapUi(); updateScoreUi(); updateRoomInfo();
    popup(track.icon + ' ' + track.name, track.race ? 'Fahr durch alle Checkpoints – die Zeit läuft ab START' : 'Spring, flippe, sammle Punkte!', '');
  }, 30);
}
function toggleWalkForce() { me.walking = false; model.rider.parent = model.inner; model.rider.position.set(0, 0, 0); model.rider.rotationQuaternion = null; model.rider.rotation.set(0, 0, 0); $('bWalk').textContent = '🚶 Absteigen'; }

function toggleMenu() { if (!$('board').hidden || !$('help').hidden) { $('board').hidden = $('help').hidden = true; return; } $('menu').hidden = !$('menu').hidden; }
$('mResume').onclick = () => ($('menu').hidden = true);
$('mRestart').onclick = () => { $('menu').hidden = true; if (me.walking) toggleWalkForce(); respawn(true); };
$('mTracks').onclick = () => {
  send({ t: 'leave' });
  if (me.walking) toggleWalkForce();
  const last = track.id; clearTrack(); buildTrack(last); track = null;
  model.root.setEnabled(false); model.rider.setEnabled(false);
  showTrackSelect();
};
$('mBoard').onclick = () => { $('menu').hidden = true; send({ t: 'board' }); renderBoard(); $('board').hidden = false; };
$('mHelp').onclick = () => { $('menu').hidden = true; $('help').hidden = false; };
$('boardClose').onclick = () => ($('board').hidden = true);
$('helpClose').onclick = () => ($('help').hidden = true);

function renderBoard() {
  $('boardTrack').textContent = track ? `– ${track.name}` : '';
  const b = board || { combos: [], laps: [], points: [] };
  $('boardCombos').innerHTML = b.combos.map((r) => `<li><b>${esc(r.display)}</b> ${fmtPts(r.best_combo)}<small>${esc((r.combo_tricks || '').split(',').map(trickName).join(' + '))}</small></li>`).join('') || '<li>noch keine</li>';
  $('boardLapCol').hidden = !(track && track.race);
  $('boardLaps').innerHTML = b.laps.map((r) => `<li><b>${esc(r.display)}</b> ${fmtTime(r.best_lap)}</li>`).join('') || '<li>noch keine</li>';
  $('boardPoints').innerHTML = b.points.map((r) => `<li><b>${esc(r.display)}</b> ${fmtPts(r.points)}</li>`).join('') || '<li>noch keine</li>';
}
function updateBestFromBoard() {
  if (!board) return;
  const mine = $('name').value.trim().toLowerCase();
  const c = board.combos.find((r) => r.display.toLowerCase() === mine); if (c) me.bestCombo = Math.max(me.bestCombo, c.best_combo);
  const l = board.laps.find((r) => r.display.toLowerCase() === mine); if (l) me.bestLap = me.bestLap == null ? l.best_lap : Math.min(me.bestLap, l.best_lap);
  updateScoreUi(); updateLapUi();
}

// =====================================================================
// HUD
// =====================================================================
let popupTimer = 0;
function popup(big, small, cls) {
  const el = $('popup');
  el.className = 'show ' + (cls || '');
  el.innerHTML = `${esc(big)}${small ? `<small>${esc(small)}</small>` : ''}`;
  clearTimeout(popupTimer); popupTimer = setTimeout(() => el.classList.remove('show'), 2200);
}
function feed(text) {
  const d = document.createElement('div'); d.textContent = text; $('feed').prepend(d);
  while ($('feed').children.length > 6) $('feed').lastChild.remove();
}
function updateScoreUi() { $('points').textContent = fmtPts(me.points); $('bestCombo').textContent = fmtPts(me.bestCombo); }
function updateRoomInfo() {
  if (!track) return;
  const n = 1 + remotes.size;
  $('roomInfo').textContent = `👥 ${Math.max(n, counts[track.id] || 0)} auf dieser Strecke · ${online} online`;
}
function updateLapUi() {
  if (!track || !track.race) return;
  $('cpInfo').textContent = me.cpNext === 0 ? (me.lapStart ? 'zum Ziel!' : 'zum Start') : `CP ${me.cpNext}/${track.checkpoints.length - 1}`;
  $('bestLap').textContent = me.bestLap != null ? `Bestzeit ${fmtTime(me.bestLap)}` : '';
  cpMeshes.forEach((c, i) => { const on = i === me.cpNext; c.postMat.emissiveColor = on ? new C3(0.1, 0.9, 0.3) : new C3(0, 0, 0); c.postMat.diffuseColor = on ? new C3(0.2, 1, 0.4) : new C3(0.85, 0.85, 0.85); });
}
function addChat(m) {
  const d = document.createElement('div');
  if (m.sys) { d.className = 'sys'; d.textContent = m.text; }
  else { const b = document.createElement('b'); b.textContent = m.from + (m.track >= 0 && track && m.track !== track.id ? ` [${getTrack(m.track).name}]` : '') + ': '; b.style.color = m.admin ? 'var(--accent)' : ''; d.append(b, m.text); }
  $('chatLog').append(d);
  while ($('chatLog').children.length > 7) $('chatLog').firstChild.remove();
}
function openChat() { chatOpen = true; keys.clear(); $('chatInput').hidden = false; $('chatInput').focus(); }
function closeChat() { chatOpen = false; $('chatInput').value = ''; $('chatInput').hidden = true; $('chatInput').blur(); }
$('chatInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { const t = $('chatInput').value.trim(); if (t) send({ t: 'chat', text: t }); closeChat(); e.preventDefault(); }
  e.stopPropagation();
});
let annTimer = 0;
function announce(text, ms) {
  $('announce').textContent = text; $('announce').hidden = false;
  clearTimeout(annTimer); if (ms) annTimer = setTimeout(() => ($('announce').hidden = true), ms);
}

// =====================================================================
// Hauptschleife
// =====================================================================
let acc = 0;
engine.runRenderLoop(() => {
  const dt = Math.min(0.1, engine.getDeltaTime() / 1000);
  if (track && model) {
    const inp = readInput();
    const paused = chatOpen;
    if (paused) Object.assign(inp, { steer: 0, brake: false, jumpHeld: false, back: false, front: false });
    acc += dt;
    while (acc >= DT) { step(DT, inp); acc -= DT; }

    // eigenes Modell
    if (me.walking) {
      model.rider.position.set(me.walker.x, me.walker.y, me.walker.z);
      model.rider.rotationQuaternion = Q.RotationAxis(V3.Up(), me.walker.yaw);
      model.root.position.copyFrom(me.pos);
    } else {
      model.root.position.copyFrom(me.pos);
      if (me.crashed) Q.RotationYawPitchRollToRef(me.yaw, 0, 0, model.root.rotationQuaternion);
      else model.root.rotationQuaternion.copyFrom(me.q);
    }
    model.rearWheel.rotation.x = model.frontWheel.rotation.x = me.wheel;
    const pose = computePose({ walk: me.walking, walkPhase: me.walker.phase, walkSpeed: Math.abs(me.walker.speed), crash: me.crashed, crashT: me.crashT, trick: me.trick ? me.trick.i : -1, trickT: me.trick ? me.trick.t / TRICKS[me.trick.i].dur : 0, air: !me.grounded && me.air.t > 0.15, crank: me.crank });
    applyPose(model, pose, me.crank);
    model.rider.setEnabled(!(camMode === 3 && !me.walking && !me.crashed));

    if (!window.mtb?.freeCam) updateCamera(dt);
    updateRemotes(dt);

    // Schatten & Schnee folgen dem Spieler
    const focus = me.walking ? new V3(me.walker.x, me.walker.y, me.walker.z) : me.pos;
    sun.position = focus.subtract(sun.direction.scale(80));
    if (snowPS) snowPS.emitter = focus.clone();

    // Checkpoints
    if (track.race && !me.crashed && !me.walking) {
      const cp = track.checkpoints[me.cpNext];
      if (Math.hypot(me.pos.x - cp.x, me.pos.z - cp.z) < 9 && me.lastCpSent !== me.cpNext) { me.lastCpSent = me.cpNext; send({ t: 'cp', i: me.cpNext }); setTimeout(() => (me.lastCpSent = -1), 1500); }
      $('lapTime').textContent = fmtTime(me.lapStart ? (performance.now() - me.lapStart) / 1000 : 0);
      const ang = Math.atan2(cp.x - me.pos.x, cp.z - me.pos.z) - camYaw;
      $('cpArrow').style.transform = `rotate(${ang}rad)`;
    }
    $('speed').textContent = Math.round((me.walking ? Math.abs(me.walker.speed) : me.vel.length()) * 3.6);

    sendTimer += dt;
    if (sendTimer > 0.1) { sendTimer = 0; sendState(); }
  } else {
    // Hintergrund im Menü: Kamera kreist
    const t = performance.now() / 9000;
    camera.position.set(Math.sin(t) * 60, 30, Math.cos(t) * 60); camera.setTarget(V3.Zero());
  }
  scene.render();
});
addEventListener('resize', () => engine.resize());

// Menü-Hintergrund: eine Strecke zeigen
buildTrack(Math.floor(Math.random() * TRACK_COUNT));
track = null;

// Für Tests/Debugging in der Browser-Konsole
window.mtb = { me, placeAt, getTrack, scene, camera, freeCam: false, get track() { return track; } };
