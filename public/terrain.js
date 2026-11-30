// Gelände mit echten PBR-Texturen (Poly Haven, CC0), Bäume, Felsen, Gras, Wasser.
import { WORLD, heightAt, generateTrees, fbm } from '/shared/world.js';

const B = window.BABYLON;
const V3 = B.Vector3;
const tex = (name, file) => `/ext/ph/${name}/${name}_${file}_1k.jpg`;
export const TEXTURES = {
  grass: tex('sparse_grass', 'diff'), grass2: tex('leafy_grass', 'diff'), grassN: tex('sparse_grass', 'nor_gl'),
  rock: tex('rocky_terrain_02', 'diff'), snow: tex('snow_02', 'diff'), sand: tex('coast_sand_01', 'diff'),
  bark: tex('pine_bark', 'diff'), barkN: tex('pine_bark', 'nor_gl'), stone: tex('rocky_terrain_02', 'diff'),
};

const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Anteile [Gras, Fels, Schnee, Sand] an einer Stelle (auch für Reifenhaftung). */
export function terrainWeights(h, ny, x, z) {
  const snow = smoothstep(122, 140, h + fbm(x / 60, z / 60, 2) * 24) * (1 - smoothstep(0.55, 0.75, 1 - ny));
  const rock = Math.max(smoothstep(0.14, 0.3, 1 - ny), smoothstep(150, 180, h) * 0.7);
  const sand = 1 - smoothstep(0.8, 3.2, h);
  const wSnow = snow, wRock = rock * (1 - snow), wSand = sand * (1 - snow) * (1 - rock);
  return [(1 - snow) * (1 - rock) * (1 - sand), wRock, wSnow, wSand];
}

