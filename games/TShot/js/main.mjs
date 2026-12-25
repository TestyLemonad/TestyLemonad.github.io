/**
 * Точка входа TShot: связывает симуляцию (чистая логика), рендер, звук, ввод, UI и localStorage.
 * В приложении ровно один цикл requestAnimationFrame и FixedStepClock:
 * пока открыто меню, пауза, магазин, выбор скина или справка — sim.update НЕ вызывается,
 * поэтому перезарядка, волны и таймер комбо честно остановлены.
 */

import {
  FIXED_DT,
  MAX_CATCH_UP_STEPS,
  MAX_FRAME_DT,
  PLAYER,
  WEAPONS,
} from './config.mjs';
import { GameSimulation } from './engine.mjs';
import { FixedStepClock, hasLineOfSight } from './math.mjs';
import { GameRenderer } from './renderer.mjs';
import { InputManager, resolveTouchMode } from './input.mjs';
import { setupPwa } from './pwa.mjs';
import { SoundEngine } from './audio.mjs';
import { createTextureCache } from './textures.mjs';
import { GameUI } from './ui.mjs';
import { loadProfile, recordRun, saveProfile } from './storage.mjs';

const canvas = document.getElementById('gameCanvas');
const minimapCanvas = document.getElementById('minimap');
const joystickElement = document.getElementById('joystick');
const joystickKnob = document.getElementById('joystickKnob');
const shootButton = document.getElementById('touchShootBtn');

const profile = loadProfile();
const prefersReducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)') || { matches: false };
const coarsePointerQuery = globalThis.matchMedia?.('(pointer: coarse)') || { matches: false };

let lastInputKind = coarsePointerQuery.matches ? 'touch' : 'mouse';
const isTouchUiMode = () => resolveTouchMode(profile.settings.touchControls, lastInputKind);

function applyTouchClass() {
  document.body.classList.toggle('is-touch', isTouchUiMode());
}
applyTouchClass();

const textures = createTextureCache();
const sim = new GameSimulation({
  seed: Math.floor(Math.random() * 0x7fffffff),
  unlockedSkins: profile.unlockedSkins,
  skin: profile.skin,
});
const audio = new SoundEngine({ enabled: profile.settings.sound });
const renderer = new GameRenderer({ canvas, minimapCanvas, textures });
const clock = new FixedStepClock({
  step: FIXED_DT,
  maxFrameDelta: MAX_FRAME_DT,
  maxSteps: MAX_CATCH_UP_STEPS,
});

let input = null;
let lastDamageSource = null;
let pendingDamage = 0;
let pendingHitX = 0;
let pendingHitY = 0;
let pendingHitHeavy = false;
let pendingDamageTimer = 0;

function saveProfileSafe() {
  saveProfile(profile);
  audio.setEnabled(profile.settings.sound);
  applyTouchClass();
}

let liveRecordBeaten = false;

/**
 * Живой рекорд: как только забег перебивает сохранённое лучшее по волне или очкам,
 * запись пишется сразу — закрытие вкладки посреди забега рекорд не унесёт.
 */
function recordLiveProgress() {
  if (sim.status !== 'running' || sim.assisted) return false;
  const stored = profile.records[sim.difficultyId];
  if (!stored) return false;
  if (sim.wave <= stored.bestWave && sim.score <= stored.bestScore) return false;
  const result = recordRun(profile, sim.difficultyId, sim.wave, sim.score);
  if (result.isNewBestWave || result.isNewBestScore) {
    liveRecordBeaten = true;
    saveProfileSafe();
    return true;
  }
  return false;
}

function flushProfile() {
  recordLiveProgress();
  saveProfileSafe();
}

function recordSummary(summary) {
  const result = recordRun(profile, summary.difficultyId, summary.wave, summary.score);
  saveProfileSafe();
  // Баннер «Новый рекорд» должен сработать и если рекорд побили ещё во время забега.
  return {
    ...result,
    isNewBestWave: result.isNewBestWave || liveRecordBeaten,
    isNewBestScore: result.isNewBestScore || liveRecordBeaten,
  };
}

