// Fahrzeugphysik: Starrkörper mit 4 Feder-Dämpfer-Rädern, vereinfachtem Pacejka-Reifenmodell,
// Reibungskreis, Motor mit Drehmomentkurve und Automatikgetriebe. Läuft ohne Engine (testbar in Node).
// Koordinaten: linkshändig wie Babylon (x rechts, y oben, z vorne).

// ---------- kleine Vektor-/Quaternion-Helfer (Arrays) ----------
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
// Babylon-Konvention: v' = q * v * q^-1
export function qRotate(q, v) {
  const [x, y, z, w] = q;
  const ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2];
  const iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2];
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
}
const qConj = (q) => [-q[0], -q[1], -q[2], q[3]];
const qMul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const qNorm = (q) => { const l = Math.hypot(...q) || 1; return q.map((v) => v / l); };
export const qFromYaw = (yaw) => [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)];

export const CAR_SPEC = {
  mass: 1450,
  inertia: [2100, 2500, 700],      // Nick (x), Gier (y), Roll (z) [kg m²]
  wheelRadius: 0.53,
  restLength: 0.32,                 // Federweg bis Radmitte
  spring: 52000, damper: 4800,      // je Rad
  antiRoll: 9000,
  tireGrip: 1.05,                   // Reibwert μ (Asphalt-ähnlich auf Gras etwas weniger – siehe gripAt)
  tireB: 9,                         // Steifigkeit der Reifenkurve
  maxSteer: 0.62, steerSpeed: 2.6,
  maxTorque: 520, idleRpm: 900, redline: 7000,
  gears: [-3.2, 0, 3.6, 2.2, 1.55, 1.18, 0.94, 0.78], // R, N, 1..6
  finalDrive: 5.3, drivetrain: 'rwd',
  brakeForce: 9000,                 // je Rad [N]
  handbrakeForce: 7000,
  dragCoef: 0.42, rollResist: 14,
};

/** Drehmomentkurve (Nm) über Drehzahl. */
function engineTorque(spec, rpm) {
  const t = rpm / 5200;
  return spec.maxTorque * Math.max(0.25, Math.min(1, 0.55 + 0.9 * t - 0.5 * t * t)) * (rpm > spec.redline ? 0 : 1);
}

/**
 * @param wheels  4 Radpositionen relativ zum Schwerpunkt [vl, vr, hl, hr] (Ruheposition der Radmitte)
 */
export function createCar({ pos, yaw = 0, wheels, spec = CAR_SPEC }) {
  return {
    spec,
    pos: [...pos], vel: [0, 0, 0], q: qFromYaw(yaw), ang: [0, 0, 0],
    wheels: wheels.map((w, i) => ({ local: [...w], front: i < 2, comp: 0, contact: false, spin: 0, spinVel: 0, slip: 0, load: 0 })),
    steer: 0, gear: 2, rpm: spec.idleRpm, throttle: 0, brake: 0, speed: 0, airborne: false,
    shiftTimer: 0,
  };
}

/**
 * Ein Physikschritt.
 * @param input  { throttle 0..1, brake 0..1, steer -1..1, handbrake bool }
 * @param env    { height(x,z), normal(x,z) -> [x,y,z], grip(x,z) -> Faktor, gravity }
 */
