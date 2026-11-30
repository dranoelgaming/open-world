// Persistente Spieldaten (SQLite). Funktioniert mit node:sqlite (lokal) und
// Cloudflare Durable Objects (ctx.storage.sql) über einen kleinen Adapter:
//   sql = { all(query, ...params) -> rows[], run(query, ...params) }

export const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS bans (name TEXT PRIMARY KEY, banned_at INTEGER NOT NULL, banned_by TEXT)',
  `CREATE TABLE IF NOT EXISTS players (
    name TEXT PRIMARY KEY, display TEXT NOT NULL, color TEXT, mode TEXT,
    x REAL, y REAL, z REAL,
    playtime_s REAL NOT NULL DEFAULT 0, distance_m REAL NOT NULL DEFAULT 0, joins INTEGER NOT NULL DEFAULT 0,
    first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL)`,
];

export function createStore(sql) {
  for (const q of SCHEMA) sql.run(q);
  return {
    loadWorld(defaults) {
      const [row] = sql.all('SELECT value FROM settings WHERE key = ?', 'world');
      if (!row) return defaults;
      try { return { ...defaults, ...JSON.parse(row.value) }; } catch { return defaults; }
    },
    saveWorld: (world) => sql.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', 'world', JSON.stringify(world)),
    loadBans: () => sql.all('SELECT name FROM bans ORDER BY banned_at').map((r) => r.name),
    addBan: (name, by) => sql.run('INSERT OR REPLACE INTO bans (name, banned_at, banned_by) VALUES (?, ?, ?)', name, Date.now(), by),
    removeBan: (name) => sql.run('DELETE FROM bans WHERE name = ?', name),
    getPlayer: (name) => sql.all('SELECT * FROM players WHERE name = ?', name)[0],
    joinPlayer: (p) => sql.run(`INSERT INTO players (name, display, color, mode, joins, first_seen, last_seen) VALUES (?, ?, ?, ?, 1, ?, ?)
      ON CONFLICT(name) DO UPDATE SET display = excluded.display, color = excluded.color, joins = joins + 1, last_seen = excluded.last_seen`,
      p.name.toLowerCase(), p.name, p.color, p.mode, Date.now(), Date.now()),
    /** Speichert Position und addiert seit dem letzten Speichern gesammelte Spielzeit/Strecke. */
    savePlayer(p) {
      const now = Date.now();
      sql.run('UPDATE players SET mode = ?, x = ?, y = ?, z = ?, playtime_s = playtime_s + ?, distance_m = distance_m + ?, last_seen = ? WHERE name = ?',
        p.mode, p.pos[0], p.pos[1], p.pos[2], (now - p.savedAt) / 1000, p.distSinceSave, now, p.name.toLowerCase());
      p.savedAt = now; p.distSinceSave = 0;
    },
    topPlayers: () => sql.all('SELECT display, playtime_s, distance_m, joins, last_seen FROM players ORDER BY playtime_s DESC LIMIT 50'),
  };
}
