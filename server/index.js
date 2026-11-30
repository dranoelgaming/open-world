// Lokaler Server (Node.js): liefert die Dateien aus und verbindet WebSockets mit der Spiellogik.
import express from 'express';
import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { ADMIN_NAME } from '../shared/world.js';
import { openDb } from './db.js';
import { createGame } from './game.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 3000);
const store = openDb(process.env.DATA_DIR || path.join(root, 'data'));

let adminPassword = process.env.ADMIN_PASSWORD;
if (!adminPassword) {
  adminPassword = crypto.randomBytes(6).toString('hex');
  console.log(`[admin] Kein ADMIN_PASSWORD gesetzt. Einmal-Passwort für "${ADMIN_NAME}": ${adminPassword}`);
}
const game = createGame({ store, adminPassword });

const app = express();
app.get('/health', (_req, res) => res.send('ok'));
app.use(express.static(path.join(root, 'public')));
app.use('/shared', express.static(path.join(root, 'shared')));
app.use('/lib/babylonjs', express.static(path.join(root, 'node_modules/babylonjs')));
app.use('/lib/babylonjs-materials', express.static(path.join(root, 'node_modules/babylonjs-materials')));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, maxPayload: 16 * 1024 });
wss.on('connection', (ws) => {
  const c = game.connect({
    send: (s) => ws.readyState === 1 && ws.send(s),
    close: () => ws.close(),
  });
  ws.on('message', (data, isBinary) => c.onMessage(isBinary ? data : data.toString()));
  ws.on('close', () => c.onClose());
});

function shutdown() { game.stop(); store.close(); process.exit(0); }
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

server.listen(PORT, () => console.log(`Server läuft auf http://localhost:${server.address().port}`));