const ui = new GameUI({
  sim,
  profile,
  audio,
  hooks: {
    onUserGesture: () => audio.markUserActivation(),
    onInputReset: () => input?.reset(),
    onCameraSnap: () => renderer.snapToPlayer(sim),
    onSaveProfile: saveProfileSafe,
    onRecordRun: recordSummary,
    onTouchModeChange: applyTouchClass,
    getLastDamageSource: () => lastDamageSource,
  },
});

setupPwa({
  installButton: document.getElementById('installBtn'),
  updateButton: document.getElementById('updateBtn'),
  toast: (...args) => ui.toast(...args),
});

function shakeEnabled() {
  return profile.settings.shake !== false && !prefersReducedMotion.matches;
}

function addShake(power) {
  if (shakeEnabled()) renderer.addShake(power);
}

function distanceVolume(x, y, maxDistance = 1150) {
  const d = Math.hypot(x - sim.player.x, y - sim.player.y);
  return Math.max(0, Math.min(1, 1 - d / maxDistance));
}

sim.onEvent((event) => {
  switch (event.type) {
    case 'runStart':
      liveRecordBeaten = false;
      lastDamageSource = null;
      pendingDamage = 0;
      pendingDamageTimer = 0;
      break;

    case 'shot': {
      const soundByWeapon = {
        ak47: 'shoot',
        shotgun: 'shotgun',
        rpg: 'rpg',
        minigun: 'minigun',
        crossbow: 'bolt',
        slimegun: 'minigun',
        creeperBomb: 'rpg',
      };
      audio.play(soundByWeapon[event.weaponId] || 'shoot', {
        pitch: event.weaponId === 'ak47' ? 0.94 + Math.random() * 0.12 : 1,
      });
      if (event.weaponId === 'shotgun') addShake(2.6);
      else if (event.weaponId === 'rpg') addShake(5);
      else if (event.weaponId === 'minigun') addShake(0.9);
      break;
    }

    case 'enemyHit': {
      pendingDamage += Math.max(0, event.damage || 0);
      pendingHitX = event.x;
      pendingHitY = event.y;
      pendingHitHeavy = pendingHitHeavy || Boolean(event.heavy);
      if (!event.explosion) {
        audio.play('hit', { volume: event.heavy ? 0.8 : 0.55, pitch: event.heavy ? 1.25 : 0.95 + Math.random() * 0.15 });
      }
      break;
    }

    case 'enemyKilled':
      ui.spawnFloat(event.x, event.y - 12, `+${event.score}`, event.isBoss ? 'score boss-score' : 'score');
      if (event.isBoss) {
        addShake(12);
        audio.play('wave', { volume: 1 });
        ui.toast('Босс повержен! Все монеты и награда уже у тебя', 'success', { duration: 3.5 });
      }
      break;

    case 'explosion': {
      const vol = distanceVolume(event.x, event.y, 1500);
      if (vol > 0.05) audio.play('explosion', { volume: Math.max(0.35, vol) });
      const playerDist = Math.hypot(event.x - sim.player.x, event.y - sim.player.y);
      addShake(Math.max(0, 13 - playerDist / 55));
      audio.vibrate(22);
      break;
    }

    case 'enemyShot': {
      if (ui.isSimActive) {
        const vol = distanceVolume(event.x, event.y, event.boss ? 1350 : 1050);
        if (vol > 0.08) audio.play('enemyShot', { volume: vol * (event.boss ? 1.1 : 0.8), pitch: event.boss ? 0.72 : 1 });
      }
      break;
    }

    case 'playerHurt':
      audio.play('hurt', { volume: event.healthDamage > 0 ? 1 : 0.65 });
      audio.vibrate([35, 20, 30]);
      addShake(event.healthDamage > 0 ? 10 : 5);
      ui.flashDamage(event.healthDamage > 0 ? 0.55 : 0.32);
      if (event.sourceLabel) lastDamageSource = event.sourceLabel;
      if (event.absorbed > 0 && event.healthDamage === 0) {
        ui.spawnFloat(event.x, event.y - 6, `Броня −${Math.round(event.absorbed)}`, 'armor');
      }
      break;

    case 'coins':
      audio.play('coin', { volume: 0.75, pitch: 1 + Math.min(0.4, event.amount * 0.012) });
      ui.spawnFloat(sim.player.x, sim.player.y - 12, `+${event.amount}`, 'coin');
      break;

    case 'heal':
      audio.play('heal');
      ui.spawnFloat(sim.player.x, sim.player.y - 14, `+${event.amount} HP`, 'heal');
      break;

    case 'reload':
      audio.play('reload');
      break;

    case 'reloadComplete':
      audio.play('reload', { volume: 0.55, pitch: 1.4 });
      break;

    case 'purchase':
    case 'upgrade':
      audio.play('buy');
      break;

    case 'armorEquip':
    case 'repair':
      audio.play('ui', { volume: 0.8 });
      break;

    case 'waveStart':
      ui.showWaveBanner(
        event.isBossWave ? `Волна ${event.wave} — БОСС!` : `Волна ${event.wave}`,
        event.isBossWave
          ? 'Уклоняйся от веера и кольца малиновых снарядов!'
          : `Мемов на подходе: ${event.total}. Магазин — клавиша B`,
        event.isBossWave ? 'boss' : 'info',
        event.isBossWave ? 3.6 : 2.4,
      );
      audio.play(event.isBossWave ? 'boss' : 'wave');
      break;

    case 'waveComplete':
      ui.showWaveBanner(
        `Волна ${event.completedWave} пройдена!`,
        `Награда +${event.total} монет${event.healed > 0 ? ` · +${event.healed} HP` : ''} · следующая через ${Math.round(sim.waveState.duration)} с`,
        'success',
        3.4,
      );
      audio.play('wave', { volume: 0.85 });
      recordLiveProgress();
      break;

    case 'bossSpawn':
      ui.toast('Босс на арене! Красные линии — предупреждение выстрела', 'warn', {
        duration: 3.6,
        dedupeKey: 'bossSpawn',
        minGapMs: 4000,
      });
      break;

    case 'bossSummon':
      ui.toast('Босс призывает стаю бегунов!', 'warn', {
        duration: 2.6,
        dedupeKey: 'bossSummon',
        minGapMs: 5000,
      });
      audio.play('boss', { volume: 0.5 });
      break;

    case 'supplyDrop':
      ui.toast('На карте появилась аптечка (+32 HP при касании)', 'info', {
        dedupeKey: 'supplyDrop',
        minGapMs: 12000,
        duration: 2.6,
      });
      break;

    case 'gameOver':
      input?.reset();
      clock.reset();
      audio.play('gameover');
      audio.vibrate([70, 40, 110]);
      ui.openGameOver(event);
      break;

    default:
      break;
  }
});

