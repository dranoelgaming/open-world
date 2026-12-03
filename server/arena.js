// Blitzfeld – 3D-Online-Shooter, unabhängig vom Transport.
// Läuft lokal in Node (server/index.js, Pfad /arena-ws) und auf Cloudflare im Durable Object ArenaRoom.
// Räume mit Code für Freunde, schnelles Spiel, Bots. Treffer rechnet der Server selbst nach
// (mit Rückspulen der Positionen um die Verzögerung), Leben, Munition und Feuerrate liegen beim Server.
import { ADMIN_NAME } from '../shared/world.js';
import {
  WEAPONS, SPAWNS, PICKUPS, WAYPOINTS, MAX_HP, RESPAWN_MS, SPAWN_SHIELD_MS, ROOM_SIZE, KILL_LIMIT, MATCH_MS,
  EYE_H, SPRINT, JUMP_V, MAX_FLOOR, ARENA_HALF, COLORS, newBody, stepBody, rayWorld, rayPlayer, damageAt,
  dirFrom, lineOfSight, spreadDir, clamp, rng,
} from '../shared/arena.js';

const TICK_HZ = 20;
const MAX_MESSAGE = 4 * 1024;
const MAX_PLAYERS = 160;
const HISTORY_MS = 1000;
const MAX_REWIND = 300;     // ms
const INTERP_MS = 100;      // so weit zeigen die Clients die anderen in der Vergangenheit
const BOT_NAMES = ['Kurbel', 'Zapfen', 'Bolzen', 'Funke', 'Ratsche', 'Spule', 'Niete', 'Muffe', 'Schraube', 'Lötkolben'];
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function safeEqual(a, b) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
const vec3 = (a) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite);
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;

/**
 * @param {object} o
 * @param {object} o.store  Persistenz (server/arenaStore.js)
 * @param {string} o.adminPassword
 * @param {boolean} [o.fast] kurze Zeiten (für Tests)
 */
