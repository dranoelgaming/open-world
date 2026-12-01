// Persistente Daten für Monster Morph online (SQLite, lokal und im Durable Object).
//   sql = { all(query, ...params) -> rows[], run(query, ...params) }
export const MONSTER_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS mm_players (
    name TEXT PRIMARY KEY, display TEXT NOT NULL,
    races INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0, podiums INTEGER NOT NULL DEFAULT 0,
    best_power INTEGER NOT NULL DEFAULT 0, last_seen INTEGER NOT NULL)`,
];

export function createMonsterStore(sql) {
  for (const q of MONSTER_SCHEMA) sql.run(q);
  return {
    /** Speichert ein Rennergebnis. place beginnt bei 1. */
    recordRace(display, place, power) {
      const name = display.toLowerCase(), now = Date.now();
      sql.run(`INSERT INTO mm_players (name, display, last_seen) VALUES (?, ?, ?)
        ON CONFLICT(name) DO UPDATE SET display = excluded.display, last_seen = excluded.last_seen`, name, display, now);
      sql.run(`UPDATE mm_players SET races = races + 1, wins = wins + ?, podiums = podiums + ?, best_power = MAX(best_power, ?) WHERE name = ?`,
        place === 1 ? 1 : 0, place <= 3 ? 1 : 0, Math.round(power), name);
    },
    stats(display) {
      const [r] = sql.all('SELECT races, wins, podiums, best_power FROM mm_players WHERE name = ?', display.toLowerCase());
      return r ? { races: r.races, wins: r.wins, podiums: r.podiums, best: r.best_power } : { races: 0, wins: 0, podiums: 0, best: 0 };
    },
    board: () => sql.all('SELECT display, wins, races, best_power FROM mm_players WHERE races > 0 ORDER BY wins DESC, best_power DESC LIMIT 10'),
  };
}
