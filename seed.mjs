import { readFileSync } from 'node:fs';
import { irishkaTechnique, saturdayMobility, saturdayShoulderWarmup } from './technique.mjs';

const notes = ['TrainingApp_1.txt', 'Training_app2.txt'].map(file =>
  readFileSync(new URL(file, import.meta.url), 'utf8')
);
const lines = notes.map(note => note.split(/\r?\n/));
const source = (profile, from, to = from) => lines[profile].slice(from - 1, to).join('\n');
const first = line => source(0, line).trim();
const days = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];
export const exercises = {};

function add(profile, key, title, text, versions = []) {
  const id = `${profile ? 'irishka' : 'me'}-${key}`;
  const variants = versions.length ? versions : [{ name: title, working: null, target: null }];
  const indexed = variants.map((variant, index) => ({ ...variant, id: `${id}-${index + 1}` }));
  exercises[id] = { id, title, text, variants: indexed };
  return id;
}

// Line ranges index the original, versioned notes. The complete text is also available in the app.
const splitDays = [
  [0, 'Грудь + трицепс', [
    [9, 13, [10, 11, 12, 13]], [15, 21, [17, 19, [20, 21]], 'Жим штанги лёжа'], [23, 24, [23, 24], 'Жим в смите'],
    [26, 29, [27, 28, 29]], [31, 33, [33], 'Сведение рук в тренажёре («бабочка»)'],
    [35, 38, [38], 'Сведение рук в кроссовере'], [40, 41, [41]], [43, 44, [44]],
    [46, 47, [47]], [49, 50, [50], 'Разгибание с гантелью из-за головы'], [52, 53, [53]],
    [55, 56, [56], 'Жим штанги лёжа узким хватом'], [58, 63, [59, 60, 61, [62, 63]], 'Разгибание рук на верхнем блоке']
  ]],
  [2, 'Спина + бицепс + предплечья', [
    [67, 68, [68]], [70, 74, [71, [72, 73], 74], 'Тяга верхнего блока к груди'],
    [76, 78, [77, 78]], [80, 81, [81], 'Рычажная тяга одной рукой'], [83, 84, [84]],
    [86, 87, [87], 'Тяга гантели одной рукой с опорой на скамью'], [89, 90, [90]], [92, 92], [94, 96, [95, 96]],
    [98, 102, [[100, 100, 'С бинтами'], 102]], [104, 105, [105], 'Сгибание рук в тренажёре Скотта'],
    [107, 111, [110, 111]], [113, 116, [114, 115, 116]], [118, 121, [119, 120, 121]],
    [123, 125, [124, 125]], [127, 129, [129], 'Сгибания с гантелями по схеме 21'], [131, 131],
    [135, 137, [137]], [139, 141, [141]], [143, 144]
  ]],
  [4, 'Ноги + плечи + пресс', [
    [148, 151, [[149, 149, 'В смите на квадры'], [150, 150, 'В смите на ягодицы'], 151]],
    [153, 154, [154], 'Жим ногами в тренажёре'], [156, 159, [157, 158, 159], 'Гакк-приседания'],
    [161, 164, [163, 164]], [166, 167], [169, 170, [170], 'Сведение ног в тренажёре'],
    [172, 173, [173], 'Разведение ног в тренажёре'],
    [175, 176, [176]], [178, 180, [179, 180]], [182, 186, [184, 185, 186]], [188, 189, [189]],
    [191, 196, [194, 195, 196]], [198, 202, [200, 201, 202]], [204, 204], [206, 209, [207, 208, 209]],
    [211, 211], [215, 217, [217]], [219, 220, [220]], [222, 224, [223], 'Подъём гантелей в стороны'],
    [226, 229, [227, 228, 229]], [231, 232, [232], 'Обратная бабочка'], [234, 234, [], 'плечи задняя дельта с гантелями'],
    [236, 237, [237], 'изолирующий жим плечами под 90° (передняя дельта)'], [239, 241, [241]],
    [245, 246], [248, 250, [250]], [252, 254, [254]], [256, 256], [258, 259], [261, 262, [], undefined, false],
    [264, 266, [266]], [268, 269]
  ]],
  [5, 'Кардио', [[272, 273, [], 'Кардио или растяжка', false], [275, 276, [], 'Бег', false]]]
];

