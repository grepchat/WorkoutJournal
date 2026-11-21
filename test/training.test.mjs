import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { exercises, profiles } from '../seed.mjs';
import { bestPerDay } from '../public/progress.js';

test('импорт сохраняет оригиналы, варианты и десятичные веса', async () => {
  const files = ['TrainingApp_1.txt', 'Training_app2.txt'];
  for (const [index, filename] of files.entries()) {
    const original = await readFile(new URL(`../${filename}`, import.meta.url), 'utf8');
    assert.equal(profiles[index].source, original);
  }
  assert.deepEqual(profiles.map(person => person.programs.map(plan => plan.days.map(day => day.items.length))), [
    [[13, 20, 32, 2], [6, 7, 7]], [[6, 6, 6]]
  ]);
  assert.deepEqual(exercises['me-split-9'].variants.map(({ working, target }) => [working, target]), [
    [110, 115], [95, 100], [90, 95], [75, 80]
  ]);
  assert.equal(exercises['me-split-80'].variants[0].working, 37.5);
  assert.equal(exercises['me-split-58'].variants[3].target, 30);
  assert.equal(exercises['me-split-178'].variants[0].working, null);
  assert.match(exercises['me-split-178'].text, /100 кг \+ статика \+ гантеля/);
  assert.equal(exercises['me-split-261'].loggable, false);
  assert.match(exercises['me-split-261'].text, /1,5м мин \+ 2 мин/);
  assert.deepEqual(profiles[0].programs[1].days[0].items[4].links, ['me-split-153']);
  assert.deepEqual(profiles[0].programs[0].days.map(day => day.items
    .filter(item => item.group).map(item => [item.id, item.group])), [
    [['me-split-9', 'Грудь'], ['me-split-46', 'Трицепс']],
    [['me-split-67', 'Спина'], ['me-split-104', 'Бицепс'], ['me-split-135', 'Предплечья']],
    [['me-split-148', 'Ноги'], ['me-split-215', 'Плечи'], ['me-split-245', 'Пресс'], ['me-split-268', 'Шея']],
    []
  ]);
  assert.equal(exercises['me-split-31'].title, 'Сведение рук в тренажёре («бабочка»)');
  assert.equal(exercises['me-split-156'].title, 'Гакк-приседания');
  assert.equal(exercises['me-full-289'].title, exercises['me-split-70'].title);
  assert.equal(exercises['me-full-292'].title, exercises['me-split-153'].title);
  assert.match(exercises['me-split-153'].text, /^телега на ноги /);
});

test('график берёт лучший вес за день при точном совпадении повторений', () => {
  const logged = (day, hour, weight, reps) => ({
    recorded_at: new Date(2026, 10, day, hour).toISOString(), weight, reps
  });
  const sets = [logged(21, 15, 75, 10), logged(17, 14, 70, 10), logged(21, 16, 80, 6), logged(17, 15, 72, 10)];
  assert.deepEqual(bestPerDay(sets, 10), [
    { day: Date.UTC(2026, 10, 17), weight: 72 }, { day: Date.UTC(2026, 10, 21), weight: 75 }
  ]);
  assert.deepEqual(bestPerDay(sets, 6), [{ day: Date.UTC(2026, 10, 21), weight: 80 }]);
  assert.deepEqual(bestPerDay(sets, 12), []);
});

const me = { login: 'owner', password: 'a1t' };
const irishka = { login: 'irishka', password: 'b2s' };
const proxyOrigin = 'https://training.example.test';

async function serve(db, originSetting) {
  const child = spawn(process.execPath, ['server.mjs'], {
    env: { ...process.env, TRAINING_HOST: '\t127.0.0.1 ', TRAINING_PORT: '0', TRAINING_DEMO: '0',
      TRAINING_ME_LOGIN: me.login, TRAINING_ME_PASSWORD: me.password,
      TRAINING_IRISHKA_LOGIN: irishka.login, TRAINING_IRISHKA_PASSWORD: irishka.password,
      TRAINING_DB: db, TRAINING_HTTPS: '1', TRAINING_ORIGIN: originSetting },
    stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true
  });
  const done = once(child, 'exit');
  try {
    const [message] = await Promise.race([
      once(child.stdout, 'data'), done.then(() => { throw new Error('Сервер завершился при запуске.'); })
    ]);
    const origin = message.toString().match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    assert.ok(origin);
    return { origin, stop: () => { child.kill(); return done; } };
  } catch (error) {
    child.kill();
    throw error;
  }
}

