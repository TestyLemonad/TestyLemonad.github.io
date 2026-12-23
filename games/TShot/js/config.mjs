/**
 * Все балансные числа и настройки TShot в одном месте.
 * Файл не обращается к DOM — его можно импортировать и из Node.js тестов.
 */

export const WORLD_SIZE = 2400;
export const FIXED_DT = 1 / 60;
export const MAX_FRAME_DT = 0.1;
export const MAX_CATCH_UP_STEPS = 6;

export const INITIAL_BREAK_TIME = 4;
export const WAVE_BREAK_TIME = 7;

export const PLAYER = {
  radius: 17,
  baseMaxHealth: 100,
  baseSpeed: 265,
  autoAimRange: 680,
  autoFireRange: 390,
  manualAimRange: 960,
  magnetRadius: 145,
  invulnerableTime: 0.55,
  regenDelay: 5.5,
  regenPerSecond: 4,
  initialMedkits: 3,
  maxMedkitsOnMap: 4,
  supplyInterval: 24,
  medkitHeal: 32,
  comboTimeout: 3.8,
  maxParticles: 420,
  maxEffects: 90,
  maxBullets: 360,
  maxEnemyBullets: 260,
};

export const WAVE_RULES = {
  spawnRingDistance: 540,
  spawnRingSpread: 0.2,
  spawnMinDistance: 340,
  bossSpawnRing: 620,
  bossSpawnMinDistance: 400,
  spawnPortalTime: 0.8,
  bossPortalTime: 1.15,
};

export const DIFFICULTIES = {
  easy: {
    id: 'easy',
    name: 'Легко',
    short: 'Мягче враги',
    description: 'Меньше урона и здоровья у врагов, чуть больше монет.',
    enemyHp: 0.82,
    enemyDamage: 0.8,
    enemySpeed: 0.92,
    spawnInterval: 1.1,
    coinReward: 1.1,
    scoreMultiplier: 0.85,
  },
  normal: {
    id: 'normal',
    name: 'Нормально',
    short: 'Базовый баланс',
    description: 'Сбалансированное давление волн, экономики и аптечек.',
    enemyHp: 1,
    enemyDamage: 1,
    enemySpeed: 1,
    spawnInterval: 1,
    coinReward: 1,
    scoreMultiplier: 1,
  },
  hard: {
    id: 'hard',
    name: 'Хардкор',
    short: 'Плотнее натиск',
    description: 'Быстрее спавн, злее урон, выше множитель очков.',
    enemyHp: 1.35,
    enemyDamage: 1.3,
    enemySpeed: 1.13,
    spawnInterval: 0.82,
    coinReward: 1.2,
    scoreMultiplier: 1.4,
  },
};

export const DIFFICULTY_ORDER = ['easy', 'normal', 'hard'];

/**
 * Скины игрока. У каждого скина — свой стартовый набор и своё оружие:
 * оружие другого скина не показывается и не экипируется, пока не надет его скин.
 * `unlock: 'promo'` — скин открывается только кодом и не рекламируется в интерфейсе.
 */
export const SKINS = {
  default: {
    id: 'default',
    name: 'Оператор',
    shortName: 'Оператор',
    description: 'Базовый боец арены. Надёжный автомат и тяжёлое вооружение.',
    starterWeapon: 'ak47',
    accent: '#4cd47e',
    unlock: 'free',
  },
  creeper: {
    id: 'creeper',
    name: 'Крипер',
    shortName: 'Крипер',
    description: 'Зелёный шипящий боец: пробивающий арбалет и оружие из слизней и взрывчатки.',
    starterWeapon: 'crossbow',
    accent: '#6dff8a',
    unlock: 'promo',
  },
};

export const SKIN_ORDER = ['default', 'creeper'];

export function getSkin(skinId = 'default') {
  return SKINS[skinId] || SKINS.default;
}

export function starterWeaponForSkin(skinId = 'default') {
  return getSkin(skinId).starterWeapon;
}

/**
 * type — визуальный/физический тип снаряда:
 * bullet (обычный), rocket (взрыв при любом столкновении), bolt (пробивающий).
 * spread — максимальное отклонение в радианах в любую сторону от прицела.
 * pierce — сколько дополнительных целей может пройти снаряд.
 */
