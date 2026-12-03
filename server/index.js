// Lokaler Server (Node.js): liefert die Dateien aus und verbindet WebSockets mit der Spiellogik.
import express from 'express';
import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { ADMIN_NAME } from '../shared/world.js';
import { openDb, openBikeDb, openMonsterDb, openAdminDb } from './db.js';
import { createGame } from './game.js';
import { createBikeGame } from './bike.js';
import { createMonsterGame } from './monster.js';
import { externalAssetUrl } from '../shared/assets.js';
import { createAdminService } from './adminCheck.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 3000);
const dataDir = process.env.DATA_DIR || path.join(root, 'data');
const store = openDb(dataDir);
const bikeStore = openBikeDb(dataDir);
const monsterStore = openMonsterDb(dataDir);

let adminPassword = process.env.ADMIN_PASSWORD;
if (!adminPassword) {
  adminPassword = crypto.randomBytes(6).toString('hex');
  console.log(`[admin] Kein ADMIN_PASSWORD gesetzt. Einmal-Passwort für "${ADMIN_NAME}": ${adminPassword}`);
}
const game = createGame({ store, adminPassword });
const bike = createBikeGame({ store: bikeStore, adminPassword });
const monster = createMonsterGame({ store: monsterStore, adminPassword, fast: process.env.MM_FAST === '1' });

const app = express();
app.get('/health', (_req, res) => res.send('ok'));
// Admin-Login für Fahrrad- und Skate-Simulator
const adminService = createAdminService({ adminPassword, store: openAdminDb(dataDir) });
app.post('/api/admin', express.json({ limit: '2kb' }), async (req, res) => {
  const r = await adminService(req.ip || 'x', req.body);
  res.status(r.status).json(r.body);
});
app.use(express.static(path.join(root, 'public')));
app.use('/shared', express.static(path.join(root, 'shared')));
app.use('/lib/babylonjs', express.static(path.join(root, 'node_modules/babylonjs')));
app.use('/lib/babylonjs-materials', express.static(path.join(root, 'node_modules/babylonjs-materials')));
app.use('/lib/babylonjs-loaders', express.static(path.join(root, 'node_modules/babylonjs-loaders')));
// Externe Assets (Automodell, Poly-Haven-Texturen) über den eigenen Server, mit Cache
const assetCache = new Map();
app.get(/^\/ext\/(.+)$/, async (req, res) => {
  const url = externalAssetUrl(req.params[0]);
  if (!url) return res.status(404).end();
  try {
    let hit = assetCache.get(url);
    if (!hit) {
      const r = await fetch(url);
      if (!r.ok) return res.status(r.status).end();
      hit = { type: r.headers.get('content-type'), body: Buffer.from(await r.arrayBuffer()) };
      assetCache.set(url, hit);
    }
    res.set('content-type', hit.type).set('cache-control', 'public, max-age=86400').send(hit.body);
  } catch (e) { res.status(502).send(String(e)); }
});

const server = http.createServer(app);
// /bike-ws -> Mountainbike 3D, /monster-ws -> Monster Morph, alles andere -> Open World
const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
server.on('upgrade', (req, socket, head) => {
  const p = new URL(req.url, 'http://x').pathname;
  const target = p === '/bike-ws' ? bike : p === '/monster-ws' ? monster : game;
  wss.handleUpgrade(req, socket, head, (ws) => {
    const c = target.connect({
      send: (s) => ws.readyState === 1 && ws.send(s),
      close: () => ws.close(),
    });
    ws.on('message', (data, isBinary) => c.onMessage(isBinary ? data : data.toString()));
    ws.on('close', () => c.onClose());
  });
});

function shutdown() { game.stop(); bike.stop(); monster.stop(); store.close(); bikeStore.close(); monsterStore.close(); process.exit(0); }
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

server.listen(PORT, () => console.log(`Server läuft auf http://localhost:${server.address().port}`));
