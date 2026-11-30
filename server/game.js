// Komplette Spiellogik, unabhängig vom Transport.
// Läuft lokal in Node (server/index.js) und auf Cloudflare im Durable Object (worker/index.js).
import { WORLD, MOUNTS, ADMIN_NAME, heightAt } from '../shared/world.js';

const TICK_HZ = 15;
const MAX_MESSAGE = 16 * 1024;

const DEFAULT_WORLD = {
  time: 10.5,            // Uhrzeit 0..24
  timeSpeed: 1,          // Spielstunden pro Echtminute
  timeFrozen: false,
  weather: 'clear',      // clear | fog | rain
  speedMultiplier: 1,
  allowCars: true,
  allowHorses: true,
  maxPlayers: 30,
  motd: 'Willkommen in der offenen Welt!',
};

/** Vergleich in konstanter Zeit (gegen Timing-Angriffe aufs Admin-Passwort). */
function safeEqual(a, b) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

/**
 * @param {object} o
 * @param {object} o.store  Persistenz (siehe server/db.js bzw. worker/store.js)
 * @param {string} o.adminPassword
 */
export function createGame({ store, adminPassword }) {
  const world = store.loadWorld({ ...DEFAULT_WORLD });
  const bans = new Set(store.loadBans());
  const players = new Map(); // id -> player
  let nextId = 1;
  let tickTimer = null, saveTimer = null, lastTick = Date.now();

  const send = (p, msg) => p.conn.send(JSON.stringify(msg));
  const broadcast = (msg) => { const s = JSON.stringify(msg); for (const p of players.values()) p.conn.send(s); };
  const sysChat = (text) => broadcast({ t: 'chat', from: 'System', text, sys: true });
  const spawnPoint = () => { const a = Math.random() * Math.PI * 2, r = 10 + Math.random() * 25; const x = Math.cos(a) * r, z = Math.sin(a) * r; return [x, heightAt(x, z) + 1, z]; };
  const publicPlayer = (p) => ({ id: p.id, name: p.name, color: p.color, mode: p.mode, admin: p.admin, frozen: p.frozen });
  const isFinitePos = (a) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite) && Math.abs(a[0]) < WORLD.size && Math.abs(a[2]) < WORLD.size && a[1] > -200 && a[1] < 1000;
  const allowedMode = (mode) => (mode === 'car' ? world.allowCars : mode === 'horse' ? world.allowHorses : false);

  function teleport(p, pos) {
    p.pos = [...pos]; p.lastMove = Date.now();
    send(p, { t: 'teleport', pos: p.pos });
  }

  function advanceTime() {
    const now = Date.now(), dt = (now - lastTick) / 1000; lastTick = now;
    if (!world.timeFrozen) world.time = (world.time + (dt / 60) * world.timeSpeed) % 24;
  }

  function tick() {
    advanceTime();
    if (players.size === 0) return;
    broadcast({
      t: 'snap',
      time: world.time,
      p: [...players.values()].map((p) => [p.id, ...p.pos.map((v) => +v.toFixed(2)), ...p.rot.map((v) => +v.toFixed(3)), +p.speed.toFixed(2)]),
    });
  }

  function saveAll() { for (const p of players.values()) store.savePlayer(p); }

  // Timer laufen nur, solange jemand online ist (wichtig für Cloudflare: Objekt darf sonst schlafen)
  function startTimers() {
    if (tickTimer) return;
    advanceTime();
    tickTimer = setInterval(tick, 1000 / TICK_HZ);
    saveTimer = setInterval(saveAll, 15000);
  }
  function stopTimers() {
    clearInterval(tickTimer); clearInterval(saveTimer); tickTimer = saveTimer = null;
  }

  function handleJoin(conn, msg) {
    const name = String(msg.name || '').trim();
    const fail = (text) => { conn.send(JSON.stringify({ t: 'error', text })); return null; };
    if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) return fail('Name: 3–16 Zeichen, nur Buchstaben, Zahlen, _');
    const lower = name.toLowerCase();
    if (bans.has(lower)) return fail('Du bist gebannt.');
    if ([...players.values()].some((p) => p.name.toLowerCase() === lower)) return fail('Name ist schon online.');
    const isAdmin = lower === ADMIN_NAME;
    if (isAdmin && (!adminPassword || !safeEqual(String(msg.password || ''), adminPassword))) return fail('Falsches Admin-Passwort.');
    if (!isAdmin && players.size >= world.maxPlayers) return fail('Server ist voll.');
    const color = /^#[0-9a-fA-F]{6}$/.test(msg.color) ? msg.color : '#b02020';
    const saved = store.getPlayer(lower);
    const savedOk = saved && [saved.x, saved.y, saved.z].every(Number.isFinite) && heightAt(saved.x, saved.z) > 0;
    const mode = saved && saved.mode in MOUNTS && allowedMode(saved.mode) ? saved.mode : allowedMode('car') ? 'car' : 'horse';
    const me = {
      id: nextId++, conn, name, color, admin: isAdmin, frozen: false, mode,
      pos: savedOk ? [saved.x, saved.y + 1, saved.z] : spawnPoint(), rot: [0, 0, 0, 1], speed: 0,
      lastMove: Date.now(), strikes: 0, savedAt: Date.now(), distSinceSave: 0, chatTokens: 5, chatAt: Date.now(),
    };
    store.joinPlayer(me);
    players.set(me.id, me);
    startTimers();
    send(me, { t: 'welcome', id: me.id, admin: me.admin, pos: me.pos, mode: me.mode, world, players: [...players.values()].map(publicPlayer) });
    broadcast({ t: 'player_join', player: publicPlayer(me) });
    sysChat(saved ? `${name} ist zurück (Besuch Nr. ${saved.joins + 1}).` : `${name} ist zum ersten Mal hier.`);
    return me;
  }

  function handleMessage(me, msg) {
    switch (msg.t) {
      case 'state': {
        if (!isFinitePos(msg.p) || !Array.isArray(msg.r) || me.frozen) return;
        const now = Date.now();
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
        me.rot = [0, 1, 2, 3].map((i) => (Number.isFinite(msg.r[i]) ? Math.max(-1, Math.min(1, msg.r[i])) : i === 3 ? 1 : 0)); // Quaternion
        me.speed = Number.isFinite(msg.s) ? msg.s : 0;
        break;
      }
      case 'mode':
        if (!(msg.mode in MOUNTS) || !allowedMode(msg.mode) || me.frozen) return;
        me.mode = msg.mode;
        broadcast({ t: 'player_update', player: publicPlayer(me) });
        break;
      case 'chat': {
        const now = Date.now();
        me.chatTokens = Math.min(5, me.chatTokens + (now - me.chatAt) / 2000); me.chatAt = now;
        const text = String(msg.text || '').slice(0, 200).trim();
        if (!text || me.chatTokens < 1) return;
        me.chatTokens--;
        broadcast({ t: 'chat', from: me.name, text, admin: me.admin });
        break;
      }
      case 'admin':
        if (!me.admin) return send(me, { t: 'error', text: 'Keine Admin-Rechte.' });
        handleAdmin(me, msg);
        break;
    }
  }

  function handleAdmin(admin, msg) {
    const target = players.get(Number(msg.id));
    switch (msg.cmd) {
      case 'kick':
      case 'ban':
        if (!target || target.admin) return;
        if (msg.cmd === 'ban') { bans.add(target.name.toLowerCase()); store.addBan(target.name.toLowerCase(), admin.name); }
        send(target, { t: 'kicked', text: msg.cmd === 'ban' ? 'Du wurdest gebannt.' : 'Du wurdest gekickt.' });
        target.conn.close();
        sysChat(`${target.name} wurde ${msg.cmd === 'ban' ? 'gebannt' : 'gekickt'}.`);
        break;
      case 'unban': {
        const n = String(msg.name || '').toLowerCase();
        bans.delete(n); store.removeBan(n);
        send(admin, { t: 'bans', list: [...bans] });
        break;
      }
      case 'bans':
        send(admin, { t: 'bans', list: [...bans] });
        break;
      case 'stats':
        saveAll();
        send(admin, { t: 'stats', list: store.topPlayers() });
        break;
      case 'freeze':
        if (!target) return;
        target.frozen = !!msg.value;
        send(target, { t: 'frozen', value: target.frozen });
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
        send(target, { t: 'force_mode', mode: msg.mode });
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
        for (const p of players.values()) {
          if (!allowedMode(p.mode)) {
            p.mode = allowedMode('car') ? 'car' : 'horse';
            send(p, { t: 'force_mode', mode: p.mode });
            broadcast({ t: 'player_update', player: publicPlayer(p) });
          }
        }
        store.saveWorld(world);
        broadcast({ t: 'world', world });
        break;
      }
    }
  }

  return {
    /** Neue Verbindung. conn = { send(string), close() }. Liefert Event-Handler zurück. */
    connect(conn) {
      let me = null, closed = false;
      return {
        onMessage(raw) {
          if (closed || typeof raw !== 'string' && !(raw instanceof Uint8Array) && !(raw instanceof ArrayBuffer)) return;
          const text = typeof raw === 'string' ? raw : new TextDecoder().decode(raw);
          if (text.length > MAX_MESSAGE) return conn.close();
          let msg; try { msg = JSON.parse(text); } catch { return; }
          if (!msg || typeof msg.t !== 'string') return;
          if (!me) { if (msg.t === 'join') me = handleJoin(conn, msg); return; }
          handleMessage(me, msg);
        },
        onClose() {
          if (closed) return; closed = true;
          if (!me) return;
          store.savePlayer(me);
          players.delete(me.id);
          broadcast({ t: 'player_leave', id: me.id });
          sysChat(`${me.name} hat das Spiel verlassen.`);
          if (players.size === 0) stopTimers();
        },
      };
    },
    saveAll,
    stop() { saveAll(); stopTimers(); },
  };
}
