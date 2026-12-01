// Persistente Daten für Monster Morph online (SQLite, lokal und im Durable Object).
//   sql = { all(query, ...params) -> rows[], run(query, ...params) }
export const MONSTER_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS mm_players (
    name TEXT PRIMARY KEY, display TEXT NOT NULL,
    races INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0, podiums INTEGER NOT NULL DEFAULT 0,
    best_power INTEGER NOT NULL DEFAULT 0, last_seen INTEGER NOT NULL)`,
  'CREATE TABLE IF NOT EXISTS mm_bans (name TEXT PRIMARY KEY, banned_at INTEGER NOT NULL, banned_by TEXT)',
  // Geschenke an Spieler, die gerade offline sind
  'CREATE TABLE IF NOT EXISTS mm_gifts (id INTEGER PRIMARY KEY AUTOINCREMENT, to_name TEXT NOT NULL, from_display TEXT NOT NULL, amount INTEGER NOT NULL, created INTEGER NOT NULL)',
  // verschenkte Münzen pro Tag (Obergrenze)
  'CREATE TABLE IF NOT EXISTS mm_gift_daily (name TEXT NOT NULL, day TEXT NOT NULL, sent INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (name, day))',
];

const today = () => new Date().toISOString().slice(0, 10);

export function createMonsterStore(sql) {
  for (const q of MONSTER_SCHEMA) sql.run(q);
  const touch = (display) => sql.run(`INSERT INTO mm_players (name, display, last_seen) VALUES (?, ?, ?)
    ON CONFLICT(name) DO UPDATE SET display = excluded.display, last_seen = excluded.last_seen`, display.toLowerCase(), display, Date.now());
  return {
    touch,
    known: (name) => sql.all('SELECT display FROM mm_players WHERE name = ?', name.toLowerCase())[0]?.display || null,
    /** Speichert ein Rennergebnis. place beginnt bei 1. */
    recordRace(display, place, power) {
      touch(display);
      sql.run(`UPDATE mm_players SET races = races + 1, wins = wins + ?, podiums = podiums + ?, best_power = MAX(best_power, ?) WHERE name = ?`,
        place === 1 ? 1 : 0, place <= 3 ? 1 : 0, Math.round(power), display.toLowerCase());
    },
    stats(display) {
      const [r] = sql.all('SELECT races, wins, podiums, best_power FROM mm_players WHERE name = ?', display.toLowerCase());
      return r ? { races: r.races, wins: r.wins, podiums: r.podiums, best: r.best_power } : { races: 0, wins: 0, podiums: 0, best: 0 };
    },
    board: () => sql.all('SELECT display, wins, races, best_power FROM mm_players WHERE races > 0 ORDER BY wins DESC, best_power DESC LIMIT 10'),

    isBanned: (name) => sql.all('SELECT 1 FROM mm_bans WHERE name = ?', name.toLowerCase()).length > 0,
    addBan: (name, by) => sql.run('INSERT OR REPLACE INTO mm_bans (name, banned_at, banned_by) VALUES (?, ?, ?)', name.toLowerCase(), Date.now(), by),
    removeBan: (name) => sql.run('DELETE FROM mm_bans WHERE name = ?', name.toLowerCase()),
    bans: () => sql.all('SELECT name FROM mm_bans ORDER BY banned_at DESC LIMIT 50').map((r) => r.name),

    sentToday: (name) => sql.all('SELECT sent FROM mm_gift_daily WHERE name = ? AND day = ?', name.toLowerCase(), today())[0]?.sent || 0,
    addSent(name, amount) {
      sql.run(`INSERT INTO mm_gift_daily (name, day, sent) VALUES (?, ?, ?)
        ON CONFLICT(name, day) DO UPDATE SET sent = sent + excluded.sent`, name.toLowerCase(), today(), amount);
    },
    queueGift: (to, from, amount) => sql.run('INSERT INTO mm_gifts (to_name, from_display, amount, created) VALUES (?, ?, ?, ?)', to.toLowerCase(), from, amount, Date.now()),
    /** Holt alle wartenden Geschenke ab (und löscht sie). */
    takeGifts(name) {
      const rows = sql.all('SELECT id, from_display, amount FROM mm_gifts WHERE to_name = ? ORDER BY id', name.toLowerCase());
      if (rows.length) sql.run('DELETE FROM mm_gifts WHERE to_name = ?', name.toLowerCase());
      return rows.map((r) => ({ from: r.from_display, amount: r.amount }));
    },
  };
}
