/**
 * Чистые расчёты баланса: урон, броня, цены, волны и характеристики врагов.
 * Используется движком, магазином и тестами, чтобы цифры на карточках всегда совпадали с игрой.
 */

import {
  ARMORS,
  DIFFICULTIES,
  ENEMY_TYPES,
  PLAYER,
  UPGRADES,
  WEAPONS,
} from './config.mjs';

export function getDifficulty(difficultyId = 'normal') {
  return DIFFICULTIES[difficultyId] || DIFFICULTIES.normal;
}

function levelOf(upgrades, key) {
  const value = Number(upgrades?.[key]);
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

/** Эффективные характеристики конкретного оружия с учётом уровней прокачки. */
export function getWeaponStats(weaponId, upgrades = {}) {
  const base = WEAPONS[weaponId];
  if (!base) throw new Error(`Неизвестное оружие: ${weaponId}`);

  const damageLevel = levelOf(upgrades, 'damage');
  const fireRateLevel = levelOf(upgrades, 'fireRate');
  const reloadLevel = levelOf(upgrades, 'reload');

  const damage = Math.round(base.damage * (1 + 0.18 * damageLevel));
  const interval = base.interval / (1 + 0.12 * fireRateLevel);
  const reloadTime = base.reloadTime / (1 + 0.15 * reloadLevel);
  const cycleSeconds = base.clipSize * interval + reloadTime;
  const cycleDps = (damage * base.pellets * base.clipSize) / cycleSeconds;

  return {
    ...base,
    damage,
    interval,
    reloadTime,
    damagePerVolley: damage * base.pellets,
    shotsPerSecond: 1 / interval,
    cycleDps: Math.round(cycleDps),
  };
}

export function getMaxHealth(healthLevel = 0) {
  return PLAYER.baseMaxHealth + 20 * Math.max(0, Math.floor(Number(healthLevel) || 0));
}

export function getArmorMaxDurability(armorId, armorLevel = 0) {
  const armor = ARMORS[armorId];
  if (!armor || armorId === 'none') return 0;
  return Math.round(armor.protection * (1 + 0.2 * Math.max(0, Math.floor(Number(armorLevel) || 0))));
}

/** Итоговая скорость бега: модификатор брони применяется ровно один раз. */
export function getMoveSpeed(upgrades = {}, armorId = 'none') {
  const speedLevel = levelOf(upgrades, 'speed');
  const armor = ARMORS[armorId] || ARMORS.none;
  return PLAYER.baseSpeed * (1 + 0.06 * speedLevel) * armor.speedModifier;
}

export function getUpgradeCost(upgradeId, currentLevel) {
  const def = UPGRADES[upgradeId];
  const level = Math.floor(Number(currentLevel));
  if (!def || !Number.isFinite(level) || level < 0 || level >= def.maxLevel) return null;
  const factor = 1 + 0.45 * level + 0.1 * level * level;
  return Math.round((def.baseCost * factor) / 5) * 5;
}

export function getUpgradePreview(upgradeId, currentLevel) {
  const level = Math.max(0, Math.floor(Number(currentLevel) || 0));
  const next = level + 1;
  switch (upgradeId) {
    case 'damage':
      return `Бонус к урону: +${level * 18}% → +${next * 18}%`;
    case 'fireRate':
      return `Темп стрельбы: +${level * 12}% → +${next * 12}%`;
    case 'reload':
      return `Скорость перезарядки: +${level * 15}% → +${next * 15}%`;
    case 'health':
      return `Макс. HP: ${getMaxHealth(level)} → ${getMaxHealth(next)}`;
    case 'armor':
      return `Прочность брони: +${level * 20}% → +${next * 20}%`;
    case 'speed':
      return `Скорость бега: +${level * 6}% → +${next * 6}%`;
    default:
      return '';
  }
}

/** Котировка ремонта пропорциональна недостающей прочности. */
export function getRepairQuote(armorId, currentDurability, armorLevel = 0) {
  const armor = ARMORS[armorId];
  if (!armor || armorId === 'none') return { max: 0, current: 0, missing: 0, cost: 0 };
  const max = getArmorMaxDurability(armorId, armorLevel);
  const current = Math.max(0, Math.min(max, Math.round(Number(currentDurability) || 0)));
  const missing = Math.max(0, max - current);
  const fullCost = armor.repairBaseCost * (1 + 0.2 * Math.max(0, Math.floor(Number(armorLevel) || 0)));
  const cost = missing === 0 ? 0 : Math.max(1, Math.ceil((fullCost * missing) / max));
  return { max, current, missing, cost };
}

/**
 * Броня поглощает урон первой; остаток уходит в здоровье, HP никогда не уходит ниже 0.
 */
export function absorbDamage(damage, health, armorDurability = 0) {
  const incoming = Math.max(0, Number(damage) || 0);
  const hpBefore = Math.max(0, Number(health) || 0);
  const armorBefore = Math.max(0, Number(armorDurability) || 0);
  const absorbed = Math.min(armorBefore, incoming);
  const healthDamage = Math.min(hpBefore, incoming - absorbed);

  return {
    armor: Math.max(0, armorBefore - absorbed),
    health: Math.max(0, hpBefore - healthDamage),
    absorbed,
    healthDamage,
  };
}

export function getComboMultiplier(comboCount) {
  const count = Math.max(0, Math.floor(Number(comboCount) || 0));
  if (count < 4) return 1;
  return Math.min(4, 1 + Math.floor(count / 4) * 0.5);
}

/** Параметры волны с уже учтёнными множителями выбранной сложности. */
export function getWaveSpec(waveNumber, difficultyId = 'normal') {
  const wave = Math.max(1, Math.floor(Number(waveNumber) || 1));
  const diff = getDifficulty(difficultyId);
  const w = wave - 1;
  const isBossWave = wave % 5 === 0;
  const regularCount = isBossWave
    ? Math.max(10, Math.round((8 + wave * 2) * 0.78))
    : 8 + wave * 2;

  return {
    number: wave,
    isBossWave,
    regularCount,
    bossCount: isBossWave ? 1 : 0,
    totalCount: regularCount + (isBossWave ? 1 : 0),
    hpMultiplier: (1 + 0.11 * w + 0.008 * w * w) * diff.enemyHp,
    speedMultiplier: Math.min(1.3, 1 + w * 0.012) * diff.enemySpeed,
    damageMultiplier: (1 + Math.min(1.1, w * 0.055)) * diff.enemyDamage,
    spawnInterval: Math.max(0.2, (0.5 - w * 0.02) * diff.spawnInterval),
    activeCap: Math.min(34, 8 + wave * 2),
    coinRewardMultiplier: diff.coinReward,
    scoreMultiplier: diff.scoreMultiplier,
    clearBonus: Math.round((12 + wave * 4) * diff.coinReward),
  };
}

/** Веса типов обычных врагов: 1-я волна учит на базовых мемах, дальше новые роли появляются плавно. */
export function getEnemyWeights(waveNumber) {
  const wave = Math.max(1, Math.floor(Number(waveNumber) || 1));
  if (wave === 1) return { grunt: 1 };
  if (wave === 2) return { grunt: 0.72, runner: 0.28 };
  if (wave === 3) return { grunt: 0.54, runner: 0.26, shooter: 0.2 };
  if (wave === 4) return { grunt: 0.44, runner: 0.25, shooter: 0.18, tank: 0.13 };

  return {
    grunt: Math.max(0.23, 0.44 - (wave - 4) * 0.015),
    runner: 0.25,
    shooter: Math.min(0.28, 0.19 + (wave - 4) * 0.008),
    tank: Math.min(0.24, 0.12 + (wave - 4) * 0.009),
  };
}

export function pickEnemyKind(waveNumber, random = Math.random) {
  const weights = getEnemyWeights(waveNumber);
  const entries = Object.entries(weights).filter(([, weight]) => weight > 0);
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = Math.max(0, Math.min(0.999999, Number(random()) || 0)) * total;
  for (const [kind, weight] of entries) {
    roll -= weight;
    if (roll <= 0) return kind;
  }
  return entries[entries.length - 1][0];
}

/** Очередь спавна волны: босс выходит после ~35% эскорта, а не из ниоткуда в последнюю секунду. */
export function buildWaveQueue(waveNumber, difficultyId = 'normal', random = Math.random) {
  const spec = getWaveSpec(waveNumber, difficultyId);
  const regular = [];
  for (let i = 0; i < spec.regularCount; i += 1) {
    regular.push(pickEnemyKind(waveNumber, random));
  }
  for (let i = regular.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.max(0, Math.min(0.999999, random())) * (i + 1));
    [regular[i], regular[j]] = [regular[j], regular[i]];
  }
  for (let b = 0; b < spec.bossCount; b += 1) {
    const fraction = (b + 1) / (spec.bossCount + 2);
    const index = Math.max(0, Math.min(regular.length, Math.floor(regular.length * fraction)));
    regular.splice(index, 0, 'boss');
  }
  return regular;
}


