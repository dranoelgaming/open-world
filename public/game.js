import { WORLD, MOUNTS, ADMIN_NAME } from '/shared/world.js';
import { createCar as createCarPhysics, updateCar, resetCar, CAR_SPEC, qRotate } from '/shared/vehicle.js';
import { createTerrain, terrainWeights } from './terrain.js';
import { loadCarModel, carWheelAnchors, createCar, animateCar, createHorse, animateHorse, gaitName } from './vehicles.js';
import { initAudio, updateCarAudio, updateHorseAudio, hoof, muteVehicle } from './audio.js';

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
$('quality').value = localStorage.getItem('ow_quality') || (isTouch ? 'medium' : 'high');
$('play').onclick = async () => {
  localStorage.setItem('ow_name', $('name').value.trim());
  localStorage.setItem('ow_color', $('color').value);
  localStorage.setItem('ow_quality', $('quality').value);
  $('play').disabled = true; $('loginError').textContent = '';
  initAudio();
  await assetsReady;
  connect();
};

// =====================================================================
// Engine & Szene
// =====================================================================
const canvas = $('c');
const engine = new B.Engine(canvas, true, { stencil: true, antialias: false, powerPreference: 'high-performance' }, true);
const scene = new B.Scene(engine);
scene.skipPointerMovePicking = true;

const camera = new B.UniversalCamera('cam', new V3(0, 60, -200), scene);
camera.minZ = 0.05; camera.maxZ = 6000; camera.fov = 1.0;
camera.inputs.clear();
camera.rotationQuaternion = new B.Quaternion();

const skyMat = new B.SkyMaterial('sky', scene);
skyMat.backFaceCulling = false; skyMat.useSunPosition = true;
skyMat.turbidity = 5; skyMat.rayleigh = 1.4; skyMat.mieDirectionalG = 0.86; skyMat.mieCoefficient = 0.004;
const skybox = B.MeshBuilder.CreateBox('skybox', { size: 5000 }, scene);
skybox.material = skyMat; skybox.infiniteDistance = true; skybox.isPickable = false; skybox.applyFog = false;

const probe = new B.ReflectionProbe('probe', 128, scene);
probe.renderList.push(skybox);
probe.refreshRate = B.RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
scene.environmentTexture = probe.cubeTexture;

const sun = new B.DirectionalLight('sun', new V3(-0.3, -1, 0.4), scene);
const hemi = new B.HemisphericLight('hemi', new V3(0, 1, 0), scene);
hemi.groundColor = new B.Color3(0.22, 0.2, 0.15);

const quality = () => $('quality').value;
const terrain = createTerrain(scene, quality());
const height = terrain.height;

let shadows = null;
function setupGraphics(q) {
  if (q !== 'low') {
    shadows = new B.CascadedShadowGenerator(q === 'high' ? 2048 : 1024, sun);
    shadows.numCascades = q === 'high' ? 4 : 3; shadows.shadowMaxZ = 260; shadows.lambda = 0.88;
    shadows.stabilizeCascades = true; shadows.usePercentageCloserFiltering = true;
    shadows.filteringQuality = B.ShadowGenerator.QUALITY_MEDIUM;
    shadows.bias = 0.003; shadows.normalBias = 0.025;
    for (const m of terrain.casters) shadows.addShadowCaster(m);
  }
  const pp = new B.DefaultRenderingPipeline('pp', true, scene, [camera]);
  pp.fxaaEnabled = true;
  pp.imageProcessingEnabled = true;
  pp.imageProcessing.toneMappingEnabled = true;
  pp.imageProcessing.toneMappingType = B.ImageProcessingConfiguration.TONEMAPPING_ACES;
  pp.imageProcessing.exposure = 1.1; pp.imageProcessing.contrast = 1.15;
  pp.imageProcessing.vignetteEnabled = true; pp.imageProcessing.vignetteWeight = 1.3;
  pp.bloomEnabled = q !== 'low'; pp.bloomThreshold = 0.9; pp.bloomWeight = 0.2; pp.bloomKernel = 48;
  pp.chromaticAberrationEnabled = false;
  pp.grainEnabled = q === 'high'; if (pp.grainEnabled) pp.grain.intensity = 4;
  pp.sharpenEnabled = q !== 'low'; if (pp.sharpenEnabled) pp.sharpen.edgeAmount = 0.2;
  if (q === 'high') {
    const ssao = new B.SSAO2RenderingPipeline('ssao', scene, { ssaoRatio: 0.5, blurRatio: 0.5 }, [camera]);
    ssao.radius = 1.2; ssao.totalStrength = 1.0; ssao.samples = 12; ssao.maxZ = 120;
  }
  engine.setHardwareScalingLevel(q === 'low' ? 1.5 : 1 / Math.min(window.devicePixelRatio, q === 'high' ? 2 : 1.25));
}

