// Spaß-Effekte für die Admin-Werkzeuge (Fahrrad- und Skate-Simulator):
// Rakete mit Feuerstrahl, Regenbogen-Spur, Konfetti, Touch-Knöpfe zum Fliegen.
const B = window.BABYLON;
const V3 = B.Vector3, C4 = B.Color4;

let dotTex = null;
function dot(scene) {
  if (dotTex) return dotTex;
  dotTex = new B.DynamicTexture('fxDot', { width: 64, height: 64 }, scene, false);
  const c = dotTex.getContext();
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,0.8)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g; c.fillRect(0, 0, 64, 64); dotTex.update(); dotTex.hasAlpha = true;
  return dotTex;
}

/** Rakete (Mesh + Feuerstrahl). parent: Knoten, an dem sie hängt. pos/dir in Knoten-Koordinaten. */
export function createRocket(scene, parent, pos, scale = 1) {
  const root = new B.TransformNode('rocket', scene);
  root.parent = parent; root.position.copyFrom(pos); root.scaling.setAll(scale);
  const body = B.MeshBuilder.CreateCylinder('rocketBody', { height: 0.7, diameter: 0.18, tessellation: 16 }, scene);
  body.rotation.x = Math.PI / 2; body.parent = root;
  const nose = B.MeshBuilder.CreateCylinder('rocketNose', { height: 0.22, diameterTop: 0, diameterBottom: 0.18, tessellation: 16 }, scene);
  nose.rotation.x = Math.PI / 2; nose.position.z = 0.46; nose.parent = root;
  const m = new B.PBRMaterial('rocketM', scene); m.albedoColor = new B.Color3(0.85, 0.1, 0.1); m.metallic = 0.6; m.roughness = 0.3;
  const w = new B.PBRMaterial('rocketW', scene); w.albedoColor = new B.Color3(0.95, 0.95, 0.95); w.metallic = 0.8; w.roughness = 0.25;
  body.material = w; nose.material = m;
  for (let k = 0; k < 3; k++) {
    const fin = B.MeshBuilder.CreateBox('fin', { width: 0.02, height: 0.16, depth: 0.2 }, scene);
    fin.material = m; fin.parent = root;
    const a = (k / 3) * Math.PI * 2;
    fin.position.set(Math.cos(a) * 0.12, Math.sin(a) * 0.12, -0.28); fin.rotation.z = a + Math.PI / 2;
  }
  const emitter = new B.TransformNode('rocketExhaust', scene); emitter.parent = root; emitter.position.z = -0.4;
  const ps = new B.ParticleSystem('flame', 600, scene);
  ps.particleTexture = dot(scene);
  ps.emitter = emitter;
  ps.minEmitBox = new V3(-0.03, -0.03, 0); ps.maxEmitBox = new V3(0.03, 0.03, 0);
  ps.color1 = new C4(1, 0.85, 0.3, 1); ps.color2 = new C4(1, 0.35, 0.05, 1); ps.colorDead = new C4(0.3, 0.3, 0.3, 0);
  ps.minSize = 0.12 * scale; ps.maxSize = 0.35 * scale; ps.minLifeTime = 0.08; ps.maxLifeTime = 0.3;
  ps.emitRate = 0; ps.blendMode = B.ParticleSystem.BLENDMODE_ADD;
  ps.minEmitPower = 4; ps.maxEmitPower = 8; ps.updateSpeed = 0.016;
  ps.isLocal = false;
  ps.start();
  root.setEnabled(false);
  return {
    root,
    set on(v) { root.setEnabled(v); if (!v) ps.emitRate = 0; },
    /** Schub 0..1: Flammenstärke */
    thrust(t) {
      ps.emitRate = t > 0 ? 120 + 500 * t : 0;
      // Richtung: nach hinten aus der Düse
      const back = V3.TransformNormal(new V3(0, 0, -1), emitter.getWorldMatrix()).normalize();
      ps.direction1 = back.add(new V3(0.15, 0.15, 0.15)); ps.direction2 = back.add(new V3(-0.15, -0.15, -0.15));
    },
  };
}

