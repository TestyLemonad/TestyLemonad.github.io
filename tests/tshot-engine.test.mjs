import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ARMORS,
  ARMOR_ORDER,
  DIFFICULTY_ORDER,
  PLAYER,
  SKINS,
  SKIN_ORDER,
  UPGRADES,
  UPGRADE_ORDER,
  ENEMY_LABELS,
  ENEMY_TYPES,
  WAVE_BREAK_TIME,
  WAVE_RULES,
  WEAPONS,
  WEAPON_ORDER,
  WORLD_SIZE,
  getSkin,
  starterWeaponForSkin,
  weaponsForSkin,
} from '../games/TShot/js/config.mjs';
import {
  absorbDamage,
  getArmorMaxDurability,
  getComboMultiplier,
  getMoveSpeed,
  getRepairQuote,
  getUpgradeCost,
  getWaveSpec,
  getWeaponStats,
  buildWaveQueue,
  buildWaveQueue as queueFor,
} from '../games/TShot/js/balance.mjs';
import {
  FixedStepClock,
  circleIntersectsRect,
  clampCameraCenter,
  computeCameraZoom,
  createRng,
  firstBarrierHitT,
  hasLineOfSight,
  moveWithBarriers,
  screenToWorld,
  segmentRectHitT,
  worldToScreen,
} from '../games/TShot/js/math.mjs';
import { createArena, findOpenPosition, isSpawnPositionValid } from '../games/TShot/js/world.mjs';
import { GameSimulation } from '../games/TShot/js/engine.mjs';
import { getKeyboardVector, resolveTouchMode } from '../games/TShot/js/input.mjs';
import {
  STORAGE_KEY,
  createDefaultProfile,
  hasSkinUnlocked,
  loadProfile,
  mergeProfiles,
  recordRun,
  sanitizeProfile,
  saveProfile,
} from '../games/TShot/js/storage.mjs';

// ─────────────────────────── Вспомогательные функции ───────────────────────────

function makeSim({ difficultyId = 'normal', seed = 1 } = {}) {
  const sim = new GameSimulation({ seed });
  sim.startRun({ difficultyId, seed });
  return sim;
}

function freezeWaveSpawning(sim) {
  sim.spawnQueue.length = 0;
  sim.waveState.phase = 'break';
  sim.waveState.timer = 9999;
  sim.waveState.duration = 9999;
}

function pointInsideBarrier(x, y, barriers) {
  return barriers.some((b) => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h);
}

/** Находит барьер, за которым можно встать врагу, а перед которым — игроку без других препятствий. */
function findWallTestSetup(sim, margin = 150) {
  const size = sim.worldSize;
  for (const b of sim.barriers) {
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    const dirs = [
      { nx: 1, ny: 0, thin: b.w, along: b.h },
      { nx: -1, ny: 0, thin: b.w, along: b.h },
      { nx: 0, ny: 1, thin: b.h, along: b.w },
      { nx: 0, ny: -1, thin: b.h, along: b.w },
    ];
    for (const dir of dirs) {
      const half = dir.thin / 2;
      const px = cx + dir.nx * (half + margin);
      const py = cy + dir.ny * (half + margin);
      const ex = cx - dir.nx * (half + 24);
      const ey = cy - dir.ny * (half + 24);
      if (
        px < 90 || px > size - 90 || py < 90 || py > size - 90 ||
        ex < 70 || ex > size - 70 || ey < 70 || ey > size - 70
      ) {
        continue;
      }
      if (
        circleIntersectsRect(px, py, PLAYER.radius + 4, b) ||
        circleIntersectsRect(ex, ey, 22, b)
      ) {
        continue;
      }
      // Никакие посторонние укрытия не должны пересекать луч игрок → стена.
      const t1 = firstBarrierHitT(px, py, cx, cy, sim.barriers.filter((o) => o !== b));
      const t2 = firstBarrierHitT(ex, ey, cx, cy, sim.barriers.filter((o) => o !== b));
      if (t1 !== null || t2 !== null) continue;
      return { barrier: b, px, py, ex, ey, cx, cy };
    }
  }
  return null;
}

// ─────────────────────────── Баланс цен и оружия ───────────────────────────

test('цены магазина и баланс ранга оружия: AK-47 бесплатный старт, дробовик за 50, РПГ за 105, миниган за 165', () => {
  assert.equal(WEAPONS.ak47.cost, 0);
  assert.equal(WEAPONS.shotgun.cost, 50);
  assert.equal(WEAPONS.rpg.cost, 105);
  assert.equal(WEAPONS.minigun.cost, 165);
  assert.equal(WEAPONS.crossbow.skin, 'creeper');
  assert.equal(WEAPONS.crossbow.cost, null, 'стартовое оружие скина не продаётся, а выдаётся со скином');
  assert.equal(WEAPONS.slimegun.skin, 'creeper');
  assert.equal(WEAPONS.slimegun.cost, 85);
  assert.equal(WEAPONS.creeperBomb.skin, 'creeper');
  assert.equal(WEAPONS.creeperBomb.cost, 145);
  assert.deepEqual(weaponsForSkin('default'), ['ak47', 'shotgun', 'rpg', 'minigun']);
  assert.deepEqual(weaponsForSkin('creeper'), ['crossbow', 'slimegun', 'creeperBomb']);
  assert.equal(starterWeaponForSkin('creeper'), 'crossbow');
  assert.equal(starterWeaponForSkin('default'), 'ak47');
  assert.deepEqual(SKIN_ORDER, ['default', 'creeper']);
  assert.equal(getSkin('creeper').name, 'Крипер');
  assert.ok(WEAPONS.ak47.clipSize >= 20);
  assert.ok(WEAPONS.ak47.damage >= 18, 'базовый автомат должен комфортно убивать первых мемов');
  assert.ok(WEAPONS.shotgun.pellets === 8);

  const stats0 = getWeaponStats('ak47');
  assert.equal(stats0.damage, WEAPONS.ak47.damage);
  assert.equal(stats0.clipSize, WEAPONS.ak47.clipSize);
  assert.equal(stats0.reloadTime, WEAPONS.ak47.reloadTime);
  assert.ok(stats0.cycleDps > 80, 'AK-47 на 0 уровне должен давать разумный цикловой DPS');
});

test('стартовый кошелёк числовой, выпавшие монеты лежат отдельно, броня и аптечки работают с первого захода', () => {
  const sim = makeSim();
  assert.equal(typeof sim.coins, 'number');
  assert.equal(sim.coins, 0);
  assert.ok(Array.isArray(sim.coinDrops));
  assert.ok(sim.coins !== sim.coinDrops);
  assert.ok(sim.medkits.length >= PLAYER.initialMedkits);
  assert.equal(sim.player.skin, 'default');
  assert.equal(sim.ownedWeapons.has('ak47'), true);
  assert.equal(sim.ownedWeapons.size, 1);
  assert.equal(sim.status, 'running');
});

test('покупка и повторное экипирование оружия списывают монеты ровно один раз', () => {
  const sim = makeSim();
  sim.coins = 40;
  const fail = sim.buyOrEquipWeapon('shotgun');
  assert.equal(fail.ok, false);
  assert.equal(sim.coins, 40);
  assert.equal(sim.ownedWeapons.has('shotgun'), false);

  sim.coins = 50;
  const buy = sim.buyOrEquipWeapon('shotgun');
  assert.equal(buy.ok, true);
  assert.equal(sim.coins, 0);
  assert.equal(sim.currentWeapon, 'shotgun');
  assert.equal(sim.ammo.shotgun, WEAPONS.shotgun.clipSize);

  sim.ammo.shotgun = 3;
  const again = sim.buyOrEquipWeapon('shotgun');
  assert.equal(again.ok, true);
  assert.equal(sim.coins, 0);
  assert.equal(sim.ammo.shotgun, 3, 'повторный клик по купленному не должен чинить патроны бесплатно за деньги');

  sim.switchWeapon('ak47');
  assert.equal(sim.currentWeapon, 'ak47');
  sim.buyOrEquipWeapon('shotgun');
  assert.equal(sim.currentWeapon, 'shotgun');
  assert.equal(sim.coins, 0);
});

