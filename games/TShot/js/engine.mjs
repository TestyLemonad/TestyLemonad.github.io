/**
 * Игровая симуляция TShot без DOM и без привязки к таймерам браузера.
 * Время двигается только через update(dt, input), поэтому любое меню (ui не вызывает update)
 * настоящим образом замораживает перезарядку, волны, комбо, регенерацию и врагов.
 */

import {
  ARMORS,
  ARMOR_ORDER,
  DIFFICULTIES,
  ENEMY_LABELS,
  ENEMY_TYPES,
  INITIAL_BREAK_TIME,
  PLAYER,
  SKINS,
  SKIN_ORDER,
  starterWeaponForSkin,
  UPGRADE_ORDER,
  UPGRADES,
  WAVE_RULES,
  WAVE_BREAK_TIME,
  WEAPONS,
  WEAPON_ORDER,
  WORLD_SIZE,
  weaponsForSkin,
} from './config.mjs';
import {
  absorbDamage,
  buildWaveQueue,
  getArmorMaxDurability,
  getBossFanAngles,
  getBossRingAngles,
  getComboMultiplier,
  getDifficulty,
  getEnemyStats,
  getMaxHealth,
  getMoveSpeed,
  getRepairQuote,
  getUpgradeCost,
  getWaveSpec,
  getWeaponStats,
} from './balance.mjs';
import {
  clamp,
  createRng,
  distance,
  distanceSq,
  firstBarrierHitT,
  hasLineOfSight,
  moveWithBarriers,
  normalizeVector,
  raycastDistance,
  segmentCircleHitT,
  segmentRectHitT,
} from './math.mjs';
import {
  createArena,
  findNearbyPosition,
  findOpenPosition,
  isSpawnPositionValid,
} from './world.mjs';

const UPGRADE_BONUSES = {
  damage: 0.18,
  fireRate: 0.12,
  reload: 0.15,
};

export class GameSimulation {
  constructor({ seed = 20261221, onEvent = null, unlockedSkins = ['default'], skin = 'default' } = {}) {
    this.listeners = new Set();
    if (typeof onEvent === 'function') this.listeners.add(onEvent);
    this.baseSeed = seed;
    this.rng = createRng(seed);
    this.nextId = 1;
    this.status = 'idle';
    this._setupFreshState('normal', unlockedSkins, skin, seed);
  }