export const WEAPONS = {
  ak47: {
    id: 'ak47',
    name: 'АК-47',
    shortName: 'АК',
    tag: 'Штурмовая винтовка',
    tagline: 'Точная и универсальная',
    description: 'Сбалансированная стрельба по одиночным целям и очередями.',
    cost: 0,
    skin: 'default',
    type: 'bullet',
    damage: 21,
    pellets: 1,
    spread: 0.038,
    interval: 0.165,
    clipSize: 30,
    reloadTime: 1.55,
    projectileSpeed: 1020,
    range: 1020,
    bulletRadius: 4.2,
    muzzleOffset: 29,
    color: '#ffd34e',
    knockback: 210,
    pierce: 0,
    explosionRadius: 0,
    innerRadius: 0,
    falloffStart: 1,
    minDamageMultiplier: 1,
    moveMultiplier: 1,
  },
  shotgun: {
    id: 'shotgun',
    name: 'Дробовик',
    shortName: 'Дроб.',
    tag: 'Ближний бой',
    tagline: '8 дробин веером',
    description: 'Огромный урон в упор и по толпе. Пули слабеют с расстоянием.',
    cost: 50,
    skin: 'default',
    type: 'bullet',
    damage: 14,
    pellets: 8,
    spread: 0.27,
    interval: 0.78,
    clipSize: 6,
    reloadTime: 2.0,
    projectileSpeed: 900,
    range: 510,
    bulletRadius: 4.2,
    muzzleOffset: 31,
    color: '#ff9f43',
    knockback: 140,
    pierce: 0,
    explosionRadius: 0,
    innerRadius: 0,
    falloffStart: 0.38,
    minDamageMultiplier: 0.48,
    moveMultiplier: 1,
  },
  rpg: {
    id: 'rpg',
    name: 'РПГ',
    shortName: 'РПГ',
    tag: 'Взрывной урон',
    tagline: 'Сплеш по группам',
    description: 'Ракета взрывается о врага или препятствие. Стены защищают от ударной волны.',
    cost: 105,
    skin: 'default',
    type: 'rocket',
    damage: 100,
    pellets: 1,
    spread: 0.012,
    interval: 0.45,
    clipSize: 1,
    reloadTime: 1.7,
    projectileSpeed: 720,
    range: 1180,
    bulletRadius: 7,
    muzzleOffset: 34,
    color: '#ff6b35',
    knockback: 620,
    pierce: 0,
    explosionRadius: 132,
    innerRadius: 48,
    falloffStart: 1,
    minDamageMultiplier: 0.38,
    moveMultiplier: 0.94,
  },
  minigun: {
    id: 'minigun',
    name: 'Миниган',
    shortName: 'Мини',
    tag: 'Подавление',
    tagline: 'Плотный огонь',
    description: 'Очень высокий темп огня и большая обойма, но шире разброс и ниже подвижность при стрельбе.',
    cost: 165,
    skin: 'default',
    type: 'bullet',
    damage: 12,
    pellets: 1,
    spread: 0.08,
    interval: 0.07,
    clipSize: 100,
    reloadTime: 2.75,
    projectileSpeed: 1140,
    range: 1020,
    bulletRadius: 3.8,
    muzzleOffset: 31,
    color: '#78f5b5',
    knockback: 75,
    pierce: 0,
    explosionRadius: 0,
    innerRadius: 0,
    falloffStart: 1,
    minDamageMultiplier: 1,
    moveMultiplier: 0.85,
  },
  crossbow: {
    id: 'crossbow',
    name: 'Арбалет крипера',
    shortName: 'Арбалет',
    tag: 'Пробивающий',
    tagline: 'Пробивает 3 цели',
    description: 'Быстрые стрелы пробивают до трёх врагов насквозь.',
    cost: null,
    skin: 'creeper',
    type: 'bolt',
    damage: 52,
    pellets: 1,
    spread: 0.006,
    interval: 0.38,
    clipSize: 12,
    reloadTime: 1.55,
    projectileSpeed: 1380,
    range: 1350,
    bulletRadius: 4.5,
    muzzleOffset: 31,
    color: '#6dff8a',
    knockback: 240,
    pierce: 2,
    explosionRadius: 0,
    innerRadius: 0,
    falloffStart: 1,
    minDamageMultiplier: 1,
    moveMultiplier: 1.05,
  },
  slimegun: {
    id: 'slimegun',
    name: 'Слизневой пулемёт',
    shortName: 'Слизень',
    tag: 'Слизневая',
    tagline: 'Плотный слизневой огонь',
    description: 'Очень быстрый слизневой огонь: толпа тает, но разброс широк, а бег при стрельбе медленнее.',
    cost: 85,
    skin: 'creeper',
    type: 'bullet',
    damage: 13,
    pellets: 1,
    spread: 0.09,
    interval: 0.09,
    clipSize: 40,
    reloadTime: 2.2,
    projectileSpeed: 1050,
    range: 980,
    bulletRadius: 4,
    muzzleOffset: 31,
    color: '#7cfc9a',
    knockback: 90,
    pierce: 0,
    explosionRadius: 0,
    innerRadius: 0,
    falloffStart: 1,
    minDamageMultiplier: 1,
    moveMultiplier: 0.88,
  },
  creeperBomb: {
    id: 'creeperBomb',
    name: 'Крипер-бомба',
    shortName: 'Бомба',
    tag: 'Взрывная',
    tagline: 'Шипящий залп',
    description: 'Медленные бомбы шипят и взрываются большой волной — толпы летят в стороны.',
    cost: 145,
    skin: 'creeper',
    type: 'rocket',
    damage: 85,
    pellets: 1,
    spread: 0.012,
    interval: 0.6,
    clipSize: 2,
    reloadTime: 2.1,
    projectileSpeed: 680,
    range: 1150,
    bulletRadius: 7,
    muzzleOffset: 34,
    color: '#ffb347',
    knockback: 700,
    pierce: 0,
    explosionRadius: 150,
    innerRadius: 55,
    falloffStart: 1,
    minDamageMultiplier: 0.38,
    moveMultiplier: 0.94,
  },
};