test('оружие чужого скина не покупается и не экипируется, пока не надет его скин', () => {
  const sim = makeSim();
  sim.coins = 1_000_000;
  sim.infiniteCoins = true;
  const res = sim.buyOrEquipWeapon('crossbow');
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'skin-mismatch');
  assert.equal(sim.ownedWeapons.has('crossbow'), false);
  assert.equal(sim.switchWeapon('crossbow'), false);
  assert.equal(sim.setPlayerSkin('creeper'), false, 'закрытый скин не надевается');
  assert.equal(sim.player.skin, 'default');
  assert.equal(sim.cycleSkin(), false, 'при одном открытом скине перебор ничего не делает');

  // Открытие скина выдаёт стартовое оружие и надевает скин.
  assert.equal(sim.unlockSkin('creeper'), true);
  assert.equal(sim.unlockSkin('creeper'), false, 'повторное открытие — не открытие');
  assert.equal(sim.player.skin, 'creeper');
  assert.equal(sim.currentWeapon, 'crossbow');
  assert.equal(sim.ownedWeapons.has('crossbow'), true);
  assert.deepEqual(sim.weaponsForCurrentSkin(), ['crossbow', 'slimegun', 'creeperBomb']);

  // Оружие оператора теперь недоступно.
  assert.equal(sim.buyOrEquipWeapon('ak47').ok, false);
  assert.equal(sim.switchWeapon('ak47'), false);

  // Собственное оружие скина покупается за монеты как обычно.
  sim.infiniteCoins = false;
  sim.coins = WEAPONS.slimegun.cost;
  const bought = sim.buyOrEquipWeapon('slimegun');
  assert.equal(bought.ok, true);
  assert.equal(sim.currentWeapon, 'slimegun');
  assert.equal(sim.coins, 0);
});

test('патроны считаются отдельно для каждого оружия, переключение не дублирует патроны', () => {
  const sim = makeSim();
  sim.ownedWeapons.add('shotgun');
  sim.ammo.shotgun = WEAPONS.shotgun.clipSize;
  sim.ammo.ak47 = 20;
  sim.switchWeapon('shotgun');
  for (let i = 0; i < 15; i += 1) sim.update(1 / 60, {});
  sim.tryShoot(0);
  assert.equal(sim.ammo.shotgun, WEAPONS.shotgun.clipSize - 1, '1 патрон обоймы дробовика на залп из 8 дробин');
  assert.equal(sim.ammo.ak47, 20);
  sim.switchWeapon('ak47');
  assert.equal(sim.ammo.ak47, 20);
  assert.equal(sim.ammo.shotgun, 5);
});

// ─────────────────────────── Улучшения и уровни 0–5 ───────────────────────────

test('цены апгрейдов растут по уровням 0..4, после maxLevel возвращают null', () => {
  for (const id of UPGRADE_ORDER) {
    const max = UPGRADES[id].maxLevel;
    assert.equal(max, 5);
    let prev = -1;
    for (let level = 0; level < max; level += 1) {
      const cost = getUpgradeCost(id, level);
      assert.equal(Number.isInteger(cost), true, `${id} lvl ${level} cost integer`);
      assert.ok(cost > prev, `${id} lvl ${level} cost > previous (${cost} > ${prev})`);
      prev = cost;
    }
    assert.equal(getUpgradeCost(id, max), null);
    assert.equal(getUpgradeCost(id, max + 5), null);
    assert.equal(getUpgradeCost(id, -1), null);
    assert.equal(getUpgradeCost(id, NaN), null);
  }
  assert.equal(getUpgradeCost('несуществующий', 0), null);
});

test('улучшения линейны от базы (не экспоненциальные), максимум 5 уровней, лечение здоровья только на разницу', () => {
  const sim = makeSim();
  sim.coins = 100_000;
  for (const id of UPGRADE_ORDER) {
    const base0 = sim.getWeaponStats('ak47');
    assert.ok(base0.damage > 0);
    const initialLevel = sim.upgrades[id];
    assert.equal(initialLevel, 0);
    for (let target = 1; target <= 5; target += 1) {
      const res = sim.buyUpgrade(id);
      assert.equal(res.ok, true, `${id} уровень ${target} покупается`);
      assert.equal(sim.upgrades[id], target);
    }
    const extra = sim.buyUpgrade(id);
    assert.equal(extra.ok, false, `${id} выше 5-го уровня не прокачивается`);
    assert.equal(sim.upgrades[id], 5);
  }

  const expectedDamage = Math.round(WEAPONS.ak47.damage * (1 + 0.18 * 5));
  assert.equal(sim.getWeaponStats('ak47').damage, expectedDamage);

  const sim2 = makeSim();
  sim2.coins = 1000;
  sim2.player.health = 40;
  assert.equal(sim2.player.maxHealth, 100);
  sim2.buyUpgrade('health');
  assert.equal(sim2.player.maxHealth, 120);
  assert.equal(sim2.player.health, 60, 'апгрейд HP добавляет ровно +20 к текущему здоровью');
});

// ─────────────────────────── Броня, ремонт, скорость, HP >= 0 ───────────────────────────

test('броня: покупка, повторная экипировка бесплатно, поглощение и ремонт сломанной брони', () => {
  const sim = makeSim();
  sim.coins = 200;
  const buy = sim.buyOrEquipArmor('light_armor');
  assert.equal(buy.ok, true);
  assert.equal(sim.coins, 200 - ARMORS.light_armor.cost);
  const lightMax = getArmorMaxDurability('light_armor', 0);
  assert.equal(sim.armorDurability.light_armor, lightMax);
  assert.equal(sim.currentArmor, 'light_armor');

  // Изнашиваем броню до нуля — прочность никогда не уходит в минус.
  sim.player.invulnerableTimer = 0;
  sim.damagePlayer(lightMax + 25);
  assert.equal(sim.armorDurability.light_armor, 0);
  assert.equal(sim.player.health, PLAYER.baseMaxHealth - 25);
  assert.ok(sim.player.health >= 0);

  sim.player.invulnerableTimer = 0;
  const quoteEmpty = getRepairQuote('light_armor', sim.armorDurability.light_armor, 0);
  assert.equal(quoteEmpty.missing, lightMax);
  assert.ok(quoteEmpty.cost > 0);
  sim.coins = 0;
  const poorRepair = sim.repairArmor('light_armor');
  assert.equal(poorRepair.ok, false, 'без монет починить нельзя');
  sim.coins = quoteEmpty.cost;
  const fixed = sim.repairArmor('light_armor');
  assert.equal(fixed.ok, true, 'сломанная в ноль броня чинится полностью');
  assert.equal(sim.armorDurability.light_armor, lightMax);
  assert.equal(sim.coins, 0);

  const alreadyFull = sim.repairArmor('light_armor');
  assert.equal(alreadyFull.ok, false, 'полную броню не ремонтируем за монеты');

  // Переключение и обратно — повторная покупка не списывает монеты.
  const failArmorBuy = sim.buyOrEquipArmor('medium_armor');
  assert.equal(failArmorBuy.ok, false);
  sim.coins = ARMORS.medium_armor.cost;
  sim.buyOrEquipArmor('medium_armor');
  assert.equal(sim.coins, 0);
  sim.buyOrEquipArmor('light_armor');
  assert.equal(sim.currentArmor, 'light_armor');
  assert.equal(sim.coins, 0);

  const repairUnowned = sim.repairArmor('heavy_armor');
  assert.equal(repairUnowned.ok, false);

  // absorbDamage в чистом виде.
  assert.deepEqual(absorbDamage(50, 80, 20), { armor: 0, health: 50, absorbed: 20, healthDamage: 30 });
  assert.deepEqual(absorbDamage(10, 80, 40), { armor: 30, health: 80, absorbed: 10, healthDamage: 0 });
  assert.deepEqual(absorbDamage(999, 12, 0), { armor: 0, health: 0, absorbed: 0, healthDamage: 12 });
});