  onEvent(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  _emit(type, payload = {}) {
    const event = { type, ...payload };
    for (const listener of this.listeners) listener(event);
  }

  _setupFreshState(difficultyId, unlockedSkins = ['default'], skin = 'default', seed) {
    this.rng = createRng(seed);
    this.nextId = 1;
    this.difficultyId = DIFFICULTIES[difficultyId] ? difficultyId : 'normal';
    this.worldSize = WORLD_SIZE;

    const arena = createArena(this.rng, this.worldSize);
    this.barriers = arena.barriers;
    this.enemies = [];
    this.bullets = [];
    this.enemyBullets = [];
    this.coinDrops = [];
    this.medkits = [];
    this.particles = [];
    this.effects = [];

    // Открытые скины — набор, а не один флаг: 'default' доступен всегда.
    const unlocked = new Set(['default']);
    for (const id of Array.isArray(unlockedSkins) ? unlockedSkins : []) {
      if (SKINS[id]) unlocked.add(id);
    }
    this.unlockedSkins = unlocked;
    this.profileCrossbowUnlocked = unlocked.has('creeper');
    const activeSkin = unlocked.has(skin) ? skin : 'default';

    const center = this.worldSize / 2;
    this.player = {
      x: center,
      y: center,
      prevX: center,
      prevY: center,
      radius: PLAYER.radius,
      health: PLAYER.baseMaxHealth,
      maxHealth: PLAYER.baseMaxHealth,
      direction: -Math.PI / 2,
      knockVx: 0,
      knockVy: 0,
      velX: 0,
      velY: 0,
      invulnerableTimer: 1.5,
      timeSinceHit: 99,
      skin: activeSkin,
    };

    this.upgrades = Object.fromEntries(UPGRADE_ORDER.map((key) => [key, 0]));
    // Стартовый набор надетого скина: оружие чужого скина в забеге не появляется.
    this.ownedWeapons = new Set([starterWeaponForSkin(activeSkin)]);
    this.ammo = Object.fromEntries(WEAPON_ORDER.map((id) => [id, WEAPONS[id].clipSize]));
    this.currentWeapon = starterWeaponForSkin(activeSkin);
    this.reload = { active: false, weaponId: null, progress: 0 };
    this.weaponCooldown = 0;

    this.armorOwned = new Set();
    this.armorDurability = Object.fromEntries(
      ARMOR_ORDER.map((id) => [id, 0]),
    );
    this.currentArmor = 'none';

    this.coins = 0;
    this.score = 0;
    this.kills = 0;
    this.comboCount = 0;
    this.comboTimer = 0;
    this.comboMultiplier = 1;
    this.infiniteCoins = false;
    this.assisted = false;
    this.usedPromoCodes = new Set();

    this.wave = 1;
    this.waveSpec = getWaveSpec(1, this.difficultyId);
    this.waveState = {
      phase: 'break',
      timer: INITIAL_BREAK_TIME,
      duration: INITIAL_BREAK_TIME,
      lastReward: null,
    };
    this.spawnQueue = [];
    this.spawnTimer = 0;
    this.supplyTimer = PLAYER.supplyInterval;
    this.time = 0;
    this.recoil = 0;
    this.aimTargetId = null;

    for (let i = 0; i < PLAYER.initialMedkits; i += 1) this.spawnMedkit();
  }

  /** Начинает новый забег с полностью чистым состоянием. */
  startRun({
    difficultyId = 'normal',
    crossbowUnlocked = false,
    unlockedSkins = null,
    skin = 'default',
    seed = Math.floor(Math.random() * 0x7fffffff),
  } = {}) {
    const unlocked = Array.isArray(unlockedSkins)
      ? unlockedSkins
      : crossbowUnlocked
        ? ['default', 'creeper']
        : ['default'];
    this._setupFreshState(difficultyId, unlocked, skin, seed);
    this.status = 'running';
    this._emit('runStart', { wave: this.wave, difficultyId: this.difficultyId });
  }

  returnToMenu() {
    this._setupFreshState(
      this.difficultyId,
      [...this.unlockedSkins],
      this.player.skin,
      Math.floor(Math.random() * 0x7fffffff),
    );
    this.status = 'idle';
  }

  getWeaponStats(id = this.currentWeapon) {
    return getWeaponStats(id, this.upgrades);
  }

  getEquippedArmor() {
    const id = this.currentArmor;
    const def = ARMORS[id] || ARMORS.none;
    const max = getArmorMaxDurability(id, this.upgrades.armor);
    return {
      id,
      name: def.name,
      color: def.color,
      current: id === 'none' ? 0 : clamp(this.armorDurability[id] || 0, 0, max),
      max,
      speedModifier: def.speedModifier,
    };
  }

  getCurrentMoveSpeed() {
    return getMoveSpeed(this.upgrades, this.currentArmor);
  }

  remainingEnemies() {
    return this.spawnQueue.length + this.enemies.reduce((sum, e) => sum + (e.dead ? 0 : 1), 0);
  }

  canAfford(cost) {
    return this.infiniteCoins || this.coins >= cost;
  }

  _spendCoins(cost) {
    if (!this.canAfford(cost)) return false;
    if (!this.infiniteCoins) this.coins = Math.max(0, this.coins - cost);
    return true;
  }

  // ─────────────────────────── Оружие, стрельба и перезарядка ───────────────────────────

  /** Все слоты надетого скина (купленные и нет): чужое оружие не показывается. */
  weaponsForCurrentSkin() {
    return weaponsForSkin(this.player.skin);
  }

  /** Купленные оружия надетого скина — именно по ним крутится колесо/ Q / E. */
  ownedWeaponsForCurrentSkin() {
    return this.weaponsForCurrentSkin().filter((id) => this.ownedWeapons.has(id));
  }

  switchWeapon(weaponId) {
    const def = WEAPONS[weaponId];
    if (!def || def.skin !== this.player.skin || !this.ownedWeapons.has(weaponId)) return false;
    if (this.currentWeapon === weaponId) return true;
    this.currentWeapon = weaponId;
    this.reload.active = false;
    this.reload.weaponId = null;
    this.reload.progress = 0;
    this.weaponCooldown = Math.max(this.weaponCooldown, 0.15);
    this._emit('weaponSwitch', { weaponId });
    return true;
  }

  cycleWeapon(direction = 1) {
    const owned = this.ownedWeaponsForCurrentSkin();
    if (owned.length === 0) return false;
    const currentIndex = Math.max(0, owned.indexOf(this.currentWeapon));
    const step = direction >= 0 ? 1 : -1;
    const nextIndex = (currentIndex + step + owned.length) % owned.length;
    return this.switchWeapon(owned[nextIndex]);
  }

  buyOrEquipWeapon(weaponId) {
    const def = WEAPONS[weaponId];
    if (!def) return { ok: false, message: 'Оружие не найдено.' };

    // Сначала скин, потом владение: купленное оружие чужого скина не экипируется.
    if (def.skin !== this.player.skin) {
      return {
        ok: false,
        reason: 'skin-mismatch',
        message: `«${def.name}» — оружие скина «${SKINS[def.skin]?.name || def.skin}». Надень этот скин, чтобы купить его.`,
      };
    }

    if (this.ownedWeapons.has(weaponId)) {
      this.switchWeapon(weaponId);
      return { ok: true, message: `${def.name}: выбрано.` };
    }

    if (!this.unlockedSkins.has(def.skin)) {
      return {
        ok: false,
        reason: 'skin-locked',
        message: `Скин «${SKINS[def.skin]?.name || def.skin}» ещё не открыт.`,
      };
    }

    // Стартовое оружие скина выдаётся вместе со скином, а не продаётся.
    if (def.cost === null || def.cost === undefined) {
      return { ok: false, message: `${def.name} уже должно быть в стартовом наборе скина.` };
    }

    const cost = def.cost;
    if (!this.canAfford(cost)) {
      return {
        ok: false,
        message: `Не хватает ${Math.max(0, cost - this.coins)} монет на «${def.name}».`,
      };
    }

    if (!this._spendCoins(cost)) return { ok: false, message: 'Недостаточно монет.' };
    this.ownedWeapons.add(weaponId);
    this.ammo[weaponId] = def.clipSize;
    this.switchWeapon(weaponId);
    this._emit('purchase', { itemType: 'weapon', itemId: weaponId });
    return { ok: true, message: `Куплено: ${def.name}!` };
  }

  /** Открывает скин навсегда (в рамках профиля) и при желании надевает его. Возвращает true, если скин был закрыт. */
  unlockSkin(skinId, { equip = true } = {}) {
    if (!SKINS[skinId]) return false;
    const wasUnlocked = this.unlockedSkins.has(skinId);
    this.unlockedSkins.add(skinId);
    this.profileCrossbowUnlocked = this.unlockedSkins.has('creeper');
    const starter = starterWeaponForSkin(skinId);
    if (!this.ownedWeapons.has(starter)) {
      this.ownedWeapons.add(starter);
      this.ammo[starter] = WEAPONS[starter].clipSize;
    }
    if (equip && this.setPlayerSkin(skinId)) {
      this.switchWeapon(starter);
    }
    return !wasUnlocked;
  }

  /** Легаси-алиас: раньше открытие арбалета и скина крипера было одной кнопкой. */
  unlockCrossbow(options = {}) {
    return this.unlockSkin('creeper', options);
  }

  startReload() {
    if (this.status !== 'running' || this.reload.active) return false;
    const stats = this.getWeaponStats();
    if ((this.ammo[this.currentWeapon] ?? 0) >= stats.clipSize) return false;
    this.reload.active = true;
    this.reload.weaponId = this.currentWeapon;
    this.reload.progress = 0;
    this._emit('reload', { weaponId: this.currentWeapon });
    return true;
  }

  /**
   * Единственная точка выстрела. Проверяет кулдаун, перезарядку и патроны — нельзя обойти
   * скорострельность частыми тапами или переключением оружия.
   */
  tryShoot(angle = this.player.direction) {
    if (this.status !== 'running') return false;
    const stats = this.getWeaponStats();
    if (this.weaponCooldown > 0 || this.reload.active) return false;

    const ammoNow = this.ammo[this.currentWeapon] ?? 0;
    if (ammoNow <= 0) {
      this.startReload();
      return false;
    }

    this.ammo[this.currentWeapon] = ammoNow - 1;
    this.weaponCooldown = stats.interval;
    this.player.direction = angle;
    this.recoil = stats.type === 'rocket' ? 1.5 : 1;

    const clearMuzzle = raycastDistance(
      this.player.x,
      this.player.y,
      angle,
      stats.muzzleOffset,
      this.barriers,
      stats.bulletRadius,
    );
    const muzzleDist = Math.max(6, clearMuzzle);
    const muzzleX = this.player.x + Math.cos(angle) * muzzleDist;
    const muzzleY = this.player.y + Math.sin(angle) * muzzleDist;

    for (let i = 0; i < stats.pellets; i += 1) {
      if (this.bullets.length >= PLAYER.maxBullets) break;
      const shotAngle = angle + (this.rng() * 2 - 1) * stats.spread;
      this.bullets.push({
        id: this.nextId++,
        x: muzzleX,
        y: muzzleY,
        prevX: muzzleX,
        prevY: muzzleY,
        vx: Math.cos(shotAngle) * stats.projectileSpeed,
        vy: Math.sin(shotAngle) * stats.projectileSpeed,
        radius: stats.bulletRadius,
        damage: stats.damage,
        color: stats.color,
        type: stats.type,
        weaponId: this.currentWeapon,
        life: stats.range / stats.projectileSpeed,
        maxRange: stats.range,
        traveled: 0,
        explosionRadius: stats.explosionRadius || 0,
        innerRadius: stats.innerRadius || 0,
        minDamageMultiplier: stats.minDamageMultiplier,
        falloffStart: stats.falloffStart,
        pierceLeft: stats.pierce || 0,
        knockback: stats.knockback || 0,
        hitIds: new Set(),
      });
    }

    this._addParticles(muzzleX, muzzleY, stats.color, stats.type === 'rocket' ? 10 : 4, 50, 190, 0.08, 0.2);
    this._emit('shot', {
      weaponId: this.currentWeapon,
      weaponType: stats.type,
      x: muzzleX,
      y: muzzleY,
      angle,
    });

    if (this.ammo[this.currentWeapon] <= 0) this.startReload();
    return true;
  }

  /**
   * Автоприцел для тач-управления и пробела: сначала ближайшая видимая цель (не за укрытием),
   * при отсутствии — близкая цель за углом. Небольшая прилипкость убирает дёрганье между двумя целями.
   */
  findAutoTarget(rangeLimit = PLAYER.autoAimRange) {
    let bestVisible = null;
    let bestVisibleDist = Infinity;
    let bestCloseHidden = null;
    let bestCloseHiddenDist = Infinity;
    const closeFallbackRange = Math.min(420, rangeLimit);

    for (const enemy of this.enemies) {
      if (enemy.dead) continue;
      const d = distance(this.player.x, this.player.y, enemy.x, enemy.y);
      if (d > rangeLimit) continue;
      // Дальняя цель не улучшит ни видимую, ни скрытую резервную — экономим рейкаст.
      if (d >= bestVisibleDist && (d > closeFallbackRange || d >= bestCloseHiddenDist)) continue;
      const visible = hasLineOfSight(this.player, enemy, this.barriers);
      if (visible && d < bestVisibleDist) {
        bestVisible = enemy;
        bestVisibleDist = d;
      } else if (!visible && d <= closeFallbackRange && d < bestCloseHiddenDist) {
        bestCloseHidden = enemy;
        bestCloseHiddenDist = d;
      }
    }

    let chosen = bestVisible || bestCloseHidden;
    const current = this.enemies.find((e) => e.id === this.aimTargetId && !e.dead);
    if (current && chosen && current.id !== chosen.id) {
      const currentDist = distance(this.player.x, this.player.y, current.x, current.y);
      const currentUsable =
        currentDist <= rangeLimit &&
        (hasLineOfSight(this.player, current, this.barriers)
          ? true
          : !bestVisible && currentDist <= closeFallbackRange);
      if (currentUsable && currentDist <= distance(this.player.x, this.player.y, chosen.x, chosen.y) * 1.25) {
        chosen = current;
      }
    }

    this.aimTargetId = chosen ? chosen.id : null;
    return chosen;
  }

  // ─────────────────────────── Броня и улучшения ───────────────────────────

  buyOrEquipArmor(armorId) {
    if (!ARMORS[armorId] || armorId === 'none') {
      return { ok: false, message: 'Такой брони нет.' };
    }

    if (this.armorOwned.has(armorId)) {
      this.currentArmor = armorId;
      this._emit('armorEquip', { armorId });
      const max = getArmorMaxDurability(armorId, this.upgrades.armor);
      return {
        ok: true,
        message: `Экипировано: ${ARMORS[armorId].name} (${this.armorDurability[armorId]}/${max}).`,
      };
    }

    const cost = ARMORS[armorId].cost;
    if (!this.canAfford(cost)) {
      return {
        ok: false,
        message: `Не хватает ${Math.max(0, cost - this.coins)} монет на «${ARMORS[armorId].name}».`,
      };
    }

    this._spendCoins(cost);
    this.armorOwned.add(armorId);
    this.armorDurability[armorId] = getArmorMaxDurability(armorId, this.upgrades.armor);
    this.currentArmor = armorId;
    this._emit('purchase', { itemType: 'armor', itemId: armorId });
    return { ok: true, message: `Куплено и экипировано: ${ARMORS[armorId].name}!` };
  }

  unequipArmor() {
    if (this.currentArmor === 'none') return false;
    this.currentArmor = 'none';
    this._emit('armorEquip', { armorId: 'none' });
    return true;
  }

  repairArmor(armorId) {
    if (!this.armorOwned.has(armorId) || !ARMORS[armorId]) {
      return { ok: false, message: 'Сначала нужно купить эту броню.' };
    }
    const quote = getRepairQuote(armorId, this.armorDurability[armorId], this.upgrades.armor);
    if (quote.missing === 0) return { ok: false, message: 'Прочность брони уже полная.' };
    if (!this.canAfford(quote.cost)) {
      return { ok: false, message: `Для ремонта не хватает ${quote.cost - this.coins} монет.` };
    }

    this._spendCoins(quote.cost);
    this.armorDurability[armorId] = quote.max;
    this._emit('repair', { armorId, cost: quote.cost });
    return { ok: true, message: `${ARMORS[armorId].name} восстановлена до ${quote.max}!` };
  }

  buyUpgrade(upgradeId) {
    const def = UPGRADES[upgradeId];
    if (!def || !UPGRADE_ORDER.includes(upgradeId)) {
      return { ok: false, message: 'Неизвестное улучшение.' };
    }
    const currentLevel = this.upgrades[upgradeId];
    const cost = getUpgradeCost(upgradeId, currentLevel);
    if (cost === null || currentLevel >= def.maxLevel) {
      return { ok: false, message: 'Достигнут максимальный уровень.' };
    }
    if (!this.canAfford(cost)) {
      return { ok: false, message: `Не хватает ${Math.max(0, cost - this.coins)} монет.` };
    }

    const oldHealthMax = getMaxHealth(this.upgrades.health);
    const oldArmorMax = Object.fromEntries(
      ARMOR_ORDER.map((id) => [id, getArmorMaxDurability(id, this.upgrades.armor)]),
    );

    this._spendCoins(cost);
    this.upgrades[upgradeId] = currentLevel + 1;

    const newHealthMax = getMaxHealth(this.upgrades.health);
    this.player.maxHealth = newHealthMax;
    if (newHealthMax > oldHealthMax) {
      this.player.health = Math.min(newHealthMax, this.player.health + (newHealthMax - oldHealthMax));
    }

    for (const id of ARMOR_ORDER) {
      const newMax = getArmorMaxDurability(id, this.upgrades.armor);
      const delta = newMax - oldArmorMax[id];
      if (delta > 0) {
        this.armorDurability[id] = Math.min(newMax, (this.armorDurability[id] || 0) + delta);
      }
    }

    this._emit('upgrade', { upgradeId, level: this.upgrades[upgradeId] });
    return {
      ok: true,
      message: `${def.name} — уровень ${this.upgrades[upgradeId]}!`,
    };
  }

  /** Надевает открытый скин. Оружие чужого скина скрывается, в руки берётся стартовое. */
  setPlayerSkin(skin) {
    if (!SKINS[skin] || !this.unlockedSkins.has(skin)) return false;
    if (this.player.skin === skin) return true;
    this.player.skin = skin;
    this.reload.active = false;
    this.reload.weaponId = null;
    this.reload.progress = 0;
    const starter = starterWeaponForSkin(skin);
    if (!this.ownedWeapons.has(starter)) {
      this.ownedWeapons.add(starter);
      this.ammo[starter] = WEAPONS[starter].clipSize;
    }
    if (this.currentWeapon !== starter) this.currentWeapon = starter;
    this._emit('skinChange', { skin, weaponId: this.currentWeapon });
    return true;
  }

  /** Перебор открытых скинов по кругу (клавиша K / HUD-кнопка). */
  cycleSkin(direction = 1) {
    const unlocked = SKIN_ORDER.filter((id) => this.unlockedSkins.has(id));
    if (unlocked.length < 2) return false;
    const currentIndex = Math.max(0, unlocked.indexOf(this.player.skin));
    const step = direction >= 0 ? 1 : -1;
    return this.setPlayerSkin(unlocked[(currentIndex + step + unlocked.length) % unlocked.length]);
  }

  applyPromoCode(rawCode) {
    if (this.status !== 'running') return { ok: false, message: 'Коды работают во время забега.' };
    const code = String(rawCode || '').trim().toLowerCase();
    if (!code) return { ok: false, message: 'Введите код.' };
    if (this.usedPromoCodes.has(code)) {
      return { ok: false, message: 'Этот код уже активирован в текущем забеге.' };
    }

    let result;
    switch (code) {
      case 'free':
        this.coins += 50;
        result = { ok: true, message: 'Код применён: +50 монет!' };
        break;
      case '548':
        this.coins += 90;
        result = { ok: true, message: 'Код применён: +90 монет!' };
        break;
      case '3665885242':
        this.infiniteCoins = true;
        this.assisted = true;
        result = {
          ok: true,
          message: '∞ монет на этот забег! Режим песочницы: рекорд не сохраняется.',
        };
        break;
      case 'промокод':
        result = { ok: true, message: 'Ты что, гений? 😄' };
        break;
      case 'minecraft':
        this.unlockSkin('creeper', { equip: true });
        result = {
          ok: true,
          crossbowUnlocked: true,
          skinUnlocked: 'creeper',
          message: 'Получены скин «Крипер» и его оружие. Скин останется доступен в новых забегах.',
        };
        break;
      default:
        return { ok: false, message: 'Такого кода нет.' };
    }

    this.usedPromoCodes.add(code);
    this._emit('promo', { code, ok: true });
    return result;
  }

  // ─────────────────────────── Волны и спавн ───────────────────────────

  startWave() {
    if (this.status !== 'running' || this.waveState.phase !== 'break') return false;
    this._beginWave(this.wave);
    return true;
  }

  _beginWave(waveNumber) {
    this.wave = waveNumber;
    this.waveSpec = getWaveSpec(waveNumber, this.difficultyId);
    this.spawnQueue = buildWaveQueue(waveNumber, this.difficultyId, this.rng);
    this.waveState.phase = 'active';
    this.waveState.timer = 0;
    this.waveState.duration = 0;
    this.spawnTimer = 0.35;
    this._emit('waveStart', {
      wave: waveNumber,
      total: this.spawnQueue.length,
      isBossWave: this.waveSpec.isBossWave,
    });
  }

  spawnEnemy(kind = 'grunt', position = null, options = {}) {
    if (!ENEMY_TYPES[kind]) kind = 'grunt';
    const stats = getEnemyStats(kind, this.wave, this.difficultyId);
    const labels = ENEMY_LABELS[kind] || ENEMY_LABELS.grunt;
    const variant = Math.floor(this.rng() * labels.length) % labels.length;

    let pos = position;
    if (!pos) {
      pos = findOpenPosition({
        random: this.rng,
        barriers: this.barriers,
        worldSize: this.worldSize,
        radius: stats.radius + 3,
        playerX: this.player.x,
        playerY: this.player.y,
        minPlayerDistance: kind === 'boss' ? WAVE_RULES.bossSpawnMinDistance : WAVE_RULES.spawnMinDistance,
        preferredDistance: kind === 'boss' ? WAVE_RULES.bossSpawnRing : WAVE_RULES.spawnRingDistance,
        ringSpread: WAVE_RULES.spawnRingSpread,
        ringMode: true,
        attempts: 70,
      });
    }

    const label = labels[variant];
    const spawnDuration = options.spawnDuration ?? (kind === 'boss' ? WAVE_RULES.bossPortalTime : WAVE_RULES.spawnPortalTime);
    const enemy = {
      id: this.nextId++,
      kind,
      name: stats.name,
      isBoss: kind === 'boss',
      behavior: stats.behavior,
      variant,
      label,
      labelLines: label.split('\n'),
      x: pos.x,
      y: pos.y,
      radius: stats.radius,
      visualSize: stats.visualSize,
      speed: stats.speed,
      health: stats.maxHealth,
      maxHealth: stats.maxHealth,
      damage: stats.damage,
      attackCooldown: stats.attackCooldown,
      attackTimer: 0.25 + this.rng() * 0.35,
      projectileDamage: stats.projectileDamage || 0,
      projectileSpeed: stats.projectileSpeed || 300,
      shootCooldown: stats.shootCooldown || 2.5,
      shootTimer: kind === 'boss'
        ? Math.max(1.2, stats.shootCooldown * 0.65)
        : (stats.shootCooldown || 2.2) * (0.65 + this.rng() * 0.45),
      windup: 0,
      windupDuration: stats.windupTime || 0,
      preferredRange: stats.preferredRange || 350,
      aimAngle: 0,
      pattern: 0,
      ringOffset: 0,
      summoned: false,
      coins: stats.coins,
      scoreValue: stats.scoreValue,
      knockResist: stats.knockResist || 0,
      weave: stats.weave || 0,
      knockVx: 0,
      knockVy: 0,
      phase: this.rng() * Math.PI * 2,
      strafeDir: this.rng() < 0.5 ? -1 : 1,
      strafeTimer: 1.5 + this.rng() * 2,
      stuckTime: 0,
      spawnTimer: spawnDuration,
      spawnDuration: Math.max(0.01, spawnDuration),
      flash: 0,
      dead: false,
      prevX: pos.x,
      prevY: pos.y,
    };

    this.enemies.push(enemy);
    if (kind === 'boss') {
      this._emit('bossSpawn', { x: enemy.x, y: enemy.y, label });
    }
    return enemy;
  }

  spawnMedkit(position = null) {
    const pos = position || findOpenPosition({
      random: this.rng,
      barriers: this.barriers,
      worldSize: this.worldSize,
      radius: 16,
      playerX: this.player.x,
      playerY: this.player.y,
      minPlayerDistance: 180,
      ringMode: false,
      attempts: 80,
    });
    const medkit = {
      id: this.nextId++,
      x: pos.x,
      y: pos.y,
      prevX: pos.x,
      prevY: pos.y,
      heal: PLAYER.medkitHeal,
      radius: 14,
    };
    this.medkits.push(medkit);
    return medkit;
  }

  // ─────────────────────────── Главный шаг симуляции ───────────────────────────

  update(dt, input = {}) {
    if (this.status !== 'running') return;
    const step = clamp(Number(dt) || 0, 0, 0.1);
    if (step <= 0) return;

    // Позиции до шага — для плавной интерполяции рендера между фиксированными шагами.
    this.player.prevX = this.player.x;
    this.player.prevY = this.player.y;
    for (const enemy of this.enemies) {
      enemy.prevX = enemy.x;
      enemy.prevY = enemy.y;
    }
    for (const coin of this.coinDrops) {
      coin.prevX = coin.x;
      coin.prevY = coin.y;
    }

    this.time += step;
    this._updatePlayerTimers(step);
    this._updatePlayer(step, input);
    this._updatePlayerBullets(step);
    this._cleanupDeadEnemies();
    this._checkWaveCompletion();
    if (this.status !== 'running') return;

    this._updateEnemyBullets(step);
    if (this.status !== 'running') return;

    this._updateEnemies(step);
    if (this.status !== 'running') return;

    this._updatePickups(step);
    this._updateWave(step);
    this._cleanupDeadEnemies();
    this._updateEffects(step);
  }

  _updatePlayerTimers(dt) {
    this.weaponCooldown = Math.max(0, this.weaponCooldown - dt);
    this.player.invulnerableTimer = Math.max(0, this.player.invulnerableTimer - dt);
    this.player.timeSinceHit += dt;
    this.recoil *= Math.exp(-16 * dt);

    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.comboTimer = 0;
        this.comboCount = 0;
        this.comboMultiplier = 1;
      }
    }

