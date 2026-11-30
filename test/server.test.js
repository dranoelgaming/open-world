// Startet den echten Server zweimal mit derselben Datenbank und prüft, dass Daten erhalten bleiben.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const PASSWORD = 'ci-test-pw';
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function startServer() {
  const proc = spawn(process.execPath, ['server/index.js'], {
    env: { ...process.env, PORT: '0', DATA_DIR: dataDir, ADMIN_PASSWORD: PASSWORD },
  });
  return new Promise((resolve, reject) => {
    running.add(proc); proc.on('exit', () => running.delete(proc));
    proc.stdout.on('data', (d) => { const m = /localhost:(\d+)/.exec(d); if (m) resolve({ proc, port: +m[1] }); });
    proc.on('exit', (c) => reject(new Error('Server beendet: ' + c)));
  });
}
const stopServer = ({ proc }) => new Promise((r) => { proc.removeAllListeners('exit'); proc.on('exit', r); proc.kill('SIGTERM'); });

/** Verbindet einen Client und sammelt Nachrichten. */
async function join(port, name, password) {
  const ws = new WebSocket(`ws://localhost:${port}`);
  const inbox = [];
  ws.on('message', (d) => inbox.push(JSON.parse(d)));
  await new Promise((r) => ws.on('open', r));
  ws.json = (m) => ws.send(JSON.stringify(m));
  ws.wait = async (types, ms = 3000) => {
    const list = [].concat(types);
    for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) {
      const i = inbox.findIndex((m) => list.includes(m.t)); if (i >= 0) return inbox.splice(i, 1)[0];
    }
    throw new Error(`${name}: keine Nachricht "${list}"`);
  };
  ws.json({ t: 'join', name, password, color: '#123456' });
  const first = await ws.wait(['welcome', 'error']);
  return { ws, first };
}

const running = new Set();
process.on('exit', () => running.forEach((p) => p.kill('SIGKILL')));

test('Daten überleben einen Server-Neustart', async (t) => {
  t.after(() => running.forEach((p) => p.kill('SIGKILL')));
  let srv = await startServer();

  const bad = await join(srv.port, 'dranoelgaming', 'falsch');
  assert.equal(bad.first.t, 'error', 'falsches Admin-Passwort muss abgelehnt werden');
  bad.ws.close();

  const admin = await join(srv.port, 'dranoelgaming', PASSWORD);
  assert.equal(admin.first.admin, true);
  const bob = await join(srv.port, 'Bob', '');
  assert.equal(bob.first.admin, false);
  const evil = await join(srv.port, 'Evil', '');

  // Bob fährt ein Stück
  let [x, y, z] = bob.first.pos;
  for (let i = 0; i < 5; i++) { await sleep(120); z += 3; bob.ws.json({ t: 'state', p: [x, y, z], r: [0, 0, 0], s: 20 }); }
  await sleep(200);

  // Nicht-Admins dürfen nichts steuern
  bob.ws.json({ t: 'admin', cmd: 'world', world: { weather: 'fog' } });
  assert.equal((await bob.ws.wait('error')).text, 'Keine Admin-Rechte.');

  admin.ws.json({ t: 'admin', cmd: 'world', world: { weather: 'rain', time: 21 } });
  await admin.ws.wait('world');
  admin.ws.json({ t: 'admin', cmd: 'ban', id: evil.first.id });
  await evil.ws.wait('kicked');

  bob.ws.close(); admin.ws.close();
  await sleep(300);
  await stopServer(srv);

  // ---- Neustart ----
  srv = await startServer();
  const admin2 = await join(srv.port, 'dranoelgaming', PASSWORD);
  assert.equal(admin2.first.world.weather, 'rain', 'Wetter gespeichert');
  assert.equal(admin2.first.world.time >= 21 && admin2.first.world.time < 21.2, true, 'Uhrzeit gespeichert');

  const bob2 = await join(srv.port, 'Bob', '');
  assert.ok(Math.abs(bob2.first.pos[2] - z) < 0.01 && Math.abs(bob2.first.pos[0] - x) < 0.01, 'Bob startet an letzter Position');

  const evil2 = await join(srv.port, 'Evil', '');
  assert.equal(evil2.first.t, 'error'); assert.match(evil2.first.text, /gebannt/);

  admin2.ws.json({ t: 'admin', cmd: 'stats' });
  const stats = await admin2.ws.wait('stats');
  const b = stats.list.find((p) => p.display === 'Bob');
  assert.equal(b.joins, 2); assert.ok(b.distance_m >= 14, 'Strecke gezählt: ' + b.distance_m);

  admin2.ws.close(); bob2.ws.close();
  await stopServer(srv);
  fs.rmSync(dataDir, { recursive: true, force: true });
});