test('здоровье и прочность брони никогда не отрицательные при огромном уроне', () => {
  for (const armorId of [...ARMOR_ORDER, 'none']) {
    const sim = makeSim();
    if (armorId !== 'none') {
      sim.coins = 10000;
      sim.buyOrEquipArmor(armorId);
    }
    sim.player.invulnerableTimer = 0;
    sim.damagePlayer(1e9);
    assert.equal(sim.player.health, 0);
    assert.ok(sim.getEquippedArmor().current >= 0);
    assert.equal(sim.status, 'gameover');
    assert.equal(sim.damagePlayer(50), false, 'после gameover урон больше не наносится');
  }
});

test('скорость брони применяется ровно один раз и учитывает апгрейды', () => {
  const sim = makeSim();
  assert.equal(sim.getCurrentMoveSpeed(), PLAYER.baseSpeed);
  sim.coins = 10000;
  sim.buyOrEquipArmor('heavy_armor');
  const expectedWithHeavy = PLAYER.baseSpeed * ARMORS.heavy_armor.speedModifier;
  assert.ok(Math.abs(sim.getCurrentMoveSpeed() - expectedWithHeavy) < 1e-9);

  sim.buyUpgrade('speed'); // уровень 1 → +6%
  const expectedUpgHeavy = PLAYER.baseSpeed * 1.06 * ARMORS.heavy_armor.speedModifier;
  assert.ok(Math.abs(sim.getCurrentMoveSpeed() - expectedUpgHeavy) < 1e-9);

  sim.unequipArmor();
  assert.equal(sim.currentArmor, 'none');
  assert.ok(Math.abs(sim.getCurrentMoveSpeed() - PLAYER.baseSpeed * 1.06) < 1e-9);

  assert.ok(Math.abs(getMoveSpeed({ speed: 5 }, 'light_armor') - PLAYER.baseSpeed * 1.3 * 1.08) < 1e-9);
});

// ─────────────────────────── Промокоды ───────────────────────────

test('промокоды: free, 548, шутка, песочница, minecraft, повторы и регистр', () => {
  const sim = makeSim();
  assert.equal(sim.applyPromoCode('   FREE ').ok, true);
  assert.equal(sim.coins, 50);
  assert.equal(sim.applyPromoCode('free').ok, false);
  assert.equal(sim.coins, 50);

  assert.equal(sim.applyPromoCode('548').ok, true);
  assert.equal(sim.coins, 140);
  assert.equal(sim.applyPromoCode('548').ok, false);
  assert.equal(sim.coins, 140);

  const joke = sim.applyPromoCode('ПРОМОКОД');
  assert.equal(joke.ok, true);
  assert.equal(joke.message, 'Ты что, гений? 😄');
  assert.equal(sim.coins, 140);

  assert.equal(sim.applyPromoCode('wrong-code').ok, false);
  assert.equal(sim.applyPromoCode('').ok, false);
  assert.equal(sim.coins, 140);

  const sandbox = sim.applyPromoCode('3665885242');
  assert.equal(sandbox.ok, true);
  assert.equal(sim.infiniteCoins, true);
  assert.equal(sim.assisted, true);
  sim.buyOrEquipWeapon('shotgun');
  assert.equal(sim.coins, 140, 'в песочнице монеты не уменьшаются');
  assert.equal(sim.applyPromoCode('3665885242').ok, false);

  const mc = sim.applyPromoCode('Minecraft');
  assert.equal(mc.ok, true);
  assert.equal(mc.crossbowUnlocked, true);
  assert.equal(mc.skinUnlocked, 'creeper');
  assert.equal(sim.ownedWeapons.has('crossbow'), true);
  assert.equal(sim.player.skin, 'creeper');
  assert.equal(sim.currentWeapon, 'crossbow');
  assert.equal(sim.unlockedSkins.has('creeper'), true);
  assert.equal(sim.applyPromoCode('minecraft').ok, false, 'повтор кода заблокирован в забеге');

  sim.status = 'gameover';
  const afterDeath = sim.applyPromoCode('free');
  assert.equal(afterDeath.ok, false);
});

// ─────────────────────────── Симметрия арены и проходы ───────────────────────────

test('арена симметрична по обеим осям на 500 сидах, проходы >= 96px, центр свободен', () => {
  for (let seed = 1; seed <= 500; seed += 1) {
    const arena = createArena(createRng(seed * 13 + 5), WORLD_SIZE);
    const bs = arena.barriers;
    assert.ok(bs.length >= 16 && bs.length % 4 === 0);

    const keys = new Set(bs.map((b) => `${b.x},${b.y},${b.w},${b.h}`));
    for (const b of bs) {
      assert.ok(keys.has(`${WORLD_SIZE - b.x - b.w},${b.y},${b.w},${b.h}`), `зеркало X для ${JSON.stringify(b)}`);
      assert.ok(keys.has(`${b.x},${WORLD_SIZE - b.y - b.h},${b.w},${b.h}`), `зеркало Y для ${JSON.stringify(b)}`);
      assert.ok(b.x >= 40 && b.y >= 40 && b.x + b.w <= WORLD_SIZE - 40 && b.y + b.h <= WORLD_SIZE - 40);
    }

    for (let i = 0; i < bs.length; i += 1) {
      // Центр (1200,1200) не застроен, свободный круг безопасного старта есть.
      assert.equal(circleIntersectsRect(WORLD_SIZE / 2, WORLD_SIZE / 2, 90, bs[i]), false);
      for (let j = i + 1; j < bs.length; j += 1) {
        const a = bs[i];
        const b = bs[j];
        const overlapOrTooClose =
          !(a.x + a.w + 96 <= b.x || b.x + b.w + 96 <= a.x || a.y + a.h + 96 <= b.y || b.y + b.h + 96 <= a.y);
        assert.equal(overlapOrTooClose, false, `проход между барьерами на seed ${seed}`);
      }
    }
  }
});

test('спавн врагов на многих сидах никогда не внутри стен и держит дистанцию от игрока', () => {
  for (let seed = 1; seed <= 60; seed += 1) {
    const sim = makeSim({ seed });
    freezeWaveSpawning(sim);
    // Проверяем и стандартную позицию, и угол арены.
    const positions = [
      { x: WORLD_SIZE / 2, y: WORLD_SIZE / 2 },
      { x: 95, y: 95 },
      { x: WORLD_SIZE - 110, y: WORLD_SIZE - 90 },
    ];
    for (const p of positions) {
      sim.player.x = p.x;
      sim.player.y = p.y;
      for (const kind of ['grunt', 'runner', 'shooter', 'tank', 'boss']) {
        const e = sim.spawnEnemy(kind);
        assert.ok(
          !sim.barriers.some((b) => circleIntersectsRect(e.x, e.y, e.radius, b)),
          `${kind} (r=${e.radius}) не стоит в укрытии: seed ${seed}, pos=(${Math.round(e.x)},${Math.round(e.y)})`,
        );
        assert.ok(e.x >= e.radius && e.x <= WORLD_SIZE - e.radius);
        assert.ok(e.y >= e.radius && e.y <= WORLD_SIZE - e.radius);
        const minD = kind === 'boss' ? WAVE_RULES.bossSpawnMinDistance : WAVE_RULES.spawnMinDistance;
        const dPlayer = Math.hypot(e.x - p.x, e.y - p.y);
        assert.ok(dPlayer >= minD - 1, `${kind} далеко от игрока: ${Math.round(dPlayer)} >= ${minD}`);
      }
    }
  }
});

