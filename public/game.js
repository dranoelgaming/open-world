import { WORLD, MOUNTS, ADMIN_NAME, heightAt, generateTrees, fbm } from '/shared/world.js';

const B = window.BABYLON;
const V3 = B.Vector3;
const $ = (id) => document.getElementById(id);
const isTouch = matchMedia('(pointer: coarse)').matches;

// =====================================================================
// Login
// =====================================================================
$('name').value = localStorage.getItem('ow_name') || '';
const syncPw = () => ($('pwRow').hidden = $('name').value.trim().toLowerCase() !== ADMIN_NAME);
$('name').addEventListener('input', syncPw); syncPw();
$('color').value = localStorage.getItem('ow_color') || '#b02020';
$('play').onclick = () => {
  localStorage.setItem('ow_name', $('name').value.trim());
  localStorage.setItem('ow_color', $('color').value);
  $('play').disabled = true; $('loginError').textContent = '';
  connect();
};

// =====================================================================
// Engine & Szene
// =====================================================================
const canvas = $('c');
const engine = new B.Engine(canvas, true, { stencil: true, antialias: false }, true);
const scene = new B.Scene(engine);
scene.collisionsEnabled = false;
scene.skipPointerMovePicking = true;

const camera = new B.UniversalCamera('cam', new V3(0, 20, -30), scene);
camera.minZ = 0.1; camera.maxZ = 6000; camera.fov = 1.05;
camera.inputs.clear();
camera.rotationQuaternion = new B.Quaternion();

// Himmel
const skyMat = new B.SkyMaterial('sky', scene);
skyMat.backFaceCulling = false;
skyMat.useSunPosition = true;
skyMat.turbidity = 6; skyMat.rayleigh = 1.6; skyMat.mieDirectionalG = 0.85; skyMat.luminance = 1;
const skybox = B.MeshBuilder.CreateBox('skybox', { size: 5000 }, scene);
skybox.material = skyMat; skybox.infiniteDistance = true; skybox.isPickable = false; skybox.applyFog = false;

// Umgebungsreflexionen für PBR aus dem Himmel
const probe = new B.ReflectionProbe('probe', 128, scene);
probe.renderList.push(skybox);
probe.refreshRate = B.RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
scene.environmentTexture = probe.cubeTexture;
scene.environmentIntensity = 0.9;

const sun = new B.DirectionalLight('sun', new V3(-0.3, -1, 0.4), scene);
const hemi = new B.HemisphericLight('hemi', new V3(0, 1, 0), scene);
hemi.groundColor = new B.Color3(0.25, 0.22, 0.18);

let shadows = null;
function setupShadows(quality) {
  if (quality === 'low') return;
  shadows = new B.CascadedShadowGenerator(quality === 'high' ? 2048 : 1024, sun);
  shadows.numCascades = 3; shadows.shadowMaxZ = 320; shadows.lambda = 0.85;
  shadows.stabilizeCascades = true; shadows.usePercentageCloserFiltering = true;
  shadows.filteringQuality = B.ShadowGenerator.QUALITY_MEDIUM;
  shadows.bias = 0.004; shadows.normalBias = 0.02;
  shadows.transparencyShadow = false;
  for (const m of treeMeshes) shadows.addShadowCaster(m);
}

function setupPost(quality) {
  const pp = new B.DefaultRenderingPipeline('pp', true, scene, [camera]);
  pp.fxaaEnabled = true;
  pp.imageProcessingEnabled = true;
  pp.imageProcessing.toneMappingEnabled = true;
  pp.imageProcessing.toneMappingType = B.ImageProcessingConfiguration.TONEMAPPING_ACES;
  pp.imageProcessing.exposure = 1.15; pp.imageProcessing.contrast = 1.2;
  pp.imageProcessing.vignetteEnabled = true; pp.imageProcessing.vignetteWeight = 1.2;
  pp.bloomEnabled = quality !== 'low'; pp.bloomThreshold = 0.85; pp.bloomWeight = 0.25; pp.bloomKernel = 48;
  pp.sharpenEnabled = quality === 'high'; if (pp.sharpenEnabled) pp.sharpen.edgeAmount = 0.25;
  if (quality === 'high') {
    const ssao = new B.SSAO2RenderingPipeline('ssao', scene, { ssaoRatio: 0.5, blurRatio: 0.5 }, [camera]);
    ssao.radius = 1.5; ssao.totalStrength = 0.9; ssao.samples = 12; ssao.maxZ = 150;
  }
  engine.setHardwareScalingLevel(quality === 'low' ? 1.5 : 1 / Math.min(window.devicePixelRatio, quality === 'high' ? 2 : 1.25));
}

