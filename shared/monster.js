// Monster Morph: Spielregeln und Streckenerzeugung (ohne Grafik, daher auch testbar).

export const TRACK_HALF = 6;        // Strecke geht von x = -6 bis +6
export const RUN_SPEED = 11;        // Meter pro Sekunde
export const START_MASS = 10;

/** Gene: sichtbare Körperteile. Jede Stufe erhöht den Kraft-Multiplikator. */
export const GENES = {
  horns:  { name: 'HÖRNER',   icon: '🦬', max: 3 },
  spikes: { name: 'STACHELN', icon: '🦔', max: 3 },
  claws:  { name: 'KRALLEN',  icon: '🦅', max: 3 },
  armor:  { name: 'PANZER',   icon: '🛡️', max: 2 },
  tail:   { name: 'SCHWANZ',  icon: '🦎', max: 2 },
  wings:  { name: 'FLÜGEL',   icon: '🦇', max: 2 },
};
export const GENE_KEYS = Object.keys(GENES);
export const GENE_BONUS = 0.2;

export const emptyGenes = () => Object.fromEntries(GENE_KEYS.map((k) => [k, 0]));

export function multiplier(genes) {
  let n = 0;
  for (const k of GENE_KEYS) n += genes[k] || 0;
  return 1 + n * GENE_BONUS;
}

export const power = (mass, genes) => Math.max(0, Math.round(mass * multiplier(genes)));

/** Körpergröße aus der Masse (Kubikwurzel, damit es nicht explodiert). */
export const sizeOf = (mass) => 0.55 + 0.33 * Math.cbrt(Math.max(1, mass));

/** Deterministischer Zufall pro Level. */
export function rng(seed) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

/** Wendet einen Tor-Effekt an. Gibt {mass, genes, label} zurück (ohne die Eingaben zu verändern). */
export function applyGate(effect, mass, genes) {
  const g = { ...genes };
  let m = mass;
  switch (effect.t) {
    case 'add': m += effect.v; break;
    case 'sub': m -= effect.v; break;
    case 'mul': m *= effect.v; break;
    case 'div': m /= effect.v; break;
    case 'gene':
      if (g[effect.g] < GENES[effect.g].max) g[effect.g]++;
      else m += 12; // schon voll ausgebaut -> Masse als Trost
      break;
  }
  return { mass: Math.max(0, m), genes: g };
}

export function gateLabel(effect) {
  switch (effect.t) {
    case 'add': return `+${effect.v}`;
    case 'sub': return `−${effect.v}`;
    case 'mul': return `×${effect.v}`;
    case 'div': return `÷${effect.v}`;
    case 'gene': return GENES[effect.g].name;
  }
  return '?';
}

export const isGood = (e) => e.t === 'add' || e.t === 'gene' || (e.t === 'mul' && e.v >= 1);

/** Schaden durch ein Hindernis (Anteil der Masse). Panzer schützt. */
export const obstacleDamage = (genes, armorUpgrade = 0) => Math.max(0.1, 0.3 - genes.armor * 0.05 - armorUpgrade * 0.03);

/** Kampf gegen kleinere Monster unterwegs. */
export function eatResult(playerPower, enemyPower, mass) {
  if (playerPower >= enemyPower) return { win: true, mass: mass + enemyPower * 0.3 };
  return { win: false, mass: mass - enemyPower * 0.45 };
}

/**
 * Erzeugt die Strecke eines Levels.
 * Liefert {length, events, boss}. Jedes Event hat z (Position entlang der Strecke) und type.
 */
