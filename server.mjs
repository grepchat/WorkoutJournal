import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { exercises, formerFullBodyDays, fullBodyWorkout, irishkaMuscleGroups, profiles } from './seed.mjs';
import { CoachError, createCoach, createGigaChat } from './coach.mjs';

const host = process.env.TRAINING_HOST?.trim() || '127.0.0.1';
const port = Number(process.env.TRAINING_PORT ?? 3000);
const demo = process.env.TRAINING_DEMO === '1';
const httpsOnly = process.env.TRAINING_HTTPS === '1';
const publicOrigin = readPublicOrigin();

if (demo && host !== '127.0.0.1') throw new Error('Демо доступно только на 127.0.0.1.');

function readPublicOrigin() {
  const setting = process.env.TRAINING_ORIGIN?.trim();
  if (!setting) {
    if (httpsOnly) throw new Error('TRAINING_ORIGIN не задана. Добавь внешний HTTPS-адрес в переменные этапа «Запуск».');
    return undefined;
  }
  const address = httpsOnly && !setting.includes('://') ? `https://${setting}` : setting;
  const url = URL.parse(address);
  const allowedProtocol = url?.protocol === 'https:' || (!httpsOnly && url?.protocol === 'http:');
  if (!allowedProtocol || url.href !== `${url.origin}/`) {
    throw new Error('В TRAINING_ORIGIN укажи внешний адрес сайта, например https://training.example.com, без пути и параметров.');
  }
  return url.origin;
}

const normalizeLogin = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
const credential = (login, password) => createHash('sha256').update(JSON.stringify([login, password])).digest();
const demoAccount = { profileId: 'me' };
const accounts = demo ? [] : configureAccounts();

function configureAccounts() {
  const logins = [process.env.TRAINING_ME_LOGIN ?? 'me', process.env.TRAINING_IRISHKA_LOGIN ?? 'irishka'].map(normalizeLogin);
  const passwords = [process.env.TRAINING_ME_PASSWORD, process.env.TRAINING_IRISHKA_PASSWORD];
  if (logins.some(login => !/^[a-z0-9][a-z0-9._-]{1,47}$/.test(login)) || logins[0] === logins[1]) {
    throw new Error('Укажи два разных логина. Допустимы 2–48 латинских букв, цифр, точек, дефисов и знаков подчёркивания.');
  }
  if (passwords.some(password => Array.from(password ?? '').length < 3) || passwords[0] === passwords[1]) {
    throw new Error('Укажи два разных пароля от 3 символов в TRAINING_ME_PASSWORD и TRAINING_IRISHKA_PASSWORD.');
  }
  return ['me', 'irishka'].map((profileId, index) => ({
    profileId, login: logins[index], credential: credential(logins[index], passwords[index])
  }));
}

