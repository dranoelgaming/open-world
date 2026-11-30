// Fahrzeug- und Tiermodelle: echtes Auto (glTF "Car Concept", Khronos, CC-BY 4.0) und prozedurales Pferd.
import { CAR_SPEC } from '/shared/vehicle.js';

const B = window.BABYLON;
const V3 = B.Vector3;

// Schwerpunkt im Modellraum (Babylon-Koordinaten, vorne = +z)
export const CAR_COM = new V3(0, 0.42, 0.086);
const WHEEL_NODES = ['WheelFrontL', 'WheelFrontR', 'WheelRearL', 'WheelRearR'];
const STATIC_COMP = CAR_SPEC.mass * 9.81 / 4 / CAR_SPEC.spring;
const HIDE_REMOTE = /^(Interior(?!Seats)|Engine|Axles|BodyUnderside|.*Brake|License)/;

let container = null;
let carLayout = null; // Radpositionen + Augpunkt, aus dem Modell gemessen

export async function loadCarModel(scene, onProgress) {
  container = await B.SceneLoader.LoadAssetContainerAsync('/ext/', 'car.glb', scene, (e) => e.lengthComputable && onProgress?.(e.loaded / e.total));
  // Teure Glas-Brechung (eigener Render-Durchgang) durch einfache Transparenz ersetzen
  for (const m of container.materials) {
    if (m.subSurface?.isRefractionEnabled) {
      m.subSurface.isRefractionEnabled = false;
      m.alpha = 0.22; m.transparencyMode = B.PBRMaterial.PBRMATERIAL_ALPHABLEND; m.roughness = 0.03;
    }
  }
  return container;
}

/** Misst Radpositionen relativ zum Schwerpunkt (für die Physik). */
export function carWheelAnchors() {
  return carLayout?.wheels.map((w) => [w.x, w.y + CAR_SPEC.restLength - STATIC_COMP, w.z])
    ?? [[-0.98, -0.04, 1.4], [0.98, -0.04, 1.4], [-0.98, -0.04, -1.4], [0.98, -0.04, -1.4]].map(([x, y, z]) => [x, y + CAR_SPEC.restLength - STATIC_COMP, z]);
}

function smallestAxis(meshes) {
  // Hauptachsen-Analyse der Lenkrad-Vertices -> Normale der Lenkradebene = Lenksäule
  const pts = [];
  for (const m of meshes) {
    const p = m.getVerticesData(B.VertexBuffer.PositionKind); if (!p) continue;
    const wm = m.computeWorldMatrix(true);
    for (let i = 0; i < p.length; i += 9) pts.push(V3.TransformCoordinates(new V3(p[i], p[i + 1], p[i + 2]), wm));
  }
  const c = pts.reduce((a, p) => a.addInPlace(p), V3.Zero()).scale(1 / pts.length);
  const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const p of pts) { const d = p.subtract(c).asArray(); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i][j] += d[i] * d[j]; }
  const tr = C[0][0] + C[1][1] + C[2][2];
  let v = [0.3, 0.4, 0.8];
  for (let k = 0; k < 60; k++) { // Potenzmethode auf (tr*I - C) -> kleinster Eigenvektor von C
    const nv = [0, 1, 2].map((i) => tr * v[i] - C[i][0] * v[0] - C[i][1] * v[1] - C[i][2] * v[2]);
    const l = Math.hypot(...nv); v = nv.map((x) => x / l);
  }
  return { axis: new V3(...v), center: c };
}