// =====================================================================
// Terrain, Wasser, Bäume
// =====================================================================
// Kachelbare Detail-Textur (Bodenstruktur), prozedural erzeugt
function makeDetailTexture() {
  const N = 256, tex = new B.DynamicTexture('detail', N, scene, true);
  const ctx = tex.getContext(), img = ctx.createImageData(N, N);
  const tile = (x, y, f) => { // periodisches Rauschen, damit die Kachel nahtlos ist
    const a = (x / N) * Math.PI * 2, b = (y / N) * Math.PI * 2;
    return fbm(Math.cos(a) * f + 40, Math.sin(a) * f + Math.cos(b) * f * 0.7 + 90 + Math.sin(b) * f, 4);
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const v = 190 + tile(x, y, 3) * 45 + (Math.random() - 0.5) * 34;
    const i = (y * N + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.max(0, Math.min(255, v)); img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0); tex.update(); tex.wrapU = tex.wrapV = B.Texture.WRAP_ADDRESSMODE;
  tex.anisotropicFilteringLevel = 8;
  return tex;
}

const ground = B.MeshBuilder.CreateGround('ground', { width: WORLD.size, height: WORLD.size, subdivisions: WORLD.subdivisions, updatable: true }, scene);
{
  const pos = ground.getVerticesData(B.VertexBuffer.PositionKind);
  for (let i = 0; i < pos.length; i += 3) pos[i + 1] = heightAt(pos[i], pos[i + 2]);
  ground.updateVerticesData(B.VertexBuffer.PositionKind, pos);
  const normals = [];
  B.VertexData.ComputeNormals(pos, ground.getIndices(), normals);
  ground.updateVerticesData(B.VertexBuffer.NormalKind, normals);
  const colors = new Float32Array((pos.length / 3) * 4);
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const sand = [0.55, 0.47, 0.32], grass = [0.13, 0.24, 0.05], dry = [0.32, 0.30, 0.12], rock = [0.27, 0.25, 0.23], snow = [0.9, 0.92, 0.96], wet = [0.2, 0.18, 0.13];
  for (let i = 0, v = 0; i < pos.length; i += 3, v += 4) {
    const x = pos[i], h = pos[i + 1], z = pos[i + 2], ny = normals[i + 1];
    const n = fbm(x / 60, z / 60, 3);
    let c = mix(grass, dry, Math.min(1, Math.max(0, (n - 0.4) * 2.5)));
    c = c.map((k) => k * (0.85 + fbm(x / 7, z / 7, 2) * 0.3));
    if (h < 2.5) c = mix(c, h < 0 ? wet : sand, Math.min(1, (2.5 - h) / 2));
    if (ny < 0.82) c = mix(c, rock, Math.min(1, (0.82 - ny) * 6));
    if (h > 105) c = mix(c, snow, Math.min(1, (h - 105) / 15) * Math.min(1, ny * 1.3));
    colors.set([c[0], c[1], c[2], 1], v);
  }
  ground.setVerticesData(B.VertexBuffer.ColorKind, colors);
  ground.updateCoordinateHeights();
  const mat = new B.PBRMaterial('groundMat', scene);
  mat.albedoColor = B.Color3.White(); mat.metallic = 0; mat.roughness = 0.95;
  mat.albedoTexture = makeDetailTexture(); mat.albedoTexture.uScale = mat.albedoTexture.vScale = WORLD.size / 6;
  mat.environmentIntensity = 0.4;
  ground.material = mat; ground.receiveShadows = true; ground.isPickable = false;
  ground.freezeWorldMatrix();
}

const water = B.MeshBuilder.CreateGround('water', { width: 9000, height: 9000 }, scene);
water.position.y = WORLD.seaLevel;
{
  const m = new B.PBRMaterial('waterMat', scene);
  m.albedoColor = new B.Color3(0.01, 0.05, 0.07); m.metallic = 0; m.roughness = 0.06;
  m.alpha = 0.88; m.environmentIntensity = 1.2;
  water.material = m; water.isPickable = false;
}

const trees = generateTrees(7000);
const treeGrid = new Map();
const treeMeshes = [];
{
  const trunk = B.MeshBuilder.CreateCylinder('trunk', { height: 5, diameterTop: 0.22, diameterBottom: 0.5, tessellation: 7 }, scene);
  trunk.position.y = 2.5; trunk.bakeCurrentTransformIntoVertices();
  const cones = [0, 1, 2].map((i) => {
    const c = B.MeshBuilder.CreateCylinder('c', { height: 5 - i, diameterTop: 0, diameterBottom: 4.6 - i * 1.2, tessellation: 9 }, scene);
    c.position.y = 3.6 + i * 2.1; c.bakeCurrentTransformIntoVertices(); return c;
  });
  const foliage = B.Mesh.MergeMeshes(cones, true);
  const tm = new B.PBRMaterial('trunkMat', scene); tm.albedoColor = new B.Color3(0.16, 0.1, 0.06); tm.metallic = 0; tm.roughness = 1;
  const fm = new B.PBRMaterial('leafMat', scene); fm.albedoColor = new B.Color3(0.04, 0.12, 0.05); fm.metallic = 0; fm.roughness = 0.9;
  trunk.material = tm; foliage.material = fm;
  const mats = new Float32Array(trees.length * 16);
  trees.forEach((t, i) => {
    const y = ground.getHeightAtCoordinates(t.x, t.z) - 0.3;
    B.Matrix.Compose(new V3(t.s, t.s * (0.9 + (i % 5) * 0.08), t.s), B.Quaternion.RotationYawPitchRoll(t.r, 0, 0), new V3(t.x, y, t.z)).copyToArray(mats, i * 16);
    const key = `${Math.floor(t.x / 20)},${Math.floor(t.z / 20)}`;
    (treeGrid.get(key) || treeGrid.set(key, []).get(key)).push(t);
  });
  for (const m of [trunk, foliage]) { m.thinInstanceSetBuffer('matrix', mats, 16, true); m.isPickable = false; m.receiveShadows = true; m.alwaysSelectAsActiveMesh = true; }
  treeMeshes.push(trunk, foliage);
}
function hitTree(x, z, r) {
  const cx = Math.floor(x / 20), cz = Math.floor(z / 20);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    for (const t of treeGrid.get(`${cx + i},${cz + j}`) || []) if (Math.hypot(t.x - x, t.z - z) < r + 0.35 * t.s) return true;
  }
  return false;
}