// Assets vorladen (Automodell ~12 MB)
const assetsReady = (async () => {
  $('play').textContent = 'Lade Auto …';
  try {
    await loadCarModel(scene, (p) => ($('play').textContent = `Lade Auto … ${Math.round(p * 100)} %`));
  } catch (e) { console.warn('Automodell nicht geladen, nutze Ersatz', e); }
  await scene.whenReadyAsync().catch(() => {});
  $('play').textContent = 'Spielen';
})();

// Regen
let rain = null;
function makeRain() {
  const tex = new B.DynamicTexture('rainTex', { width: 8, height: 64 }, scene, false);
  const c = tex.getContext(); const g = c.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, 'rgba(200,210,230,0)'); g.addColorStop(1, 'rgba(200,210,230,0.7)');
  c.fillStyle = g; c.fillRect(3, 0, 2, 64); tex.hasAlpha = true; tex.update();
  const ps = new B.ParticleSystem('rain', 6000, scene);
  ps.particleTexture = tex; ps.emitter = new V3();
  ps.minEmitBox = new V3(-40, 25, -40); ps.maxEmitBox = new V3(40, 30, 40);
  ps.direction1 = new V3(-0.5, -30, -0.2); ps.direction2 = new V3(0.5, -34, 0.2);
  ps.minSize = 0.03; ps.maxSize = 0.05; ps.minScaleY = 12; ps.maxScaleY = 18;
  ps.minLifeTime = 0.9; ps.maxLifeTime = 1.1; ps.emitRate = 5000;
  ps.billboardMode = B.ParticleSystem.BILLBOARDMODE_STRETCHED;
  ps.color1 = new B.Color4(0.8, 0.85, 0.95, 0.5); ps.color2 = ps.color1; ps.colorDead = new B.Color4(0.8, 0.85, 0.95, 0);
  return ps;
}

// =====================================================================
// Zustand
// =====================================================================
let ws = null, myId = 0, isAdmin = false, frozen = false;
let world = { time: 12, weather: 'clear', speedMultiplier: 1, allowCars: true, allowHorses: true };
const me = {
  mode: 'car', color: '#b02020', vis: null,
  car: null,                                   // Physikzustand Auto
  horse: { pos: new V3(), yaw: 0, speed: 0, vy: 0, grounded: true, pitch: 0, lastStep: 0 },
};
const remotes = new Map();
const playerInfo = new Map();
const keys = new Set();
let headlights = [];
let lookYaw = 0, lookPitch = 0, lastLook = 0;
const camShake = new V3();