/** Erzeugt ein Auto. full=false blendet Innenraum/Unterboden aus (für andere Spieler). */
export function createCar(scene, color, full) {
  const root = new B.TransformNode('car', scene);
  root.rotationQuaternion = new B.Quaternion();
  if (!container) return createFallbackCar(scene, root, color);
  const inst = container.instantiateModelsToScene((n) => n, true);
  const model = inst.rootNodes[0];
  model.parent = root; model.position = CAR_COM.scale(-1);
  root.computeWorldMatrix(true);
  const meshes = model.getChildMeshes(false);
  const paint = B.Color3.FromHexString(color).toLinearSpace();
  for (const m of meshes) {
    m.isPickable = false; m.receiveShadows = true;
    const mn = m.material?.name || '';
    if (/Paint 1/.test(mn)) { m.material.albedoColor = paint; if (m.material.albedoTexture) m.material.albedoTexture = null; }
    if (!full && HIDE_REMOTE.test(m.name)) m.setEnabled(false);
    if (full) m.renderingGroupId = 1; // eigenes Auto über der Welt zeichnen (kein Gras im Innenraum)
  }
  // Räder: Achsen im lokalen Raum des Elternknotens bestimmen (Modell ist gespiegelt importiert)
  const wheels = WHEEL_NODES.map((name, i) => {
    const node = model.getChildTransformNodes(false).find((n) => n.name === name);
    const parentInv = node.parent.computeWorldMatrix(true).clone().invert();
    const rootM = root.computeWorldMatrix(true);
    const toLocal = (v) => V3.TransformNormal(V3.TransformNormal(v, rootM), parentInv).normalize();
    const det = node.parent.computeWorldMatrix(true).determinant();
    return {
      node, front: i < 2, basePos: node.position.clone(),
      baseRot: (node.rotationQuaternion || B.Quaternion.FromEulerVector(node.rotation)).clone(),
      axle: toLocal(new V3(1, 0, 0)), steerAx: toLocal(new V3(0, 1, 0)), upLocal: toLocal(new V3(0, 1, 0)).scale(V3.TransformNormal(new V3(0, 1, 0), parentInv).length()),
      sign: det < 0 ? -1 : 1,
    };
  });
  if (!carLayout) {
    carLayout = { wheels: wheels.map((w) => { const p = V3.TransformCoordinates(V3.Zero(), w.node.computeWorldMatrix(true)); const l = V3.TransformCoordinates(p, root.computeWorldMatrix(true).clone().invert()); return l; }) };
  }
  // Lenkrad
  const swNode = model.getChildTransformNodes(false).find((n) => n.name === 'InteriorSteeringCylinder') || meshes.find((m) => m.name.startsWith('InteriorSteeringCylinder'));
  let steering = null;
  if (swNode) {
    const rimMeshes = meshes.filter((m) => /InteriorSteeringWheel0[1-4]/.test(m.name));
    const { axis } = smallestAxis(rimMeshes.length ? rimMeshes : [swNode]);
    const parentInv = swNode.parent.computeWorldMatrix(true).clone().invert();
    steering = { node: swNode, baseRot: (swNode.rotationQuaternion || B.Quaternion.FromEulerVector(swNode.rotation)).clone(), axis: V3.TransformNormal(axis, parentInv).normalize() };
  }
  const brakeMat = meshes.map((m) => m.material).find((m) => m && /Brakelight/.test(m.name));
  if (brakeMat) brakeMat.emissiveIntensity = 1;
  return { kind: 'car', root, model, meshes, wheels, steering, brakeMat, eye: new V3(0, 0.53, 0.26), spin: [0, 0, 0, 0] };
}

function createFallbackCar(scene, root, color) {
  const body = B.MeshBuilder.CreateBox('fallbackCar', { width: 1.9, height: 0.9, depth: 4.4 }, scene);
  const m = new B.PBRMaterial('fallbackPaint', scene); m.albedoColor = B.Color3.FromHexString(color).toLinearSpace(); m.metallic = 0.6; m.roughness = 0.3;
  body.material = m; body.parent = root; body.position.y = 0.1;
  return { kind: 'car', root, model: body, meshes: [body], wheels: [], steering: null, eye: new V3(0, 0.9, 0.3), spin: [0, 0, 0, 0] };
}