// Regen
let rain = null;
function makeRain() {
  const tex = new B.DynamicTexture('rainTex', { width: 8, height: 64 }, scene, false);
  const ctx = tex.getContext(); const g = ctx.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, 'rgba(200,210,230,0)'); g.addColorStop(1, 'rgba(200,210,230,0.7)');
  ctx.fillStyle = g; ctx.fillRect(3, 0, 2, 64); tex.hasAlpha = true; tex.update();
  const ps = new B.ParticleSystem('rain', 6000, scene);
  ps.particleTexture = tex; ps.emitter = new V3();
  ps.minEmitBox = new V3(-40, 25, -40); ps.maxEmitBox = new V3(40, 30, 40);
  ps.direction1 = new V3(-0.5, -30, -0.2); ps.direction2 = new V3(0.5, -34, 0.2);
  ps.minSize = 0.04; ps.maxSize = 0.06; ps.minScaleY = 12; ps.maxScaleY = 18;
  ps.minLifeTime = 0.9; ps.maxLifeTime = 1.1; ps.emitRate = 5000; ps.updateSpeed = 0.016;
  ps.billboardMode = B.ParticleSystem.BILLBOARDMODE_STRETCHED;
  ps.blendMode = B.ParticleSystem.BLENDMODE_STANDARD;
  ps.color1 = new B.Color4(0.8, 0.85, 0.95, 0.6); ps.color2 = ps.color1; ps.colorDead = new B.Color4(0.8, 0.85, 0.95, 0);
  return ps;
}

// =====================================================================
// Modelle: Auto & Pferd (Platzhalter aus Primitiven -> später glTF)
// =====================================================================
const matCache = {};
function pbr(key, color, { metallic = 0, roughness = 0.6, clearCoat = false, alpha = 1, emissive } = {}) {
  if (matCache[key]) return matCache[key];
  const m = new B.PBRMaterial(key, scene);
  m.albedoColor = B.Color3.FromHexString(color).toLinearSpace(); m.metallic = metallic; m.roughness = roughness;
  if (clearCoat) { m.clearCoat.isEnabled = true; m.clearCoat.intensity = 0.8; }
  if (alpha < 1) m.alpha = alpha;
  if (emissive) m.emissiveColor = B.Color3.FromHexString(emissive);
  return (matCache[key] = m);
}
const box = (name, o, mat, parent, p) => { const m = B.MeshBuilder.CreateBox(name, o, scene); m.material = mat; m.parent = parent; m.position.set(...p); return m; };

function buildCar(color) {
  const root = new B.TransformNode('car', scene);
  const body = pbr('paint' + color, color, { metallic: 0.7, roughness: 0.28, clearCoat: true });
  const dark = pbr('carDark', '#151515', { roughness: 0.7 });
  const glass = pbr('glass', '#0b1218', { metallic: 0.2, roughness: 0.05, alpha: 0.45 });
  const parts = [
    box('chassis', { width: 1.86, height: 0.5, depth: 4.4 }, body, root, [0, 0.62, 0]),
    box('hood', { width: 1.8, height: 0.18, depth: 1.3 }, body, root, [0, 0.95, 1.45]),
    box('trunkLid', { width: 1.8, height: 0.2, depth: 0.9 }, body, root, [0, 0.95, -1.7]),
    box('cabin', { width: 1.66, height: 0.58, depth: 2.1 }, glass, root, [0, 1.15, -0.25]),
    box('roof', { width: 1.62, height: 0.06, depth: 1.7 }, body, root, [0, 1.47, -0.35]),
    box('bumperF', { width: 1.9, height: 0.25, depth: 0.15 }, dark, root, [0, 0.45, 2.22]),
    box('bumperR', { width: 1.9, height: 0.25, depth: 0.15 }, dark, root, [0, 0.45, -2.22]),
    box('dash', { width: 1.6, height: 0.2, depth: 0.4 }, dark, root, [0, 0.98, 0.65]),
  ];
  const lightL = pbr('headlight', '#ffffff', { emissive: '#fff6d8' }), lightR = pbr('taillight', '#550000', { emissive: '#ff2010' });
  for (const s of [-1, 1]) {
    parts.push(box('hl', { width: 0.4, height: 0.14, depth: 0.05 }, lightL, root, [s * 0.65, 0.78, 2.21]));
    parts.push(box('tl', { width: 0.4, height: 0.12, depth: 0.05 }, lightR, root, [s * 0.65, 0.8, -2.21]));
  }
  const wheel = B.MeshBuilder.CreateCylinder('wheel', { diameter: 0.72, height: 0.28, tessellation: 18 }, scene);
  wheel.rotation.z = Math.PI / 2; wheel.bakeCurrentTransformIntoVertices(); wheel.material = dark; wheel.setEnabled(false);
  const wheels = [], steer = [];
  for (const [x, z] of [[-0.88, 1.42], [0.88, 1.42], [-0.88, -1.38], [0.88, -1.38]]) {
    const pivot = new B.TransformNode('wp', scene); pivot.parent = root; pivot.position.set(x, 0.36, z);
    const w = wheel.clone('w'); w.setEnabled(true); w.parent = pivot; parts.push(w); wheels.push(w);
    if (z > 0) steer.push(pivot);
  }
  const sw = B.MeshBuilder.CreateTorus('steeringWheel', { diameter: 0.38, thickness: 0.035, tessellation: 20 }, scene);
  sw.material = dark; sw.parent = root; sw.position.set(-0.4, 1.05, 0.62); sw.rotation.x = -Math.PI / 2 + 0.45; parts.push(sw);
  return { root, parts, wheels, steer, steeringWheel: sw, seat: new V3(-0.4, 1.32, -0.05), hideInFP: parts.filter((m) => m.name === 'cabin' || m.name === 'roof'), camDist: 8.5, camHeight: 2.6 };
}

