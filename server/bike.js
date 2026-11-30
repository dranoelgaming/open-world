// Mountainbike 3D – Multiplayer-Logik, unabhängig vom Transport.
// Läuft lokal in Node (server/index.js, Pfad /bike-ws) und auf Cloudflare im Durable Object BikeRoom.
// Jede der 100 Strecken ist ein eigener Raum: man sieht nur die Fahrer auf derselben Strecke.
import { ADMIN_NAME } from '../shared/world.js';
import { TRACK_COUNT, ARENA, BIKE_MAX_SPEED, getTrack, comboScore, trickName } from '../shared/bike.js';

const TICK_HZ = 15;
const MAX_MESSAGE = 8 * 1024;
const MAX_PLAYERS = 60;

function safeEqual(a, b) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
const fmtTime = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;

/**
 * @param {object} o
 * @param {object} o.store  Persistenz (server/bikeStore.js)
 * @param {string} o.adminPassword
 */
export function createBikeGame({ store, adminPassword }) {
  const players = new Map();
  let nextId = 1, tickTimer = null, countsSent = '';

  const send = (p, msg) => p.conn.send(JSON.stringify(msg));
  const sendAll = (list, msg) => { const s = JSON.stringify(msg); for (const p of list) p.conn.send(s); };
  const inTrack = (t) => [...players.values()].filter((p) => p.track === t);
  const publicPlayer = (p) => ({ id: p.id, name: p.name, color: p.color, admin: p.admin });
  const sysChat = (text) => sendAll(players.values(), { t: 'chat', from: 'System', text, sys: true });

  function counts() {
    const c = {};
    for (const p of players.values()) if (p.track >= 0) c[p.track] = (c[p.track] || 0) + 1;
    return c;
  }

  function tick() {
    if (players.size === 0) return;
    const now = Date.now();
    const byTrack = new Map();
    for (const p of players.values()) {
      if (p.track < 0) continue;
      if (!byTrack.has(p.track)) byTrack.set(p.track, []);
      byTrack.get(p.track).push(p);
      // Positionsverlauf (für die Prüfung von Respawns)
      if (now - (p.trail.at(-1)?.[0] || 0) > 500) { p.trail.push([now, p.pos[0], p.pos[2]]); if (p.trail.length > 40) p.trail.shift(); }
    }
    for (const list of byTrack.values()) {
      sendAll(list, { t: 'snap', p: list.map((p) => [p.id, ...p.pos.map((v) => +v.toFixed(2)), ...p.rot.map((v) => +v.toFixed(3)), +p.speed.toFixed(1), p.k, +p.kt.toFixed(2), p.f, ...(p.bike ? p.bike.map((v) => +v.toFixed(2)) : [])]) });
    }
    const c = JSON.stringify(counts());
    if (c !== countsSent || now % 5000 < 1000 / TICK_HZ) { countsSent = c; sendAll(players.values(), { t: 'counts', c: JSON.parse(c), online: players.size }); }
  }

  const startTimers = () => { if (!tickTimer) tickTimer = setInterval(tick, 1000 / TICK_HZ); };
  const stopTimers = () => { clearInterval(tickTimer); tickTimer = null; };

  function handleJoin(conn, msg) {
    const name = String(msg.name || '').trim();
    const fail = (text) => { conn.send(JSON.stringify({ t: 'error', text })); return null; };
    if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) return fail('Name: 3–16 Zeichen, nur Buchstaben, Zahlen, _');
    const lower = name.toLowerCase();
    if (store.isBanned(lower)) return fail('Du bist gebannt.');
    if ([...players.values()].some((p) => p.name.toLowerCase() === lower)) return fail('Name ist schon online.');
    const isAdmin = lower === ADMIN_NAME;
    if (isAdmin && (!adminPassword || !safeEqual(String(msg.password || ''), adminPassword))) return fail('Falsches Admin-Passwort.');
    if (!isAdmin && players.size >= MAX_PLAYERS) return fail('Server ist voll.');
    const color = /^#[0-9a-fA-F]{6}$/.test(msg.color) ? msg.color : '#2a7de1';
    const me = {
      id: nextId++, conn, name, color, admin: isAdmin, track: -1,
      pos: [0, 0, 0], rot: [0, 0, 0, 1], speed: 0, k: -1, kt: 0, f: 0, bike: null,
      lastMove: 0, strikes: 0, trail: [], cpNext: 0, lapStart: 0, comboAt: 0, chatTokens: 5, chatAt: Date.now(),
    };
    const stats = store.joinPlayer(me);
    players.set(me.id, me);
    startTimers();
    send(me, { t: 'welcome', id: me.id, admin: isAdmin, stats, counts: counts(), online: players.size });
    sysChat(`${name} ist online.`);
    return me;
  }

  function leaveTrack(me) {
    if (me.track < 0) return;
    const old = me.track; me.track = -1;
    sendAll(inTrack(old), { t: 'player_leave', id: me.id });
  }

  function enterTrack(me, t) {
    if (!Number.isInteger(t) || t < 0 || t >= TRACK_COUNT) return;
    leaveTrack(me);
    const tr = getTrack(t);
    me.track = t; me.pos = [tr.spawn.x, tr.spawn.y, tr.spawn.z]; me.rot = [0, Math.sin(tr.spawn.yaw / 2), 0, Math.cos(tr.spawn.yaw / 2)];
    me.lastMove = Date.now(); me.trail = []; me.cpNext = 0; me.lapStart = 0; me.bike = null; me.strikes = 0;
    const others = inTrack(t).filter((p) => p !== me);
    send(me, { t: 'room', track: t, players: others.map(publicPlayer), board: store.board(t) });
    sendAll(others, { t: 'player_join', player: publicPlayer(me) });
  }

  /** Respawn-Ziel muss Startpunkt oder eine kürzlich besuchte Stelle sein. */
  function validRespawn(me, p) {
    const tr = getTrack(me.track);
    if (Math.hypot(p[0] - tr.spawn.x, p[2] - tr.spawn.z) < 10) return true;
    return me.trail.some(([, x, z]) => Math.hypot(p[0] - x, p[2] - z) < 8);
  }

  function handleState(me, msg) {
    const p = msg.p, r = msg.r;
    if (me.track < 0 || !Array.isArray(p) || p.length !== 3 || !p.every(Number.isFinite) || !Array.isArray(r) || r.length !== 4) return;
    const lim = ARENA / 2 + 10;
    if (Math.abs(p[0]) > lim || Math.abs(p[2]) > lim || p[1] < -100 || p[1] > 500) return;
    const now = Date.now();
    // Zeit seit dem letzten Update begrenzen: wer stillsteht, darf danach nicht beliebig weit "springen"
    const dt = Math.min(0.5, Math.max(0.05, (now - me.lastMove) / 1000));
    const dist = Math.hypot(p[0] - me.pos[0], p[2] - me.pos[2]);
    if (msg.rs) { // Respawn / Neustart
      if (!validRespawn(me, p)) return send(me, { t: 'teleport', pos: me.pos });
      if (Math.hypot(p[0] - getTrack(me.track).spawn.x, p[2] - getTrack(me.track).spawn.z) < 10 && msg.rs === 2) { me.cpNext = 0; me.lapStart = 0; }
    } else if (dist > (BIKE_MAX_SPEED * 1.5 + 4) * dt) { // zu schnell -> zurücksetzen
      if (++me.strikes > 3) { me.strikes = 0; send(me, { t: 'teleport', pos: me.pos }); }
      return;
    }
    me.strikes = 0;
    me.pos = p; me.lastMove = now;
    me.rot = r.map((v) => num(v));
    me.speed = num(msg.s);
    me.k = Number.isInteger(msg.k) && msg.k >= -1 && msg.k < 64 ? msg.k : -1;
    me.kt = Math.min(1, Math.max(0, num(msg.kt)));
    me.f = Number.isInteger(msg.f) ? msg.f & 0xff : 0;
    me.bike = Array.isArray(msg.b) && msg.b.length === 4 && msg.b.every(Number.isFinite) ? msg.b : null;
  }

  function handleCheckpoint(me, i) {
    const tr = me.track >= 0 && getTrack(me.track);
    if (!tr || !tr.checkpoints || i !== me.cpNext) return;
    const cp = tr.checkpoints[i];
    if (Math.hypot(me.pos[0] - cp.x, me.pos[2] - cp.z) > 22) return; // Server kennt die Position (≤100 ms alt)
    const now = Date.now();
    if (i === 0) {
      if (me.lapStart) {
        const time = (now - me.lapStart) / 1000;
        const res = store.recordLap(me.track, me.name, time);
        send(me, { t: 'lap', time, best: res.best, record: res.record });
        sendAll(inTrack(me.track), { t: 'feed', text: `🏁 ${me.name}: Runde ${fmtTime(time)}${res.record ? ' – Streckenrekord!' : res.best ? ' – persönliche Bestzeit' : ''}` });
        if (res.best) sendAll(inTrack(me.track), { t: 'board', board: store.board(me.track) });
      }
      me.lapStart = now;
    }
    me.cpNext = (i + 1) % tr.checkpoints.length;
    send(me, { t: 'cp', next: me.cpNext, lapStart: !!me.lapStart });
  }

  function handleCombo(me, msg) {
    const now = Date.now();
    if (me.track < 0 || now - me.comboAt < 400) return;
    me.comboAt = now;
    const ids = Array.isArray(msg.tricks) ? msg.tricks.map(String) : [];
    const score = comboScore(ids, msg.air);
    if (!score) return;
    const res = store.recordCombo(me.track, me.name, score, ids);
    const names = ids.map(trickName).join(' + ');
    sendAll(inTrack(me.track), { t: 'feed', text: `${me.name}: ${names} = ${score.toLocaleString('de-DE')}${res.record ? ' 🏆 Rekord!' : ''}`, id: me.id, score });
    send(me, { t: 'combo_ok', score, best: res.best, record: res.record, total: res.total });
    if (res.best) sendAll(inTrack(me.track), { t: 'board', board: store.board(me.track) });
  }

  function handleChat(me, msg) {
    const now = Date.now();
    me.chatTokens = Math.min(5, me.chatTokens + (now - me.chatAt) / 2000); me.chatAt = now;
    const text = String(msg.text || '').slice(0, 200).trim();
    if (!text || me.chatTokens < 1) return;
    me.chatTokens--;
    if (me.admin && text.startsWith('/')) return adminCommand(me, text);
    sendAll(players.values(), { t: 'chat', from: me.name, text, admin: me.admin, track: me.track });
  }

  function adminCommand(me, text) {
    const [cmd, arg = ''] = text.slice(1).split(/\s+/, 2);
    const target = [...players.values()].find((p) => p.name.toLowerCase() === arg.toLowerCase());
    switch (cmd) {
      case 'kick': case 'ban':
        if (!target || target.admin) return send(me, { t: 'chat', from: 'System', text: 'Spieler nicht gefunden.', sys: true });
        if (cmd === 'ban') store.addBan(target.name.toLowerCase(), me.name);
        send(target, { t: 'kicked', text: cmd === 'ban' ? 'Du wurdest gebannt.' : 'Du wurdest gekickt.' });
        target.conn.close();
        sysChat(`${target.name} wurde ${cmd === 'ban' ? 'gebannt' : 'gekickt'}.`);
        break;
      case 'unban':
        store.removeBan(arg.toLowerCase());
        send(me, { t: 'chat', from: 'System', text: `${arg} entbannt.`, sys: true });
        break;
      case 'say':
        sendAll(players.values(), { t: 'announce', text: text.slice(5).trim().slice(0, 200) });
        break;
      default:
        send(me, { t: 'chat', from: 'System', text: 'Admin: /kick Name · /ban Name · /unban Name · /say Text', sys: true });
    }
  }

  function handleMessage(me, msg) {
    switch (msg.t) {
      case 'state': return handleState(me, msg);
      case 'enter': return enterTrack(me, msg.track);
      case 'leave': return leaveTrack(me);
      case 'cp': return handleCheckpoint(me, msg.i);
      case 'combo': return handleCombo(me, msg);
      case 'board': return me.track >= 0 && send(me, { t: 'board', board: store.board(me.track) });
      case 'chat': return handleChat(me, msg);
    }
  }

  return {
    connect(conn) {
      let me = null, closed = false;
      return {
        onMessage(raw) {
          if (closed) return;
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
          leaveTrack(me);
          players.delete(me.id);
          store.leavePlayer(me);
          sysChat(`${me.name} ist offline.`);
          if (players.size === 0) stopTimers();
        },
      };
    },
    stop() { stopTimers(); },
  };
}