export const WEAPON_ORDER = ['ak47', 'shotgun', 'rpg', 'minigun', 'crossbow', 'slimegun', 'creeperBomb'];

/** Оружие только надетого скина, в порядке слотов. Чужое оружие не показывается. */
export function weaponsForSkin(skinId = 'default') {
  const skin = getSkin(skinId).id;
  return WEAPON_ORDER.filter((id) => WEAPONS[id].skin === skin);
}

export const ARMORS = {
  none: {
    id: 'none',
    name: 'Без брони',
    protection: 0,
    speedModifier: 1,
    cost: 0,
    repairBaseCost: 0,
    perk: 'Нет штрафа к скорости',
    color: '#94a3b8',
  },
  light_armor: {
    id: 'light_armor',
    name: 'Лёгкая броня',
    protection: 40,
    speedModifier: 1.08,
    cost: 35,
    repairBaseCost: 10,
    perk: 'Скорость +8%',
    color: '#5cc8ff',
  },
  medium_armor: {
    id: 'medium_armor',
    name: 'Средняя броня',
    protection: 78,
    speedModifier: 1,
    cost: 75,
    repairBaseCost: 16,
    perk: 'Без штрафа к скорости',
    color: '#4f8cff',
  },
  heavy_armor: {
    id: 'heavy_armor',
    name: 'Тяжёлая броня',
    protection: 130,
    speedModifier: 0.88,
    cost: 125,
    repairBaseCost: 25,
    perk: 'Скорость −12%',
    color: '#7c6cff',
  },
};

export const ARMOR_ORDER = ['light_armor', 'medium_armor', 'heavy_armor'];

/**
 * Все уровни начинаются с 0. Бонусы считаются от базовых значений,
 * а не умножаются друг на друга: никакого скачка ×2 за первый уровень.
 */
export const UPGRADES = {
  damage: {
    id: 'damage',
    name: 'Урон',
    accent: '#ff6b6b',
    baseCost: 24,
    maxLevel: 5,
    description: '+18% к базовому урону всех оружий за уровень.',
  },
  fireRate: {
    id: 'fireRate',
    name: 'Скорострельность',
    accent: '#ffd34e',
    baseCost: 26,
    maxLevel: 5,
    description: '+12% к темпу стрельбы всех оружий за уровень.',
  },
  reload: {
    id: 'reload',
    name: 'Перезарядка',
    accent: '#78f5b5',
    baseCost: 20,
    maxLevel: 5,
    description: '+15% к скорости перезарядки за уровень.',
  },
  health: {
    id: 'health',
    name: 'Здоровье',
    accent: '#ff6b81',
    baseCost: 24,
    maxLevel: 5,
    description: '+20 к максимальному здоровью за уровень. Покупка сразу лечит на столько же.',
  },
  armor: {
    id: 'armor',
    name: 'Броня',
    accent: '#5cc8ff',
    baseCost: 22,
    maxLevel: 5,
    description: '+20% к базовой прочности брони за уровень. Бонус уходит и на текущую броню.',
  },
  speed: {
    id: 'speed',
    name: 'Скорость',
    accent: '#c084fc',
    baseCost: 22,
    maxLevel: 5,
    description: '+6% к базовой скорости бега за уровень.',
  },
};

