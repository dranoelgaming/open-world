// Persistente Daten für Blitzfeld (SQLite, lokal und im Durable Object).
//   sql = { all(query, ...params) -> rows[], run(query, ...params) }
export const ARENA_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS ar_players (
    name TEXT PRIMARY KEY, display TEXT NOT NULL,
    matches INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0,
    kills INTEGER NOT NULL DEFAULT 0, deaths INTEGER NOT NULL DEFAULT 0,
    best_kills INTEGER NOT NULL DEFAULT 0, last_seen INTEGER NOT NULL)`,
  'CREATE TABLE IF NOT EXISTS ar_bans (name TEXT PRIMARY KEY, banned_at INTEGER NOT NULL, banned_by TEXT)',
];

export function createArenaStore(sql) {
  for (const q of ARENA_SCHEMA) sql.run(q);
  const touch = (display) => sql.run(`INSERT INTO ar_players (name, display, last_seen) VALUES (?, ?, ?)
    ON CONFLICT(name) DO UPDATE SET display = excluded.display, last_seen = excluded.last_seen`, display.toLowerCase(), display, Date.now());
  return {
    touch,
    /** Speichert das Ergebnis einer Runde. */
    recordMatch(display, kills, deaths, win) {
      touch(display);
      sql.run(`UPDATE ar_players SET matches = matches + 1, wins = wins + ?, kills = kills + ?, deaths = deaths + ?,
        best_kills = MAX(best_kills, ?) WHERE name = ?`, win ? 1 : 0, kills, deaths, kills, display.toLowerCase());
    },
    stats(display) {
      const [r] = sql.all('SELECT matches, wins, kills, deaths, best_kills FROM ar_players WHERE name = ?', display.toLowerCase());
      return r ? { matches: r.matches, wins: r.wins, kills: r.kills, deaths: r.deaths, best: r.best_kills } : { matches: 0, wins: 0, kills: 0, deaths: 0, best: 0 };
    },
    board: () => sql.all('SELECT display, wins, kills, deaths, matches FROM ar_players WHERE matches > 0 ORDER BY wins DESC, kills DESC LIMIT 10'),
    isBanned: (name) => sql.all('SELECT 1 FROM ar_bans WHERE name = ?', name.toLowerCase()).length > 0,
    addBan: (name, by) => sql.run('INSERT OR REPLACE INTO ar_bans (name, banned_at, banned_by) VALUES (?, ?, ?)', name.toLowerCase(), Date.now(), by),
    removeBan: (name) => sql.run('DELETE FROM ar_bans WHERE name = ?', name.toLowerCase()),
    bans: () => sql.all('SELECT name FROM ar_bans ORDER BY banned_at DESC LIMIT 50').map((r) => r.name),
  };
}