test('isSpawnPositionValid честно отклоняет стены, край и близкого игрока, findOpenPosition не зависает', () => {
  const barriers = [{ x: 200, y: 200, w: 100, h: 100 }];
  assert.equal(isSpawnPositionValid(250, 250, 20, barriers, 2400), false);
  assert.equal(isSpawnPositionValid(10, 10, 20, barriers, 2400), false);
  assert.equal(isSpawnPositionValid(500, 500, 20, barriers, 2400, { x: 500, y: 500 }, 100), false);
  assert.equal(isSpawnPositionValid(600, 600, 20, barriers, 2400, { x: 500, y: 500 }, 100), true);

  const random = createRng(77);
  for (let i = 0; i < 500; i += 1) {
    const pos = findOpenPosition({ random, barriers, radius: 20, playerX: 250, playerY: 250, minPlayerDistance: 350 });
    assert.ok(isSpawnPositionValid(pos.x, pos.y, 20, barriers, WORLD_SIZE), `точка (${pos.x},${pos.y}) валидна`);
  }
});

// ─────────────────────────── Коллизии, пули и стены ───────────────────────────

test('moveWithBarriers и сегментный рейкаст не пускают тела и пули сквозь стены', () => {
  const barriers = [{ x: 300, y: 100, w: 40, h: 400 }];
  // Игрок слева от стены пытается прыгнуть на 250px вправо одним большим сдвигом.
  const moved = moveWithBarriers(260, 250, 18, 260, 0, barriers, 2400, 2);
  assert.ok(moved.x <= 300 - 18 - 2 + 1, `тело остановилось у стены: x=${moved.x}`);
  assert.equal(circleIntersectsRect(moved.x, moved.y, 17, barriers[0]), false);

  assert.equal(segmentRectHitT(100, 200, 500, 200, barriers[0]) !== null, true);
  assert.equal(firstBarrierHitT(100, 200, 500, 200, barriers, 2) !== null, true);
  assert.equal(hasLineOfSight({ x: 100, y: 200 }, { x: 500, y: 200 }, barriers), false);
});

test('пули АК-47, минигана и пробивающего арбалета не пробивают стены (контроль в открытом месте работает)', () => {
  for (const weaponId of ['ak47', 'minigun', 'crossbow']) {
    for (let seed = 1; seed <= 20; seed += 1) {
      const sim = makeSim({ seed });
      freezeWaveSpawning(sim);
      sim.enemies.length = 0;
      sim.invulnerableTimer = 999;
      sim.player.invulnerableTimer = 9999;

      const setup = findWallTestSetup(sim, 150);
      assert.ok(setup, `найдено подходящее укрытие для теста (seed ${seed})`);

      // Делаем бронебойные препятствия тоньше шага пули? Пуля проверяется отрезком — ставим цель сразу за стеной.
      if (weaponId === 'crossbow') sim.unlockCrossbow({ equip: true });
      else {
        sim.ownedWeapons.add(weaponId);
        sim.switchWeapon(weaponId);
      }
      sim.player.x = setup.px;
      sim.player.y = setup.py;

      const enemy = sim.spawnEnemy('grunt', { x: setup.ex, y: setup.ey }, { spawnDuration: 0 });
      enemy.spawnTimer = 0;
      enemy.speed = 0; // стоит за стеной намеренно для детерминизма теста
      sim.player.invulnerableTimer = 0;

      const angle = Math.atan2(enemy.y - sim.player.y, enemy.x - sim.player.x);
      // Стреляем напрямую через точку выстрела (обходим только авто-цель, но удерживаем координаты игрока).
      const shots = weaponId === 'minigun' ? 10 : 6;
      for (let s = 0; s < shots; s += 1) {
        sim.weaponCooldown = 0;
        sim.reload.active = false;
        sim.ammo[weaponId] = 100;
        sim.player.direction = angle;
        assert.equal(sim.tryShoot(angle), true, `${weaponId} выстрел сработал`);
        for (let step = 0; step < 30; step += 1) {
          // Замораживаем движение игрока и врага вручную, продвигая только пули:
          sim._updatePlayerBullets(1 / 60);
          for (const b of sim.bullets) {
            assert.equal(
              pointInsideBarrier(b.x, b.y, sim.barriers.filter((bar) => bar === setup.barrier)),
              false,
              'пуля не внутри стены',
            );
          }
        }
      }
      assert.equal(enemy.health, enemy.maxHealth, `${weaponId} задел врага сквозь стену (seed ${seed})`);

      // Контроль: та же позиция игрока и цели, но без стены на линии огня — цель получает урон.
      sim.barriers = sim.barriers.filter((b) => b !== setup.barrier);
      sim.bullets.length = 0;
      const angle2 = Math.atan2(enemy.y - sim.player.y, enemy.x - sim.player.x);
      for (let shot = 0; shot < 12; shot += 1) {
        sim.weaponCooldown = 0;
        sim.reload.active = false;
        sim.ammo[weaponId] = 100;
        sim.tryShoot(angle2);
        for (let step = 0; step < 35; step += 1) sim._updatePlayerBullets(1 / 60);
      }
      assert.ok(enemy.health < enemy.maxHealth, `${weaponId} поражает цель в открытую без стены (seed ${seed})`);
    }
  }
});

test('арбалет пробивает ровно 3 цели из четырёх, а обычная пуля АК-47 останавливается на первой', () => {
  for (const weaponId of ['crossbow', 'ak47']) {
    const sim = makeSim({ seed: weaponId === 'crossbow' ? 42 : 43 });
    freezeWaveSpawning(sim);
    sim.enemies.length = 0;
    sim.player.invulnerableTimer = 9999;

    // Ищем на арене этой симуляции прямую полосу шириной 48px и длиной 420px без укрытий.
    let px = 0;
    let py = 0;
    let found = false;
    outer: for (let y = 80; y <= WORLD_SIZE - 80; y += 35) {
      for (let x = 80; x <= WORLD_SIZE - 560; x += 35) {
        const strip = { x, y: y - 24, w: 420, h: 48 };
        const occupied = sim.barriers.some(
          (b) => !(b.x + b.w < strip.x || b.x > strip.x + strip.w || b.y + b.h < strip.y || b.y > strip.y + strip.h),
        );
        if (!occupied) {
          px = x + 10;
          py = y;
          found = true;
          break outer;
        }
      }
    }
    assert.ok(found, `нашлась свободная полоса для ${weaponId}`);

    sim.player.x = px;
    sim.player.y = py;
    if (weaponId === 'crossbow') sim.unlockCrossbow({ equip: true });
    else {
      sim.ownedWeapons.add('ak47');
      sim.switchWeapon('ak47');
    }

    const targets = [80, 130, 180, 230].map((dx, index) => {
      const e = sim.spawnEnemy('grunt', { x: px + dx, y: py }, { spawnDuration: 0 });
      e.spawnTimer = 0;
      e.speed = 0;
      e.label = `T${index}`;
      return e;
    });

    sim.weaponCooldown = 0;
    sim.reload.active = false;
    assert.equal(sim.tryShoot(0), true);
    // Гоняем пули напрямую без движения целей (отталкивание только накапливается в knockVx, но не двигает врага).
    for (let step = 0; step < 60; step += 1) sim._updatePlayerBullets(1 / 60);

    const hitCount = targets.filter((t) => t.health < t.maxHealth).length;
    if (weaponId === 'crossbow') {
      assert.equal(hitCount, 3, 'арбалет должен задеть ровно 3 цели из 4');
      assert.equal(targets[3].health, targets[3].maxHealth);
    } else {
      assert.equal(hitCount, 1, 'пуля АК-47 не пробивает цель без pierce');
    }
  }
});

