// Lokale Datenbank-Dateien über das in Node.js eingebaute SQLite.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { createStore } from './store.js';
import { createBikeStore } from './bikeStore.js';
import { createMonsterStore } from './monsterStore.js';
import { createAdminStore } from './adminCheck.js';

function openSqlite(dataDir, file, create) {
  fs.mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, file));
  db.exec('PRAGMA journal_mode = WAL');
  const store = create({
    all: (q, ...p) => db.prepare(q).all(...p),
    run: (q, ...p) => db.prepare(q).run(...p),
  });
  store.close = () => db.close();
  return store;
}

export const openDb = (dataDir) => openSqlite(dataDir, 'game.db', createStore);
export const openBikeDb = (dataDir) => openSqlite(dataDir, 'bike.db', createBikeStore);
export const openMonsterDb = (dataDir) => openSqlite(dataDir, 'monster.db', createMonsterStore);
export const openAdminDb = (dataDir) => openSqlite(dataDir, 'admin.db', createAdminStore);