export function createTerrain(scene, quality) {
  // ---------- Boden ----------
  const ground = B.MeshBuilder.CreateGround('ground', { width: WORLD.size, height: WORLD.size, subdivisions: WORLD.subdivisions, updatable: true }, scene);
  const pos = ground.getVerticesData(B.VertexBuffer.PositionKind);
  for (let i = 0; i < pos.length; i += 3) pos[i + 1] = heightAt(pos[i], pos[i + 2]);
  ground.updateVerticesData(B.VertexBuffer.PositionKind, pos);
  const normals = [];
  B.VertexData.ComputeNormals(pos, ground.getIndices(), normals);
  ground.updateVerticesData(B.VertexBuffer.NormalKind, normals);
  ground.updateCoordinateHeights();
  ground.isPickable = false; ground.receiveShadows = true;

  const height = (x, z) => ground.getHeightAtCoordinates(x, z);
  const normal = (x, z) => {
    const e = 1.2;
    return new V3(height(x - e, z) - height(x + e, z), 2 * e, height(x, z - e) - height(x, z + e)).normalize();
  };

  // Splatmap: pro Rasterpunkt die Anteile der vier Bodenarten
  const N = WORLD.subdivisions + 1, step = WORLD.size / WORLD.subdivisions, half = WORLD.size / 2;
  const splat = new Uint8Array(N * N * 4);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = -half + i * step, z = -half + j * step;
    const h = height(x, z), n = normal(x, z);
    const w = terrainWeights(h, n.y, x, z);
    splat.set(w.map((v) => Math.round(v * 255)), (j * N + i) * 4);
  }
  const splatTex = new B.RawTexture(splat, N, N, B.Engine.TEXTUREFORMAT_RGBA, scene, false, false, B.Texture.BILINEAR_SAMPLINGMODE);
  splatTex.wrapU = splatTex.wrapV = B.Texture.CLAMP_ADDRESSMODE;

  const t = (url) => { const x = new B.Texture(url, scene); x.wrapU = x.wrapV = B.Texture.WRAP_ADDRESSMODE; x.anisotropicFilteringLevel = 8; return x; };
  const mat = new B.PBRCustomMaterial('terrainMat', scene);
  mat.metallic = 0; mat.roughness = 0.92; mat.environmentIntensity = 0.5;
  mat.bumpTexture = t(TEXTURES.grassN); mat.bumpTexture.uScale = mat.bumpTexture.vScale = WORLD.size / 3.1; mat.bumpTexture.level = 0.7;
  mat.AddUniform('splatMap', 'sampler2D', splatTex);
  mat.AddUniform('grassTex', 'sampler2D', t(TEXTURES.grass));
  mat.AddUniform('grass2Tex', 'sampler2D', t(TEXTURES.grass2));
  mat.AddUniform('rockTex', 'sampler2D', t(TEXTURES.rock));
  mat.AddUniform('snowTex', 'sampler2D', t(TEXTURES.snow));
  mat.AddUniform('sandTex', 'sampler2D', t(TEXTURES.sand));
  mat.AddUniform('terrainSize', 'float', WORLD.size);
  mat.AddUniform('splatN', 'float', N);
  mat.Fragment_Custom_Albedo(`
    vec2 wp = vPositionW.xz;
    vec2 suv = ((wp + terrainSize * 0.5) / terrainSize * (splatN - 1.0) + 0.5) / splatN;
    vec4 w = texture2D(splatMap, suv);
    float var1 = texture2D(grassTex, wp / 211.0).g;
    // leichte Unruhe in den Übergängen
    float jitter = texture2D(rockTex, wp / 37.0).r - 0.5;
    w.g = clamp(w.g + jitter * 0.35 * step(0.05, w.g), 0.0, 1.0);
    w /= max(w.r + w.g + w.b + w.a, 1e-3);
    vec3 grassA = mix(texture2D(grassTex, wp / 3.1).rgb, texture2D(grassTex, wp / 17.3).rgb, 0.45);
    vec3 grassB = texture2D(grass2Tex, wp / 3.7).rgb * vec3(0.92, 1.05, 0.85);
    float gm = smoothstep(0.35, 0.65, texture2D(rockTex, wp / 140.0).g);
    vec3 grassC = mix(grassA, grassB, gm * 0.6) * vec3(0.78, 1.0, 0.62);
    vec3 rockC = mix(texture2D(rockTex, wp / 5.7).rgb, texture2D(rockTex, wp / 29.0).rgb, 0.5);
    vec3 snowC = texture2D(snowTex, wp / 4.3).rgb;
    vec3 sandC = texture2D(sandTex, wp / 3.7).rgb;
    vec3 col = grassC * w.r + rockC * w.g + snowC * w.b + sandC * w.a;
    col *= 0.82 + 0.36 * var1;
    surfaceAlbedo = pow(col, vec3(2.2));
  `);
  ground.material = mat;
  ground.freezeWorldMatrix();

  // ---------- Wasser ----------
  const water = B.MeshBuilder.CreateGround('water', { width: 9000, height: 9000 }, scene);
  water.position.y = WORLD.seaLevel;
  const wm = new B.PBRMaterial('waterMat', scene);
  wm.albedoColor = new B.Color3(0.006, 0.03, 0.04); wm.metallic = 0; wm.roughness = 0.04;
  wm.alpha = 0.9; wm.environmentIntensity = 1.3;
  wm.bumpTexture = waterNormal(scene); wm.bumpTexture.uScale = wm.bumpTexture.vScale = 900; wm.bumpTexture.level = 0.35;
  water.material = wm; water.isPickable = false;
  scene.onBeforeRenderObservable.add(() => { const s = performance.now() / 1000; wm.bumpTexture.uOffset = s * 0.004; wm.bumpTexture.vOffset = s * 0.003; });

  // ---------- Hindernisse (Bäume, Felsen) mit Raster für Kollisionen ----------
  const grid = new Map();
  const addObstacle = (o) => { const k = `${Math.floor(o.x / 20)},${Math.floor(o.z / 20)}`; (grid.get(k) || grid.set(k, []).get(k)).push(o); };
  /** Liefert Ausweich-Normale und Eindringtiefe, falls Kreis (x,z,r) ein Hindernis trifft. */
  function collide(x, z, r) {
    const cx = Math.floor(x / 20), cz = Math.floor(z / 20);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const o of grid.get(`${cx + i},${cz + j}`) || []) {
        const dx = x - o.x, dz = z - o.z, d = Math.hypot(dx, dz), min = r + o.r;
        if (d < min) return { nx: dx / (d || 1), nz: dz / (d || 1), depth: min - d };
      }
    }
    return null;
  }

  const treeCount = quality === 'low' ? 3500 : 7000;
  const trees = generateTrees(treeCount);
  const treeMeshes = buildTrees(scene, trees, height);
  for (const tr of trees) addObstacle({ x: tr.x, z: tr.z, r: 0.3 * tr.s });
  const rockMeshes = buildRocks(scene, height, normal, addObstacle);
  const grassField = quality === 'low' ? null : buildGrass(scene, height, normal);

  return { ground, water, height, normal, collide, casters: [...treeMeshes, ...rockMeshes], grassField };
}

