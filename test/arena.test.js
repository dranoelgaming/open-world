// Blitzfeld: gemeinsame Regeln (Karte, Bewegung, Strahlen, Schaden).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../shared/arena.js';

const blocked = (x, z) => A.MAP.some((b) => x + A.PLAYER_R > b[0] && x - A.PLAYER_R < b[3] && z + A.PLAYER_R > b[2] && z - A.PLAYER_R < b[5] && b[1] < A.PLAYER_H);

test('Spawns und Bot-Wegpunkte liegen frei', () => {
  for (const s of A.SPAWNS) assert.ok(!blocked(s.x, s.z), `Spawn ${s.x},${s.z}`);
  for (const w of A.WAYPOINTS) assert.ok(!blocked(w.x, w.z), `Wegpunkt ${w.x},${w.z}`);
});

test('Treppe hoch auf den Turm, Mauer hält auf', () => {
  const b = A.newBody(0, 0, 14);
  for (let i = 0; i < 150; i++) A.stepBody(b, { f: 1, yaw: Math.PI }, 1 / 60); // nach -z laufen
  assert.ok(b.z < 4 && b.z > -4, `auf dem Turm (z=${b.z.toFixed(2)})`);
  assert.equal(b.y, 3);
  const w = A.newBody(0, 0, 28);
  for (let i = 0; i < 120; i++) A.stepBody(w, { f: 1, sprint: true, yaw: 0 }, 1 / 60);
  assert.ok(w.z <= A.ARENA_HALF - A.PLAYER_R + 1e-3, 'Außenmauer');
});

test('Sprung reicht auf eine Kiste, nicht auf eine Säule', () => {
  const b = A.newBody(0, 0, 0); b.y = 3;
  let maxY = 0;
  A.stepBody(b, { jump: true }, 1 / 60);
  for (let i = 0; i < 80; i++) { A.stepBody(b, {}, 1 / 60); maxY = Math.max(maxY, b.y); }
  assert.ok(maxY - 3 > 1.2 && maxY - 3 < 1.5, `Sprunghöhe ${(maxY - 3).toFixed(2)}`);
  assert.equal(b.y, 3);
});

test('Strahlen: Wand, Spieler, Kopf, Schaden', () => {
  const o = [0, A.EYE_H, 25];
  const t = A.rayWorld(o, [0, 0, -1], 100);
  // über die niedrige Deckung (1,3 m) hinweg, bis zur Treppenstufe (2 m hoch) bei z=8
  assert.ok(Math.abs(t - 17) < 1e-6, `t=${t}`);
  const p = { x: 0, y: 0, z: 10 };
  const body = A.rayPlayer([0, 1, 20], [0, 0, -1], p);
  assert.equal(body.head, false);
  const head = A.rayPlayer([0, 1.65, 20], [0, 0, -1], p);
  assert.equal(head.head, true);
  const w = A.WEAPONS[2];
  assert.equal(A.damageAt(w, 50, true), w.dmg * w.head);
  assert.ok(A.damageAt(A.WEAPONS[1], 40, false) < A.WEAPONS[1].dmg, 'Streuer verliert auf Distanz');
  assert.ok(A.lineOfSight([0, 2, 25], [0, 2, 12]) === true);
  assert.ok(A.lineOfSight([0, 1, 25], [0, 1, 12]) === false, 'Mauer blockiert');
});
