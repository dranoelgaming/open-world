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

async function join(port, name, level = 3, password = '') {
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
  ws.json({ t: 'join', name, skin: 1, level, password });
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

test('Monster Morph online: Admin-Werkzeuge, Bann, Chat und Münzen verschenken', { timeout: 60000 }, async (t) => {
  t.after(() => running.forEach((p) => p.kill('SIGKILL')));
  let srv = await startServer();
  const adm = await join(srv.port, 'dranoelgaming', 3, 'pw');
  assert.equal(adm.first.t, 'welcome'); assert.equal(adm.first.admin, true);
  const cara = await join(srv.port, 'Cara'), dan = await join(srv.port, 'Dan');
  assert.equal(cara.first.admin, false);
  await cara.ws.wait('who', 3000, (m) => m.players.length === 3);

  // Chat geht an alle, normale Spieler dürfen keine Admin-Befehle
  cara.ws.json({ t: 'chat', text: 'Hallo!' });
  assert.equal((await dan.ws.wait('chat', 3000, (m) => m.from === 'Cara')).text, 'Hallo!');
  cara.ws.json({ t: 'chat', text: '/ban Dan' });
  await sleep(300);
  dan.ws.json({ t: 'chat', text: 'noch da' });
  await cara.ws.wait('chat', 3000, (m) => m.from === 'Dan');

  // Geschenk an einen Online-Spieler
  cara.ws.json({ t: 'gift', to: 'dan', amount: 120 });
  const ok = await cara.ws.wait('gift_ok');
  assert.equal(ok.to, 'Dan'); assert.equal(ok.amount, 120); assert.equal(ok.free, false);
  const inc = await dan.ws.wait('gift_in');
  assert.equal(inc.from, 'Cara'); assert.equal(inc.amount, 120);
  // Grenzen
  cara.ws.json({ t: 'gift', to: 'Dan', amount: 600 });
  assert.match((await cara.ws.wait('gift_fail')).text, /1 bis 500/);
  cara.ws.json({ t: 'gift', to: 'Cara', amount: 5 });
  assert.match((await cara.ws.wait('gift_fail')).text, /selbst/);
  cara.ws.json({ t: 'gift', to: 'Niemand', amount: 5 });
  assert.match((await cara.ws.wait('gift_fail')).text, /nie online/);
  cara.ws.json({ t: 'gift', to: 'Dan', amount: 500 });
  await cara.ws.wait('gift_ok');
  cara.ws.json({ t: 'chat', text: '/gift Dan 500' });
  assert.match((await cara.ws.wait('gift_fail')).text, /Tageslimit: noch 380/);

  // Admin: Münzen ohne Limit, Durchsage, Kick, Bann
  adm.ws.json({ t: 'chat', text: '/coins Dan 5000' });
  assert.equal((await dan.ws.wait('gift_in', 3000, (m) => m.amount === 5000)).admin, true);
  assert.equal((await adm.ws.wait('gift_ok')).free, true);
  adm.ws.json({ t: 'chat', text: '/say Server-Neustart gleich' });
  assert.equal((await cara.ws.wait('announce')).text, 'Server-Neustart gleich');
  adm.ws.json({ t: 'chat', text: '/kick Cara' });
  assert.match((await cara.ws.wait('kicked')).text, /gekickt/);
  await sleep(200);
  const cara2 = await join(srv.port, 'Cara');
  assert.equal(cara2.first.t, 'welcome', 'nach Kick wieder erlaubt');
  adm.ws.json({ t: 'ban', name: 'Cara' });
  assert.match((await cara2.ws.wait('kicked')).text, /gebannt/);
  await sleep(200);
  assert.equal((await join(srv.port, 'cara')).first.text, 'Du bist gebannt.');

  // Geschenk an einen Offline-Spieler wird beim nächsten Login gutgeschrieben
  dan.ws.close(); await sleep(200);
  adm.ws.json({ t: 'gift', to: 'Dan', amount: 77 });
  assert.equal((await adm.ws.wait('gift_ok', 3000, (m) => m.amount === 77)).offline, true);

  adm.ws.close();
  await stopServer(srv);
  srv = await startServer();
  assert.equal((await join(srv.port, 'Cara')).first.text, 'Du bist gebannt.', 'Bann bleibt nach Neustart');
  const dan2 = await join(srv.port, 'Dan');
  const g = await dan2.ws.wait('gift_in');
  assert.equal(g.amount, 77); assert.equal(g.offline, true);
  const adm2 = await join(srv.port, 'dranoelgaming', 3, 'pw');
  adm2.ws.json({ t: 'chat', text: '/unban Cara' });
  await adm2.ws.wait('chat', 3000, (m) => /entbannt/.test(m.text));
  assert.equal((await join(srv.port, 'Cara')).first.t, 'welcome');
  await stopServer(srv);
});
