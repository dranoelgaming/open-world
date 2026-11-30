// Lokale Datenbank-Datei über das in Node.js eingebaute SQLite.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { createStore } from './store.js';

export function openDb(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'game.db'));
  db.exec('PRAGMA journal_mode = WAL');
  const store = createStore({
    all: (q, ...p) => db.prepare(q).all(...p),
    run: (q, ...p) => db.prepare(q).run(...p),
  });
  store.close = () => db.close();
  return store;
}