// ---------- Prozedurale Wasser-Normalmap ----------
function waterNormal(scene) {
  const S = 256, dt = new B.DynamicTexture('waterN', S, scene, true), ctx = dt.getContext(), img = ctx.createImageData(S, S);
  const hgt = (x, y) => { const a = (x / S) * Math.PI * 2, b = (y / S) * Math.PI * 2; return fbm(Math.cos(a) * 2 + 9, Math.sin(a) * 2 + Math.cos(b) * 2 + Math.sin(b) * 1.3, 4); };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = hgt(x + 1, y) - hgt(x - 1, y), dy = hgt(x, y + 1) - hgt(x, y - 1);
    const n = new V3(-dx * 6, -dy * 6, 1).normalize(), i = (y * S + x) * 4;
    img.data[i] = (n.x * 0.5 + 0.5) * 255; img.data[i + 1] = (n.y * 0.5 + 0.5) * 255; img.data[i + 2] = (n.z * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0); dt.update(); dt.wrapU = dt.wrapV = B.Texture.WRAP_ADDRESSMODE;
  return dt;
}

// ---------- Fichten aus Zweig-Karten (wie in vielen Spielen) ----------
function branchTexture(scene) {
  const W = 256, H = 128, dt = new B.DynamicTexture('branch', { width: W, height: H }, scene, true);
  const c = dt.getContext(); c.clearRect(0, 0, W, H);
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  c.lineCap = 'round';
  // Hauptast
  c.strokeStyle = '#3b2a1c'; c.lineWidth = 4; c.beginPath(); c.moveTo(0, H / 2); c.lineTo(W - 6, H / 2); c.stroke();
  for (let k = 0; k < 2600; k++) {
    const x = rnd() * (W - 8);
    const env = 54 * Math.pow(1 - x / W, 0.55) * (0.45 + 0.55 * Math.sin(Math.PI * Math.min(1, x / (W * 0.18) + 0.2)));
    const side = rnd() < 0.5 ? -1 : 1;
    const y = H / 2 + side * rnd() * env;
    const len = 5 + rnd() * 7, ang = (side > 0 ? 0.9 : -0.9) + (rnd() - 0.5) * 0.9;
    const g = 50 + rnd() * 60, r = 18 + rnd() * 25, b = 18 + rnd() * 22;
    c.strokeStyle = `rgb(${r},${g},${b})`; c.lineWidth = 1.6;
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len); c.stroke();
  }
  dt.hasAlpha = true; dt.update();
  return dt;
}

