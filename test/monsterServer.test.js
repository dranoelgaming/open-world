// Monster Morph online: Lobby, Rennen, Plausibilitätsprüfung, Ergebnis und Bestenliste über einen Neustart.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { makeLevel } from '../shared/monster.js';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const running = new Set();
process.on('exit', () => running.forEach((p) => p.kill('SIGKILL')));

function startServer() {
  const proc = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: '0', DATA_DIR: dataDir, ADMIN_PASSWORD: 'pw', MM_FAST: '1' } });
  return new Promise((resolve, reject) => {
    running.add(proc); proc.on('exit', () => running.delete(proc));
    proc.stdout.on('data', (d) => { const m = /localhost:(\d+)/.exec(d); if (m) resolve({ proc, port: +m[1] }); });
    proc.on('exit', (c) => reject(new Error('Server beendet: ' + c)));
  });
}
const stopServer = ({ proc }) => new Promise((r) => { proc.removeAllListeners('exit'); proc.on('exit', r); proc.kill('SIGTERM'); });

async function join(port, name, level = 3) {
  const ws = new WebSocket(`ws://localhost:${port}/monster-ws`);
  const inbox = [];
  ws.on('message', (d) => inbox.push(JSON.parse(d)));
  await new Promise((r) => ws.on('open', r));
  ws.json = (m) => ws.send(JSON.stringify(m));
  ws.wait = async (types, ms = 4000, pred = () => true) => {
    const list = [].concat(types);
    for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) {
      const i = inbox.findIndex((m) => list.includes(m.t) && pred(m)); if (i >= 0) return inbox.splice(i, 1)[0];
    }
    throw new Error(`${name}: keine Nachricht "${list}"`);
  };
  ws.json({ t: 'join', name, skin: 1, level });
  return { ws, first: await ws.wait(['welcome', 'error']) };
}

test('Monster Morph online: Lobby, Rennen, Ergebnis, Neustart', { timeout: 60000 }, async (t) => {
  t.after(() => running.forEach((p) => p.kill('SIGKILL')));
  let srv = await startServer();

  const admin = await join(srv.port, 'dranoelgaming');
  assert.equal(admin.first.t, 'error', 'Admin-Name ist geschützt');
  admin.ws.close();

  const a = await join(srv.port, 'Anna', 3), b = await join(srv.port, 'Ben', 5);
  assert.equal(a.first.t, 'welcome');
  const dup = await join(srv.port, 'anna');
  assert.equal(dup.first.t, 'error', 'Name doppelt');
  dup.ws.close();

  a.ws.json({ t: 'queue', skin: 2, level: 3 });
  const l1 = await a.ws.wait('lobby');
  assert.equal(l1.players.length, 1); assert.equal(l1.startIn, null);
  b.ws.json({ t: 'queue', skin: 0, level: 5 });
  const l2 = await b.ws.wait('lobby');
  assert.equal(l2.players.length, 2); assert.ok(l2.startIn > 0, 'Countdown läuft');

  const start = await a.ws.wait('start', 5000);
  await b.ws.wait('start', 5000);
  assert.ok(start.level === 3 || start.level === 5);
  const L = makeLevel(start.level);
  await sleep(start.in + 50);

  // Schummeln: absurde Masse und Gene werden begrenzt
  a.ws.json({ t: 'state', z: 20, x: 99, m: 1e9, g: [9, 9, 9, 9, 9, 9], a: 0 });
  b.ws.json({ t: 'state', z: 15, x: -1, m: 30, g: [1, 0, 0, 0, 0, 0], a: 0 });
  const snap = await a.ws.wait('snap', 3000, (m) => m.p.some((p) => p[1] > 0));
  const pa = snap.p.find((p) => p[0] === a.first.id);
  assert.ok(pa[2] <= 6, 'x begrenzt');
  assert.deepEqual(pa[4], [3, 3, 3, 2, 2, 2], 'Gene begrenzt');
  assert.ok(pa[3] * 2.5 <= L.best * 1.25 + 21, 'Masse begrenzt');

  // Ziel zu früh melden zählt nicht
  b.ws.json({ t: 'finish' });
  await sleep(200);
  a.ws.json({ t: 'state', z: L.length + 1, x: 0, m: 20, g: [3, 3, 3, 2, 2, 2], a: 0 });
  await sleep(250);
  a.ws.json({ t: 'finish' });
  const fin = await b.ws.wait('finished');
  assert.equal(fin.name, 'Anna');
  b.ws.json({ t: 'dead' });
  const res = await a.ws.wait('results', 4000);
  assert.equal(res.results[0].name, 'Anna'); assert.equal(res.results[0].place, 1);
  assert.equal(res.results[1].name, 'Ben'); assert.equal(res.results[1].finished, false);
  assert.equal(res.board[0].display, 'Anna');
  const st = await a.ws.wait('stats');
  assert.equal(st.stats.wins, 1);

  // Neuer Raum: alleine wartet man
  a.ws.json({ t: 'queue', skin: 2, level: 4 });
  assert.equal((await a.ws.wait('lobby', 3000, (m) => m.room !== l1.room)).players.length, 1);
  a.ws.json({ t: 'leave' });

  a.ws.close(); b.ws.close();
  await stopServer(srv);
  srv = await startServer();
  const c = await join(srv.port, 'Anna');
  assert.equal(c.first.stats.wins, 1, 'Siege bleiben nach Neustart');
  assert.equal(c.first.board[0].display, 'Anna');
  c.ws.close();
  await stopServer(srv);
});
