import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ELEMENTS, RAILS, ROLLS, SPAWN, heightAt, gradAt, newSkater, stepSkater, newCombo, addTrick, comboValue, GOALS, qpTop } from '../shared/skate.js';

const dt = 1 / 120;
function run(s, secs, input) {
  const events = [];
  for (let i = 0; i < secs / dt; i++) events.push(...stepSkater(s, typeof input === 'function' ? input(i * dt, s) : input, dt));
  return events;
}

test('Park ist sinnvoll aufgebaut', () => {
  assert.equal(heightAt(SPAWN.x, SPAWN.z), 0, 'Start auf flachem Boden');
  for (const e of ELEMENTS.filter((e) => e.type === 'qp')) assert.ok(qpTop(e) > 2 && qpTop(e) < 3);
  for (const r of RAILS) {
    assert.ok(r.len > 3, 'Rail lang genug');
    const mid = [(r.a[0] + r.b[0]) / 2, (r.a[1] + r.b[1]) / 2, (r.a[2] + r.b[2]) / 2];
    assert.ok(mid[1] >= heightAt(mid[0] + 0.6, mid[2]) - 0.01 || r.kind !== 'rail', 'Rail steht über dem Boden');
  }
  for (const r of ROLLS) assert.ok(r.y > heightAt(r.x, r.z) + 0.5, 'Rolle schwebt über dem Boden');
  const [gx, gz] = gradAt(0, 31.5);
  assert.ok(gz > 0.3 && Math.abs(gx) < 0.01, 'Quarterpipe steigt nach Norden');
});

test('Anschieben bringt Tempo, Bremsen hält an', () => {
  const s = newSkater(); s.z = 10; s.heading = 0;
  run(s, 3, { push: true });
  assert.ok(s.vz > 5, `Tempo ${s.vz}`);
  run(s, 4, { brake: true });
  assert.ok(Math.hypot(s.vx, s.vz) < 0.05);
});

test('Quarterpipe: Vert-Air und sicher zurück', () => {
  const s = newSkater(); s.z = 10; s.heading = 0;
  const ev = run(s, 6, { push: true });
  assert.ok(ev.some((e) => e.type === 'vert'), 'hebt an der Kante ab');
  const land = ev.find((e) => e.type === 'land');
  assert.ok(land && !ev.some((e) => e.type === 'bail'), 'landet wieder auf der Rampe (fakie)');
});

test('Halfpipe: mit Pumpen immer höher', () => {
  const s = newSkater(); s.x = 12; s.z = -29; s.heading = 0; s.vz = 3;
  const ev = run(s, 25, { push: true });
  const lands = ev.filter((e) => e.type === 'land');
  assert.ok(lands.length >= 5);
  assert.ok(Math.max(...lands.map((e) => e.vertAir)) > 0.6);
  assert.ok(!ev.some((e) => e.type === 'bail'));
});

test('Ollie auf die Rail ergibt einen Grind', () => {
  const s = newSkater(); s.x = -23; s.z = 23.35; s.heading = Math.PI / 2; s.vx = 4.5;
  const ev = run(s, 2, (t, sk) => ({ ollie: t < dt, steer: sk.grind ? -Math.sign(sk.grind.bal) : 0 }));
  const g = ev.find((e) => e.type === 'grindStart');
  assert.ok(g && g.name === '50-50');
});

test('Kickflip landen klappt, zu früh landen ist ein Sturz', () => {
  let s = newSkater(); s.vz = -3;
  let ev = run(s, 1.5, (t) => ({ ollie: t < dt, flip: t > 0.04 && t < 0.05 ? 'kickflip' : null }));
  assert.ok(ev.some((e) => e.type === 'flipDone') && ev.some((e) => e.type === 'land') && !ev.some((e) => e.type === 'bail'));
  s = newSkater(); s.vz = -3;
  ev = run(s, 1.5, (t) => ({ ollie: t < dt, flip: t > 0.4 && t < 0.41 ? 'treflip' : null }));
  assert.ok(ev.some((e) => e.type === 'bail'));
});

test('Schief landen ist ein Sturz', () => {
  const s = newSkater(); s.vz = -5;
  const ev = run(s, 1.5, (t) => ({ ollie: t < dt, steer: t < 0.2 ? 1 : 0 }));
  assert.ok(ev.some((e) => e.type === 'bail'));
});

test('Combos: Wiederholungen zählen weniger', () => {
  const c = newCombo();
  addTrick(c, 'Kickflip', 200);
  addTrick(c, 'Kickflip', 200);
  addTrick(c, '50-50', 100);
  assert.equal(c.base, 400);
  assert.equal(comboValue(c), 1200);
  assert.ok(GOALS.length >= 8 && new Set(GOALS.map((g) => g.id)).size === GOALS.length);
});

test('Admin-Schalter: Mondschwerkraft und kein Sturz', () => {
  let s = newSkater(); s.vz = -3;
  const jump = (sk) => { let top = 0; for (let i = 0; i < 400; i++) { stepSkater(sk, { ollie: i === 0 }, dt); top = Math.max(top, sk.y); } return top; };
  const normal = jump(s);
  s = newSkater(); s.vz = -3; s.cheat = { grav: 0.4 };
  assert.ok(jump(s) > normal * 2, 'höher springen');
  s = newSkater(); s.vz = -5; s.cheat = { noBail: true };
  const ev = run(s, 1.5, (t) => ({ ollie: t < dt, steer: t < 0.2 ? 1 : 0 }));
  assert.ok(!ev.some((e) => e.type === 'bail'), 'schief landen ohne Sturz');
});