function buildTrees(scene, trees, height) {
  // Stamm
  const trunk = B.MeshBuilder.CreateCylinder('trunk', { height: 13, diameterTop: 0.08, diameterBottom: 0.55, tessellation: 9 }, scene);
  trunk.position.y = 6.3; trunk.bakeCurrentTransformIntoVertices();
  const tm = new B.PBRMaterial('trunkMat', scene);
  tm.albedoTexture = new B.Texture(TEXTURES.bark, scene); tm.albedoTexture.uScale = 2; tm.albedoTexture.vScale = 6;
  tm.bumpTexture = new B.Texture(TEXTURES.barkN, scene); tm.bumpTexture.uScale = 2; tm.bumpTexture.vScale = 6;
  tm.metallic = 0; tm.roughness = 0.95;
  trunk.material = tm;

  // Zweige: Etagen aus schräg hängenden Karten
  const positions = [], normals = [], uvs = [], indices = [];
  const card = (y, ang, L, Wd, droop) => {
    const d = new V3(Math.cos(ang), -droop, Math.sin(ang)).normalize();
    const side = new V3(-Math.sin(ang), 0, Math.cos(ang)).scale(Wd / 2);
    const base = new V3(0, y, 0), tip = base.add(d.scale(L));
    const up = V3.Cross(d, side).normalize(); if (up.y < 0) up.scaleInPlace(-1);
    const nrm = up.add(new V3(d.x, 0, d.z).scale(0.6)).normalize();
    const v0 = positions.length / 3;
    for (const p of [base.subtract(side.scale(0.35)), base.add(side.scale(0.35)), tip.add(side), tip.subtract(side)]) positions.push(p.x, p.y, p.z);
    for (let i = 0; i < 4; i++) normals.push(nrm.x, nrm.y, nrm.z);
    uvs.push(0, 0.32, 0, 0.68, 1, 1, 1, 0);
    indices.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
  };
  const tiers = 11;
  for (let t = 0; t < tiers; t++) {
    const f = t / (tiers - 1), y = 2.4 + f * 10.2;
    const L = 3.3 * Math.pow(1 - f, 0.9) + 0.45, n = 7 - Math.round(f * 3);
    for (let k = 0; k < n; k++) card(y + (k % 2) * 0.25, (k / n) * Math.PI * 2 + t * 0.9, L, L * 0.9, 0.18 + 0.2 * (1 - f));
  }
  card(12.5, 0, 0.9, 0.7, -2.5); card(12.5, Math.PI / 2, 0.9, 0.7, -2.5);
  const foliage = new B.Mesh('foliage', scene);
  const vd = new B.VertexData(); Object.assign(vd, { positions, normals, uvs, indices }); vd.applyToMesh(foliage);
  const fm = new B.PBRMaterial('needleMat', scene);
  fm.albedoTexture = branchTexture(scene); fm.albedoTexture.hasAlpha = true;
  fm.transparencyMode = B.PBRMaterial.PBRMATERIAL_ALPHATEST; fm.alphaCutOff = 0.4; fm.useAlphaFromAlbedoTexture = true;
  fm.backFaceCulling = false; fm.twoSidedLighting = true; fm.metallic = 0; fm.roughness = 0.85;
  fm.albedoColor = new B.Color3(0.75, 0.85, 0.75);
  foliage.material = fm;

  const mats = new Float32Array(trees.length * 16);
  trees.forEach((t, i) => {
    const s = t.s * 0.95;
    B.Matrix.Compose(new V3(s, s * (0.85 + (i % 7) * 0.05), s), B.Quaternion.RotationYawPitchRoll(t.r, 0, 0), new V3(t.x, height(t.x, t.z) - 0.2, t.z)).copyToArray(mats, i * 16);
  });
  for (const m of [trunk, foliage]) { m.thinInstanceSetBuffer('matrix', mats, 16, true); m.isPickable = false; m.receiveShadows = true; m.alwaysSelectAsActiveMesh = true; }
  return [trunk, foliage];
}

// ---------- Felsen: verformte Kugeln mit Felstextur ----------
function buildRocks(scene, height, normal, addObstacle) {
  const mat = new B.PBRMaterial('rockMat', scene);
  mat.albedoTexture = new B.Texture(TEXTURES.stone, scene); mat.metallic = 0; mat.roughness = 0.9;
  const meshes = [];
  for (let v = 0; v < 3; v++) {
    const m = B.MeshBuilder.CreateIcoSphere('rock' + v, { radius: 1, subdivisions: 3, updatable: true }, scene);
    const p = m.getVerticesData(B.VertexBuffer.PositionKind);
    for (let i = 0; i < p.length; i += 3) {
      const n = fbm(p[i] * 1.7 + v * 10, p[i + 2] * 1.7 + p[i + 1] * 1.3, 3);
      const k = 0.65 + n * 0.75;
      p[i] *= k * 1.2; p[i + 1] *= k * 0.75; p[i + 2] *= k;
    }
    m.updateVerticesData(B.VertexBuffer.PositionKind, p);
    const nr = []; B.VertexData.ComputeNormals(p, m.getIndices(), nr); m.updateVerticesData(B.VertexBuffer.NormalKind, nr);
    m.material = mat; m.isPickable = false; m.receiveShadows = true;
    meshes.push(m);
  }
  const lists = [[], [], []];
  let seed = 99; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; lists.flat().length < 1100 && i < 20000; i++) {
    const x = (rnd() * 2 - 1) * WORLD.size * 0.47, z = (rnd() * 2 - 1) * WORLD.size * 0.47;
    const h = height(x, z); if (h < 0.5) continue;
    const n = normal(x, z), steep = 1 - n.y;
    if (rnd() > 0.08 + steep * 3) continue;          // mehr Felsen an Hängen
    if (Math.hypot(x, z) < 50) continue;
    const s = 0.4 + Math.pow(rnd(), 2.5) * 3.2;
    lists[i % 3].push(B.Matrix.Compose(new V3(s, s, s), B.Quaternion.RotationYawPitchRoll(rnd() * 6.28, (rnd() - 0.5) * 0.4, (rnd() - 0.5) * 0.4), new V3(x, h - s * 0.25, z)));
    if (s > 0.7) addObstacle({ x, z, r: s * 0.95 });
  }
  meshes.forEach((m, v) => {
    const buf = new Float32Array(lists[v].length * 16); lists[v].forEach((mx, i) => mx.copyToArray(buf, i * 16));
    m.thinInstanceSetBuffer('matrix', buf, 16, true); m.alwaysSelectAsActiveMesh = true;
  });
  return meshes;
}