const envFor = () => ({
  height,
  normal: (x, z) => terrain.normal(x, z).asArray(),
  grip: (x, z) => {
    const h = height(x, z); if (h < -0.3) return 0.45;
    const w = terrainWeights(h, terrain.normal(x, z).y, x, z);
    return w[0] * 0.82 + w[1] * 0.95 + w[2] * 0.5 + w[3] * 0.7;
  },
});
const physEnv = envFor();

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
      if (r && r.vis.kind !== m.player.mode) { r.vis.root.dispose(); r.vis = buildVis(m.player.mode, m.player.color, false); }
      refreshAdmin(); break;
    }
    case 'snap':
      world.time = m.time;
      for (const [id, x, y, z, qx, qy, qz, qw, s] of m.p) {
        const r = remotes.get(id); if (!r) continue;
        r.target.set(x, y, z); r.targetQ.set(qx, qy, qz, qw); r.speed = s;
        if (!r.seen) { r.pos.copyFrom(r.target); r.q.copyFrom(r.targetQ); r.seen = true; }
      }
      break;
    case 'world': world = m.world; applyWorld(); fillAdminWorld(); break;
    case 'chat': addChat(m); break;
    case 'announce': showAnnounce(m.text); break;
    case 'teleport': placeAt(m.pos[0], m.pos[2], null); break;
    case 'force_mode': setMode(m.mode, true); break;
    case 'frozen': frozen = m.value; showAnnounce(frozen ? 'Du wurdest vom Admin eingefroren.' : 'Du kannst dich wieder bewegen.'); break;
    case 'kicked': showAnnounce(m.text); myId = 0; break;
    case 'bans': renderBans(m.list); break;
    case 'stats': renderStats(m.list); break;
  }
}

function startGame(m) {
  myId = m.id; isAdmin = m.admin; world = m.world;
  setupGraphics(quality());
  me.color = $('color').value;
  for (const p of m.players) { playerInfo.set(p.id, p); if (p.id !== myId) addRemote(p); }
  me.mode = m.mode;
  placeAt(m.pos[0], m.pos[2], Math.atan2(-m.pos[0], -m.pos[2]));
  setMode(m.mode, true);
  applyWorld();
  $('login').hidden = true; $('hud').hidden = false; $('chat').hidden = false; $('touch').hidden = !isTouch; document.body.classList.toggle('touch', isTouch);
  document.querySelectorAll('.admin-only').forEach((e) => (e.hidden = !isAdmin));
  if (world.motd) showAnnounce(world.motd);
  if (isAdmin) { fillAdminWorld(); addChat({ from: 'System', text: 'Admin-Rechte aktiv. F2 öffnet das Admin-Panel.', sys: true }); }
  setInterval(sendState, 100);
}

function myPose() {
  if (me.mode === 'car') return { p: me.car.pos, q: me.car.q, s: me.car.speed };
  const h = me.horse, q = B.Quaternion.RotationYawPitchRoll(h.yaw, h.pitch, 0);
  return { p: [h.pos.x, h.pos.y, h.pos.z], q: [q.x, q.y, q.z, q.w], s: h.speed };
}
function sendState() {
  const { p, q, s } = myPose();
  send({ t: 'state', p: p.map((v) => +v.toFixed(3)), r: q.map((v) => +v.toFixed(4)), s: +s.toFixed(2) });
}

function buildVis(mode, color, full) {
  const vis = mode === 'car' ? createCar(scene, color, full) : createHorse(scene, color, full);
  if (shadows) for (const m of vis.meshes) if (m.getTotalVertices?.() > 0) shadows.addShadowCaster(m, false);
  return vis;
}
function addRemote(p) {
  remotes.set(p.id, { vis: buildVis(p.mode, p.color, false), pos: new V3(), target: new V3(), q: new B.Quaternion(), targetQ: new B.Quaternion(), speed: 0, seen: false, tag: makeTag(p) });
}
function removeRemote(id) { const r = remotes.get(id); if (!r) return; r.vis.root.dispose(); r.tag.remove(); remotes.delete(id); }
function makeTag(p) {
  const d = document.createElement('div'); d.className = 'tag' + (p.admin ? ' admin' : '');
  d.textContent = (p.admin ? '★ ' : '') + p.name; $('tags').appendChild(d); return d;
}

