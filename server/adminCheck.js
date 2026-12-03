// Admin-System für die Einzelspieler-Spiele (Fahrrad- und Skate-Simulator).
//
// - dranoelgaming ist der Chef („owner“): Login mit dem Admin-Passwort des Servers (ADMIN_PASSWORD).
// - Der Chef kann anderen Spielern für eine Zeitspanne Admin geben. Sie bekommen einen Admin-Code
//   und loggen sich mit ihrem Namen + Code ein. Nach Ablauf (oder wenn der Chef sie entfernt) ist Schluss.
// - Nach dem Login gibt es ein signiertes Token (HMAC mit dem Admin-Passwort), mit dem der Client
//   regelmäßig nachfragt, ob er noch Admin ist, und der Chef Admins verwaltet.
// - Durchprobieren wird gebremst: 5 Fehlversuche pro 10 Minuten und Adresse.
import { ADMIN_NAME } from '../shared/world.js';

export const MAX_GRANT_MIN = 60 * 24 * 365; // höchstens ein Jahr
const FOREVER = 8.64e15;
const OWNER_TOKEN_MS = 12 * 3600 * 1000;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function safeEqual(a, b) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
export const normName = (n) => String(n || '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 24);
const validName = (n) => /^[a-z0-9äöüß_\- .]{2,24}$/.test(n);

const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const utf8 = (s) => new TextEncoder().encode(s);

/** Speicher für vergebene Admin-Zeiten (SQLite über { all, run }). */
export function createAdminStore(sql) {
  sql.run('CREATE TABLE IF NOT EXISTS admin_grants (name TEXT PRIMARY KEY, code TEXT NOT NULL, until INTEGER NOT NULL, created INTEGER NOT NULL)');
  return {
    get: (name) => sql.all('SELECT name, code, until, created FROM admin_grants WHERE name = ?', name)[0] || null,
    put: (g) => sql.run('INSERT OR REPLACE INTO admin_grants (name, code, until, created) VALUES (?, ?, ?, ?)', g.name, g.code, g.until, g.created),
    del: (name) => sql.run('DELETE FROM admin_grants WHERE name = ?', name),
    list: () => sql.all('SELECT name, code, until, created FROM admin_grants ORDER BY until'),
    purge: (t) => sql.run('DELETE FROM admin_grants WHERE until <= ?', t),
  };
}

/** Speicher nur im Arbeitsspeicher (für Tests). */
export function memoryAdminStore() {
  const m = new Map();
  return {
    get: (n) => m.get(n) || null, put: (g) => m.set(g.name, { ...g }), del: (n) => m.delete(n),
    list: () => [...m.values()].sort((a, b) => a.until - b.until), purge: (t) => { for (const [k, v] of m) if (v.until <= t) m.delete(k); },
  };
}

export function createAdminService({ adminPassword, store = memoryAdminStore(), now = () => Date.now(), maxFails = 5, windowMs = 10 * 60 * 1000, random = Math.random }) {
  const fails = new Map(); // Adresse -> { n, until }
  let keyP = null;
  const key = () => (keyP ||= crypto.subtle.importKey('raw', utf8('adm:' + adminPassword), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']));
  async function sign(payload) { return b64u(await crypto.subtle.sign('HMAC', await key(), utf8(payload))); }
  async function makeToken(name, role, exp) {
    const p = b64u(utf8(JSON.stringify({ n: name, r: role, e: exp })));
    return p + '.' + (await sign(p));
  }
  async function readToken(tok) {
    if (!adminPassword || typeof tok !== 'string' || tok.length > 600) return null;
    const [p, s] = tok.split('.');
    if (!p || !s || !safeEqual(s, await sign(p))) return null;
    try {
      const d = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(p.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))));
      if (!d || d.e <= now()) return null;
      if (d.r === 'admin') { // Zeit-Admin: muss noch in der Liste stehen (Chef kann entfernen)
        const g = store.get(d.n);
        if (!g || g.until <= now()) return null;
        d.e = Math.min(d.e, g.until);
      }
      return d;
    } catch { return null; }
  }
  const blocked = (addr) => { const f = fails.get(addr); return f && f.until > now() && f.n >= maxFails; };
  function fail(addr) {
    const t = now(), f = fails.get(addr);
    const cur = f && f.until > t ? f : { n: 0, until: t + windowMs };
    cur.n++; fails.set(addr, cur);
    if (fails.size > 5000) for (const [k, v] of fails) if (v.until <= t) fails.delete(k);
  }
  const res = (status, body) => ({ status, body });
  const info = (g) => ({ name: g.name, code: g.code, until: g.until >= FOREVER ? null : g.until, created: g.created });

  async function login(addr, body) {
    if (blocked(addr)) return res(429, { ok: false, error: 'Zu viele Versuche. Bitte später nochmal.' });
    const name = normName(body?.name), pw = String(body?.password || '');
    if (adminPassword && name === ADMIN_NAME && safeEqual(pw, adminPassword)) {
      fails.delete(addr);
      const exp = now() + OWNER_TOKEN_MS;
      return res(200, { ok: true, role: 'owner', name, until: null, token: await makeToken(name, 'owner', exp) });
    }
    const g = adminPassword && name !== ADMIN_NAME ? store.get(name) : null;
    if (g && g.until > now() && safeEqual(pw.trim().toUpperCase(), g.code)) {
      fails.delete(addr);
      return res(200, { ok: true, role: 'admin', name, until: g.until >= FOREVER ? null : g.until, token: await makeToken(name, 'admin', g.until) });
    }
    fail(addr);
    if (g && g.until <= now()) return res(401, { ok: false, error: 'Deine Admin-Zeit ist abgelaufen.' });
    return res(401, { ok: false, error: 'Falscher Name oder Admin-Code.' });
  }

  /** Eine Anfrage an /api/admin: { action, ... }. Gibt { status, body } zurück. */
  return async function handle(addr, body) {
    const action = body?.action || 'login';
    if (action === 'login') return login(addr, body);
    const who = await readToken(body?.token);
    if (!who) return res(401, { ok: false, error: 'Nicht (mehr) eingeloggt.' });
    if (action === 'check') return res(200, { ok: true, role: who.r, name: who.n, until: who.r === 'owner' ? null : (who.e >= FOREVER ? null : who.e) });
    // Ab hier nur der Chef
    if (who.r !== 'owner') return res(403, { ok: false, error: `Das darf nur ${ADMIN_NAME}.` });
    store.purge(now());
    if (action === 'list') return res(200, { ok: true, admins: store.list().map(info) });
    const name = normName(body?.name);
    if (action === 'revoke') { store.del(name); return res(200, { ok: true, admins: store.list().map(info) }); }
    if (action === 'grant') {
      if (!validName(name) || name === ADMIN_NAME) return res(400, { ok: false, error: 'Ungültiger Name (2–24 Zeichen).' });
      const min = Number(body?.minutes);
      if (!(min === -1 || (Number.isFinite(min) && min >= 1 && min <= MAX_GRANT_MIN))) return res(400, { ok: false, error: 'Ungültige Zeitspanne.' });
      const old = store.get(name);
      if (!old && store.list().length >= 200) return res(400, { ok: false, error: 'Zu viele Admins.' });
      let code = '';
      for (let i = 0; i < 6; i++) code += CODE_CHARS[Math.floor(random() * CODE_CHARS.length)];
      // Verlängern: Code bleibt gleich, wenn der Admin noch aktiv ist
      if (old && old.until > now() && body?.extend) code = old.code;
      const base = body?.extend && old && old.until > now() ? old.until : now();
      const g = { name, code, until: min === -1 ? FOREVER : Math.round(base + min * 60000), created: now() };
      store.put(g);
      return res(200, { ok: true, grant: info(g), admins: store.list().map(info) });
    }
    return res(400, { ok: false, error: 'Unbekannte Aktion.' });
  };
}