// ---------- Gras-Büschel um den Spieler ----------
function buildGrass(scene, height, normal) {
  const W = 128, H = 128, dt = new B.DynamicTexture('grassTuft', { width: W, height: H }, scene, true);
  const c = dt.getContext(); c.clearRect(0, 0, W, H);
  let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 140; k++) {
    const x = 10 + rnd() * (W - 20), h = 40 + rnd() * 80, bend = (rnd() - 0.5) * 30;
    const g = 70 + rnd() * 60;
    c.strokeStyle = `rgb(${30 + rnd() * 40},${g},${15 + rnd() * 20})`; c.lineWidth = 1.5 + rnd() * 1.5;
    c.beginPath(); c.moveTo(x, H); c.quadraticCurveTo(x + bend * 0.3, H - h * 0.6, x + bend, H - h); c.stroke();
  }
  dt.hasAlpha = true; dt.update();
  const mat = new B.PBRMaterial('grassMat', scene);
  mat.albedoTexture = dt; mat.transparencyMode = B.PBRMaterial.PBRMATERIAL_ALPHATEST; mat.alphaCutOff = 0.45; mat.useAlphaFromAlbedoTexture = true;
  mat.backFaceCulling = false; mat.metallic = 0; mat.roughness = 0.9; mat.albedoColor = new B.Color3(0.8, 0.9, 0.7);
  // Büschel aus drei gekreuzten Karten, Normalen nach oben (weiche Beleuchtung)
  const positions = [], normals = [], uvs = [], indices = [];
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI, dx = Math.cos(a) * 0.45, dz = Math.sin(a) * 0.45, v0 = positions.length / 3;
    positions.push(-dx, 0, -dz, dx, 0, dz, dx, 0.55, dz, -dx, 0.55, dz * -1);
    positions[positions.length - 1] = -dz;
    for (let i = 0; i < 4; i++) normals.push(0, 1, 0);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
  }
  const mesh = new B.Mesh('grass', scene);
  const vd = new B.VertexData(); Object.assign(vd, { positions, normals, uvs, indices }); vd.applyToMesh(mesh);
  mesh.material = mat; mesh.isPickable = false; mesh.receiveShadows = true; mesh.alwaysSelectAsActiveMesh = true;
  const R = 34, STEP = 1.05;
  let cx = 1e9, cz = 1e9;
  return {
    update(px, pz) {
      if (Math.hypot(px - cx, pz - cz) < 6) return;
      cx = px; cz = pz;
      const mats = [];
      const gx = Math.round(px / STEP), gz = Math.round(pz / STEP), n = Math.ceil(R / STEP);
      for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
        const ix = gx + i, iz = gz + j;
        const r1 = Math.abs(Math.sin(ix * 12.9898 + iz * 78.233) * 43758.5453) % 1;
        const r2 = Math.abs(Math.sin(ix * 39.346 + iz * 11.135) * 24634.6345) % 1;
        const x = (ix + r1 - 0.5) * STEP, z = (iz + r2 - 0.5) * STEP;
        if (Math.hypot(x - px, z - pz) > R) continue;
        const h = height(x, z); if (h < 1.5 || h > 120) continue;
        if (normal(x, z).y < 0.88) continue;
        if (fbm(x / 9, z / 9, 2) < 0.24) continue;     // Lücken, wirkt natürlicher
        const s = 0.7 + r1 * 0.8;
        mats.push(B.Matrix.Compose(new V3(s, s * (0.8 + r2 * 0.6), s), B.Quaternion.RotationYawPitchRoll(r2 * 6.28, 0, 0), new V3(x, h - 0.03, z)));
      }
      const buf = new Float32Array(mats.length * 16); mats.forEach((m, i) => m.copyToArray(buf, i * 16));
      mesh.thinInstanceSetBuffer('matrix', buf, 16, false);
    },
  };
}
