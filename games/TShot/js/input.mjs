/**
 * Единый ввод для клавиатуры/мыши, тач-джойстика, кнопки огня и гибридных устройств.
 * Клавиши привязаны к e.code (физической клавише), поэтому WASD работает и в русской раскладке.
 * Мультитач отслеживается по pointerId: вторая палец на ОГНЬ не сбивает джойстик.
 */

import { normalizeVector } from './math.mjs';

const MOVE_CODES = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

/** Чистая функция вектора движения по набору e.code (удобно тестировать). */
export function getKeyboardVector(codes) {
  const has =
    typeof codes?.has === 'function'
      ? (code) => codes.has(code)
      : (code) => Boolean(codes?.[code]);

  let x = 0;
  let y = 0;
  if (has('KeyA') || has('ArrowLeft')) x -= 1;
  if (has('KeyD') || has('ArrowRight')) x += 1;
  if (has('KeyW') || has('ArrowUp')) y -= 1;
  if (has('KeyS') || has('ArrowDown')) y += 1;

  const vector = normalizeVector(x, y);
  return { x: vector.x, y: vector.y };
}

/** Режим показа сенсорных кнопок: авто — по последнему реальному способу ввода. */
export function resolveTouchMode(modeSetting = 'auto', lastInputKind = 'mouse') {
  if (modeSetting === 'on') return true;
  if (modeSetting === 'off') return false;
  return lastInputKind === 'touch';
}

function isEditableTarget(target) {
  if (!target || typeof target.closest !== 'function') return false;
  return Boolean(
    target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]'),
  );
}

export class InputManager {
  constructor({
    canvas,
    joystickElement,
    joystickKnob,
    shootButton,
    isGameplayActive = () => false,
    onAction = () => {},
    onActivity = () => {},
  }) {
    this.canvas = canvas;
    this.joystickElement = joystickElement;
    this.joystickKnob = joystickKnob;
    this.shootButton = shootButton;
    this.isGameplayActive = isGameplayActive;
    this.onAction = onAction;
    this.onActivity = onActivity;

    this.keys = new Set();
    this.spaceDown = false;
    this.mouse = {
      clientX: globalThis.innerWidth ? globalThis.innerWidth / 2 : 500,
      clientY: globalThis.innerHeight ? globalThis.innerHeight / 2 : 300,
      localX: globalThis.innerWidth ? globalThis.innerWidth / 2 : 500,
      localY: globalThis.innerHeight ? globalThis.innerHeight / 2 : 300,
      down: false,
      active: false,
    };

    this.joystickPointerId = null;
    this.joystickVector = { x: 0, y: 0 };
    this.joystickMetrics = null;
    this.firePointers = new Set();
    this.tapFireUntil = 0;
    this.wheelAccum = 0;
    this.lastWheelCycleAt = 0;

    this._bindKeyboard();
    this._bindMouse();
    this._bindJoystick();
    this._bindFireButton();
  }

