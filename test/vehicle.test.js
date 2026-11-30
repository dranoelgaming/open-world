// Fahrphysik ohne Browser prüfen: Einfedern, Beschleunigen, Bremsen, Kurve, Gelände.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCar, updateCar, CAR_SPEC, qRotate, vec } from '../shared/vehicle.js';
import { heightAt } from '../shared/world.js';

const WHEELS = [[-0.98, -0.1, 1.4], [0.98, -0.1, 1.4], [-0.98, -0.1, -1.4], [0.98, -0.1, -1.4]]; // wie CarConcept
const c0 = CAR_SPEC.mass * 9.81 / 4 / CAR_SPEC.spring;
const anchors = WHEELS.map(([x, y, z]) => [x, y + CAR_SPEC.restLength - c0, z]);
const flat = { height: () => 0, normal: () => [0, 1, 0] };
const terrainEnv = {
  height: heightAt,
  normal: (x, z) => vec.norm([heightAt(x - 1, z) - heightAt(x + 1, z), 2, heightAt(x, z - 1) - heightAt(x, z + 1)]),
};
const run = (car, input, env, seconds) => { for (let t = 0; t < seconds; t += 1 / 60) updateCar(car, input, env, 1 / 60); };
const up = (car) => qRotate(car.q, [0, 1, 0])[1];
const finite = (car) => [...car.pos, ...car.vel, ...car.q, ...car.ang].every(Number.isFinite);

test('steht ruhig und federt ein', () => {
  const car = createCar({ pos: [0, 1, 0], wheels: anchors });
  run(car, { throttle: 0, brake: 0, steer: 0 }, flat, 3);
  assert.ok(vec.len(car.vel) < 0.05, 'in Ruhe: ' + vec.len(car.vel));
  assert.ok(car.wheels.every((w) => w.contact));
  assert.ok(Math.abs(car.pos[1] - CAR_SPEC.wheelRadius) < 0.15, 'Höhe ' + car.pos[1]);
});

test('beschleunigt realistisch und schaltet', () => {
  const car = createCar({ pos: [0, 0.5, 0], wheels: anchors });
  run(car, { throttle: 0, brake: 0, steer: 0 }, flat, 1);
  let t100 = null;
  for (let t = 0; t < 30; t += 1 / 60) {
    updateCar(car, { throttle: 1, brake: 0, steer: 0 }, flat, 1 / 60);
    if (t100 === null && car.speed * 3.6 >= 100) t100 = t;
  }
  console.log(`  0-100 km/h: ${t100?.toFixed(1)} s, nach 30 s: ${(car.speed * 3.6).toFixed(0)} km/h, Gang ${car.gear - 1}`);
  assert.ok(t100 > 3.5 && t100 < 9, '0-100 ' + t100);
  assert.ok(car.speed * 3.6 > 180 && car.speed * 3.6 < 300);
  assert.ok(car.gear >= 5);
  // Bremsen aus 100+
  // Vollbremsung aus 100 km/h
  while (car.speed > 27.8) updateCar(car, { throttle: 0, brake: 1, steer: 0 }, flat, 1 / 60);
  const x0 = car.pos[2];
  while (car.speed > 0.2) updateCar(car, { throttle: 0, brake: 1, steer: 0 }, flat, 1 / 60);
  const d = car.pos[2] - x0;
  console.log(`  Bremsweg 100-0 km/h: ${d.toFixed(0)} m`);
  assert.ok(d > 28 && d < 60, 'Bremsweg ' + d);
});

test('Kurve bei 70 km/h ohne Überschlag, Rückwärtsgang', () => {
  const car = createCar({ pos: [0, 0.5, 0], wheels: anchors });
  while (car.speed < 19.5) updateCar(car, { throttle: 1, brake: 0, steer: 0 }, flat, 1 / 60);
  run(car, { throttle: 0.4, brake: 0, steer: 1 }, flat, 4);
  const latG = vec.len(car.vel) * vec.len(car.ang) / 9.81;
  console.log(`  Querbeschleunigung ~${latG.toFixed(2)} g, Neigung ok: ${up(car).toFixed(2)}`);
  assert.ok(up(car) > 0.9, 'nicht umgekippt');
  assert.ok(latG > 0.5 && latG < 1.3);
  run(car, { throttle: 0, brake: 1, steer: 0 }, flat, 5);
  run(car, { throttle: 0, brake: 1, steer: 0 }, flat, 3);
  assert.equal(car.gear, 0, 'Rückwärtsgang');
  assert.ok(car.speed < -2, 'fährt rückwärts: ' + car.speed);
});

test('Handbremse lässt das Heck ausbrechen', () => {
  const car = createCar({ pos: [0, 0.5, 0], wheels: anchors });
  while (car.speed < 15) updateCar(car, { throttle: 1, brake: 0, steer: 0 }, flat, 1 / 60);
  run(car, { throttle: 0, brake: 0, steer: 1, handbrake: true }, flat, 1);
  const fwd = qRotate(car.q, [0, 0, 1]);
  const drift = Math.acos(Math.min(1, Math.abs(vec.dot(vec.norm(car.vel), fwd)))) * 180 / Math.PI;
  console.log(`  Driftwinkel: ${drift.toFixed(0)}°`);
  assert.ok(drift > 12);
  assert.ok(up(car) > 0.8);
});

test('60 s wilde Fahrt im echten Gelände bleibt stabil', () => {
  const car = createCar({ pos: [0, heightAt(0, 0) + 1, 0], wheels: anchors });
  let flips = 0, path = 0;
  for (let t = 0; t < 60; t += 1 / 60) {
    const steer = Math.sin(t * 0.7) * 0.8;
    const prev = [...car.pos];
    updateCar(car, { throttle: 0.7, brake: 0, steer: steer * 0.6 }, terrainEnv, 1 / 60);
    path += vec.len(vec.sub(car.pos, prev));
    assert.ok(finite(car), 'NaN bei t=' + t);
    if (up(car) < 0) flips++;
    assert.ok(car.pos[1] > heightAt(car.pos[0], car.pos[2]) - 1.5, 'nicht durch den Boden');
  }
  console.log(`  Gefahrene Strecke: ${path.toFixed(0)} m, Überschlag-Frames: ${flips}`);
  assert.ok(path > 400, 'kommt voran: ' + path);
  assert.equal(flips, 0);
});
