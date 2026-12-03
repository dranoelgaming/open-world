import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BIKES, BIKE_ORDER, newRider, stepRider, autoGear, cadenceOf, buildWorld, collideBuildings, makeJob, jobReward, rng, WORLD, CITY_HALF } from '../shared/fahrrad.js';

function ride(id, slope, secs, input = { pedal: 1 }) {
  let r = newRider(id);
  for (let i = 0; i < secs * 60; i++) {
    r.gear = autoGear(r.speed, BIKES[id], r.gear);
    r = stepRider(r, input, 1 / 60, { slope });
  }
  return r;
}

test('Realistische Endgeschwindigkeit in der Ebene', () => {
  for (const id of BIKE_ORDER) {
    const kmh = ride(id, 0, 90).speed * 3.6;
    assert.ok(kmh > 18 && kmh < 36, `${id}: ${kmh.toFixed(1)} km/h`);
  }
  assert.ok(ride('rennrad', 0, 90).speed > ride('stadt', 0, 90).speed + 1.5, 'Rennrad schneller als Hollandrad');
});

test('Jedes Rad kommt eine 6-%-Steigung hoch', () => {
  for (const id of BIKE_ORDER) assert.ok(ride(id, 0.06, 40).speed > 1.2, id);
  assert.ok(ride('ebike', 0.06, 40).speed > ride('stadt', 0.06, 40).speed * 2, 'E-Bike hilft am Berg');
});

test('Bremsen hält an, Rollen wird langsamer', () => {
  let r = { ...newRider('trekking'), speed: 8 };
  for (let i = 0; i < 180; i++) r = stepRider(r, { brake: 1 }, 1 / 60, {});
  assert.equal(r.speed, 0);
  r = { ...newRider('trekking'), speed: 8 };
  for (let i = 0; i < 120; i++) r = stepRider(r, {}, 1 / 60, {});
  assert.ok(r.speed < 8 && r.speed > 5);
});

test('Sprinten kostet Ausdauer, normales Treten nicht', () => {
  assert.ok(ride('trekking', 0, 30, { pedal: 1, sprint: true }).stamina < 0.2);
  assert.ok(ride('trekking', 0, 60).stamina > 0.95);
});

test('Automatik hält die Trittfrequenz im guten Bereich', () => {
  const r = ride('mtb', 0, 60);
  const c = cadenceOf(r.speed, BIKES.mtb, r.gear);
  assert.ok(c > 60 && c < 105, `Trittfrequenz ${c}`);
});

test('Welt ist deterministisch und sinnvoll', () => {
  const a = buildWorld(7), b = buildWorld(7);
  assert.deepEqual(a.buildings, b.buildings);
  assert.ok(a.buildings.length > 60 && a.trees.length > 500);
  assert.equal(a.shops.length, 8);
  // Stadt ist flach, Landstraße liegt auf ihrem Profil
  assert.ok(Math.abs(a.heightAt(0, 0)) < 0.5);
  for (const p of a.loopPts) assert.ok(Math.abs(a.heightAt(p[0], p[2]) - p[1]) < 1.2);
  // Steigung der Landstraße höchstens ~10 %
  for (let i = 0; i < a.loopPts.length; i++) {
    const p = a.loopPts[i], q = a.loopPts[(i + 1) % a.loopPts.length];
    assert.ok(Math.abs(q[1] - p[1]) / Math.hypot(q[0] - p[0], q[2] - p[2]) < 0.1);
  }
  // Startpunkt liegt auf der Straße, nicht in einem Haus
  assert.ok(a.onRoad(a.spawn.x, a.spawn.z));
  assert.equal(collideBuildings(a, a.spawn.x, a.spawn.z).hit, false);
  // Häuser stehen nicht auf der Straße
  for (const h of a.buildings) assert.ok(!a.onRoad(h.x, h.z));
  assert.ok(CITY_HALF < WORLD.size / 2);
});

test('Kollision schiebt aus Häusern heraus', () => {
  const w = buildWorld(7), h = w.buildings[0];
  const r = collideBuildings(w, h.x + 0.3, h.z, 0.5);
  assert.ok(r.hit);
  assert.ok(Math.abs(r.x - h.x) >= h.w / 2 + 0.5 - 1e-9 || Math.abs(r.z - h.z) >= h.d / 2 + 0.5 - 1e-9);
});

test('Aufträge und Bezahlung', () => {
  const w = buildWorld(7), R = rng(3);
  for (let n = 0; n < 50; n++) {
    const j = makeJob(w, n, R);
    assert.ok(j.time > 20 && j.pay > 0);
    assert.ok(Math.hypot(j.to.x - j.from.x, j.to.z - j.from.z) >= 60);
  }
  const j = { pay: 100, time: 60 };
  assert.equal(jobReward(j, 30, 0).total, 125);
  assert.equal(jobReward(j, 90, 0).total, 50);
  assert.equal(jobReward(j, 30, 1).total, 0);
});