function buildHorse(color) {
  const root = new B.TransformNode('horse', scene);
  const coat = pbr('coat', '#4a2e1a', { roughness: 0.75 });
  const mane = pbr('mane', '#1a120c', { roughness: 0.9 });
  const shirt = pbr('shirt' + color, color, { roughness: 0.8 });
  const skin = pbr('skin', '#c99a78', { roughness: 0.7 });
  const parts = [];
  const torso = B.MeshBuilder.CreateCapsule('hbody', { radius: 0.42, height: 2.1, tessellation: 12 }, scene);
  torso.rotation.x = Math.PI / 2; torso.material = coat; torso.parent = root; torso.position.y = 1.45; parts.push(torso);
  const neck = box('neck', { width: 0.32, height: 1.0, depth: 0.42 }, coat, root, [0, 1.95, 0.95]); neck.rotation.x = 0.6; parts.push(neck);
  const head = box('head', { width: 0.28, height: 0.3, depth: 0.7 }, coat, root, [0, 2.35, 1.35]); head.rotation.x = 0.35; parts.push(head);
  parts.push(box('mane', { width: 0.08, height: 0.9, depth: 0.12 }, mane, root, [0, 2.05, 0.82])); parts.at(-1).rotation.x = 0.6;
  const tail = box('tail', { width: 0.12, height: 0.8, depth: 0.12 }, mane, root, [0, 1.3, -1.1]); tail.rotation.x = -0.35; parts.push(tail);
  const legs = [];
  for (const [x, z, ph] of [[-0.22, 0.75, 0], [0.22, 0.75, Math.PI * 0.5], [-0.22, -0.75, Math.PI], [0.22, -0.75, Math.PI * 1.5]]) {
    const hip = new B.TransformNode('hip', scene); hip.parent = root; hip.position.set(x, 1.3, z);
    const leg = box('leg', { width: 0.16, height: 1.3, depth: 0.18 }, coat, hip, [0, -0.65, 0]); parts.push(leg);
    legs.push({ hip, ph });
  }
  parts.push(box('saddle', { width: 0.9, height: 0.12, depth: 0.7 }, mane, root, [0, 1.9, 0]));
  parts.push(box('rider', { width: 0.5, height: 0.7, depth: 0.3 }, shirt, root, [0, 2.3, -0.05]));
  const rHead = B.MeshBuilder.CreateSphere('rHead', { diameter: 0.3, segments: 10 }, scene);
  rHead.material = skin; rHead.parent = root; rHead.position.set(0, 2.82, -0.02); parts.push(rHead);
  return { root, parts, legs, seat: new V3(0, 2.86, 0.08), hideInFP: [rHead], camDist: 6, camHeight: 2.8 };
}

function buildMount(mode, color) {
  const m = mode === 'car' ? buildCar(color) : buildHorse(color);
  m.mode = mode; m.spin = 0; m.gait = 0;
  m.root.rotationQuaternion = new B.Quaternion();
  for (const p of m.parts) { p.isPickable = false; shadows?.addShadowCaster(p); p.receiveShadows = true; }
  return m;
}
function disposeMount(m) { m.root.dispose(false, false); }

function animateMount(m, speed, steer, dt) {
  if (m.mode === 'car') {
    m.spin += (speed / 0.36) * dt;
    for (const w of m.wheels) w.rotation.x = m.spin;
    for (const s of m.steer) s.rotation.y = steer * 0.5;
    m.steeringWheel.rotation.y = 0; m.steeringWheel.rotation.z = -steer * 1.6;
  } else {
    m.gait += dt * (2 + Math.abs(speed) * 0.9);
    const amp = Math.min(0.7, Math.abs(speed) * 0.08);
    for (const l of m.legs) l.hip.rotation.x = Math.sin(m.gait + l.ph) * amp;
    m.root.getChildMeshes(true)[0].position.y = 1.45 + Math.abs(Math.sin(m.gait)) * amp * 0.12;
  }
}

/** Orientierung aus Gierwinkel + Geländenormale. */
const _q = new B.Quaternion();
function orient(yaw, normal, out) {
  const fwd = new V3(Math.sin(yaw), 0, Math.cos(yaw));
  const up = normal.normalizeToNew();
  const f = fwd.subtract(up.scale(V3.Dot(fwd, up))).normalize();
  const r = V3.Cross(up, f).normalize();
  B.Quaternion.RotationQuaternionFromAxisToRef(r, up, f, out || _q);
  return out || _q;
}
const terrainNormal = (x, z) => {
  const e = 1.5;
  return new V3(heightGround(x - e, z) - heightGround(x + e, z), 2 * e, heightGround(x, z - e) - heightGround(x, z + e)).normalize();
};
const heightGround = (x, z) => ground.getHeightAtCoordinates(x, z);

// =====================================================================
// Zustand
// =====================================================================
let ws = null, myId = 0, isAdmin = false, frozen = false;
let world = { time: 12, weather: 'clear', speedMultiplier: 1, allowCars: true, allowHorses: true };
const me = { x: 0, y: 5, z: 0, vy: 0, yaw: 0, speed: 0, steer: 0, mode: 'car', mount: null, color: '#b02020', normal: new V3(0, 1, 0), stillTime: 0 };
const remotes = new Map();
const playerInfo = new Map(); // id -> {name, color, mode, admin, frozen}
const keys = new Set();
let headlight = null;
let camMode = 'auto', camActual = 'first', lookYaw = 0, lookPitch = 0, lastLook = 0;
const camPos = new V3(0, 10, -20);

// =====================================================================
// Netzwerk
// =====================================================================
function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => ws.send(JSON.stringify({ t: 'join', name: $('name').value.trim(), color: $('color').value, password: $('pw').value }));
  ws.onmessage = (e) => onMessage(JSON.parse(e.data));
  ws.onclose = () => {
    if (myId) { showAnnounce('Verbindung getrennt. Seite neu laden.'); myId = 0; }
    $('play').disabled = false;
  };
}
const send = (m) => ws?.readyState === 1 && ws.send(JSON.stringify(m));

