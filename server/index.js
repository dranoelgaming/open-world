import express from 'express';
import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { WORLD, MOUNTS, ADMIN_NAME, heightAt } from '../shared/world.js';
import { openDb } from './db.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 3000);
const TICK_HZ = 15;
const db = openDb(process.env.DATA_DIR || path.join(root, 'data'));

let ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
if (!ADMIN_PASSWORD) {
  ADMIN_PASSWORD = crypto.randomBytes(6).toString('hex');
  console.log(`[admin] Kein ADMIN_PASSWORD gesetzt. Einmal-Passwort für "${ADMIN_NAME}": ${ADMIN_PASSWORD}`);
}

const app = express();
app.get('/health', (_req, res) => res.send('ok'));
app.use(express.static(path.join(root, 'public')));
app.use('/shared', express.static(path.join(root, 'shared')));
app.use('/lib/babylonjs', express.static(path.join(root, 'node_modules/babylonjs')));
app.use('/lib/babylonjs-materials', express.static(path.join(root, 'node_modules/babylonjs-materials')));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, maxPayload: 16 * 1024 });

// ---------- Weltzustand (vom Admin steuerbar) ----------
const world = db.loadWorld({
  time: 10.5,            // Uhrzeit 0..24
  timeSpeed: 1,          // Spielstunden pro Echtminute
  timeFrozen: false,
  weather: 'clear',      // clear | fog | rain
  speedMultiplier: 1,
  allowCars: true,
  allowHorses: true,
  maxPlayers: 30,
  motd: 'Willkommen in der offenen Welt!',
});
const bans = new Set(db.loadBans());
const players = new Map(); // id -> player
let nextId = 1;

const send = (ws, msg) => ws.readyState === 1 && ws.send(JSON.stringify(msg));
const broadcast = (msg) => { const s = JSON.stringify(msg); for (const p of players.values()) p.ws.readyState === 1 && p.ws.send(s); };
const sysChat = (text) => broadcast({ t: 'chat', from: 'System', text, sys: true });
const spawnPoint = () => { const a = Math.random() * Math.PI * 2, r = 10 + Math.random() * 25; const x = Math.cos(a) * r, z = Math.sin(a) * r; return [x, heightAt(x, z) + 1, z]; };
const publicPlayer = (p) => ({ id: p.id, name: p.name, color: p.color, mode: p.mode, admin: p.admin, frozen: p.frozen });
const isFinitePos = (a) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite) && Math.abs(a[0]) < WORLD.size && Math.abs(a[2]) < WORLD.size && a[1] > -200 && a[1] < 1000;

function teleport(p, pos) {
  p.pos = [...pos]; p.lastMove = Date.now();
  send(p.ws, { t: 'teleport', pos: p.pos });
}

function allowedMode(mode) {
  if (mode === 'car') return world.allowCars;
  if (mode === 'horse') return world.allowHorses;
  return false;
}

