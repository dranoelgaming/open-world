// Cloudflare Worker: liefert die Spieldateien aus und leitet WebSockets an ein
// Durable Object weiter, in dem die Spielwelt läuft und SQLite die Daten speichert.
import { DurableObject } from 'cloudflare:workers';
import { createGame } from '../server/game.js';
import { createStore } from '../server/store.js';
import { createBikeGame } from '../server/bike.js';
import { createBikeStore } from '../server/bikeStore.js';
import { createMonsterGame } from '../server/monster.js';
import { createMonsterStore } from '../server/monsterStore.js';
import { createArenaGame } from '../server/arena.js';
import { createArenaStore } from '../server/arenaStore.js';
import { FILES, BABYLON_VERSION } from './static.gen.js';
import { externalAssetUrl } from '../shared/assets.js';

// Babylon.js kommt vom npm-CDN (genau die Version aus package-lock), alles andere ist eingebettet.
const CDN = {
  '/lib/babylonjs/babylon.js': `https://cdn.jsdelivr.net/npm/babylonjs@${BABYLON_VERSION}/babylon.js`,
  '/lib/babylonjs-materials/babylonjs.materials.min.js': `https://cdn.jsdelivr.net/npm/babylonjs-materials@${BABYLON_VERSION}/babylonjs.materials.min.js`,
  '/lib/babylonjs-loaders/babylonjs.loaders.min.js': `https://cdn.jsdelivr.net/npm/babylonjs-loaders@${BABYLON_VERSION}/babylonjs.loaders.min.js`,
};

function sqlAdapter(ctx) {
  const sql = ctx.storage.sql;
  return { all: (q, ...p) => sql.exec(q, ...p).toArray(), run: (q, ...p) => { sql.exec(q, ...p); } };
}

function acceptSocket(game) {
  const [client, server] = Object.values(new WebSocketPair());
  server.accept();
  const c = game.connect({
    send: (s) => { try { server.send(s); } catch {} },
    close: () => { try { server.close(1000, 'bye'); } catch {} c.onClose(); },
  });
  server.addEventListener('message', (e) => c.onMessage(e.data));
  server.addEventListener('close', () => c.onClose());
  server.addEventListener('error', () => c.onClose());
  return new Response(null, { status: 101, webSocket: client });
}

export class GameRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.game = createGame({ store: createStore(sqlAdapter(ctx)), adminPassword: env.ADMIN_PASSWORD });
  }
  async fetch(request) {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket erwartet', { status: 426 });
    return acceptSocket(this.game);
  }
}

/** Mountainbike 3D: alle 100 Strecken in einem Objekt, Bestenlisten im eigenen SQLite-Speicher. */
export class BikeRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.game = createBikeGame({ store: createBikeStore(sqlAdapter(ctx)), adminPassword: env.ADMIN_PASSWORD });
  }
  async fetch(request) {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket erwartet', { status: 426 });
    return acceptSocket(this.game);
  }
}

/** Monster Morph: Online-Rennen (Lobby, Räume, Bestenliste) in einem Objekt. */
export class MonsterRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.game = createMonsterGame({ store: createMonsterStore(sqlAdapter(ctx)), adminPassword: env.ADMIN_PASSWORD });
  }
  async fetch(request) {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket erwartet', { status: 426 });
    return acceptSocket(this.game);
  }
}

/** Blitzfeld: 3D-Online-Shooter (Räume, Bots, Bestenliste) in einem Objekt. */
export class ArenaRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.game = createArenaGame({ store: createArenaStore(sqlAdapter(ctx)), adminPassword: env.ADMIN_PASSWORD });
  }
  async fetch(request) {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket erwartet', { status: 426 });
    return acceptSocket(this.game);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/ws') return env.ROOM.get(env.ROOM.idFromName('main')).fetch(request);
    if (url.pathname === '/bike-ws') return env.BIKE.get(env.BIKE.idFromName('main')).fetch(request);
    if (url.pathname === '/monster-ws') return env.MONSTER.get(env.MONSTER.idFromName('main')).fetch(request);
    if (url.pathname === '/arena-ws') return env.ARENA.get(env.ARENA.idFromName('main')).fetch(request);
    if (url.pathname === '/arena') return Response.redirect(url.origin + '/arena/', 301);
    if (url.pathname === '/bike') return Response.redirect(url.origin + '/bike/', 301);
    if (url.pathname === '/monster') return Response.redirect(url.origin + '/monster/', 301);
    if (url.pathname === '/health') return new Response('ok');
    if (CDN[url.pathname]) {
      const r = await fetch(CDN[url.pathname], { cf: { cacheEverything: true, cacheTtl: 86400 } });
      return new Response(r.body, { status: r.status, headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'public, max-age=86400' } });
    }
    if (url.pathname.startsWith('/ext/')) {
      const src = externalAssetUrl(url.pathname.slice(5));
      if (!src) return new Response('Nicht gefunden', { status: 404 });
      const r = await fetch(src, { cf: { cacheEverything: true, cacheTtl: 604800 } });
      return new Response(r.body, { status: r.status, headers: { 'content-type': r.headers.get('content-type') || 'application/octet-stream', 'cache-control': 'public, max-age=604800' } });
    }
    const f = FILES[url.pathname];
    if (!f) return new Response('Nicht gefunden', { status: 404 });
    return new Response(f.body, { headers: { 'content-type': f.type, 'cache-control': 'no-cache' } });
  },
};