export function stepCar(car, input, env, dt) {
  const s = car.spec, g = env.gravity ?? 9.81;
  const fwdW = qRotate(car.q, [0, 0, 1]), upW = qRotate(car.q, [0, 1, 0]), rightW = qRotate(car.q, [1, 0, 0]);
  const vLongCar = dot(car.vel, fwdW);
  car.speed = vLongCar;

  // ---- Lenkung: bei hohem Tempo weniger Einschlag ----
  const steerTarget = input.steer * s.maxSteer / (1 + Math.abs(vLongCar) / 22);
  car.steer += Math.max(-s.steerSpeed * dt, Math.min(s.steerSpeed * dt, steerTarget - car.steer));

  // ---- Getriebe (Automatik) & Pedale ----
  let throttle = input.throttle, brake = input.brake;
  const wantsReverse = input.brake > 0.1 && vLongCar < 0.8 && input.throttle < 0.1;
  if (car.gear === 0 && wantsReverse) {
    throttle = input.brake; brake = 0;   // im Rückwärtsgang ist "S" Gas
  } else if (car.gear === 0 && input.throttle > 0.1 && vLongCar > -0.8) {
    car.gear = 2;
  } else if (car.gear >= 2 && wantsReverse && Math.abs(vLongCar) < 0.3) {
    car.gear = 0;
  }
  const ratio = s.gears[car.gear] * s.finalDrive;
  const drivenWheelSpeed = Math.abs(vLongCar) / s.wheelRadius;
  car.rpm = Math.max(s.idleRpm, drivenWheelSpeed * Math.abs(ratio) * 60 / (2 * Math.PI));
  car.shiftTimer -= dt;
  if (car.gear >= 2 && car.shiftTimer <= 0) {
    if (car.rpm > 6300 && car.gear < s.gears.length - 1) { car.gear++; car.shiftTimer = 0.4; }
    else if (car.rpm < 2600 && car.gear > 2) { car.gear--; car.shiftTimer = 0.4; }
  }
  const shifting = car.shiftTimer > 0.2;
  const torque = shifting ? 0 : engineTorque(s, Math.min(car.rpm, s.redline + 1)) * throttle;
  const driveForceTotal = torque * ratio * 0.9 / s.wheelRadius * (car.gear === 0 ? -1 : 1) * Math.sign(ratio);
  car.throttle = throttle; car.brake = brake;

  let force = [0, -g * s.mass, 0];
  let torqueW = [0, 0, 0];
  const driven = car.wheels.filter((w) => (s.drivetrain === 'awd' ? true : s.drivetrain === 'fwd' ? w.front : !w.front)).length;

  // ---- Räder ----
  let contacts = 0;
  for (const w of car.wheels) {
    const anchor = add(car.pos, qRotate(car.q, w.local));
    const gh = env.height(anchor[0], anchor[2]);
    // Abstand entlang der Fahrzeug-Hochachse bis zum Boden
    const upY = Math.max(0.2, upW[1]);
    const dist = (anchor[1] - gh) / upY;
    const prevComp = w.comp;
    w.comp = s.restLength + s.wheelRadius - dist; // >0 = eingefedert
    w.comp = Math.min(w.comp, 0.45);
    w.contact = w.comp > 0;
    if (!w.contact) { w.comp = 0; w.load = 0; w.spinVel *= 0.995; w.spin += w.spinVel * dt; continue; }
    contacts++;
    const n = env.normal(anchor[0], anchor[2]);
    const compVel = (w.comp - prevComp) / dt;
    let fz = s.spring * w.comp + s.damper * compVel;
    fz = Math.max(0, fz);
    w.load = fz;

    // Radrichtungen auf der Bodenebene
    const st = w.front ? car.steer : 0;
    const wf0 = add(scale(fwdW, Math.cos(st)), scale(rightW, Math.sin(st)));
    const wf = norm(sub(wf0, scale(n, dot(wf0, n))));
    const ws = cross(n, wf); // nach rechts
    const contactPt = sub(anchor, scale(upW, s.restLength * 0.5));
    const r = sub(contactPt, car.pos);
    const vPt = add(car.vel, cross(car.ang, r));
    const vLong = dot(vPt, wf), vLat = dot(vPt, ws);

    const mu = s.tireGrip * (env.grip ? env.grip(anchor[0], anchor[2]) : 1);
    const maxF = mu * fz;

    // Seitenkraft: Schräglaufwinkel -> Kraft (vereinfachtes Pacejka)
    const slipAngle = Math.atan2(vLat, Math.abs(vLong) + 1.5);
    let fy = -maxF * Math.sin(1.45 * Math.atan(s.tireB * slipAngle));
    if (input.handbrake && !w.front) fy *= 0.35;

    // Längskraft: Antrieb, Bremse, Rollwiderstand
    let fx = 0;
    const isDriven = s.drivetrain === 'awd' || (s.drivetrain === 'fwd' ? w.front : !w.front);
    if (isDriven) fx += driveForceTotal / driven;
    const brakeF = brake * s.brakeForce + (input.handbrake && !w.front ? s.handbrakeForce : 0);
    fx -= Math.max(-brakeF, Math.min(brakeF, vLong * 3000));
    fx -= vLong * s.rollResist;

    // Reibungskreis
    const comb = Math.hypot(fx, fy);
    w.slip = comb > maxF ? Math.min(1, (comb - maxF) / maxF + 0.3) : Math.max(0, Math.abs(slipAngle) - 0.12) * 2;
    if (comb > maxF) { fx *= maxF / comb; fy *= maxF / comb; }

    const fTotal = add(add(scale(n, fz), scale(wf, fx)), scale(ws, fy));
    force = add(force, fTotal);
    torqueW = add(torqueW, cross(r, fTotal));

    // Radrotation (nur Optik)
    const lock = brakeF > 0 && Math.abs(vLong) < brakeF / 3000 * 0.02;
    w.spinVel = lock ? 0 : vLong / s.wheelRadius + (isDriven && comb > maxF && throttle > 0.5 ? 25 * Math.sign(driveForceTotal) : 0);
    w.spin += w.spinVel * dt;
  }

  // Stabilisator: Rollbewegung dämpfen
  for (const [a, b] of [[0, 1], [2, 3]]) {
    const wa = car.wheels[a], wb = car.wheels[b];
    if (!wa.contact && !wb.contact) continue;
    const d = (wa.comp - wb.comp) * s.antiRoll;
    const pa = add(car.pos, qRotate(car.q, wa.local)), pb = add(car.pos, qRotate(car.q, wb.local));
    force = add(force, add(scale(upW, d), scale(upW, -d)));
    torqueW = add(torqueW, add(cross(sub(pa, car.pos), scale(upW, d)), cross(sub(pb, car.pos), scale(upW, -d))));
  }
  car.airborne = contacts === 0;

  // Karosserie gegen Gelände (Überschlag, Aufsetzen)
  const box = [-0.95, 0.95];
  for (const x of box) for (const z of [-2.2, 2.2]) for (const y of [-0.15, 0.95]) {
    const p = add(car.pos, qRotate(car.q, [x, y, z]));
    const gh = env.height(p[0], p[2]);
    const pen = gh - p[1];
    if (pen <= 0) continue;
    const r = sub(p, car.pos);
    const vPt = add(car.vel, cross(car.ang, r));
    const n = env.normal(p[0], p[2]);
    const vn = dot(vPt, n);
    const fn = Math.max(0, 180000 * pen - 9000 * vn);
    const vt = sub(vPt, scale(n, vn));
    const ft = scale(norm(vt), -Math.min(len(vt) * 4000, fn * 0.6));
    const f = add(scale(n, fn), ft);
    force = add(force, f); torqueW = add(torqueW, cross(r, f));
  }

  // Luftwiderstand
  const v = len(car.vel);
  force = add(force, scale(car.vel, -s.dragCoef * v));

  // Integration (semi-implizit)
  car.vel = add(car.vel, scale(force, dt / s.mass));
  car.pos = add(car.pos, scale(car.vel, dt));
  const tl = qRotate(qConj(car.q), torqueW);
  const al = [tl[0] / s.inertia[0], tl[1] / s.inertia[1], tl[2] / s.inertia[2]];
  car.ang = add(car.ang, scale(qRotate(car.q, al), dt));
  car.ang = scale(car.ang, 1 - (car.airborne ? 0.2 : 0.6) * dt);
  const angLen = len(car.ang);
  if (angLen > 1e-6) {
    const h = angLen * dt / 2, ax = scale(car.ang, 1 / angLen);
    car.q = qNorm(qMul([ax[0] * Math.sin(h), ax[1] * Math.sin(h), ax[2] * Math.sin(h), Math.cos(h)], car.q));
  }
}

/** Mehrere feste Teilschritte pro Frame für Stabilität. */
export function updateCar(car, input, env, frameDt, hz = 240) {
  const n = Math.max(1, Math.min(30, Math.round(frameDt * hz))); // auch bei niedriger Bildrate stabil
  for (let i = 0; i < n; i++) stepCar(car, input, env, frameDt / n);
}

/** Auto wieder auf die Räder stellen. */
export function resetCar(car, env) {
  const fwd = qRotate(car.q, [0, 0, 1]);
  const yaw = Math.atan2(fwd[0], fwd[2]);
  car.q = qFromYaw(yaw); car.vel = [0, 0, 0]; car.ang = [0, 0, 0];
  car.pos[1] = env.height(car.pos[0], car.pos[2]) + 1.2;
}

export const vec = { add, sub, scale, dot, cross, len, norm };