export const UPGRADE_ORDER = ['damage', 'fireRate', 'reload', 'health', 'armor', 'speed'];

export const ENEMY_TYPES = {
  grunt: {
    id: 'grunt',
    name: 'Мем',
    behavior: 'melee',
    radius: 20,
    visualSize: 54,
    baseHp: 38,
    baseSpeed: 124,
    damage: 11,
    attackCooldown: 0.95,
    coins: 2,
    score: 25,
    knockResist: 0,
    weave: 0.08,
  },
  runner: {
    id: 'runner',
    name: 'Бегун',
    behavior: 'melee',
    radius: 16,
    visualSize: 43,
    baseHp: 26,
    baseSpeed: 184,
    damage: 8,
    attackCooldown: 0.85,
    coins: 2,
    score: 32,
    knockResist: 0.12,
    weave: 0.38,
  },
  shooter: {
    id: 'shooter',
    name: 'Стрелок',
    behavior: 'ranged',
    radius: 19,
    visualSize: 52,
    baseHp: 34,
    baseSpeed: 118,
    damage: 8,
    attackCooldown: 1.2,
    projectileDamage: 12,
    projectileSpeed: 490,
    shootCooldown: 1.95,
    windupTime: 0.65,
    preferredRange: 370,
    coins: 3,
    score: 48,
    knockResist: 0.1,
    weave: 0,
  },
  tank: {
    id: 'tank',
    name: 'Танк',
    behavior: 'melee',
    radius: 27,
    visualSize: 72,
    baseHp: 108,
    baseSpeed: 78,
    damage: 21,
    attackCooldown: 1.35,
    coins: 5,
    score: 75,
    knockResist: 0.62,
    weave: 0,
  },
  boss: {
    id: 'boss',
    name: 'Босс мемов',
    behavior: 'boss',
    radius: 34,
    visualSize: 92,
    baseHp: 390,
    baseSpeed: 84,
    damage: 24,
    attackCooldown: 1.15,
    projectileDamage: 15,
    projectileSpeed: 300,
    shootCooldown: 3.6,
    windupTime: 0.9,
    coins: 34,
    score: 520,
    knockResist: 0.92,
    weave: 0,
  },
};

// Подписи врагов — мемы, популярные в русскоязычном сегменте в 2026 году
// (рейтинг «Медиалогии»: «Сикс-севен», «Черемша», «Бурмалда», «Бекрумс»,
// «Можно. А зачем?», «Верните 2016», «Воздухан» и др.).
// Строки короткие: их вписывает fitLabelFontSize в плашку врага.
export const ENEMY_LABELS = {
  grunt: ['ОКАК!', 'ЧЕРЕМША', 'БУРМАЛДА', 'МУСЯ,\nЭТО ТЫ?', 'КОЛОБОК', 'СМЕРТЬ\nВ НИЩЕТЕ', 'ЛУКСМАКСИНГ', 'ОБЕЗЬЯНКА\nПАНЧ', '42,\nБРАТУХА', 'ДИКИЙ\nОГУРЕЦ', 'НЕЙРОСЛОП'],
  runner: ['ФИЛЯЙ\nФИЛЯЙ', 'МОГНУ!', 'ТЫ ШУЕШЬ?', 'ОХАЕШЕЧКИ', 'ЛАРП', 'ДОГОНЯЙ', 'ГАЗ!', 'ГУГУ\nГАГА', 'СТУЛ У\nКРОВАТИ'],
  shooter: ['ВОЗДУХАН', 'ШНЕЙНЕ', 'ПУХОСОС', 'А НИЧЕ\nТОТ ФАКТ', 'СНАЙПЕР', 'ИЗДАЛИ', 'ИМБА!', 'БОБР\nЗА СТОЛОМ'],
  tank: ['КОТОСТЬ', 'НИГИЛИСТ', 'НИШЕВОСТЬ', 'АЭРОГРИЛЬ', 'ПЧЕЛОК\nУВАЖАЮ', 'КАЧОК', 'ДИСЦИПЛИНА', 'БРДЫЩ'],
  boss: ['6-7', 'МОЖНО.\nА ЗАЧЕМ?', 'ВЕРНИТЕ\n2016', 'КОЛБАСЕНКО', 'ТЕЛЕФОН,\nДЕТКА', 'БЕКРУМС', 'КАНЬЕ', 'ЧТО ЖЕ Я\nХОЧУ\nСКАЗАТЬ'],
};

export const PROMO_CODES = ['free', '548', 'промокод', 'minecraft', '3665885242'];