/** Räder (Federweg, Lenkeinschlag, Drehung), Lenkrad und Bremslicht aktualisieren. */
export function animateCar(vis, { steer = 0, comps, spins, speed = 0, braking = false }, dt) {
  vis.wheels.forEach((w, i) => {
    const spin = spins ? spins[i] : (vis.spin[i] += (speed / CAR_SPEC.wheelRadius) * dt);
    const off = comps ? Math.max(-0.12, Math.min(0.12, comps[i] - STATIC_COMP)) : 0;
    w.node.position.copyFrom(w.basePos.add(w.upLocal.scale(off)));
    const qSteer = B.Quaternion.RotationAxis(w.steerAx, w.front ? steer * w.sign : 0);
    const qSpin = B.Quaternion.RotationAxis(w.axle, spin * w.sign);
    w.node.rotationQuaternion = qSteer.multiply(qSpin).multiply(w.baseRot);
  });
  if (vis.steering) vis.steering.node.rotationQuaternion = B.Quaternion.RotationAxis(vis.steering.axis, -steer * 2.6).multiply(vis.steering.baseRot);
  if (vis.brakeMat) vis.brakeMat.emissiveIntensity = braking ? 4 : 1;
}

// =====================================================================
// Pferd mit Reiter (prozedural, mit Gelenken)
// =====================================================================
const matCache = {};
function pbr(scene, key, hex, rough = 0.7, sheen = false) {
  if (matCache[key]) return matCache[key];
  const m = new B.PBRMaterial(key, scene);
  m.albedoColor = B.Color3.FromHexString(hex).toLinearSpace(); m.metallic = 0; m.roughness = rough;
  if (sheen) { m.sheen.isEnabled = true; m.sheen.intensity = 0.35; m.sheen.color = new B.Color3(0.9, 0.8, 0.7); }
  return (matCache[key] = m);
}
const lathe = (scene, name, prof, mat, parent, tess = 18) => {
  const m = B.MeshBuilder.CreateLathe(name, { shape: prof.map(([r, y]) => new V3(r, y, 0)), tessellation: tess, cap: B.Mesh.CAP_ALL }, scene);
  m.material = mat; m.parent = parent; return m;
};
const tube = (scene, name, pts, r0, r1, mat, parent) => {
  const path = pts.map((p) => new V3(...p));
  const m = B.MeshBuilder.CreateTube(name, { path, radiusFunction: (i) => r0 + (r1 - r0) * (i / (path.length - 1)), tessellation: 14, cap: B.Mesh.CAP_ALL }, scene);
  m.material = mat; m.parent = parent; return m;
};