function client(origin, initialCookie = '') {
  let cookie = initialCookie;
  return async (path, method = 'GET', data, from = proxyOrigin) => {
    const response = await fetch(`${origin}/api/${path}`, {
      method, headers: { origin: from, cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(data)
    });
    if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
    return { status: response.status, body: await response.json(), cookie };
  };
}

test('два аккаунта ведут оба профиля и открывают журнал предыдущей версии', { timeout: 15000 }, async () => {
  const folder = await mkdtemp(join(tmpdir(), 'training-test-'));
  const db = join(folder, 'test.sqlite');
  let server;
  try {
    const previousSet = { id: 'b'.repeat(32), variantId: 'me-split-9-1', weight: 115, reps: 10 };
    const oldToken = 'c'.repeat(64);
    const oldDb = new DatabaseSync(db);
    try {
      oldDb.exec(`
        CREATE TABLE sets (id TEXT PRIMARY KEY, variant_id TEXT NOT NULL, weight REAL NOT NULL,
                           reps INTEGER NOT NULL, recorded_at TEXT NOT NULL);
        CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
      `);
      oldDb.prepare('INSERT INTO sets VALUES (?, ?, ?, ?, ?)').run(
        previousSet.id, previousSet.variantId, previousSet.weight, previousSet.reps, '2026-01-01T00:00:00.000Z'
      );
      oldDb.prepare('INSERT INTO sessions VALUES (?, ?)').run(
        createHmac('sha256', 'test-only-old-passphrase').update(oldToken).digest('hex'), Date.now() + 86_400_000
      );
    } finally {
      oldDb.close();
    }
    server = await serve(db, ` ${proxyOrigin}/ `);
    const first = client(server.origin);
    const second = client(server.origin);
    const lift = 'irishka-full-13-1';
    const entry = { id: 'a'.repeat(32), variantId: lift, weight: 37.5, reps: 12 };
    assert.equal((await first('state')).status, 401);
    assert.equal((await first('sets', 'POST', entry)).status, 401);
    assert.equal((await client(server.origin, `training_session=${oldToken}`)('state')).status, 401);
    assert.equal((await first('login', 'POST', me, 'https://example.invalid')).status, 403);
    assert.equal((await first('login', 'POST', { password: 'test-only-old-passphrase' })).status, 401);
    assert.equal((await first('login', 'POST', { ...me, password: irishka.password })).status, 401);
    const firstLogin = await first('login', 'POST', me);
    assert.equal(firstLogin.status, 200);
    assert.equal((await second('login', 'POST', irishka)).status, 200);
    assert.equal((await first('state')).body.account.profileId, 'me');
    assert.equal((await second('state')).body.account.profileId, 'irishka');

    assert.equal((await first('sets', 'POST', entry)).status, 200);
    assert.equal((await first('sets', 'POST', entry)).status, 200);
    assert.equal((await first('sets', 'POST', { ...entry, weight: 38 })).status, 409);
    const before = (await second('state')).body;
    assert.equal(before.sets.length, 2);
    assert.equal(before.sets[0].variant_id, lift);
    assert.equal(before.sets[1].id, previousSet.id);
    assert.equal(before.variants.length, 0);

    assert.equal((await first(`sets/${entry.id}/working`, 'PUT', { revision: 0 })).body.working, 37.5);
    assert.equal((await second(`sets/${previousSet.id}/working`, 'PUT', { revision: 0 })).body.working, 115);
    assert.equal((await first(`variants/${lift}`, 'PUT', { revision: 0, target: 40 })).status, 409);
    assert.equal((await first(`variants/${lift}`, 'PUT', { revision: 1, target: 40 })).body.target, 40);
    assert.equal((await first('notes/irishka-general', 'PUT', { body: 'Новая заметка', revision: 0 })).status, 200);
    assert.equal((await second('notes/irishka-general', 'PUT', { body: 'Старая версия', revision: 0 })).status, 409);

    const existing = { id: 'd'.repeat(32), exerciseId: 'me-split-9' };
    assert.equal((await first('days/full-me-2/exercises', 'POST', existing)).status, 200);
    assert.equal((await second('days/full-me-2/exercises', 'POST', existing)).status, 200);
    assert.equal((await second('days/full-me-2/exercises', 'POST', { ...existing, id: 'e'.repeat(32) })).status, 409);
    assert.equal((await second('days/full-irishka-0/exercises', 'POST', existing)).status, 404);

    const newExercise = { id: 'f'.repeat(32), group: 'Грудь', title: 'Новый жим', technique: 'Контролировать опускание', target: 50 };
    assert.equal((await second('days/split-0/exercises', 'POST', { ...newExercise, group: 'Ноги' })).status, 400);
    const created = await second('days/split-0/exercises', 'POST', newExercise);
    assert.equal(created.status, 200);
    assert.equal((await first('days/split-0/exercises', 'POST', newExercise)).status, 200);
    const customId = created.body.exerciseId;
    const customVariant = `${customId}-1`;
    const monday = created.body.profiles[0].programs[0].days[0].items;
    assert.equal(monday[monday.findIndex(item => item.group === 'Трицепс') - 1].id, customId);
    assert.equal((await first(`notes/${customId}`, 'PUT', { body: 'Исправленная подсказка', revision: 0 })).status, 200);
    assert.equal((await first('sets', 'POST', { id: '1'.repeat(32), variantId: customVariant, weight: 45, reps: 10 })).status, 200);

    assert.equal((await second('logout', 'POST')).status, 200);
    assert.equal((await second('state')).status, 401);
    assert.equal((await first('state')).status, 200);

    await server.stop();
    server = await serve(db, new URL(proxyOrigin).host);
    const restarted = client(server.origin, firstLogin.cookie);
    const reopened = await restarted('state');
    assert.equal(reopened.status, 200);
    assert.equal((await restarted('login', 'POST', me)).status, 200);
    const after = reopened.body;
    assert.equal(after.sets.find(set => set.id === entry.id).weight, 37.5);
    assert.deepEqual(after.variants.find(row => row.id === lift), { id: lift, working: 37.5, target: 40, revision: 2 });
    assert.equal(after.variants.find(row => row.id === previousSet.variantId).working, 115);
    assert.equal(after.notes.find(note => note.id === 'irishka-general').body, 'Новая заметка');
    assert.equal(after.notes.find(note => note.id === customId).body, 'Исправленная подсказка');
    assert.equal(after.exercises[customId].variants[0].target, 50);
    const fullWednesday = after.profiles[0].programs[1].days.find(day => day.id === 'full-me-2');
    assert.equal(fullWednesday.items.filter(item => item.id === 'me-split-9').length, 1);
    assert.ok(after.exercises['me-split-9'].variants.some(variant => variant.id === previousSet.variantId));
    assert.ok(after.sets.some(set => set.variant_id === customVariant && set.weight === 45 && set.reps === 10));
  } finally {
    if (server) await server.stop();
    await rm(folder, { recursive: true, force: true });
  }
});
