// Blitzfeld online: Räume mit Code, Bewegungsprüfung, Treffer vom Server, Feuerrate, Bots, Admin, Bestenliste nach Neustart.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { EYE_H, WEAPONS } from '../shared/arena.js';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ar-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const running = new Set();
process.on('exit', () => running.forEach((p) => p.kill('SIGKILL')));

function startServer() {
  const proc = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: '0', DATA_DIR: dataDir, ADMIN_PASSWORD: 'pw', AR_FAST: '1' } });
  return new Promise((resolve, reject) => {
    running.add(proc); proc.on('exit', () => running.delete(proc));
    proc.stdout.on('data', (d) => { const m = /localhost:(\d+)/.exec(d); if (m) resolve({ proc, port: +m[1] }); });
    proc.on('exit', (c) => reject(new Error('Server beendet: ' + c)));
  });
}
const stopServer = ({ proc }) => new Promise((r) => { proc.removeAllListeners('exit'); proc.on('exit', r); proc.kill('SIGTERM'); });

async function join(port, name, password = '') {
  const ws = new WebSocket(`ws://localhost:${port}/arena-ws`);
  const inbox = [];
  ws.on('message', (d) => inbox.push(JSON.parse(d)));
  await new Promise((r) => ws.on('open', r));
  ws.json = (m) => ws.send(JSON.stringify(m));
  ws.inbox = inbox;
  ws.wait = async (types, ms = 4000, pred = () => true) => {
    const list = [].concat(types);
    for (const end = Date.now() + ms; Date.now() < end; await sleep(15)) {
      const i = inbox.findIndex((m) => list.includes(m.t) && pred(m)); if (i >= 0) return inbox.splice(i, 1)[0];
    }
    throw new Error(`${name}: keine Nachricht "${list}"`);
  };
  ws.json({ t: 'join', name, password, color: '#ff4fa3' });
  return { ws, first: await ws.wait(['welcome', 'error']) };
}

/** Läuft in erlaubten Schritten zu einem Ziel (Server prüft das Tempo). */
async function walk(p, to) {
  for (;;) {
    const dx = to[0] - p.pos[0], dz = to[2] - p.pos[2];
    const d = Math.hypot(dx, dz);
    const step = Math.min(d, 0.9);
    if (d > 1e-6) { p.pos = [p.pos[0] + (dx / d) * step, to[1], p.pos[2] + (dz / d) * step]; }
    p.ws.json({ t: 'st', l: p.life, p: p.pos, g: true, yaw: 0, pitch: 0, w: 0 });
    await sleep(60);
    if (d <= 0.9) return;
  }
}

