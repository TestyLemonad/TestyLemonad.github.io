/**
 * DOM-интерфейс TShot: HUD, магазин (оружие / броня / прокачка), скины, ввод кода,
 * пауза, настройки, рекорды, модалки, подсказки и всплывающие цифры урона.
 * Никаких таймеров setTimeout/setInterval для игровых процессов: плашки волн и всплывающий текст
 * живут на игровом времени и поэтому честно замирают на паузе.
 */

import {
  ARMORS,
  ARMOR_ORDER,
  DIFFICULTIES,
  DIFFICULTY_ORDER,
  PLAYER,
  SKINS,
  SKIN_ORDER,
  UPGRADES,
  UPGRADE_ORDER,
  WEAPONS,
  WEAPON_ORDER,
  getSkin,
  starterWeaponForSkin,
  weaponsForSkin,
} from './config.mjs';
import {
  getArmorMaxDurability,
  getRepairQuote,
  getUpgradeCost,
  getUpgradePreview,
} from './balance.mjs';
import { formatTime } from './math.mjs';
import { touchControlsLabel } from './storage.mjs';

function el(id) {
  const node = document.getElementById(id);
  if (!node) throw new Error(`UI: не найден элемент #${id}`);
  return node;
}

function setText(node, value) {
  const text = String(value);
  if (node.textContent !== text) node.textContent = text;
}

