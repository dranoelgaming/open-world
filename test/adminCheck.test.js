import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAdminService } from '../server/adminCheck.js';

const login = (h, addr, name, password) => h(addr, { action: 'login', name, password });

test('Admin-Login: richtiges Passwort klappt, falsches nicht', async () => {
  const h = createAdminService({ adminPassword: 'geheim' });
  const ok = await login(h, 'a', 'DranoelGaming', 'geheim');
  assert.equal(ok.status, 200); assert.equal(ok.body.role, 'owner'); assert.ok(ok.body.token);
  assert.equal((await login(h, 'a', 'dranoelgaming', 'falsch')).status, 401);
  assert.equal((await login(h, 'a', 'jemand', 'geheim')).status, 401);
  assert.equal((await h('a', null)).status, 401);
});

test('Admin-Login: ohne gesetztes Passwort geht nichts', async () => {
  const h = createAdminService({ adminPassword: undefined });
  assert.equal((await login(h, 'a', 'dranoelgaming', '')).status, 401);
});

test('Admin-Login: Sperre nach zu vielen Fehlversuchen', async () => {
  let t = 1e12;
  const h = createAdminService({ adminPassword: 'geheim', now: () => t });
  for (let i = 0; i < 5; i++) assert.equal((await login(h, 'ip1', 'dranoelgaming', 'x')).status, 401);
  assert.equal((await login(h, 'ip1', 'dranoelgaming', 'geheim')).status, 429, 'gesperrt, auch mit richtigem Code');
  assert.equal((await login(h, 'ip2', 'dranoelgaming', 'geheim')).status, 200, 'andere Adresse nicht betroffen');
  t += 11 * 60 * 1000;
  assert.equal((await login(h, 'ip1', 'dranoelgaming', 'geheim')).status, 200, 'nach 10 Minuten wieder frei');
});

test('Zeit-Admins: Chef gibt Admin für 30 Minuten, danach ist Schluss', async () => {
  let t = 1e12;
  const h = createAdminService({ adminPassword: 'geheim', now: () => t });
  const owner = (await login(h, 'a', 'dranoelgaming', 'geheim')).body.token;
  const g = await h('a', { action: 'grant', token: owner, name: 'Max', minutes: 30 });
  assert.equal(g.status, 200);
  const code = g.body.grant.code;
  assert.match(code, /^[A-Z2-9]{6}$/);
  const max = await login(h, 'b', 'max', code.toLowerCase());
  assert.equal(max.status, 200); assert.equal(max.body.role, 'admin'); assert.equal(max.body.until, t + 30 * 60000);
  // Zeit-Admin darf keine Admins vergeben
  assert.equal((await h('b', { action: 'grant', token: max.body.token, name: 'tom', minutes: 5 })).status, 403);
  assert.equal((await h('b', { action: 'check', token: max.body.token })).status, 200);
  t += 31 * 60000;
  assert.equal((await h('b', { action: 'check', token: max.body.token })).status, 401, 'abgelaufen');
  assert.equal((await login(h, 'c', 'max', code)).body.error, 'Deine Admin-Zeit ist abgelaufen.');
});

test('Zeit-Admins: Chef kann Liste sehen und Admins entfernen', async () => {
  const h = createAdminService({ adminPassword: 'geheim' });
  const owner = (await login(h, 'a', 'dranoelgaming', 'geheim')).body.token;
  const code = (await h('a', { action: 'grant', token: owner, name: 'lea', minutes: -1 })).body.grant.code;
  const lea = (await login(h, 'b', 'lea', code)).body.token;
  const list = await h('a', { action: 'list', token: owner });
  assert.deepEqual(list.body.admins.map((x) => [x.name, x.until]), [['lea', null]]);
  await h('a', { action: 'revoke', token: owner, name: 'lea' });
  assert.equal((await h('b', { action: 'check', token: lea })).status, 401, 'entfernt = sofort kein Admin mehr');
  assert.equal((await h('a', { action: 'grant', token: owner, name: 'dranoelgaming', minutes: 5 })).status, 400);
  assert.equal((await h('a', { action: 'grant', token: owner, name: 'x', minutes: 0 })).status, 400);
  assert.equal((await h('a', { action: 'list', token: 'gefälscht.xyz' })).status, 401);
});
