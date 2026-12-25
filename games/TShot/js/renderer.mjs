/**
 * Рендер TShot на Canvas 2D с поддержкой Retina/HiDPI, масштабирования камеры и culling.
 * Камера работает в мировых координатах, а интерфейс мира (подписи, полоски HP, прицел)
 * масштабируется обратно на zoom, чтобы оставаться читаемым на любых экранах.
 */

import { PLAYER, WORLD_SIZE } from './config.mjs';
import {
  getBossFanAngles,
  getBossRingAngles,
} from './balance.mjs';
import {
  clamp,
  clampCameraCenter,
  computeCameraZoom,
  fitLabelFontSize,
  lerp,
  raycastDistance,
  screenToWorld as toWorldCoords,
  worldToScreen as toScreenCoords,
} from './math.mjs';

function roundedRect(ctx, x, y, w, h, radius) {
  const r = Math.max(0, Math.min(radius, Math.abs(w) / 2, Math.abs(h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export class GameRenderer {
  constructor({ canvas, minimapCanvas = null, textures }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.minimapCanvas = minimapCanvas;
    this.minimapCtx = minimapCanvas ? minimapCanvas.getContext('2d') : null;
    this.textures = textures;

    this.width = 1;
    this.height = 1;
    this.dpr = 1;
    this.rectLeft = 0;
    this.rectTop = 0;
    this.minimapCssWidth = 128;
    this.minimapCssHeight = 128;
    this.touchMode = false;

    this.camera = { x: WORLD_SIZE / 2, y: WORLD_SIZE / 2, zoom: 1 };
    this.shakeStrength = 0;
    this._labelFontCache = new Map();
    this._minimapTick = 0;
  }

  /** Позиция между прошлым и текущим фиксированным шагом — рендер не дёргается на высоких Гц. */
  _interpX(entity, alpha) {
    return alpha >= 1 || !Number.isFinite(entity.prevX) ? entity.x : entity.prevX + (entity.x - entity.prevX) * alpha;
  }

  _interpY(entity, alpha) {
    return alpha >= 1 || !Number.isFinite(entity.prevY) ? entity.y : entity.prevY + (entity.y - entity.prevY) * alpha;
  }

  resize(touchMode = this.touchMode, sim = null) {
    this.touchMode = Boolean(touchMode);
    const rect = this.canvas.getBoundingClientRect();
    this.width = Math.max(1, rect.width || globalThis.innerWidth || 1);
    this.height = Math.max(1, rect.height || globalThis.innerHeight || 1);
    this.rectLeft = rect.left || 0;
    this.rectTop = rect.top || 0;
    this.dpr = Math.min(Math.max(1, globalThis.devicePixelRatio || 1), 2);

    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);

    if (this.minimapCanvas) {
      const mapRect = this.minimapCanvas.getBoundingClientRect();
      this.minimapCssWidth = mapRect.width || 128;
      this.minimapCssHeight = mapRect.height || 128;
      this.minimapCanvas.width = Math.max(1, Math.round(this.minimapCssWidth * this.dpr));
      this.minimapCanvas.height = Math.max(1, Math.round(this.minimapCssHeight * this.dpr));
    }

    this.camera.zoom = computeCameraZoom(this.width, this.height, this.touchMode);
    if (sim) {
      this.snapToPlayer(sim);
    } else {
      this._clampCamera();
    }
  }

  snapToPlayer(sim) {
    this.camera.x = sim.player.x;
    this.camera.y = sim.player.y;
    this.camera.zoom = computeCameraZoom(this.width, this.height, this.touchMode);
    this._clampCamera();
  }

  addShake(power) {
    this.shakeStrength = Math.min(20, this.shakeStrength + Math.max(0, power));
  }

  screenToWorld(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const w = rect.width || this.width;
    const h = rect.height || this.height;
    return toWorldCoords(
      clientX - rect.left,
      clientY - rect.top,
      this.camera,
      w,
      h,
    );
  }

  worldToScreen(worldX, worldY) {
    return toScreenCoords(worldX, worldY, this.camera, this.width, this.height);
  }

  _clampCamera() {
    this.camera.x = clampCameraCenter(this.camera.x, this.width / this.camera.zoom, WORLD_SIZE);
    this.camera.y = clampCameraCenter(this.camera.y, this.height / this.camera.zoom, WORLD_SIZE);
  }

  _updateCamera(sim, dt, touchMode, options) {
    if (touchMode !== this.touchMode) {
      this.touchMode = touchMode;
      this.camera.zoom = computeCameraZoom(this.width, this.height, this.touchMode);
    }
    const targetZoom = computeCameraZoom(this.width, this.height, touchMode);
    this.camera.zoom = lerp(this.camera.zoom, targetZoom, 1 - Math.exp(-10 * dt));

    let lookX = clamp(sim.player.velX * 0.12, -52, 52);
    let lookY = clamp(sim.player.velY * 0.12, -52, 52);
    if (options.aimMode === 'pointer' && Number.isFinite(options.aimWorldX)) {
      lookX += clamp((options.aimWorldX - sim.player.x) * 0.06, -55, 55);
      lookY += clamp((options.aimWorldY - sim.player.y) * 0.06, -55, 55);
    }

    const follow = 1 - Math.exp(-12 * dt);
    this.camera.x = lerp(this.camera.x, sim.player.x + lookX, follow);
    this.camera.y = lerp(this.camera.y, sim.player.y + lookY, follow);
    this._clampCamera();
  }

  render(sim, options = {}) {
    if (!this.ctx) return;
    const dt = clamp(Number(options.dt) || 1 / 60, 0.001, 0.1);
    const alpha = clamp(Number(options.alpha ?? 1), 0, 1);
    const time = Number.isFinite(options.time) ? options.time : performance.now() / 1000;
    const touchMode = Boolean(options.touchMode);
    const shakeEnabled = options.shakeEnabled !== false;

    this._updateCamera(sim, dt, touchMode, options);

    if (shakeEnabled && this.shakeStrength > 0.1) {
      this.shakeStrength *= Math.exp(-14 * dt);
    } else {
      this.shakeStrength = 0;
    }
    const shakeX = (Math.random() * 2 - 1) * this.shakeStrength;
    const shakeY = (Math.random() * 2 - 1) * this.shakeStrength;

    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#070504';
    ctx.fillRect(0, 0, this.width, this.height);

    const halfWorldW = this.width / (2 * this.camera.zoom);
    const halfWorldH = this.height / (2 * this.camera.zoom);
    const view = {
      minX: this.camera.x - halfWorldW - 110,
      maxX: this.camera.x + halfWorldW + 110,
      minY: this.camera.y - halfWorldH - 110,
      maxY: this.camera.y + halfWorldH + 110,
    };

    ctx.save();
    ctx.translate(this.width / 2 + shakeX, this.height / 2 + shakeY);
    ctx.scale(this.camera.zoom, this.camera.zoom);
    ctx.translate(-this.camera.x, -this.camera.y);

    this._drawArenaFloor(ctx, sim, view, options);

    // Подсказка линии автонаведения рисуется до укрытий — луч не «просвечивает» сквозь стены.
    if (options.showAimGuide && sim.status === 'running') {
      const target = sim.enemies.find((e) => e.id === sim.aimTargetId && !e.dead);
      if (target) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 211, 77, 0.26)';
        ctx.lineWidth = 1.6 / this.camera.zoom;
        ctx.setLineDash([6 / this.camera.zoom, 8 / this.camera.zoom]);
        ctx.beginPath();
        ctx.moveTo(sim.player.x, sim.player.y);
        ctx.lineTo(target.x, target.y);
        ctx.stroke();
        ctx.restore();
      }
    }

    this._drawGroundEffectsAndTelegraphs(ctx, sim, view, time);

    for (const coin of sim.coinDrops) {
      if (!coin.magnetized) this._drawCoin(ctx, coin, time, alpha);
    }
    for (const medkit of sim.medkits) {
      if (medkit.x >= view.minX && medkit.x <= view.maxX && medkit.y >= view.minY && medkit.y <= view.maxY) {
        this._drawMedkit(ctx, medkit, time);
      }
    }

    this._drawBarriers(ctx, sim.barriers, view);
    this._drawEnemies(ctx, sim.enemies, view, time, alpha);
    this._drawPlayer(ctx, sim, time, alpha);

    for (const coin of sim.coinDrops) {
      if (coin.magnetized) this._drawCoin(ctx, coin, time, alpha);
    }
    this._drawProjectiles(ctx, sim, view, alpha);
    this._drawParticles(ctx, sim.particles, view);

    ctx.restore();

    // Экранные слои: индикаторы за кадром и прицел курсора.
    if (sim.status === 'running' && !options.modalOpen) {
      this._drawOffscreenIndicators(ctx, sim, touchMode, Number(options.hudBottom) || 104);
      if (options.aimMode === 'pointer' && Number.isFinite(options.mouseScreenX)) {
        this._drawCursorReticle(ctx, options.mouseScreenX, options.mouseScreenY, Boolean(options.firing));
      }
    }

    this._drawMinimap(sim);
  }

  _drawArenaFloor(ctx, sim, view, options) {
    const zoom = this.camera.zoom;
    const size = sim.worldSize;

    // Земля арены и тёмное пространство за её границами.
    ctx.fillStyle = '#17130f';
    ctx.fillRect(0, 0, size, size);

    const grid = 80;
    ctx.lineWidth = 1 / zoom;
    ctx.strokeStyle = 'rgba(255, 214, 120, 0.055)';
    ctx.beginPath();
    const startX = Math.max(0, Math.floor(view.minX / grid) * grid);
    const endX = Math.min(size, Math.ceil(view.maxX / grid) * grid);
    const startY = Math.max(0, Math.floor(view.minY / grid) * grid);
    const endY = Math.min(size, Math.ceil(view.maxY / grid) * grid);
    for (let x = startX; x <= endX; x += grid) {
      ctx.moveTo(x, Math.max(0, view.minY));
      ctx.lineTo(x, Math.min(size, view.maxY));
    }
    for (let y = startY; y <= endY; y += grid) {
      ctx.moveTo(Math.max(0, view.minX), y);
      ctx.lineTo(Math.min(size, view.maxX), y);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 190, 60, 0.09)';
    ctx.lineWidth = 1.5 / zoom;
    ctx.beginPath();
    for (let x = Math.max(0, Math.floor(view.minX / 320) * 320); x <= endX; x += 320) {
      ctx.moveTo(x, Math.max(0, view.minY));
      ctx.lineTo(x, Math.min(size, view.maxY));
    }
    for (let y = Math.max(0, Math.floor(view.minY / 320) * 320); y <= endY; y += 320) {
      ctx.moveTo(Math.max(0, view.minX), y);
      ctx.lineTo(Math.min(size, view.maxX), y);
    }
    ctx.stroke();

    // Центральная площадка безопасного старта.
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 215, 0, 0.12)';
    ctx.lineWidth = 2 / zoom;
    ctx.setLineDash([12 / zoom, 12 / zoom]);
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, 118, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Заметная неоновая рамка арены.
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 215, 0, 0.28)';
    ctx.lineWidth = 18;
    ctx.strokeRect(0, 0, size, size);
    ctx.strokeStyle = '#ffd34e';
    ctx.lineWidth = 4;
    ctx.strokeRect(0, 0, size, size);
    ctx.restore();

    void options;
  }

  _drawGroundEffectsAndTelegraphs(ctx, sim, view, time) {
    const zoom = this.camera.zoom;

    for (const effect of sim.effects) {
      if (effect.x < view.minX - effect.radius || effect.x > view.maxX + effect.radius) continue;
      if (effect.y < view.minY - effect.radius || effect.y > view.maxY + effect.radius) continue;
      const p = clamp(effect.age / Math.max(0.01, effect.duration), 0, 1);
      const eased = 1 - (1 - p) * (1 - p);
      if (effect.type === 'explosion') {
        ctx.fillStyle = `rgba(255, 108, 36, ${(1 - p) * 0.18})`;
        ctx.beginPath();
        ctx.arc(effect.x, effect.y, effect.radius * (0.3 + eased * 0.7), 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = `rgba(255, 205, 90, ${(1 - p) * 0.85})`;
        ctx.lineWidth = (10 * (1 - p) + 2) / zoom;
        ctx.beginPath();
        ctx.arc(effect.x, effect.y, effect.radius * (0.2 + eased * 0.8), 0, Math.PI * 2);
        ctx.stroke();
      } else if (effect.type === 'shockRing') {
        ctx.strokeStyle = `rgba(255, 61, 113, ${(1 - p) * 0.7})`;
        ctx.lineWidth = 4 / zoom;
        ctx.beginPath();
        ctx.arc(effect.x, effect.y, effect.radius * eased, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    for (const enemy of sim.enemies) {
      if (enemy.dead || enemy.windup <= 0 || enemy.spawnTimer > 0) continue;
      if (enemy.x < view.minX - 100 || enemy.x > view.maxX + 100) continue;
      const progress = 1 - enemy.windup / Math.max(0.05, enemy.windupDuration);
      const alpha = 0.3 + progress * 0.5;
      ctx.save();
      ctx.strokeStyle = `rgba(255, 61, 113, ${alpha})`;
      ctx.lineWidth = (2.2 + progress * 2) / zoom;
      ctx.setLineDash([10 / zoom, 7 / zoom]);

      if (enemy.behavior === 'boss' && enemy.pattern === 1) {
        ctx.beginPath();
        ctx.arc(enemy.x, enemy.y, enemy.visualSize * 0.62 + Math.sin(time * 14) * 3, 0, Math.PI * 2);
        ctx.stroke();
        const r0 = enemy.radius + 12;
        const r1 = enemy.radius + 52 + progress * 12;
        for (const angle of getBossRingAngles(sim.wave, enemy.ringOffset)) {
          ctx.beginPath();
          ctx.moveTo(enemy.x + Math.cos(angle) * r0, enemy.y + Math.sin(angle) * r0);
          ctx.lineTo(enemy.x + Math.cos(angle) * r1, enemy.y + Math.sin(angle) * r1);
          ctx.stroke();
        }
      } else {
        const angles =
          enemy.behavior === 'boss'
            ? getBossFanAngles(sim.wave, enemy.aimAngle)
            : [enemy.aimAngle];
        const maxDist = enemy.behavior === 'boss' ? 1000 : 1100;
        for (const angle of angles) {
          const rayLength = raycastDistance(enemy.x, enemy.y, angle, maxDist, sim.barriers, 4);
          ctx.beginPath();
          ctx.moveTo(enemy.x, enemy.y);
          ctx.lineTo(enemy.x + Math.cos(angle) * rayLength, enemy.y + Math.sin(angle) * rayLength);
          ctx.stroke();
          if (enemy.behavior !== 'boss') {
            const endX = enemy.x + Math.cos(angle) * rayLength;
            const endY = enemy.y + Math.sin(angle) * rayLength;
            ctx.setLineDash([]);
            ctx.beginPath();
            ctx.arc(endX, endY, 7 / zoom, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
      }
      ctx.restore();
    }

    for (const enemy of sim.enemies) {
      if (enemy.dead || enemy.spawnTimer <= 0) continue;
      const p = 1 - enemy.spawnTimer / Math.max(0.05, enemy.spawnDuration);
      ctx.save();
      ctx.strokeStyle = enemy.isBoss ? 'rgba(255, 205, 60, 0.85)' : 'rgba(255, 91, 105, 0.75)';
      ctx.lineWidth = 3 / zoom;
      ctx.beginPath();
      ctx.arc(enemy.x, enemy.y, enemy.radius * (2.1 - p * 0.8), 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = enemy.isBoss ? 'rgba(255, 200, 60, 0.10)' : 'rgba(255, 80, 100, 0.1)';
      ctx.beginPath();
      ctx.arc(enemy.x, enemy.y, enemy.radius * 1.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _drawCoin(ctx, coin, time, alpha = 1) {
    const bob = Math.sin(time * 7 + coin.id) * 1.3;
    ctx.save();
    ctx.translate(this._interpX(coin, alpha), this._interpY(coin, alpha) + bob);
    if (coin.magnetized) {
      ctx.fillStyle = 'rgba(255, 215, 0, 0.2)';
      ctx.beginPath();
      ctx.arc(0, 0, coin.radius * 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#e5a900';
    ctx.beginPath();
    ctx.arc(0, 1.5, coin.radius + 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffd700';
    ctx.beginPath();
    ctx.arc(0, 0, coin.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff1a8';
    ctx.beginPath();
    ctx.arc(-2.2, -2.5, coin.radius * 0.34, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawMedkit(ctx, medkit, time) {
    const pulse = 0.5 + Math.sin(time * 4 + medkit.id) * 0.5;
    ctx.save();
    ctx.translate(medkit.x, medkit.y);
    ctx.fillStyle = `rgba(105, 240, 174, ${0.12 + pulse * 0.1})`;
    ctx.beginPath();
    ctx.arc(0, 0, 26 + pulse * 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    roundedRect(ctx, -12, -9, 26, 24, 6);
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    roundedRect(ctx, -13, -12, 26, 24, 6);
    ctx.fill();
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(-3, -8, 6, 16);
    ctx.fillRect(-8, -3, 16, 6);
    ctx.restore();
  }

  _drawBarriers(ctx, barriers, view) {
    for (const b of barriers) {
      if (b.x + b.w < view.minX || b.x > view.maxX || b.y + b.h < view.minY || b.y > view.maxY) continue;

      ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
      roundedRect(ctx, b.x + 5, b.y + 8, b.w, b.h, 7);
      ctx.fill();

      if (b.kind === 'crate') {
        roundedRect(ctx, b.x, b.y, b.w, b.h, 6);
        ctx.fillStyle = '#6f472b';
        ctx.fill();
        ctx.strokeStyle = '#2c1b11';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        ctx.fillStyle = '#93613a';
        ctx.fillRect(b.x + 5, b.y + 5, Math.max(0, b.w - 10), Math.min(10, b.h * 0.28));
        ctx.strokeStyle = 'rgba(48, 27, 14, 0.65)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(b.x + 8, b.y + 8);
        ctx.lineTo(b.x + b.w - 8, b.y + b.h - 8);
        ctx.moveTo(b.x + b.w - 8, b.y + 8);
        ctx.lineTo(b.x + 8, b.y + b.h - 8);
        ctx.stroke();
      } else if (b.kind === 'metal') {
        roundedRect(ctx, b.x, b.y, b.w, b.h, 6);
        ctx.fillStyle = '#2b4654';
        ctx.fill();
        ctx.strokeStyle = '#13252f';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.32)';
        ctx.lineWidth = 2;
        roundedRect(ctx, b.x + 5, b.y + 5, Math.max(2, b.w - 10), Math.max(2, b.h - 10), 4);
        ctx.stroke();
      } else {
        roundedRect(ctx, b.x, b.y, b.w, b.h, 5);
        ctx.fillStyle = '#4a4650';
        ctx.fill();
        ctx.strokeStyle = '#211e26';
        ctx.lineWidth = 3;
        ctx.stroke();

        ctx.fillStyle = '#66616f';
        ctx.fillRect(b.x + 3, b.y + 3, Math.max(2, b.w - 6), Math.min(8, b.h * 0.3));
        ctx.fillStyle = 'rgba(255, 211, 78, 0.55)';
        ctx.fillRect(b.x + 4, b.y + b.h - 6, Math.min(22, b.w - 8), 3);
      }
    }
  }

  _drawEnemies(ctx, enemies, view, time, alpha = 1) {
    for (const enemy of enemies) {
      if (enemy.dead) continue;
      const ex = this._interpX(enemy, alpha);
      const ey = this._interpY(enemy, alpha);
      const halfVisual = enemy.visualSize / 2;
      if (
        ex + halfVisual < view.minX ||
        ex - halfVisual > view.maxX ||
        ey + halfVisual < view.minY ||
        ey - halfVisual > view.maxY
      ) {
        continue;
      }

      const zoom = this.camera.zoom;
      const spawnAlpha = enemy.spawnTimer > 0
        ? 0.62 + 0.38 * (1 - enemy.spawnTimer / Math.max(0.05, enemy.spawnDuration))
        : 1;

      // Тень на полу.
      ctx.fillStyle = 'rgba(0,0,0,0.34)';
      ctx.beginPath();
      ctx.ellipse(ex, ey + halfVisual * 0.62, halfVisual * 0.76, halfVisual * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();

      if (enemy.isBoss) {
        ctx.strokeStyle = `rgba(255, 196, 60, ${0.35 + Math.sin(time * 5 + enemy.phase) * 0.12})`;
        ctx.lineWidth = 3 / zoom;
        ctx.beginPath();
        ctx.arc(ex, ey, enemy.visualSize * 0.58, 0, Math.PI * 2);
        ctx.stroke();
      }

      const tilt = Math.sin(time * (enemy.kind === 'runner' ? 10 : 4) + enemy.phase) * (enemy.kind === 'runner' ? 0.14 : 0.06);
      ctx.save();
      ctx.globalAlpha = spawnAlpha;
      ctx.translate(ex, ey);
      ctx.rotate(tilt);
      const sprite = this.textures.getEnemySprite(enemy.kind, enemy.variant);
      ctx.drawImage(sprite, -halfVisual, -halfVisual, enemy.visualSize, enemy.visualSize);

      if (enemy.flash > 0) {
        ctx.fillStyle = `rgba(255,255,255,${Math.min(0.7, enemy.flash * 5)})`;
        roundedRect(ctx, -halfVisual * 0.84, -halfVisual * 0.84, enemy.visualSize * 0.84, enemy.visualSize * 0.84, enemy.visualSize * 0.18);
        ctx.fill();
      }

      this._drawEnemyLabel(ctx, enemy, zoom);
      ctx.restore();

      if (enemy.health < enemy.maxHealth - 0.1 || enemy.isBoss) {
        const ratio = clamp(enemy.health / enemy.maxHealth, 0, 1);
        const widthScreen = enemy.isBoss ? 88 : clamp(enemy.visualSize * zoom * 0.74, 28, 62);
        const barWidth = widthScreen / zoom;
        const barHeight = 5.5 / zoom;
        const barX = ex - barWidth / 2;
        const barY = ey - halfVisual - 9 / zoom - barHeight;

        ctx.fillStyle = 'rgba(12, 8, 8, 0.85)';
        ctx.fillRect(barX - 1 / zoom, barY - 1 / zoom, barWidth + 2 / zoom, barHeight + 2 / zoom);
        ctx.fillStyle = enemy.isBoss ? '#ff3d71' : '#ff6b6b';
        ctx.fillRect(barX, barY, barWidth * ratio, barHeight);
      }
    }
  }

  _drawEnemyLabel(ctx, enemy, zoom) {
    const lines = enemy.labelLines || [String(enemy.label || '?')];
    const boxWidthScreen = enemy.visualSize * 0.77 * zoom;
    const boxHeightScreen = enemy.visualSize * (enemy.isBoss ? 0.56 : 0.58) * zoom;
    const textCenterY = (enemy.isBoss ? 0.045 : 0.035) * enemy.visualSize;

    // Размер шрифта зависит только от подписи, размера и зума: кэшируем, чтобы не
    // гонять measureText по каждому врагу 60 раз в секунду.
    const cacheKey = `${enemy.kind}|${lines.join('|')}|${Math.round(zoom * 100)}|${enemy.isBoss ? 1 : 0}`;
    let fontScreenPx = this._labelFontCache.get(cacheKey);
    if (fontScreenPx === undefined) {
      fontScreenPx = fitLabelFontSize(
        lines,
        boxWidthScreen,
        boxHeightScreen,
        enemy.isBoss ? 21 : 17,
        8,
      );
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let attempt = 0; attempt < 6; attempt += 1) {
        ctx.font = `900 ${fontScreenPx / zoom}px Inter, system-ui, sans-serif`;
        let widestScreen = 0;
        for (const line of lines) {
          widestScreen = Math.max(widestScreen, ctx.measureText(line).width * zoom);
        }
        const totalHeightScreen = lines.length * fontScreenPx * 1.06;
        if ((widestScreen <= boxWidthScreen || fontScreenPx <= 7.5) && totalHeightScreen <= boxHeightScreen * 1.05) {
          break;
        }
        const scaleWidth = widestScreen > boxWidthScreen ? boxWidthScreen / widestScreen : 1;
        const scaleHeight = totalHeightScreen > boxHeightScreen ? boxHeightScreen / totalHeightScreen : 1;
        fontScreenPx = Math.max(7.5, fontScreenPx * Math.min(scaleWidth, scaleHeight) * 0.96);
      }
      this._labelFontCache.set(cacheKey, fontScreenPx);
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';

    const lineHeight = (fontScreenPx * 1.06) / zoom;
    const startY = textCenterY - ((lines.length - 1) * lineHeight) / 2;
    ctx.strokeStyle = 'rgba(20, 8, 12, 0.92)';
    ctx.lineWidth = (fontScreenPx * 0.24) / zoom;
    ctx.fillStyle = '#fffdf7';

    lines.forEach((line, index) => {
      const y = startY + index * lineHeight;
      ctx.strokeText(line, 0, y);
      ctx.fillText(line, 0, y);
    });
  }

  _drawPlayer(ctx, sim, time, alpha = 1) {
    const p = sim.player;
    const px = this._interpX(p, alpha);
    const py = this._interpY(p, alpha);
    const zoom = this.camera.zoom;
    const armor = sim.getEquippedArmor();

    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.beginPath();
    ctx.ellipse(px, py + p.radius * 0.8, p.radius * 1.1, p.radius * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();

    if (armor.current > 0.5) {
      const ratio = clamp(armor.current / Math.max(1, armor.max), 0, 1);
      ctx.strokeStyle = 'rgba(92, 200, 255, 0.2)';
      ctx.lineWidth = 5 / zoom;
      ctx.beginPath();
      ctx.arc(px, py, p.radius + 9, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#5cc8ff';
      ctx.beginPath();
      ctx.arc(px, py, p.radius + 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
      ctx.stroke();
    }

    const blink = p.invulnerableTimer > 0 && Math.sin(time * 38) > 0.3;
    ctx.globalAlpha = blink ? 0.62 : 1;

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(p.direction);

    const bodyRadius = p.radius * 1.08;
    if (p.skin === 'creeper') {
      const skinSize = bodyRadius * 2.25;
      ctx.drawImage(this.textures.creeper, -skinSize / 2, -skinSize / 2, skinSize, skinSize);
      ctx.strokeStyle = '#133b19';
      ctx.lineWidth = 2 / zoom;
      ctx.strokeRect(-skinSize / 2, -skinSize / 2, skinSize, skinSize);
    } else {
      ctx.fillStyle = '#1d4d33';
      ctx.beginPath();
      ctx.arc(0, 0, bodyRadius + 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#4cd47e';
      ctx.beginPath();
      ctx.arc(0, 0, bodyRadius, 0, Math.PI * 2);
      ctx.fill();

      // Визор смотрит в направлении прицела.
      ctx.fillStyle = '#102a27';
      roundedRect(ctx, bodyRadius * 0.2, -bodyRadius * 0.65, bodyRadius * 0.72, bodyRadius * 1.3, 4);
      ctx.fill();
      ctx.fillStyle = '#7ef2d0';
      roundedRect(ctx, bodyRadius * 0.52, -bodyRadius * 0.44, bodyRadius * 0.24, bodyRadius * 0.88, 2);
      ctx.fill();
    }

    this._drawEquippedWeapon(ctx, sim.currentWeapon, sim.recoil, sim.reload.active, zoom);

    if (sim.recoil > 0.3) {
      const muzzleX = sim.getWeaponStats().muzzleOffset + 5;
      ctx.fillStyle = `rgba(255, 226, 110, ${Math.min(1, sim.recoil)})`;
      ctx.beginPath();
      ctx.moveTo(muzzleX + 14, 0);
      ctx.lineTo(muzzleX, -8);
      ctx.lineTo(muzzleX - 5, 0);
      ctx.lineTo(muzzleX, 8);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
    ctx.restore();
  }

  _drawEquippedWeapon(ctx, weaponId, recoil, reloading, zoom) {
    const back = -Math.min(5, recoil * 4);
    ctx.save();
    ctx.translate(back, 0);
    ctx.lineCap = 'round';

    if (weaponId === 'shotgun') {
      ctx.fillStyle = '#7c4f2a';
      roundedRect(ctx, -13, -5, 19, 11, 3);
      ctx.fill();
      ctx.fillStyle = '#343b46';
      roundedRect(ctx, 0, -5.5, 33, 7, 2);
      ctx.fill();
      ctx.fillStyle = '#7b4d2b';
      roundedRect(ctx, 12, 0, 12, 7, 2);
      ctx.fill();
    } else if (weaponId === 'rpg') {
      ctx.fillStyle = '#5f7336';
      roundedRect(ctx, -19, -6.5, 49, 13, 3);
      ctx.fill();
      ctx.fillStyle = '#26301c';
      ctx.fillRect(-10, -7, 5, 14);
      ctx.fillRect(17, -7, 4, 14);
      if (!reloading) {
        ctx.fillStyle = '#8a9b4e';
        ctx.beginPath();
        ctx.moveTo(28, -7);
        ctx.lineTo(41, 0);
        ctx.lineTo(28, 7);
        ctx.closePath();
        ctx.fill();
      }
    } else if (weaponId === 'minigun') {
      ctx.fillStyle = '#2d3340';
      roundedRect(ctx, -6, -10, 23, 20, 4);
      ctx.fill();
      ctx.fillStyle = '#b7c0cc';
      for (const barrelY of [-6, 0, 6]) {
        ctx.fillRect(13, barrelY - 2, 20, 4);
      }
      ctx.fillStyle = '#566171';
      ctx.fillRect(20, -10, 4, 20);
      ctx.fillRect(29, -9, 3, 18);
    } else if (weaponId === 'crossbow') {
      ctx.fillStyle = '#7c4d29';
      roundedRect(ctx, -13, -3.5, 36, 7, 3);
      ctx.fill();
      ctx.strokeStyle = '#b98144';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.arc(9, 0, 18, -1.2, 1.2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(230,255,235,0.8)';
      ctx.lineWidth = 1.3;
      const endTopX = 9 + Math.cos(-1.2) * 18;
      const endTopY = Math.sin(-1.2) * 18;
      const endBottomX = 9 + Math.cos(1.2) * 18;
      const endBottomY = Math.sin(1.2) * 18;
      ctx.beginPath();
      ctx.moveTo(endTopX, endTopY);
      ctx.lineTo(-2, 0);
      ctx.lineTo(endBottomX, endBottomY);
      ctx.stroke();
      if (!reloading) {
        ctx.strokeStyle = '#86efac';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(2, 0);
        ctx.lineTo(28, 0);
        ctx.stroke();
      }
    } else if (weaponId === 'slimegun') {
      // Слизневой пулемёт: зелёное «пузырёвое» тело, два слизневых ствола и бак с каплями.
      ctx.fillStyle = '#2f7a3d';
      roundedRect(ctx, -15, -6, 20, 12, 3);
      ctx.fill();
      ctx.fillStyle = '#3fae5a';
      roundedRect(ctx, -2, -11, 27, 22, 6);
      ctx.fill();
      ctx.fillStyle = '#5cc96f';
      roundedRect(ctx, -2, -11, 27, 9, 5);
      ctx.fill();
      ctx.fillStyle = '#b7e8c2';
      roundedRect(ctx, 12, -9, 24, 5, 2);
      ctx.fill();
      roundedRect(ctx, 12, -3, 24, 5, 2);
      ctx.fill();
      ctx.fillStyle = '#7cfc9a';
      ctx.beginPath();
      ctx.arc(38, -6.5, 3.4, 0, Math.PI * 2);
      ctx.arc(38, -0.5, 3.4, 0, Math.PI * 2);
      ctx.fill();
      // Бак с каплями под стволом.
      ctx.fillStyle = '#4cbf6a';
      ctx.beginPath();
      ctx.arc(6, 13, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d8ffe2';
      ctx.beginPath();
      ctx.arc(3.5, 10.5, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(-10, 9, 2.4, 0, Math.PI * 2);
      ctx.fill();
    } else if (weaponId === 'creeperBomb') {
      // Крипер-бомба: зелёная шипящая трубка с бомбой-«мордашкой» на конце.
      ctx.fillStyle = '#2f7a3d';
      roundedRect(ctx, -18, -7, 44, 14, 3);
      ctx.fill();
      ctx.fillStyle = '#4cbf6a';
      ctx.fillRect(-18, -7, 44, 4);
      ctx.fillStyle = '#1e5226';
      ctx.fillRect(-8, -7, 4, 14);
      ctx.fillRect(12, -7, 4, 14);
      // Бомба с глазами крипера.
      ctx.fillStyle = '#565656';
      roundedRect(ctx, 20, -10, 18, 20, 5);
      ctx.fill();
      ctx.fillStyle = '#111111';
      ctx.fillRect(24, -6, 4, 4);
      ctx.fillRect(31, -6, 4, 4);
      ctx.fillRect(27, 1, 5, 5);
      if (!reloading) {
        ctx.strokeStyle = '#ffd34e';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(29, -10);
        ctx.quadraticCurveTo(31, -16, 34, -17);
        ctx.stroke();
        ctx.fillStyle = '#ffe98a';
        ctx.beginPath();
        ctx.arc(34, -17, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // АК-47
      ctx.fillStyle = '#8a552d';
      roundedRect(ctx, -15, -5, 20, 10, 3);
      ctx.fill();
      ctx.fillStyle = '#2e333d';
      roundedRect(ctx, 0, -5, 23, 10, 2);
      ctx.fill();
      ctx.fillStyle = '#87512b';
      roundedRect(ctx, 15, -4.5, 11, 9, 2);
      ctx.fill();
      ctx.fillStyle = '#cfd6df';
      ctx.fillRect(25, -2, 8, 4);
    }
    ctx.restore();
    void zoom;
  }

  _drawProjectiles(ctx, sim, view, alpha = 1) {
    const zoom = this.camera.zoom;
    for (const bullet of sim.bullets) {
      if (bullet.x < view.minX || bullet.x > view.maxX || bullet.y < view.minY || bullet.y > view.maxY) continue;
      const angle = Math.atan2(bullet.vy, bullet.vx);
      ctx.save();
      ctx.translate(this._interpX(bullet, alpha), this._interpY(bullet, alpha));
      ctx.rotate(angle);

      if (bullet.weaponId === 'slimegun') {
        // Слизневая капля: пузырящийся шарик с коротким «хвостом».
        ctx.strokeStyle = 'rgba(124, 252, 154, 0.55)';
        ctx.lineWidth = bullet.radius * 1.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-14, 0);
        ctx.lineTo(-2, 0);
        ctx.stroke();
        ctx.fillStyle = '#4cbf6a';
        ctx.beginPath();
        ctx.arc(0, 0, bullet.radius + 1.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#7cfc9a';
        ctx.beginPath();
        ctx.arc(0.5, 0.5, bullet.radius * 0.75, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#eaffef';
        ctx.beginPath();
        ctx.arc(-1.6, -1.6, bullet.radius * 0.32, 0, Math.PI * 2);
        ctx.fill();
      } else if (bullet.weaponId === 'creeperBomb') {
        // Шипящая бомба крипера: тёмная капсула с искрой сзади.
        ctx.fillStyle = 'rgba(255, 215, 0, 0.4)';
        ctx.beginPath();
        ctx.arc(-9, 0, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#565656';
        roundedRect(ctx, -7, -5.5, 16, 11, 4);
        ctx.fill();
        ctx.fillStyle = '#111111';
        ctx.fillRect(-4, -3, 3, 3);
        ctx.fillRect(1, -3, 3, 3);
        ctx.fillStyle = '#4cbf6a';
        roundedRect(ctx, 7, -5.5, 5, 11, 2);
        ctx.fill();
      } else if (bullet.type === 'rocket') {
        ctx.fillStyle = 'rgba(255, 123, 41, 0.35)';
        ctx.beginPath();
        ctx.arc(-10, 0, 13, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ff7b29';
        ctx.beginPath();
        ctx.moveTo(-6, -4);
        ctx.lineTo(-18 - Math.random() * 6, 0);
        ctx.lineTo(-6, 4);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#6e7f3d';
        roundedRect(ctx, -7, -5, 18, 10, 3);
        ctx.fill();
        ctx.fillStyle = '#ff593d';
        ctx.beginPath();
        ctx.moveTo(8, -5);
        ctx.lineTo(16, 0);
        ctx.lineTo(8, 5);
        ctx.closePath();
        ctx.fill();
      } else if (bullet.type === 'bolt') {
        ctx.strokeStyle = '#6dff8a';
        ctx.lineWidth = 3.2 / zoom * Math.min(zoom, 1.4);
        ctx.beginPath();
        ctx.moveTo(-20, 0);
        ctx.lineTo(9, 0);
        ctx.stroke();
        ctx.fillStyle = '#d8ffe2';
        ctx.beginPath();
        ctx.moveTo(13, 0);
        ctx.lineTo(5, -4);
        ctx.lineTo(5, 4);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.strokeStyle = bullet.color;
        ctx.globalAlpha = 0.5;
        ctx.lineWidth = bullet.radius * 1.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-18, 0);
        ctx.lineTo(0, 0);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#fffbe6';
        ctx.beginPath();
        ctx.arc(2, 0, bullet.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = bullet.color;
        ctx.beginPath();
        ctx.arc(0, 0, bullet.radius * 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Все вражеские снаряды — малиновые с белым ободком: их невозможно перепутать со своими.
    for (const bullet of sim.enemyBullets) {
      if (bullet.x < view.minX || bullet.x > view.maxX || bullet.y < view.minY || bullet.y > view.maxY) continue;
      ctx.save();
      ctx.translate(this._interpX(bullet, alpha), this._interpY(bullet, alpha));
      ctx.fillStyle = 'rgba(255, 61, 113, 0.22)';
      ctx.beginPath();
      ctx.arc(0, 0, bullet.radius * 2.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = bullet.color || '#ff3d71';
      ctx.strokeStyle = '#fff5f7';
      ctx.lineWidth = 2 / zoom;
      ctx.beginPath();
      ctx.arc(0, 0, bullet.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawParticles(ctx, particles, view) {
    for (const p of particles) {
      if (p.x < view.minX || p.x > view.maxX || p.y < view.minY || p.y > view.maxY) continue;
      ctx.globalAlpha = clamp(p.life / Math.max(0.01, p.maxLife), 0, 1);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }

  _drawOffscreenIndicators(ctx, sim, touchMode, hudBottom) {
    const width = this.width;
    const height = this.height;
    const top = Math.min(height - 40, Math.max(88, hudBottom + 8));
    const preferredBottom = touchMode
      ? height - (height >= width ? 158 : 118)
      : height - 58;
    const bottom = Math.max(top + 34, preferredBottom);
    const centerX = width / 2;
    const centerY = (top + bottom) / 2;

    const offscreen = [];
    for (const enemy of sim.enemies) {
      if (enemy.dead) continue;
      const screen = this.worldToScreen(enemy.x, enemy.y);
      const isVisible = screen.x >= 20 && screen.x <= width - 20 && screen.y >= top && screen.y <= bottom;
      if (!isVisible) {
        const d = Math.hypot(enemy.x - sim.player.x, enemy.y - sim.player.y);
        offscreen.push({ enemy, screen, priority: d - (enemy.isBoss ? 2000 : 0) });
      }
    }
    offscreen.sort((a, b) => a.priority - b.priority);

    for (const { enemy, screen } of offscreen.slice(0, 6)) {
      const dx = screen.x - centerX;
      const dy = screen.y - centerY;
      if (Math.hypot(dx, dy) < 1) continue;
      let tx = Infinity;
      let ty = Infinity;
      if (dx > 0) tx = (width - 24 - centerX) / dx;
      else if (dx < 0) tx = (24 - centerX) / dx;
      if (dy > 0) ty = (bottom - centerY) / dy;
      else if (dy < 0) ty = (top - centerY) / dy;
      const t = Math.max(0, Math.min(tx, ty));
      const x = centerX + dx * t;
      const y = centerY + dy * t;
      const angle = Math.atan2(dy, dx);

      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = enemy.isBoss ? 'rgba(45, 20, 8, 0.9)' : 'rgba(20, 12, 14, 0.8)';
      ctx.strokeStyle = enemy.isBoss ? '#ffd34e' : 'rgba(255, 93, 115, 0.8)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, enemy.isBoss ? 14 : 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.rotate(angle);
      ctx.fillStyle = enemy.isBoss ? '#ffd34e' : '#ff5d73';
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(-4, -5);
      ctx.lineTo(-2, 0);
      ctx.lineTo(-4, 5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  _drawCursorReticle(ctx, screenX, screenY, firing) {
    ctx.save();
    ctx.translate(screenX, screenY);
    ctx.strokeStyle = firing ? '#ff8c42' : '#ffd700';
    ctx.lineWidth = 1.8;
    const r = firing ? 11 : 9;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r - 5, 0);
    ctx.lineTo(-r + 2, 0);
    ctx.moveTo(r - 2, 0);
    ctx.lineTo(r + 5, 0);
    ctx.moveTo(0, -r - 5);
    ctx.lineTo(0, -r + 2);
    ctx.moveTo(0, r - 2);
    ctx.lineTo(0, r + 5);
    ctx.stroke();
    ctx.restore();
  }

  _drawMinimap(sim) {
    const ctx = this.minimapCtx;
    if (!ctx || !this.minimapCanvas || this.minimapCanvas.offsetParent === null) return;
    // Мини-карта обновляется раз в два кадра — на глаз не дёргается, а работаCanvas вдвое меньше.
    if (sim.status === 'running') {
      this._minimapTick += 1;
      if (this._minimapTick % 2 === 0) return;
    }
    const cssW = this.minimapCanvas.clientWidth || this.minimapCssWidth || 128;
    const cssH = this.minimapCanvas.clientHeight || this.minimapCssHeight || 128;
    const scaleW = (this.minimapCanvas.width || cssW) / Math.max(1, cssW);
    const scaleH = (this.minimapCanvas.height || cssH) / Math.max(1, cssH);
    const w = cssW;
    const h = cssH;
    ctx.setTransform(scaleW, 0, 0, scaleH, 0, 0);
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = 'rgba(12, 9, 7, 0.88)';
    roundedRect(ctx, 0, 0, w, h, Math.min(14, w * 0.2));
    ctx.fill();

    const pad = 7;
    const innerW = w - pad * 2;
    const innerH = h - pad * 2;
    const scaleX = innerW / sim.worldSize;
    const scaleY = innerH / sim.worldSize;
    const mapX = (x) => pad + x * scaleX;
    const mapY = (y) => pad + y * scaleY;

    ctx.fillStyle = 'rgba(148, 130, 105, 0.55)';
    for (const b of sim.barriers) {
      ctx.fillRect(mapX(b.x), mapY(b.y), Math.max(1.5, b.w * scaleX), Math.max(1.5, b.h * scaleY));
    }

    ctx.fillStyle = '#69f0ae';
    for (const m of sim.medkits) {
      ctx.fillRect(mapX(m.x) - 1.5, mapY(m.y) - 1.5, 3, 3);
    }

    for (const enemy of sim.enemies) {
      if (enemy.dead) continue;
      ctx.fillStyle = enemy.isBoss ? '#ff3d71' : '#ff6b6b';
      ctx.beginPath();
      ctx.arc(mapX(enemy.x), mapY(enemy.y), enemy.isBoss ? 3.6 : 1.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Прямоугольник видимой области камеры.
    const viewW = Math.min(sim.worldSize, this.width / this.camera.zoom) * scaleX;
    const viewH = Math.min(sim.worldSize, this.height / this.camera.zoom) * scaleY;
    const camLeft = clamp(this.camera.x, viewW / (2 * scaleX), sim.worldSize - viewW / (2 * scaleX));
    const camTop = clamp(this.camera.y, viewH / (2 * scaleY), sim.worldSize - viewH / (2 * scaleY));
    ctx.strokeStyle = 'rgba(255,255,255,0.42)';
    ctx.lineWidth = 1;
    ctx.strokeRect(mapX(camLeft) - viewW / 2, mapY(camTop) - viewH / 2, viewW, viewH);

    ctx.save();
    ctx.translate(mapX(sim.player.x), mapY(sim.player.y));
    ctx.rotate(sim.player.direction);
    ctx.fillStyle = '#ffd700';
    ctx.strokeStyle = '#1b1200';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(5.5, 0);
    ctx.lineTo(-4, -4);
    ctx.lineTo(-4, 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = 'rgba(255, 215, 0, 0.26)';
    ctx.lineWidth = 1;
    roundedRect(ctx, 0.5, 0.5, w - 1, h - 1, Math.min(14, w * 0.2));
    ctx.stroke();
    void PLAYER;
  }
}