function onMessage(m) {
  switch (m.t) {
    case 'error':
      if (!myId) { $('loginError').textContent = m.text; ws.onclose = null; ws.close(); $('play').disabled = false; }
      else addChat({ from: 'System', text: m.text, sys: true });
      break;
    case 'welcome': startGame(m); break;
    case 'player_join': playerInfo.set(m.player.id, m.player); if (m.player.id !== myId) addRemote(m.player); refreshAdmin(); break;
    case 'player_leave': removeRemote(m.id); playerInfo.delete(m.id); refreshAdmin(); break;
    case 'player_update': {
      playerInfo.set(m.player.id, m.player);
      const r = remotes.get(m.player.id);
      if (r && r.mount.mode !== m.player.mode) { disposeMount(r.mount); r.mount = buildMount(m.player.mode, m.player.color); }
      refreshAdmin(); break;
    }
    case 'snap':
      world.time = m.time;
      for (const [id, x, y, z, yaw, , , s] of m.p) {
        const r = remotes.get(id); if (!r) continue;
        r.target.set(x, y, z); r.targetYaw = yaw; r.speed = s;
        if (!r.seen) { r.pos.set(x, y, z); r.yaw = yaw; r.seen = true; }
      }
      break;
    case 'world': world = m.world; applyWorld(); fillAdminWorld(); break;
    case 'chat': addChat(m); break;
    case 'announce': showAnnounce(m.text); break;
    case 'teleport': me.x = m.pos[0]; me.z = m.pos[2]; me.y = Math.max(m.pos[1], heightGround(me.x, me.z)); me.speed = 0; me.vy = 0; break;
    case 'force_mode': setMode(m.mode, true); break;
    case 'frozen': frozen = m.value; if (frozen) me.speed = 0; showAnnounce(frozen ? 'Du wurdest vom Admin eingefroren.' : 'Du kannst dich wieder bewegen.'); break;
    case 'kicked': showAnnounce(m.text); myId = 0; break;
    case 'bans': renderBans(m.list); break;
    case 'stats': renderStats(m.list); break;
  }
}

function startGame(m) {
  myId = m.id; isAdmin = m.admin; world = m.world;
  const quality = $('quality').value;
  setupShadows(quality); setupPost(quality);
  for (const p of m.players) { playerInfo.set(p.id, p); if (p.id !== myId) addRemote(p); }
  me.color = $('color').value; me.x = m.pos[0]; me.z = m.pos[2]; me.y = heightGround(me.x, me.z);
  me.yaw = Math.atan2(-me.x, -me.z);
  setMode(m.mode, true);
  applyWorld();
  $('login').hidden = true; $('hud').hidden = false; $('chat').hidden = false; $('touch').hidden = !isTouch;
  document.querySelectorAll('.admin-only').forEach((e) => (e.hidden = !isAdmin));
  if (world.motd) showAnnounce(world.motd);
  if (isAdmin) { fillAdminWorld(); addChat({ from: 'System', text: 'Admin-Rechte aktiv. F2 öffnet das Admin-Panel.', sys: true }); }
  setInterval(() => send({ t: 'state', p: [me.x, me.y, me.z], r: [me.yaw, 0, 0], s: me.speed }), 100);
}

function addRemote(p) {
  remotes.set(p.id, { mount: buildMount(p.mode, p.color), pos: new V3(), target: new V3(), yaw: 0, targetYaw: 0, speed: 0, seen: false, tag: makeTag(p) });
}
function removeRemote(id) { const r = remotes.get(id); if (!r) return; disposeMount(r.mount); r.tag.remove(); remotes.delete(id); }
function makeTag(p) {
  const d = document.createElement('div'); d.className = 'tag' + (p.admin ? ' admin' : '');
  d.textContent = (p.admin ? '★ ' : '') + p.name; $('tags').appendChild(d); return d;
}

function setMode(mode, force = false) {
  if (!force) {
    if (Math.abs(me.speed) > 2 || frozen) return;
    if ((mode === 'car' && !world.allowCars) || (mode === 'horse' && !world.allowHorses)) return addChat({ from: 'System', text: `${MOUNTS[mode].label} ist gerade deaktiviert.`, sys: true });
    send({ t: 'mode', mode });
  }
  me.mode = mode; me.speed = 0;
  if (me.mount) disposeMount(me.mount);
  me.mount = buildMount(mode, me.color);
  if (mode === 'car') {
    headlight ??= new B.SpotLight('headlight', V3.Zero(), V3.Forward(), 1.1, 6, scene);
    headlight.parent = me.mount.root; headlight.position.set(0, 0.8, 2.3); headlight.direction.set(0, -0.12, 1);
    headlight.range = 80; headlight.diffuse = new B.Color3(1, 0.95, 0.85);
  }
}

// =====================================================================
// Tag/Nacht & Wetter
// =====================================================================
let lastProbeTime = -1;
function applyWorld() {
  const fogDensity = { clear: 0.0007, fog: 0.014, rain: 0.004 }[world.weather];
  scene.fogMode = B.Scene.FOGMODE_EXP2; scene.fogDensity = fogDensity;
  if (world.weather === 'rain') { rain ??= makeRain(); rain.start(); } else rain?.stop();
}
function updateSky() {
  const t = world.time;
  const ang = ((t - 6) / 24) * Math.PI * 2; // 6 Uhr Aufgang, 18 Uhr Untergang
  const el = Math.sin(ang), az = Math.cos(ang);
  const sunDir = new V3(az * 0.8, el, 0.45).normalize();
  skyMat.sunPosition = sunDir.scale(100);
  const day = Math.max(0, Math.min(1, el * 3 + 0.25));
  const overcast = world.weather === 'clear' ? 1 : world.weather === 'rain' ? 0.45 : 0.6;
  skyMat.luminance = 0.05 + 0.95 * day; skyMat.turbidity = world.weather === 'clear' ? 6 : 18;
  sun.direction = el > 0 ? sunDir.scale(-1) : new V3(-sunDir.x, -Math.abs(el) - 0.3, -sunDir.z).normalize();
  sun.intensity = el > 0 ? 3.2 * Math.min(1, el * 2.5) * overcast : 0.35;
  sun.diffuse = el > 0.15 ? new B.Color3(1, 0.96, 0.9) : el > 0 ? new B.Color3(1, 0.6, 0.35) : new B.Color3(0.5, 0.6, 0.9);
  hemi.intensity = 0.2 + 0.45 * day * (0.6 + overcast * 0.4);
  if (headlight) headlight.intensity = me.mode === 'car' && day < 0.6 ? 60 * (1 - day) : 0;
  scene.environmentIntensity = 0.3 + 0.6 * day;
  const fc = new B.Color3(0.55, 0.62, 0.7).scale(0.08 + 0.85 * day * overcast);
  scene.fogColor = world.weather === 'clear' ? new B.Color3(0.62, 0.72, 0.85).scale(0.06 + 0.9 * day) : fc;
  scene.clearColor = new B.Color4(fc.r, fc.g, fc.b, 1);
  if (Math.abs(t - lastProbeTime) > 0.1) { lastProbeTime = t; probe.cubeTexture.resetRefreshCounter(); }
}