/** Setzt den Spieler an eine Stelle (Spawn, Teleport, Fahrzeugwechsel). */
function placeAt(x, z, yaw) {
  const curYaw = yaw ?? (() => { const f = qRotate(myPose().q, [0, 0, 1]); return Math.atan2(f[0], f[2]); })();
  const g = height(x, z);
  me.car = createCarPhysics({ pos: [x, g + 1.0, z], yaw: curYaw, wheels: carWheelAnchors(), spec: carSpec() });
  Object.assign(me.horse, { yaw: curYaw, speed: 0, vy: 0, pitch: 0 }); me.horse.pos.set(x, g, z);
}
const carSpec = () => ({ ...CAR_SPEC, maxTorque: CAR_SPEC.maxTorque * world.speedMultiplier });

function setMode(mode, force = false) {
  if (!force) {
    const s = myPose().s;
    if (Math.abs(s) > 2 || frozen) return addChat({ from: 'System', text: 'Erst anhalten, dann wechseln.', sys: true });
    if ((mode === 'car' && !world.allowCars) || (mode === 'horse' && !world.allowHorses)) return addChat({ from: 'System', text: `${MOUNTS[mode].label} ist gerade deaktiviert.`, sys: true });
    send({ t: 'mode', mode });
  }
  const { p } = myPose();
  me.mode = mode;
  placeAt(p[0], p[2], null);
  me.vis?.root.dispose();
  me.vis = buildVis(mode, me.color, true);
  for (const m of me.vis.hideFirstPerson || []) m.isVisible = false;
  headlights.forEach((l) => l.dispose()); headlights = [];
  if (mode === 'car') {
    for (const s of [-1, 1]) {
      const l = new B.SpotLight('headlight', new V3(s * 0.65, 0.2, 2.2), new V3(0, -0.1, 1), 0.9, 8, scene);
      l.parent = me.vis.root; l.range = 120; l.diffuse = new B.Color3(1, 0.95, 0.85); l.intensity = 0;
      headlights.push(l);
    }
  } else muteVehicle();
  lookYaw = lookPitch = 0;
}

// =====================================================================
// Tag/Nacht & Wetter
// =====================================================================
let lastProbeTime = -1, night = 0;
function applyWorld() {
  scene.fogMode = B.Scene.FOGMODE_EXP2;
  scene.fogDensity = { clear: 0.00045, fog: 0.016, rain: 0.004 }[world.weather];
  if (world.weather === 'rain') { rain ??= makeRain(); rain.start(); } else rain?.stop();
  if (me.car) me.car.spec = carSpec();
}
function updateSky() {
  const t = world.time;
  const ang = ((t - 6) / 24) * Math.PI * 2;
  const el = Math.sin(ang), az = Math.cos(ang);
  const sunDir = new V3(az * 0.8, el, 0.45).normalize();
  skyMat.sunPosition = sunDir.scale(100);
  const day = Math.max(0, Math.min(1, el * 3 + 0.25));
  night = 1 - day;
  const overcast = world.weather === 'clear' ? 1 : world.weather === 'rain' ? 0.45 : 0.6;
  skyMat.luminance = 0.05 + 0.95 * day; skyMat.turbidity = world.weather === 'clear' ? 5 : 18;
  sun.direction = el > 0 ? sunDir.scale(-1) : new V3(-sunDir.x, -Math.abs(el) - 0.3, -sunDir.z).normalize();
  sun.intensity = el > 0 ? 3.4 * Math.min(1, el * 2.5) * overcast : 0.3;
  sun.diffuse = el > 0.15 ? new B.Color3(1, 0.96, 0.9) : el > 0 ? new B.Color3(1, 0.62, 0.38) : new B.Color3(0.5, 0.6, 0.9);
  hemi.intensity = 0.18 + 0.4 * day * (0.6 + overcast * 0.4);
  scene.environmentIntensity = 0.25 + 0.65 * day;
  for (const l of headlights) l.intensity = night > 0.4 ? 1800 * night : 0;
  const fc = new B.Color3(0.55, 0.62, 0.7).scale(0.06 + 0.85 * day * overcast);
  scene.fogColor = world.weather === 'clear' ? new B.Color3(0.6, 0.7, 0.84).scale(0.05 + 0.9 * day) : fc;
  scene.clearColor = new B.Color4(fc.r, fc.g, fc.b, 1);
  if (Math.abs(t - lastProbeTime) > 0.1) { lastProbeTime = t; probe.cubeTexture.resetRefreshCounter(); }
}