function variantFrom(lineRange, title) {
  const [from, to = from, label] = Array.isArray(lineRange) ? lineRange : [lineRange];
  const raw = source(0, from, to);
  const normalized = raw.trim().replace(/\s+/g, ' ');
  const match = normalized.match(/(?:^|:\s*)(\d+(?:[,.]\d+)?)\s*кг(?:\s*\+\s*(\d+(?:[,.]\d+)?)\s*кг)?(?:$|\s+-\s+)/i);
  const amount = value => value === undefined ? null : Number(value.replace(',', '.'));
  const name = label ?? ((match?.index === 0 || from === 179) ? title : normalized.replace(/:\s*$/, '').split(': ')[0]);
  return { name, working: amount(match?.[1]), target: amount(match?.[2]) };
}

const makeDay = (key, index, title, items, text = '') => ({
  id: `${key}-${index}`, index, name: days[index], title, items, text
});
const splitGroups = {
  9: 'Грудь', 46: 'Трицепс',
  67: 'Спина', 104: 'Бицепс', 135: 'Предплечья',
  148: 'Ноги', 215: 'Плечи', 245: 'Пресс', 268: 'Шея', 272: 'Кардио'
};
const split = splitDays.map(([index, title, rows]) => {
  const items = rows.map(([from, to, variants = [], label, loggable = true]) => {
    const title = label ?? first(from).split(' (')[0];
    const id = add(0, `split-${from}`, title, source(0, from, to), variants.map(row => variantFrom(row, title)));
    exercises[id].loggable = loggable;
    return { id, links: [], loggable, group: splitGroups[from] };
  });
  if (index === 5) {
    const groups = [
      ['Поясница и тазобедренные', 'mobility', saturdayMobility],
      ['Разминка плеч', 'shoulder-warmup', saturdayShoulderWarmup]
    ];
    for (const [group, prefix, entries] of groups) {
      for (const [position, [key, title, text]] of entries.entries()) {
        const id = add(0, `${prefix}-${key}`, title, text);
        exercises[id].loggable = false;
        items.push({ id, links: [], loggable: false, group: position === 0 ? group : undefined });
      }
    }
  }
  return makeDay('split', index, title, items);
});

// Keep the former Full body cards available to records made from the individual days.
const equivalents = {
  288: [9], 289: [70], 290: [49], 291: [113], 292: [153], 293: [219, 222],
  296: [31], 297: [76], 298: [58], 299: [107, 118], 300: [135, 139], 301: [175, 178], 302: [215, 236],
  305: [26, 15], 306: [86], 307: [52, 58], 308: [123, 104], 309: [148], 310: [239, 182, 98],
  311: [245, 248, 252, 256, 258, 261, 264]
};
const fullExerciseTitles = {
  289: exercises['me-split-70'].title,
  292: exercises['me-split-153'].title
};
const itemTitle = raw => raw.trim().replace(/^\d+\.\s*/, '');
export const formerFullBodyDays = [[0, 288, 293], [2, 296, 302], [4, 305, 311]].map(([index, from, to]) => {
  const items = [];
  for (let line = from; line <= to; line++) {
    const text = source(0, line);
    const links = (equivalents[line] ?? []).map(start => `me-split-${start}`);
    const title = fullExerciseTitles[line] ?? itemTitle(text);
    items.push({ id: add(0, `full-${line}`, title, text), links, loggable: true });
  }
  return makeDay('full-me', index, 'Full body', items);
});