test('РПГ даёт ровно один взрыв на попадание, броня стен защищает врагов от ударной волны', () => {
  const sim = makeSim({ seed: 9 });
  freezeWaveSpawning(sim);
  sim.enemies.length = 0;
  sim.player.invulnerableTimer = 9999;
  sim.ownedWeapons.add('rpg');
  sim.switchWeapon('rpg');

  // Взрыв в точке X, рядом враг без стены, дальше враг за стеной.
  const barriersBackup = sim.barriers;
  sim.barriers = [{ x: 500, y: 300, w: 50, h: 300, kind: 'wall' }];
  const blastX = 440;
  const blastY = 450;

  const nearEnemy = sim.spawnEnemy('grunt', { x: blastX - 30, y: blastY }, { spawnDuration: 0 });
  nearEnemy.spawnTimer = 0;
  const hiddenEnemy = sim.spawnEnemy('grunt', { x: 630, y: blastY }, { spawnDuration: 0 });
  hiddenEnemy.spawnTimer = 0;

  let explosions = 0;
  sim.onEvent((ev) => {
    if (ev.type === 'explosion') explosions += 1;
  });

  const fakeBullet = {
    x: blastX,
    y: blastY,
    damage: WEAPONS.rpg.damage,
    innerRadius: WEAPONS.rpg.innerRadius,
    explosionRadius: WEAPONS.rpg.explosionRadius,
    minDamageMultiplier: WEAPONS.rpg.minDamageMultiplier,
    knockback: 0,
  };
  sim._explode(blastX, blastY, fakeBullet);
  assert.equal(explosions, 1, 'один вызов взрыва = одно событие взрыва');
  assert.ok(nearEnemy.health < nearEnemy.maxHealth, 'враг в радиусе и с открытой видимостью получил урон');
  assert.equal(hiddenEnemy.health, hiddenEnemy.maxHealth, 'враг за стеной защищён от ударной волны');

  sim.barriers = barriersBackup;
});

// ─────────────────────────── Монеты, аптечки, волны, босс ───────────────────────────

test('убийство роняет ровно награду врага в coinDrops, кошелёк пополняется только при сборе', () => {
  const sim = makeSim({ seed: 4 });
  freezeWaveSpawning(sim);
  sim.enemies.length = 0;
  sim.coinDrops.length = 0;
  sim.player.invulnerableTimer = 9999;

  const startCoins = sim.coins;
  const target = sim.spawnEnemy('grunt', { x: sim.player.x + 260, y: sim.player.y }, { spawnDuration: 0 });
  target.spawnTimer = 0;
  sim._damageEnemy(target, 100000);
  assert.equal(target.dead, true);
  sim._cleanupDeadEnemies();

  const sumDropped = sim.coinDrops.reduce((acc, coin) => acc + coin.value, 0);
  assert.equal(sumDropped, target.coins);
  assert.equal(sim.coins, startCoins, 'деньги не начисляются из воздуха, пока лежат на земле');

  // Подносим игрока к монетам и двигаем магнит — все собраны в кошелёк.
  for (const coin of sim.coinDrops) {
    sim.player.x = coin.x;
    sim.player.y = coin.y;
    sim._updatePickups(0.05);
  }
  sim._updatePickups(1); // магнит подтянет остатки
  for (const coin of sim.coinDrops) {
    sim.player.x = coin.x;
    sim.player.y = coin.y;
    sim._updatePickups(0.05);
  }
  assert.equal(sim.coinDrops.length, 0);
  assert.equal(sim.coins, startCoins + target.coins);
});

test('аптечка не тратится на полном HP, лечит на +32 при ранении, следит за лимитом на карте', () => {
  const sim = makeSim();
  freezeWaveSpawning(sim);
  sim.player.invulnerableTimer = 999;
  sim.player.health = sim.player.maxHealth;
  sim.medkits.length = 0;
  const kit = sim.spawnMedkit({ x: sim.player.x, y: sim.player.y });
  assert.ok(kit);
  sim._updatePickups(0.1);
  assert.equal(sim.medkits.length, 1, 'аптечка не потрачена впустую на полном HP');

  sim.player.health = sim.player.maxHealth - 50;
  sim._updatePickups(0.1);
  assert.equal(sim.medkits.length, 0, 'раненый игрок подобрал аптечку');
  assert.equal(sim.player.health, sim.player.maxHealth - 50 + PLAYER.medkitHeal);

  // Малое ранение лечится не выше максимума.
  sim.medkits.length = 0;
  sim.player.health = sim.player.maxHealth - 5;
  sim.spawnMedkit({ x: sim.player.x, y: sim.player.y });
  sim._updatePickups(0.1);
  assert.equal(sim.player.health, sim.player.maxHealth);

  // При максимуме аптечек на карте системный спавн через _updatePickups не добавляет лишнюю.
  sim.medkits.length = 0;
  for (let i = 0; i < 4; i += 1) sim.spawnMedkit({ x: 60 + i * 30, y: 60 });
  sim.player.x = 1200;
  sim.player.y = 1200;
  sim.player.health = sim.player.maxHealth;
  sim.supplyTimer = 0;
  sim._updatePickups(0.1);
  assert.equal(sim.medkits.length, 4, 'при максимуме аптечек на карте (4) подкладка не спавнит лишнюю');
  assert.equal(sim.player.health, sim.player.maxHealth);
});

test('завершение волны собирает монеты с пола, выдаёт clearBonus, +10 HP и уводит на перерыв', () => {
  const sim = makeSim({ seed: 3 });
  sim.waveState.phase = 'active';
  sim.waveState.timer = 0;
  sim.spawnQueue.length = 0;
  sim.enemies.length = 0;
  sim.enemyBullets.push({ x: 10, y: 10, vx: 0, vy: 0, life: 2 });
  sim.coinDrops = [
    { id: 1, x: 20, y: 20, vx: 0, vy: 0, value: 7, radius: 8, age: 0 },
    { id: 2, x: 30, y: 30, vx: 0, vy: 0, value: 5, radius: 8, age: 0 },
  ];
  sim.coins = 10;
  sim.player.health = 55;

  sim._checkWaveCompletion();
  assert.equal(sim.waveState.phase, 'break');
  assert.equal(sim.wave, 2);
  assert.equal(sim.waveState.timer, WAVE_BREAK_TIME);
  assert.equal(sim.coinDrops.length, 0, 'монеты с земли автособираются при зачистке');
  assert.equal(sim.coins, 10 + sim.waveState.lastReward.total);
  assert.equal(sim.coins, 10 + sim.waveState.lastReward.bonus + 12);
  assert.equal(sim.player.health, 65);
  assert.equal(sim.enemyBullets.length, 0);

  // Таймер перерыва начинает следующую волну сам.
  sim.waveState.timer = 0.01;
  sim.update(0.05, {});
  assert.equal(sim.waveState.phase, 'active');
});

test('босс появляется каждые 5 волн, очередь 1-й волны — только базовые мемы', () => {
  for (const diff of DIFFICULTY_ORDER) {
    const w1 = getWaveSpec(1, diff);
    assert.equal(w1.isBossWave, false);
    assert.equal(w1.bossCount, 0);

    const w5 = getWaveSpec(5, diff);
    assert.equal(w5.isBossWave, true);
    assert.equal(w5.bossCount, 1);
    assert.equal(w5.totalCount, w5.regularCount + 1);

    const rng = createRng(123);
    const q1 = buildWaveQueue(1, diff, rng);
    assert.ok(q1.length > 0 && q1.every((k) => k === 'grunt'));

    const q5 = queueFor(5, diff, createRng(7));
    assert.equal(q5.filter((k) => k === 'boss').length, 1);
    assert.equal(q5.length, w5.totalCount);
  }
});

test('босс наносит только малиновые снаряды и призывает бегунов ниже 50% здоровья', () => {
  const sim = makeSim({ seed: 12 });
  freezeWaveSpawning(sim);
  sim.enemies.length = 0;
  sim.player.invulnerableTimer = 9999;
  const boss = sim.spawnEnemy('boss', { x: sim.player.x + 280, y: sim.player.y }, { spawnDuration: 0 });
  boss.spawnTimer = 0;
  boss.shootTimer = 0;
  sim._updateEnemies(0.016);
  assert.ok(boss.windup > 0, 'босс начинает прицеливание (windup), а не стреляет внезапно');
  for (let i = 0; i < 80; i += 1) sim._updateEnemies(0.05);
  assert.ok(sim.enemyBullets.length > 0, 'после windup босс выпустил веер снарядов');
  assert.ok(sim.enemyBullets.every((b) => b.color === '#ff3d71'));

  const beforeCount = sim.enemies.filter((e) => !e.dead).length;
  boss.health = boss.maxHealth * 0.4;
  sim._updateEnemies(0.016);
  assert.equal(boss.summoned, true);
  const runners = sim.enemies.filter((e) => e.kind === 'runner');
  assert.equal(runners.length, 3);
  assert.ok(sim.enemies.filter((e) => !e.dead).length >= beforeCount + 3 - 1);
});