// =====================================================================
// Eingabe
// =====================================================================
const uiOpen = () => !$('admin').hidden || !$('chatInput').hidden;
addEventListener('keydown', (e) => {
  if (!myId) return;
  if (e.target.tagName === 'INPUT' && e.target.id === 'chatInput') {
    if (e.key === 'Enter') { const text = e.target.value.trim(); if (text) send({ t: 'chat', text }); closeChat(); }
    if (e.key === 'Escape') closeChat();
    return;
  }
  if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
  if (e.code === 'F2') { e.preventDefault(); toggleAdmin(); return; }
  if (e.code === 'KeyT' || e.code === 'Enter') { e.preventDefault(); openChat(); return; }
  if (uiOpen()) return;
  pressKey(e.code);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
function pressKey(code) {
  if (code === 'KeyF') setMode(me.mode === 'car' ? 'horse' : 'car');
  else if (code === 'KeyV') { camMode = { auto: 'first', first: 'third', third: 'auto' }[camMode]; }
  else if (code === 'F2') toggleAdmin();
  else keys.add(code);
}
canvas.addEventListener('click', () => { if (myId && !uiOpen() && !isTouch) canvas.requestPointerLock?.(); });
addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas) return;
  lookYaw += e.movementX * 0.0025; lookPitch = Math.max(-1.2, Math.min(1.2, lookPitch + e.movementY * 0.0025)); lastLook = performance.now();
});
// Touch: Buttons + Wischen zum Umschauen
document.querySelectorAll('#touch button').forEach((b) => {
  const k = b.dataset.k, hold = ['KeyW', 'KeyS', 'KeyA', 'KeyD'].includes(k);
  b.addEventListener('touchstart', (e) => { e.preventDefault(); hold ? keys.add(k) : pressKey(k); }, { passive: false });
  b.addEventListener('touchend', (e) => { e.preventDefault(); keys.delete(k); }, { passive: false });
});
let lastTouch = null;
canvas.addEventListener('touchstart', (e) => (lastTouch = e.touches[0]));
canvas.addEventListener('touchmove', (e) => {
  const t = e.touches[0]; if (!lastTouch) return;
  lookYaw += (t.clientX - lastTouch.clientX) * 0.005; lookPitch = Math.max(-1.2, Math.min(1.2, lookPitch + (t.clientY - lastTouch.clientY) * 0.005));
  lastTouch = t; lastLook = performance.now();
});

// =====================================================================
// Fahrphysik (clientseitig, Server prüft Plausibilität)
// =====================================================================
function updateMe(dt) {
  const m = MOUNTS[me.mode];
  const active = !frozen && !uiOpen();
  const fwd = active && (keys.has('KeyW') || keys.has('ArrowUp'));
  const back = active && (keys.has('KeyS') || keys.has('ArrowDown'));
  const steerIn = active ? (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) : 0;
  const handbrake = active && keys.has('Space');
  const boost = keys.has('ShiftLeft') || keys.has('ShiftRight') || isTouch;
  const maxV = m.maxSpeed * world.speedMultiplier * (me.mode === 'horse' && !boost ? 0.45 : 1);

  me.steer += (steerIn - me.steer) * Math.min(1, dt * 6);
  if (fwd) me.speed += (me.speed < 0 ? m.brake : m.accel * (1 - Math.max(0, me.speed) / maxV * 0.6)) * dt;
  else if (back) me.speed -= (me.speed > 0.5 ? m.brake : m.accel * 0.6) * dt;
  else me.speed -= Math.sign(me.speed) * Math.min(Math.abs(me.speed), (0.6 + Math.abs(me.speed) * 0.08) * dt);
  if (handbrake) me.speed -= Math.sign(me.speed) * Math.min(Math.abs(me.speed), 14 * dt);
  // Steigung bremst bergauf, beschleunigt bergab
  const f = new V3(Math.sin(me.yaw), 0, Math.cos(me.yaw));
  const slope = V3.Dot(me.normal, f);
  me.speed += slope * 9.81 * 0.6 * dt * (me.mode === 'car' ? 1 : 0.4);
  // Ohne Gas bleibt man an normalen Hängen stehen (Feststellbremse), nur an steilen rutscht man
  if (!fwd && !back && Math.abs(me.speed) < 4 && Math.abs(slope) < 0.3) me.speed *= Math.max(0, 1 - dt * 5);
  me.speed = Math.max(-m.reverse * world.speedMultiplier, Math.min(maxV, me.speed));
  if (frozen) me.speed = 0;

  const turnScale = me.mode === 'car' ? Math.max(-1, Math.min(1, me.speed / 6)) / (1 + Math.abs(me.speed) / 25) : 1 / (1 + Math.abs(me.speed) / 12);
  me.yaw += me.steer * m.turn * turnScale * dt * (handbrake && me.mode === 'car' ? 1.8 : 1);

  const nx = me.x + Math.sin(me.yaw) * me.speed * dt, nz = me.z + Math.cos(me.yaw) * me.speed * dt;
  const lim = WORLD.size / 2 - 30, gh = heightGround(nx, nz);
  if (Math.abs(nx) > lim || Math.abs(nz) > lim || gh < (me.mode === 'car' ? -0.8 : -1.5) || hitTree(nx, nz, me.mode === 'car' ? 1.1 : 0.6)) {
    me.speed *= -0.15;
  } else { me.x = nx; me.z = nz; }

  // Vertikal: Schwerkraft, Sprünge über Kuppen
  const g = heightGround(me.x, me.z);
  me.vy -= 9.81 * 1.6 * dt; me.y += me.vy * dt;
  if (me.y <= g) { me.vy = Math.max(-30, Math.min(12, (g - (me.prevG ?? g)) / dt)); me.y = g; me.grounded = true; }
  else me.grounded = me.y - g < 0.15;
  me.prevG = g;
  if (me.grounded) { const n = terrainNormal(me.x, me.z); V3.LerpToRef(me.normal, n, Math.min(1, dt * 8), me.normal); }

  const mt = me.mount;
  mt.root.position.set(me.x, me.y, me.z);
  orient(me.yaw, me.normal, mt.root.rotationQuaternion);
  animateMount(mt, me.speed, me.steer, dt);
}