test('Blitzfeld online: Räume, Treffer, Schutz gegen Schummeln, Bestenliste', { timeout: 90000 }, async (t) => {
  t.after(() => running.forEach((p) => p.kill('SIGKILL')));
  let srv = await startServer();

  const fake = await join(srv.port, 'dranoelgaming');
  assert.equal(fake.first.t, 'error', 'Admin-Name ist geschützt');
  fake.ws.close();
  const botName = await join(srv.port, 'Kurbel');
  assert.equal(botName.first.t, 'error', 'Bot-Namen sind reserviert');
  botName.ws.close();

  const a = await join(srv.port, 'Anna'), b = await join(srv.port, 'Ben');
  assert.equal(a.first.t, 'welcome');
  const dup = await join(srv.port, 'anna');
  assert.equal(dup.first.t, 'error', 'Name doppelt');
  dup.ws.close();

  // Anna erstellt einen privaten Raum, Ben kommt per Code
  a.ws.json({ t: 'create' });
  const ja = await a.ws.wait('joined');
  assert.match(ja.code, /^[A-Z2-9]{4}$/);
  const r1 = await a.ws.wait('room');
  assert.equal(r1.priv, true);
  assert.equal(r1.players.length, 1, 'privater Raum startet ohne Bots');
  b.ws.json({ t: 'code', code: 'ZZZZ' });
  assert.equal((await b.ws.wait('error')).t, 'error', 'falscher Code');
  b.ws.json({ t: 'code', code: ja.code.toLowerCase() });
  const jb = await b.ws.wait('joined');
  assert.equal(jb.code, ja.code);
  const r2 = await a.ws.wait('room', 3000, (m) => m.players.length === 2);
  assert.equal(r2.host, a.first.id);

  const A = { ws: a.ws, life: 0, pos: null }, B = { ws: b.ws, life: 0, pos: null };
  const sa = await a.ws.wait('spawn', 3000, (m) => m.id === a.first.id);
  const sb = await b.ws.wait('spawn', 3000, (m) => m.id === b.first.id);
  A.life = sa.life; A.pos = sa.p; B.life = sb.life; B.pos = sb.p;

  // Teleport wird abgelehnt
  a.ws.json({ t: 'st', l: A.life, p: [A.pos[0] + 30, 0, A.pos[2]], g: true, yaw: 0, pitch: 0, w: 0 });
  const corr = await a.ws.wait('correct');
  assert.deepEqual(corr.p.map(Math.round), A.pos.map(Math.round));

  // beide laufen an feste Stellen (x = 10, freie Sicht)
  await Promise.all([walk(A, [10, 0, -14]), walk(B, [10, 0, -24])]);
  await sleep(450);
  const eye = [10, EYE_H, -14];
  const dir = [0, (1.1 - EYE_H) / 10, -1];

  // Feuerrate: 10 Schüsse auf einmal -> nur wenige zählen
  b.ws.inbox.length = 0;
  for (let i = 0; i < 10; i++) a.ws.json({ t: 'fire', l: A.life, w: 0, o: eye, d: [dir] });
  await sleep(400);
  const dmgs = b.ws.inbox.filter((m) => m.t === 'dmg');
  assert.ok(dmgs.length >= 1 && dmgs.length <= 3, `Treffer begrenzt (${dmgs.length})`);
  assert.equal(dmgs[0].dmg, WEAPONS[0].dmg);
  const hpAfter = dmgs[dmgs.length - 1].hp;
  assert.equal(hpAfter, 100 - dmgs.length * WEAPONS[0].dmg);

  // Schuss von weit weg vom eigenen Körper zählt nicht
  b.ws.inbox.length = 0;
  await sleep(300);
  a.ws.json({ t: 'fire', l: A.life, w: 2, o: [10, EYE_H, -22], d: [[0, 0, -1]] });
  await sleep(300);
  assert.equal(b.ws.inbox.filter((m) => m.t === 'dmg').length, 0, 'falscher Ursprung');

  // Kopftreffer mit dem Langlauf -> ausgeschaltet
  a.ws.inbox.length = 0;
  a.ws.json({ t: 'fire', l: A.life, w: 2, o: eye, d: [[0, (1.65 - EYE_H) / 10, -1]] });
  const hit = await a.ws.wait('hit');
  assert.equal(hit.head, true);
  assert.equal(hit.kill, true);
  const kill = await b.ws.wait('kill');
  assert.equal(kill.k, a.first.id); assert.equal(kill.v, b.first.id); assert.equal(kill.head, true);
  assert.deepEqual(kill.s.find((s) => s[0] === a.first.id), [a.first.id, 1, 0]);
  const respawn = await b.ws.wait('spawn', 3000, (m) => m.id === b.first.id);
  assert.ok(respawn.life > B.life, 'neues Leben nach Respawn');

  // Bots: Gastgeber darf welche hinzufügen, Gast nicht
  b.ws.json({ t: 'bots', n: 3 });
  await sleep(200);
  a.ws.json({ t: 'bots', n: 2 });
  const r3 = await a.ws.wait('room', 3000, (m) => m.players.filter((p) => p.bot).length === 2);
  assert.equal(r3.bots, 2);

  // Chat geht an den Raum
  b.ws.json({ t: 'chat', text: 'gg' });
  const chat = await a.ws.wait('chat', 3000, (m) => m.from === 'Ben');
  assert.equal(chat.text, 'gg');

  // Admin beendet die Runde -> Ergebnis wird gespeichert
  const adm = await join(srv.port, 'dranoelgaming', 'pw');
  assert.equal(adm.first.t, 'welcome'); assert.equal(adm.first.admin, true);
  adm.ws.json({ t: 'code', code: ja.code });
  await adm.ws.wait('joined');
  adm.ws.json({ t: 'chat', text: '/end' });
  const end = await a.ws.wait('end');
  assert.equal(end.ranking[0].name, 'Anna');
  assert.equal(end.ranking[0].k, 1);
  const st = await a.ws.wait('stats');
  assert.equal(st.stats.kills, 1); assert.equal(st.stats.matches, 1); assert.equal(st.stats.wins, 1);
  // neue Runde startet automatisch
  await a.ws.wait('room', 3000, (m) => m.state === 'play');

  // Schnelles Spiel: öffentlicher Raum mit Bots
  const c = await join(srv.port, 'Carla');
  c.ws.json({ t: 'quick' });
  const jc = await c.ws.wait('joined');
  assert.equal(jc.priv, false);
  const rc = await c.ws.wait('room');
  assert.equal(rc.players.filter((p) => p.bot).length, 3);
  // Bots bewegen sich
  const s1 = await c.ws.wait('snap');
  await sleep(600);
  c.ws.inbox.length = 0;
  const s2 = await c.ws.wait('snap');
  const botId = rc.players.find((p) => p.bot).id;
  const p1 = s1.p.find((p) => p[0] === botId), p2 = s2.p.find((p) => p[0] === botId);
  if (p1 && p2) assert.ok(Math.hypot(p2[1] - p1[1], p2[3] - p1[3]) > 0.5, 'Bot läuft');

  // Ban
  adm.ws.json({ t: 'chat', text: '/ban Carla' });
  await new Promise((r) => c.ws.on('close', r));
  const c2 = await join(srv.port, 'Carla');
  assert.equal(c2.first.t, 'error');
  c2.ws.close();

  for (const x of [a, b, adm]) x.ws.close();
  await stopServer(srv);

  // Neustart: Bestenliste und Bann bleiben
  srv = await startServer();
  const a2 = await join(srv.port, 'Anna');
  assert.equal(a2.first.stats.kills, 1);
  assert.equal(a2.first.board[0].display, 'Anna');
  const c3 = await join(srv.port, 'carla');
  assert.equal(c3.first.t, 'error', 'Bann bleibt');
  a2.ws.close(); c3.ws.close();
  await stopServer(srv);
});