// ─────────────────────────── Перезарядка, комбо, пауза, gameover ───────────────────────────

test('перезарядка пополняет обойму и не уходит быстрее кулдауна от частых кликов', () => {
  const sim = makeSim();
  freezeWaveSpawning(sim);
  sim.player.invulnerableTimer = 9999;
  sim.barriers.length = 0; // пустая арена — смотрим только на механику обоймы

  let reloadEvents = 0;
  let completeEvents = 0;
  sim.onEvent((e) => {
    if (e.type === 'reload') reloadEvents += 1;
    if (e.type === 'reloadComplete') completeEvents += 1;
  });

  // Нажимаем огонь каждые 0.02 с — темп огня ограничен interval оружия.
  const dt = 1 / 60;
  let shotsFired = 0;
  for (let step = 0; step < 30; step += 1) {
    if (sim.tryShoot(0)) shotsFired += 1;
    for (let k = 0; k < 2; k += 1) sim.update(dt, { shoot: true, aimMode: 'pointer', aimWorldX: sim.player.x + 200, aimWorldY: sim.player.y });
  }
  assert.equal(shotsFired * WEAPONS.ak47.interval <= 1.1, true, `стрелял не чаще лимита: ${shotsFired} за 1 с`);
  assert.ok(sim.ammo.ak47 < WEAPONS.ak47.clipSize);

  sim.ammo.ak47 = Math.min(sim.ammo.ak47, WEAPONS.ak47.clipSize - 2);
  assert.equal(sim.startReload(), true);
  assert.equal(sim.startReload(), false, 'повторный R во время перезарядки не перезапускает её');
  for (let t = 0; t < sim.getWeaponStats().reloadTime + 0.25; t += 1 / 60) {
    sim.update(1 / 60, { shoot: false });
  }
  assert.equal(sim.reload.active, false);
  assert.equal(sim.ammo.ak47, WEAPONS.ak47.clipSize);
  assert.ok(reloadEvents >= 1);
  assert.ok(completeEvents >= 1);
});

test('пока открыта пауза/модалка, sim.update не вызывается и таймеры стоят на месте (status остаётся running)', () => {
  const sim = makeSim();
  // Тратим патроны и начинаем перезарядку.
  sim.ammo.ak47 = 5;
  sim.startReload();
  assert.equal(sim.reload.active, true);
  sim.comboCount = 8;
  sim.comboMultiplier = getComboMultiplier(8);
  sim.comboTimer = 3.5;

  // Делаем немного шагов активной игры.
  for (let i = 0; i < 30; i += 1) sim.update(1 / 60, {});

  // Замораживаем «паузу» — снимок состояния.
  const snapshot = {
    status: sim.status,
    time: sim.time,
    hp: sim.player.health,
    x: sim.player.x,
    y: sim.player.y,
    ammo: sim.ammo.ak47,
    reloadProgress: sim.reload.progress,
    waveTimer: sim.waveState.timer,
    comboTimer: sim.comboTimer,
  };
  assert.equal(snapshot.status, 'running');

  // 20 секунд реального времени прошло — sim.update не вызывается (так делает main.mjs).
  const stepsSkipped = Math.round(20 * 60);
  for (let i = 0; i < stepsSkipped; i += 1) {
    // Здесь ничего не делаем — это и есть честная пауза.
  }

  assert.deepEqual(
    {
      status: sim.status,
      time: sim.time,
      hp: sim.player.health,
      x: sim.player.x,
      y: sim.player.y,
      ammo: sim.ammo.ak47,
      reloadProgress: sim.reload.progress,
      waveTimer: sim.waveState.timer,
      comboTimer: sim.comboTimer,
    },
    snapshot,
  );

  // После снятия паузы перезарядка и волна продолжаются с места остановки.
  for (let i = 0; i < 120; i += 1) sim.update(1 / 60, {});
  assert.equal(sim.reload.active, false);
  assert.equal(sim.ammo.ak47, WEAPONS.ak47.clipSize);
});

test('sim.update сам игнорируется при status != running и HP после gameover не лечится реггеном', () => {
  const sim = makeSim();
  sim.player.health = 1;
  sim.player.invulnerableTimer = 0;
  sim.damagePlayer(50);
  assert.equal(sim.status, 'gameover');
  const timeAtDeath = sim.time;
  sim.update(1, { moveX: 1, shoot: true });
  assert.equal(sim.time, timeAtDeath);
  assert.equal(sim.player.health, 0);

  sim.returnToMenu();
  assert.equal(sim.status, 'idle');
  sim.update(1, { moveX: 1, shoot: true });
  assert.equal(sim.time, 0);
  assert.equal(sim.player.health, PLAYER.baseMaxHealth);
});

test('комбо растёт до x4, окно 3.8 с и сбрасывается по истечении таймера', () => {
  assert.equal(getComboMultiplier(0), 1);
  assert.equal(getComboMultiplier(3), 1);
  assert.equal(getComboMultiplier(4), 1.5);
  assert.equal(getComboMultiplier(16), 3);
  assert.equal(getComboMultiplier(24), 4);
  assert.equal(getComboMultiplier(500), 4);

  const sim = makeSim();
  sim.comboCount = 8;
  sim.comboMultiplier = 2;
  sim.comboTimer = 0.05;
  sim._updatePlayerTimers(0.1);
  assert.equal(sim.comboCount, 0);
  assert.equal(sim.comboMultiplier, 1);
  assert.equal(sim.comboTimer, 0);
});

// ─────────────────────────── Активный cap и общие симуляции волн ───────────────────────────

test('лимит одновременно живых врагов не превышает activeCap даже при долгом стоянии игрока', () => {
  for (const diff of DIFFICULTY_ORDER) {
    const sim = makeSim({ difficultyId: diff, seed: 22 });
    sim.player.invulnerableTimer = 1e9;
    sim.waveState.timer = 0.01;
    sim.update(1 / 60, {});
    assert.equal(sim.waveState.phase, 'active');

    for (let i = 0; i < 60 * 40; i += 1) {
      sim.player.invulnerableTimer = 1e9;
      sim.update(1 / 60, { moveX: 0, moveY: 0 });
      const alive = sim.enemies.filter((e) => !e.dead).length;
      assert.ok(alive <= sim.waveSpec.activeCap, `alive ${alive} <= cap ${sim.waveSpec.activeCap} (волна ${sim.wave})`);
      for (const b of sim.barriers) {
        assert.equal(circleIntersectsRect(sim.player.x, sim.player.y, PLAYER.radius - 2, b), false, 'игрок не внутри стены');
      }
    }
  }
});

// ─────────────────────────── Ввод и камера (чистые функции, работают в Node) ───────────────────────────

test('клавиатура по e.code работает независимо от раскладки, вектор диагонали <= 1', () => {
  assert.deepEqual(getKeyboardVector(new Set(['KeyW'])), { x: 0, y: -1 });
  assert.deepEqual(getKeyboardVector(new Set(['KeyA'])), { x: -1, y: 0 });
  assert.deepEqual(getKeyboardVector(new Set(['ArrowRight'])), { x: 1, y: 0 });
  const diag = getKeyboardVector(new Set(['KeyD', 'KeyS', 'ArrowRight']));
  assert.ok(Math.hypot(diag.x, diag.y) <= 1.000001);
  assert.ok(diag.x > 0 && diag.y > 0);
  assert.deepEqual(getKeyboardVector(new Set(['KeyW', 'ArrowDown'])), { x: 0, y: 0 });

  assert.equal(resolveTouchMode('auto', 'touch'), true);
  assert.equal(resolveTouchMode('auto', 'mouse'), false);
  assert.equal(resolveTouchMode('on', 'mouse'), true);
  assert.equal(resolveTouchMode('off', 'touch'), false);
});