// =====================================================================
// Eingabe
// =====================================================================
const uiOpen = () => !$('admin').hidden || !$('chatInput').hidden;
addEventListener('keydown', (e) => {
  if (!myId) return;
  if (e.target.id === 'chatInput') {
    if (e.key === 'Enter') { const text = e.target.value.trim(); if (text) send({ t: 'chat', text }); closeChat(); }
    if (e.key === 'Escape') closeChat();
    return;
  }
  if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
  if (e.code === 'F2') { e.preventDefault(); toggleAdmin(); return; }
  if (e.code === 'KeyT' || e.code === 'Enter') { e.preventDefault(); openChat(); return; }
  if (uiOpen()) return;
  if (e.code === 'Space') e.preventDefault();
  pressKey(e.code);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
function pressKey(code) {
  if (code === 'KeyF') setMode(me.mode === 'car' ? 'horse' : 'car');
  else if (code === 'KeyR' && me.mode === 'car') { resetCar(me.car, physEnv); }
  else if (code === 'F2') toggleAdmin();
  else keys.add(code);
}
canvas.addEventListener('click', () => { initAudio(); if (myId && !uiOpen() && !isTouch) canvas.requestPointerLock?.(); });
addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas) return;
  lookYaw = Math.max(-2.4, Math.min(2.4, lookYaw + e.movementX * 0.0022));
  lookPitch = Math.max(-1.2, Math.min(1.1, lookPitch + e.movementY * 0.0022)); lastLook = performance.now();
});
document.querySelectorAll('#touch button').forEach((b) => {
  const k = b.dataset.k, hold = ['Space', 'ShiftLeft'].includes(k);
  b.addEventListener('touchstart', (e) => { e.preventDefault(); initAudio(); hold ? keys.add(k) : pressKey(k); }, { passive: false });
  b.addEventListener('touchend', (e) => { e.preventDefault(); keys.delete(k); }, { passive: false });
});
// Analoger Joystick (links): hoch = Gas, runter = Bremse/rückwärts, seitlich = lenken
const stick = { x: 0, y: 0, id: null };
{
  const el = $('stick'), knob = $('knob');
  const move = (t) => {
    const r = el.getBoundingClientRect(), R = r.width / 2;
    let dx = (t.clientX - r.left - R) / R, dy = (t.clientY - r.top - R) / R;
    const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
    stick.x = dx; stick.y = dy;
    knob.style.transform = `translate(${dx * R * 0.6}px, ${dy * R * 0.6}px)`;
  };
  const end = () => { stick.x = stick.y = 0; stick.id = null; knob.style.transform = ''; };
  el.addEventListener('touchstart', (e) => { e.preventDefault(); initAudio(); const t = e.changedTouches[0]; stick.id = t.identifier; move(t); }, { passive: false });
  el.addEventListener('touchmove', (e) => { e.preventDefault(); for (const t of e.changedTouches) if (t.identifier === stick.id) move(t); }, { passive: false });
  el.addEventListener('touchend', (e) => { for (const t of e.changedTouches) if (t.identifier === stick.id) end(); });
  el.addEventListener('touchcancel', end);
}
// Umschauen: Wischen auf dem Bild (eigener Finger, unabhängig vom Joystick)
let look = null;
canvas.addEventListener('touchstart', (e) => { if (look === null) { const t = e.changedTouches[0]; look = { id: t.identifier, x: t.clientX, y: t.clientY }; } });
canvas.addEventListener('touchmove', (e) => {
  for (const t of e.changedTouches) {
    if (!look || t.identifier !== look.id) continue;
    lookYaw = Math.max(-2.4, Math.min(2.4, lookYaw + (t.clientX - look.x) * 0.005));
    lookPitch = Math.max(-1.2, Math.min(1.1, lookPitch + (t.clientY - look.y) * 0.005));
    look.x = t.clientX; look.y = t.clientY; lastLook = performance.now();
  }
});
const endLook = (e) => { for (const t of e.changedTouches) if (look && t.identifier === look.id) look = null; };
canvas.addEventListener('touchend', endLook); canvas.addEventListener('touchcancel', endLook);
const dz = (v) => (Math.abs(v) < 0.12 ? 0 : (v - Math.sign(v) * 0.12) / 0.88);
const input = () => {
  const on = !frozen && !uiOpen();
  const k = (...c) => on && c.some((x) => keys.has(x));
  const sx = on ? dz(stick.x) : 0, sy = on ? dz(stick.y) : 0;
  return {
    throttle: Math.max(k('KeyW', 'ArrowUp') ? 1 : 0, Math.max(0, -sy)),
    brake: Math.max(k('KeyS', 'ArrowDown') ? 1 : 0, Math.max(0, sy)),
    steer: Math.max(-1, Math.min(1, (k('KeyD', 'ArrowRight') ? 1 : 0) - (k('KeyA', 'ArrowLeft') ? 1 : 0) + sx)),
    handbrake: k('Space'), boost: k('ShiftLeft', 'ShiftRight'), jump: k('Space'),
  };
};