function updateRemotes(dt) {
  const k = 1 - Math.exp(-dt * 10);
  for (const [id, r] of remotes) {
    V3.LerpToRef(r.pos, r.target, k, r.pos);
    let d = r.targetYaw - r.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); r.yaw += d * k;
    const g = heightGround(r.pos.x, r.pos.z);
    r.mount.root.position.set(r.pos.x, Math.max(r.pos.y, g), r.pos.z);
    orient(r.yaw, terrainNormal(r.pos.x, r.pos.z), r.mount.root.rotationQuaternion);
    animateMount(r.mount, r.speed, Math.max(-1, Math.min(1, d * 4)), dt);
    // Namensschild
    const wp = r.mount.root.position.add(new V3(0, 3.4, 0));
    const dist = V3.Distance(wp, camera.globalPosition);
    const sp = V3.Project(wp, B.Matrix.IdentityReadOnly, scene.getTransformMatrix(), camera.viewport.toGlobal(engine.getRenderWidth(), engine.getRenderHeight()));
    const vis = sp.z > 0 && sp.z < 1 && dist < 350;
    r.tag.style.display = vis ? '' : 'none';
    if (vis) { const s = engine.getHardwareScalingLevel(); r.tag.style.left = sp.x * s + 'px'; r.tag.style.top = sp.y * s + 'px'; }
  }
}

// =====================================================================
// Kamera: automatisch 1st/3rd Person je nach Situation
// =====================================================================
function updateCamera(dt) {
  const mt = me.mount;
  if (Math.abs(me.speed) < 0.5) me.stillTime += dt; else me.stillTime = 0;
  if (camMode === 'auto') {
    if (me.speed < -0.5 || !me.grounded && me.vy < -4) camActual = 'third';        // Rückwärts / Sprung: Überblick
    else if (me.stillTime > 2.5) camActual = 'third';                                // Stehen: eigenes Fahrzeug zeigen
    else if (me.speed > 2.5 && me.grounded) camActual = 'first';                     // Fahren/Reiten: Cockpit
  } else camActual = camMode;
  if (performance.now() - lastLook > 1500 && Math.abs(me.speed) > 3) { lookYaw *= 1 - Math.min(1, dt * 2); lookPitch *= 1 - Math.min(1, dt * 2); }
  for (const h of mt.hideInFP) h.isVisible = camActual !== 'first';

  const q = mt.root.rotationQuaternion;
  if (camActual === 'first') {
    const seat = V3.TransformCoordinates(mt.seat, mt.root.computeWorldMatrix(true));
    camera.position.copyFrom(seat); camPos.copyFrom(seat);
    q.multiplyToRef(B.Quaternion.RotationYawPitchRoll(lookYaw, lookPitch, 0), camera.rotationQuaternion);
  } else {
    const yaw = me.yaw + lookYaw;
    const pitch = 0.18 + Math.max(-0.1, lookPitch * 0.8);
    const dir = new V3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    const focus = mt.root.position.add(new V3(0, mt.camHeight * 0.6, 0));
    const want = focus.subtract(dir.scale(mt.camDist));
    want.y = Math.max(want.y, heightGround(want.x, want.z) + 0.8);
    V3.LerpToRef(camPos, want, 1 - Math.exp(-dt * 8), camPos);
    camera.position.copyFrom(camPos);
    camera.setTarget(focus);
  }
  if (rain) rain.emitter.copyFrom(camera.position);
}

// =====================================================================
// HUD, Chat, Ankündigungen
// =====================================================================
let fpsAvg = 60;
function updateHud(dt) {
  fpsAvg += (1 / Math.max(dt, 1e-3) - fpsAvg) * 0.05;
  $('speed').firstElementChild.textContent = Math.round(Math.abs(me.speed) * 3.6);
  const hh = Math.floor(world.time), mm = Math.floor((world.time % 1) * 60);
  const camTxt = camMode === 'auto' ? `Auto (${camActual === 'first' ? '1st' : '3rd'})` : camMode === 'first' ? '1st Person' : '3rd Person';
  $('info').textContent = `${MOUNTS[me.mode].label} · Kamera: ${camTxt}\n${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} · ${{ clear: 'Klar', fog: 'Nebel', rain: 'Regen' }[world.weather]} · ${playerInfo.size} Spieler · ${Math.round(fpsAvg)} FPS${frozen ? '\nEINGEFROREN' : ''}`;
}
function addChat({ from, text, sys, admin }) {
  const d = document.createElement('div'); d.className = sys ? 'sys' : admin ? 'adm' : '';
  const b = document.createElement('b'); b.textContent = sys ? '' : from + ': ';
  d.append(b, document.createTextNode(text));
  $('chatLog').appendChild(d);
  while ($('chatLog').children.length > 8) $('chatLog').firstChild.remove();
  setTimeout(() => d.remove(), 30000);
}
function openChat() { $('chatInput').hidden = false; $('chatInput').focus(); document.exitPointerLock?.(); keys.clear(); }
function closeChat() { $('chatInput').value = ''; $('chatInput').hidden = true; $('chatInput').blur(); }
let annTimer;
function showAnnounce(text) { $('announce').textContent = text; $('announce').hidden = false; clearTimeout(annTimer); annTimer = setTimeout(() => ($('announce').hidden = true), 7000); }