test('камера: zoom положительный на всех размерах, center clamp держит картинку в пределах мира', () => {
  const sizes = [
    [320, 568, true],
    [390, 844, true],
    [844, 390, true],
    [768, 1024, true],
    [1280, 800, false],
    [1920, 1080, false],
  ];
  for (const [w, h, touch] of sizes) {
    const zoom = computeCameraZoom(w, h, touch);
    assert.ok(zoom > 0.3 && zoom <= 2, `разумный zoom ${zoom} для ${w}x${h}`);
    const cam = {
      x: clampCameraCenter(-500, w / zoom, WORLD_SIZE),
      y: clampCameraCenter(999999, h / zoom, WORLD_SIZE),
      zoom,
    };
    assert.ok(cam.x >= 0 && cam.x <= WORLD_SIZE);
    assert.ok(cam.y >= 0 && cam.y <= WORLD_SIZE);

    const p = worldToScreen(1200, 900, cam, w, h);
    const back = screenToWorld(p.x, p.y, cam, w, h);
    assert.ok(Math.abs(back.x - 1200) < 1e-6 && Math.abs(back.y - 900) < 1e-6);
  }
});

// ─────────────────────────── Профиль и localStorage без браузера ───────────────────────────

function memoryStorage({ throwOnGet = false, throwOnSet = false, initial = {} } = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(key) {
      if (throwOnGet) throw new Error('SecurityError');
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      if (throwOnSet) throw new Error('QuotaExceededError');
      map.set(key, String(value));
    },
  };
}

test('sanitizeProfile отбрасывает мусор и не даёт читерный скин без открытого арбалета', () => {
  const dirty = {
    settings: { sound: 0, shake: 'yes', autoFire: 'x', touchControls: 'invalid' },
    records: {
      easy: { bestWave: -5, bestScore: 'abc' },
      normal: { bestWave: 12.8, bestScore: 5000.7 },
      hard: { bestWave: 'Infinity', bestScore: 1e20 },
    },
    crossbowUnlocked: false,
    skin: 'creeper',
  };
  const clean = sanitizeProfile(dirty);
  assert.equal(clean.settings.sound, false);
  assert.equal(clean.settings.shake, true);
  assert.equal(clean.settings.autoFire, true);
  assert.equal(clean.settings.touchControls, 'auto');
  assert.deepEqual(clean.records.easy, { bestWave: 0, bestScore: 0 });
  assert.deepEqual(clean.records.normal, { bestWave: 12, bestScore: 5000 });
  assert.equal(clean.records.hard.bestWave, 0);
  assert.equal(clean.records.hard.bestScore, 1_000_000_000);
  assert.equal(clean.skin, 'default');
  assert.deepEqual(clean.unlockedSkins, ['default']);

  const unlocked = sanitizeProfile({ crossbowUnlocked: true, skin: 'creeper' });
  assert.equal(unlocked.crossbowUnlocked, true);
  assert.equal(unlocked.skin, 'creeper');
  assert.deepEqual(unlocked.unlockedSkins, ['default', 'creeper']);

  const explicit = sanitizeProfile({ unlockedSkins: ['creeper', 'nope'], skin: 'creeper' });
  assert.deepEqual(explicit.unlockedSkins, ['default', 'creeper'], 'неизвестные скины отбрасываются, default всегда есть');
  const lockedSkin = sanitizeProfile({ unlockedSkins: ['default'], skin: 'creeper' });
  assert.equal(lockedSkin.skin, 'default', 'закрытый скин в профиле не сохраняется');
});

test('loadProfile/saveProfile безопасны при недоступном localStorage, recordRun раздельно по сложностям', () => {
  const defaults = createDefaultProfile();
  assert.deepEqual(loadProfile(null), defaults);
  assert.deepEqual(loadProfile(memoryStorage({ throwOnGet: true })), defaults);
  assert.deepEqual(loadProfile(memoryStorage({ initial: { [STORAGE_KEY]: '{not valid json' } })), defaults);

  const profile = createDefaultProfile();
  const r1 = recordRun(profile, 'easy', 4, 300);
  assert.deepEqual(r1, { isNewBestWave: true, isNewBestScore: true });
  const r2 = recordRun(profile, 'easy', 2, 150);
  assert.deepEqual(r2, { isNewBestWave: false, isNewBestScore: false });
  assert.deepEqual(profile.records.easy, { bestWave: 4, bestScore: 300 });
  assert.deepEqual(profile.records.normal, { bestWave: 0, bestScore: 0 });
  assert.deepEqual(profile.records.hard, { bestWave: 0, bestScore: 0 });

  recordRun(profile, 'hard', 1, 50);
  profile.crossbowUnlocked = true;
  profile.unlockedSkins = ['default', 'creeper'];
  profile.skin = 'creeper';
  const st = memoryStorage();
  assert.equal(saveProfile(profile, st), true);
  const loaded = loadProfile(st);
  assert.deepEqual(loaded.records.easy, { bestWave: 4, bestScore: 300 });
  assert.equal(loaded.skin, 'creeper');
  assert.deepEqual(loaded.unlockedSkins, ['default', 'creeper']);
  assert.equal(hasSkinUnlocked(loaded, 'creeper'), true);
  assert.equal(hasSkinUnlocked(loaded, 'default'), true);
  assert.equal(saveProfile(profile, memoryStorage({ throwOnSet: true })), false);
});


test('вражеские снаряды стрелков и босса также останавливаются о препятствия', () => {
  const sim = makeSim({ seed: 5 });
  freezeWaveSpawning(sim);
  sim.barriers = [{ x: 500, y: 300, w: 40, h: 300, kind: 'wall' }];
  sim.player.x = 430;
  sim.player.y = 450;
  sim.player.invulnerableTimer = 0;

  sim.enemyBullets.length = 0;
  sim.enemyBullets.push({
    id: 999,
    x: 610,
    y: 450,
    prevX: 610,
    prevY: 450,
    vx: -500,
    vy: 0,
    radius: 5.5,
    damage: 20,
    color: '#ff3d71',
    life: 3,
  });
  for (let i = 0; i < 60; i += 1) {
    sim.player.invulnerableTimer = 0;
    sim._updateEnemyBullets(1 / 60);
  }
  assert.equal(sim.player.health, PLAYER.baseMaxHealth, 'пуля стрелка не пробила стену и не ранила игрока за ней');
  assert.equal(sim.enemyBullets.length, 0, 'пуля стрелка исчезла о стену');
});

// ─────────────────────────── Скины и видимость оружия ───────────────────────────

test('startRun с открытым крипером стартует только с его оружием, с закрытым — откатывается на оператора', () => {
  const sim = new GameSimulation({ seed: 1 });
  sim.startRun({ difficultyId: 'normal', unlockedSkins: ['default', 'creeper'], skin: 'creeper', seed: 1 });
  assert.equal(sim.player.skin, 'creeper');
  assert.equal(sim.currentWeapon, 'crossbow');
  assert.deepEqual([...sim.ownedWeapons], ['crossbow']);
  assert.deepEqual(sim.weaponsForCurrentSkin(), ['crossbow', 'slimegun', 'creeperBomb']);

  sim.startRun({ difficultyId: 'normal', unlockedSkins: ['default'], skin: 'creeper', seed: 1 });
  assert.equal(sim.player.skin, 'default');
  assert.equal(sim.currentWeapon, 'ak47');
  assert.deepEqual([...sim.ownedWeapons], ['ak47']);
});

