import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { exercises, profiles } from '../seed.mjs';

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
});

const access = 'test-only-passphrase';

async function serve(db) {
  const child = spawn(process.execPath, ['server.mjs'], {
    env: { ...process.env, TRAINING_HOST: '127.0.0.1', TRAINING_PORT: '0', TRAINING_DEMO: '0',
      TRAINING_PASS: access, TRAINING_DB: db, TRAINING_HTTPS: '0', TRAINING_ORIGIN: '' },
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

function client(origin) {
  let cookie = '';
  return async (path, method = 'GET', data, from = origin) => {
    const response = await fetch(`${origin}/api/${path}`, {
      method, headers: { origin: from, cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(data)
    });
    if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
    return { status: response.status, body: await response.json() };
  };
}

test('оба входа видят изменения, повтор запроса безопасен, перезапуск сохраняет журнал', { timeout: 15000 }, async () => {
  const folder = await mkdtemp(join(tmpdir(), 'training-test-'));
  const db = join(folder, 'test.sqlite');
  let server;
  try {
    server = await serve(db);
    const first = client(server.origin);
    const second = client(server.origin);
    assert.equal((await first('state')).status, 401);
    assert.equal((await first('login', 'POST', { password: access }, 'https://example.invalid')).status, 403);
    for (const session of [first, second]) assert.equal((await session('login', 'POST', { password: access })).status, 200);

    const lift = 'irishka-full-13-1';
    const entry = { id: 'a'.repeat(32), variantId: lift, weight: 37.5, reps: 12 };
    assert.equal((await first('sets', 'POST', entry)).status, 200);
    assert.equal((await first('sets', 'POST', entry)).status, 200);
    assert.equal((await first('sets', 'POST', { ...entry, weight: 38 })).status, 409);
    const before = (await second('state')).body;
    assert.equal(before.sets.length, 1);
    assert.equal(before.sets[0].variant_id, lift);
    assert.equal(before.variants.length, 0);

    assert.equal((await second(`sets/${entry.id}/working`, 'PUT', { revision: 0 })).body.working, 37.5);
    assert.equal((await first(`variants/${lift}`, 'PUT', { revision: 0, target: 40 })).status, 409);
    assert.equal((await first(`variants/${lift}`, 'PUT', { revision: 1, target: 40 })).body.target, 40);
    assert.equal((await first('notes/irishka-general', 'PUT', { body: 'Новая заметка', revision: 0 })).status, 200);
    assert.equal((await second('notes/irishka-general', 'PUT', { body: 'Старая версия', revision: 0 })).status, 409);
    assert.equal((await second('logout', 'POST')).status, 200);
    assert.equal((await second('state')).status, 401);

    await server.stop();
    server = await serve(db);
    const reopened = client(server.origin);
    assert.equal((await reopened('login', 'POST', { password: access })).status, 200);
    const after = (await reopened('state')).body;
    assert.equal(after.sets[0].weight, 37.5);
    assert.deepEqual(after.variants[0], { id: lift, working: 37.5, target: 40, revision: 2 });
    assert.equal(after.notes[0].body, 'Новая заметка');
  } finally {
    if (server) await server.stop();
    await rm(folder, { recursive: true, force: true });
  }
});