export function createHorse(scene, color, full) {
  const root = new B.TransformNode('horse', scene);
  root.rotationQuaternion = new B.Quaternion();
  const coat = pbr(scene, 'horseCoat', '#5a3720', 0.62, true);
  const dark = pbr(scene, 'horseDark', '#17100b', 0.85);
  const hoof = pbr(scene, 'hoof', '#2a2520', 0.6);
  const leather = pbr(scene, 'leather', '#3d2414', 0.5);
  const blanket = pbr(scene, 'blanket' + color, color, 0.9);
  const shirt = pbr(scene, 'shirt' + color, color, 0.85);
  const skin = pbr(scene, 'skin', '#c99a78', 0.65);
  const pants = pbr(scene, 'pants', '#2b3440', 0.9);
  const parts = [];
  const body = new B.TransformNode('hbody', scene); body.parent = root; body.position.y = 1.3;

  // Rumpf (gedrehtes Profil), etwas schmaler als hoch
  const torso = lathe(scene, 'torso', [[0, -1.05], [0.24, -1.0], [0.4, -0.78], [0.47, -0.35], [0.46, 0.25], [0.43, 0.7], [0.32, 0.98], [0, 1.08]], coat, body);
  torso.rotation.x = Math.PI / 2; torso.scaling.x = 0.82; parts.push(torso);
  // Hals + Kopf
  const neckPts = [[0, 0.2, 0.78], [0, 0.55, 1.02], [0, 0.85, 1.18], [0, 1.05, 1.3]];
  const neck = tube(scene, 'neck', neckPts, 0.3, 0.14, coat, body); neck.scaling.x = 0.68; parts.push(neck);
  const head = new B.TransformNode('head', scene); head.parent = body; head.position.set(0, 1.08, 1.33);
  const skull = lathe(scene, 'skull', [[0, -0.36], [0.08, -0.34], [0.1, -0.2], [0.13, 0.05], [0.14, 0.18], [0.1, 0.27], [0, 0.29]], coat, head);
  skull.rotation.x = -Math.PI / 2 - 0.95; skull.position.z = 0.16; skull.position.y = -0.1; skull.scaling.x = 0.8; parts.push(skull);
  for (const s of [-1, 1]) {
    const ear = B.MeshBuilder.CreateCylinder('ear', { height: 0.16, diameterTop: 0, diameterBottom: 0.07, tessellation: 6 }, scene);
    ear.material = coat; ear.parent = head; ear.position.set(s * 0.06, 0.15, 0.02); ear.rotation.z = -s * 0.2; parts.push(ear);
    const eye = B.MeshBuilder.CreateSphere('eye', { diameter: 0.045, segments: 6 }, scene);
    eye.material = dark; eye.parent = head; eye.position.set(s * 0.07, -0.02, 0.16); parts.push(eye);
  }
  // Mähne + Schweif
  const mane = tube(scene, 'mane', neckPts.map(([x, y, z]) => [x, y + 0.2, z - 0.1]), 0.06, 0.04, dark, body); mane.scaling.x = 0.45; parts.push(mane);
  const tailRoot = new B.TransformNode('tailRoot', scene); tailRoot.parent = body; tailRoot.position.set(0, 0.25, -1.05);
  parts.push(tube(scene, 'tail', [[0, 0, 0], [0, -0.15, -0.12], [0, -0.5, -0.18], [0, -0.85, -0.15]], 0.07, 0.03, dark, tailRoot));

  // Beine mit Knie/Sprunggelenk
  const legs = [];
  for (const [x, z, front, ph] of [[-0.2, 0.72, true, 0], [0.2, 0.72, true, 0.5], [-0.2, -0.78, false, 0.25], [0.2, -0.78, false, 0.75]]) {
    const hip = new B.TransformNode('hip', scene); hip.parent = body; hip.position.set(x, -0.1, z);
    parts.push(tube(scene, 'upper', [[0, 0.05, 0], [0, -0.28, front ? 0.02 : -0.05], [0, -0.55, 0]], front ? 0.13 : 0.16, 0.07, coat, hip));
    const knee = new B.TransformNode('knee', scene); knee.parent = hip; knee.position.y = -0.55;
    parts.push(tube(scene, 'lower', [[0, 0, 0], [0, -0.55, 0]], 0.055, 0.05, coat, knee));
    const h = B.MeshBuilder.CreateCylinder('hoof', { height: 0.1, diameterTop: 0.1, diameterBottom: 0.13, tessellation: 10 }, scene);
    h.material = hoof; h.parent = knee; h.position.y = -0.6; parts.push(h);
    legs.push({ hip, knee, front, ph });
  }

  // Sattel, Decke, Zügel
  const saddle = lathe(scene, 'saddle', [[0, -0.32], [0.22, -0.3], [0.26, 0], [0.22, 0.3], [0, 0.33]], leather, body, 12);
  saddle.rotation.x = Math.PI / 2; saddle.scaling.set(1.25, 1, 0.35); saddle.position.set(0, 0.47, 0.05); parts.push(saddle);
  const cloth = B.MeshBuilder.CreateBox('blanket', { width: 0.98, height: 0.03, depth: 0.75 }, scene);
  cloth.material = blanket; cloth.parent = body; cloth.position.set(0, 0.43, 0.02); parts.push(cloth);

  // Reiter
  const rider = new B.TransformNode('rider', scene); rider.parent = body; rider.position.set(0, 0.55, -0.02);
  const riderParts = [];
  const rTorso = lathe(scene, 'rTorso', [[0, 0], [0.17, 0.02], [0.19, 0.3], [0.21, 0.5], [0.12, 0.62], [0, 0.64]], shirt, rider, 12);
  rTorso.scaling.z = 0.7; riderParts.push(rTorso);
  const rHead = B.MeshBuilder.CreateSphere('rHead', { diameter: 0.24, segments: 12 }, scene);
  rHead.material = skin; rHead.parent = rider; rHead.position.y = 0.8; riderParts.push(rHead);
  for (const s of [-1, 1]) {
    riderParts.push(tube(scene, 'thigh', [[s * 0.12, 0.05, 0], [s * 0.3, -0.05, 0.3], [s * 0.34, -0.5, 0.25]], 0.08, 0.06, pants, rider));
    riderParts.push(tube(scene, 'arm', [[s * 0.2, 0.55, 0], [s * 0.24, 0.3, 0.12], [s * 0.12, 0.2, 0.42]], 0.05, 0.04, shirt, rider));
    const hand = B.MeshBuilder.CreateSphere('hand', { diameter: 0.08, segments: 6 }, scene);
    hand.material = skin; hand.parent = rider; hand.position.set(s * 0.12, 0.2, 0.45); riderParts.push(hand);
  }
  const reins = tube(scene, 'reins', [[0, 0.75, 0.43], [0, 0.65, 0.85], [0, 0.85, 1.15], [0, 0.95, 1.45]], 0.012, 0.012, leather, body); parts.push(reins);
  parts.push(...riderParts);
  for (const p of parts) { p.isPickable = false; p.receiveShadows = true; }
  return {
    kind: 'horse', root, body, head, legs, tailRoot, meshes: parts,
    hideFirstPerson: [rHead, rTorso],
    eye: new V3(0, 1.3 + 0.55 + 0.8, 0.04), gait: 0,
  };
}