const optionalGroups = ['Пресс', 'Икры', 'Трапеция', 'Предплечья', 'Шея'];
const fullBodyGroups = ['Грудь', 'Спина', 'Трицепс', 'Бицепс', 'Ноги', 'Плечи', ...optionalGroups];
const exercisesByGroup = new Map(fullBodyGroups.map(group => [group, []]));
const separateGroups = { 'me-split-98': 'Трапеция', 'me-split-182': 'Икры' };
for (const day of split) {
  let group;
  for (const item of day.items) {
    group = item.group ?? group;
    // The original just says «гравитрон», which can be used for pull-ups or dips.
    if (item.id === 'me-split-211') continue;
    exercisesByGroup.get(separateGroups[item.id] ?? group)?.push(item);
  }
}
export const fullBodyWorkout = {
  id: 'full-me-main', name: 'Full body', title: 'Full body', groups: fullBodyGroups, optionalGroups,
  items: [...exercisesByGroup].flatMap(([group, items]) => items.map((item, index) => ({
    ...item, group: index === 0 ? group : undefined
  })))
};

const irishkaOptions = {
  13: ['В тренажёре', 'Со штангой'],
  14: ['На верх груди', 'На середину груди'],
  15: ['Вертикальная тяга', 'гравитрон'],
  18: ['С канатом', 'С гантелью'],
  20: ['Румынская тяга'],
  28: ['Приседания в Смите', 'Жим ногами']
};
const previouslyUnspecifiedIrishkaVariants = new Set([13, 14]);
const irishkaTitles = {
  16: 'Гоблет-присед',
  18: 'Разгибания на трицепс — канат или гантель',
  24: 'Обратная бабочка',
  25: 'Сгибание рук с гантелями (бицепс)',
  28: 'Приседания в Смите / жим ногами',
  29: 'Болгарские приседания',
  31: 'Сгибание ног в тренажере (заднее бедро)'
};
const irishka = [[0, 13, 18], [2, 20, 25, 26], [4, 28, 33]].map(([index, from, to, extra]) => {
  const items = [];
  for (let line = from; line <= to; line++) {
    const text = source(1, line);
    const variants = (irishkaOptions[line] ?? []).map(name => ({ name, working: null, target: null }));
    if (previouslyUnspecifiedIrishkaVariants.has(line)) {
      variants.unshift({ name: 'Без указания варианта', working: null, target: null, archived: true });
    }
    const links = line === 30 ? ['irishka-full-13', 'irishka-full-20'] : [];
    const id = add(1, `full-${line}`, irishkaTitles[line] ?? itemTitle(text), text, variants);
    for (const variant of exercises[id].variants) {
      const guides = irishkaTechnique[variant.id];
      if (guides) variant.guides = guides;
    }
    items.push({ id, links, linkOnly: line === 30, loggable: true });
  }
  return makeDay('full-irishka', index, 'Full body', items, extra ? source(1, extra) : '');
});

export const irishkaMuscleGroups = Object.fromEntries([
  ['Ягодицы', [13, 17, 20, 29, 32]],
  ['Ноги', [16, 20, 28, 29, 31]],
  ['Грудь', [14]],
  ['Спина', [15, 21, 22]],
  ['Плечи', [23, 24]],
  ['Бицепс', [25]],
  ['Трицепс', [18]],
  ['Пресс', [33]]
].map(([group, ids]) => [group, ids.map(id => `irishka-full-${id}`)]));

export const profiles = [
  {
    id: 'me', name: 'Мой профиль', initial: 'Я', defaultReps: 10,
    programs: [
      { id: 'split', name: 'Сплит', text: '', days: split },
      { id: 'full-me', name: 'Full body', singleWorkout: true, days: [fullBodyWorkout] }
    ],
    notes: [
      { id: 'general', title: 'Общее', text: source(0, 315, 338) },
      { id: 'nutrition', title: 'Питание', text: source(0, 340, 344) }
    ],
    source: notes[0]
  },
  {
    id: 'irishka', name: 'Иришка', initial: 'И', defaultReps: 12,
    programs: [{ id: 'full-irishka', name: 'Full body', text: '', days: irishka }],
    notes: [
      { id: 'general', title: 'Общее', text: source(1, 5, 8) },
      { id: 'nutrition', title: 'БЖУ 🍎', text: source(1, 35, 39) }
    ],
    source: notes[1]
  }
];