  _bindKeyboard() {
    globalThis.addEventListener('keydown', (event) => {
      if (event.code === 'Escape') {
        event.preventDefault();
        if (!event.repeat) this.onAction('escape');
        return;
      }

      if (isEditableTarget(event.target)) return;

      if (event.code === 'KeyM' && !event.repeat) {
        event.preventDefault();
        this.onAction('toggleSound');
        return;
      }

      if (event.code === 'KeyP' && !event.repeat) {
        event.preventDefault();
        this.onAction('pauseToggle');
        return;
      }

      if (!this.isGameplayActive()) return;

      if (MOVE_CODES.has(event.code)) {
        event.preventDefault();
        this.keys.add(event.code);
        this.onActivity('keyboard');
        return;
      }

      if (event.code === 'Space') {
        event.preventDefault();
        this.spaceDown = true;
        this.onActivity('keyboard');
        return;
      }

      if (event.repeat) return;

      switch (event.code) {
        case 'KeyR':
          event.preventDefault();
          this.onAction('reload');
          break;
        case 'KeyB':
          event.preventDefault();
          this.onAction('openShop');
          break;
        case 'KeyQ':
          event.preventDefault();
          this.onAction('cycleWeapon', -1);
          break;
        case 'KeyE':
          event.preventDefault();
          this.onAction('cycleWeapon', 1);
          break;
        case 'KeyH':
          event.preventDefault();
          this.onAction('toggleHelp');
          break;
        case 'KeyK':
          event.preventDefault();
          this.onAction('cycleSkin');
          break;
        default: {
          if (/^Digit[1-9]$/.test(event.code)) {
            event.preventDefault();
            this.onAction('weaponSlot', Number(event.code.slice(5)) - 1);
            this.onActivity('keyboard');
          }
          break;
        }
      }
    });

    globalThis.addEventListener('keyup', (event) => {
      this.keys.delete(event.code);
      if (event.code === 'Space') this.spaceDown = false;
    });

    globalThis.addEventListener('blur', () => this.reset());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.reset();
    });
  }

  _updateMousePosition(event) {
    const rect = this.canvas.getBoundingClientRect();
    this.mouse.clientX = event.clientX;
    this.mouse.clientY = event.clientY;
    this.mouse.localX = event.clientX - rect.left;
    this.mouse.localY = event.clientY - rect.top;
    this.mouse.active = true;
  }

  _bindMouse() {
    this.canvas.addEventListener('pointermove', (event) => {
      if (event.pointerType === 'touch') return;
      this._updateMousePosition(event);
    });

    this.canvas.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'touch') {
        this.onActivity('touch');
        return;
      }
      this.onActivity('mouse');
      if (event.button !== 0 || !this.isGameplayActive()) return;
      this._updateMousePosition(event);
      this.mouse.down = true;
      try {
        this.canvas.setPointerCapture(event.pointerId);
      } catch {
        // Захват указателя необязателен.
      }
    });

    // pointerup на window — кнопка мыши не «залипает», если отпустили вне canvas.
    globalThis.addEventListener('pointerup', (event) => {
      if (event.pointerType === 'touch') return;
      this.mouse.down = false;
    });
    globalThis.addEventListener('pointercancel', () => {
      this.mouse.down = false;
    });
    this.canvas.addEventListener('contextmenu', (event) => event.preventDefault());

    this.canvas.addEventListener(
      'wheel',
      (event) => {
        if (!this.isGameplayActive()) return;
        event.preventDefault();
        const now = performance.now();
        this.wheelAccum += event.deltaY;
        if (Math.abs(this.wheelAccum) >= 30 && now - this.lastWheelCycleAt > 130) {
          this.onAction('cycleWeapon', this.wheelAccum > 0 ? 1 : -1);
          this.onActivity('mouse');
          this.wheelAccum = 0;
          this.lastWheelCycleAt = now;
        }
      },
      { passive: false },
    );
  }

  _bindJoystick() {
    const zone = this.joystickElement;
    if (!zone) return;

    zone.addEventListener(
      'pointerdown',
      (event) => {
        if (!this.isGameplayActive() || this.joystickPointerId !== null) return;
        event.preventDefault();
        this.onActivity('touch');
        this.joystickPointerId = event.pointerId;
        const rect = zone.getBoundingClientRect();
        this.joystickMetrics = {
          cx: rect.left + rect.width / 2,
          cy: rect.top + rect.height / 2,
          radius: Math.max(24, rect.width * 0.34),
        };
        try {
          zone.setPointerCapture(event.pointerId);
        } catch {
          // Работает и без явного capture.
        }
        this._updateJoystick(event.clientX, event.clientY);
      },
      { passive: false },
    );

    zone.addEventListener(
      'pointermove',
      (event) => {
        if (event.pointerId !== this.joystickPointerId) return;
        event.preventDefault();
        this._updateJoystick(event.clientX, event.clientY);
      },
      { passive: false },
    );

    const finish = (event) => {
      if (event.pointerId !== this.joystickPointerId) return;
      this._resetJoystick();
    };
    zone.addEventListener('pointerup', finish);
    zone.addEventListener('pointercancel', finish);
    zone.addEventListener('lostpointercapture', finish);
  }

  _updateJoystick(clientX, clientY) {
    const metrics = this.joystickMetrics;
    if (!metrics) return;
    const dx = clientX - metrics.cx;
    const dy = clientY - metrics.cy;
    const rawDistance = Math.hypot(dx, dy);
    const maxTravel = metrics.radius;
    const clampedDistance = Math.min(maxTravel, rawDistance);
    const ux = rawDistance > 0.001 ? dx / rawDistance : 0;
    const uy = rawDistance > 0.001 ? dy / rawDistance : 0;

    const normalizedLength = clampedDistance / maxTravel;
    const deadZone = 0.1;
    const strength = normalizedLength <= deadZone
      ? 0
      : (normalizedLength - deadZone) / (1 - deadZone);

    this.joystickVector = { x: ux * strength, y: uy * strength };
    const knobX = ux * clampedDistance;
    const knobY = uy * clampedDistance;
    if (this.joystickKnob) {
      this.joystickKnob.style.transform = `translate(calc(-50% + ${knobX.toFixed(1)}px), calc(-50% + ${knobY.toFixed(1)}px))`;
    }
  }

  _resetJoystick() {
    this.joystickPointerId = null;
    this.joystickVector = { x: 0, y: 0 };
    this.joystickMetrics = null;
    if (this.joystickKnob) {
      this.joystickKnob.style.transform = 'translate(-50%, -50%)';
    }
  }

  _bindFireButton() {
    const button = this.shootButton;
    if (!button) return;

    button.addEventListener(
      'pointerdown',
      (event) => {
        if (!this.isGameplayActive()) return;
        event.preventDefault();
        this.onActivity('touch');
        this.firePointers.add(event.pointerId);
        button.classList.add('is-pressed');
        try {
          button.setPointerCapture(event.pointerId);
        } catch {
          // Не критично.
        }
      },
      { passive: false },
    );

    const release = (event) => {
      this.firePointers.delete(event.pointerId);
      if (this.firePointers.size === 0) button.classList.remove('is-pressed');
    };
    button.addEventListener('pointerup', release);
    button.addEventListener('pointercancel', release);
    button.addEventListener('lostpointercapture', release);

    // Запуск с клавиатуры/скринридера (click с detail === 0) даёт импульс огня без двойного выстрела после тача.
    button.addEventListener('click', (event) => {
      if (event.detail === 0 && this.isGameplayActive()) {
        this.tapFireUntil = performance.now() + 160;
      }
    });
  }

  getSnapshot() {
    const keyboard = getKeyboardVector(this.keys);
    const combined = normalizeVector(keyboard.x + this.joystickVector.x, keyboard.y + this.joystickVector.y);
    const touchFire = this.firePointers.size > 0 || performance.now() < this.tapFireUntil;

    return {
      moveX: combined.x,
      moveY: combined.y,
      pointerShoot: this.mouse.down,
      autoAimShoot: this.spaceDown || touchFire,
      mouseClientX: this.mouse.clientX,
      mouseClientY: this.mouse.clientY,
      mouseLocalX: this.mouse.localX,
      mouseLocalY: this.mouse.localY,
    };
  }

  reset() {
    this.keys.clear();
    this.spaceDown = false;
    this.mouse.down = false;
    this.firePointers.clear();
    this.tapFireUntil = 0;
    this.wheelAccum = 0;
    if (this.shootButton) this.shootButton.classList.remove('is-pressed');
    this._resetJoystick();
  }
}
