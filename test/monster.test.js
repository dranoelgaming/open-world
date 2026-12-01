import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeLevel, applyGate, power, emptyGenes, multiplier, GENES, eatResult, sizeOf, coinsFor, upgradeCost, obstacleDamage } from '../shared/monster.js';

test('Level sind deterministisch', () => {
  assert.deepEqual(makeLevel(3), makeLevel(3));
  assert.notDeepEqual(makeLevel(3).events, makeLevel(4).events);
});

test('Level-Aufbau ist sinnvoll', () => {
  for (let lv = 1; lv <= 40; lv++) {
    const L = makeLevel(lv);
    assert.ok(L.events.length > 5, 'genug Events');
    assert.ok(L.events.every((e) => e.z > 0 && e.z < L.length), 'Events auf der Strecke');
    assert.ok(L.events.some((e) => e.type === 'gates'));
    assert.ok(L.boss.power > 0 && L.boss.power <= L.best * 1.06, `Boss schaffbar in Level ${lv}`);
  }
});

test('Tore wenden Effekte an', () => {
  const g = emptyGenes();
  assert.equal(applyGate({ t: 'add', v: 10 }, 10, g).mass, 20);
  assert.equal(applyGate({ t: 'mul', v: 2 }, 10, g).mass, 20);
  assert.equal(applyGate({ t: 'div', v: 2 }, 10, g).mass, 5);
  assert.equal(applyGate({ t: 'sub', v: 50 }, 10, g).mass, 0);
  const r = applyGate({ t: 'gene', g: 'horns' }, 10, g);
  assert.equal(r.genes.horns, 1);
  assert.equal(g.horns, 0, 'Eingabe bleibt unverändert');
  const full = { ...g, horns: GENES.horns.max };
  assert.equal(applyGate({ t: 'gene', g: 'horns' }, 10, full).mass, 22, 'volles Gen gibt Masse');
});

test('Kraft, Größe, Kampf', () => {
  const g = { ...emptyGenes(), horns: 2, wings: 1 };
  assert.equal(multiplier(g), 1.6);
  assert.equal(power(10, g), 16);
  assert.ok(sizeOf(200) > sizeOf(10));
  assert.ok(eatResult(50, 20, 30).win);
  assert.ok(eatResult(10, 20, 30).mass < 30);
  assert.ok(obstacleDamage({ ...emptyGenes(), armor: 2 }, 3) < obstacleDamage(emptyGenes(), 0));
  assert.ok(coinsFor(2, 100) > coinsFor(1, 100));
  assert.ok(upgradeCost('mass', 3) > upgradeCost('mass', 0));
});
