// Mountainbike 3D: Räume, Snapshots, Combos, Runden und Bestenliste über einen Neustart hinweg.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { getTrack, comboScore } from '../shared/bike.js';

const PASSWORD = 'ci-test-pw';
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtb-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const running = new Set();
process.on('exit', () => running.forEach((p) => p.kill('SIGKILL')));

function startServer() {
  const proc = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: '0', DATA_DIR: dataDir, ADMIN_PASSWORD: PASSWORD } });
  return new Promise((resolve, reject) => {
    running.add(proc); proc.on('exit', () => running.delete(proc));
    proc.stdout.on('data', (d) => { const m = /localhost:(\d+)/.exec(d); if (m) resolve({ proc, port: +m[1] }); });
    proc.on('exit', (c) => reject(new Error('Server beendet: ' + c)));
  });
}
const stopServer = ({ proc }) => new Promise((r) => { proc.removeAllListeners('exit'); proc.on('exit', r); proc.kill('SIGTERM'); });

async function join(port, name, password = '') {
  const ws = new WebSocket(`ws://localhost:${port}/bike-ws`);
  const inbox = [];
  ws.on('message', (d) => inbox.push(JSON.parse(d)));
  await new Promise((r) => ws.on('open', r));
  ws.json = (m) => ws.send(JSON.stringify(m));
  ws.wait = async (types, ms = 3000, pred = () => true) => {
    const list = [].concat(types);
    for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) {
      const i = inbox.findIndex((m) => list.includes(m.t) && pred(m)); if (i >= 0) return inbox.splice(i, 1)[0];
    }
    throw new Error(`${name}: keine Nachricht "${list}"`);
  };
  ws.json({ t: 'join', name, password, color: '#123456' });
  return { ws, first: await ws.wait(['welcome', 'error']) };
}
const Q0 = [0, 0, 0, 1];

test('Mountainbike: Mehrspieler, Combos, Runden, Neustart', { timeout: 90000 }, async (t) => {
  t.after(() => running.forEach((p) => p.kill('SIGKILL')));
  let srv = await startServer();

  const bad = await join(srv.port, 'dranoelgaming', 'falsch');
  assert.equal(bad.first.t, 'error');
  bad.ws.close();

  const anna = await join(srv.port, 'Anna');
  const ben = await join(srv.port, 'Ben');
  assert.equal(anna.first.t, 'welcome');

  // Beide auf Strecke 7 (MTB-Trail mit Checkpoints)
  const tr = getTrack(7);
  anna.ws.json({ t: 'enter', track: 7 });
  const room = await anna.ws.wait('room');
  assert.equal(room.track, 7);
  ben.ws.json({ t: 'enter', track: 7 });
  await anna.ws.wait('player_join');
  const snap = await ben.ws.wait('snap', 3000, (m) => m.p.length === 2);
  assert.equal(snap.p[0].length, 12, 'id, pos(3), quat(4), speed, trick, progress, flags');

  // Combo: Server rechnet die Punkte selbst nach
  anna.ws.json({ t: 'combo', tricks: ['backflip', 'superman'], air: 1.5 });
  const ok = await anna.ws.wait('combo_ok');
  assert.equal(ok.score, comboScore(['backflip', 'superman'], 1.5));
  assert.match((await ben.ws.wait('feed')).text, /Anna: Backflip \+ Superman/);
  // Unbekannte Tricks zählen nicht
  await sleep(450);
  anna.ws.json({ t: 'combo', tricks: ['hack'], air: 1 });
  await assert.rejects(anna.ws.wait('combo_ok', 600));

  // Teleport-Schummeln wird zurückgesetzt
  const far = [tr.spawn.x - 60, 0, tr.spawn.z];
  for (let i = 0; i < 5; i++) { ben.ws.json({ t: 'state', p: far, r: Q0, s: 5 }); await sleep(30); }
  await ben.ws.wait('teleport');

  // Anna fährt die Checkpoints ab (Positionen in kleinen Schritten, wie ein echter Client)
  let pos = [tr.spawn.x, tr.spawn.y, tr.spawn.z];
  const rideTo = async (x, z) => {
    for (;;) {
      const dx = x - pos[0], dz = z - pos[2], d = Math.hypot(dx, dz);
      const k = Math.min(1, 4 / (d || 1)); // 4 m pro 105 ms ≈ 38 m/s (Grenze des Servers: 46 m/s)
      pos = [pos[0] + dx * k, 0, pos[2] + dz * k];
      anna.ws.json({ t: 'state', p: pos, r: Q0, s: 20 });
      await sleep(105);
      if (d <= 4) return;
    }
  };
  const cps = tr.checkpoints;
  for (let i = 0; i <= cps.length; i++) {
    const cp = cps[i % cps.length];
    await rideTo(cp.x, cp.z);
    anna.ws.json({ t: 'cp', i: i % cps.length });
    if (i < cps.length) await anna.ws.wait('cp');
  }
  const lap = await anna.ws.wait('lap');
  assert.ok(lap.time > 0 && lap.best, 'Runde gewertet');
  anna.ws.close(); ben.ws.close();
  await sleep(300);
  await stopServer(srv);

  // ---- Neustart: Bestenliste muss erhalten bleiben ----
  srv = await startServer();
  const anna2 = await join(srv.port, 'Anna');
  assert.equal(anna2.first.stats.points, ok.score);
  anna2.ws.json({ t: 'enter', track: 7 });
  const room2 = await anna2.ws.wait('room');
  assert.equal(room2.board.combos[0].display, 'Anna');
  assert.equal(room2.board.combos[0].best_combo, ok.score);
  assert.ok(Math.abs(room2.board.laps[0].best_lap - lap.time) < 1e-6);
  anna2.ws.close();
  await stopServer(srv);
  fs.rmSync(dataDir, { recursive: true, force: true });
});