export const GAITS = [
  { name: 'Stehen', speed: 0 }, { name: 'Schritt', speed: 1.8 }, { name: 'Trab', speed: 4.2 },
  { name: 'Galopp', speed: 8.5 }, { name: 'Renngalopp', speed: 15 },
];
export function gaitName(speed) {
  const s = Math.abs(speed);
  if (s < 0.3) return 'Stehen'; if (s < 3) return speed < 0 ? 'Rückwärts' : 'Schritt';
  if (s < 6.5) return 'Trab'; if (s < 11) return 'Galopp'; return 'Renngalopp';
}

/** Beinbewegung je nach Gangart. Liefert die Kopf-Wippbewegung für die Kamera. */
export function animateHorse(vis, speed, dt, airborne = false) {
  const s = Math.abs(speed);
  const freq = s < 0.2 ? 0 : 0.9 + Math.min(s, 16) * 0.16;
  vis.gait += dt * freq * Math.PI * 2;
  const amp = Math.min(0.65, s * 0.09);
  const trot = s >= 3 && s < 6.5;
  for (const l of vis.legs) {
    // Trab: diagonale Beinpaare, Galopp: versetzte Phasen
    const ph = trot ? (l.front === (l.hip.position.x < 0) ? 0 : 0.5) : l.ph;
    const a = vis.gait + ph * Math.PI * 2;
    const swing = airborne ? (l.front ? -0.6 : 0.5) : Math.sin(a) * amp;
    l.hip.rotation.x = swing;
    l.knee.rotation.x = airborne ? (l.front ? 1.1 : -0.4) : Math.max(0, Math.cos(a)) * amp * (l.front ? 1.6 : -1.2);
  }
  const bob = Math.abs(Math.sin(vis.gait)) * Math.min(0.09, s * 0.008);
  vis.body.position.y = 1.3 + bob;
  vis.head.rotation.x = Math.sin(vis.gait * 2) * Math.min(0.12, s * 0.012);
  vis.tailRoot.rotation.x = -0.2 - Math.min(0.6, s * 0.04); vis.tailRoot.rotation.y = Math.sin(vis.gait * 0.5) * 0.1;
  return bob;
}
