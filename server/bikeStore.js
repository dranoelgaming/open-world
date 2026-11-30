// Persistente Daten für Mountainbike 3D (SQLite, lokal und im Durable Object).
//   sql = { all(query, ...params) -> rows[], run(query, ...params) }
export const BIKE_SCHEMA = [
  'CREATE TABLE IF NOT EXISTS bike_bans (name TEXT PRIMARY KEY, banned_at INTEGER NOT NULL, banned_by TEXT)',
  `CREATE TABLE IF NOT EXISTS bike_players (
    name TEXT PRIMARY KEY, display TEXT NOT NULL, color TEXT,
    points INTEGER NOT NULL DEFAULT 0, combos INTEGER NOT NULL DEFAULT 0, laps INTEGER NOT NULL DEFAULT 0,
    joins INTEGER NOT NULL DEFAULT 0, playtime_s REAL NOT NULL DEFAULT 0, first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS bike_records (
    track INTEGER NOT NULL, name TEXT NOT NULL, display TEXT NOT NULL,
    best_combo INTEGER NOT NULL DEFAULT 0, combo_tricks TEXT, best_lap REAL, updated INTEGER NOT NULL,
    PRIMARY KEY (track, name))`,
];

export function createBikeStore(sql) {
  for (const q of BIKE_SCHEMA) sql.run(q);
  const ensure = (track, name, display) => sql.run(
    'INSERT INTO bike_records (track, name, display, updated) VALUES (?, ?, ?, ?) ON CONFLICT(track, name) DO UPDATE SET display = excluded.display',
    track, name.toLowerCase(), display, Date.now());
  return {
    isBanned: (name) => sql.all('SELECT 1 FROM bike_bans WHERE name = ?', name).length > 0,
    addBan: (name, by) => sql.run('INSERT OR REPLACE INTO bike_bans (name, banned_at, banned_by) VALUES (?, ?, ?)', name, Date.now(), by),
    removeBan: (name) => sql.run('DELETE FROM bike_bans WHERE name = ?', name),
    joinPlayer(p) {
      const now = Date.now();
      sql.run(`INSERT INTO bike_players (name, display, color, joins, first_seen, last_seen) VALUES (?, ?, ?, 1, ?, ?)
        ON CONFLICT(name) DO UPDATE SET display = excluded.display, color = excluded.color, joins = joins + 1, last_seen = excluded.last_seen`,
      p.name.toLowerCase(), p.name, p.color, now, now);
      p.joinedAt = now;
      const r = sql.all('SELECT points, combos, laps, joins FROM bike_players WHERE name = ?', p.name.toLowerCase())[0];
      return r ? { points: r.points, combos: r.combos, laps: r.laps, joins: r.joins } : null;
    },
    leavePlayer(p) {
      const now = Date.now();
      sql.run('UPDATE bike_players SET playtime_s = playtime_s + ?, last_seen = ? WHERE name = ?', (now - (p.joinedAt || now)) / 1000, now, p.name.toLowerCase());
    },
    /** Speichert eine Combo. best = persönlicher Rekord auf der Strecke, record = Streckenrekord. */
    recordCombo(track, display, score, tricks) {
      const name = display.toLowerCase();
      ensure(track, name, display);
      const [top] = sql.all('SELECT MAX(best_combo) AS m FROM bike_records WHERE track = ?', track);
      const [mine] = sql.all('SELECT best_combo FROM bike_records WHERE track = ? AND name = ?', track, name);
      const best = score > (mine?.best_combo || 0);
      if (best) sql.run('UPDATE bike_records SET best_combo = ?, combo_tricks = ?, updated = ? WHERE track = ? AND name = ?', score, tricks.join(','), Date.now(), track, name);
      sql.run('UPDATE bike_players SET points = points + ?, combos = combos + 1 WHERE name = ?', score, name);
      const [tot] = sql.all('SELECT points FROM bike_players WHERE name = ?', name);
      return { best, record: score > (top?.m || 0), total: tot?.points || 0 };
    },
    recordLap(track, display, time) {
      const name = display.toLowerCase();
      ensure(track, name, display);
      const [top] = sql.all('SELECT MIN(best_lap) AS m FROM bike_records WHERE track = ? AND best_lap IS NOT NULL', track);
      const [mine] = sql.all('SELECT best_lap FROM bike_records WHERE track = ? AND name = ?', track, name);
      const best = mine?.best_lap == null || time < mine.best_lap;
      if (best) sql.run('UPDATE bike_records SET best_lap = ?, updated = ? WHERE track = ? AND name = ?', time, Date.now(), track, name);
      sql.run('UPDATE bike_players SET laps = laps + 1 WHERE name = ?', name);
      return { best, record: top?.m == null || time < top.m };
    },
    board: (track) => ({
      combos: sql.all('SELECT display, best_combo, combo_tricks FROM bike_records WHERE track = ? AND best_combo > 0 ORDER BY best_combo DESC LIMIT 10', track),
      laps: sql.all('SELECT display, best_lap FROM bike_records WHERE track = ? AND best_lap IS NOT NULL ORDER BY best_lap ASC LIMIT 10', track),
      points: sql.all('SELECT display, points FROM bike_players WHERE points > 0 ORDER BY points DESC LIMIT 10'),
    }),
  };
}