export function makeLevel(level) {
  const r = rng(level * 7919 + 13);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const length = Math.min(520, 260 + level * 18);
  const events = [];

  // Simulation des besten Spielers, um den Boss fair einzustellen
  let simMass = START_MASS, simGenes = emptyGenes();
  const simPower = () => power(simMass, simGenes);

  let z = 26;
  let slot = 0;
  while (z < length - 30) {
    const kind = slot % 4 === 0 ? 'gates' : pick(['orbs', 'orbs', 'enemy', 'obstacle', 'gates', 'enemy']);
    slot++;
    if (kind === 'gates') {
      const goodOpts = [
        () => ({ t: 'add', v: pick([8, 10, 15, 20, 25]) + level * 2 }),
        () => ({ t: 'mul', v: pick([1.5, 1.5, 2]) }),
        () => ({ t: 'gene', g: pick(GENE_KEYS) }),
        () => ({ t: 'gene', g: pick(GENE_KEYS) }),
      ];
      const badOpts = [
        () => ({ t: 'sub', v: pick([5, 10, 15]) + level }),
        () => ({ t: 'div', v: 2 }),
        () => ({ t: 'mul', v: 0.5 }),
      ];
      const a = pick(goodOpts)();
      const b = r() < 0.55 ? pick(badOpts)() : pick(goodOpts)();
      const swap = r() < 0.5;
      const gate = { z, type: 'gates', left: swap ? b : a, right: swap ? a : b };
      events.push(gate);
      // beste Wahl simulieren
      const oa = applyGate(gate.left, simMass, simGenes), ob = applyGate(gate.right, simMass, simGenes);
      const best = power(oa.mass, oa.genes) >= power(ob.mass, ob.genes) ? oa : ob;
      simMass = best.mass; simGenes = best.genes;
      z += 30;
    } else if (kind === 'orbs') {
      const count = 6 + Math.floor(r() * 5);
      const x0 = (r() * 2 - 1) * (TRACK_HALF - 1.5);
      const x1 = (r() * 2 - 1) * (TRACK_HALF - 1.5);
      const orbs = [];
      for (let i = 0; i < count; i++) {
        const t = i / (count - 1);
        orbs.push({ x: x0 + (x1 - x0) * (t * t * (3 - 2 * t)), z: z + i * 2.2 });
      }
      events.push({ z, type: 'orbs', orbs, value: 2 });
      simMass += count * 2;
      z += count * 2.2 + 12;
    } else if (kind === 'enemy') {
      // zwei Gegner: einer fressbar, einer zu stark
      const p = simPower();
      const weakX = (r() < 0.5 ? -1 : 1) * (2 + r() * 2.5);
      const strongX = -Math.sign(weakX) * (2 + r() * 2.5);
      const weak = { x: weakX, power: Math.max(3, Math.round(p * (0.35 + r() * 0.35))), genes: randomGenes(r, 1 + Math.floor(level / 3)) };
      const strong = { x: strongX, power: Math.round(p * (1.4 + r() * 0.6) + 5), genes: randomGenes(r, 2 + Math.floor(level / 2)) };
      events.push({ z, type: 'enemy', ...weak, skin: Math.floor(r() * 4) });
      if (r() < 0.75) events.push({ z: z + 0.5, type: 'enemy', ...strong, skin: Math.floor(r() * 4) });
      simMass += weak.power * 0.3;
      z += 26;
    } else {
      const k = pick(['blade', 'hammer', 'spikes']);
      if (k === 'blade') events.push({ z, type: 'blade', side: pick([-1, 1]) });
      else if (k === 'hammer') events.push({ z, type: 'hammer', phase: r() * Math.PI * 2 });
      else events.push({ z, type: 'spikes', lane: pick([-1, 0, 1]), phase: r() * 3 });
      z += 24;
    }
  }

  const best = simPower();
  const difficulty = Math.min(0.92, 0.44 + level * 0.016);
  const boss = {
    power: Math.max(20, Math.round(best * difficulty)),
    genes: randomGenes(r, 4 + Math.min(8, level)),
    skin: level % 4,
  };
  return { length, events, boss, best };
}

function randomGenes(r, count) {
  const g = emptyGenes();
  for (let i = 0; i < count * 3 && count > 0; i++) {
    const k = GENE_KEYS[Math.floor(r() * GENE_KEYS.length)];
    if (g[k] < GENES[k].max) { g[k]++; count--; }
  }
  return g;
}

/** Masse, die ein Gegner mit gegebener Kraft optisch haben soll. */
export const massForPower = (p, genes) => p / multiplier(genes);

/** Münzen nach einem gewonnenen Level. */
export const coinsFor = (level, finalPower) => 20 + level * 10 + Math.round(finalPower / 4);

/** Shop-Upgrades: Kosten steigen pro Stufe. */
export const UPGRADES = {
  mass:  { name: 'Start-Masse',   desc: '+5 Masse beim Start',        base: 60,  max: 20 },
  orb:   { name: 'DNA-Wert',      desc: '+1 Masse pro DNA-Kugel',     base: 80,  max: 10 },
  armor: { name: 'Dicke Haut',    desc: 'weniger Schaden durch Fallen', base: 100, max: 3 },
};
export const upgradeCost = (k, lvl) => Math.round(UPGRADES[k].base * Math.pow(1.6, lvl));
