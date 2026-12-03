// Admin-Login für die Einzelspieler-Spiele (Fahrrad- und Skate-Simulator).
// Prüft Name + Admin-Passwort und bremst Durchprobieren (5 Fehlversuche pro 10 Minuten und Adresse).
import { ADMIN_NAME } from '../shared/world.js';

function safeEqual(a, b) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export function createAdminCheck({ adminPassword, now = () => Date.now(), maxFails = 5, windowMs = 10 * 60 * 1000 }) {
  const fails = new Map(); // Adresse -> { n, until }
  return function check(addr, body) {
    const t = now();
    const f = fails.get(addr);
    if (f && f.until > t && f.n >= maxFails) return { status: 429, body: { ok: false, error: 'Zu viele Versuche. Bitte später nochmal.' } };
    const name = String(body?.name || '').trim().toLowerCase();
    const pw = String(body?.password || '');
    if (adminPassword && name === ADMIN_NAME && safeEqual(pw, adminPassword)) { fails.delete(addr); return { status: 200, body: { ok: true } }; }
    const cur = f && f.until > t ? f : { n: 0, until: t + windowMs };
    cur.n++; fails.set(addr, cur);
    if (fails.size > 5000) for (const [k, v] of fails) if (v.until <= t) fails.delete(k);
    return { status: 401, body: { ok: false, error: 'Falscher Name oder Admin-Code.' } };
  };
}