// =====================================================================
// Auto: echte Physik
// =====================================================================
let prevVel = [0, 0, 0];
function updateMyCar(dt) {
  const car = me.car, inp = input();
  if (frozen) { car.vel = [0, 0, 0]; car.ang = [0, 0, 0]; inp.brake = 1; inp.throttle = 0; }
  updateCar(car, inp, physEnv, dt);
  // Hindernisse (Bäume, Felsen): herausschieben und Geschwindigkeit reflektieren
  const hit = terrain.collide(car.pos[0], car.pos[2], 1.25);
  if (hit) {
    car.pos[0] += hit.nx * hit.depth; car.pos[2] += hit.nz * hit.depth;
    const vn = car.vel[0] * hit.nx + car.vel[2] * hit.nz;
    if (vn < 0) { car.vel[0] -= 1.3 * vn * hit.nx; car.vel[2] -= 1.3 * vn * hit.nz; car.ang[1] += vn * 0.05; camShake.set(0, Math.min(0.15, -vn * 0.01), 0); }
  }
  // Wasser bremst stark
  if (car.pos[1] < -0.4) { const k = Math.max(0, 1 - dt * 2.5); car.vel = car.vel.map((v) => v * k); }
  const lim = WORLD.size / 2 - 20;
  car.pos[0] = Math.max(-lim, Math.min(lim, car.pos[0])); car.pos[2] = Math.max(-lim, Math.min(lim, car.pos[2]));

  const vis = me.vis;
  vis.root.position.set(...car.pos);
  vis.root.rotationQuaternion.set(...car.q);
  animateCar(vis, { steer: car.steer, comps: car.wheels.map((w) => w.comp), spins: car.wheels.map((w) => w.spin), braking: car.brake > 0.1 && car.gear !== 0 }, dt);
  const slip = Math.max(...car.wheels.map((w) => (w.contact ? w.slip : 0)));
  updateCarAudio({ rpm: car.rpm, throttle: car.throttle, slip, speed: car.speed });
  // Beschleunigung für Kopfbewegung
  const acc = car.vel.map((v, i) => (v - prevVel[i]) / Math.max(dt, 1e-3)); prevVel = [...car.vel];
  const local = qRotate([-car.q[0], -car.q[1], -car.q[2], car.q[3]], acc);
  camShake.x += ((-local[0] * 0.006) - camShake.x) * Math.min(1, dt * 5);
  camShake.z += ((-local[2] * 0.006) - camShake.z) * Math.min(1, dt * 5);
  camShake.y *= 1 - Math.min(1, dt * 8);
}