input = new InputManager({
  canvas,
  joystickElement,
  joystickKnob,
  shootButton,
  isGameplayActive: () => ui.isGameplayInputActive(),
  onAction: handleInputAction,
  onActivity: handleInputActivity,
});

// Любой клик мышью по интерфейсу (меню, HUD, магазин) тоже переводит режим в ПК.
document.addEventListener(
  'pointerdown',
  (event) => {
    if (event.pointerType === 'mouse') handleInputActivity('mouse');
    else if (event.pointerType === 'touch' && event.target.closest?.('#hud')) handleInputActivity('touch');
  },
  { capture: true, passive: true },
);

function handleInputActivity(kind) {
  audio.markUserActivation();
  if (kind === 'touch' && lastInputKind !== 'touch') {
    lastInputKind = 'touch';
    applyTouchClass();
  } else if (kind === 'mouse' && lastInputKind !== 'mouse') {
    lastInputKind = 'mouse';
    applyTouchClass();
  }
}

function handleInputAction(action, value) {
  audio.markUserActivation();
  switch (action) {
    case 'escape':
      ui.handleEscapeOrBack();
      break;
    case 'pauseToggle':
      ui.togglePause();
      break;
    case 'toggleSound':
      ui.toggleSoundSetting();
      break;
    case 'reload':
      if (ui.isSimActive) sim.startReload();
      break;
    case 'openShop':
      if (sim.status === 'running' && ui.screen === 'game') {
        if (ui.topOverlay === 'shop') ui.popOverlay();
        else ui.pushOverlay('shop');
      }
      break;
    case 'toggleHelp':
      if (ui.topOverlay === 'help') ui.popOverlay();
      else if (ui.screen === 'menu' || sim.status === 'running') ui.pushOverlay('help');
      break;
    case 'cycleWeapon':
      if (ui.isSimActive) sim.cycleWeapon(Number(value) || 1);
      break;
    case 'weaponSlot': {
      if (!ui.isSimActive) break;
      const id = sim.weaponsForCurrentSkin()[Number(value)];
      if (!id) break;
      if (!sim.switchWeapon(id)) {
        const def = WEAPONS[id];
        ui.toast(
          def.cost
            ? `${def.name} — ${def.cost} монет, магазин на клавишу B`
            : `${def.name} — в стартовом наборе скина`,
          'info',
        );
      }
      break;
    }
    case 'cycleSkin':
      if (ui.isSimActive) ui.cycleSkin();
      break;
    default:
      break;
  }
}