const dbPath = demo ? ':memory:' : resolve(process.env.TRAINING_DB ?? 'data/training.sqlite');
if (!demo) mkdirSync(dirname(dbPath), { recursive: true });
const db = new DatabaseSync(dbPath);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS sets (
    id TEXT PRIMARY KEY, variant_id TEXT NOT NULL, weight REAL NOT NULL,
    reps INTEGER NOT NULL, recorded_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS variant_state (
    id TEXT PRIMARY KEY, working REAL, target REAL, revision INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS note_state (
    id TEXT PRIMARY KEY, body TEXT NOT NULL, revision INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS custom_exercises (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, technique TEXT NOT NULL, target REAL
  );
  CREATE TABLE IF NOT EXISTS day_exercises (
    id TEXT PRIMARY KEY, day_id TEXT NOT NULL, exercise_id TEXT NOT NULL, muscle_group TEXT,
    UNIQUE (day_id, exercise_id)
  );
  CREATE TABLE IF NOT EXISTS day_arrangements (
    day_id TEXT PRIMARY KEY, ordering TEXT NOT NULL, removed TEXT NOT NULL, revision INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS irishka_visits (visit_date TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS irishka_workout (id INTEGER PRIMARY KEY CHECK (id = 1), items TEXT NOT NULL, revision INTEGER NOT NULL);
`);

const workoutDays = new Map(profiles.flatMap(profile => profile.programs.flatMap(program =>
  program.days.map(day => [day.id, { day, profileId: profile.id }])
)));
const formerFullBodyIds = new Set(formerFullBodyDays.map(day => day.id));
const formerFullBodyItems = formerFullBodyDays.flatMap(day => day.items);
const programItems = new Map([
  ...formerFullBodyItems,
  ...[...workoutDays.values()].flatMap(({ day }) => day.items)
].map(item => [item.id, item]));
const allVariants = new Map(Object.values(exercises).flatMap(exercise =>
  exercise.variants.map(variant => [variant.id, {
    ...variant, exerciseId: exercise.id, loggable: exercise.loggable !== false && !variant.archived
  }])
));
const builderExerciseIds = new Set(Object.values(irishkaMuscleGroups).flat());
const moscowDate = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone: 'Europe/Moscow' });
const gigaKey = process.env.TRAINING_GIGACHAT_KEY?.trim();
const coach = createCoach(db, { attachJournal, generate: !demo && gigaKey ? createGigaChat(gigaKey) : undefined });
const noteKeys = new Set([
  ...Object.keys(exercises),
  ...profiles.flatMap(profile => profile.notes.map(note => `${profile.id}-${note.id}`))
]);
const files = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/progress.js', ['progress.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/manifest.webmanifest', ['manifest.webmanifest', 'application/manifest+json']],
  ['/icon.png', ['icon.png', 'image/png']],
  ['/icon-512.png', ['icon-512.png', 'image/png']],
  ['/gym.jpg', ['gym.jpg', 'image/jpeg']]
].map(([url, [file, type]]) => [url, { type, contents: readFileSync(new URL(`public/${file}`, import.meta.url)) }]));

const sessionLength = 30 * 24 * 60 * 60;
const loginAttempts = new Map();
const unknownCredential = randomBytes(32);
const hashToken = (account, token) => createHmac('sha256', account.credential).update(`${account.profileId}.${token}`).digest('hex');
const sessionCookie = (value, age) => `training_session=${value}; Max-Age=${age}; Path=/; HttpOnly; SameSite=Strict${httpsOnly ? '; Secure' : ''}`;

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function send(response, status, data, headers = {}) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
  response.end(JSON.stringify(data));
}

async function readJson(request) {
  if (request.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new RequestError(415, 'Ожидается JSON.');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 65_536) {
      request.resume();
      throw new RequestError(413, 'Запись слишком длинная.');
    }
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch {
    throw new RequestError(400, 'Неверный формат записи.');
  }
  throw new RequestError(400, 'Ожидается объект.');
}

async function login(request, response) {
  const ip = request.socket.remoteAddress;
  const body = await readJson(request);
  const now = Date.now();
  for (const [address, record] of loginAttempts) {
    if (record.until <= now) loginAttempts.delete(address);
  }
  const record = loginAttempts.get(ip) ?? { count: 0, until: now + 60_000 };
  if (record.count >= 8) throw new RequestError(429, 'Слишком много попыток. Попробуй через минуту.');
  const login = normalizeLogin(body.login);
  const password = typeof body.password === 'string' ? body.password : '';
  const account = accounts.find(entry => entry.login === login);
  const valid = timingSafeEqual(credential(login, password), account?.credential ?? unknownCredential);
  if (!valid || !account) {
    record.count++;
    loginAttempts.set(ip, record);
    throw new RequestError(401, 'Неверный логин или пароль.');
  }
  loginAttempts.delete(ip);
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
  const token = randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions VALUES (?, ?)').run(hashToken(account, token), now + sessionLength * 1_000);
  send(response, 200, { ok: true }, { 'Set-Cookie': sessionCookie(`${account.profileId}.${token}`, sessionLength) });
}

function signedInSession(request) {
  if (demo) return { account: demoAccount };
  const match = request.headers.cookie?.match(/(?:^|;\s*)training_session=([a-z]+)\.([a-f0-9]{64})(?:;|$)/);
  if (!match) return null;
  const [, profileId, token] = match;
  const account = accounts.find(entry => entry.profileId === profileId);
  if (!account) return null;
  const tokenHash = hashToken(account, token);
  const session = db.prepare('SELECT 1 FROM sessions WHERE token_hash = ? AND expires_at > ?').get(tokenHash, Date.now());
  return session ? { account, tokenHash } : null;
}

function validWeight(weight) {
  return Number.isFinite(weight) && weight >= 0 && weight <= 2000;
}

function attendance() {
  return { today: moscowDate.format(new Date()), dates: db.prepare('SELECT visit_date FROM irishka_visits ORDER BY visit_date DESC').all().map(row => row.visit_date) };
}

function setVisit({ date, present }) {
  const parsed = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : null;
  if (!parsed || !Number.isFinite(parsed.getTime()) || date !== parsed.toISOString().slice(0, 10)
    || date > moscowDate.format(new Date()) || typeof present !== 'boolean') {
    throw new RequestError(400, 'Выбери сегодняшнюю или прошедшую дату.');
  }
  if (present) db.prepare('INSERT INTO irishka_visits VALUES (?) ON CONFLICT DO NOTHING').run(date);
  else db.prepare('DELETE FROM irishka_visits WHERE visit_date = ?').run(date);
  return attendance();
}

function builtWorkout() {
  const row = db.prepare('SELECT items, revision FROM irishka_workout WHERE id = 1').get();
  return row ? { ids: JSON.parse(row.items), revision: row.revision } : { ids: [], revision: 0 };
}

function saveBuiltWorkout({ ids, revision }) {
  if (!Array.isArray(ids) || !Number.isInteger(revision) || revision < 0 || ids.length > builderExerciseIds.size) {
    throw new RequestError(400, 'Проверь список упражнений.');
  }
  const selected = new Set();
  for (const id of ids) {
    const variant = allVariants.get(id);
    if (!variant?.loggable || !builderExerciseIds.has(variant.exerciseId) || selected.has(variant.exerciseId)) {
      throw new RequestError(400, 'Выбери по одному варианту для каждого упражнения из программы Иришки.');
    }
    selected.add(variant.exerciseId);
  }
  const current = builtWorkout();
  const items = JSON.stringify(ids);
  if (items === JSON.stringify(current.ids)) return current;
  const conflict = new RequestError(409, 'Тренировку уже изменили на другом устройстве. Проверь сохранённый состав.');
  if (revision !== current.revision) throw conflict;
  const result = db.prepare(`
    INSERT INTO irishka_workout VALUES (1, ?, ?)
    ON CONFLICT(id) DO UPDATE SET items = excluded.items, revision = excluded.revision
    WHERE irishka_workout.revision = ?
  `).run(items, revision + 1, revision);
  if (!result.changes) throw conflict;
  return { ids, revision: revision + 1 };
}

const customExercise = id => db.prepare('SELECT * FROM custom_exercises WHERE id = ?').get(id);

function attachJournal(profileId) {
  const profile = profiles.find(person => person.id === profileId);
  if (!profile) throw new CoachError(400, 'Профиль не найден.');
  const entries = db.prepare(`
    SELECT variant_id, weight, reps, recorded_at FROM sets WHERE variant_id LIKE ?
    ORDER BY recorded_at DESC, rowid DESC LIMIT 8
  `).all(`${profile.id}-%`);
  const sets = entries.map(({ variant_id, weight, reps, recorded_at }) => {
    const variant = allVariants.get(variant_id);
    const title = variant ? exercises[variant.exerciseId].title : customExercise(variant_id.slice(0, -2))?.title;
    const name = variant && variant.name !== title ? variant.name : undefined;
    return { exercise: title ?? 'Упражнение', variant: name, weight_kg: weight, reps, recorded_at };
  });
  return JSON.stringify({ profile: profile.name, sets });
}

function placedExercise(id) {
  const source = programItems.get(id);
  const item = { id, links: source?.links ?? [], loggable: source?.loggable ?? true };
  if (source?.linkOnly) item.linkOnly = true;
  return item;
}

function formerFullBodyExercises(items, additions) {
  const activity = db.prepare(`
    SELECT id FROM note_state WHERE id LIKE 'me-full-%'
    UNION SELECT substr(id, 1, length(id) - 2) FROM variant_state WHERE id LIKE 'me-full-%-1'
    UNION SELECT substr(variant_id, 1, length(variant_id) - 2) FROM sets WHERE variant_id LIKE 'me-full-%-1'
  `).all();
  const activeIds = new Set(activity.map(row => row.id));
  const ids = new Set([
    ...formerFullBodyItems.filter(item => activeIds.has(item.id)).map(item => item.id),
    ...additions.filter(row => formerFullBodyIds.has(row.day_id)).map(row => row.exercise_id)
  ]);
  for (const item of items) ids.delete(item.id);
  return [...ids].map(id => {
    const item = placedExercise(id);
    // On a retained card, open its original record and its own sets.
    if (id.startsWith('me-full-')) item.links = [];
    return item;
  });
}

const dayAdditions = () => db.prepare('SELECT * FROM day_exercises ORDER BY rowid').all();
const additionGroups = day => day.groups ?? day.items.flatMap(item => item.group ? [item.group] : []);
// Before Saturday had groups, custom exercises there were stored with a null group.
const placementGroup = (day, group) => day.id === 'split-5' && group === null ? 'Кардио' : group;

function arrangedDay(day, additions) {
  const saved = db.prepare('SELECT * FROM day_arrangements WHERE day_id = ?').get(day.id);
  const ordering = new Map(JSON.parse(saved?.ordering ?? '[]').map((id, index) => [id, index]));
  const removed = new Set(JSON.parse(saved?.removed ?? '[]'));
  const groups = new Map(additionGroups(day).map(group => [group, []]));
  if (!groups.size) groups.set(null, []);
  let group = null;
  for (const item of day.items) {
    group = item.group ?? group;
    groups.get(group).push(item);
  }
  for (const row of additions) {
    if (row.day_id !== day.id) continue;
    groups.get(placementGroup(day, row.muscle_group))?.push(placedExercise(row.exercise_id));
  }
  if (day.id === fullBodyWorkout.id) {
    const former = formerFullBodyExercises([...groups.values()].flat(), additions);
    if (former.length) groups.set('Из прежних дней', former);
  }

  const items = [];
  const removedItems = [];
  for (const [name, entries] of groups) {
    const visible = entries.filter(item => !removed.has(item.id));
    visible.sort((a, b) => (ordering.get(a.id) ?? ordering.size) - (ordering.get(b.id) ?? ordering.size));
    items.push(...visible.map((item, index) => ({ ...item, group: index === 0 ? name ?? undefined : undefined })));
    removedItems.push(...entries.filter(item => removed.has(item.id)).map(item => ({ id: item.id, group: name })));
  }
  return { ...day, groups: additionGroups(day), items, removedItems, arrangementRevision: saved?.revision ?? 0 };
}

function workoutData() {
  const catalog = { ...exercises };
  for (const { id, title, technique, target } of db.prepare('SELECT * FROM custom_exercises').all()) {
    catalog[id] = { id, title, text: technique, variants: [{ id: `${id}-1`, name: title, working: null, target }] };
  }
  const additions = dayAdditions();
  const plans = profiles.map(profile => ({ ...profile, programs: profile.programs.map(program => ({
    ...program, days: program.days.map(day => arrangedDay(day, additions))
  })) }));
  return { profiles: plans, exercises: catalog };
}

function saveArrangement(dayId, { revision, original, ids }) {
  const workout = workoutDays.get(dayId);
  if (!workout) throw new RequestError(404, 'Тренировочный день не найден.');
  if (!Number.isInteger(revision) || revision < 0 || !Array.isArray(original)
    || !Array.isArray(ids) || new Set(ids).size !== ids.length) {
    throw new RequestError(400, 'Проверь список упражнений.');
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const current = arrangedDay(workout.day, dayAdditions());
    const currentIds = current.items.map(item => item.id);
    if (JSON.stringify(ids) !== JSON.stringify(currentIds)) {
      if (revision !== current.arrangementRevision || JSON.stringify(original) !== JSON.stringify(currentIds)) {
        throw new RequestError(409, 'Список обновился на другом устройстве. Открой редактор заново.');
      }
      const available = new Set([...currentIds, ...current.removedItems.map(item => item.id)]);
      if (ids.some(id => !available.has(id))) throw new RequestError(400, 'Упражнение отсутствует в этом списке.');
      const selected = new Set(ids);
      const removed = [...available].filter(id => !selected.has(id));
      db.prepare(`
        INSERT INTO day_arrangements VALUES (?, ?, ?, ?)
        ON CONFLICT(day_id) DO UPDATE SET ordering = excluded.ordering,
          removed = excluded.removed, revision = excluded.revision
      `).run(dayId, JSON.stringify(ids), JSON.stringify(removed), revision + 1);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return workoutData();
}

function addExercise(dayId, body) {
  const workout = workoutDays.get(dayId);
  if (!workout) throw new RequestError(404, 'Тренировочный день не найден.');
  const { day, profileId } = workout;
  const { id, group: requestedGroup = null, technique = '', target = null } = body;
  const group = placementGroup(day, requestedGroup);
  if (typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id)) throw new RequestError(400, 'Не удалось сохранить упражнение.');
  const groups = additionGroups(day);
  if (groups.length ? !groups.includes(group) : group !== null) throw new RequestError(400, 'Выбери группу упражнений для этого дня.');

  const creating = body.exerciseId === undefined;
  const exerciseId = creating ? `${profileId}-custom-${id}` : body.exerciseId;
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (creating && (!title || title.length > 120 || typeof technique !== 'string' || technique.length > 15_000)) {
    throw new RequestError(400, 'Укажи название до 120 символов и подсказку до 15 000 символов.');
  }
  if (creating && target !== null && !validWeight(target)) throw new RequestError(400, 'Укажи цель от 0 до 2000 кг.');
  if (!creating && (typeof exerciseId !== 'string' || !exerciseId.startsWith(`${profileId}-`)
    || !(Object.hasOwn(exercises, exerciseId) || customExercise(exerciseId)))) {
    throw new RequestError(404, 'Упражнение в этом профиле не найдено.');
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const previous = db.prepare('SELECT * FROM day_exercises WHERE id = ?').get(id);
    if (previous) {
      const saved = creating ? customExercise(exerciseId) : undefined;
      if (previous.day_id !== dayId || previous.exercise_id !== exerciseId || placementGroup(day, previous.muscle_group) !== group
        || (creating && (!saved || saved.title !== title || saved.technique !== technique || saved.target !== target))) {
        throw new RequestError(409, 'Это добавление уже сохранено с другими данными.');
      }
    } else {
      const current = arrangedDay(day, dayAdditions());
      if (current.removedItems.some(item => item.id === exerciseId)) {
        throw new RequestError(409, 'Верни это упражнение через редактор списка.');
      }
      if (current.items.some(item => item.id === exerciseId)) throw new RequestError(409, 'Это упражнение уже есть в выбранном дне.');
      if (creating) db.prepare('INSERT INTO custom_exercises VALUES (?, ?, ?, ?)').run(exerciseId, title, technique, target);
      db.prepare('INSERT INTO day_exercises VALUES (?, ?, ?, ?)').run(id, dayId, exerciseId, group);
      db.prepare(`
        INSERT INTO day_arrangements VALUES (?, '[]', '[]', 1)
        ON CONFLICT(day_id) DO UPDATE SET revision = day_arrangements.revision + 1
      `).run(dayId);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return { ...workoutData(), exerciseId };
}

function variantState(id) {
  let variant = allVariants.get(id);
  if (!variant && typeof id === 'string' && id.endsWith('-1')) {
    const custom = customExercise(id.slice(0, -2));
    if (custom) variant = { loggable: true, working: null, target: custom.target };
  }
  if (!variant?.loggable) throw new RequestError(404, 'Вариант упражнения не найден.');
  return db.prepare('SELECT * FROM variant_state WHERE id = ?').get(id)
    ?? { id, working: variant.working, target: variant.target, revision: 0 };
}

function writeVariant(previous, working, target, revision) {
  if (revision !== previous.revision) throw new RequestError(409, 'Вес уже изменили на другом устройстве. Обнови значения и повтори действие.');
  const state = { ...previous, working, target, revision: revision + 1 };
  const result = db.prepare(`
    INSERT INTO variant_state VALUES (?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET working = excluded.working, target = excluded.target, revision = excluded.revision
    WHERE variant_state.revision = ?
  `).run(state.id, working, target, state.revision, revision);
  if (result.changes === 0) throw new RequestError(409, 'Вес уже изменили на другом устройстве.');
  return state;
}

async function api(request, response, path) {
  if (request.method === 'POST' || request.method === 'PUT') {
    const origin = publicOrigin ?? `http://${request.headers.host}`;
    if (request.headers.origin !== origin) throw new RequestError(403, 'Запрос должен быть отправлен из TrainingApp.');
  }
  if (path === '/api/login' && request.method === 'POST') return login(request, response);
  const session = signedInSession(request);
  if (!session) throw new RequestError(401, 'Войди, чтобы открыть тренировки.');
  if (path === '/api/logout' && request.method === 'POST') {
    if (session.tokenHash) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(session.tokenHash);
    return send(response, 200, { ok: true }, { 'Set-Cookie': sessionCookie('', 0) });
  }
  if (path === '/api/coach') {
    const accountId = session.account.profileId;
    if (request.method === 'GET') return send(response, 200, coach.history(accountId));
    if (request.method === 'POST') return send(response, 200, await coach.reply(accountId, await readJson(request)));
  }
  if (path === '/api/irishka/visits' && request.method === 'PUT') {
    return send(response, 200, setVisit(await readJson(request)));
  }
  if (path === '/api/irishka/workout' && request.method === 'PUT') {
    return send(response, 200, saveBuiltWorkout(await readJson(request)));
  }
  if (path === '/api/state' && request.method === 'GET') {
    return send(response, 200, {
      ...workoutData(), demo,
      account: { profileId: session.account.profileId },
      irishka: { attendance: attendance(), workout: builtWorkout(), muscleGroups: irishkaMuscleGroups },
      sets: db.prepare('SELECT * FROM sets ORDER BY recorded_at DESC, rowid DESC').all(),
      variants: db.prepare('SELECT * FROM variant_state').all(),
      notes: db.prepare('SELECT * FROM note_state').all()
    });
  }
  const dayMatch = path.match(/^\/api\/days\/([\w-]+)\/exercises$/);
  if (dayMatch) {
    if (request.method === 'POST') return send(response, 200, addExercise(dayMatch[1], await readJson(request)));
    if (request.method === 'PUT') return send(response, 200, saveArrangement(dayMatch[1], await readJson(request)));
  }
  if (path === '/api/sets' && request.method === 'POST') {
    const { id, variantId, weight, reps } = await readJson(request);
    variantState(variantId);
    if (typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id) || !validWeight(weight)
      || !Number.isInteger(reps) || reps < 1 || reps > 999) {
      throw new RequestError(400, 'Укажи вес от 0 до 2000 кг и целое число повторений от 1 до 999.');
    }
    db.prepare('INSERT INTO sets VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING')
      .run(id, variantId, weight, reps, new Date().toISOString());
    const entry = db.prepare('SELECT * FROM sets WHERE id = ?').get(id);
    if (entry.variant_id !== variantId || entry.weight !== weight || entry.reps !== reps) {
      throw new RequestError(409, 'Этот подход уже сохранён с другими значениями.');
    }
    return send(response, 200, entry);
  }

  const targetMatch = path.match(/^\/api\/variants\/([\w-]+)$/);
  if (targetMatch && request.method === 'PUT') {
    const { target, revision } = await readJson(request);
    if (target !== null && !validWeight(target)) throw new RequestError(400, 'Укажи цель от 0 до 2000 кг.');
    const previous = variantState(targetMatch[1]);
    return send(response, 200, writeVariant(previous, previous.working, target, revision));
  }
  const workingMatch = path.match(/^\/api\/sets\/([a-f0-9]{32})\/working$/);
  if (workingMatch && request.method === 'PUT') {
    const { revision } = await readJson(request);
    const entry = db.prepare('SELECT * FROM sets WHERE id = ?').get(workingMatch[1]);
    if (!entry) throw new RequestError(404, 'Подход не найден.');
    const previous = variantState(entry.variant_id);
    return send(response, 200, writeVariant(previous, entry.weight, previous.target, revision));
  }
  const noteMatch = path.match(/^\/api\/notes\/([\w-]+)$/);
  if (noteMatch && request.method === 'PUT') {
    const id = noteMatch[1];
    if (!noteKeys.has(id) && !customExercise(id)) throw new RequestError(404, 'Заметка не найдена.');
    const { body, revision } = await readJson(request);
    if (typeof body !== 'string' || body.length > 15_000 || !Number.isInteger(revision) || revision < 0) {
      throw new RequestError(400, 'Заметка должна содержать не более 15 000 символов.');
    }
    const saved = db.prepare('SELECT id, body, revision FROM note_state WHERE id = ?').get(id);
    if (saved?.body === body) return send(response, 200, saved);
    const previous = saved?.revision ?? 0;
    const conflict = new RequestError(409, 'Заметку уже изменили. Твой текст сохранён в поле. Сравни его с последней версией.');
    if (revision !== previous) throw conflict;
    const result = db.prepare(`
      INSERT INTO note_state VALUES (?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET body = excluded.body, revision = excluded.revision
      WHERE note_state.revision = ?
    `).run(id, body, revision + 1, revision);
    if (!result.changes) throw conflict;
    return send(response, 200, { id, body, revision: revision + 1 });
  }
  throw new RequestError(404, 'Запрос не найден.');
}

createServer(async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Content-Security-Policy', [
    "default-src 'self'", "img-src 'self' data:", "media-src 'self' https://cdn.jsdelivr.net",
    'frame-src https://player.vimeo.com https://www.youtube-nocookie.com',
    "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'", "object-src 'none'"
  ].join('; '));
  try {
    const path = new URL(request.url, 'http://localhost').pathname;
    if (path.startsWith('/api/')) return await api(request, response, path);
    const asset = files.get(path);
    if (!asset || !['GET', 'HEAD'].includes(request.method)) throw new RequestError(404, 'Страница не найдена.');
    response.writeHead(200, { 'Content-Type': asset.type });
    response.end(request.method === 'GET' ? asset.contents : undefined);
  } catch (error) {
    if (!(error instanceof RequestError || error instanceof CoachError)) console.error(error);
    send(response, error.status ?? 500, { error: error.status ? error.message : 'Ошибка сервера. Попробуй ещё раз.' });
  }
}).listen(port, host, function () {
  console.log(`TrainingApp: http://${host}:${this.address().port}${demo ? ' (демо)' : ''}`);
});