// =====================================================================
// Pferd: Gangarten, Trägheit, Steigungen, Springen
// =====================================================================
function updateMyHorse(dt) {
  const h = me.horse, inp = input();
  const mult = world.speedMultiplier;
  const fwd = new V3(Math.sin(h.yaw), 0, Math.cos(h.yaw));
  const n = terrain.normal(h.pos.x, h.pos.z);
  const uphill = -V3.Dot(n, fwd); // >0 bergauf
  let target = 0;
  if (inp.throttle > 0.05) target = (inp.boost ? 15 : 8.5 * inp.throttle) * mult; // Joystick: halb gedrückt = Trab
  else if (inp.brake) target = h.speed > 0.5 ? 0 : -1.3;
  else if (h.speed > 1.8) target = 1.8; // ohne Gas in den Schritt zurückfallen
  target *= Math.max(0, 1 - Math.max(0, uphill) * 1.4);
  if (uphill > 0.7 && target > 0) target = 0;  // zu steil
  const acc = target > h.speed ? 3.2 : 5.5;
  h.speed += Math.max(-acc * dt, Math.min(acc * dt, target - h.speed));
  if (frozen) h.speed = 0;
  const turn = 1.9 / (1 + Math.abs(h.speed) / 6);
  h.yaw += inp.steer * turn * dt;

  const nx = h.pos.x + fwd.x * h.speed * dt, nz = h.pos.z + fwd.z * h.speed * dt;
  const hit = terrain.collide(nx, nz, 0.7);
  if (height(nx, nz) < -1.3 || hit) {
    if (hit) { h.pos.x += hit.nx * hit.depth; h.pos.z += hit.nz * hit.depth; }
    h.speed *= 0.3;
  } else { h.pos.x = nx; h.pos.z = nz; }
  const lim = WORLD.size / 2 - 20;
  h.pos.x = Math.max(-lim, Math.min(lim, h.pos.x)); h.pos.z = Math.max(-lim, Math.min(lim, h.pos.z));

  // Vertikal mit Sprung
  const g = height(h.pos.x, h.pos.z);
  if (inp.jump && h.grounded && h.speed > 2) { h.vy = 4.6; h.grounded = false; }
  h.vy -= 9.81 * dt; h.pos.y += h.vy * dt;
  if (h.pos.y <= g) { if (!h.grounded && h.vy < -3) hoof(1.5); h.pos.y = g; h.vy = 0; h.grounded = true; }
  else if (h.pos.y - g > 0.3) h.grounded = false;
  if (h.grounded && h.pos.y < g + 0.3) h.pos.y += (g - h.pos.y) * Math.min(1, dt * 20);
  // Neigung aus Vorder-/Hinterhufen
  const front = height(h.pos.x + fwd.x, h.pos.z + fwd.z), back = height(h.pos.x - fwd.x, h.pos.z - fwd.z);
  const targetPitch = h.grounded ? -Math.atan2(front - back, 2) : -h.vy * 0.04;
  h.pitch += (targetPitch - h.pitch) * Math.min(1, dt * 6);

  const vis = me.vis;
  vis.root.position.copyFrom(h.pos);
  B.Quaternion.RotationYawPitchRollToRef(h.yaw, h.pitch, 0, vis.root.rotationQuaternion);
  const bob = animateHorse(vis, h.speed, dt, !h.grounded);
  // Hufschläge passend zur Gangart
  const s = Math.abs(h.speed);
  if (h.grounded && s > 0.5) {
    const period = 1 / (0.9 + Math.min(s, 16) * 0.16) / (s < 3 ? 4 : s < 6.5 ? 2 : 3);
    if (performance.now() / 1000 - h.lastStep > period) { h.lastStep = performance.now() / 1000; hoof(0.4 + Math.min(1, s / 10)); }
  }
  updateHorseAudio(s);
  camShake.y = bob * 0.6;
}