function setBarScale(node, ratio) {
  const clamped = Math.max(0, Math.min(1, Number(ratio) || 0));
  node.style.transform = `scaleX(${clamped.toFixed(4)})`;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function formatCoins(value, infinite = false) {
  return infinite ? '∞' : String(Math.floor(value));
}

const ICON_COIN = '<i class="coin-dot" aria-hidden="true"></i>';
const ICON_SHIELD_LARGE = '<svg class="shield-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/></svg>';
const SOUND_ON_SVG = '<svg class="ui-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5L6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 010 7M18.5 5.5a9 9 0 010 13"/></svg>';
const SOUND_OFF_SVG = '<svg class="ui-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5L6 9H3v6h3l5 4V5z"/><path d="M16 9l6 6M22 9l-6 6"/></svg>';

const UPGRADE_ICONS = {
  damage:
    '<svg class="upg-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 1v4M12 19v4M1 12h4M19 12h4"/></svg>',
  fireRate:
    '<svg class="upg-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 17l7-5-7-5M12 17l7-5-7-5"/></svg>',
  reload:
    '<svg class="upg-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 10-2.34 5.66"/><path d="M20 4v7h-7"/></svg>',
  health:
    '<svg class="upg-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20.5s-8-4.8-8-11A4.5 4.5 0 0112 6a4.5 4.5 0 018 3.5c0 6.2-8 11-8 11z"/><path d="M8.5 12h7M12 8.5v7"/></svg>',
  armor:
    '<svg class="upg-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/></svg>',
  speed:
    '<svg class="upg-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 2L4 14h7l-1 8 9-12h-7z"/></svg>',
};

function weaponIconSvg(id) {
  // Маленькие векторные силуэты для карточек магазина и слотов оружия.
  const paths = {
    ak47: '<path d="M8 32h18l6-7h26l10-5h42v6H72v5H58l4 14H50l-5-12H34l-8 14H12l7-15Z"/>',
    shotgun: '<path d="M4 30h26l10-6h70v7H44l-6 8H22l-6 9H6l7-13H4z"/><rect x="48" y="30" width="22" height="5" rx="2" fill="#7c4d29"/>',
    rpg: '<rect x="10" y="25" width="80" height="15" rx="4"/><path d="M90 23l18 9.5L90 42z"/><path d="M10 25L2 19v26l8-6z"/>',
    minigun: '<rect x="14" y="22" width="36" height="22" rx="4"/><rect x="50" y="25" width="52" height="5"/><rect x="50" y="31" width="52" height="5"/><rect x="50" y="37" width="52" height="5"/><rect x="24" y="44" width="12" height="12" rx="2"/>',
    crossbow: '<path d="M12 29h78v8H12z"/><path d="M52 10c28 4 28 40 0 48" fill="none" stroke="currentColor" stroke-width="8"/><path d="M62 15L10 33l52 15" fill="none" stroke="currentColor" stroke-width="2.5"/>',
    slimegun: '<rect x="12" y="24" width="34" height="18" rx="8"/><rect x="44" y="28" width="56" height="6" rx="3"/><circle cx="90" cy="28" r="5" fill="#7cfc9a"/><circle cx="98" cy="34" r="4" fill="#7cfc9a"/>',
    creeperBomb: '<rect x="8" y="26" width="76" height="14" rx="6"/><path d="M84 26l20 7-20 7z"/><path d="M16 26v-8h14v8" fill="none" stroke="currentColor" stroke-width="3"/>',
  };
  return `<svg viewBox="0 0 112 62" aria-hidden="true" focusable="false">${paths[id] || paths.ak47}</svg>`;
}

export class GameUI {
  constructor({ sim, profile, audio, hooks }) {
    this.sim = sim;
    this.profile = profile;
    this.audio = audio;
    this.hooks = hooks;

    this.shopTab = 'weapons';
    this.difficultyChoice = 'normal';
    this.screen = 'menu';
    this.stack = [];

    this.hud = el('gameHud');
    this.hpFill = el('hudHpFill');
    this.hpText = el('hudHpText');
    this.armorFill = el('hudArmorFill');
    this.armorRow = el('hudArmorRow');
    this.armorText = el('hudArmorText');
    this.coinsText = el('hudCoins');
    this.sandboxBadge = el('hudSandboxBadge');
    this.wavePill = el('wavePill');
    this.waveTimerText = el('waveTimerText');
    this.waveProgressFill = el('waveProgressFill');
    this.comboBadge = el('comboBadge');
    this.comboText = el('comboText');
    this.bossWrap = el('bossBarWrap');
    this.bossName = el('bossBarName');
    this.bossHpText = el('bossHpText');
    this.bossFill = el('bossHpFill');
    this.medkitCountText = el('medkitCountText');

    this.reloadWrap = el('reloadStatus');
    this.reloadText = el('reloadText');
    this.reloadFill = el('reloadFill');
    this.skipBreakWrap = el('breakBarWrap');
    this.breakText = el('breakBarText');
    this.breakRewardText = el('breakRewardText');

    this.banner = el('waveBanner');
    this.bannerTitle = el('waveBannerTitle');
    this.bannerSubtitle = el('waveBannerSubtitle');
    this.bannerRemaining = 0;

    this.damageVignette = el('damageVignette');
    this.vignetteAlpha = 0;

    this.toastHost = el('toastHost');
    this.toastItems = [];
    this.lastToastAt = new Map();

    this.floatHost = el('floatLayer');
    this.floatPool = [];
    this.floatCursor = 0;
    for (let i = 0; i < 28; i += 1) {
      const node = document.createElement('div');
      node.className = 'float-text';
      node.setAttribute('aria-hidden', 'true');
      node.hidden = true;
      this.floatHost.append(node);
      this.floatPool.push({ node, active: false, x: 0, y: 0, age: 0, duration: 0.8 });
    }

    this.overlays = {
      menu: el('menuScreen'),
      pause: el('pauseOverlay'),
      shop: el('shopModal'),
      skins: el('skinModal'),
      promo: el('promoModal'),
      help: el('helpModal'),
      gameover: el('gameoverModal'),
    };

    this.weaponSlotsContainer = el('weaponBar');
    this.weaponSlotNodes = new Map();
    this._lastWeaponHudSig = null;
    this._buildWeaponBar('default');
    this._bindButtons();
    this._bindShopDelegation();
    this._bindFormsAndSettings();
    this._bindTabsKeyboard();
    this._bindFocusTrap();

    this.syncSettingsControls();
    this.renderMenuProfile();
    this.syncVisualState();
  }

  // ─────────────────────── Стек экранов и модалок ───────────────────────

  get topOverlay() {
    return this.stack.length ? this.stack[this.stack.length - 1] : null;
  }

  get isSimActive() {
    return (
      this.screen === 'game' &&
      this.sim.status === 'running' &&
      this.stack.length === 0 &&
      !document.hidden
    );
  }

  isGameplayInputActive() {
    return this.isSimActive;
  }

  startRun(difficultyId = this.difficultyChoice) {
    this.difficultyChoice = DIFFICULTIES[difficultyId] ? difficultyId : 'normal';
    this.sim.startRun({
      difficultyId: this.difficultyChoice,
      unlockedSkins: this.profile.unlockedSkins,
      skin: this.profile.skin,
    });
    this.screen = 'game';
    this.stack = [];
    this.shopTab = 'weapons';
    this.clearTransientEffects();
    this._buildWeaponBar(this.sim.player.skin);
    this.renderShop(this.shopTab);
    this._syncSkinLabel();
    this.hooks.onInputReset?.();
    this.hooks.onCameraSnap?.();
    this.showWaveBanner(
      this.sim.waveSpec.isBossWave ? `Волна ${this.sim.wave} · БОСС` : `Волна ${this.sim.wave} скоро`,
      'Подготовка 4 секунды · Магазин открывается клавишей B',
      'info',
      3.2,
    );
    this.syncVisualState();
  }

  showMenu() {
    this.screen = 'menu';
    this.stack = [];
    this.sim.returnToMenu();
    this.sim.setPlayerSkin(this.profile.skin);
    this._buildWeaponBar(this.sim.player.skin);
    this.clearTransientEffects();
    this.hooks.onInputReset?.();
    this.hooks.onCameraSnap?.();
    this.renderMenuProfile();
    this.syncSettingsControls();
    this.syncVisualState();
  }

  pushOverlay(name, options = {}) {
    if (!this.overlays[name]) return;
    this.hooks.onUserGesture?.();

    if (name === 'shop') {
      if (options.tab && ['weapons', 'armor', 'upgrades'].includes(options.tab)) {
        this.shopTab = options.tab;
      } else if (this.topOverlay !== 'shop') {
        this.shopTab = 'weapons';
      }
      this.renderShop(this.shopTab);
    } else if (name === 'promo') {
      setText(el('promoFeedback'), '');
      el('promoFeedback').className = 'promo-feedback';
    } else if (name === 'skins') {
      this.renderSkins();
    } else if (name === 'pause') {
      this.renderPauseSummary();
      this.syncSettingsControls();
    } else if (name === 'menu') {
      this.renderMenuProfile();
    }

    const existingIndex = this.stack.indexOf(name);
    if (existingIndex !== -1) this.stack.splice(existingIndex, 1);
    this.stack.push(name);
    this.hooks.onInputReset?.();
    this.audio.play('ui');
    this.syncVisualState();
    this._focusTopOverlay();
  }

  replaceStack(names) {
    this.stack = names.filter((name) => Boolean(this.overlays[name]));
    this.hooks.onInputReset?.();
    this.syncVisualState();
    this._focusTopOverlay();
  }

  popOverlay() {
    if (this.topOverlay === 'gameover') return;
    if (!this.stack.length) {
      if (this.screen === 'game' && this.sim.status === 'running') {
        this.pushOverlay('pause');
      }
      return;
    }
    this.stack.pop();
    this.hooks.onInputReset?.();
    this.audio.play('ui');
    this.syncVisualState();
    this._focusTopOverlay();
  }

  handleEscapeOrBack() {
    if (this.topOverlay === 'gameover') return;
    this.popOverlay();
  }

  togglePause() {
    if (this.screen !== 'game' || this.sim.status !== 'running') return;
    if (this.topOverlay === 'pause') {
      this.popOverlay();
    } else if (!this.stack.length) {
      this.pushOverlay('pause');
    } else {
      this.handleEscapeOrBack();
    }
  }

  openGameOver(summary) {
    this.replaceStack(['gameover']);
    this._renderGameOver(summary);
  }

  flashDamage(power = 0.45) {
    this.vignetteAlpha = Math.min(0.72, Math.max(this.vignetteAlpha, power));
    this.damageVignette.style.opacity = this.vignetteAlpha.toFixed(3);
  }

  clearTransientEffects() {
    this.bannerRemaining = 0;
    this.banner.classList.remove('is-visible');
    this.vignetteAlpha = 0;
    this.damageVignette.style.opacity = '0';
    for (const item of this.floatPool) {
      item.active = false;
      item.node.hidden = true;
    }
  }

  syncVisualState() {
    const activeOverlays = new Set();
    if (this.screen === 'menu') activeOverlays.add('menu');
    for (const name of this.stack) activeOverlays.add(name);

    for (const [name, node] of Object.entries(this.overlays)) {
      node.hidden = !activeOverlays.has(name);
    }

    const inGameHud = this.screen === 'game';
    this.hud.hidden = !inGameHud;
    const modalBlocksTouch = Boolean(this.topOverlay && this.topOverlay !== 'gameover');
    document.body.classList.toggle('is-playing-hud', inGameHud);
    document.body.classList.toggle('has-modal', modalBlocksTouch || this.topOverlay === 'gameover');
    document.body.classList.toggle('is-menu-screen', this.screen === 'menu');
  }

  _focusTopOverlay() {
    const target = this.topOverlay
      ? this.overlays[this.topOverlay]
      : this.screen === 'menu'
        ? this.overlays.menu
        : null;
    if (!target) return;
    const focusTarget =
      target.querySelector('[data-autofocus]') ||
      target.querySelector('button:not([disabled]), input:not([disabled]), a[href]');
    if (focusTarget && typeof focusTarget.focus === 'function') {
      requestAnimationFrame(() => focusTarget.focus({ preventScroll: true }));
    }
  }

  // ─────────────────────── Кнопки, формы и настройки ───────────────────────

  _bindButtons() {
    const click = (id, handler) => {
      el(id).addEventListener('click', (event) => {
        this.hooks.onUserGesture?.();
        handler(event);
      });
    };

    click('startBtn', () => this.startRun(this.difficultyChoice));
    click('menuHelpBtn', () => this.pushOverlay('help'));
    click('menuPromoBtn', () => this.pushOverlay('promo'));
    click('menuSkinBtn', () => this.pushOverlay('skins'));

    for (const btn of document.querySelectorAll('[data-difficulty]')) {
      btn.addEventListener('click', () => {
        this.hooks.onUserGesture?.();
        this.difficultyChoice = btn.dataset.difficulty;
        this._syncDifficultyCards();
        this.audio.play('ui');
      });
    }

    // Пауза и HUD.
    click('pauseBtn', () => this.pushOverlay('pause'));
    click('skinBtn', () => {
      if (this.screen === 'game' && this.sim.status === 'running') this.pushOverlay('skins');
    });
    click('shopBtn', () => {
      if (this.screen === 'game' && this.sim.status === 'running') this.pushOverlay('shop');
    });
    click('touchReloadBtn', () => {
      if (this.isSimActive) this.sim.startReload();
    });
    click('soundBtn', () => this.toggleSoundSetting());
    click('skipBreakBtn', () => {
      if (this.sim.status === 'running' && this.sim.waveState.phase === 'break') {
        this.sim.startWave();
      }
    });

    // Панель оружия: клик по своему слоту экипирует, по закрытому открывает магазин.
    this.weaponSlotsContainer.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-weapon]');
      if (!button || this.screen !== 'game' || this.sim.status !== 'running') return;
      this.hooks.onUserGesture?.();
      const id = button.dataset.weapon;
      if (this.sim.ownedWeapons.has(id)) {
        this.sim.switchWeapon(id);
        this.audio.play('ui');
      } else {
        const def = WEAPONS[id];
        this.toast(def.cost ? `${def.name} — ${def.cost} монет в магазине` : `${def.name} — в стартовом наборе скина`, 'info');
        this.pushOverlay('shop', { tab: 'weapons' });
      }
    });

    // Пауза.
    click('resumeBtn', () => {
      if (this.topOverlay === 'pause') this.popOverlay();
      else this.replaceStack([]);
    });
    click('pauseShopBtn', () => this.pushOverlay('shop'));
    click('pauseSkinBtn', () => this.pushOverlay('skins'));
    click('pausePromoBtn', () => this.pushOverlay('promo'));
    click('pauseHelpBtn', () => this.pushOverlay('help'));
    click('restartBtn', () => this.startRun(this.sim.difficultyId));
    click('quitToMenuBtn', () => this.showMenu());

    // Шапки модалок и закрытие по клику на затемнение.
    click('closeShopBtn', () => this.popOverlay());
    click('closeSkinBtn', () => this.popOverlay());
    click('closePromoBtn', () => this.popOverlay());
    click('closeHelpBtn', () => this.popOverlay());
    click('helpOkBtn', () => this.popOverlay());

    // Меню промокода закрывается по Esc (input сам обрабатывает Enter через submit).

    // Game over.
    click('goRestartBtn', () => this.startRun(this.sim.difficultyId));
    click('goMenuBtn', () => this.showMenu());

    for (const tabBtn of document.querySelectorAll('[data-shop-tab]')) {
      tabBtn.addEventListener('click', () => {
        this.hooks.onUserGesture?.();
        this.shopTab = tabBtn.dataset.shopTab;
        this.audio.play('ui');
        this.renderShop(this.shopTab);
      });
    }

    for (const backdropHost of Object.values(this.overlays)) {
      backdropHost.addEventListener('pointerdown', (event) => {
        if (event.target === backdropHost && this.topOverlay) {
          const closable = ['pause', 'shop', 'skins', 'promo', 'help'].includes(this.topOverlay);
          if (closable) this.popOverlay();
        }
      });
    }

    el('skinGrid').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-skin]');
      if (!button || button.disabled) return;
      this.hooks.onUserGesture?.();
      this._applySkin(button.dataset.skin);
    });

    // Таблица лидеров/крестики-нолики ссылки не перехватываются JS — обычная навигация.
  }

  _bindShopDelegation() {
    for (const id of ['shopPanelWeapons', 'shopPanelArmor', 'shopPanelUpgrades']) {
      el(id).addEventListener('click', (event) => {
        const button = event.target.closest('button[data-action]');
        if (!button || button.disabled) return;
        this.hooks.onUserGesture?.();
        const action = button.dataset.action;
        const itemId = button.dataset.id;
        let result = null;

        if (action === 'weapon') result = this.sim.buyOrEquipWeapon(itemId);
        else if (action === 'armor') result = this.sim.buyOrEquipArmor(itemId);
        else if (action === 'repair') result = this.sim.repairArmor(itemId);
        else if (action === 'upgrade') result = this.sim.buyUpgrade(itemId);
        else if (action === 'unequip-armor') {
          this.sim.unequipArmor();
          result = { ok: true, message: 'Броня снята — скорость без модификаторов.' };
        }

        if (!result) return;
        this.toast(result.message, result.ok ? 'success' : 'error');
        if (result.ok) {
          this.hooks.onGameEventFx?.({ type: 'shopRefresh' });
        } else {
          this.audio.play('error');
          this.audio.vibrate(25);
        }
        this.renderShop(this.shopTab);
        this.renderMenuProfile();
      });
    }
  }

  _bindFormsAndSettings() {
    el('promoForm').addEventListener('submit', (event) => {
      event.preventDefault();
      this.hooks.onUserGesture?.();
      const inputNode = el('promoInput');
      const raw = inputNode.value;
      const feedback = el('promoFeedback');

      if (this.sim.status !== 'running') {
        // Вне забега код может только открыть скин — остальное работает в игре.
        const code = String(raw || '').trim().toLowerCase();
        if (code === 'minecraft') {
          const firstTime = !this.profile.unlockedSkins.includes('creeper');
          this.sim.unlockSkin('creeper', { equip: true });
          this.profile.unlockedSkins = [...this.sim.unlockedSkins];
          this.profile.crossbowUnlocked = true;
          this.profile.skin = this.sim.player.skin;
          this.hooks.onSaveProfile?.();
          feedback.textContent = firstTime
            ? 'Готово! Скин «Крипер» и его оружие открыты и доступны в игре.'
            : 'Скин «Крипер» уже открыт — он ждёт тебя в игре.';
          feedback.className = 'promo-feedback is-success';
          this.audio.play('buy');
          inputNode.value = '';
          this._buildWeaponBar(this.sim.player.skin);
          this.renderMenuProfile();
          return;
        }
        feedback.textContent = 'Коды на монеты работают во время забега — начни игру и открой «Промокод» в паузе.';
        feedback.className = 'promo-feedback is-info';
        this.audio.play('error');
        return;
      }

      const result = this.sim.applyPromoCode(raw);
      feedback.textContent = result.message;
      feedback.className = `promo-feedback ${result.ok ? 'is-success' : 'is-error'}`;
      this.audio.play(result.ok ? 'buy' : 'error');
      if (result.ok) {
        inputNode.value = '';
        if (result.skinUnlocked) {
          this.profile.unlockedSkins = [...this.sim.unlockedSkins];
          this.profile.crossbowUnlocked = true;
          this.profile.skin = result.skinUnlocked;
          this.hooks.onSaveProfile?.();
          this._buildWeaponBar(this.sim.player.skin);
          this.renderShop(this.shopTab);
        }
        this.renderMenuProfile();
      }
    });

    // Настройки есть и в меню, и в паузе: синхронизируем между собой.
    for (const box of document.querySelectorAll('[data-setting-check]')) {
      box.addEventListener('change', () => {
        this.hooks.onUserGesture?.();
        const key = box.dataset.settingCheck;
        if (['sound', 'shake', 'autoFire'].includes(key)) {
          this.profile.settings[key] = box.checked;
          this.hooks.onSaveProfile?.();
          this.syncSettingsControls();
          if (key === 'sound') this.audio.play('ui');
        }
      });
    }

    for (const select of document.querySelectorAll('[data-touch-mode]')) {
      select.addEventListener('change', () => {
        this.hooks.onUserGesture?.();
        const value = select.value;
        if (['auto', 'on', 'off'].includes(value)) {
          this.profile.settings.touchControls = value;
          this.hooks.onSaveProfile?.();
          this.hooks.onTouchModeChange?.();
          this.syncSettingsControls();
        }
      });
    }
  }

  _bindTabsKeyboard() {
    const tabs = Array.from(document.querySelectorAll('[data-shop-tab]'));
    for (const tab of tabs) {
      tab.addEventListener('keydown', (event) => {
        if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
        event.preventDefault();
        const index = tabs.indexOf(tab);
        const next = event.key === 'ArrowRight' ? (index + 1) % tabs.length : (index - 1 + tabs.length) % tabs.length;
        tabs[next].click();
        tabs[next].focus();
      });
    }
  }

  _bindFocusTrap() {
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Tab' || !this.topOverlay) return;
      const modal = this.overlays[this.topOverlay];
      if (!modal || modal.hidden) return;
      const focusables = Array.from(
        modal.querySelectorAll(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((node) => node.offsetParent !== null);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
  }

  toggleSoundSetting() {
    this.profile.settings.sound = !this.profile.settings.sound;
    this.audio.setEnabled(this.profile.settings.sound);
    this.hooks.onSaveProfile?.();
    this.syncSettingsControls();
  }

  syncSettingsControls() {
    const settings = this.profile.settings;
    for (const box of document.querySelectorAll('[data-setting-check]')) {
      const key = box.dataset.settingCheck;
      box.checked = Boolean(settings[key]);
    }
    for (const select of document.querySelectorAll('[data-touch-mode]')) {
      select.value = settings.touchControls;
    }
    el('soundBtn').innerHTML = settings.sound ? SOUND_ON_SVG : SOUND_OFF_SVG;
    el('soundBtn').setAttribute('aria-label', settings.sound ? 'Выключить звук' : 'Включить звук');
    el('soundBtn').title = settings.sound ? 'Звук включён (M — выкл.)' : 'Звук выключен (M — вкл.)';
    setText(el('pauseTouchModeLabel'), touchControlsLabel(settings.touchControls));
    document.body.classList.toggle('touch-forced', settings.touchControls === 'on');
    document.body.classList.toggle('touch-forbidden', settings.touchControls === 'off');
  }

  /** Надевает открытый скин и перестраивает всё, что зависит от оружия скина. */
  _applySkin(skinId) {
    if (!this.sim.setPlayerSkin(skinId)) return;
    this.profile.skin = skinId;
    this.hooks.onSaveProfile?.();
    this._buildWeaponBar(this.sim.player.skin);
    this.renderShop(this.shopTab);
    this.renderSkins();
    this.renderMenuProfile();
    this._syncSkinLabel();
    this.audio.play('ui');
  }

  /** Клавиша K: перебор открытых скинов. */
  cycleSkin() {
    if (this.sim.cycleSkin()) {
      this.profile.skin = this.sim.player.skin;
      this.hooks.onSaveProfile?.();
      this._buildWeaponBar(this.sim.player.skin);
      this.renderShop(this.shopTab);
      this._syncSkinLabel();
      this.audio.play('ui');
    } else {
      this.toast('Только один открытый скин', 'info');
    }
  }

  renderSkins() {
    const unlocked = new Set([...(this.profile.unlockedSkins || []), ...this.sim.unlockedSkins]);
    const current = this.sim.player.skin;
    const html = SKIN_ORDER.filter((id) => unlocked.has(id))
      .map((id) => {
        const def = SKINS[id];
        const starter = WEAPONS[starterWeaponForSkin(id)];
        const isCurrent = current === id;
        return `
        <article class="shop-item skin-card ${isCurrent ? 'is-equipped' : ''}">
          <div class="shop-item-icon skin-swatch" style="--item-accent:${def.accent}" aria-hidden="true">
            <span class="skin-swatch-dot"></span>
          </div>
          <div class="shop-item-body">
            <div class="shop-item-head">
              <h3>${escapeHtml(def.name)}</h3>
              <span class="tag">${escapeHtml(weaponsForSkin(id).length)} оружия</span>
            </div>
            <p class="shop-item-desc">${escapeHtml(def.description)}</p>
            <p class="shop-item-compare">Стартовое оружие: ${escapeHtml(starter.name)}</p>
            <div class="shop-item-actions">
              ${isCurrent
                ? '<button type="button" class="btn btn-equipped" disabled>✓ Надето</button>'
                : `<button type="button" class="btn btn-primary" data-skin="${id}">Надеть</button>`}
            </div>
          </div>
        </article>`;
      })
      .join('');
    el('skinGrid').innerHTML = `<div class="shop-grid">${html}</div>`;
  }

  _syncSkinLabel() {
    const label = el('skinBtnLabel');
    if (label) setText(label, `Скин: ${getSkin(this.sim.player.skin).shortName}`);
    document.body.classList.toggle('has-creeper-skin', this.sim.player.skin === 'creeper');
  }

  _syncDifficultyCards() {
    for (const btn of document.querySelectorAll('[data-difficulty]')) {
      const active = btn.dataset.difficulty === this.difficultyChoice;
      btn.classList.toggle('is-selected', active);
      btn.setAttribute('aria-pressed', String(active));
    }
    setText(el('difficultyHint'), DIFFICULTIES[this.difficultyChoice].description);
  }

  renderMenuProfile() {
    this._syncDifficultyCards();

    for (const diffId of DIFFICULTY_ORDER) {
      const record = this.profile.records[diffId];
      const row = el(`record-${diffId}`);
      if (row) {
        row.querySelector('[data-best-wave]').textContent = record.bestWave > 0 ? String(record.bestWave) : '—';
        row.querySelector('[data-best-score]').textContent = record.bestScore > 0 ? record.bestScore.toLocaleString('ru-RU') : '—';
      }
    }

    const skinBtn = el('menuSkinBtn');
    skinBtn.disabled = false;
    setText(skinBtn, `Скин: ${getSkin(this.profile.skin).shortName}`);
    this._syncSkinLabel();
  }

  renderPauseSummary() {
    setText(el('pauseWaveSummary'), `Волна ${this.sim.wave}`);
    setText(el('pauseKillsSummary'), `Убийств: ${this.sim.kills}`);
    setText(el('pauseScoreSummary'), `Очки: ${this.sim.score.toLocaleString('ru-RU')}`);
    setText(el('pauseDiffSummary'), DIFFICULTIES[this.sim.difficultyId]?.name || 'Нормально');
  }

  _renderGameOver(summary) {
    let newRecord = false;
    if (!summary.assisted) {
      const result = this.hooks.onRecordRun?.(summary);
      newRecord = Boolean(result?.isNewBestWave || result?.isNewBestScore);
    }
    setText(el('goWave'), summary.wave);
    setText(el('goKills'), summary.kills);
    setText(el('goScore'), summary.score.toLocaleString('ru-RU'));
    setText(el('goTime'), formatTime(summary.time));
    setText(el('goDifficulty'), DIFFICULTIES[summary.difficultyId]?.name || summary.difficultyId);

    el('goNewRecord').hidden = !newRecord;
    el('goAssistedNote').hidden = !summary.assisted;

    const cause = this.hooks.getLastDamageSource?.();
    setText(
      el('gameoverCause'),
      cause ? `Последний удар: ${cause}` : 'Мемы оказались убедительнее. Реванш уже ждёт!',
    );
    this.renderMenuProfile();
  }

  // ─────────────────────── Магазин ───────────────────────

  renderShop(tabId = this.shopTab) {
    this.shopTab = tabId;
    for (const btn of document.querySelectorAll('[data-shop-tab]')) {
      const active = btn.dataset.shopTab === tabId;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
      btn.tabIndex = active ? 0 : -1;
    }

    const panels = {
      weapons: el('shopPanelWeapons'),
      armor: el('shopPanelArmor'),
      upgrades: el('shopPanelUpgrades'),
    };
    for (const [id, panel] of Object.entries(panels)) {
      panel.hidden = id !== tabId;
    }

    setText(el('shopCoins'), formatCoins(this.sim.coins, this.sim.infiniteCoins));
    setText(el('shopSandboxBadge'), this.sim.assisted ? 'Режим песочницы · рекорды не сохраняются' : '');
    el('shopSandboxBadge').hidden = !this.sim.assisted;

    this._renderWeaponShop();
    this._renderArmorShop();
    this._renderUpgradeShop();
  }

  _renderWeaponShop() {
    const skinDef = getSkin(this.sim.player.skin);
    const currentStats = this.sim.getWeaponStats(this.sim.currentWeapon);
    const html = weaponsForSkin(this.sim.player.skin)
      .map((id) => {
        const def = WEAPONS[id];
        const stats = this.sim.getWeaponStats(id);
        const owned = this.sim.ownedWeapons.has(id);
        const equipped = this.sim.currentWeapon === id;
        const volleyDamage = stats.damage * stats.pellets;
        const dpsDiff =
          !equipped && owned
            ? Math.round(((stats.cycleDps - currentStats.cycleDps) / Math.max(1, currentStats.cycleDps)) * 100)
            : 0;
        const compareLabel = equipped
          ? 'Сейчас в руках'
          : owned
            ? `Сейчас в руках: ${WEAPONS[this.sim.currentWeapon].name}`
            : `${stats.cycleDps >= currentStats.cycleDps ? '+' : ''}${dpsDiff}% циклового DPS к текущему`;

        let buttonHtml = '';
        if (equipped) {
          buttonHtml = `<button type="button" class="btn btn-equipped" disabled>✓ Экипировано</button>`;
        } else if (owned) {
          buttonHtml = `<button type="button" class="btn btn-primary" data-action="weapon" data-id="${id}">Взять в руки</button>`;
        } else if (def.cost === null || def.cost === undefined) {
          buttonHtml = `<button type="button" class="btn btn-ghost" disabled>В стартовом наборе</button>`;
        } else {
          const afford = this.sim.canAfford(def.cost);
          buttonHtml = `<button type="button" class="btn ${afford ? 'btn-buy' : 'btn-disabled-look'}" data-action="weapon" data-id="${id}" aria-label="Купить ${escapeHtml(def.name)} за ${def.cost} монет">Купить · ${def.cost} ${ICON_COIN}</button>`;
        }

        return `
        <article class="shop-item ${equipped ? 'is-equipped' : ''}">
          <div class="shop-item-icon" style="--item-accent:${def.color}">${weaponIconSvg(id)}</div>
          <div class="shop-item-body">
            <div class="shop-item-head">
              <h3>${escapeHtml(def.name)}</h3>
              <span class="tag">${escapeHtml(def.tag)}</span>
            </div>
            <p class="shop-item-desc">${escapeHtml(def.description)}</p>
            <dl class="stat-grid">
              <div><dt>Урон</dt><dd>${volleyDamage}${def.pellets > 1 ? ` (${stats.damage}×${def.pellets})` : ''}</dd></div>
              <div><dt>DPS цикл.</dt><dd>${stats.cycleDps}</dd></div>
              <div><dt>Магазин</dt><dd>${stats.clipSize}</dd></div>
              <div><dt>Перезар.</dt><dd>${stats.reloadTime.toFixed(2)} с</dd></div>
            </dl>
            <p class="shop-item-compare">${escapeHtml(compareLabel)}</p>
            <div class="shop-item-actions">${buttonHtml}</div>
          </div>
        </article>`;
      })
      .join('');

    el('shopPanelWeapons').innerHTML =
      `<p class="shop-note-line">Оружие скина «${escapeHtml(skinDef.name)}» — чужое оружие скрыто.</p><div class="shop-grid">${html}</div>`;
  }

  _renderArmorShop() {
    const level = this.sim.upgrades.armor;
    const equippedId = this.sim.currentArmor;
    const cards = ARMOR_ORDER.map((id) => {
      const def = ARMORS[id];
      const owned = this.sim.armorOwned.has(id);
      const equipped = equippedId === id;
      const max = getArmorMaxDurability(id, level);
      const current = Math.round(this.sim.armorDurability[id] || 0);
      const quote = getRepairQuote(id, current, level);
      const durabilityPercent = max > 0 ? Math.round((current / max) * 100) : 0;

      let buyButton = '';
      if (owned) {
        buyButton = equipped
          ? `<button type="button" class="btn btn-ghost" data-action="unequip-armor" data-id="${id}">Снять броню</button>`
          : `<button type="button" class="btn btn-primary" data-action="armor" data-id="${id}">Экипировать (бесплатно)</button>`;
      } else {
        buyButton = `<button type="button" class="btn ${this.sim.canAfford(def.cost) ? 'btn-buy' : 'btn-disabled-look'}" data-action="armor" data-id="${id}">Купить · ${def.cost} ${ICON_COIN}</button>`;
      }

      const repairButton =
        owned && quote.missing > 0
          ? `<button type="button" class="btn ${this.sim.canAfford(quote.cost) ? 'btn-repair' : 'btn-disabled-look'}" data-action="repair" data-id="${id}">Починить до ${quote.max} · ${quote.cost} ${ICON_COIN}</button>`
          : owned
            ? `<button type="button" class="btn btn-equipped" disabled>Прочность полная</button>`
            : '';

      return `
        <article class="shop-item ${equipped ? 'is-equipped' : ''}">
          <div class="shop-item-icon shield-icon" style="--item-accent:${def.color}">
            ${ICON_SHIELD_LARGE}
          </div>
          <div class="shop-item-body">
            <div class="shop-item-head">
              <h3>${escapeHtml(def.name)}</h3>
              <span class="tag">${escapeHtml(def.perk)}</span>
            </div>
            <p class="shop-item-desc">
              Прочность брони ${max}. Броня поглощает урон первой; удар сильнее остатка брони идёт в здоровье.
            </p>
            ${owned ? `
              <div class="mini-bar armor-mini"><i style="transform:scaleX(${(durabilityPercent / 100).toFixed(3)})"></i></div>
              <p class="armor-durability-line">Сейчас: <strong>${current} / ${max}</strong> (${durabilityPercent}%)${equipped ? ' · <b class="equipped-mark">надета</b>' : ' · в инвентаре'}</p>
            ` : `<p class="shop-item-compare">Купленная броня остаётся у тебя: можно менять или снимать бесплатно.</p>`}
            <div class="shop-item-actions shop-item-actions-stack">
              ${buyButton}
              ${repairButton}
            </div>
          </div>
        </article>`;
    }).join('');

    const noArmorNote = `
      <div class="armor-summary-box ${equippedId === 'none' ? 'is-active' : ''}">
        <strong>Текущий комплект:</strong> ${escapeHtml(this.sim.getEquippedArmor().name)} ·
        Скорость бега сейчас: <b>${Math.round(this.sim.getCurrentMoveSpeed())} ед/с</b>.
        Переключение между купленной бронёй бесплатное, ремонт стоит монет по объёму восстановленной прочности.
      </div>`;

    el('shopPanelArmor').innerHTML = noArmorNote + `<div class="shop-grid">${cards}</div>`;
  }

  _renderUpgradeShop() {
    const html = UPGRADE_ORDER.map((id) => {
      const def = UPGRADES[id];
      const level = this.sim.upgrades[id] || 0;
      const maxed = level >= def.maxLevel;
      const cost = getUpgradeCost(id, level);
      const pips = Array.from({ length: def.maxLevel }, (_, i) =>
        `<span class="pip ${i < level ? 'is-filled' : ''}" aria-hidden="true"></span>`,
      ).join('');

      const button = maxed
        ? `<button type="button" class="btn btn-equipped" disabled>Максимум (${def.maxLevel}/${def.maxLevel})</button>`
        : `<button type="button" class="btn ${this.sim.canAfford(cost) ? 'btn-buy' : 'btn-disabled-look'}" data-action="upgrade" data-id="${id}">Улучшить · ${cost} ${ICON_COIN}</button>`;

      return `
        <article class="shop-item upgrade-item ${maxed ? 'is-maxed' : ''}">
          <div class="shop-item-icon upgrade-icon" style="--item-accent:${def.accent}">${UPGRADE_ICONS[id] || ''}</div>
          <div class="shop-item-body">
            <div class="shop-item-head">
              <h3>${escapeHtml(def.name)}</h3>
              <div class="pips" aria-label="Уровень ${level} из ${def.maxLevel}">${pips}</div>
            </div>
            <p class="shop-item-desc">${escapeHtml(def.description)}</p>
            <p class="shop-item-compare">${escapeHtml(maxed ? `Максимум: ${getUpgradePreview(id, level - 1).split('→')[1]?.trim() || 'уровень 5'}` : getUpgradePreview(id, level))}</p>
            <div class="shop-item-actions">${button}</div>
          </div>
        </article>`;
    }).join('');

    el('shopPanelUpgrades').innerHTML = `<div class="shop-grid">${html}</div>`;
  }

  // ─────────────────────── HUD каждый кадр (с кэшем текста) ───────────────────────

  updateHud(hudBottomOut) {
    if (this.screen !== 'game') return;
    const sim = this.sim;
    const player = sim.player;

    setBarScale(this.hpFill, player.health / Math.max(1, player.maxHealth));
    setText(this.hpText, `${Math.ceil(player.health)} / ${player.maxHealth}`);
    this.hpFill.parentElement.classList.toggle('is-critical', player.health / Math.max(1, player.maxHealth) < 0.3);

    const armor = sim.getEquippedArmor();
    this.armorRow.classList.toggle('has-armor', armor.id !== 'none');
    if (armor.id !== 'none') {
      setText(this.armorText, `${Math.ceil(armor.current)} / ${armor.max}`);
      setBarScale(this.armorFill, armor.current / Math.max(1, armor.max));
    } else {
      setText(this.armorText, 'Нет брони');
      setBarScale(this.armorFill, 0);
    }

    setText(this.coinsText, formatCoins(sim.coins, sim.infiniteCoins));
    this.sandboxBadge.hidden = !sim.assisted;
    setText(this.medkitCountText, sim.medkits.length);

    const spec = sim.waveSpec;
    const wavePhase = sim.waveState.phase;
    if (wavePhase === 'break') {
      const secs = Math.max(0, Math.ceil(sim.waveState.timer));
      setText(this.wavePill, sim.wave === 1 ? 'Подготовка' : `Перерыв → Волна ${sim.wave}`);
      setText(this.waveTimerText, `через ${secs} с`);
      setBarScale(this.waveProgressFill, sim.waveState.timer / Math.max(1, sim.waveState.duration));
    } else {
      const left = sim.remainingEnemies();
      setText(
        this.wavePill,
        `${spec.isBossWave ? 'БОСС · ' : ''}Волна ${sim.wave}`,
      );
      setText(this.waveTimerText, `осталось: ${left}`);
      const total = Math.max(1, spec.totalCount);
      setBarScale(this.waveProgressFill, left / total);
    }

    // Комбо видно только при множителе больше ×1 (не мелькает бесполезным ×1).
    const mult = sim.comboMultiplier;
    this.comboBadge.hidden = mult <= 1 || sim.comboTimer <= 0;
    if (!this.comboBadge.hidden) {
      setText(this.comboText, `×${mult.toFixed(1).replace('.0', '')}`);
      el('comboTimeFill').style.transform = `scaleX(${(sim.comboTimer / PLAYER.comboTimeout).toFixed(3)})`;
    }

    // Босс-бар: ближайший живой босс.
    const boss = sim.enemies.find((e) => e.isBoss && !e.dead);
    this.bossWrap.hidden = !boss;
    if (boss) {
      setText(this.bossName, `Босс: ${boss.label.replace('\n', ' ')}`);
      setText(this.bossHpText, `${Math.ceil(boss.health)} / ${boss.maxHealth}`);
      setBarScale(this.bossFill, boss.health / boss.maxHealth);
    }

    // Оружие, слоты и перезарядка. Слоты пересобираются только при смене скина/патронов/владельца,
    // а не каждый кадр — getWeaponStats не аллоцируется впустую 60 раз в секунду.
    const weaponSig = [
      sim.player.skin,
      sim.currentWeapon,
      [...sim.ownedWeapons].sort().join(','),
      WEAPON_ORDER.map((id) => sim.ammo[id] ?? 0).join(','),
      UPGRADE_ORDER.map((key) => sim.upgrades[key] || 0).join(','),
    ].join('|');
    if (weaponSig !== this._lastWeaponHudSig) {
      this._lastWeaponHudSig = weaponSig;
      for (const [id, nodes] of this.weaponSlotNodes) {
        const owned = sim.ownedWeapons.has(id);
        const equipped = sim.currentWeapon === id;
        nodes.button.classList.toggle('is-equipped', equipped);
        nodes.button.classList.toggle('is-unowned', !owned);
        nodes.button.setAttribute('aria-pressed', String(equipped));
        const stats = sim.getWeaponStats(id);
        const ammo = sim.ammo[id] ?? stats.clipSize;
        setText(nodes.ammo, owned ? `${ammo}/${stats.clipSize}` : String(WEAPONS[id].cost ?? '—'));
        nodes.button.title = owned
          ? `${WEAPONS[id].name} (${[...weaponsForSkin(sim.player.skin)].indexOf(id) + 1})`
          : `${WEAPONS[id].name} — купить за ${WEAPONS[id].cost} монет в магазине`;
      }
    }

    this.reloadWrap.classList.toggle('is-active', sim.reload.active);
    this.reloadWrap.hidden = !sim.reload.active;
    if (sim.reload.active) {
      setText(this.reloadText, `Перезарядка ${Math.round(sim.reload.progress * 100)}%`);
      setBarScale(this.reloadFill, sim.reload.progress);
    }

    this.skipBreakWrap.hidden = wavePhase !== 'break' || (this.stack.length > 0 && this.topOverlay !== null);
    if (wavePhase === 'break') {
      const textBtn = el('skipBreakBtn');
      setText(textBtn, sim.wave === 1 ? `Начать волну ${sim.wave} сейчас` : `Начать волну ${sim.wave} сейчас`);
    }
    setText(this.breakRewardText, wavePhase === 'break' && sim.waveState.lastReward
      ? `Волна ${sim.waveState.lastReward.completedWave} пройдена · бонус +${sim.waveState.lastReward.total} монет${sim.waveState.lastReward.healed > 0 ? ` · +${sim.waveState.lastReward.healed} HP` : ''}`
      : 'Следующая волна придёт автоматически');

    // Магазин открыт — следим за балансом (подбираются монеты).
    if (!this.overlays.shop.hidden && el('shopCoins').textContent !== formatCoins(sim.coins, sim.infiniteCoins)) {
      setText(el('shopCoins'), formatCoins(sim.coins, sim.infiniteCoins));
    }

    if (hudBottomOut) {
      const weaponRect = this.weaponSlotsContainer.getBoundingClientRect();
      hudBottomOut.bottom = weaponRect.height > 0 && !this.overlays.shop.hidden ? weaponRect.bottom : weaponRect.bottom || 0;
      hudBottomOut.top = weaponRect.top || window.innerHeight - 90;
    }
  }

  updatePresentation(dt, simActive) {
    if (this.bannerRemaining > 0) {
      this.bannerRemaining = Math.max(0, this.bannerRemaining - dt);
      if (this.bannerRemaining === 0) this.banner.classList.remove('is-visible');
    }

    if (this.vignetteAlpha > 0.004) {
      this.vignetteAlpha = Math.max(0, this.vignetteAlpha - dt * 1.6);
      this.damageVignette.style.opacity = this.vignetteAlpha.toFixed(3);
    } else if (this.damageVignette.style.opacity !== '0') {
      this.damageVignette.style.opacity = '0';
    }

    for (let i = this.toastItems.length - 1; i >= 0; i -= 1) {
      const item = this.toastItems[i];
      item.age += dt;
      if (item.age >= item.duration) {
        item.node.remove();
        this.toastItems.splice(i, 1);
      }
    }

    for (const item of this.floatPool) {
      if (!item.active) continue;
      if (simActive) item.age += dt;
      if (item.age >= item.duration) {
        item.active = false;
        item.node.hidden = true;
      }
    }
  }

  updateFloatPositions(renderer) {
    for (const item of this.floatPool) {
      if (!item.active) continue;
      const p = item.age / item.duration;
      const screen = renderer.worldToScreen(item.x, item.y);
      const driftY = -34 * (1 - (1 - p) * (1 - p));
      item.node.style.transform = `translate(-50%, -50%) translate(${screen.x.toFixed(1)}px, ${(screen.y + driftY).toFixed(1)}px)`;
      item.node.style.opacity = p < 0.65 ? '1' : String(Math.max(0, 1 - (p - 0.65) / 0.35));
    }
  }

  spawnFloat(worldX, worldY, text, className = '') {
    const item = this.floatPool[this.floatCursor % this.floatPool.length];
    this.floatCursor += 1;
    item.active = true;
    item.x = worldX + (Math.random() * 16 - 8);
    item.y = worldY - 22;
    item.age = 0;
    item.duration = 0.85;
    item.node.hidden = false;
    item.node.className = `float-text ${className}`.trim();
    setText(item.node, text);
  }

  showWaveBanner(title, subtitle = '', kind = 'info', duration = 2.8) {
    setText(this.bannerTitle, title);
    setText(this.bannerSubtitle, subtitle);
    this.banner.className = `wave-banner kind-${kind}`;
    // Перезапуск CSS-анимации появления.
    void this.banner.offsetWidth;
    this.banner.classList.add('is-visible');
    this.bannerRemaining = duration;
  }

  toast(message, type = 'info', options = {}) {
    const dedupeKey = options.dedupeKey || message;
    const now = performance.now();
    const last = this.lastToastAt.get(dedupeKey) ?? -Infinity;
    if (now - last < (options.minGapMs ?? 1800)) return;
    this.lastToastAt.set(dedupeKey, now);

    while (this.toastItems.length >= 3) {
      const oldest = this.toastItems.shift();
      oldest.node.remove();
    }
    const node = document.createElement('div');
    node.className = `toast toast-${type}`;
    node.textContent = message;
    this.toastHost.append(node);
    this.toastItems.push({ node, age: 0, duration: options.duration ?? 2.9 });
  }

  // ─────────────────────── События симуляции → HUD/звук/эффекты ───────────────────────

  _buildWeaponBar(skinId = this.sim.player.skin) {
    this.weaponSlotsContainer.innerHTML = '';
    this.weaponSlotNodes = new Map();
    this._lastWeaponHudSig = null;
    weaponsForSkin(skinId).forEach((id, index) => {
      const def = WEAPONS[id];
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'weapon-slot';
      button.dataset.weapon = id;
      button.setAttribute('aria-label', `${def.name} (${index + 1})`);
      button.innerHTML = `
        <span class="weapon-key" aria-hidden="true">${index + 1}</span>
        <span class="weapon-slot-icon" style="color:${def.color}">${weaponIconSvg(id)}</span>
        <span class="weapon-slot-name">${escapeHtml(def.shortName)}</span>
        <span class="weapon-slot-ammo">—</span>`;
      this.weaponSlotsContainer.append(button);
      this.weaponSlotNodes.set(id, {
        button,
        ammo: button.querySelector('.weapon-slot-ammo'),
      });
    });
  }
}