    if (this.player.timeSinceHit >= PLAYER.regenDelay && this.player.health < this.player.maxHealth) {
      this.player.health = Math.min(
        this.player.maxHealth,
        this.player.health + PLAYER.regenPerSecond * dt,
      );
    }
  }

  _updatePlayer(dt, input) {
    const player = this.player;
    const weaponStats = this.getWeaponStats();

    if (this.reload.active) {
      if (this.reload.weaponId !== this.currentWeapon) {
        this.reload.active = false;
        this.reload.progress = 0;
      } else {
        this.reload.progress += dt / Math.max(0.1, weaponStats.reloadTime);
        if (this.reload.progress >= 1) {
          this.reload.active = false;
          this.reload.progress = 0;
          this.ammo[this.currentWeapon] = weaponStats.clipSize;
          this._emit('reloadComplete', { weaponId: this.currentWeapon });
        }
      }
    }

    const move = normalizeVector(Number(input.moveX) || 0, Number(input.moveY) || 0);
    const shootingNow = Boolean(input.shoot);
    const speed =
      this.getCurrentMoveSpeed() * (shootingNow ? weaponStats.moveMultiplier : 1);

    const beforeMoveX = player.x;
    const beforeMoveY = player.y;
    const moved = moveWithBarriers(
      player.x,
      player.y,
      player.radius,
      move.x * speed * dt + player.knockVx * dt,
      move.y * speed * dt + player.knockVy * dt,
      this.barriers,
      this.worldSize,
      2,
    );
    player.x = moved.x;
    player.y = moved.y;
    const instantVx = (player.x - beforeMoveX) / dt;
    const instantVy = (player.y - beforeMoveY) / dt;
    player.velX = player.velX * 0.45 + instantVx * 0.55;
    player.velY = player.velY * 0.45 + instantVy * 0.55;
    player.knockVx *= Math.exp(-11 * dt);
    player.knockVy *= Math.exp(-11 * dt);

    if (input.aimMode === 'pointer' && Number.isFinite(input.aimWorldX) && Number.isFinite(input.aimWorldY)) {
      player.direction = Math.atan2(input.aimWorldY - player.y, input.aimWorldX - player.x);
    } else {
      const target = this.findAutoTarget();
      if (target) {
        player.direction = Math.atan2(target.y - player.y, target.x - player.x);
      } else if (move.length > 0.12) {
        player.direction = Math.atan2(move.y, move.x);
      }
    }

    if (shootingNow) this.tryShoot(player.direction);
  }

  // ─────────────────────────── Пули игрока и взрывы ───────────────────────────

  _updatePlayerBullets(dt) {
    for (let i = this.bullets.length - 1; i >= 0; i -= 1) {
      const bullet = this.bullets[i];
      bullet.prevX = bullet.x;
      bullet.prevY = bullet.y;
      const dx = bullet.vx * dt;
      const dy = bullet.vy * dt;
      const segLength = Math.hypot(dx, dy);
      const endX = bullet.x + dx;
      const endY = bullet.y + dy;

      const wallT = firstBarrierHitT(
        bullet.x,
        bullet.y,
        endX,
        endY,
        this.barriers,
        bullet.radius * 0.85,
      );
      const maxHitT = wallT === null ? 1 : wallT;
      const hits = [];

      const segMinX = Math.min(bullet.x, endX);
      const segMaxX = Math.max(bullet.x, endX);
      const segMinY = Math.min(bullet.y, endY);
      const segMaxY = Math.max(bullet.y, endY);
      for (const enemy of this.enemies) {
        if (enemy.dead || bullet.hitIds.has(enemy.id)) continue;
        const reach = enemy.radius + bullet.radius;
        // Быстрый отсев по габаритам: сегмент пули не доходит до круга врага.
        if (
          enemy.x + reach < segMinX || enemy.x - reach > segMaxX ||
          enemy.y + reach < segMinY || enemy.y - reach > segMaxY
        ) continue;
        const t = segmentCircleHitT(
          bullet.x,
          bullet.y,
          endX,
          endY,
          enemy.x,
          enemy.y,
          reach,
        );
        if (t !== null && t <= maxHitT + 1e-6) hits.push({ enemy, t });
      }
      hits.sort((a, b) => a.t - b.t);

      let consumed = false;
      for (const { enemy, t } of hits) {
        if (enemy.dead) continue;
        const hitX = bullet.x + dx * t;
        const hitY = bullet.y + dy * t;

        if (bullet.type === 'rocket') {
          this._explode(hitX, hitY, bullet);
          this.bullets.splice(i, 1);
          consumed = true;
          break;
        }

        const rangeRatio = (bullet.traveled + segLength * t) / Math.max(1, bullet.maxRange);
        const falloffSpan = Math.max(0.001, 1 - bullet.falloffStart);
        const falloffProgress =
          bullet.falloffStart >= 1
            ? 0
            : clamp((rangeRatio - bullet.falloffStart) / falloffSpan, 0, 1);
        const damageFactor = 1 - (1 - bullet.minDamageMultiplier) * falloffProgress;
        const shotAngle = Math.atan2(bullet.vy, bullet.vx);
        this._damageEnemy(
          enemy,
          bullet.damage * damageFactor,
          Math.cos(shotAngle) * bullet.knockback,
          Math.sin(shotAngle) * bullet.knockback,
        );
        bullet.hitIds.add(enemy.id);
        this._addParticles(hitX, hitY, bullet.color, 4, 40, 150, 0.1, 0.24);
        this._emit('enemyHit', { x: hitX, y: hitY, heavy: bullet.type === 'bolt', damage: bullet.damage });

        // Запас пробития хранится на самой пуле между кадрами, иначе арбалет летит сквозь всех!
        if (bullet.pierceLeft > 0) {
          bullet.pierceLeft -= 1;
        } else {
          this.bullets.splice(i, 1);
          consumed = true;
          break;
        }
      }

      if (consumed) continue;

      if (wallT !== null && wallT < 1) {
        const hitX = bullet.x + dx * wallT;
        const hitY = bullet.y + dy * wallT;
        if (bullet.type === 'rocket') {
          this._explode(hitX, hitY, bullet);
        } else {
          this._addParticles(hitX, hitY, bullet.color, 3, 30, 110, 0.08, 0.2);
        }
        this.bullets.splice(i, 1);
        continue;
      }

      bullet.x = endX;
      bullet.y = endY;
      bullet.traveled += segLength;
      bullet.life -= dt;
      if (bullet.life <= 0 || bullet.x <= 0 || bullet.x >= this.worldSize || bullet.y <= 0 || bullet.y >= this.worldSize) {
        const finishX = clamp(bullet.x, 1, this.worldSize - 1);
        const finishY = clamp(bullet.y, 1, this.worldSize - 1);
        if (bullet.type === 'rocket') this._explode(finishX, finishY, bullet);
        this.bullets.splice(i, 1);
      }
    }
  }

  _explode(x, y, bullet) {
    this._pushEffect({
      type: 'explosion',
      x,
      y,
      radius: bullet.explosionRadius || 130,
      age: 0,
      duration: 0.42,
    });
    this._addParticles(x, y, '#ff7b29', 22, 80, 340, 0.25, 0.65, true);
    this._emit('explosion', { x, y, radius: bullet.explosionRadius || 130 });

    const inner = bullet.innerRadius || 0;
    const outer = bullet.explosionRadius || 130;
    const minFactor = bullet.minDamageMultiplier ?? 0.38;
    const blastOrigin = { x, y };

    for (const enemy of this.enemies) {
      if (enemy.dead) continue;
      const d = distance(x, y, enemy.x, enemy.y);
      if (d - enemy.radius > outer) continue;
      // Укрытие защищает от ударной волны, а лазейки взрыва обходятся честно.
      if (!hasLineOfSight(blastOrigin, enemy, this.barriers)) continue;

      const falloff =
        d <= inner || outer <= inner
          ? 1
          : 1 - (1 - minFactor) * clamp((d - inner) / (outer - inner), 0, 1);
      const awayAngle = Math.atan2(enemy.y - y, enemy.x - x);
      const impulse = bullet.knockback || 620;
      const hpBefore = enemy.health;
      this._damageEnemy(
        enemy,
        bullet.damage * falloff,
        Math.cos(awayAngle) * impulse,
        Math.sin(awayAngle) * impulse,
      );
      const dealt = Math.round(hpBefore - enemy.health);
      if (dealt > 0) {
        this._emit('enemyHit', {
          x: enemy.x,
          y: enemy.y,
          damage: dealt,
          heavy: true,
          explosion: true,
        });
      }
    }
  }

  _damageEnemy(enemy, amount, knockVx = 0, knockVy = 0) {
    if (enemy.dead) return false;
    enemy.health = Math.max(0, enemy.health - Math.max(0, amount));
    enemy.flash = 0.11;
    const resist = 1 - (enemy.knockResist || 0);
    enemy.knockVx += knockVx * resist;
    enemy.knockVy += knockVy * resist;
    const knockSpeed = Math.hypot(enemy.knockVx, enemy.knockVy);
    if (knockSpeed > 900) {
      enemy.knockVx = (enemy.knockVx / knockSpeed) * 900;
      enemy.knockVy = (enemy.knockVy / knockSpeed) * 900;
    }

    if (enemy.health <= 0) {
      this._killEnemy(enemy);
      return true;
    }
    return false;
  }

  _killEnemy(enemy) {
    if (enemy.dead) return;
    enemy.dead = true;
    this.kills += 1;
    this.comboCount += 1;
    this.comboTimer = PLAYER.comboTimeout;
    this.comboMultiplier = getComboMultiplier(this.comboCount);

    const gainedScore = Math.round(enemy.scoreValue * this.comboMultiplier);
    this.score += gainedScore;

    // Сумма монет из выпавших монет всегда точно равна награде врага.
    const dropCount = enemy.isBoss ? 5 : 1;
    let remainingCoins = enemy.coins;
    for (let i = 0; i < dropCount; i += 1) {
      const value = i === dropCount - 1
        ? remainingCoins
        : Math.max(1, Math.floor(remainingCoins / (dropCount - i)));
      remainingCoins -= value;
      const angle = enemy.isBoss
        ? (i / dropCount) * Math.PI * 2 + this.rng() * 0.4
        : this.rng() * Math.PI * 2;
      const burst = enemy.isBoss ? 190 : 85;
      this.coinDrops.push({
        id: this.nextId++,
        x: enemy.x,
        y: enemy.y,
        prevX: enemy.x,
        prevY: enemy.y,
        vx: Math.cos(angle) * burst * (0.6 + this.rng() * 0.6),
        vy: Math.sin(angle) * burst * (0.6 + this.rng() * 0.6),
        value,
        radius: 8,
        age: 0,
        magnetized: false,
      });
    }

    const medkitChance = enemy.isBoss ? 1 : enemy.kind === 'tank' ? 0.2 : enemy.kind === 'shooter' ? 0.06 : 0.025;
    if (this.medkits.length < PLAYER.maxMedkitsOnMap && this.rng() < medkitChance) {
      this.spawnMedkit({ x: enemy.x, y: enemy.y });
    }

    this._addParticles(
      enemy.x,
      enemy.y,
      enemy.isBoss ? '#ff5964' : '#ffd166',
      enemy.isBoss ? 38 : 14,
      50,
      enemy.isBoss ? 340 : 230,
      0.25,
      0.65,
      true,
    );
    this._emit('enemyKilled', {
      kind: enemy.kind,
      isBoss: enemy.isBoss,
      x: enemy.x,
      y: enemy.y,
      score: gainedScore,
      combo: this.comboCount,
    });
  }

  _cleanupDeadEnemies() {
    if (this.enemies.some((enemy) => enemy.dead)) {
      this.enemies = this.enemies.filter((enemy) => !enemy.dead);
    }
  }

  // ─────────────────────────── ИИ врагов, враги и стрельба ───────────────────────────

  _updateEnemies(dt) {
    for (const enemy of this.enemies) {
      if (enemy.dead) continue;
      enemy.flash = Math.max(0, enemy.flash - dt);
      enemy.attackTimer = Math.max(0, enemy.attackTimer - dt);

      if (enemy.spawnTimer > 0) {
        enemy.spawnTimer = Math.max(0, enemy.spawnTimer - dt);
        continue;
      }

      const dx = this.player.x - enemy.x;
      const dy = this.player.y - enemy.y;
      const dist = Math.hypot(dx, dy);
      const toPlayerAngle = Math.atan2(dy, dx);

      if (enemy.behavior === 'ranged') {
        this._updateRangedEnemy(enemy, dt, dist, toPlayerAngle);
      } else if (enemy.behavior === 'boss') {
        this._updateBoss(enemy, dt, dist, toPlayerAngle);
      } else {
        const weaveAngle = toPlayerAngle + Math.sin(this.time * 5.5 + enemy.phase) * enemy.weave;
        const contactDistance = enemy.radius + this.player.radius - 2;
        const scale = dist > contactDistance ? 1 : 0;
        this._moveEnemy(enemy, Math.cos(weaveAngle), Math.sin(weaveAngle), scale, dt);
      }

      if (this.status !== 'running') return;
    }

    this._separateEnemies();

    for (const enemy of this.enemies) {
      if (enemy.dead || enemy.spawnTimer > 0) continue;
      const minContact = enemy.radius + this.player.radius + 1;
      if (distanceSq(enemy.x, enemy.y, this.player.x, this.player.y) <= minContact * minContact) {
        if (enemy.attackTimer <= 0) {
          this.damagePlayer(enemy.damage, enemy.x, enemy.y, enemy.label);
          enemy.attackTimer = enemy.attackCooldown;
          if (this.status !== 'running') return;
        }
      }
    }
  }

  _updateRangedEnemy(enemy, dt, dist, toPlayerAngle) {
    enemy.strafeTimer -= dt;
    if (enemy.strafeTimer <= 0) {
      enemy.strafeDir *= -1;
      enemy.strafeTimer = 1.8 + this.rng() * 2.2;
    }

    const los = hasLineOfSight(enemy, this.player, this.barriers);
    const ux = Math.cos(toPlayerAngle);
    const uy = Math.sin(toPlayerAngle);
    const px = -uy;
    const py = ux;

    if (enemy.windup > 0) {
      enemy.windup -= dt;
      const leadTime = (dist / Math.max(1, enemy.projectileSpeed)) * 0.8;
      const targetX = this.player.x + this.player.velX * leadTime;
      const targetY = this.player.y + this.player.velY * leadTime;
      enemy.aimAngle = Math.atan2(targetY - enemy.y, targetX - enemy.x);
      this._moveEnemy(enemy, ux, uy, 0.2, dt);
      if (enemy.windup <= 0) {
        this._fireEnemyProjectile(
          enemy,
          enemy.aimAngle,
          enemy.projectileSpeed,
          enemy.projectileDamage,
          5.5,
          '#ff3d71',
          1100,
        );
        enemy.shootTimer = enemy.shootCooldown * (0.85 + this.rng() * 0.3);
      }
      return;
    }

    enemy.shootTimer -= dt;
    let radialWeight;
    let tangentWeight;
    if (!los) {
      radialWeight = 1.1;
      tangentWeight = 0.75 * enemy.strafeDir;
    } else if (dist > enemy.preferredRange + 60) {
      radialWeight = 0.95;
      tangentWeight = 0.45 * enemy.strafeDir;
    } else if (dist < enemy.preferredRange - 80) {
      radialWeight = -0.95;
      tangentWeight = 0.55 * enemy.strafeDir;
    } else {
      radialWeight = 0.08;
      tangentWeight = 0.95 * enemy.strafeDir;
    }

    const dirX = ux * radialWeight + px * tangentWeight;
    const dirY = uy * radialWeight + py * tangentWeight;
    this._moveEnemy(enemy, dirX, dirY, 1, dt);

    if (enemy.shootTimer <= 0 && dist < 840 && los) {
      enemy.windup = enemy.windupDuration;
      enemy.aimAngle = toPlayerAngle;
    }
  }

  _updateBoss(enemy, dt, dist, toPlayerAngle) {
    if (!enemy.summoned && enemy.health <= enemy.maxHealth * 0.5) {
      enemy.summoned = true;
      this._summonBossMinions(enemy);
    }

    if (enemy.windup > 0) {
      enemy.windup -= dt;
      enemy.ringOffset = enemy.phase + this.time * 0.17;
      const leadTime = (dist / Math.max(1, enemy.projectileSpeed)) * 0.45;
      const targetX = this.player.x + this.player.velX * leadTime;
      const targetY = this.player.y + this.player.velY * leadTime;
      enemy.aimAngle = Math.atan2(targetY - enemy.y, targetX - enemy.x);
      this._moveEnemy(enemy, Math.cos(toPlayerAngle), Math.sin(toPlayerAngle), 0.18, dt);
      if (enemy.windup <= 0) {
        this._fireBossPattern(enemy);
        enemy.pattern = (enemy.pattern + 1) % 2;
        enemy.shootTimer = enemy.shootCooldown * (0.9 + this.rng() * 0.2);
      }
      return;
    }

    enemy.shootTimer -= dt;
    const orbit = dist < 170 ? 0.7 : 0.15;
    const dirX = Math.cos(toPlayerAngle) + -Math.sin(toPlayerAngle) * enemy.strafeDir * orbit;
    const dirY = Math.sin(toPlayerAngle) + Math.cos(toPlayerAngle) * enemy.strafeDir * orbit;
    this._moveEnemy(enemy, dirX, dirY, 1, dt);

    if (enemy.shootTimer <= 0 && dist < 1050) {
      enemy.windup = enemy.windupDuration;
      enemy.aimAngle = toPlayerAngle;
    }
  }

  _fireBossPattern(enemy) {
    if (enemy.pattern === 0) {
      for (const angle of getBossFanAngles(this.wave, enemy.aimAngle)) {
        this._fireEnemyProjectile(
          enemy,
          angle,
          enemy.projectileSpeed * 1.1,
          enemy.projectileDamage,
          6.5,
          '#ff3d71',
          1050,
        );
      }
    } else {
      for (const angle of getBossRingAngles(this.wave, enemy.ringOffset)) {
        this._fireEnemyProjectile(
          enemy,
          angle,
          enemy.projectileSpeed * 0.9,
          Math.max(1, Math.round(enemy.projectileDamage * 0.88)),
          6,
          '#ff3d71',
          1150,
        );
      }
    }
    this._pushEffect({
      type: 'shockRing',
      x: enemy.x,
      y: enemy.y,
      radius: 115,
      age: 0,
      duration: 0.35,
    });
  }

  _summonBossMinions(enemy) {
    for (let i = 0; i < 3; i += 1) {
      const pos = findNearbyPosition({
        random: this.rng,
        barriers: this.barriers,
        worldSize: this.worldSize,
        originX: enemy.x,
        originY: enemy.y,
        radius: ENEMY_TYPES.runner.radius + 3,
        aroundRadius: 105,
        playerX: this.player.x,
        playerY: this.player.y,
        minPlayerDistance: 165,
      });
      this.spawnEnemy('runner', pos, { spawnDuration: 1.0 });
    }
    this._emit('bossSummon', { x: enemy.x, y: enemy.y });
  }

  _fireEnemyProjectile(owner, angle, speed, damage, radius, color, maxDistance) {
    if (this.enemyBullets.length >= PLAYER.maxEnemyBullets) return;
    const originDist = Math.min(
      owner.radius * 0.95,
      Math.max(0, raycastDistance(owner.x, owner.y, angle, owner.radius * 1.2, this.barriers, radius) - 1),
    );
    const x = owner.x + Math.cos(angle) * originDist;
    const y = owner.y + Math.sin(angle) * originDist;
    this.enemyBullets.push({
      id: this.nextId++,
      x,
      y,
      prevX: x,
      prevY: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      radius,
      damage,
      color,
      ownerLabel: owner.label,
      isBossBullet: Boolean(owner.isBoss),
      life: maxDistance / Math.max(1, speed),
    });
    this._emit('enemyShot', { x, y, boss: Boolean(owner.isBoss) });
  }

  _moveEnemy(enemy, desiredX, desiredY, scale, dt) {
    const dir = normalizeVector(desiredX, desiredY);
    const moveDistance = enemy.speed * Math.max(0, scale) * (dir.length > 0 ? Math.min(1, dir.length) : 0) * dt;
    let moveAngle = Math.atan2(dir.y, dir.x);

    if (moveDistance > 0.0001) {
      const baseAngle = Math.atan2(desiredY, desiredX);
      const s = enemy.strafeDir;
      const offsets = [0, s * 0.65, -s * 0.65, s * 1.25, -s * 1.25, s * 1.9, -s * 1.9, Math.PI];
      const probe = Math.max(18, enemy.radius * 1.2, moveDistance * 5);
      moveAngle = baseAngle;
      for (const offset of offsets) {
        const candidateAngle = baseAngle + offset;
        const probeX = enemy.x + Math.cos(candidateAngle) * probe;
        const probeY = enemy.y + Math.sin(candidateAngle) * probe;
        if (!collidesAt(this.barriers, probeX, probeY, enemy.radius + 1)) {
          moveAngle = candidateAngle;
          break;
        }
      }
    }

    const oldX = enemy.x;
    const oldY = enemy.y;
    const moved = moveWithBarriers(
      enemy.x,
      enemy.y,
      enemy.radius,
      Math.cos(moveAngle) * moveDistance + enemy.knockVx * dt,
      Math.sin(moveAngle) * moveDistance + enemy.knockVy * dt,
      this.barriers,
      this.worldSize,
      3,
    );
    enemy.x = moved.x;
    enemy.y = moved.y;

    const actualMove = distance(oldX, oldY, enemy.x, enemy.y);
    if (moveDistance > 0.01 && actualMove < moveDistance * 0.2) {
      enemy.stuckTime += dt;
      if (enemy.stuckTime > 0.32) {
        enemy.strafeDir *= -1;
        enemy.stuckTime = 0;
      }
    } else {
      enemy.stuckTime = Math.max(0, enemy.stuckTime - dt * 2);
    }

    enemy.knockVx *= Math.exp(-12 * dt);
    enemy.knockVy *= Math.exp(-12 * dt);
  }

  _separateEnemies() {
    // Пространственная сетка: раньше каждая пара проверялась O(n^2) с дорогим
    // moveWithBarriers. Ячейка 64px >= макс. диаметра пары (34+27+2), поэтому
    // достаточно соседних ячеек — поведение и результат не меняются.
    const CELL = 64;
    const cells = new Map();
    const keyOf = (x, y) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
    for (const enemy of this.enemies) {
      if (enemy.dead || enemy.spawnTimer > 0) continue;
      const key = keyOf(enemy.x, enemy.y);
      const bucket = cells.get(key);
      if (bucket) bucket.push(enemy);
      else cells.set(key, [enemy]);
    }

    for (const enemy of this.enemies) {
      if (enemy.dead || enemy.spawnTimer > 0) continue;
      const cx = Math.floor(enemy.x / CELL);
      const cy = Math.floor(enemy.y / CELL);
      for (let ox = -1; ox <= 1; ox += 1) {
        for (let oy = -1; oy <= 1; oy += 1) {
          const bucket = cells.get(`${cx + ox},${cy + oy}`);
          if (!bucket) continue;
          for (const other of bucket) {
            if (other === enemy || other.id <= enemy.id) continue;
            if (other.dead || other.spawnTimer > 0) continue;
            const minDistance = enemy.radius + other.radius + 2;
            const dx = other.x - enemy.x;
            const dy = other.y - enemy.y;
            const dSq = dx * dx + dy * dy;
            if (dSq >= minDistance * minDistance) continue;

            const angle = dSq < 1e-6 ? (enemy.id * 2.399) % (Math.PI * 2) : Math.atan2(dy, dx);
            const overlap = minDistance - Math.sqrt(dSq);
            const weightA = enemy.isBoss ? 0.15 : enemy.kind === 'tank' ? 0.35 : 1;
            const weightB = other.isBoss ? 0.15 : other.kind === 'tank' ? 0.35 : 1;
            const total = weightA + weightB;
            const shareA = weightA / total;
            const shareB = weightB / total;

            const posA = moveWithBarriers(
              enemy.x, enemy.y, enemy.radius,
              -Math.cos(angle) * overlap * shareA,
              -Math.sin(angle) * overlap * shareA,
              this.barriers, this.worldSize, 3,
            );
            enemy.x = posA.x;
            enemy.y = posA.y;
            const posB = moveWithBarriers(
              other.x, other.y, other.radius,
              Math.cos(angle) * overlap * shareB,
              Math.sin(angle) * overlap * shareB,
              this.barriers, this.worldSize, 3,
            );
            other.x = posB.x;
            other.y = posB.y;
          }
        }
      }
    }
  }

  _updateEnemyBullets(dt) {
    for (let i = this.enemyBullets.length - 1; i >= 0; i -= 1) {
      const bullet = this.enemyBullets[i];
      bullet.prevX = bullet.x;
      bullet.prevY = bullet.y;
      const endX = bullet.x + bullet.vx * dt;
      const endY = bullet.y + bullet.vy * dt;

      const wallT = firstBarrierHitT(bullet.x, bullet.y, endX, endY, this.barriers, bullet.radius);
      const playerT = segmentCircleHitT(
        bullet.x,
        bullet.y,
        endX,
        endY,
        this.player.x,
        this.player.y,
        this.player.radius + bullet.radius,
      );

      if (playerT !== null && (wallT === null || playerT <= wallT)) {
        this.damagePlayer(bullet.damage, bullet.x, bullet.y, bullet.ownerLabel);
        this._addParticles(bullet.x, bullet.y, bullet.color, 4, 40, 120, 0.1, 0.24);
        this.enemyBullets.splice(i, 1);
        if (this.status !== 'running') return;
        continue;
      }

      if (wallT !== null && wallT < 1) {
        const hitX = bullet.x + (endX - bullet.x) * wallT;
        const hitY = bullet.y + (endY - bullet.y) * wallT;
        this._addParticles(hitX, hitY, bullet.color, 3, 25, 90, 0.08, 0.2);
        this.enemyBullets.splice(i, 1);
        continue;
      }

      bullet.x = endX;
      bullet.y = endY;
      bullet.life -= dt;
      if (
        bullet.life <= 0 ||
        bullet.x < 0 ||
        bullet.x > this.worldSize ||
        bullet.y < 0 ||
        bullet.y > this.worldSize
      ) {
        this.enemyBullets.splice(i, 1);
      }
    }
  }

  damagePlayer(amount, sourceX = null, sourceY = null, sourceLabel = null) {
    if (this.status !== 'running' || this.player.invulnerableTimer > 0) return false;
    const armor = this.getEquippedArmor();
    const armorBefore = armor.id === 'none' ? 0 : this.armorDurability[armor.id];
    const result = absorbDamage(amount, this.player.health, armorBefore);

    if (armor.id !== 'none') {
      this.armorDurability[armor.id] = result.armor;
    }
    this.player.health = result.health;
    this.player.invulnerableTimer = PLAYER.invulnerableTime;
    this.player.timeSinceHit = 0;

    const awayAngle = sourceX !== null && sourceY !== null
      ? Math.atan2(this.player.y - sourceY, this.player.x - sourceX)
      : this.player.direction + Math.PI;
    this.player.knockVx += Math.cos(awayAngle) * 260;
    this.player.knockVy += Math.sin(awayAngle) * 260;

    this._addParticles(
      this.player.x,
      this.player.y,
      result.healthDamage > 0 ? '#ff4d6d' : '#5cc8ff',
      10,
      40,
      180,
      0.15,
      0.38,
    );
    this._emit('playerHurt', {
      damage: amount,
      healthDamage: result.healthDamage,
      absorbed: result.absorbed,
      sourceLabel: sourceLabel ? String(sourceLabel).replace('\n', ' ') : null,
      x: this.player.x,
      y: this.player.y,
    });

    if (this.player.health <= 0) this._gameOver();
    return result.healthDamage > 0 || result.absorbed > 0;
  }

  _gameOver() {
    if (this.status !== 'running') return;
    this.player.health = 0;
    this.reload.active = false;
    this.status = 'gameover';
    this._emit('gameOver', this.getSummary());
  }

  // ─────────────────────────── Монеты и аптечки ───────────────────────────

  _updatePickups(dt) {
    this.supplyTimer -= dt;
    if (this.supplyTimer <= 0) {
      this.supplyTimer = PLAYER.supplyInterval;
      if (this.medkits.length < PLAYER.maxMedkitsOnMap) {
        this.spawnMedkit();
        this._emit('supplyDrop', {});
      }
    }

    let pickedCoins = 0;
    for (let i = this.coinDrops.length - 1; i >= 0; i -= 1) {
      const coin = this.coinDrops[i];
      coin.age += dt;
      const distSq = distanceSq(coin.x, coin.y, this.player.x, this.player.y);
      if (distSq < PLAYER.magnetRadius * PLAYER.magnetRadius || coin.age > 6) coin.magnetized = true;
      const dist = coin.magnetized ? Math.sqrt(distSq) : 0;

      if (coin.magnetized) {
        const pullSpeed = Math.min(1100, 360 + dist * 4);
        const step = Math.min(dist, pullSpeed * dt);
        if (dist > 1e-4) {
          coin.x += ((this.player.x - coin.x) / dist) * step;
          coin.y += ((this.player.y - coin.y) / dist) * step;
        }
      } else {
        const moved = moveWithBarriers(
          coin.x,
          coin.y,
          5,
          coin.vx * dt,
          coin.vy * dt,
          this.barriers,
          this.worldSize,
          4,
        );
        coin.x = moved.x;
        coin.y = moved.y;
        coin.vx *= Math.exp(-7 * dt);
        coin.vy *= Math.exp(-7 * dt);
      }

      if (distanceSq(coin.x, coin.y, this.player.x, this.player.y) < (this.player.radius + 16) ** 2) {
        pickedCoins += coin.value;
        this.coinDrops.splice(i, 1);
      }
    }

    if (pickedCoins > 0) {
      this.coins += pickedCoins;
      this._emit('coins', { amount: pickedCoins });
    }

    for (let i = this.medkits.length - 1; i >= 0; i -= 1) {
      const medkit = this.medkits[i];
      // Аптечка не съедается впустую при полном здоровье.
      if (this.player.health >= this.player.maxHealth - 0.01) continue;
      const pickupRange = this.player.radius + medkit.radius + 5;
      if (distanceSq(medkit.x, medkit.y, this.player.x, this.player.y) <= pickupRange * pickupRange) {
        const healed = Math.min(medkit.heal, this.player.maxHealth - this.player.health);
        this.player.health = Math.min(this.player.maxHealth, this.player.health + medkit.heal);
        this.medkits.splice(i, 1);
        this._addParticles(medkit.x, medkit.y, '#69f0ae', 14, 30, 140, 0.25, 0.55);
        this._emit('heal', { amount: Math.round(healed) });
      }
    }
  }

  _updateWave(dt) {
    if (this.waveState.phase === 'break') {
      this.waveState.timer -= dt;
      if (this.waveState.timer <= 0) this._beginWave(this.wave);
      return;
    }

    if (this.spawnQueue.length > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        const aliveCount = this.enemies.reduce((sum, enemy) => sum + (enemy.dead ? 0 : 1), 0);
        if (aliveCount < this.waveSpec.activeCap) {
          const kind = this.spawnQueue.shift();
          this.spawnEnemy(kind);
          this.spawnTimer = this.waveSpec.spawnInterval;
        } else {
          this.spawnTimer = 0.3;
        }
      }
    }

    this._checkWaveCompletion();
  }

  _checkWaveCompletion() {
    if (this.status !== 'running' || this.waveState.phase !== 'active') return;
    const aliveCount = this.enemies.reduce((sum, enemy) => sum + (enemy.dead ? 0 : 1), 0);
    if (this.spawnQueue.length > 0 || aliveCount > 0) return;

    const completedWave = this.wave;
    const bonus = this.waveSpec.clearBonus;
    let looseCoins = 0;
    for (const coin of this.coinDrops) looseCoins += coin.value;
    this.coinDrops.length = 0;
    this.coins += bonus + looseCoins;

    const beforeHealth = this.player.health;
    this.player.health = Math.min(this.player.maxHealth, this.player.health + 10);
    const healed = Math.round(this.player.health - beforeHealth);

    // На передышку не остаются летящие вражеские пули.
    this.enemyBullets.length = 0;
    this.waveState.lastReward = {
      completedWave,
      bonus,
      looseCoins,
      total: bonus + looseCoins,
      healed,
    };

    this.wave = completedWave + 1;
    this.waveSpec = getWaveSpec(this.wave, this.difficultyId);
    this.waveState.phase = 'break';
    this.waveState.timer = WAVE_BREAK_TIME;
    this.waveState.duration = WAVE_BREAK_TIME;
    this._emit('waveComplete', { ...this.waveState.lastReward, nextWave: this.wave });
  }

  getSummary() {
    return {
      wave: this.wave,
      score: this.score,
      kills: this.kills,
      time: this.time,
      assisted: this.assisted,
      difficultyId: this.difficultyId,
      skin: this.player.skin,
    };
  }

  // ─────────────────────────── Частицы и эффекты ───────────────────────────

  _addParticles(x, y, color, count, minSpeed = 40, maxSpeed = 180, minLife = 0.15, maxLife = 0.45, bright = false) {
    if (this.particles.length >= PLAYER.maxParticles) {
      this.particles.splice(0, Math.min(this.particles.length, count));
    }
    for (let i = 0; i < count; i += 1) {
      const angle = this.rng() * Math.PI * 2;
      const speed = minSpeed + this.rng() * (maxSpeed - minSpeed);
      const life = minLife + this.rng() * Math.max(0.01, maxLife - minLife);
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: (bright ? 3.2 : 2.2) + this.rng() * 2.8,
        color,
        life,
        maxLife: life,
        bright,
      });
    }
    if (this.particles.length > PLAYER.maxParticles) {
      this.particles.splice(0, this.particles.length - PLAYER.maxParticles);
    }
  }

  _pushEffect(effect) {
    this.effects.push(effect);
    if (this.effects.length > PLAYER.maxEffects) {
      this.effects.splice(0, this.effects.length - PLAYER.maxEffects);
    }
  }

  _updateEffects(dt) {
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= Math.exp(-5 * dt);
      p.vy *= Math.exp(-5 * dt);
    }

    for (let i = this.effects.length - 1; i >= 0; i -= 1) {
      const effect = this.effects[i];
      effect.age += dt;
      if (effect.age >= effect.duration) this.effects.splice(i, 1);
    }
  }
}

function collidesAt(barriers, x, y, radius) {
  for (const barrier of barriers) {
    const nearestX = clamp(x, barrier.x, barrier.x + barrier.w);
    const nearestY = clamp(y, barrier.y, barrier.y + barrier.h);
    const dx = x - nearestX;
    const dy = y - nearestY;
    if (dx * dx + dy * dy < radius * radius - 1e-6) return true;
  }
  return false;
}

export { UPGRADE_BONUSES, segmentRectHitT, isSpawnPositionValid };
