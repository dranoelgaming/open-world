import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAdminCheck } from '../server/adminCheck.js';

test('Admin-Login: richtiger Code klappt, falscher nicht', () => {
  const check = createAdminCheck({ adminPassword: 'geheim' });
  assert.equal(check('a', { name: 'DranoelGaming', password: 'geheim' }).status, 200);
  assert.equal(check('a', { name: 'dranoelgaming', password: 'falsch' }).status, 401);
  assert.equal(check('a', { name: 'jemand', password: 'geheim' }).status, 401);
  assert.equal(check('a', null).status, 401);
});

test('Admin-Login: ohne gesetztes Passwort geht nichts', () => {
  const check = createAdminCheck({ adminPassword: undefined });
  assert.equal(check('a', { name: 'dranoelgaming', password: '' }).status, 401);
});

test('Admin-Login: Sperre nach zu vielen Fehlversuchen', () => {
  let t = 0;
  const check = createAdminCheck({ adminPassword: 'geheim', now: () => t });
  for (let i = 0; i < 5; i++) assert.equal(check('ip1', { name: 'dranoelgaming', password: 'x' }).status, 401);
  assert.equal(check('ip1', { name: 'dranoelgaming', password: 'geheim' }).status, 429, 'gesperrt, auch mit richtigem Code');
  assert.equal(check('ip2', { name: 'dranoelgaming', password: 'geheim' }).status, 200, 'andere Adresse nicht betroffen');
  t += 11 * 60 * 1000;
  assert.equal(check('ip1', { name: 'dranoelgaming', password: 'geheim' }).status, 200, 'nach 10 Minuten wieder frei');
});
