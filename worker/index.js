// Cloudflare Worker: liefert die Spieldateien aus und leitet WebSockets an ein
// Durable Object weiter, in dem die Spielwelt läuft und SQLite die Daten speichert.
import { DurableObject } from 'cloudflare:workers';
import { createGame } from '../server/game.js';
import { createStore } from '../server/store.js';
import { FILES, BABYLON_VERSION } from './static.gen.js';
import { externalAssetUrl } from '../shared/assets.js';

// Babylon.js kommt vom npm-CDN (genau die Version aus package-lock), alles andere ist eingebettet.
const CDN = {
  '/lib/babylonjs/babylon.js': `https://cdn.jsdelivr.net/npm/babylonjs@${BABYLON_VERSION}/babylon.js`,
  '/lib/babylonjs-materials/babylonjs.materials.min.js': `https://cdn.jsdelivr.net/npm/babylonjs-materials@${BABYLON_VERSION}/babylonjs.materials.min.js`,
  '/lib/babylonjs-loaders/babylonjs.loaders.min.js': `https://cdn.jsdelivr.net/npm/babylonjs-loaders@${BABYLON_VERSION}/babylonjs.loaders.min.js`,
};

export class GameRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const sql = ctx.storage.sql;
    const store = createStore({
      all: (q, ...p) => sql.exec(q, ...p).toArray(),
      run: (q, ...p) => { sql.exec(q, ...p); },
    });
    this.game = createGame({ store, adminPassword: env.ADMIN_PASSWORD });
  }

  async fetch(request) {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket erwartet', { status: 426 });
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    const c = this.game.connect({
      send: (s) => { try { server.send(s); } catch {} },
      close: () => { try { server.close(1000, 'bye'); } catch {} c.onClose(); },
    });
    server.addEventListener('message', (e) => c.onMessage(e.data));
    server.addEventListener('close', () => c.onClose());
    server.addEventListener('error', () => c.onClose());
    return new Response(null, { status: 101, webSocket: client });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/ws') return env.ROOM.get(env.ROOM.idFromName('main')).fetch(request);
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