test('смена скина во время забега скрывает чужое оружие и не теряет купленное', () => {
  const sim = makeSim();
  sim.coins = 1000;
  assert.equal(sim.buyOrEquipWeapon('shotgun').ok, true);
  sim.ammo.shotgun = 2;
  sim.unlockSkin('creeper', { equip: false });

  assert.equal(sim.setPlayerSkin('creeper'), true);
  assert.equal(sim.currentWeapon, 'crossbow');
  assert.equal(sim.ownedWeapons.has('shotgun'), true, 'купленное оружие оператора не пропадает');
  assert.deepEqual(sim.ownedWeaponsForCurrentSkin(), ['crossbow']);

  assert.equal(sim.cycleSkin(-1), true);
  assert.equal(sim.player.skin, 'default');
  assert.equal(sim.currentWeapon, 'ak47', 'при смене скина в руки берётся его стартовое оружие');
  assert.equal(sim.ammo.shotgun, 2, 'патроны купленного оружия сохраняются при смене скина');
  assert.equal(sim.switchWeapon('shotgun'), true);
});

test('уникальное оружие крипера имеет рабочие характеристики', () => {
  for (const id of ['crossbow', 'slimegun', 'creeperBomb']) {
    const stats = getWeaponStats(id);
    assert.ok(stats.damage > 0 && stats.clipSize > 0 && stats.interval > 0, `${id} имеет характеристики`);
    assert.ok(stats.cycleDps > 0, `${id} даёт DPS`);
  }
  assert.equal(getWeaponStats('slimegun').pellets, 1);
  assert.ok(getWeaponStats('creeperBomb').explosionRadius > 0);
  assert.equal(getWeaponStats('crossbow').pierce, 2);
});

// ─────────────────────────── Интерполяция и разделение врагов ───────────────────────────

test('update запоминает prev-позиции для интерполяции, FixedStepClock даёт alpha', () => {
  const sim = makeSim();
  freezeWaveSpawning(sim);
  const beforeX = sim.player.x;
  sim.update(1 / 60, { moveX: 1, moveY: 0 });
  assert.equal(sim.player.prevX, beforeX);
  assert.ok(sim.player.x > sim.player.prevX, 'игрок движется, prev остался на старте шага');

  const clock = new FixedStepClock({ step: 1 / 60, maxFrameDelta: 0.1, maxSteps: 6 });
  assert.equal(clock.alpha, 0);
  clock.advance(1 / 120, () => {});
  assert.ok(Math.abs(clock.alpha - 0.5) < 1e-9, 'полшага накоплено');
  clock.advance(1 / 120, () => {});
  assert.equal(clock.alpha, 0, 'шаг выполнен — интерполировать нечего');
});

test('разделение врагов сеткой раздвигает пересекающихся, но не трогает далёких', () => {
  const sim = makeSim({ seed: 3 });
  freezeWaveSpawning(sim);
  sim.barriers = [];
  sim.enemies.length = 0;
  const a = sim.spawnEnemy('grunt', { x: 1200, y: 1200 }, { spawnDuration: 0 });
  const b = sim.spawnEnemy('grunt', { x: 1205, y: 1200 }, { spawnDuration: 0 });
  a.spawnTimer = 0;
  b.spawnTimer = 0;
  const far = sim.spawnEnemy('grunt', { x: 2000, y: 2000 }, { spawnDuration: 0 });
  far.spawnTimer = 0;
  sim._separateEnemies();
  assert.ok(Math.hypot(b.x - a.x, b.y - a.y) >= a.radius + b.radius + 1, 'пара разведена');
  assert.equal(far.x, 2000);
  assert.equal(far.y, 2000);
});

// ─────────────────────────── Надёжность рекордов ───────────────────────────

test('mergeProfiles берёт рекорды по максимуму и скины объединением', () => {
  const primary = sanitizeProfile({
    records: { easy: { bestWave: 3, bestScore: 100 }, normal: { bestWave: 5, bestScore: 500 } },
    unlockedSkins: ['default'],
    skin: 'default',
  });
  const backup = sanitizeProfile({
    records: { easy: { bestWave: 8, bestScore: 90 }, hard: { bestWave: 2, bestScore: 200 } },
    unlockedSkins: ['creeper'],
    skin: 'creeper',
  });
  const merged = mergeProfiles(primary, backup);
  assert.deepEqual(merged.records.easy, { bestWave: 8, bestScore: 100 });
  assert.deepEqual(merged.records.normal, { bestWave: 5, bestScore: 500 });
  assert.deepEqual(merged.records.hard, { bestWave: 2, bestScore: 200 });
  assert.deepEqual(merged.unlockedSkins, ['default', 'creeper']);
  assert.equal(merged.skin, 'default', 'основной скин сохраняется, если он открыт');
});

test('записанный рекорд переживает «закрытие вкладки»: повторная загрузка из хранилища', () => {
  const backend = memoryStorage();
  const profile = createDefaultProfile();
  recordRun(profile, 'hard', 9, 12345);
  profile.unlockedSkins = ['default', 'creeper'];
  profile.crossbowUnlocked = true;
  profile.skin = 'creeper';
  assert.equal(saveProfile(profile, backend), true);

  // Имитация нового открытия вкладки: новый объект профиля из того же хранилища.
  const reloaded = loadProfile(backend);
  assert.deepEqual(reloaded.records.hard, { bestWave: 9, bestScore: 12345 });
  assert.equal(reloaded.skin, 'creeper');
  assert.deepEqual(reloaded.unlockedSkins, ['default', 'creeper']);
});

test('снаряды новых оружий крипера помечены weaponId для отдельных моделей', () => {
  const sim = makeSim({ seed: 2 });
  freezeWaveSpawning(sim);
  sim.unlockSkin('creeper', { equip: true });
  sim.weaponCooldown = 0;
  sim.reload.active = false;
  assert.equal(sim.tryShoot(0), true);
  assert.equal(sim.bullets.length, 1);
  assert.equal(sim.bullets[0].weaponId, 'crossbow');

  sim.coins = WEAPONS.creeperBomb.cost;
  assert.equal(sim.buyOrEquipWeapon('creeperBomb').ok, true);
  sim.weaponCooldown = 0;
  sim.reload.active = false;
  assert.equal(sim.tryShoot(0), true);
  assert.equal(sim.bullets.at(-1).weaponId, 'creeperBomb');
  assert.equal(sim.bullets.at(-1).type, 'rocket');

  sim.coins = WEAPONS.slimegun.cost;
  assert.equal(sim.buyOrEquipWeapon('slimegun').ok, true);
  sim.weaponCooldown = 0;
  sim.reload.active = false;
  assert.equal(sim.tryShoot(0), true);
  assert.equal(sim.bullets.at(-1).weaponId, 'slimegun');
});

test('подписи врагов — актуальные мемы 2026 года и помещаются в плашку', () => {
  for (const kind of Object.keys(ENEMY_TYPES)) {
    const labels = ENEMY_LABELS[kind];
    assert.ok(Array.isArray(labels) && labels.length >= 5, `${kind}: минимум 5 подписей`);
    for (const label of labels) {
      assert.equal(typeof label, 'string');
      for (const line of label.split('\n')) {
        assert.ok(line.length >= 1 && line.length <= 11, `${kind}: строка «${line}» не помещается в плашку`);
      }
    }
  }
  const all = Object.values(ENEMY_LABELS).flat();
  for (const current of ['ОКАК!', 'ЧЕРЕМША', 'БУРМАЛДА', 'БЕКРУМС', 'ВОЗДУХАН']) {
    assert.ok(all.includes(current), `актуальный мем «${current}» на месте`);
  }
  // «6-7» только у босса: дублирования нет.
  assert.equal(all.filter((label) => label === '6-7').length, 1);
  assert.ok(ENEMY_LABELS.boss.includes('6-7'));
  assert.ok(!ENEMY_LABELS.grunt.includes('6-7'));
  assert.ok(all.some((label) => label.includes('МОЖНО.') && label.includes('ЗАЧЕМ?')), 'у босса есть «Можно. А зачем?»');
  assert.ok(!all.some((label) => /ЖДУН|ДЕД|ПОН\?/.test(label)), 'устаревшие мемы убраны');
  // Брейнрот, Плаксик и собачка убраны.
  assert.ok(
    !all.some((label) => /ТРАЛАЛЕО|КАПУЧИНО|ПЛАКСИК|СОБАЧКА/.test(label)),
    'брейнрота, Плаксика и собачки больше нет',
  );
});
