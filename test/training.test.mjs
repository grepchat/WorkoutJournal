import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { exercises, profiles } from '../seed.mjs';
import { bestPerDay } from '../public/progress.js';
import { createCoach, createGigaChat } from '../coach.mjs';

test('импорт сохраняет оригиналы, варианты и десятичные веса', async () => {
  const files = ['TrainingApp_1.txt', 'Training_app2.txt'];
  for (const [index, filename] of files.entries()) {
    const original = await readFile(new URL(`../${filename}`, import.meta.url), 'utf8');
    assert.equal(profiles[index].source, original);
  }
  assert.deepEqual(profiles.map(person => person.programs.map(plan => plan.days.map(day => day.items.length))), [
    [[13, 20, 32, 12], [64]], [[6, 6, 6]]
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
  const fullBody = profiles[0].programs[1];
  assert.equal(fullBody.singleWorkout, true);
  assert.ok(!profiles[1].programs[0].singleWorkout);
  assert.deepEqual(fullBody.days[0].items.filter(item => item.group).map(item => item.group), [
    'Грудь', 'Спина', 'Трицепс', 'Бицепс', 'Ноги', 'Плечи', 'Пресс', 'Икры', 'Трапеция', 'Предплечья', 'Шея'
  ]);
  assert.equal(fullBody.days[0].items.filter(item => item.id === 'me-split-153').length, 1);
  assert.deepEqual(profiles[0].programs[0].days.map(day => day.items
    .filter(item => item.group).map(item => [item.id, item.group])), [
    [['me-split-9', 'Грудь'], ['me-split-46', 'Трицепс']],
    [['me-split-67', 'Спина'], ['me-split-104', 'Бицепс'], ['me-split-135', 'Предплечья']],
    [['me-split-148', 'Ноги'], ['me-split-215', 'Плечи'], ['me-split-245', 'Пресс'], ['me-split-268', 'Шея']],
    [['me-split-272', 'Кардио'], ['me-mobility-knee-lift', 'Поясница и тазобедренные'],
      ['me-shoulder-warmup-external-rotation-at-side', 'Разминка плеч']]
  ]);
  assert.equal(exercises['me-split-31'].title, 'Сведение рук в тренажёре («бабочка»)');
  assert.equal(exercises['me-split-156'].title, 'Гакк-приседания');
  assert.equal(exercises['me-full-289'].title, exercises['me-split-70'].title);
  assert.equal(exercises['me-full-292'].title, exercises['me-split-153'].title);
  assert.match(exercises['me-split-153'].text, /^телега на ноги /);
  assert.equal(exercises['irishka-full-25'].title, 'Сгибание рук с гантелями (бицепс)');
  assert.equal(exercises['irishka-full-31'].title, 'Сгибание ног в тренажере (заднее бедро)');
  assert.equal(exercises['irishka-full-31'].variants[0].id, 'irishka-full-31-1');
  for (const [exerciseId, names] of [
    ['irishka-full-13', ['В тренажёре', 'Со штангой']],
    ['irishka-full-14', ['На верх груди', 'На середину груди']]
  ]) {
    const variants = exercises[exerciseId].variants;
    assert.deepEqual(variants.filter(variant => !variant.archived).map(variant => variant.name), names);
    assert.equal(variants.find(variant => variant.archived).id, `${exerciseId}-1`);
  }
});

test('для всех вариантов Иришки есть видео и подсказки, а субботняя подвижность остаётся текстом', () => {
  const [owner, irishka] = profiles;
  for (const day of irishka.programs[0].days) {
    for (const item of day.items) {
      const ids = item.linkOnly ? item.links : [item.id];
      for (const id of ids) {
        for (const variant of exercises[id].variants.filter(entry => !entry.archived)) {
          assert.ok(variant.guides?.length, `Нет подсказки для ${variant.id}`);
          for (const { media, start, motion, cue } of variant.guides) {
            assert.ok(media.url.startsWith('https://') && start && motion && cue);
          }
        }
      }
    }
  }
  const saturday = owner.programs[0].days.find(day => day.index === 5);
  const mobility = saturday.items.filter(item => item.id.startsWith('me-mobility-'));
  assert.equal(mobility.length, 7);
  for (const item of mobility) {
    assert.equal(item.loggable, false);
    assert.match(exercises[item.id].text, /Ролик [12] · 0:\d\d/);
    assert.ok(exercises[item.id].variants.every(variant => !variant.guides));
  }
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

const proxyOrigin = 'https://training.example.test';

test('тренер запоминает переписку по профилю и добавляет подходы только к выбранному вопросу', async () => {
  const db = new DatabaseSync(':memory:');
  const sent = [];
  try {
    const coach = createCoach(db, {
      attachJournal: profileId => `данные профиля ${profileId}`,
      generate: async messages => { sent.push(messages); return 'Ответ тренера'; }
    });
    const first = { id: 'a'.repeat(32), message: 'Как делать планку?', profileId: 'irishka' };
    const second = { id: 'b'.repeat(32), message: 'А с чего начать?' };
    await coach.reply('me', first);
    await coach.reply('me', first);
    await coach.reply('me', second);
    assert.equal(sent.length, 2);
    assert.match(sent[0].at(-1).content, /данные профиля irishka/);
    assert.deepEqual(sent[1].slice(1), [
      { role: 'user', content: first.message }, { role: 'assistant', content: 'Ответ тренера' },
      { role: 'user', content: second.message }
    ]);
    assert.deepEqual(coach.history('irishka').turns, []);
    const reopened = createCoach(db, {});
    assert.equal(reopened.history('me').turns.length, 2);
    assert.equal(reopened.history('me').turns[0].profileId, 'irishka');
    assert.equal(reopened.history('me').enabled, false);
  } finally {
    db.close();
  }
});

test('GigaChat использует только Ultra для физлиц и прекращает запрос при исчерпании доступа', async () => {
  const requests = [];
  const giga = createGigaChat('test-only', async (url, headers, body) => {
    requests.push({ url, headers, body });
    if (url.endsWith('/oauth')) return { status: 200, data: { access_token: 'stub', expires_at: Date.now() + 60_000 } };
    if (requests.length === 2) return { status: 200, data: { choices: [{ message: { content: '  Ответ  ' } }] } };
    return { status: 402 };
  });
  const messages = [{ role: 'user', content: 'Тестовый вопрос' }];
  assert.equal(await giga(messages), 'Ответ');
  await assert.rejects(() => giga(messages), { status: 503 });
  assert.equal(requests.length, 3);
  assert.equal(requests[0].body, 'scope=GIGACHAT_API_PERS');
  assert.equal(requests[1].headers.Authorization, 'Bearer stub');
  assert.deepEqual(JSON.parse(requests[1].body), { model: 'GigaChat-3-Ultra', messages, max_tokens: 900 });
});

async function serve(db, originSetting) {
  const child = spawn(process.execPath, ['server.mjs'], {
    env: { ...process.env, TRAINING_HOST: '\t127.0.0.1 ', TRAINING_PORT: '0', TRAINING_DEMO: '0',
      TRAINING_DB: db, TRAINING_HTTPS: '1', TRAINING_ORIGIN: originSetting, TRAINING_GIGACHAT_KEY: '' },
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
  return async (path, method = 'GET', data, from = proxyOrigin) => {
    const response = await fetch(`${origin}/api/${path}`, {
      method, headers: { origin: from, ...(initialCookie ? { cookie: initialCookie } : {}),
        'Content-Type': 'application/json' }, body: JSON.stringify(data)
    });
    return { status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie') };
  };
}

test('оба профиля и записи предыдущей версии доступны без входа', { timeout: 15000 }, async () => {
  const folder = await mkdtemp(join(tmpdir(), 'training-test-'));
  const db = join(folder, 'test.sqlite');
  let server;
  try {
    const previousSet = { id: 'b'.repeat(32), variantId: 'me-split-9-1', weight: 115, reps: 10 };
    const formerFullSet = { id: '2'.repeat(32), variantId: 'me-full-291-1', weight: 16, reps: 10 };
    const previousIrishkaSets = [
      { id: '5'.repeat(32), variantId: 'irishka-full-13-1', weight: 30, reps: 12 },
      { id: '6'.repeat(32), variantId: 'irishka-full-14-1', weight: 8, reps: 12 }
    ];
    const formerCustomId = `me-custom-${'0'.repeat(32)}`;
    const oldToken = 'c'.repeat(64);
    const oldQuestion = { id: '9'.repeat(32), message: 'Как делать планку?' };
    const oldDb = new DatabaseSync(db);
    try {
      oldDb.exec(`
        CREATE TABLE sets (id TEXT PRIMARY KEY, variant_id TEXT NOT NULL, weight REAL NOT NULL,
                           reps INTEGER NOT NULL, recorded_at TEXT NOT NULL);
        CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
        CREATE TABLE note_state (id TEXT PRIMARY KEY, body TEXT NOT NULL, revision INTEGER NOT NULL);
        CREATE TABLE custom_exercises (id TEXT PRIMARY KEY, title TEXT NOT NULL, technique TEXT NOT NULL, target REAL);
        CREATE TABLE day_exercises (id TEXT PRIMARY KEY, day_id TEXT NOT NULL, exercise_id TEXT NOT NULL,
                                    muscle_group TEXT, UNIQUE (day_id, exercise_id));
      `);
      oldDb.prepare('INSERT INTO sets VALUES (?, ?, ?, ?, ?)').run(
        previousSet.id, previousSet.variantId, previousSet.weight, previousSet.reps, '2026-01-01T00:00:00.000Z'
      );
      oldDb.prepare('INSERT INTO sessions VALUES (?, ?)').run(
        oldToken, Date.now() + 86_400_000
      );
      oldDb.prepare('INSERT INTO sets VALUES (?, ?, ?, ?, ?)').run(
        formerFullSet.id, formerFullSet.variantId, formerFullSet.weight, formerFullSet.reps, '2026-01-02T00:00:00.000Z'
      );
      for (const set of previousIrishkaSets) {
        oldDb.prepare('INSERT INTO sets VALUES (?, ?, ?, ?, ?)').run(
          set.id, set.variantId, set.weight, set.reps, '2026-01-02T00:00:00.000Z'
        );
      }
      oldDb.prepare('INSERT INTO note_state VALUES (?, ?, ?)').run('me-full-311', 'Подсказка из прежнего дня', 1);
      oldDb.prepare('INSERT INTO custom_exercises VALUES (?, ?, ?, ?)').run(formerCustomId, 'Добавлено раньше', 'Старая техника', 30);
      oldDb.prepare('INSERT INTO day_exercises VALUES (?, ?, ?, ?)').run('0'.repeat(32), 'full-me-4', formerCustomId, null);
      oldDb.prepare('INSERT INTO day_exercises VALUES (?, ?, ?, ?)').run('3'.repeat(32), 'full-me-2', 'me-split-9', null);
      oldDb.prepare('INSERT INTO day_exercises VALUES (?, ?, ?, ?)').run('8'.repeat(32), 'split-5', 'me-split-9', null);
      const oldCoach = createCoach(oldDb, { generate: async () => 'Старая подсказка' });
      await oldCoach.reply('me', oldQuestion);
    } finally {
      oldDb.close();
    }
    server = await serve(db, ` ${proxyOrigin}/ `);
    const first = client(server.origin);
    const second = client(server.origin);
    const lift = 'irishka-full-13-2';
    const entry = { id: 'a'.repeat(32), variantId: lift, weight: 37.5, reps: 12 };
    const initialState = await first('state');
    assert.equal(initialState.status, 200);
    assert.equal(initialState.cookie, null);
    assert.deepEqual(initialState.body.profiles.map(profile => profile.id), ['me', 'irishka']);
    assert.equal((await second('state')).status, 200);
    assert.equal((await client(server.origin, `training_session=${oldToken}`)('state')).status, 200);
    assert.equal((await first('sets', 'POST', entry, 'https://example.invalid')).status, 403);
    assert.equal((await first('login', 'POST', {})).status, 404);
    assert.equal((await first('logout', 'POST')).status, 404);
    assert.deepEqual((await first('coach/me')).body, {
      enabled: false, turns: [{ id: oldQuestion.id, question: oldQuestion.message, answer: 'Старая подсказка', profileId: null }]
    });
    assert.deepEqual((await second('coach/irishka')).body, { enabled: false, turns: [] });
    assert.equal((await first('coach/unknown')).status, 404);
    assert.equal((await first('coach/me', 'POST', oldQuestion)).status, 200);
    assert.equal((await first('coach/irishka', 'POST', oldQuestion)).status, 503);

    assert.equal((await first('sets', 'POST', entry)).status, 200);
    assert.equal((await first('sets', 'POST', entry)).status, 200);
    assert.equal((await first('sets', 'POST', { ...entry, weight: 38 })).status, 409);
    const before = (await second('state')).body;
    const visit = { date: before.irishka.attendance.today, present: true };
    assert.equal((await first('irishka/visits', 'PUT', { date: '2025-02-30', present: true })).status, 400);
    assert.equal((await first('irishka/visits', 'PUT', { date: '9999-12-31', present: true })).status, 400);
    assert.deepEqual((await first('irishka/visits', 'PUT', visit)).body.dates, [visit.date]);
    assert.deepEqual((await second('irishka/visits', 'PUT', visit)).body.dates, [visit.date]);
    const oldVisit = { date: '2025-01-02', present: true };
    assert.deepEqual((await second('irishka/visits', 'PUT', oldVisit)).body.dates, [visit.date, oldVisit.date]);
    assert.deepEqual((await second('irishka/visits', 'PUT', { ...oldVisit, present: false })).body.dates, [visit.date]);

    const builder = { ids: [lift, 'irishka-full-14-2'], revision: 0 };
    assert.equal((await first('irishka/workout', 'PUT', { ...builder, ids: ['me-split-9-1'] })).status, 400);
    assert.equal((await first('irishka/workout', 'PUT', { ...builder, ids: ['irishka-full-13-1'] })).status, 400);
    assert.equal((await first('irishka/workout', 'PUT', { ...builder, ids: [lift, 'irishka-full-13-3'] })).status, 400);
    assert.deepEqual((await first('irishka/workout', 'PUT', builder)).body, { ids: builder.ids, revision: 1 });
    assert.deepEqual((await second('irishka/workout', 'PUT', builder)).body, { ids: builder.ids, revision: 1 });
    const reordered = [...builder.ids].reverse();
    assert.equal((await second('irishka/workout', 'PUT', { ids: reordered, revision: 0 })).status, 409);
    assert.deepEqual((await second('irishka/workout', 'PUT', { ids: reordered, revision: 1 })).body, { ids: reordered, revision: 2 });
    assert.equal(before.sets.length, 5);
    assert.equal(before.sets[0].variant_id, lift);
    assert.ok(before.sets.some(set => set.id === previousSet.id));
    assert.equal(before.variants.length, 0);
    const saturday = before.profiles[0].programs[0].days.find(day => day.id === 'split-5');
    assert.equal(saturday.items[2].id, 'me-split-9');
    assert.equal(saturday.items[3].group, 'Поясница и тазобедренные');
    const warmup = saturday.items.slice(-3);
    assert.equal(warmup[0].group, 'Разминка плеч');
    assert.ok(warmup.every(item => !item.loggable && before.exercises[item.id].text.includes('90°')));
    assert.equal(warmup.at(-1).id, 'me-shoulder-warmup-external-rotation-dumbbell');
    assert.match(before.exercises[warmup.at(-1).id].title, /^С гантелями/);
    assert.equal((await first('days/split-5/exercises', 'POST', { id: '8'.repeat(32), exerciseId: 'me-split-9' })).status, 200);
    for (const set of previousIrishkaSets) {
      assert.ok(before.sets.some(row => row.id === set.id && row.variant_id === set.variantId));
      assert.equal((await first('sets', 'POST', { ...set, id: '7'.repeat(32) })).status, 404);
    }

    assert.deepEqual((await first(`sets/${entry.id}/working`, 'PUT', { revision: 0 })).body,
      { id: lift, working: 37.5, target: 42.5, revision: 1 });
    const hammerVariant = previousSet.variantId;
    assert.deepEqual((await second(`sets/${previousSet.id}/working`, 'PUT', { revision: 0 })).body,
      { id: hammerVariant, working: 115, target: 120, revision: 1 });
    assert.equal((await first(`variants/${lift}`, 'PUT', { revision: 0, target: 40 })).status, 409);
    assert.equal((await first(`variants/${lift}`, 'PUT', { revision: 1, target: 40 })).body.target, 40);
    assert.equal((await first(`variants/${hammerVariant}`, 'PUT', { revision: 1, target: 125 })).body.target, 125);
    const lighterSet = { id: 'a1'.repeat(16), variantId: hammerVariant, weight: 105, reps: 10 };
    assert.equal((await first('sets', 'POST', lighterSet)).status, 200);
    assert.equal((await second('state')).body.variants.find(row => row.id === hammerVariant).target, 125);
    assert.deepEqual((await first(`sets/${lighterSet.id}/working`, 'PUT', { revision: 2 })).body,
      { id: hammerVariant, working: 105, target: 110, revision: 3 });

    const absVariant = 'irishka-full-33-1';
    assert.equal((await first(`variants/${absVariant}`, 'PUT', { revision: 0, target: 5 })).body.target, 5);
    const targetCases = [
      ['irishka-full-18-1', 25, 30, 0],
      ['irishka-full-18-2', 10, 12, 0],
      ['irishka-full-15-2', 40, 35, 0],
      ['irishka-full-15-2', 2, 0, 1],
      [absVariant, 0, 5, 1],
      ['me-split-191-3', 20, 22, 0],
      ['me-split-191-2', 1999, 2000, 0]
    ];
    const finalTargets = new Map();
    for (const [index, [variantId, weight, target, revision]] of targetCases.entries()) {
      const id = 'a2'.repeat(15) + index.toString(16).padStart(2, '0');
      assert.equal((await first('sets', 'POST', { id, variantId, weight, reps: 10 })).status, 200);
      const state = { id: variantId, working: weight, target, revision: revision + 1 };
      assert.deepEqual((await first(`sets/${id}/working`, 'PUT', { revision })).body, state);
      finalTargets.set(variantId, state);
    }
    const noteEdit = { body: 'Новая заметка', revision: 0 };
    const savedNote = await first('notes/irishka-general', 'PUT', noteEdit);
    assert.equal(savedNote.status, 200);
    assert.deepEqual((await first('notes/irishka-general', 'PUT', noteEdit)).body, savedNote.body);
    assert.equal((await second('notes/irishka-general', 'PUT', { body: 'Старая версия', revision: 0 })).status, 409);

    const existing = { id: 'd'.repeat(32), exerciseId: 'irishka-full-13' };
    assert.equal((await first('days/full-irishka-2/exercises', 'POST', existing)).status, 200);
    assert.equal((await second('days/full-irishka-2/exercises', 'POST', existing)).status, 200);
    assert.equal((await second('days/full-irishka-2/exercises', 'POST', { ...existing, id: 'e'.repeat(32) })).status, 409);
    assert.equal((await second('days/full-me-main/exercises', 'POST', { ...existing, group: 'Ноги' })).status, 404);

    const newExercise = { id: 'f'.repeat(32), group: 'Грудь', title: 'Новый жим', technique: 'Контролировать опускание', target: 50 };
    assert.equal((await second('days/full-me-main/exercises', 'POST', { ...newExercise, group: 'Из прежних дней' })).status, 400);
    const created = await second('days/full-me-main/exercises', 'POST', newExercise);
    assert.equal(created.status, 200);
    assert.equal((await first('days/full-me-main/exercises', 'POST', newExercise)).status, 200);
    const customId = created.body.exerciseId;
    const customVariant = `${customId}-1`;
    const fullBody = created.body.profiles[0].programs[1].days[0].items;
    assert.equal(fullBody[fullBody.findIndex(item => item.group === 'Спина') - 1].id, customId);
    assert.equal((await first(`notes/${customId}`, 'PUT', { body: 'Исправленная подсказка', revision: 0 })).status, 200);
    const customSet = { id: '1'.repeat(32), variantId: customVariant, weight: 45, reps: 7 };
    assert.equal((await first('sets', 'POST', customSet)).status, 200);
    assert.deepEqual((await first(`sets/${customSet.id}/working`, 'PUT', { revision: 0 })).body,
      { id: customVariant, working: 45, target: 47.5, revision: 1 });

    const ownerFull = state => state.profiles[0].programs[1].days[0];
    const ownerMonday = state => state.profiles[0].programs[0].days[0];
    const fullBefore = ownerFull(created.body);
    const fullIds = fullBefore.items.map(item => item.id);
    const [hammer, bench] = fullIds;
    const arrangedIds = [bench, hammer, ...fullIds.slice(2).filter(id => id !== customId)];
    const writeLayout = (request, day, ids, original = day.items.map(item => item.id)) => request(
      `days/${day.id}/exercises`, 'PUT', { revision: day.arrangementRevision, original, ids }
    );
    const arrange = await writeLayout(first, fullBefore, arrangedIds);
    assert.equal(arrange.status, 200);
    assert.deepEqual(ownerFull(arrange.body).items.map(item => item.id), arrangedIds);
    assert.equal(ownerFull(arrange.body).items[0].group, 'Грудь');
    assert.deepEqual(ownerFull(arrange.body).removedItems, [{ id: customId, group: 'Грудь' }]);
    assert.equal(ownerMonday(arrange.body).items[0].id, hammer);
    assert.equal((await writeLayout(first, fullBefore, arrangedIds)).status, 200);
    assert.equal((await writeLayout(second, fullBefore, fullIds)).status, 409);
    const fullAfter = ownerFull((await second('state')).body);
    assert.deepEqual(fullAfter.items.map(item => item.id), arrangedIds);
    assert.equal((await writeLayout(second, fullAfter, [...arrangedIds, 'irishka-full-13'])).status, 400);
    assert.equal((await writeLayout(second, fullAfter, [...arrangedIds, arrangedIds[0]])).status, 400);

    const irishkaWednesday = state => state.profiles[1].programs[0].days[1];
    const wednesday = irishkaWednesday(arrange.body);
    const removedDay = await writeLayout(second, wednesday, []);
    assert.equal(removedDay.status, 200);
    assert.deepEqual(irishkaWednesday(removedDay.body).items, []);
    assert.deepEqual(irishkaWednesday(removedDay.body).removedItems.map(item => item.id), wednesday.items.map(item => item.id));
    const addedToEmpty = await first(`days/${wednesday.id}/exercises`, 'POST', { id: '4'.repeat(32), title: 'Новое упражнение' });
    assert.equal(addedToEmpty.status, 200);
    assert.deepEqual(irishkaWednesday(addedToEmpty.body).items.map(item => item.id), [addedToEmpty.body.exerciseId]);

    const reorderedSaturday = [...saturday.items.slice(0, -warmup.length), ...warmup.toReversed()].map(item => item.id);
    assert.equal((await writeLayout(second, saturday, reorderedSaturday)).status, 200);

    await server.stop();
    server = await serve(db, new URL(proxyOrigin).host);
    const restarted = client(server.origin);
    const reopened = await restarted('state');
    assert.equal(reopened.status, 200);
    const after = reopened.body;
    const finalSaturday = after.profiles[0].programs[0].days.find(day => day.id === 'split-5');
    assert.deepEqual(finalSaturday.items.map(item => item.id), reorderedSaturday);
    assert.equal(finalSaturday.items.at(-warmup.length).group, 'Разминка плеч');
    assert.deepEqual(after.irishka.attendance.dates, [visit.date]);
    assert.deepEqual(after.irishka.workout, { ids: reordered, revision: 2 });
    assert.equal(after.sets.find(set => set.id === entry.id).weight, 37.5);
    for (const set of previousIrishkaSets) {
      assert.ok(after.sets.some(row => row.id === set.id && row.variant_id === set.variantId && row.weight === set.weight));
    }
    assert.deepEqual(after.variants.find(row => row.id === lift), { id: lift, working: 37.5, target: 40, revision: 2 });
    assert.deepEqual(after.variants.find(row => row.id === hammerVariant),
      { id: hammerVariant, working: 105, target: 110, revision: 3 });
    for (const [id, state] of finalTargets) {
      assert.deepEqual(after.variants.find(row => row.id === id), state);
    }
    assert.equal(after.notes.find(note => note.id === 'irishka-general').body, 'Новая заметка');
    assert.equal(after.notes.find(note => note.id === customId).body, 'Исправленная подсказка');
    assert.equal(after.exercises[customId].variants[0].target, 50);
    const full = after.profiles[0].programs[1].days[0];
    assert.equal(full.items.filter(item => item.id === 'me-split-9').length, 1);
    assert.deepEqual(full.items.map(item => item.id), arrangedIds);
    assert.deepEqual(full.removedItems, [{ id: customId, group: 'Грудь' }]);
    assert.deepEqual(after.variants.find(row => row.id === customVariant),
      { id: customVariant, working: 45, target: 47.5, revision: 1 });
    const restored = await writeLayout(restarted, full, [...arrangedIds.slice(0, 2), customId, ...arrangedIds.slice(2)]);
    assert.equal(restored.status, 200);
    assert.equal(ownerFull(restored.body).items[2].id, customId);
    assert.deepEqual(ownerFull(restored.body).removedItems, []);
    const former = full.items.slice(full.items.findIndex(item => item.group === 'Из прежних дней'));
    assert.deepEqual(former.map(item => item.id), ['me-full-291', 'me-full-311', formerCustomId]);
    assert.deepEqual(former[0].links, []);
    assert.equal(after.exercises[formerCustomId].text, 'Старая техника');
    assert.ok(after.sets.some(set => set.id === formerFullSet.id && set.variant_id === formerFullSet.variantId));
    assert.ok(after.exercises['me-split-9'].variants.some(variant => variant.id === previousSet.variantId));
    assert.ok(after.sets.some(set => set.variant_id === customVariant && set.weight === customSet.weight && set.reps === customSet.reps));
  } finally {
    if (server) await server.stop();
    await rm(folder, { recursive: true, force: true });
  }
});