// =====================================================================
// Admin-Panel (nur für dranoelgaming, Server prüft jede Aktion)
// =====================================================================
const adminCmd = (cmd, extra = {}) => send({ t: 'admin', cmd, ...extra });
function toggleAdmin() {
  if (!isAdmin) return;
  $('admin').hidden = !$('admin').hidden;
  if (!$('admin').hidden) { document.exitPointerLock?.(); keys.clear(); refreshAdmin(); fillAdminWorld(); adminCmd('bans'); adminCmd('stats'); }
}
$('adminClose').onclick = toggleAdmin;
document.querySelector('[data-cmd="tp_all_here"]').onclick = () => adminCmd('tp_all_here');
function refreshAdmin() {
  if (!isAdmin || $('admin').hidden) return;
  const tbl = $('adminPlayers'); tbl.replaceChildren();
  for (const p of playerInfo.values()) {
    const tr = tbl.insertRow();
    tr.insertCell().textContent = `${p.admin ? '★ ' : ''}${p.name}${p.id === myId ? ' (du)' : ''}`;
    tr.insertCell().textContent = MOUNTS[p.mode].label + (p.frozen ? ' · ❄' : '');
    const c = tr.insertCell();
    if (p.id === myId) continue;
    const btn = (label, fn, cls = '') => { const b = document.createElement('button'); b.textContent = label; b.className = cls; b.onclick = fn; c.appendChild(b); };
    btn('Hin', () => adminCmd('tp_to', { id: p.id }), 'ghost');
    btn('Her', () => adminCmd('tp_here', { id: p.id }), 'ghost');
    btn(p.frozen ? 'Auftauen' : 'Einfrieren', () => adminCmd('freeze', { id: p.id, value: !p.frozen }), 'ghost');
    btn(p.mode === 'car' ? '→ Pferd' : '→ Auto', () => adminCmd('set_mode', { id: p.id, mode: p.mode === 'car' ? 'horse' : 'car' }), 'ghost');
    btn('Respawn', () => adminCmd('respawn', { id: p.id }), 'ghost');
    if (!p.admin) {
      btn('Kick', () => confirm(`${p.name} kicken?`) && adminCmd('kick', { id: p.id }), 'danger');
      btn('Ban', () => confirm(`${p.name} bannen?`) && adminCmd('ban', { id: p.id }), 'danger');
    }
  }
}
function fillAdminWorld() {
  if (!isAdmin) return;
  $('wTime').value = world.time; $('wTimeVal').textContent = (+world.time).toFixed(1) + ' h';
  $('wTimeSpeed').value = world.timeSpeed; $('wTimeFrozen').checked = world.timeFrozen;
  $('wWeather').value = world.weather; $('wSpeed').value = world.speedMultiplier; $('wSpeedVal').textContent = world.speedMultiplier + '×';
  $('wCars').checked = world.allowCars; $('wHorses').checked = world.allowHorses; $('wMax').value = world.maxPlayers; $('wMotd').value = world.motd;
}
$('wTime').oninput = () => ($('wTimeVal').textContent = (+$('wTime').value).toFixed(1) + ' h');
$('wSpeed').oninput = () => ($('wSpeedVal').textContent = $('wSpeed').value + '×');
$('wApply').onclick = () => adminCmd('world', { world: {
  time: +$('wTime').value, timeSpeed: +$('wTimeSpeed').value, timeFrozen: $('wTimeFrozen').checked, weather: $('wWeather').value,
  speedMultiplier: +$('wSpeed').value, allowCars: $('wCars').checked, allowHorses: $('wHorses').checked, maxPlayers: +$('wMax').value, motd: $('wMotd').value,
} });
$('annSend').onclick = () => { adminCmd('announce', { text: $('annText').value }); $('annText').value = ''; };
$('statsRefresh').onclick = () => adminCmd('stats');
function renderStats(list) {
  const t = $('statsTable'); t.replaceChildren();
  const head = t.insertRow(); ['Spieler', 'Spielzeit', 'Strecke', 'Besuche', 'Zuletzt'].forEach((h) => (head.insertCell().textContent = h));
  for (const p of list) {
    const r = t.insertRow();
    const h = Math.floor(p.playtime_s / 3600), mi = Math.floor((p.playtime_s % 3600) / 60);
    [p.display, `${h} h ${mi} min`, `${(p.distance_m / 1000).toFixed(1)} km`, p.joins, new Date(p.last_seen).toLocaleDateString('de-DE')].forEach((v) => (r.insertCell().textContent = v));
  }
}
function renderBans(list) {
  const ul = $('banList'); ul.replaceChildren();
  if (!list.length) { ul.textContent = 'Keine Bans.'; return; }
  for (const n of list) { const li = document.createElement('li'); li.textContent = n + ' '; const b = document.createElement('button'); b.className = 'ghost'; b.textContent = 'Entbannen'; b.onclick = () => adminCmd('unban', { name: n }); li.appendChild(b); ul.appendChild(li); }
}

// =====================================================================
// Hauptschleife
// =====================================================================
engine.runRenderLoop(() => {
  const dt = Math.min(0.05, engine.getDeltaTime() / 1000);
  updateSky();
  if (myId && me.mount) { updateMe(dt); updateCamera(dt); updateRemotes(dt); updateHud(dt); }
  else { const t = performance.now() / 20000; camera.position.set(Math.sin(t) * 300, 120, Math.cos(t) * 300); camera.setTarget(new V3(0, 20, 0)); }
  scene.render();
});
addEventListener('resize', () => engine.resize());
window.__game = { scene, me, remotes, world: () => world };
