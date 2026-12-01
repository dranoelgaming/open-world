// Monster Morph – Online-Rennen, unabhängig vom Transport.
// Läuft lokal in Node (server/index.js, Pfad /monster-ws) und auf Cloudflare im Durable Object MonsterRoom.
// Bis zu 6 Spieler laufen dieselbe Strecke; wer im Ziel die meiste Kraft hat, gewinnt.
import { ADMIN_NAME } from '../shared/world.js';
import { makeLevel, power, GENE_KEYS, GENES, TRACK_HALF, RUN_SPEED, START_MASS, emptyGenes } from '../shared/monster.js';

const TICK_HZ = 10;
const MAX_MESSAGE = 4 * 1024;
const MAX_PLAYERS = 120;
export const ROOM_SIZE = 6;
export const COIN_REWARD = [80, 50, 30, 15, 15, 15];
export const GIFT_MAX = 500;        // pro Geschenk
export const GIFT_DAILY = 1000;     // pro Spieler und Tag (Admin unbegrenzt)

function safeEqual(a, b) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/**
 * @param {object} o
 * @param {object} o.store  Persistenz (server/monsterStore.js)
 * @param {string} o.adminPassword
 * @param {boolean} [o.fast]  kurze Wartezeiten (für Tests)
 */
export function createMonsterGame({ store, adminPassword, fast = false }) {
  const LOBBY_MS = fast ? 600 : 12000;   // Countdown, sobald 2 Spieler da sind
  const FULL_MS = fast ? 300 : 3000;     // Countdown, wenn der Raum voll ist
  const READY_MS = fast ? 300 : 3500;    // 3-2-1 vor dem Lauf
  const GRACE_MS = fast ? 1500 : 25000;  // so lange warten, nachdem der Erste im Ziel ist
  const players = new Map(), rooms = new Map();
  let nextId = 1, nextRoom = 1, tickTimer = null;

  const send = (p, msg) => p.conn.send(JSON.stringify(msg));
  const sendAll = (list, msg) => { const s = JSON.stringify(msg); for (const p of list) p.conn.send(s); };
  const members = (room) => [...room.players.values()];
  const pub = (p) => ({ id: p.id, name: p.name, skin: p.skin, level: p.level, admin: p.admin });
  const byName = (n) => [...players.values()].find((p) => p.name.toLowerCase() === String(n).toLowerCase());
  const sysMsg = (p, text) => send(p, { t: 'chat', from: 'System', text, sys: true });
  const sysAll = (text) => sendAll(players.values(), { t: 'chat', from: 'System', text, sys: true });
  const who = () => sendAll(players.values(), { t: 'who', players: [...players.values()].map((p) => ({ name: p.name, admin: p.admin, racing: !!(p.room && p.room.state === 'race') })) });

  function lobbyInfo(room) {
    sendAll(members(room), { t: 'lobby', room: room.id, players: members(room).map(pub), startIn: room.startAt ? Math.max(0, room.startAt - Date.now()) : null, size: ROOM_SIZE });
  }

  function findRoom() {
    for (const r of rooms.values()) if (r.state === 'lobby' && r.players.size < ROOM_SIZE) return r;
    const r = { id: nextRoom++, state: 'lobby', players: new Map(), startAt: 0, level: 1, best: 0, raceStart: 0, firstFinish: 0 };
    rooms.set(r.id, r);
    return r;
  }

  function joinQueue(me) {
    if (me.room) return;
    const room = findRoom();
    room.players.set(me.id, me); me.room = room;
    const now = Date.now();
    if (room.players.size >= 2 && !room.startAt) room.startAt = now + LOBBY_MS;
    if (room.players.size >= ROOM_SIZE) room.startAt = Math.min(room.startAt, now + FULL_MS);
    lobbyInfo(room);
  }

  function leaveRoom(me) {
    const room = me.room; if (!room) return;
    room.players.delete(me.id); me.room = null;
    if (room.players.size === 0) { rooms.delete(room.id); return; }
    if (room.state === 'lobby') {
      if (room.players.size < 2) room.startAt = 0;
      lobbyInfo(room);
    } else {
      sendAll(members(room), { t: 'player_leave', id: me.id });
      maybeFinish(room);
    }
  }

  function startRace(room) {
    const list = members(room);
    // Strecke passend zum mittleren Level der Spieler
    const levels = list.map((p) => p.level).sort((a, b) => a - b);
    room.level = clamp(levels[Math.floor(levels.length / 2)], 1, 40);
    room.best = makeLevel(room.level).best;
    room.state = 'race';
    room.raceStart = Date.now() + READY_MS;
    room.length = makeLevel(room.level).length;
    for (const p of list) Object.assign(p, { z: 0, x: 0, mass: START_MASS, genes: emptyGenes(), anim: 0, done: false, dead: false, finishAt: 0, finalPower: 0 });
    sendAll(list, { t: 'start', level: room.level, in: READY_MS, players: list.map(pub) });
  }

  function maybeFinish(room) {
    if (room.state !== 'race') return;
    const list = members(room);
    const now = Date.now();
    const allDone = list.every((p) => p.done);
    const timeout = now > room.raceStart + (room.length / RUN_SPEED) * 1000 + 40000;
    if (!allDone && !timeout && !(room.firstFinish && now > room.firstFinish + GRACE_MS)) return;
    room.state = 'done';
    const ranked = list.slice().sort((a, b) => {
      if (!!b.finishAt !== !!a.finishAt) return b.finishAt ? 1 : -1;
      if (a.finishAt) return b.finalPower - a.finalPower || a.finishAt - b.finishAt;
      return b.z - a.z;
    });
    const results = ranked.map((p, i) => {
      const pw = p.finishAt ? p.finalPower : 0;
      store.recordRace(p.name, i + 1, pw);
      return { id: p.id, name: p.name, place: i + 1, power: pw, finished: !!p.finishAt, coins: COIN_REWARD[i] ?? 15 };
    });
    sendAll(list, { t: 'results', results, board: store.board() });
    for (const p of list) { p.room = null; send(p, { t: 'stats', stats: store.stats(p.name) }); }
    rooms.delete(room.id);
  }

  function tick() {
    const now = Date.now();
    for (const room of rooms.values()) {
      if (room.state === 'lobby' && room.startAt && now >= room.startAt) startRace(room);
      else if (room.state === 'race') {
        const list = members(room);
        sendAll(list, { t: 'snap', p: list.map((p) => [p.id, +p.z.toFixed(2), +p.x.toFixed(2), Math.round(p.mass * 10) / 10, GENE_KEYS.map((k) => p.genes[k]), p.anim, p.done ? (p.dead ? 2 : 1) : 0]) });
        maybeFinish(room);
      }
    }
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
    if (isAdmin && (!adminPassword || !safeEqual(String(msg.password || ''), adminPassword))) return fail('Dieser Name ist geschützt (Admin-Passwort).');
    if (players.size >= MAX_PLAYERS) return fail('Server ist voll.');
    const me = {
      id: nextId++, conn, name, room: null, admin: isAdmin, chatTokens: 5, chatAt: Date.now(),
      skin: clamp(Math.floor(num(msg.skin)), 0, 3), level: clamp(Math.floor(num(msg.level, 1)), 1, 999),
      z: 0, x: 0, mass: START_MASS, genes: emptyGenes(), anim: 0, done: false, dead: false, finishAt: 0, finalPower: 0,
    };
    players.set(me.id, me);
    store.touch(name);
    startTimers();
    send(me, { t: 'welcome', id: me.id, admin: isAdmin, stats: store.stats(name), board: store.board(), online: players.size, giftMax: GIFT_MAX, giftDaily: GIFT_DAILY, sentToday: store.sentToday(name) });
    for (const g of store.takeGifts(name)) send(me, { t: 'gift_in', from: g.from, amount: g.amount, offline: true });
    sysAll(`${name} ist online.`);
    who();
    return me;
  }

  /** Position und Zustand des Monsters – mit Plausibilitätsprüfung gegen Schummeln. */
  function handleState(me, msg) {
    const room = me.room;
    if (!room || room.state !== 'race' || me.done) return;
    const now = Date.now();
    const elapsed = Math.max(0, (now - room.raceStart) / 1000);
    const zMax = RUN_SPEED * (fast ? 400 : 1.12) * elapsed + 3;
    me.z = clamp(Math.max(me.z, num(msg.z)), 0, Math.min(zMax, room.length + 30));
    me.x = clamp(num(msg.x), -TRACK_HALF, TRACK_HALF);
    if (Array.isArray(msg.g) && msg.g.length === GENE_KEYS.length) {
      GENE_KEYS.forEach((k, i) => { me.genes[k] = clamp(Math.floor(num(msg.g[i])), 0, GENES[k].max); });
    }
    // Kraft darf die bestmögliche Route nicht deutlich übersteigen
    const maxPower = room.best * 1.25 + 20;
    me.mass = clamp(num(msg.m, me.mass), 0, maxPower / (power(1, me.genes) || 1));
    me.anim = Math.floor(num(msg.a)) & 0xff;
  }

  function handleFinish(me, dead) {
    const room = me.room;
    if (!room || room.state !== 'race' || me.done) return;
    if (!dead && me.z < room.length - 2) return; // noch nicht im Ziel
    me.done = true; me.dead = dead;
    if (!dead) {
      me.finishAt = Date.now(); me.finalPower = power(me.mass, me.genes);
      if (!room.firstFinish) room.firstFinish = me.finishAt;
      sendAll(members(room), { t: 'finished', id: me.id, name: me.name, power: me.finalPower });
    } else sendAll(members(room), { t: 'out', id: me.id, name: me.name });
    maybeFinish(room);
  }

  function handleEmote(me, msg) {
    const room = me.room; if (!room) return;
    const now = Date.now();
    if (now - (me.emoteAt || 0) < 1500) return;
    me.emoteAt = now;
    const e = ['roar', 'gg', 'lol', 'wow'].includes(msg.e) ? msg.e : null;
    if (e) sendAll(members(room), { t: 'emote', id: me.id, e });
  }

  function handleChat(me, msg) {
    const now = Date.now();
    me.chatTokens = Math.min(5, me.chatTokens + (now - me.chatAt) / 2000); me.chatAt = now;
    const text = String(msg.text || '').slice(0, 200).trim();
    if (!text || me.chatTokens < 1) return;
    me.chatTokens--;
    if (text.startsWith('/gift ') || text.startsWith('/schenken ')) {
      const [, to, amount] = text.split(/\s+/);
      return handleGift(me, { to, amount: Number(amount) });
    }
    if (me.admin && text.startsWith('/')) return adminCommand(me, text);
    if (text.startsWith('/')) return sysMsg(me, 'Befehle: /gift Name Anzahl');
    sendAll(players.values(), { t: 'chat', from: me.name, text, admin: me.admin });
  }

  /** Münzen verschenken. Die Münzen liegen beim Spieler im Browser, daher Obergrenzen pro Geschenk und Tag. */
  function handleGift(me, msg) {
    const amount = Math.floor(num(Number(msg.amount)));
    const toName = String(msg.to || '').trim();
    const fail = (text) => send(me, { t: 'gift_fail', text });
    if (!/^[A-Za-z0-9_]{3,16}$/.test(toName)) return fail('Unbekannter Spieler.');
    if (toName.toLowerCase() === me.name.toLowerCase()) return fail('Du kannst dir nicht selbst etwas schenken.');
    const max = me.admin ? 100000 : GIFT_MAX;
    if (!(amount >= 1 && amount <= max)) return fail(`Anzahl: 1 bis ${max} Münzen.`);
    const target = byName(toName);
    const display = target ? target.name : store.known(toName);
    if (!display) return fail(`${toName} hat noch nie online gespielt.`);
    if (!me.admin) {
      const sent = store.sentToday(me.name);
      if (sent + amount > GIFT_DAILY) return fail(`Tageslimit: noch ${Math.max(0, GIFT_DAILY - sent)} Münzen heute.`);
      store.addSent(me.name, amount);
    }
    if (target) send(target, { t: 'gift_in', from: me.name, amount, admin: me.admin });
    else store.queueGift(display, me.name, amount);
    send(me, { t: 'gift_ok', to: display, amount, free: me.admin, offline: !target, sentToday: store.sentToday(me.name) });
    if (amount >= 100) sendAll(players.values(), { t: 'chat', from: 'System', text: `🎁 ${me.name} schenkt ${display} ${amount} Münzen!`, sys: true });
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
        if (target) {
          send(target, { t: 'kicked', text: cmd === 'ban' ? 'Du wurdest gebannt.' : 'Du wurdest gekickt.' });
          target.conn.close();
        } else if (cmd === 'kick') return sysMsg(me, 'Spieler nicht gefunden.');
        sysAll(`${target ? target.name : arg} wurde ${cmd === 'ban' ? 'gebannt' : 'gekickt'}.`);
        break;
      case 'unban':
        if (!arg) return sysMsg(me, '/unban Name');
        store.removeBan(arg);
        sysMsg(me, `${arg} entbannt.`);
        break;
      case 'bans':
        sysMsg(me, `Gebannt: ${store.bans().join(', ') || '–'}`);
        break;
      case 'say':
        sendAll(players.values(), { t: 'announce', text: text.slice(5).trim().slice(0, 200) });
        break;
      case 'coins':
        return handleGift(me, { to: arg, amount: Number(parts[2]) });
      default:
        sysMsg(me, 'Admin: /kick Name · /ban Name · /unban Name · /bans · /say Text · /coins Name Anzahl · /gift Name Anzahl');
    }
  }

  function handleMessage(me, msg) {
    switch (msg.t) {
      case 'queue': me.skin = clamp(Math.floor(num(msg.skin, me.skin)), 0, 3); me.level = clamp(Math.floor(num(msg.level, me.level)), 1, 999); return joinQueue(me);
      case 'leave': return leaveRoom(me);
      case 'state': return handleState(me, msg);
      case 'finish': return handleFinish(me, false);
      case 'dead': return handleFinish(me, true);
      case 'emote': return handleEmote(me, msg);
      case 'chat': return handleChat(me, msg);
      case 'gift': return handleGift(me, msg);
      case 'kick': case 'ban': case 'unban':
        if (me.admin) adminCommand(me, `/${msg.t} ${String(msg.name || '')}`);
        return;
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
          leaveRoom(me);
          players.delete(me.id);
          sysAll(`${me.name} ist offline.`);
          who();
          if (players.size === 0) stopTimers();
        },
      };
    },
    stop() { stopTimers(); },
  };
}