export function createArenaGame({ store, adminPassword, fast = false }) {
  const END_MS = fast ? 500 : 9000;
  const RESPAWN = fast ? 200 : RESPAWN_MS;
  const players = new Map();  // alle verbundenen Menschen
  const rooms = new Map();    // code -> Raum
  let nextId = 1, tickTimer = null, lastTick = Date.now();
  const rand = rng(Date.now() & 0xffffffff);

  const send = (p, msg) => { if (!p.bot) p.conn.send(JSON.stringify(msg)); };
  const humans = (room) => [...room.members.values()].filter((m) => !m.bot);
  const sendRoom = (room, msg, except = null) => {
    const s = JSON.stringify(msg);
    for (const m of room.members.values()) if (!m.bot && m !== except) m.conn.send(s);
  };
  const sysMsg = (p, text) => send(p, { t: 'chat', from: 'System', text, sys: true });
  const byName = (n) => [...players.values()].find((p) => p.name.toLowerCase() === String(n).toLowerCase());

  // ------------------------------------------------------------ Räume
  function makeCode() {
    for (;;) {
      let c = '';
      for (let i = 0; i < 4; i++) c += CODE_CHARS[Math.floor(rand() * CODE_CHARS.length)];
      if (!rooms.has(c)) return c;
    }
  }
  function createRoom(priv) {
    const room = {
      code: makeCode(), priv, members: new Map(), host: null, bots: priv ? 0 : 3,
      state: 'play', endsAt: Date.now() + MATCH_MS, nextAt: 0,
      pickups: PICKUPS.map(() => ({ on: true, at: 0 })),
    };
    rooms.set(room.code, room);
    return room;
  }
  const pubMember = (m) => ({ id: m.id, name: m.name, color: m.color, bot: !!m.bot, admin: !!m.admin, k: m.kills, d: m.deaths });
  function roomInfo(room) {
    sendRoom(room, {
      t: 'room', code: room.code, priv: room.priv, host: room.host, bots: room.bots, size: ROOM_SIZE,
      players: [...room.members.values()].map(pubMember), state: room.state,
      endsIn: Math.max(0, room.endsAt - Date.now()), limit: KILL_LIMIT,
      pk: room.pickups.map((p) => (p.on ? 1 : 0)),
    });
  }

  function resetFighter(m) {
    Object.assign(m, {
      body: newBody(), yaw: 0, pitch: 0, w: 0, hp: MAX_HP, alive: false, deadAt: 0, shieldUntil: 0, life: (m.life || 0) + 1,
      ammo: WEAPONS.map((w) => w.mag), reloadUntil: 0, reloadW: -1, tokens: WEAPONS.map(() => 2), tokenAt: Date.now(),
      hist: [], lastStateAt: 0, streak: 0, lastHitBy: null,
    });
  }

  function pickSpawn(room, me) {
    // Spawn mit dem größten Abstand zum nächsten lebenden Gegner
    let best = SPAWNS[0], bestD = -1;
    for (const s of SPAWNS) {
      let d = Infinity;
      for (const o of room.members.values()) if (o !== me && o.alive) d = Math.min(d, Math.hypot(o.body.x - s.x, o.body.z - s.z));
      d += rand() * 6;
      if (d > bestD) { bestD = d; best = s; }
    }
    return best;
  }

  function spawn(room, m) {
    const s = pickSpawn(room, m);
    m.body = newBody(s.x, s.y, s.z);
    m.yaw = s.yaw; m.pitch = 0; m.hp = MAX_HP; m.alive = true; m.life++;
    m.ammo = WEAPONS.map((w) => w.mag); m.reloadUntil = 0; m.reloadW = -1;
    m.shieldUntil = Date.now() + SPAWN_SHIELD_MS; m.hist = []; m.lastStateAt = Date.now(); m.streak = 0;
    recordHist(m, Date.now());
    if (m.bot) m.ai = { wp: null, see: null, seenAt: 0, strafe: 1, strafeAt: 0, lastPos: [s.x, s.z], stuckAt: Date.now(), jump: false };
    sendRoom(room, { t: 'spawn', id: m.id, p: [s.x, s.y, s.z], yaw: r3(s.yaw), life: m.life, hp: m.hp });
  }

  function addToRoom(room, m) {
    room.members.set(m.id, m);
    m.room = room;
    m.kills = 0; m.deaths = 0;
    resetFighter(m);
    if (!m.bot && room.host == null) room.host = m.id;
    if (room.state === 'play') spawn(room, m);
  }

  function removeFromRoom(m) {
    const room = m.room; if (!room) return;
    room.members.delete(m.id); m.room = null; m.alive = false;
    sendRoom(room, { t: 'leave', id: m.id });
    if (humans(room).length === 0) { rooms.delete(room.code); return; }
    if (room.host === m.id) room.host = humans(room)[0].id;
    fillBots(room);
    roomInfo(room);
  }

  /** Bots auffüllen/abbauen, damit die gewünschte Anzahl stimmt (Menschen haben Vorrang). */
  function fillBots(room) {
    const bots = [...room.members.values()].filter((m) => m.bot);
    const want = clamp(room.bots, 0, ROOM_SIZE - humans(room).length);
    while (bots.length > want) { const b = bots.pop(); room.members.delete(b.id); sendRoom(room, { t: 'leave', id: b.id }); }
    while (bots.length < want) {
      const used = new Set([...room.members.values()].map((m) => m.name));
      const name = BOT_NAMES.find((n) => !used.has(n)) || 'Bot' + nextId;
      const b = { id: nextId++, name, bot: true, color: COLORS[(nextId * 3) % COLORS.length] };
      bots.push(b);
      addToRoom(room, b);
    }
  }

  function joinRoom(me, room) {
    if (me.room) removeFromRoom(me);
    if (humans(room).length >= ROOM_SIZE) return send(me, { t: 'error', text: 'Der Raum ist voll.' });
    addToRoom(room, me);
    fillBots(room);
    send(me, { t: 'joined', code: room.code, priv: room.priv, life: me.life });
    // aktuelle Lage an den Neuen
    for (const o of room.members.values()) if (o.alive && o !== me) send(me, { t: 'spawn', id: o.id, p: [r2(o.body.x), r2(o.body.y), r2(o.body.z)], yaw: r3(o.yaw), life: o.life, hp: o.hp });
    if (me.alive) send(me, { t: 'spawn', id: me.id, p: [me.body.x, me.body.y, me.body.z], yaw: r3(me.yaw), life: me.life, hp: me.hp });
    roomInfo(room);
    sendRoom(room, { t: 'chat', from: 'System', text: `${me.name} ist beigetreten.`, sys: true }, me);
  }

  function quickPlay(me) {
    let best = null;
    for (const r of rooms.values()) {
      if (r.priv || r === me.room) continue;
      const h = humans(r).length;
      if (h < ROOM_SIZE && (!best || h > humans(best).length)) best = r;
    }
    joinRoom(me, best || createRoom(false));
  }

  // ------------------------------------------------------------ Positionen & Rückspulen
  function recordHist(m, now) {
    m.hist.push({ t: now, x: m.body.x, y: m.body.y, z: m.body.z });
    while (m.hist.length > 2 && m.hist[0].t < now - HISTORY_MS) m.hist.shift();
  }
  function posAt(m, t) {
    const h = m.hist;
    if (!h.length) return m.body;
    if (t >= h[h.length - 1].t) return h[h.length - 1];
    if (t <= h[0].t) return h[0];
    for (let i = h.length - 1; i > 0; i--) {
      const a = h[i - 1], b = h[i];
      if (t >= a.t) {
        const k = (t - a.t) / Math.max(1, b.t - a.t);
        return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k };
      }
    }
    return h[0];
  }

  // ------------------------------------------------------------ Schießen
  function refillTokens(m, now) {
    const dt = (now - m.tokenAt) / 1000; m.tokenAt = now;
    WEAPONS.forEach((w, i) => { m.tokens[i] = Math.min(2, m.tokens[i] + dt * w.rate * 1.08); });
  }

  /**
   * Prüft einen Schuss und rechnet Treffer aus. dirs = Richtung je Kugel.
   * Gibt false zurück, wenn der Schuss nicht zählt.
   */
  function fire(room, m, wi, origin, dirs, rewindMs) {
    const now = Date.now();
    const w = WEAPONS[wi];
    if (!w || !m.alive || room.state !== 'play') return false;
    if (m.reloadUntil) { if (now < m.reloadUntil) return false; finishReload(m); }
    refillTokens(m, now);
    if (m.tokens[wi] < 1 || m.ammo[wi] <= 0) return false;
    if (dirs.length !== w.pellets) return false;
    // Ursprung muss beim Auge sein
    const eye = [m.body.x, m.body.y + EYE_H, m.body.z];
    if (Math.hypot(origin[0] - eye[0], origin[1] - eye[1], origin[2] - eye[2]) > 2.2) return false;
    m.tokens[wi] -= 1; m.ammo[wi]--; m.w = wi;
    m.shieldUntil = 0; // wer schießt, verliert den Spawnschutz

    const t0 = now - clamp(rewindMs, 0, MAX_REWIND);
    const targets = [...room.members.values()].filter((o) => o !== m && o.alive).map((o) => ({ o, p: posAt(o, t0) }));
    const ends = [];
    const dmgTo = new Map();
    for (const raw of dirs) {
      const l = Math.hypot(raw[0], raw[1], raw[2]) || 1;
      const d = [raw[0] / l, raw[1] / l, raw[2] / l];
      let tMax = Math.min(w.range, rayWorld(origin, d, w.range));
      let hit = null;
      for (const tg of targets) {
        const h = rayPlayer(origin, d, tg.p);
        if (h && h.t < tMax) { tMax = h.t; hit = { o: tg.o, head: h.head }; }
      }
      ends.push([r2(origin[0] + d[0] * tMax), r2(origin[1] + d[1] * tMax), r2(origin[2] + d[2] * tMax), hit ? 1 : 0]);
      if (hit) {
        const cur = dmgTo.get(hit.o) || { dmg: 0, head: false };
        cur.dmg += damageAt(w, tMax, hit.head); cur.head = cur.head || hit.head;
        dmgTo.set(hit.o, cur);
      }
    }
    sendRoom(room, { t: 'shot', id: m.id, w: wi, o: origin.map(r2), e: ends }, m);
    for (const [o, { dmg, head }] of dmgTo) applyDamage(room, m, o, dmg, head, wi);
    return true;
  }

  function applyDamage(room, from, to, dmg, head, wi) {
    if (!to.alive || Date.now() < to.shieldUntil) return;
    to.hp -= dmg; to.lastHitBy = from.id;
    const killed = to.hp <= 0;
    send(from, { t: 'hit', to: to.id, dmg, head, kill: killed });
    send(to, { t: 'dmg', from: from.id, dmg, hp: Math.max(0, to.hp), p: [r2(from.body.x), r2(from.body.y), r2(from.body.z)] });
    if (to.bot && to.ai && !killed) { to.ai.see = from.id; to.ai.seenAt = Date.now() - 150; }
    if (killed) kill(room, from, to, wi, head);
  }

  function kill(room, killer, victim, wi, head) {
    victim.alive = false; victim.hp = 0; victim.deadAt = Date.now(); victim.deaths++; victim.streak = 0;
    if (killer && killer !== victim) { killer.kills++; killer.streak++; }
    sendRoom(room, {
      t: 'kill', k: killer ? killer.id : null, v: victim.id, w: wi, head: !!head,
      streak: killer && killer !== victim ? killer.streak : 0,
      s: [...room.members.values()].map((m) => [m.id, m.kills, m.deaths]),
    });
    if (killer && killer.kills >= KILL_LIMIT) endMatch(room);
  }

  function startReload(m, wi) {
    const w = WEAPONS[wi];
    if (!w || !m.alive || m.reloadUntil || m.ammo[wi] >= w.mag) return;
    m.reloadW = wi; m.reloadUntil = Date.now() + w.reload * 1000 * 0.9; // etwas Spielraum für Verzögerung
  }
  function finishReload(m) {
    if (m.reloadW >= 0) m.ammo[m.reloadW] = WEAPONS[m.reloadW].mag;
    m.reloadUntil = 0; m.reloadW = -1;
  }

  // ------------------------------------------------------------ Bewegung vom Client
  function handleState(me, msg) {
    const room = me.room;
    if (!room || !me.alive || msg.l !== me.life || !vec3(msg.p)) return;
    const now = Date.now();
    const dt = Math.max(0.02, (now - me.lastStateAt) / 1000);
    me.lastStateAt = now;
    const [x, y, z] = msg.p;
    const b = me.body;
    const horiz = Math.hypot(x - b.x, z - b.z);
    const maxH = SPRINT * 1.35 * Math.min(dt, 0.5) + 0.8;
    const maxUp = (JUMP_V * Math.min(dt, 0.5)) + 0.7;
    const bad = horiz > maxH || y - b.y > maxUp || y < -0.01 || y > MAX_FLOOR + 2.2 ||
      Math.abs(x) > ARENA_HALF || Math.abs(z) > ARENA_HALF;
    if (bad) {
      me.badMoves = (me.badMoves || 0) + 1;
      send(me, { t: 'correct', p: [r2(b.x), r2(b.y), r2(b.z)], life: me.life });
      return;
    }
    b.x = x; b.y = y; b.z = z;
    b.vy = num(msg.vy); b.ground = !!msg.g;
    me.yaw = num(msg.yaw); me.pitch = clamp(num(msg.pitch), -1.55, 1.55);
    if (Number.isInteger(msg.w) && WEAPONS[msg.w]) {
      if (msg.w !== me.w && me.reloadUntil) { me.reloadUntil = 0; me.reloadW = -1; } // Wechsel bricht Nachladen ab
      me.w = msg.w;
    }
    me.sprint = !!msg.s;
    recordHist(me, now);
    checkPickups(room, me);
  }

  function checkPickups(room, m) {
    if (m.hp >= MAX_HP) return;
    PICKUPS.forEach((pk, i) => {
      const st = room.pickups[i];
      if (!st.on) return;
      if (Math.hypot(m.body.x - pk.x, m.body.z - pk.z) < 1.3 && Math.abs(m.body.y - pk.y) < 1.2) {
        st.on = false; st.at = Date.now() + pk.respawn;
        m.hp = Math.min(MAX_HP, m.hp + pk.heal);
        sendRoom(room, { t: 'pk', i, on: 0, by: m.id, hp: m.hp });
      }
    });
  }

  // ------------------------------------------------------------ Bots
  function botThink(room, b, now, dt) {
    const ai = b.ai; if (!ai) return;
    const eye = [b.body.x, b.body.y + EYE_H, b.body.z];
    // Ziel suchen: nächster sichtbarer Gegner
    let target = null, td = 45;
    for (const o of room.members.values()) {
      if (o === b || !o.alive) continue;
      const d = Math.hypot(o.body.x - b.body.x, o.body.y - b.body.y, o.body.z - b.body.z);
      if (d < td && lineOfSight(eye, [o.body.x, o.body.y + 1.3, o.body.z])) { td = d; target = o; }
    }
    if (target) { if (ai.see !== target.id) { ai.see = target.id; ai.seenAt = now; } }
    else if (ai.see != null && now - ai.seenAt > 1500) ai.see = null;

    let f = 1, s = 0, sprint = true;
    if (target) {
      const dx = target.body.x - b.body.x, dz = target.body.z - b.body.z;
      const dy = target.body.y + 1.2 - eye[1];
      const wantYaw = Math.atan2(dx, dz), wantPitch = -Math.atan2(dy, Math.hypot(dx, dz));
      // weich drehen
      let dyaw = wantYaw - b.yaw; dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
      b.yaw += clamp(dyaw, -6 * dt, 6 * dt);
      b.pitch += clamp(wantPitch - b.pitch, -4 * dt, 4 * dt);
      if (now > ai.strafeAt) { ai.strafe = rand() < 0.5 ? -1 : 1; ai.strafeAt = now + 600 + rand() * 900; }
      f = td > 14 ? 0.6 : td < 6 ? -0.4 : 0; s = ai.strafe; sprint = false;
      // schießen, wenn grob gezielt und Reaktionszeit vorbei
      const aimed = Math.abs(dyaw) < 0.12;
      if (aimed && now - ai.seenAt > 380) {
        if (b.ammo[0] <= 0) { startReload(b, 0); }
        else {
          const base = dirFrom(b.yaw, b.pitch);
          const err = 0.035 + (td / 45) * 0.03;
          fire(room, b, 0, eye, [spreadDir(base, err, rand)], 0);
        }
      }
    } else {
      // Wegpunkt ansteuern
      if (!ai.wp || Math.hypot(ai.wp.x - b.body.x, ai.wp.z - b.body.z) < 1.5) ai.wp = WAYPOINTS[Math.floor(rand() * WAYPOINTS.length)];
      const dx = ai.wp.x - b.body.x, dz = ai.wp.z - b.body.z;
      let dyaw = Math.atan2(dx, dz) - b.yaw; dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
      b.yaw += clamp(dyaw, -5 * dt, 5 * dt);
      b.pitch *= 0.9;
      f = Math.abs(dyaw) > 1 ? 0.3 : 1;
      if (b.ammo[0] < WEAPONS[0].mag) startReload(b, 0);
    }
    if (b.reloadUntil && now >= b.reloadUntil) finishReload(b);
    // festgefahren? -> springen und neuen Wegpunkt
    let jump = false;
    if (now - ai.stuckAt > 900) {
      const moved = Math.hypot(b.body.x - ai.lastPos[0], b.body.z - ai.lastPos[1]);
      if (moved < 1 && !target) { jump = true; ai.wp = WAYPOINTS[Math.floor(rand() * WAYPOINTS.length)]; }
      ai.lastPos = [b.body.x, b.body.z]; ai.stuckAt = now;
    }
    stepBody(b.body, { f, s, yaw: b.yaw, jump, sprint }, dt);
    b.sprint = sprint && f > 0.5;
    recordHist(b, now);
    checkPickups(room, b);
  }

  // ------------------------------------------------------------ Spielablauf
  function endMatch(room) {
    if (room.state !== 'play') return;
    room.state = 'end'; room.nextAt = Date.now() + END_MS;
    const list = [...room.members.values()].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    const humanCount = humans(room).length;
    const ranking = list.map((m, i) => ({ id: m.id, name: m.name, bot: !!m.bot, k: m.kills, d: m.deaths, place: i + 1 }));
    for (const r of ranking) {
      if (r.bot) continue;
      store.recordMatch(r.name, r.k, r.d, r.place === 1 && humanCount >= 2);
    }
    for (const m of room.members.values()) m.alive = false;
    sendRoom(room, { t: 'end', ranking, next: END_MS, board: store.board() });
    for (const m of humans(room)) send(m, { t: 'stats', stats: store.stats(m.name) });
  }

  function newMatch(room) {
    room.state = 'play'; room.endsAt = Date.now() + MATCH_MS;
    room.pickups.forEach((p) => { p.on = true; });
    for (const m of room.members.values()) { m.kills = 0; m.deaths = 0; resetFighter(m); }
    for (const m of room.members.values()) spawn(room, m);
    roomInfo(room);
  }

  function tick() {
    const now = Date.now();
    const dt = Math.min(0.1, (now - lastTick) / 1000); lastTick = now;
    for (const room of rooms.values()) {
      if (room.state === 'end') { if (now >= room.nextAt) newMatch(room); continue; }
      if (now >= room.endsAt) { endMatch(room); continue; }
      room.pickups.forEach((p, i) => { if (!p.on && now >= p.at) { p.on = true; sendRoom(room, { t: 'pk', i, on: 1 }); } });
      for (const m of room.members.values()) {
        if (!m.alive) { if (m.deadAt && now - m.deadAt >= RESPAWN) spawn(room, m); continue; }
        if (m.bot) botThink(room, m, now, dt);
        else {
          if (m.reloadUntil && now >= m.reloadUntil) finishReload(m);
          // aus der Welt gefallen / zu lange nichts gesendet
          if (now - m.lastStateAt > 8000) { m.lastStateAt = now; }
        }
      }
      const snap = [];
      for (const m of room.members.values()) {
        if (!m.alive) continue;
        const flags = (m.body.ground ? 1 : 0) | (m.sprint ? 2 : 0) | (m.reloadUntil ? 4 : 0) | (now < m.shieldUntil ? 8 : 0);
        snap.push([m.id, r2(m.body.x), r2(m.body.y), r2(m.body.z), r3(m.yaw), r3(m.pitch), m.w, flags]);
      }
      const s = JSON.stringify({ t: 'snap', st: now, p: snap });
      for (const m of room.members.values()) if (!m.bot) m.conn.send(s);
    }
  }
  const startTimers = () => { if (!tickTimer) { lastTick = Date.now(); tickTimer = setInterval(tick, 1000 / TICK_HZ); } };
  const stopTimers = () => { clearInterval(tickTimer); tickTimer = null; };

  // ------------------------------------------------------------ Nachrichten
  function handleJoin(conn, msg) {
    const name = String(msg.name || '').trim();
    const fail = (text) => { conn.send(JSON.stringify({ t: 'error', text })); return null; };
    if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) return fail('Name: 3–16 Zeichen, nur Buchstaben, Zahlen, _');
    const lower = name.toLowerCase();
    if (store.isBanned(lower)) return fail('Du bist gebannt.');
    if ([...players.values()].some((p) => p.name.toLowerCase() === lower)) return fail('Name ist schon online.');
    if (BOT_NAMES.some((n) => n.toLowerCase() === lower)) return fail('Diesen Namen tragen die Bots.');
    const isAdmin = lower === ADMIN_NAME;
    if (isAdmin && (!adminPassword || !safeEqual(String(msg.password || ''), adminPassword))) return fail('Dieser Name ist geschützt (Admin-Passwort).');
    if (players.size >= MAX_PLAYERS) return fail('Server ist voll.');
    const color = COLORS.includes(msg.color) ? msg.color : COLORS[0];
    const me = { id: nextId++, conn, name, color, admin: isAdmin, room: null, rtt: 80, chatTokens: 5, chatAt: Date.now(), kills: 0, deaths: 0 };
    resetFighter(me);
    players.set(me.id, me);
    store.touch(name);
    startTimers();
    send(me, { t: 'welcome', id: me.id, admin: isAdmin, stats: store.stats(name), board: store.board(), online: players.size });
    return me;
  }

  function handleChat(me, msg) {
    const now = Date.now();
    me.chatTokens = Math.min(5, me.chatTokens + (now - me.chatAt) / 2000); me.chatAt = now;
    const text = String(msg.text || '').slice(0, 200).trim();
    if (!text || me.chatTokens < 1) return;
    me.chatTokens--;
    if (me.admin && text.startsWith('/')) return adminCommand(me, text);
    if (text.startsWith('/')) return sysMsg(me, 'Unbekannter Befehl.');
    if (!me.room) return;
    sendRoom(me.room, { t: 'chat', from: me.name, text, admin: me.admin, color: me.color });
  }

  function adminCommand(me, text) {
    const parts = text.slice(1).split(/\s+/);
    const cmd = parts[0], arg = parts[1] || '';
    const target = byName(arg);
    switch (cmd) {
      case 'kick': case 'ban':
        if (!arg) return sysMsg(me, `/${cmd} Name`);
        if (target?.admin) return sysMsg(me, 'Admins kann man nicht entfernen.');
        if (cmd === 'ban') store.addBan(arg, me.name);
        if (target) { send(target, { t: 'kicked', text: cmd === 'ban' ? 'Du wurdest gebannt.' : 'Du wurdest gekickt.' }); target.conn.close(); }
        else if (cmd === 'kick') return sysMsg(me, 'Spieler nicht gefunden.');
        sysMsg(me, `${target ? target.name : arg} wurde ${cmd === 'ban' ? 'gebannt' : 'gekickt'}.`);
        break;
      case 'unban': if (!arg) return sysMsg(me, '/unban Name'); store.removeBan(arg); sysMsg(me, `${arg} entbannt.`); break;
      case 'bans': sysMsg(me, `Gebannt: ${store.bans().join(', ') || '–'}`); break;
      case 'say': { const s = JSON.stringify({ t: 'announce', text: text.slice(5).trim().slice(0, 200) }); for (const p of players.values()) p.conn.send(s); break; }
      case 'end': if (me.room) endMatch(me.room); break;
      default: sysMsg(me, 'Admin: /kick Name · /ban Name · /unban Name · /bans · /say Text · /end (Runde beenden)');
    }
  }

  function handleMessage(me, msg) {
    const room = me.room;
    switch (msg.t) {
      case 'quick': return quickPlay(me);
      case 'create': return joinRoom(me, createRoom(true));
      case 'code': {
        const code = String(msg.code || '').toUpperCase().trim();
        const r = rooms.get(code);
        if (!r) return send(me, { t: 'error', text: `Raum ${code || '?'} gibt es nicht (mehr).` });
        return joinRoom(me, r);
      }
      case 'leave': removeFromRoom(me); return send(me, { t: 'left' });
      case 'st': return handleState(me, msg);
      case 'fire': {
        if (!room || msg.l !== me.life || !vec3(msg.o) || !Array.isArray(msg.d) || !msg.d.every(vec3)) return;
        // gesendete Position übernehmen, bevor geschossen wird
        if (vec3(msg.p)) handleState(me, { p: msg.p, l: msg.l, yaw: msg.yaw, pitch: msg.pitch, w: msg.w, g: msg.g });
        const ok = fire(room, me, msg.w | 0, msg.o, msg.d, me.rtt / 2 + INTERP_MS);
        if (!ok) send(me, { t: 'ammo', w: msg.w | 0, n: me.ammo[msg.w | 0] ?? 0, reloading: !!me.reloadUntil });
        return;
      }
      case 'reload': if (room) startReload(me, msg.w | 0); return;
      case 'ping': me.rtt = clamp(num(msg.rtt, me.rtt), 0, 1000); return send(me, { t: 'pong', c: msg.c });
      case 'bots': {
        if (!room || (room.host !== me.id && !me.admin)) return;
        room.bots = clamp(Math.floor(num(msg.n)), 0, ROOM_SIZE - 1);
        fillBots(room); roomInfo(room);
        return;
      }
      case 'color': if (COLORS.includes(msg.color)) { me.color = msg.color; if (room) roomInfo(room); } return;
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
          removeFromRoom(me);
          players.delete(me.id);
          if (players.size === 0) stopTimers();
        },
      };
    },
    stop() { stopTimers(); },
    // für Tests
    _rooms: rooms,
  };
}

