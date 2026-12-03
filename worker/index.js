// Cloudflare Worker: liefert die Spieldateien aus und leitet WebSockets an ein
// Durable Object weiter, in dem die Spielwelt läuft und SQLite die Daten speichert.
import { DurableObject } from 'cloudflare:workers';
import { createGame } from '../server/game.js';
import { createStore } from '../server/store.js';
import { createBikeGame } from '../server/bike.js';
import { createBikeStore } from '../server/bikeStore.js';
import { createMonsterGame } from '../server/monster.js';
import { createMonsterStore } from '../server/monsterStore.js';
import { FILES, BABYLON_VERSION } from './static.gen.js';
import { externalAssetUrl } from '../shared/assets.js';
import { createAdminService, createAdminStore } from '../server/adminCheck.js';

const NOT_FOUND = `<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Nicht gefunden</title><body style="font:18px system-ui;background:#111;color:#eee;padding:24px;line-height:1.6">
<h1>🤔 Seite nicht gefunden</h1><p>Hier geht's zu den Spielen:</p>
<p>🌍 <a style="color:#6cf" href="/">Open World</a><br>🚲 <a style="color:#6cf" href="/fahrrad/">Fahrrad-Simulator</a><br>🛹 <a style="color:#6cf" href="/skate/">Skate-Simulator</a><br>🚵 <a style="color:#6cf" href="/bike/">Mountainbike 3D</a><br>👹 <a style="color:#6cf" href="/monster/">Monster Morph</a></p></body></html>`;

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

/** Admin-System (Chef + Zeit-Admins) für Fahrrad- und Skate-Simulator, Liste im eigenen SQLite-Speicher. */
export class AdminRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.handle = createAdminService({ adminPassword: env.ADMIN_PASSWORD, store: createAdminStore(sqlAdapter(ctx)) });
  }
  async fetch(request) {
    let body = null;
    try { body = JSON.parse((await request.text()).slice(0, 2048)); } catch {}
    const r = await this.handle(request.headers.get('cf-connecting-ip') || 'x', body);
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/ws') return env.ROOM.get(env.ROOM.idFromName('main')).fetch(request);
    if (url.pathname === '/bike-ws') return env.BIKE.get(env.BIKE.idFromName('main')).fetch(request);
    if (url.pathname === '/monster-ws') return env.MONSTER.get(env.MONSTER.idFromName('main')).fetch(request);
    if (url.pathname === '/bike') return Response.redirect(url.origin + '/bike/', 301);
    if (url.pathname === '/monster') return Response.redirect(url.origin + '/monster/', 301);
    if (url.pathname === '/fahrrad') return Response.redirect(url.origin + '/fahrrad/', 301);
    if (url.pathname === '/skate') return Response.redirect(url.origin + '/skate/', 301);
    if (url.pathname === '/health') return new Response('ok');
    if (url.pathname === '/api/admin' && request.method === 'POST') return env.ADMIN.get(env.ADMIN.idFromName('main')).fetch(request);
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
    let f = FILES[url.pathname];
    if (!f) {
      // Großbuchstaben (z. B. „/Fahrrad“ vom iPad), fehlender Schrägstrich, Leerzeichen/Satzzeichen am Ende
      const p = decodeURIComponent(url.pathname).toLowerCase().trim().replace(/[\s.,;:!?)\]>*]+$/, '');
      const alt = [p, p + '/', p.replace(/\/index\.html$/, '/')].find((x) => FILES[x]);
      if (alt && alt !== url.pathname) return Response.redirect(url.origin + alt + url.search, 302);
      return new Response(NOT_FOUND, { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } });
    }
    return new Response(f.body, { headers: { 'content-type': f.type, 'cache-control': 'no-cache' } });
  },
};