wss.on('connection', (ws) => {
  let me = null;
  let chatBudget = 5;
  const chatTimer = setInterval(() => (chatBudget = Math.min(5, chatBudget + 1)), 2000);

  ws.on('message', (raw) => {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg.t !== 'string') return;

    if (!me) {
      if (msg.t !== 'join') return;
      const name = String(msg.name || '').trim();
      if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) return send(ws, { t: 'error', text: 'Name: 3–16 Zeichen, nur Buchstaben, Zahlen, _' });
      const lower = name.toLowerCase();
      if (bans.has(lower)) return send(ws, { t: 'error', text: 'Du bist gebannt.' });
      if ([...players.values()].some((p) => p.name.toLowerCase() === lower)) return send(ws, { t: 'error', text: 'Name ist schon online.' });
      const isAdmin = lower === ADMIN_NAME;
      if (isAdmin && !safeEqual(String(msg.password || ''), ADMIN_PASSWORD)) return send(ws, { t: 'error', text: 'Falsches Admin-Passwort.' });
      if (!isAdmin && players.size >= world.maxPlayers) return send(ws, { t: 'error', text: 'Server ist voll.' });
      const color = /^#[0-9a-fA-F]{6}$/.test(msg.color) ? msg.color : '#b02020';
      const mode = allowedMode('car') ? 'car' : 'horse';
      const saved = db.getPlayer(lower);
      const savedOk = saved && [saved.x, saved.y, saved.z].every(Number.isFinite) && heightAt(saved.x, saved.z) > 0;
      const startMode = saved && saved.mode in MOUNTS && allowedMode(saved.mode) ? saved.mode : mode;
      me = { id: nextId++, ws, name, color, admin: isAdmin, frozen: false, mode: startMode, pos: savedOk ? [saved.x, saved.y + 1, saved.z] : spawnPoint(), rot: [0, 0, 0], speed: 0, lastMove: Date.now(), strikes: 0, savedAt: Date.now(), distSinceSave: 0 };
      db.joinPlayer(me);
      players.set(me.id, me);
      send(ws, { t: 'welcome', id: me.id, admin: me.admin, pos: me.pos, mode: me.mode, world, players: [...players.values()].map(publicPlayer) });
      broadcast({ t: 'player_join', player: publicPlayer(me) });
      sysChat(saved ? `${name} ist zurück (Besuch Nr. ${saved.joins + 1}).` : `${name} ist zum ersten Mal hier.`);
      return;
    }

    switch (msg.t) {
      case 'state': {
        if (!isFinitePos(msg.p) || !Array.isArray(msg.r)) return;
        const now = Date.now();
        if (me.frozen) return;
        const dt = Math.max(0.05, (now - me.lastMove) / 1000);
        const maxV = MOUNTS[me.mode].maxSpeed * world.speedMultiplier * 1.6 + 5;
        const dist = Math.hypot(msg.p[0] - me.pos[0], msg.p[2] - me.pos[2]);
        if (dist > maxV * dt) { // Anti-Cheat: zu schnell -> zurücksetzen
          if (++me.strikes > 3) teleport(me, me.pos);
          return;
        }
        me.strikes = 0;
        me.distSinceSave += dist;
        me.pos = msg.p; me.lastMove = now;
        me.rot = msg.r.slice(0, 3).map((v) => (Number.isFinite(v) ? v : 0));
        me.speed = Number.isFinite(msg.s) ? msg.s : 0;
        break;
      }
      case 'mode': {
        if (!(msg.mode in MOUNTS) || !allowedMode(msg.mode) || me.frozen) return;
        me.mode = msg.mode;
        broadcast({ t: 'player_update', player: publicPlayer(me) });
        break;
      }
      case 'chat': {
        const text = String(msg.text || '').slice(0, 200).trim();
        if (!text || chatBudget <= 0) return;
        chatBudget--;
        broadcast({ t: 'chat', from: me.name, text, admin: me.admin });
        break;
      }
      case 'admin':
        if (!me.admin) return send(ws, { t: 'error', text: 'Keine Admin-Rechte.' });
        handleAdmin(me, msg);
        break;
    }
  });

  ws.on('close', () => {
    clearInterval(chatTimer);
    if (!me) return;
    db.savePlayer(me);
    players.delete(me.id);
    broadcast({ t: 'player_leave', id: me.id });
    sysChat(`${me.name} hat das Spiel verlassen.`);
  });
});