// Глобальные физические действия клавиатуры, которые работают и в паузе.
globalThis.addEventListener('keydown', (event) => {
  if (event.target && event.target.closest?.('input, textarea, select')) return;
  if (event.code === 'KeyB' && !event.repeat && ui.topOverlay === 'pause') {
    event.preventDefault();
    ui.pushOverlay('shop');
  }
});

// Кнопки справки/паузы на HUD работают мышью и тачем одинаково (стандартный click button).

function buildSimulationInput() {
  const snap = input.getSnapshot();
  const touchMode = isTouchUiMode();

  // Автострельба из настроек стреляет только по видимой цели в зоне автогоня
  // (не по пустому месту и не сквозь ящики).
  let autoTarget = null;
  if (profile.settings.autoFire) {
    const candidate = sim.findAutoTarget(PLAYER.autoFireRange);
    if (candidate && !candidate.dead && hasLineOfSight(sim.player, candidate, sim.barriers)) {
      autoTarget = candidate;
    }
  }

  let aimMode = 'auto';
  let aimWorldX = sim.player.x + Math.cos(sim.player.direction) * 120;
  let aimWorldY = sim.player.y + Math.sin(sim.player.direction) * 120;
  let shoot = false;

  if (snap.pointerShoot) {
    // ЛКМ всегда важнее автоприцела: игрок целится курсором ровно в точку под мышью.
    const world = renderer.screenToWorld(snap.mouseClientX, snap.mouseClientY);
    aimMode = 'pointer';
    aimWorldX = world.x;
    aimWorldY = world.y;
    shoot = true;
  } else if (snap.autoAimShoot) {
    // Пробел и сенсорная кнопка ОГОНЬ — ручной огонь по умной цели из autoAimRange.
    aimMode = 'auto';
    shoot = true;
  } else if (autoTarget) {
    aimMode = 'pointer';
    aimWorldX = autoTarget.x;
    aimWorldY = autoTarget.y;
    shoot = true;
  } else if (!touchMode && input.mouse.active) {
    // На ПК герой следит за курсором даже между очередями.
    const world = renderer.screenToWorld(snap.mouseClientX, snap.mouseClientY);
    aimMode = 'pointer';
    aimWorldX = world.x;
    aimWorldY = world.y;
  }

  return {
    simInput: {
      moveX: snap.moveX,
      moveY: snap.moveY,
      shoot,
      aimMode,
      aimWorldX,
      aimWorldY,
    },
    aimMode,
    aimWorldX,
    aimWorldY,
    mouseScreenX: snap.mouseLocalX,
    mouseScreenY: snap.mouseLocalY,
    firing: shoot,
    touchMode,
  };
}