/** Regenbogen-Spur hinter einem Knoten: sechs farbige Streifen nebeneinander. */
export function createRainbow(scene, node, width = 0.5) {
  const cols = ['#ff004c', '#ff8a00', '#ffe600', '#2bd94a', '#1fa8ff', '#7a3cff'];
  const step = width / cols.length;
  let parts = null;
  const mats = cols.map((col, i) => {
    const m = new B.StandardMaterial('rainbow' + i, scene);
    m.emissiveColor = B.Color3.FromHexString(col); m.diffuseColor = B.Color3.Black(); m.disableLighting = true; m.alpha = 0.9;
    return m;
  });
  return {
    set on(v) {
      if (v && !parts) {
        parts = cols.map((_, i) => {
          const n = new B.TransformNode('rainbowN' + i, scene); n.parent = node; n.position.x = (i - (cols.length - 1) / 2) * step;
          const t = new B.TrailMesh('rainbow' + i, n, scene, step * 1.1, 70, true); t.material = mats[i];
          return { n, t };
        });
      }
      if (!v && parts) { for (const p of parts) { p.t.dispose(); p.n.dispose(); } parts = null; }
    },
    get on() { return !!parts; },
  };
}

/** Konfetti-Explosion an einer Stelle. */
export function confetti(scene, pos, amount = 400) {
  const ps = new B.ParticleSystem('confetti', amount, scene);
  ps.particleTexture = dot(scene);
  ps.emitter = pos.clone();
  ps.minEmitBox = new V3(-0.3, 0, -0.3); ps.maxEmitBox = new V3(0.3, 0.3, 0.3);
  ps.color1 = new C4(1, 0.2, 0.5, 1); ps.color2 = new C4(0.2, 0.8, 1, 1); ps.colorDead = new C4(1, 0.9, 0.2, 0.2);
  ps.minSize = 0.08; ps.maxSize = 0.2; ps.minLifeTime = 1.2; ps.maxLifeTime = 2.6;
  ps.direction1 = new V3(-1.2, 3, -1.2); ps.direction2 = new V3(1.2, 4.5, 1.2);
  ps.minEmitPower = 2; ps.maxEmitPower = 5; ps.gravity = new V3(0, -6, 0);
  ps.minAngularSpeed = -6; ps.maxAngularSpeed = 6;
  ps.manualEmitCount = amount; ps.targetStopDuration = 0.2; ps.disposeOnStop = true;
  ps.start();
}

/** Zusätzliche Touch-Knöpfe (zum Fliegen), nur sichtbar, solange show() true ist. */
export function holdButtons(defs) {
  const wrap = document.createElement('div');
  wrap.style.cssText = 'position:fixed;right:14px;top:42%;display:none;flex-direction:column;gap:10px;z-index:11';
  const state = {};
  for (const d of defs) {
    const b = document.createElement('button');
    b.textContent = d.label;
    b.style.cssText = 'width:60px;height:60px;border-radius:50%;border:2px solid rgba(255,230,120,.7);background:rgba(255,200,40,.35);color:#fff;font-size:24px;font-weight:900;touch-action:none';
    const on = (e) => { e.preventDefault(); state[d.key] = true; };
    const off = (e) => { e.preventDefault(); state[d.key] = false; };
    b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('pointerleave', off);
    wrap.append(b);
  }
  document.body.append(wrap);
  return { state, show(v) { wrap.style.display = v ? 'flex' : 'none'; if (!v) for (const k in state) state[k] = false; } };
}

/** Feuerwerk: mehrere bunte Explosionen hoch über einer Stelle. */
export function fireworks(scene, pos, bursts = 7) {
  for (let k = 0; k < bursts; k++) {
    setTimeout(() => {
      const p = pos.add(new V3((Math.random() - 0.5) * 24, 14 + Math.random() * 12, (Math.random() - 0.5) * 24));
      const ps = new B.ParticleSystem('fw', 500, scene);
      ps.particleTexture = dot(scene); ps.emitter = p;
      ps.minEmitBox = ps.maxEmitBox = V3.Zero();
      const hue = Math.random();
      const col = (h) => { const c = B.Color3.FromHSV(((h % 1) + 1) % 1 * 360, 0.8, 1); return new C4(c.r, c.g, c.b, 1); };
      ps.color1 = col(hue); ps.color2 = col(hue + 0.12); ps.colorDead = new C4(0.3, 0.2, 0.1, 0);
      ps.minSize = 0.25; ps.maxSize = 0.5; ps.minLifeTime = 0.9; ps.maxLifeTime = 1.6;
      ps.createSphereEmitter(0.2, 1);
      ps.minEmitPower = 9; ps.maxEmitPower = 13; ps.gravity = new V3(0, -5, 0);
      ps.blendMode = B.ParticleSystem.BLENDMODE_ADD; ps.updateSpeed = 1 / 60;
      ps.manualEmitCount = 450; ps.targetStopDuration = 0.15; ps.disposeOnStop = true;
      ps.start();
    }, k * 380);
  }
}