function safeEqual(a, b) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function handleAdmin(admin, msg) {
  const target = players.get(Number(msg.id));
  switch (msg.cmd) {
    case 'kick':
    case 'ban':
      if (!target || target.admin) return;
      if (msg.cmd === 'ban') { bans.add(target.name.toLowerCase()); db.addBan(target.name.toLowerCase(), admin.name); }
      send(target.ws, { t: 'kicked', text: msg.cmd === 'ban' ? 'Du wurdest gebannt.' : 'Du wurdest gekickt.' });
      target.ws.close();
      sysChat(`${target.name} wurde ${msg.cmd === 'ban' ? 'gebannt' : 'gekickt'}.`);
      break;
    case 'unban':
      bans.delete(String(msg.name || '').toLowerCase());
      db.removeBan(String(msg.name || '').toLowerCase());
      send(admin.ws, { t: 'bans', list: [...bans] });
      break;
    case 'stats':
      for (const p of players.values()) db.savePlayer(p);
      send(admin.ws, { t: 'stats', list: db.topPlayers() });
      break;
    case 'bans':
      send(admin.ws, { t: 'bans', list: [...bans] });
      break;
    case 'freeze':
      if (!target) return;
      target.frozen = !!msg.value;
      send(target.ws, { t: 'frozen', value: target.frozen });
      broadcast({ t: 'player_update', player: publicPlayer(target) });
      break;
    case 'tp_to':
      if (target) teleport(admin, [target.pos[0] + 6, target.pos[1] + 2, target.pos[2] + 6]);
      break;
    case 'tp_here':
      if (target) teleport(target, [admin.pos[0] + 6, admin.pos[1] + 2, admin.pos[2] + 6]);
      break;
    case 'tp_all_here':
      for (const p of players.values()) if (p !== admin) teleport(p, [admin.pos[0] + (Math.random() - 0.5) * 30, admin.pos[1] + 3, admin.pos[2] + (Math.random() - 0.5) * 30]);
      break;
    case 'respawn':
      if (target) teleport(target, spawnPoint());
      break;
    case 'set_mode':
      if (!target || !(msg.mode in MOUNTS)) return;
      target.mode = msg.mode;
      send(target.ws, { t: 'force_mode', mode: msg.mode });
      broadcast({ t: 'player_update', player: publicPlayer(target) });
      break;
    case 'announce': {
      const text = String(msg.text || '').slice(0, 200).trim();
      if (text) broadcast({ t: 'announce', text });
      break;
    }
    case 'world': {
      const w = msg.world || {};
      if (Number.isFinite(w.time)) world.time = ((w.time % 24) + 24) % 24;
      if (Number.isFinite(w.timeSpeed)) world.timeSpeed = Math.min(60, Math.max(0, w.timeSpeed));
      if (typeof w.timeFrozen === 'boolean') world.timeFrozen = w.timeFrozen;
      if (['clear', 'fog', 'rain'].includes(w.weather)) world.weather = w.weather;
      if (Number.isFinite(w.speedMultiplier)) world.speedMultiplier = Math.min(5, Math.max(0.1, w.speedMultiplier));
      if (typeof w.allowCars === 'boolean') world.allowCars = w.allowCars;
      if (typeof w.allowHorses === 'boolean') world.allowHorses = w.allowHorses;
      if (!world.allowCars && !world.allowHorses) world.allowHorses = true;
      if (Number.isFinite(w.maxPlayers)) world.maxPlayers = Math.min(64, Math.max(1, Math.round(w.maxPlayers)));
      if (typeof w.motd === 'string') world.motd = w.motd.slice(0, 200);
      // Spieler, deren Fahrzeug nicht mehr erlaubt ist, umsetzen
      for (const p of players.values()) {
        if (!allowedMode(p.mode)) {
          p.mode = allowedMode('car') ? 'car' : 'horse';
          send(p.ws, { t: 'force_mode', mode: p.mode });
          broadcast({ t: 'player_update', player: publicPlayer(p) });
        }
      }
      db.saveWorld(world);
      broadcast({ t: 'world', world });
      break;
    }
  }
}

// ---------- Simulationstakt ----------
let last = Date.now();
setInterval(() => {
  const now = Date.now(), dt = (now - last) / 1000; last = now;
  if (!world.timeFrozen) world.time = (world.time + (dt / 60) * world.timeSpeed) % 24;
  if (players.size === 0) return;
  broadcast({
    t: 'snap',
    time: world.time,
    p: [...players.values()].map((p) => [p.id, ...p.pos.map((v) => +v.toFixed(2)), ...p.rot.map((v) => +v.toFixed(3)), +p.speed.toFixed(2)]),
  });
}, 1000 / TICK_HZ);

// Regelmäßig speichern + sauber herunterfahren
setInterval(() => { for (const p of players.values()) db.savePlayer(p); }, 15000);
function shutdown() {
  for (const p of players.values()) db.savePlayer(p);
  db.close();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

server.listen(PORT, () => console.log(`Server läuft auf http://localhost:${server.address().port}`));