// =====================================================================
// Andere Spieler
// =====================================================================
function updateRemotes(dt) {
  const k = 1 - Math.exp(-dt * 10);
  for (const r of remotes.values()) {
    V3.LerpToRef(r.pos, r.target, k, r.pos);
    B.Quaternion.SlerpToRef(r.q, r.targetQ, k, r.q);
    const vis = r.vis;
    const dist = V3.Distance(r.pos, camera.position);
    vis.root.setEnabled(dist < 700);
    vis.root.position.copyFrom(r.pos);
    vis.root.rotationQuaternion.copyFrom(r.q);
    if (dist < 150) {
      if (vis.kind === 'car') animateCar(vis, { speed: r.speed }, dt);
      else animateHorse(vis, r.speed, dt);
    }
    const wp = r.pos.add(new V3(0, vis.kind === 'car' ? 1.6 : 3.2, 0));
    const sp = V3.Project(wp, B.Matrix.IdentityReadOnly, scene.getTransformMatrix(), camera.viewport.toGlobal(engine.getRenderWidth(), engine.getRenderHeight()));
    const vis2 = sp.z > 0 && sp.z < 1 && dist < 350;
    r.tag.style.display = vis2 ? '' : 'none';
    if (vis2) { const s = engine.getHardwareScalingLevel(); r.tag.style.left = sp.x * s + 'px'; r.tag.style.top = sp.y * s + 'px'; }
  }
}

// =====================================================================
// Kamera: nur Ich-Perspektive
// =====================================================================
function updateCamera(dt) {
  const vis = me.vis;
  if (performance.now() - lastLook > 1800) { const d = 1 - Math.min(1, dt * 1.5); lookYaw *= d; lookPitch *= d; }
  const wm = vis.root.computeWorldMatrix(true);
  const eye = vis.eye.add(new V3(camShake.x, camShake.y, camShake.z));
  camera.position.copyFrom(V3.TransformCoordinates(eye, wm));
  const base = vis.root.rotationQuaternion;
  // Im Auto: Horizont nur teilweise mitkippen (wirkt natürlicher)
  base.multiplyToRef(B.Quaternion.RotationYawPitchRoll(lookYaw, lookPitch + (me.mode === 'car' ? 0.06 : 0.12), 0), camera.rotationQuaternion);
  const speed = Math.abs(myPose().s);
  camera.fov = 0.98 + Math.min(0.12, speed * 0.0025);
  if (rain) rain.emitter.copyFrom(camera.position);
  terrain.grassField?.update(camera.position.x, camera.position.z);
}

// =====================================================================
// HUD, Chat, Ankündigungen
// =====================================================================
let fpsAvg = 60;
function updateHud(dt) {
  fpsAvg = engine.getFps();
  const s = myPose().s;
  $('speed').firstElementChild.textContent = Math.round(Math.abs(s) * 3.6);
  const hh = Math.floor(world.time), mm = Math.floor((world.time % 1) * 60);
  let line1;
  if (me.mode === 'car') {
    const g = me.car.gear === 0 ? 'R' : me.car.gear === 1 ? 'N' : String(me.car.gear - 1);
    line1 = `Gang ${g} · ${Math.round(me.car.rpm / 100) * 100} U/min${me.car.airborne ? ' · in der Luft!' : ''}`;
  } else line1 = `Pferd · ${gaitName(s)}`;
  $('info').textContent = `${line1}\n${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} · ${{ clear: 'Klar', fog: 'Nebel', rain: 'Regen' }[world.weather]} · ${playerInfo.size} Spieler · ${Math.round(fpsAvg)} FPS${frozen ? '\nEINGEFROREN' : ''}`;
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
  const dt = Math.min(0.1, engine.getDeltaTime() / 1000);
  updateSky();
  if (myId && me.vis) {
    if (me.mode === 'car') updateMyCar(dt); else updateMyHorse(dt);
    updateCamera(dt); updateRemotes(dt); updateHud(dt);
  } else {
    const t = performance.now() / 25000;
    camera.position.set(Math.sin(t) * 260, 70, Math.cos(t) * 260);
    camera.setTarget(new V3(0, 15, 0));
  }
  scene.render();
});
addEventListener('resize', () => engine.resize());
window.__game = { scene, me, remotes, world: () => world, camera, terrain };
