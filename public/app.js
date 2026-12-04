import { bestPerDay, progressChart } from './progress.js';

const app = document.querySelector('#app');
const dialog = document.querySelector('#detail');
const notice = document.querySelector('#notice');
const bottomNavigation = window.matchMedia('(max-width: 690px)');
const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const numbers = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 });
const dateLabel = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const visitDateLabel = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const visitMonthLabel = new Intl.DateTimeFormat('ru-RU', { month: 'long', timeZone: 'UTC' });
const builderDayId = 'full-irishka-builder';
const variantFormats = new Intl.PluralRules('ru-RU');
const iconPaths = {
  lift: '<path d="M6 4h3v16H6zM15 4h3v16h-3zM9 12h6M2 8h4v8H2zM18 8h4v8h-4z"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-13 5h2m4 0h2"/>',
  chat: '<path d="M21 11.5a7.5 7.5 0 0 1-7.5 7.5H5l-2 2v-9.5A7.5 7.5 0 0 1 10.5 4h3A7.5 7.5 0 0 1 21 11.5Z"/><path d="M8 11h8m-8 4h5"/>',
  history: '<path d="M4 11a8 8 0 1 1 2 6m-2-6V5m0 6h6m2-4v5l3 2"/>',
  notes: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6m-12 4h8m-8 4h8"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  edit: '<path d="m15 5 4 4m-14 9 1-4L16 4a2.8 2.8 0 0 1 4 4L10 18l-5 1z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 1 1 8 0v3"/>',
  logout: '<path d="M10 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5m5 4 5 5-5 5m-6-5h11"/>',
  activity: '<path d="M3 12h5l3-7 4 14 2-7h4"/>'
};
const icon = key => `<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[key]}</svg>`;
const escapes = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const e = value => String(value ?? '').replace(/[&<>"']/g, char => escapes[char]);
const number = value => value === null || value === undefined ? '—' : numbers.format(value);
const weight = value => value === null || value === undefined ? '—' : `${number(value)} кг`;
const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
const preferenceKey = key => data.demo ? `training:${key}` : `training:${data.account.profileId}:${key}`;
const readPreference = key => localStorage.getItem(preferenceKey(key));
const remember = (key, value) => localStorage.setItem(preferenceKey(key), value);

let data;
let activeProfile;
let activeProgram;
let activeDay;
let page = 'workout';
let detail;
let coachSession;
let requestInProgress = false;
let refreshing = false;
let noticeTimer;
let stateGeneration = 0;

const profile = () => data.profiles.find(person => person.id === activeProfile) ?? data.profiles[0];
const program = () => profile().programs.find(plan => plan.id === activeProgram) ?? profile().programs[0];
const day = () => profile().id === 'irishka' && activeDay === builderDayId ? builderDay()
  : program().days.find(workout => workout.id === activeDay) ?? program().days[0];

function selectDefaults() {
  const person = profile();
  activeProfile = person.id;
  activeProgram = readPreference(`program:${person.id}`);
  const plan = program();
  const weekday = (new Date().getDay() + 6) % 7;
  const lastDay = readPreference(`day:${plan.id}`);
  const picked = plan.days.find(workout => workout.id === lastDay)
    ?? plan.days.find(workout => workout.index === weekday)
    ?? plan.days[0];
  activeDay = person.id === 'irishka' && lastDay === builderDayId ? builderDayId : picked.id;
}

async function api(path, method = 'GET', values, signal) {
  const result = await fetch(`/api/${path}`, {
    method,
    headers: values === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: values === undefined ? undefined : JSON.stringify(values),
    cache: 'no-store', signal
  });
  const payload = await result.json();
  if (!result.ok) throw Object.assign(new Error(payload.error), { status: result.status });
  return payload;
}

function message(text) {
  clearTimeout(noticeTimer);
  notice.textContent = text;
  if (text) noticeTimer = setTimeout(() => { notice.textContent = ''; }, 4200);
}

function showGuest(showForm = false) {
  data = undefined;
  coachSession = undefined;
  if (dialog.open) dialog.close();
  app.innerHTML = `<main class="login-grid"><section class="login-panel">
    ${brand()}
    <div class="login-copy"><span class="icon-box">${icon('lock')}</span><h1>Журнал тренировок</h1>
    <p>${showForm ? 'Введи логин и пароль своего аккаунта.' : 'Личный журнал тренировок для двоих. Войди в аккаунт, чтобы открыть программу и записывать подходы.'}</p></div>
    ${showForm ? `<form data-form="login" class="stack">
      <label for="login">Логин</label><input type="text" name="login" id="login" required autocomplete="username" autocapitalize="none" spellcheck="false">
      <label for="pass">Пароль</label><input type="password" name="password" id="pass" required autocomplete="current-password">
      <button class="button primary">Войти</button><p class="form-error" aria-live="polite"></p>
    </form><button class="text-button" data-action="guest">На главную</button>` : '<button class="button primary" data-action="sign-in">Войти</button>'}
  </section></main>`;
}

async function start(useOwnProfile = false) {
  try {
    data = await api('state');
    activeProfile = useOwnProfile ? data.account.profileId : readPreference('profile') ?? data.account.profileId;
    if (useOwnProfile) remember('profile', activeProfile);
    selectDefaults();
    render();
  } catch (error) {
    if (error.status === 401) return showGuest();
    app.innerHTML = `<main class="loading"><p>Не удалось подключиться к TrainingApp.</p><button class="button secondary" data-action="retry">Повторить</button></main>`;
  }
}

function brand() {
  return `<div class="brand"><span class="brand-mark">${icon('lift')}</span><span>Training<span class="accent">App</span></span></div>`;
}

function nav() {
  const workouts = ['workout', 'Тренировки', 'calendar'];
  const history = ['history', 'Журнал', 'history'];
  const notes = ['notes', 'Заметки', 'notes'];
  const tabs = bottomNavigation.matches ? [history, workouts, notes] : [workouts, history, notes];
  return `<nav class="nav" aria-label="Разделы">${tabs.map(([id, text, glyph]) =>
    `<button data-action="page" data-value="${id}" ${page === id ? 'aria-current="page"' : ''}>${icon(glyph)}<span>${text}</span></button>`
  ).join('')}</nav>`;
}

function render() {
  const person = profile();
  const body = page === 'history' ? historyPage() : page === 'notes' ? notesPage() : workoutPage();
  app.innerHTML = `<header class="top"><div class="top-inner">
    ${brand()}${nav()}
    <div class="top-profile"><label class="profile-control"><span class="avatar ${person.id === 'irishka' ? 'pink' : ''}">${person.initial}</span>
      <select aria-label="Профиль" id="profile">${data.profiles.map(entry => `<option value="${entry.id}" ${entry.id === person.id ? 'selected' : ''}>${entry.name}</option>`).join('')}</select>${icon('down')}</label>
      <button class="button subtle coach-trigger" data-action="open-coach">${icon('chat')} Тренер</button>
      ${data.demo ? '' : `<button class="icon-button logout" data-action="logout" aria-label="Выйти" title="Выйти">${icon('logout')}</button>`}</div>
    </div></header><main class="shell" id="main">${body}</main>`;
}

function currentVariant(variant) {
  return data.variants.find(entry => entry.id === variant.id) ?? { ...variant, revision: 0 };
}

function choices(item) {
  const ids = item.linkOnly ? item.links : [item.id, ...item.links];
  return ids.flatMap(id => {
    const exercise = data.exercises[id];
    if (exercise.loggable === false) return [];
    return exercise.variants.filter(variant => !variant.archived)
      .map(variant => ({ ...variant, exercise, primary: id === item.id }));
  });
}

function selectedSets(person = profile()) {
  return data.sets.filter(entry => entry.variant_id.startsWith(`${person.id}-`));
}

function findVariant(id) {
  for (const exercise of Object.values(data.exercises)) {
    const variant = exercise.variants.find(entry => entry.id === id);
    if (variant) return { ...variant, exercise };
  }
}

function builderDay() {
  const items = data.irishka.workout.ids.flatMap(variantId => {
    const variant = findVariant(variantId);
    return variant ? [{ id: variant.exercise.id, variantId, links: [], loggable: true }] : [];
  });
  return { id: builderDayId, name: 'Конструктор', title: 'Full body', items };
}

function setRows(sets, withName = false) {
  return sets.map(entry => {
    const variant = withName ? findVariant(entry.variant_id) : undefined;
    return `<li class="set-row">
      <div>${withName && variant ? `<strong>${e(variant.exercise.title)}</strong>
        ${variant.name !== variant.exercise.title ? `<span class="secondary-text">${e(variant.name)}</span>` : ''}` : ''}
        <time datetime="${e(entry.recorded_at)}">${e(dateLabel.format(new Date(entry.recorded_at)))}</time></div>
      <div class="set-value">${weight(entry.weight)} <span>× ${entry.reps}</span></div>
    </li>`;
  }).join('');
}

function workoutPage() {
  const plan = program();
  const workout = day();
  const person = profile();
  const recent = selectedSets(person).slice(0, 4);
  const title = workout.title === 'Full body' ? workout.name : workout.title;
  const building = workout.id === builderDayId;
  return `<section class="hero ${plan.singleWorkout ? 'hero-single' : ''}">
    <div class="hero-content">${plan.singleWorkout ? '' : `<div class="eyebrow"><span></span>${e(workout.title === 'Full body' ? plan.name : workout.name)}</div>`}
    <h1>${e(title)}</h1><p>${workout.items.length} ${exerciseWord(workout.items.length)}</p></div>
  </section>
  <div class="dashboard">
    <section class="workout-panel ${plan.singleWorkout ? 'single-workout' : ''}" aria-labelledby="workout-title">
      <div class="section-head"><h2 id="workout-title">Программа</h2>
        ${person.programs.length > 1 ? `<div class="segmented" aria-label="Программа">${person.programs.map(entry =>
          `<button data-action="program" data-value="${entry.id}" aria-pressed="${plan.id === entry.id}">${e(entry.name)}</button>`).join('')}</div>` : `<span class="program-name">${e(plan.name)}</span>`}
      </div>
      ${plan.singleWorkout ? '' : `<div class="day-tabs" aria-label="Дни недели">${weekdays.map((name, index) => {
        const option = plan.days.find(entry => entry.index === index);
        return `<button data-action="day" data-value="${option?.id ?? ''}" ${option ? `aria-label="${option.name}" aria-pressed="${option.id === workout.id}"` : 'disabled'}>${name}</button>`;
      }).join('')}${person.id === 'irishka' ? `<button class="builder-tab" data-action="day" data-value="${builderDayId}" aria-pressed="${building}">Конструктор</button>` : ''}</div>`}
      <div class="section-head exercise-head"><h2>Упражнения</h2></div>
      ${!workout.items.length ? `<p class="muted">${building ? 'Выбери упражнения для своей Full body тренировки.' : 'В списке пока нет упражнений.'}</p>`
        : plan.singleWorkout ? fullBodyList(workout) : `<div class="exercise-list">${workout.items.map(item =>
        `${item.group ? `<h3 class="muscle-group">${e(item.group)}</h3>` : ''}${exerciseRow(item)}`).join('')}</div>`}
      <div class="exercise-actions">${building ? `<button class="button secondary add-exercise" data-action="edit-builder">${icon('edit')} ${workout.items.length ? 'Редактировать тренировку' : 'Собрать тренировку'}</button>` : `
        ${workout.items.length || workout.removedItems.length ? `<button class="button secondary add-exercise" data-action="edit-workout">${icon('edit')} Редактировать список</button>` : ''}
        <button class="button secondary add-exercise" data-action="add-exercise">${icon('plus')} Добавить упражнение</button>
      `}</div>
      ${workout.text ? `<div class="extra-note">${e(workout.text)}</div>` : ''}
      ${plan.text ? `<details class="extra-note"><summary>О программе</summary><p class="note-text">${e(plan.text)}</p></details>` : ''}
    </section>
    <aside class="sidebar"><section class="tile">
      <div class="tile-head"><span class="icon-box">${icon('activity')}</span><h2>Последние подходы</h2></div>
      ${recent.length ? `<ul class="set-list">${setRows(recent, true)}</ul>` : '<p class="muted">Записанные подходы появятся здесь.</p>'}
      <button class="text-button" data-action="page" data-value="history">Открыть журнал</button>
    </section><section class="tile">
      <div class="tile-head"><span class="icon-box">${icon('notes')}</span><h2>Заметки профиля</h2></div>
      <div class="note-links">${person.notes.map(note => `<button data-action="note" data-value="${note.id}"><span>${e(note.title)}</span>${icon('chevron')}</button>`).join('')}</div>
    </section></aside>
  </div>`;
}

function fullBodyList(workout) {
  const groups = [];
  for (const item of workout.items) {
    if (item.group) groups.push({ name: item.group, items: [] });
    groups.at(-1).items.push(item);
  }
  const firstOptional = groups.findIndex(group => workout.optionalGroups.includes(group.name));
  return `<div class="workout-groups">${groups.map((group, index) => `
    ${index === firstOptional ? '<h3 class="muscle-group">Опционально</h3>' : ''}
    <details data-workout-group="${e(group.name)}" ${readPreference(`full-body-group:${group.name}`) === '1' ? 'open' : ''}>
      <summary>${e(group.name)}${icon('down')}</summary>
      <div class="exercise-list">${group.items.map(exerciseRow).join('')}</div>
    </details>`).join('')}</div>`;
}

function exerciseWord(count) {
  const last = count % 10;
  if (count % 100 >= 11 && count % 100 <= 14) return 'упражнений';
  return last === 1 ? 'упражнение' : last >= 2 && last <= 4 ? 'упражнения' : 'упражнений';
}

function exerciseRow(item) {
  const exercise = data.exercises[item.id];
  const items = choices(item);
  const chosen = items.find(variant => variant.id === item.variantId);
  const first = chosen ?? items.find(variant => !variant.primary) ?? items[0];
  const values = first && currentVariant(first);
  const hasWeight = values && (values.working !== null || values.target !== null);
  const variants = items.length;
  const variantWord = { one: 'вариант', few: 'варианта', many: 'вариантов', other: 'варианта' }[variantFormats.select(variants)];
  return `<button class="exercise ${hasWeight ? 'has-weight' : ''}" data-action="exercise" data-value="${item.id}">
    <span class="exercise-mark">${icon(item.loggable ? 'lift' : 'activity')}</span>
    <span class="exercise-copy"><strong>${e(exercise.title)}</strong>
      <span>${chosen && variants > 1 ? e(chosen.name) : item.loggable ? (variants > 1 ? `${variants} ${variantWord}` : 'Техника и подходы') : 'Заметка'}</span></span>
    ${hasWeight ? `<span class="exercise-weight">${weight(values.working ?? values.target)}<small>${values.working === null ? 'цель' : variants > 1 && !chosen ? 'первый вариант' : 'рабочий вес'}</small></span>` : ''}
    <span class="row-chevron">${icon('chevron')}</span>
  </button>`;
}

function historyPage() {
  const entries = selectedSets();
  return `<section class="standard-page"><div class="page-heading"><h1>Журнал</h1><p>${e(profile().name)}${profile().id === 'irishka' ? '' : ' · записанные подходы'}</p></div>
    ${profile().id === 'irishka' ? attendancePanel() : ''}
    ${entries.length ? progressPanel(entries) : ''}
    <section class="tile history-panel" aria-label="История подходов">${entries.length
      ? `<h2>История подходов</h2><ul class="set-list">${setRows(entries, true)}</ul>`
      : `<span class="icon-box">${icon('history')}</span><h2>Пока нет подходов</h2><p>Открой упражнение в программе, чтобы записать вес и повторения.</p>
        <button class="button primary" data-action="page" data-value="workout">К тренировкам</button>`}</section></section>`;
}

function attendancePanel() {
  const { today, dates } = data.irishka.attendance;
  const asDate = value => new Date(`${value}T00:00:00Z`);
  const month = visitMonthLabel.format(asDate(today));
  const count = dates.filter(date => date.startsWith(today.slice(0, 7))).length;
  const marked = dates.includes(today);
  return `<section class="tile attendance-panel" aria-labelledby="visits-title">
    <div class="tile-head"><span class="icon-box">${icon('calendar')}</span><h2 id="visits-title">Посещения зала</h2></div>
    <p class="muted">За ${e(month)} · ${number(count)}</p>
    <form class="stack" data-form="visit">
      <input type="hidden" name="date" value="${today}">
      <button class="button primary" type="submit" ${marked ? 'disabled' : ''}>${marked ? 'Сегодня отмечено' : 'Отметить сегодня'}</button>
      <p class="form-error" aria-live="polite"></p>
    </form>
    <form class="visit-date-form" data-form="visit">
      <label class="select-label">Прошедшая дата<input type="date" name="date" max="${today}" required></label>
      <button class="button secondary" type="submit">Добавить дату</button>
      <p class="form-error" aria-live="polite"></p>
    </form>
    ${dates.length ? `<details id="visit-history" ${readPreference('visit-history') === '1' ? 'open' : ''}><summary>История посещений</summary><ul class="set-list">${dates.map(date => {
      const label = visitDateLabel.format(asDate(date));
      return `<li class="visit-entry"><time datetime="${date}">${e(label)}</time>
        <form data-form="visit"><input type="hidden" name="date" value="${date}"><input type="hidden" name="present" value="0">
          <button type="submit" class="button secondary" aria-label="Снять отметку за ${e(label)}">Снять отметку</button>
          <p class="form-error" aria-live="polite"></p>
        </form></li>`;
    }).join('')}</ul></details>` : '<p class="muted">Отметок пока нет.</p>'}
  </section>`;
}

function progressPanel(entries) {
  const loggedVariants = new Set(entries.map(entry => entry.variant_id));
  const catalog = Object.values(data.exercises).filter(exercise => exercise.variants.some(variant => loggedVariants.has(variant.id)));
  const preferred = readPreference(`progress-exercise:${profile().id}`);
  const exercise = catalog.find(candidate => candidate.id === preferred) ?? findVariant(entries[0].variant_id)?.exercise;
  if (!exercise) return '';
  const variants = exercise.variants.filter(variant => loggedVariants.has(variant.id));
  const previousVariant = readPreference(`progress-variant:${exercise.id}`);
  const variant = variants.find(candidate => candidate.id === previousVariant) ?? variants[0];
  const sets = entries.filter(entry => entry.variant_id === variant.id);
  const counts = [...new Set([profile().defaultReps, ...sets.map(entry => entry.reps)])].sort((a, b) => a - b);
  const previousReps = Number(readPreference(`progress-reps:${variant.id}`));
  const reps = counts.includes(previousReps) ? previousReps : profile().defaultReps;
  const points = bestPerDay(sets, reps);
  const delta = points.length > 1 ? points.at(-1).weight - points[0].weight : null;
  const current = currentVariant(variant);
  const option = (value, label, selected) => `<option value="${e(value)}" ${selected ? 'selected' : ''}>${e(label)}</option>`;
  const nameCounts = new Map();
  for (const candidate of catalog) nameCounts.set(candidate.title, (nameCounts.get(candidate.title) ?? 0) + 1);

  return `<section class="tile progress-panel" aria-labelledby="progress-title">
    <div class="tile-head"><span class="icon-box">${icon('activity')}</span><h2 id="progress-title">Прогресс</h2></div>
    <div class="progress-filters">
      <label class="select-label">Упражнение<select id="progress-exercise">
        ${catalog.map(candidate => option(candidate.id, exerciseOption(candidate, nameCounts), candidate.id === exercise.id)).join('')}
      </select></label>
      <label class="select-label">Повторения<select id="progress-reps" data-variant="${variant.id}">
        ${counts.map(count => option(count, count, count === reps)).join('')}
      </select></label>
      ${variants.length > 1 || variant.name !== exercise.title ? `<label class="select-label progress-variant">Вариант<select id="progress-variant" data-exercise="${exercise.id}">
        ${variants.map(entry => option(entry.id, entry.name, entry.id === variant.id)).join('')}
      </select></label>` : ''}
    </div>
    <dl class="progress-metrics">
      <div><dt>Рабочий вес</dt><dd>${weight(current.working)}</dd></div>
      <div><dt>Цель</dt><dd>${weight(current.target)}</dd></div>
      <div><dt>Изменение</dt><dd>${delta > 0 ? '+' : ''}${weight(delta)}</dd></div>
    </dl>
    ${points.length ? `<p class="muted chart-caption">Лучший вес за день · ${reps} повт.</p>${progressChart(points)}`
      : `<p class="muted chart-caption">Подходов на ${reps} повт. пока нет. Выбери другое число повторений.</p>`}
  </section>`;
}

function exerciseOption(exercise, nameCounts) {
  if (nameCounts.get(exercise.title) < 2) return exercise.title;
  const type = exercise.id.includes('-split-') ? 'Сплит' : exercise.id.includes('-full-') ? 'Full body' : 'Новое';
  return `${exercise.title} · ${type}`;
}

function programExercises(query = '') {
  const available = new Set(profile().programs.flatMap(plan => plan.days.flatMap(day => day.items.map(item => item.id))));
  for (const item of [...day().items, ...day().removedItems]) available.delete(item.id);
  const search = query.trim().toLocaleLowerCase('ru-RU');
  const catalog = [...available].map(id => data.exercises[id]);
  const nameCounts = new Map();
  for (const exercise of catalog) nameCounts.set(exercise.title, (nameCounts.get(exercise.title) ?? 0) + 1);
  return catalog.filter(exercise => exercise.title.toLocaleLowerCase('ru-RU').includes(search))
    .sort((a, b) => a.title.localeCompare(b.title, 'ru-RU'))
    .map(exercise => ({ ...exercise, label: exerciseOption(exercise, nameCounts) }));
}

function addExerciseOptions(catalog, selected) {
  return catalog.length ? catalog.map(exercise => `<option value="${exercise.id}" ${exercise.id === selected ? 'selected' : ''}>${e(exercise.label)}</option>`).join('')
    : '<option value="">Упражнения не найдены</option>';
}

function openAddExercise() {
  detail = { adding: true, mode: programExercises().length ? 'existing' : 'new', draft: {} };
  renderDetail();
  dialog.showModal();
}

function renderAddExercise() {
  const { mode, draft } = detail;
  const workout = day();
  const { groups } = workout;
  const catalog = mode === 'existing' ? programExercises(draft.query) : [];
  dialog.innerHTML = `${dialogHeader('Добавить упражнение', `${profile().name} · ${day().name}`)}
    <div class="dialog-body">
      <div class="segmented detail-tabs" aria-label="Способ добавления">
        <button data-action="add-mode" data-value="existing" aria-pressed="${mode === 'existing'}">Из программы</button>
        <button data-action="add-mode" data-value="new" aria-pressed="${mode === 'new'}">Новое</button>
      </div>
      <form data-form="exercise" class="stack">
        ${mode === 'existing' ? `<label class="select-label">Поиск<input type="search" id="exercise-query" name="query" value="${e(draft.query)}" placeholder="Название упражнения"></label>
          <label class="select-label">Упражнение<select name="exerciseId" id="exercise-choice" required>${addExerciseOptions(catalog, draft.exerciseId)}</select></label>`
          : `<label class="select-label">Название<input name="title" maxlength="120" required value="${e(draft.title)}"></label>
            <label class="select-label">Подсказка по технике<textarea name="technique" maxlength="15000" rows="4" placeholder="По желанию">${e(draft.technique)}</textarea></label>
            <label class="select-label">Цель, кг<input name="target" inputmode="decimal" value="${e(draft.target)}" placeholder="По желанию"></label>`}
        ${groups.length ? `<label class="select-label">Группа мышц<select name="group">${groups.map(group =>
          `<option value="${e(group)}" ${group === draft.group ? 'selected' : ''}>${e(group)}</option>`).join('')}</select></label>` : ''}
        <button type="submit" class="button primary" ${mode === 'existing' && !catalog.length ? 'disabled' : ''}>${icon('plus')} Добавить</button>
        <p class="form-error" aria-live="polite"></p>
      </form>
    </div>`;
}

function openWorkoutEditor() {
  const workout = day();
  const groups = new Map(workout.groups.map(name => [name, { name, ids: [], removed: [] }]));
  if (!groups.size) groups.set(null, { name: null, ids: [], removed: [] });
  let group = null;
  for (const item of workout.items) {
    group = item.group ?? group;
    if (!groups.has(group)) groups.set(group, { name: group, ids: [], removed: [] });
    groups.get(group).ids.push(item.id);
  }
  for (const item of workout.removedItems) {
    if (!groups.has(item.group)) groups.set(item.group, { name: item.group, ids: [], removed: [] });
    groups.get(item.group).removed.push(item.id);
  }
  const sections = [...groups.values()].filter(section => section.ids.length || section.removed.length);
  detail = { workoutEditor: { sections, index: 0, original: workout.items.map(item => item.id),
    revision: workout.arrangementRevision, dayId: workout.id } };
  renderDetail();
  dialog.showModal();
}

function openBuilder() {
  const { muscleGroups, workout } = data.irishka;
  detail = { builder: { group: Object.keys(muscleGroups)[0], ids: [...workout.ids], revision: workout.revision } };
  renderDetail();
  dialog.showModal();
}

function renderBuilder() {
  const builder = detail.builder;
  const { muscleGroups, workout } = data.irishka;
  const selected = builder.ids.map(findVariant);
  const used = new Set(selected.map(variant => variant.exercise.id));
  const available = muscleGroups[builder.group].filter(id => !used.has(id));
  const chosen = available.includes(builder.exerciseId) ? builder.exerciseId : available[0];
  const variants = chosen ? data.exercises[chosen].variants.filter(variant => !variant.archived) : [];
  const option = (value, label, active) => `<option value="${e(value)}" ${value === active ? 'selected' : ''}>${e(label)}</option>`;
  const unchanged = JSON.stringify(builder.ids) === JSON.stringify(workout.ids);
  dialog.innerHTML = `${dialogHeader('Конструктор', 'Иришка · Full body')}
    <div class="dialog-body">
      <form data-form="builder" class="stack">
        <button type="submit" class="button primary" ${unchanged ? 'disabled' : ''}>Сохранить тренировку</button>
        <p class="form-error" aria-live="polite"></p>
        <label class="select-label">Группа мышц<select id="builder-group">
          ${Object.keys(muscleGroups).map(name => option(name, name, builder.group)).join('')}
        </select></label>
        <label class="select-label">Упражнение<select id="builder-exercise" ${available.length ? '' : 'disabled'}>
          ${available.map(id => option(id, data.exercises[id].title, chosen)).join('') || '<option>Все упражнения группы уже добавлены</option>'}
        </select></label>
        ${variants.length > 1 ? `<label class="select-label">Вариант<select name="builderVariant">
          ${variants.map(variant => option(variant.id, variant.name)).join('')}</select></label>`
          : `<input type="hidden" name="builderVariant" value="${e(variants[0]?.id)}">`}
        <button type="button" class="button secondary" data-action="builder-add" ${variants.length ? '' : 'disabled'}>${icon('plus')} Добавить в тренировку</button>
        <h3>Состав тренировки</h3>
        ${selected.length ? `<ol class="workout-edit-list">${selected.map((variant, index) => {
          const title = e(variant.exercise.title);
          return `<li><div><strong>${title}</strong>${variant.name !== variant.exercise.title ? `<p class="secondary-text">${e(variant.name)}</p>` : ''}</div>
            <div class="workout-edit-actions">
              <button type="button" class="icon-button" data-action="builder-up" data-value="${variant.id}" aria-label="Выше. ${title}" ${index === 0 ? 'disabled' : ''}>${icon('up')}</button>
              <button type="button" class="icon-button" data-action="builder-down" data-value="${variant.id}" aria-label="Ниже. ${title}" ${index === selected.length - 1 ? 'disabled' : ''}>${icon('down')}</button>
              <button type="button" class="icon-button" data-action="builder-remove" data-value="${variant.id}" aria-label="Убрать. ${title}">${icon('close')}</button>
            </div></li>`;
        }).join('')}</ol>` : '<p class="muted">Добавь первое упражнение.</p>'}
      </form>
    </div>`;
}

function changeBuilder(action, id) {
  const { ids } = detail.builder;
  if (action === 'builder-add') {
    ids.push(dialog.querySelector('[name="builderVariant"]').value);
  } else {
    const index = ids.indexOf(id);
    if (action === 'builder-remove') ids.splice(index, 1);
    else {
      const neighbour = index + (action === 'builder-up' ? -1 : 1);
      [ids[index], ids[neighbour]] = [ids[neighbour], ids[index]];
    }
  }
  const scroll = dialog.scrollTop;
  renderDetail();
  const matching = dialog.querySelector(`[data-action="${action}"][data-value="${id ?? ''}"]:not(:disabled)`);
  const target = matching ?? dialog.querySelector('[data-action="builder-add"]:not(:disabled), [data-form="builder"] button[type="submit"]:not(:disabled)');
  target?.focus({ preventScroll: true });
  dialog.scrollTop = scroll;
}

function renderWorkoutEditor() {
  const { sections, index, original } = detail.workoutEditor;
  const { ids, removed } = sections[index];
  const changed = JSON.stringify(sections.flatMap(section => section.ids)) !== JSON.stringify(original);
  dialog.innerHTML = `${dialogHeader('Редактировать список', `${profile().name} · ${day().name}`)}
    <div class="dialog-body">
      <form data-form="workout-layout" class="stack">
        <button type="submit" class="button primary" ${changed ? '' : 'disabled'}>Сохранить список</button>
        <p class="form-error" aria-live="polite"></p>
        ${sections.length > 1 ? `<label class="select-label">Группа мышц<select id="edit-workout-group">
          ${sections.map(({ name }, position) => `<option value="${position}" ${position === index ? 'selected' : ''}>${e(name)}</option>`).join('')}
        </select></label>` : ''}
        <ul class="workout-edit-list">${ids.map((id, position) => {
          const title = e(data.exercises[id].title);
          return `<li><strong>${title}</strong><div class="workout-edit-actions">
            <button type="button" class="icon-button" data-action="move-up" data-value="${id}" aria-label="Выше: ${title}" ${position === 0 ? 'disabled' : ''}>${icon('up')}</button>
            <button type="button" class="icon-button" data-action="move-down" data-value="${id}" aria-label="Ниже: ${title}" ${position === ids.length - 1 ? 'disabled' : ''}>${icon('down')}</button>
            <button type="button" class="icon-button" data-action="hide-exercise" data-value="${id}" aria-label="Убрать из списка: ${title}">${icon('close')}</button>
          </div></li>`;
        }).join('')}</ul>
        ${removed.length ? `<h3 class="muscle-group">Убраны из списка</h3><ul class="workout-edit-list">${removed.map(id =>
          `<li><strong>${e(data.exercises[id].title)}</strong><button type="button" class="button secondary" data-action="restore-exercise" data-value="${id}">Вернуть</button></li>`).join('')}</ul>` : ''}
      </form>
    </div>`;
}

function changeWorkoutDraft(action, id) {
  const editor = detail.workoutEditor;
  const { ids, removed } = editor.sections[editor.index];
  const index = ids.indexOf(id);
  if (action === 'hide-exercise') {
    removed.push(...ids.splice(index, 1));
  } else if (action === 'restore-exercise') {
    ids.push(...removed.splice(removed.indexOf(id), 1));
  } else {
    const next = index + (action === 'move-up' ? -1 : 1);
    [ids[index], ids[next]] = [ids[next], ids[index]];
  }
  const scroll = dialog.scrollTop;
  renderDetail();
  const focusId = action === 'hide-exercise' ? ids[index] ?? ids.at(-1) ?? id : id;
  const buttons = [...dialog.querySelectorAll(`[data-value="${focusId}"]:not(:disabled)`)];
  (buttons.find(button => button.dataset.action === action) ?? buttons[0])?.focus({ preventScroll: true });
  dialog.scrollTop = scroll;
}

function notesPage() {
  const person = profile();
  return `<section class="standard-page"><div class="page-heading"><h1>Заметки</h1><p>${e(person.name)}</p></div>
    ${person.notes.map(note => {
      const current = currentNote(`${person.id}-${note.id}`, note.text);
      return `<section class="tile note-panel"><div class="section-head"><h2>${e(note.title)}</h2>
      <button class="icon-button" data-action="note" data-value="${note.id}" aria-label="Редактировать: ${e(note.title)}">${icon('edit')}</button></div><p class="note-text">${e(current.body)}</p></section>`;
    }).join('')}
    <details class="tile note-panel"><summary>Исходная заметка</summary><p class="note-text">${e(person.source)}</p></details></section>`;
}

const currentNote = (id, original) => data.notes.find(entry => entry.id === id) ?? { id, body: original, revision: 0 };

function openExercise(item) {
  const options = item.loggable ? choices(item) : [];
  const preferred = item.variantId ?? readPreference(`variant:${item.id}`);
  const selected = options.find(variant => variant.id === preferred) ?? options.find(variant => !variant.primary) ?? options[0];
  detail = { item, options, picked: selected?.id, tab: selected ? 'sets' : 'technique' };
  renderDetail();
  dialog.showModal();
}

function openNote(note) {
  detail = { note: currentNote(`${profile().id}-${note.id}`, note.text), title: note.title };
  renderDetail();
  dialog.showModal();
}

async function openCoach() {
  const coach = coachSession ??= { turns: [], draft: '' };
  detail = { coach };
  const loading = !coach.loading && !coach.sending;
  if (loading) {
    coach.loading = true;
    coach.error = '';
  }
  showCoach(coach, true);
  if (!loading) return;
  try {
    Object.assign(coach, await api('coach'));
  } catch (error) {
    if (error.status === 401 && coachSession === coach) return showGuest();
    coach.error = 'Не удалось открыть переписку. Проверь подключение.';
  } finally {
    coach.loading = false;
    showCoach(coach);
  }
}

function showCoach(coach, open = false) {
  if (detail?.coach !== coach || (!open && !dialog.open)) return;
  renderDetail();
  if (!dialog.open) dialog.showModal();
  const log = dialog.querySelector('.coach-log');
  if (log) log.scrollTop = log.scrollHeight;
}

function renderCoach(coach) {
  const person = profile();
  const profileName = id => data.profiles.find(entry => entry.id === id)?.name;
  dialog.innerHTML = `${dialogHeader('Тренер', 'Фитнес-помощник')}
    <div class="dialog-body coach-chat">
      <div class="coach-log" role="log" aria-label="Переписка">
        ${coach.loading ? '' : coach.turns.map(turn => `<div class="coach-turn">
            <p class="coach-question"><span class="sr-only">Вопрос пользователя. </span>${e(turn.question)}${turn.profileId ? `<small>Приложены подходы · ${e(profileName(turn.profileId))}</small>` : ''}</p>
            <p class="coach-answer"><span class="sr-only">Ответ тренера. </span>${e(turn.answer)}</p>
          </div>`).join('')}
        ${coach.enabled && !coach.turns.length ? '<p class="muted">Спроси о технике, программе или прогрессе.</p>' : ''}
      </div>
      ${coach.loading ? '<p class="muted" role="status">Загружаем переписку…</p>'
        : coach.enabled ? `<form data-form="coach" class="stack">
            <label for="coach-question">Вопрос тренеру</label>
            <textarea id="coach-question" name="message" rows="3" maxlength="2000" required ${coach.sending ? 'disabled' : ''}>${e(coach.draft)}</textarea>
            <label class="coach-attachment"><input type="checkbox" name="journal" ${coach.profileId === person.id ? 'checked' : ''} ${coach.sending ? 'disabled' : ''}>
              Приложить последние подходы · ${e(person.name)}</label>
            <p class="muted coach-provider">Сообщения отправляются в GigaChat.</p>
            <button type="submit" class="button primary" ${coach.sending ? 'disabled' : ''}>${coach.sending ? 'Тренер отвечает…' : 'Отправить'}</button>
          </form>` : ''}
      ${coach.error ? `<p class="form-error" role="alert">${e(coach.error)}</p>
        ${coach.enabled ? '' : '<button class="button secondary" data-action="open-coach">Повторить</button>'}`
        : !coach.loading && !coach.enabled ? '<p class="muted">GigaChat пока не подключён.</p>' : ''}
    </div>`;
}

async function submitCoach(form) {
  const coach = detail.coach;
  if (!coach.enabled || coach.sending || coach.loading) return;
  const fields = new FormData(form);
  const question = fields.get('message').trim();
  coach.draft = question;
  coach.profileId = fields.has('journal') ? profile().id : null;
  coach.error = '';
  if (!question) {
    coach.error = 'Введите вопрос тренеру.';
    showCoach(coach);
    return;
  }
  const signature = JSON.stringify([question, coach.profileId]);
  if (coach.pending?.signature !== signature) coach.pending = { signature, id: randomId() };
  coach.sending = true;
  showCoach(coach);
  try {
    const turn = await api('coach', 'POST', { id: coach.pending.id, message: question, profileId: coach.profileId });
    if (!coach.turns.some(entry => entry.id === turn.id)) coach.turns.push(turn);
    coach.draft = '';
    coach.profileId = null;
    coach.pending = undefined;
  } catch (error) {
    if (error.status === 401 && coachSession === coach) return showGuest();
    coach.error = error.status ? error.message : 'Нет связи с TrainingApp. Повтори отправку.';
  } finally {
    coach.sending = false;
    showCoach(coach);
  }
}

function renderDetail() {
  if (detail.coach) return renderCoach(detail.coach);
  if (detail.workoutEditor) return renderWorkoutEditor();
  if (detail.builder) return renderBuilder();
  if (detail.adding) return renderAddExercise();
  if (detail.note) {
    dialog.innerHTML = `${dialogHeader(detail.title, 'Заметки профиля')}
      <div class="dialog-body">${noteForm(detail.note)}<div id="conflict" class="conflict" hidden></div></div>`;
    return;
  }
  const { item, options, tab } = detail;
  const exercise = data.exercises[item.id];
  const variant = options.find(entry => entry.id === detail.picked);
  const previous = variant && currentVariant(variant);
  const alternate = variant && variant.exercise.id !== exercise.id ? variant.exercise : null;
  const noteExercise = detail.editing === 'primary' ? exercise : (alternate ?? exercise);
  const note = currentNote(noteExercise.id, noteExercise.text);
  const sets = variant ? data.sets.filter(entry => entry.variant_id === variant.id) : [];

  dialog.innerHTML = `${dialogHeader(exercise.title, profile().name)}
    <div class="dialog-body">
      ${options.length > 1 ? `<label class="select-label">Вариант<select id="variant">
        ${options.map(entry => `<option value="${entry.id}" ${entry.id === detail.picked ? 'selected' : ''}>${e(optionName(item, entry))}</option>`).join('')}
      </select></label>` : ''}
      ${variant ? `<div class="segmented detail-tabs" aria-label="Упражнение"><button data-action="detail-tab" data-value="sets" aria-pressed="${tab === 'sets'}">Вес и подходы</button><button data-action="detail-tab" data-value="technique" aria-pressed="${tab === 'technique'}">Техника</button></div>` : ''}
      ${tab === 'sets' ? setsTab(previous, sets, variant.exercise) : `
        ${!detail.editing && variant?.guides ? renderTechniqueGuides(variant.guides) : ''}
        ${alternate && !detail.editing ? `<div class="technique"><div class="section-head"><h3>Запись в программе</h3><button class="icon-button" data-action="edit-technique" data-value="primary" aria-label="Редактировать запись в программе">${icon('edit')}</button></div><p class="note-text">${e(currentNote(exercise.id, exercise.text).body)}</p></div>` : ''}
        ${detail.editing ? `${noteForm(note)}<div id="conflict" class="conflict" hidden></div>` : `<section class="technique"><div class="section-head"><h3>Техника и заметки</h3><button class="icon-button" data-action="edit-technique" data-value="selected" aria-label="Редактировать технику">${icon('edit')}</button></div><p class="note-text">${e(note.body) || 'Заметка пока пуста.'}</p></section>`}
      `}
    </div>`;
}

function renderTechniqueGuides(guides) {
  return `<section class="technique-guides" aria-label="Видео и техника">${guides.map(({ title, media, start, motion, cue }, index) => `
    <article class="technique-guide">
      <h3>${e(title)}</h3>
      <button type="button" class="button secondary" data-action="play-technique" data-value="${index}" aria-label="Смотреть видео. ${e(title)}">Смотреть видео</button>
      <dl class="guide-steps">
        <dt>Исходное положение</dt><dd>${e(start)}</dd>
        <dt>Движение</dt><dd>${e(motion)}</dd>
        <dt>На что обратить внимание</dt><dd>${e(cue)}</dd>
      </dl>
      <a class="guide-source" href="${e(media.source ?? media.url)}" target="_blank" rel="noopener noreferrer">Открыть источник · ${e(media.credit)}</a>
    </article>`).join('')}</section>`;
}

function playTechnique(button, index) {
  const guide = detail.options.find(variant => variant.id === detail.picked)?.guides?.[index];
  if (!guide) return;
  const { media, title } = guide;
  const player = document.createElement(media.type === 'video' ? 'video' : 'iframe');
  player.className = 'technique-player';
  player.src = media.url;
  player.title = title;
  if (media.type === 'video') {
    player.controls = true;
    player.playsInline = true;
  } else {
    player.referrerPolicy = 'strict-origin-when-cross-origin';
    player.allow = 'autoplay; fullscreen; encrypted-media; picture-in-picture';
    player.allowFullscreen = true;
  }
  button.replaceWith(player);
  player.focus({ preventScroll: true });
  if (media.type === 'video') player.play().catch(() => {});
}

function optionName(item, entry) {
  if (!item.links.length) return entry.name;
  if (entry.primary) return 'По этой записи';
  return entry.name === entry.exercise.title ? entry.name : `${entry.exercise.title} · ${entry.name}`;
}

function dialogHeader(title, label) {
  return `<header class="dialog-head"><div><p>${e(label)}</p><h2 id="detail-title">${e(title)}</h2></div>
    <button class="icon-button close" data-action="close" aria-label="Закрыть" autofocus>${icon('close')}</button></header>`;
}

function noteForm(note) {
  return `<form data-form="note" data-id="${note.id}" data-revision="${note.revision}" class="stack">
    <label for="note-text">Текст заметки</label><textarea name="body" id="note-text" maxlength="15000" rows="9">${e(note.body)}</textarea>
    <button type="submit" class="button primary">Сохранить заметку</button><p class="form-error" aria-live="polite"></p></form>`;
}

function setsTab(previous, sets, exercise) {
  const last = sets[0];
  const note = currentNote(exercise.id, exercise.text);
  const defaultWeight = last?.weight ?? previous.working ?? previous.target;
  const reps = last?.reps ?? Number(note.body.match(/подхода?\s+по\s+(\d+)\s+раз/i)?.[1] ?? profile().defaultReps);
  const archived = exercise.variants.find(variant => variant.archived);
  const archivedSets = archived ? data.sets.filter(entry => entry.variant_id === archived.id) : [];
  const archivedWeight = archived && currentVariant(archived);
  return `<div class="metrics"><div><span>Рабочий вес</span><strong>${weight(previous.working)}</strong></div>
    <div><span>Цель</span><strong>${weight(previous.target)}</strong><button class="icon-button edit-target" data-action="target" aria-label="Изменить цель">${icon('edit')}</button></div></div>
    ${detail.target ? `<form data-form="target" data-revision="${previous.revision}" class="target-form">
      <label>Цель, кг<input name="target" inputmode="decimal" value="${previous.target ?? ''}" placeholder="—"></label>
      <button class="button secondary">Сохранить</button><p class="form-error" aria-live="polite"></p></form>` : ''}
    <section class="log-block"><h3>Записать подход</h3>
      <form data-form="set" class="stack"><div class="entry-inputs">
        <label>Вес, кг<input aria-label="Вес, кг" name="weight" inputmode="decimal" value="${defaultWeight ?? ''}" placeholder="0" required></label>
        <label>Повторения<input aria-label="Повторения" name="reps" inputmode="numeric" value="${reps}" required></label>
      </div><button class="button primary">${icon('plus')} Записать подход</button><p class="form-error" aria-live="polite"></p></form>
    </section>
    <section class="detail-history"><h3>История подходов</h3>
    ${sets.length ? `<ul class="set-list">${sets.map(entry => `<li class="detail-set"><div><strong>${weight(entry.weight)} <span>× ${entry.reps}</span></strong><time datetime="${e(entry.recorded_at)}">${e(dateLabel.format(new Date(entry.recorded_at)))}</time></div>
      ${entry.weight === previous.working ? '' : `<button class="button subtle" data-action="working" data-value="${entry.id}" data-revision="${previous.revision}">Сделать рабочим</button>`}</li>`).join('')}</ul><p id="working-feedback" class="form-error" aria-live="polite"></p>` : '<p class="muted">Здесь появятся подходы этого варианта.</p>'}</section>
    ${archivedSets.length || archivedWeight?.revision ? `<details class="extra-note archived-sets"><summary>Старые записи без указания варианта</summary>
      ${archivedWeight.revision ? `<p class="muted note-text">Рабочий вес ${weight(archivedWeight.working)} · Цель ${weight(archivedWeight.target)}</p>` : ''}
      <ul class="set-list">${setRows(archivedSets)}</ul></details>` : ''}`;
}

function upsert(list, item) {
  const index = list.findIndex(entry => entry.id === item.id);
  if (index === -1) list.unshift(item);
  else list[index] = item;
}

function decimal(value) {
  const input = value.trim();
  return /^\d+(?:[.,]\d+)?$/.test(input) ? Number(input.replace(',', '.')) : NaN;
}

function formError(form, error) {
  const text = error.name === 'TimeoutError' ? 'Не удалось подтвердить сохранение. Повтори попытку.'
    : error instanceof TypeError ? 'Нет связи с сервером. Повтори сохранение.' : error.message;
  form.querySelector('.form-error').textContent = text;
}

function feedback(text) {
  const node = document.createElement('p');
  node.setAttribute('role', 'status');
  node.className = 'success';
  node.textContent = text;
  dialog.querySelector('.dialog-body')?.prepend(node);
}

document.addEventListener('submit', async event => {
  const form = event.target.closest('[data-form]');
  if (!form) return;
  event.preventDefault();
  if (requestInProgress) return;
  if (form.dataset.form === 'coach') return submitCoach(form);
  requestInProgress = true;
  stateGeneration++;
  const submit = form.querySelector('button');
  submit.disabled = true;
  form.querySelector('.form-error').textContent = '';
  const fields = Object.fromEntries(new FormData(form));
  const noteText = form.dataset.form === 'note' ? form.elements.body : null;
  if (noteText) {
    dialog.querySelector('.dialog-body .success')?.remove();
    noteText.readOnly = true;
    submit.textContent = 'Сохраняем заметку…';
  }
  try {
    switch (form.dataset.form) {
      case 'login':
        await api('login', 'POST', fields);
        page = 'workout';
        await start(true);
        break;
      case 'exercise': {
        const values = { group: fields.group ?? null };
        if (detail.mode === 'existing') {
          values.exerciseId = fields.exerciseId;
        } else {
          values.title = fields.title.trim();
          values.technique = fields.technique;
          values.target = fields.target.trim() ? decimal(fields.target) : null;
          if (Number.isNaN(values.target)) throw new Error('Укажи цель в килограммах.');
        }
        const dayId = day().id;
        const signature = JSON.stringify([dayId, values]);
        if (detail.pending?.signature !== signature) detail.pending = { signature, id: randomId() };
        const result = await api(`days/${dayId}/exercises`, 'POST', { ...values, id: detail.pending.id });
        data.profiles = result.profiles;
        data.exercises = result.exercises;
        if (program().singleWorkout && values.group) remember(`full-body-group:${values.group}`, '1');
        dialog.close();
        render();
        const added = app.querySelector(`[data-action="exercise"][data-value="${result.exerciseId}"]`);
        added?.focus({ preventScroll: true });
        added?.scrollIntoView({ block: 'nearest' });
        message('Упражнение добавлено.');
        break;
      }
      case 'workout-layout': {
        const { dayId, revision, original, sections } = detail.workoutEditor;
        const ids = sections.flatMap(section => section.ids);
        const result = await api(`days/${dayId}/exercises`, 'PUT', { revision, original, ids });
        data.profiles = result.profiles;
        data.exercises = result.exercises;
        dialog.close();
        render();
        app.querySelector('[data-action="edit-workout"]')?.focus({ preventScroll: true });
        message('Список упражнений сохранён.');
        break;
      }
      case 'builder': {
        const { ids, revision } = detail.builder;
        data.irishka.workout = await api('irishka/workout', 'PUT', { ids, revision });
        dialog.close();
        render();
        app.querySelector('[data-action="edit-builder"]')?.focus({ preventScroll: true });
        message('Тренировка сохранена.');
        break;
      }
      case 'visit': {
        const present = fields.present !== '0';
        data.irishka.attendance = await api('irishka/visits', 'PUT', { date: fields.date, present });
        render();
        message(present ? 'Посещение отмечено.' : 'Отметка снята.');
        break;
      }
      case 'set': {
        const weight = decimal(fields.weight);
        const reps = decimal(fields.reps);
        if (!Number.isFinite(weight) || !Number.isInteger(reps)) throw new Error('Укажи вес и целое число повторений.');
        const signature = `${detail.picked}:${weight}:${reps}`;
        if (detail.pending?.signature !== signature) detail.pending = { signature, id: randomId() };
        const result = await api('sets', 'POST', { id: detail.pending.id, variantId: detail.picked, weight, reps });
        detail.pending = undefined;
        upsert(data.sets, result);
        render();
        renderDetail();
        feedback('Подход записан.');
        dialog.querySelector('.detail-set')?.scrollIntoView({ block: 'nearest' });
        break;
      }
      case 'target': {
        const target = fields.target.trim() ? decimal(fields.target) : null;
        if (Number.isNaN(target)) throw new Error('Укажи вес в килограммах.');
        const result = await api(`variants/${detail.picked}`, 'PUT', { target, revision: Number(form.dataset.revision) });
        upsert(data.variants, result);
        detail.target = false;
        render();
        renderDetail();
        feedback('Цель сохранена.');
        break;
      }
      case 'note': {
        const result = await api(`notes/${form.dataset.id}`, 'PUT', { body: fields.body, revision: Number(form.dataset.revision) },
          AbortSignal.timeout?.(15_000));
        upsert(data.notes, result);
        render();
        if (detail.note) detail.note = result;
        detail.editing = undefined;
        renderDetail();
        feedback('Заметка сохранена.');
        dialog.scrollTop = 0;
        break;
      }
    }
  } catch (error) {
    formError(form, error);
    if (error.status === 401 && form.dataset.form !== 'login') showGuest();
    if (error.status === 409) await recoverConflict(form);
    if (noteText && form.isConnected) form.querySelector('.form-error').scrollIntoView({ block: 'nearest' });
  } finally {
    requestInProgress = false;
    submit.disabled = false;
    if (noteText) {
      noteText.readOnly = false;
      submit.textContent = 'Сохранить заметку';
    }
  }
});

async function recoverConflict(form) {
  try {
    data = await api('state');
    if (form.dataset.form === 'note') {
      const latest = data.notes.find(note => note.id === form.dataset.id);
      if (!latest) return;
      const conflict = dialog.querySelector('#conflict');
      conflict.replaceChildren();
      const title = document.createElement('strong');
      title.textContent = 'Последняя сохранённая версия';
      const paragraph = document.createElement('p');
      paragraph.className = 'note-text';
      paragraph.textContent = latest.body;
      const button = document.createElement('button');
      button.textContent = 'Продолжить с моим текстом';
      button.className = 'button secondary';
      button.addEventListener('click', () => {
        form.dataset.revision = latest.revision;
        form.querySelector('.form-error').textContent = '';
        conflict.hidden = true;
      });
      conflict.append(title, paragraph, button);
      conflict.hidden = false;
    } else if (form.dataset.form === 'builder') {
      render();
    } else if (form.dataset.form === 'target') {
      render();
      renderDetail();
      feedback('Цель обновилась на другом устройстве. Проверь значение и повтори изменение.');
    }
  } catch {
    message('Не удалось загрузить последнюю версию.');
  }
}

async function makeWorking(button) {
  requestInProgress = true;
  stateGeneration++;
  button.disabled = true;
  try {
    const result = await api(`sets/${button.dataset.value}/working`, 'PUT', { revision: Number(button.dataset.revision) });
    upsert(data.variants, result);
    render();
    renderDetail();
    feedback(`Рабочий вес обновлён · ${weight(result.working)}.`);
  } catch (error) {
    if (error.status === 401) return showGuest();
    if (error.status === 409) {
      try {
        data = await api('state');
        render();
        renderDetail();
      } catch { /* Keep the displayed values until the next successful refresh. */ }
    }
    const feedback = dialog.querySelector('#working-feedback');
    if (feedback) feedback.textContent = error.message;
  } finally {
    button.disabled = false;
    requestInProgress = false;
  }
}

document.addEventListener('click', async event => {
  const button = event.target.closest('[data-action]');
  if (!button || requestInProgress) return;
  const { action, value } = button.dataset;
  switch (action) {
    case 'retry': await start(); break;
    case 'guest': showGuest(); break;
    case 'sign-in': showGuest(true); document.querySelector('#login').focus(); break;
    case 'page': page = value; render(); window.scrollTo(0, 0); break;
    case 'program': remember(`program:${profile().id}`, value); selectDefaults(); render(); break;
    case 'day': activeDay = value; remember(`day:${program().id}`, value); render(); break;
    case 'add-exercise': openAddExercise(); break;
    case 'open-coach': await openCoach(); break;
    case 'edit-workout': openWorkoutEditor(); break;
    case 'edit-builder': openBuilder(); break;
    case 'builder-add':
    case 'builder-up':
    case 'builder-down':
    case 'builder-remove': changeBuilder(action, value); break;
    case 'move-up':
    case 'move-down':
    case 'hide-exercise':
    case 'restore-exercise': changeWorkoutDraft(action, value); break;
    case 'add-mode':
      Object.assign(detail.draft, Object.fromEntries(new FormData(dialog.querySelector('[data-form="exercise"]'))));
      detail.mode = value;
      renderDetail();
      dialog.querySelector(`[data-action="add-mode"][data-value="${value}"]`).focus();
      break;
    case 'exercise': openExercise(day().items.find(item => item.id === value)); break;
    case 'note': openNote(profile().notes.find(note => note.id === value)); break;
    case 'detail-tab': detail.tab = value; detail.editing = undefined; renderDetail(); break;
    case 'play-technique': playTechnique(button, Number(value)); break;
    case 'edit-technique': detail.editing = value; renderDetail(); dialog.querySelector('textarea')?.focus(); break;
    case 'target': detail.target = !detail.target; renderDetail(); dialog.querySelector('[name="target"]')?.focus(); break;
    case 'working': await makeWorking(button); break;
    case 'close': dialog.close(); break;
    case 'logout':
      try { await api('logout', 'POST'); showGuest(); }
      catch { message('Не удалось выйти. Проверь подключение.'); }
      break;
  }
});

document.addEventListener('input', event => {
  if (event.target.id === 'note-text') dialog.querySelector('.dialog-body .success')?.remove();
  if (event.target.id === 'coach-question') detail.coach.draft = event.target.value;
  if (event.target.id !== 'exercise-query' || requestInProgress) return;
  const catalog = programExercises(event.target.value);
  const select = dialog.querySelector('#exercise-choice');
  select.innerHTML = addExerciseOptions(catalog, select.value);
  select.form.querySelector('button[type="submit"]').disabled = catalog.length === 0;
});

document.addEventListener('toggle', event => {
  if (event.target.id === 'visit-history' && data && event.target.isConnected) {
    remember('visit-history', event.target.open ? '1' : '0');
  }
  const group = event.target.dataset?.workoutGroup;
  if (group && data && event.target.isConnected) remember(`full-body-group:${group}`, event.target.open ? '1' : '0');
}, true);

document.addEventListener('change', event => {
  if (requestInProgress) return;
  if (event.target.id === 'builder-group' || event.target.id === 'builder-exercise') {
    const { id, value } = event.target;
    if (id === 'builder-group') detail.builder.group = value;
    else detail.builder.exerciseId = value;
    renderDetail();
    document.getElementById(id).focus();
  }
  if (event.target.name === 'journal' && detail?.coach) detail.coach.profileId = event.target.checked ? profile().id : null;
  if (event.target.id === 'edit-workout-group') {
    detail.workoutEditor.index = Number(event.target.value);
    renderDetail();
    dialog.querySelector('#edit-workout-group').focus();
  }
  if (event.target.id === 'profile') {
    activeProfile = event.target.value;
    remember('profile', activeProfile);
    selectDefaults();
    render();
    window.scrollTo(0, 0);
  }
  if (event.target.id === 'variant') {
    detail.picked = event.target.value;
    if (!detail.item.variantId) remember(`variant:${detail.item.id}`, detail.picked);
    detail.editing = undefined;
    detail.target = false;
    renderDetail();
  }
  const progressKeys = {
    'progress-exercise': () => `progress-exercise:${profile().id}`,
    'progress-variant': () => `progress-variant:${event.target.dataset.exercise}`,
    'progress-reps': () => `progress-reps:${event.target.dataset.variant}`
  };
  if (Object.hasOwn(progressKeys, event.target.id)) {
    remember(progressKeys[event.target.id](), event.target.value);
    render();
    document.getElementById(event.target.id)?.focus({ preventScroll: true });
  }
});

dialog.addEventListener('cancel', event => { if (requestInProgress) event.preventDefault(); });
dialog.addEventListener('close', () => {
  if (!dialog.open) {
    detail = undefined;
    refresh();
  }
});

async function refresh() {
  if (!data || refreshing || document.hidden || requestInProgress || dialog.open) return;
  refreshing = true;
  const generation = stateGeneration;
  try {
    const next = await api('state');
    if (generation !== stateGeneration || dialog.open || !data) return;
    const accountChanged = next.account.profileId !== data.account.profileId;
    const changed = ['sets', 'variants', 'notes', 'profiles', 'irishka'].some(key => JSON.stringify(next[key]) !== JSON.stringify(data[key]));
    if (accountChanged || changed) {
      data = next;
      if (accountChanged) {
        coachSession = undefined;
        activeProfile = readPreference('profile') ?? data.account.profileId;
        selectDefaults();
      }
      render();
    }
  } catch (error) {
    if (error.status === 401 && generation === stateGeneration) showGuest();
  } finally {
    refreshing = false;
  }
}

document.addEventListener('visibilitychange', refresh);
window.addEventListener('online', refresh);
bottomNavigation.addEventListener('change', () => {
  const menu = app.querySelector('.nav');
  if (!menu) return;
  const focused = menu.contains(document.activeElement) ? document.activeElement.dataset.value : undefined;
  menu.outerHTML = nav();
  if (focused) app.querySelector(`.nav [data-value="${focused}"]`)?.focus({ preventScroll: true });
});
setInterval(refresh, 12_000);
start();
