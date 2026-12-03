import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PIECES, PIECE_IDS, TEMPLATES, GOALS, START, STEP, buildTrack, checkAdd, simulateRide, newTrain, stepTrain, pointAt,
} from '../shared/coaster.js';

test('Jedes Bauteil endet waagerecht und ohne Neigung', () => {
  for (const id of PIECE_IDS) {
    const t = buildTrack(['lift', 'lift', id]);
    assert.ok(t.ok, `${id}: ${t.error}`);
    const last = t.samples[t.ends[3]];
    assert.ok(Math.abs(last.F[1]) < 1e-6, `${id} endet waagerecht`);
    assert.ok(Math.abs(last.U[1] - 1) < 1e-6, `${id} endet aufrecht`);
  }
});

test('Streckenpunkte liegen gleichmäßig und Richtungsvektoren sind sauber', () => {
  const t = buildTrack(TEMPLATES[1].pieces);
  for (let i = 1; i < t.samples.length; i++) {
    const a = t.samples[i - 1], b = t.samples[i];
    const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    assert.ok(d < STEP * 1.6, `Abstand ${d} bei ${i}`);
    const f = Math.hypot(...b.F), u = Math.hypot(...b.U);
    assert.ok(Math.abs(f - 1) < 1e-9 && Math.abs(u - 1) < 1e-9);
    assert.ok(Math.abs(b.F[0] * b.U[0] + b.F[1] * b.U[1] + b.F[2] * b.U[2]) < 1e-9, 'oben steht senkrecht zur Fahrtrichtung');
  }
});

test('Looping ist wirklich ein Überschlag', () => {
  const t = buildTrack(['lift', 'lift', 'steil', 'looping']);
  assert.ok(t.ok);
  const loop = t.samples.filter((p) => p.piece === 4);
  assert.ok(Math.min(...loop.map((p) => p.U[1])) < -0.99, 'oben hängt man kopfüber');
  assert.ok(Math.max(...loop.map((p) => p.y)) - loop[0].y > 12, 'Looping ist hoch');
  assert.equal(t.inversions, 1);
});

test('Ungültige Teile werden abgelehnt', () => {
  assert.match(checkAdd([], 'abfahrt'), /tief/);
  assert.match(checkAdd(['lift', 'lift', 'lift', 'lift'], 'lift'), /hoch/);
  assert.equal(checkAdd([], 'lift'), null);
  // Viermal rechts herum läuft zurück auf die eigene Schiene
  assert.match(checkAdd(['gerade', 'rechts', 'rechts', 'rechts'], 'rechts') || '', /Schiene/);
  assert.equal(checkAdd([], 'gibtsnicht'), 'Unbekanntes Bauteil');
  assert.match(checkAdd(Array(60).fill('gerade'), 'gerade'), /Bauplatz/);
});

test('Alle Vorlagen sind gültig und kommen ins Ziel', () => {
  for (const tpl of TEMPLATES) {
    const t = buildTrack(tpl.pieces);
    assert.ok(t.ok, `${tpl.id}: ${t.error}`);
    const { train, rating } = simulateRide(t);
    assert.ok(train.done, `${tpl.id} kommt an`);
    assert.ok(!rating.wild, `${tpl.id} ist nicht zu heftig`);
    assert.ok(rating.exc > 3, `${tpl.id} Aufregung ${rating.exc}`);
    assert.ok(rating.money > 0);
  }
});

test('Energie: ohne Lift kommt der Zug nicht über einen Hügel', () => {
  const t = buildTrack(['gerade', 'huegel', 'gerade']);
  const { train, rating } = simulateRide(t);
  assert.ok(train.stuck && !train.done);
  assert.equal(rating.money, 0);
});

test('Zu wenig Schwung für den Looping: Zug bleibt stecken', () => {
  const t = buildTrack(['lift', 'abfahrt', 'looping', 'gerade']);
  assert.ok(t.ok, t.error);
  const { train } = simulateRide(t);
  assert.ok(train.stuck, 'Zug rollt zurück');
  const t2 = buildTrack(['lift', 'lift', 'steil', 'looping', 'gerade']);
  assert.ok(simulateRide(t2).train.done, 'mit genug Höhe klappt es');
});

test('Physik: Lift zieht hoch, Höhe wird zu Tempo, Booster beschleunigt', () => {
  const t = buildTrack(['lift', 'lift', 'steil', 'gerade']);
  assert.ok(t.ok, t.error);
  const tr = newTrain();
  let maxV = 0;
  while (!tr.done && !tr.stuck) { stepTrain(tr, t, 1 / 120); maxV = Math.max(maxV, tr.v); }
  assert.ok(tr.done);
  // Fallhöhe 20 m, oben 5 m/s: ohne Reibung wären es ~20,4 m/s
  assert.ok(maxV > 17 && maxV < 20.5, `Tempo ${maxV}`);
  const b = simulateRide(buildTrack(['booster', 'gerade', 'gerade'])).rating;
  assert.ok(b.kmh > 100, `Booster ${b.kmh} km/h`);
  // In der Station steht man mit 1 g
  const p = pointAt(t, 2);
  assert.equal(p.kind, 'station');
  assert.equal(t.samples[0].x, START.x);
});

test('Kurven werden passend geneigt (kaum Seitenkräfte)', () => {
  const t = buildTrack(['lift', 'lift', 'steil', 'rechts', 'links', 'spiraleL', 'bremse']);
  assert.ok(t.ok, t.error);
  const { rating } = simulateRide(t);
  assert.ok(rating.done);
  assert.ok(rating.maxLat < 0.6, `Seitenkraft ${rating.maxLat}`);
});

test('Ziele und Bauteile sind vollständig beschrieben', () => {
  const ids = new Set();
  for (const g of GOALS) { assert.ok(!ids.has(g.id)); ids.add(g.id); assert.ok(g.reward > 0 && g.text); }
  for (const id of PIECE_IDS) assert.ok(PIECES[id].name && PIECES[id].icon && PIECES[id].desc, id);
  const r = simulateRide(buildTrack(TEMPLATES[1].pieces)).rating;
  assert.ok(GOALS.find((g) => g.id === 'loop').ok(r));
});
