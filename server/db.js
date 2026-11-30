// Persistente Spieldaten in SQLite (in Node.js eingebaut, keine Zusatzpakete).
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export function openDb(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'game.db'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS bans (name TEXT PRIMARY KEY, banned_at INTEGER NOT NULL, banned_by TEXT);
    CREATE TABLE IF NOT EXISTS players (
      name TEXT PRIMARY KEY,           -- kleingeschrieben
      display TEXT NOT NULL,
      color TEXT, mode TEXT,
      x REAL, y REAL, z REAL,
      playtime_s REAL NOT NULL DEFAULT 0,
      distance_m REAL NOT NULL DEFAULT 0,
      joins INTEGER NOT NULL DEFAULT 0,
      first_seen INTEGER NOT NULL,
      last_seen INTEGER NOT NULL
    );
  `);

  const q = {
    getSetting: db.prepare('SELECT value FROM settings WHERE key = ?'),
    setSetting: db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'),
    listBans: db.prepare('SELECT name FROM bans ORDER BY banned_at'),
    addBan: db.prepare('INSERT OR REPLACE INTO bans (name, banned_at, banned_by) VALUES (?, ?, ?)'),
    delBan: db.prepare('DELETE FROM bans WHERE name = ?'),
    getPlayer: db.prepare('SELECT * FROM players WHERE name = ?'),
    joinPlayer: db.prepare(`INSERT INTO players (name, display, color, mode, joins, first_seen, last_seen) VALUES (?, ?, ?, ?, 1, ?, ?)
      ON CONFLICT(name) DO UPDATE SET display = excluded.display, color = excluded.color, joins = joins + 1, last_seen = excluded.last_seen`),
    savePlayer: db.prepare(`UPDATE players SET mode = ?, x = ?, y = ?, z = ?, playtime_s = playtime_s + ?, distance_m = distance_m + ?, last_seen = ? WHERE name = ?`),
    topPlayers: db.prepare('SELECT display, playtime_s, distance_m, joins, last_seen FROM players ORDER BY playtime_s DESC LIMIT 50'),
  };

  return {
    loadWorld(defaults) {
      const row = q.getSetting.get('world');
      if (!row) return defaults;
      try { return { ...defaults, ...JSON.parse(row.value) }; } catch { return defaults; }
    },
    saveWorld: (world) => q.setSetting.run('world', JSON.stringify(world)),
    loadBans: () => q.listBans.all().map((r) => r.name),
    addBan: (name, by) => q.addBan.run(name, Date.now(), by),
    removeBan: (name) => q.delBan.run(name),
    getPlayer: (name) => q.getPlayer.get(name),
    joinPlayer: (p) => q.joinPlayer.run(p.name.toLowerCase(), p.name, p.color, p.mode, Date.now(), Date.now()),
    /** Speichert Position und addiert seit dem letzten Speichern gesammelte Spielzeit/Strecke. */
    savePlayer(p) {
      const now = Date.now();
      q.savePlayer.run(p.mode, p.pos[0], p.pos[1], p.pos[2], (now - p.savedAt) / 1000, p.distSinceSave, now, p.name.toLowerCase());
      p.savedAt = now; p.distSinceSave = 0;
    },
    topPlayers: () => q.topPlayers.all(),
    close: () => db.close(),
  };
}