function resizeAll() {
  renderer.resize(isTouchUiMode(), sim);
  ui.updateHud(null);
}

globalThis.addEventListener('resize', resizeAll, { passive: true });
globalThis.visualViewport?.addEventListener('resize', resizeAll, { passive: true });
globalThis.screen?.orientation?.addEventListener?.('change', () => setTimeoutSafeResize());
function setTimeoutSafeResize() {
  requestAnimationFrame(() => resizeAll());
}

function pauseForBackground() {
  input?.reset();
  clock.reset();
  if (ui.screen === 'game' && sim.status === 'running' && !ui.topOverlay) {
    ui.replaceStack(['pause']);
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    flushProfile();
    pauseForBackground();
  } else {
    lastFrameTimestamp = performance.now();
  }
});
globalThis.addEventListener('blur', () => {
  flushProfile();
  pauseForBackground();
});
globalThis.addEventListener('pagehide', flushProfile);
globalThis.addEventListener('beforeunload', flushProfile);

// Первичная инициализация сцены меню.
sim.returnToMenu();
sim.setPlayerSkin(profile.skin);
resizeAll();

let lastFrameTimestamp = performance.now();

function frame(timestamp) {
  const frameDt = Math.max(0, Math.min(MAX_FRAME_DT, (timestamp - lastFrameTimestamp) / 1000));
  lastFrameTimestamp = timestamp;

  const simActive = ui.isSimActive;
  const touchMode = isTouchUiMode();
  let frameInputMeta = {
    aimMode: touchMode ? 'auto' : 'pointer',
    aimWorldX: sim.player.x + Math.cos(sim.player.direction) * 180,
    aimWorldY: sim.player.y + Math.sin(sim.player.direction) * 180,
    mouseScreenX: input.mouse.localX,
    mouseScreenY: input.mouse.localY,
    firing: false,
    touchMode,
  };

  if (simActive) {
    const built = buildSimulationInput();
    frameInputMeta = built;
    clock.advance(frameDt, (step) => {
      if (!ui.isSimActive) return;
      sim.update(step, built.simInput);
      pendingDamageTimer += step;
      if (pendingDamage > 0 && pendingDamageTimer >= 0.11) {
        ui.spawnFloat(
          pendingHitX,
          pendingHitY,
          `${Math.round(pendingDamage)}`,
          pendingHitHeavy ? 'heavy' : '',
        );
        pendingDamage = 0;
        pendingHitHeavy = false;
        pendingDamageTimer = 0;
      }
      if (!ui.isSimActive) clock.reset();
    });
  } else {
    clock.reset();
  }

  if (!ui.isSimActive) frameInputMeta.firing = false;

  renderer.render(sim, {
    dt: frameDt,
    alpha: simActive ? clock.alpha : 1,
    time: timestamp / 1000,
    touchMode,
    shakeEnabled: shakeEnabled(),
    showAimGuide: simActive && (touchMode || frameInputMeta.aimMode === 'auto'),
    modalOpen: Boolean(ui.topOverlay),
    ...frameInputMeta,
  });

  ui.updatePresentation(frameDt, simActive);
  ui.updateHud(null);
  ui.updateFloatPositions(renderer);

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);

// Удобная точка для диагностики в DevTools (не используется игрой).
globalThis.__TSHOT__ = { sim, ui, renderer, profile, input };