export function getBossFanAngles(waveNumber, aimAngle) {
  const count = waveNumber >= 10 ? 7 : 5;
  const arc = 0.92;
  return Array.from({ length: count }, (_, i) => aimAngle + (i / (count - 1) - 0.5) * arc);
}

export function getBossRingAngles(waveNumber, offset = 0) {
  const count = Math.min(16, 12 + Math.floor(waveNumber / 10) * 2);
  return Array.from({ length: count }, (_, i) => offset + (i / count) * Math.PI * 2);
}

/** Характеристики конкретного врага на старте волны (не меняются задним числом). */
export function getEnemyStats(kind, waveNumber, difficultyId = 'normal') {
  const base = ENEMY_TYPES[kind] || ENEMY_TYPES.grunt;
  const spec = getWaveSpec(waveNumber, difficultyId);
  const w = Math.max(1, waveNumber) - 1;
  const bulletSpeedScale = Math.min(1.28, 1 + w * 0.009) * getDifficulty(difficultyId).enemySpeed;

  return {
    ...base,
    maxHealth: Math.max(1, Math.round(base.baseHp * spec.hpMultiplier)),
    speed: Math.round(base.baseSpeed * spec.speedMultiplier * 10) / 10,
    damage: Math.max(1, Math.round(base.damage * spec.damageMultiplier)),
    projectileDamage: base.projectileDamage
      ? Math.max(1, Math.round(base.projectileDamage * spec.damageMultiplier))
      : 0,
    projectileSpeed: base.projectileSpeed ? base.projectileSpeed * bulletSpeedScale : 0,
    shootCooldown: base.shootCooldown
      ? kind === 'boss'
        ? Math.max(2.4, base.shootCooldown - w * 0.035)
        : base.shootCooldown
      : 0,
    windupTime: base.windupTime || 0,
    coins: Math.max(1, Math.round(base.coins * spec.coinRewardMultiplier)),
    scoreValue: Math.round(
      base.score * spec.scoreMultiplier * (base.id === 'boss' ? 1 + w * 0.035 : 1),
    ),
  };
}
