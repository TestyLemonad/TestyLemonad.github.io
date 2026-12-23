/**
 * Чистые математические и геометрические помощники TShot.
 * Здесь нет DOM и глобального времени — всё можно проверять модульными тестами.
 */

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function normalizeAngle(angle) {
  const twoPi = Math.PI * 2;
  return ((angle % twoPi) + twoPi) % twoPi;
}

export function lerpAngle(a, b, t) {
  const diff = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + diff * t;
}

export function distanceSq(ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  return dx * dx + dy * dy;
}

export function distance(ax, ay, bx, by) {
  return Math.sqrt(distanceSq(ax, ay, bx, by));
}

/** Возвращает вектор длины не больше 1 и его исходную длину. */
export function normalizeVector(x, y) {
  const len = Math.hypot(x, y);
  if (len < 1e-9) return { x: 0, y: 0, length: 0 };
  const scale = len > 1 ? 1 / len : 1;
  return { x: x * scale, y: y * scale, length: len };
}

/** Детерминированный PRNG (Mulberry32), удобный для повторяемых забегов и тестов. */
export function createRng(seed = 1) {
  let state = Number(seed) >>> 0;
  return function random() {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Форматирование секунд в М:СС для экрана итогов. */
export function formatTime(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const minutes = Math.floor(total / 60);
  const secs = String(total % 60).padStart(2, '0');
  return `${minutes}:${secs}`;
}

/**
 * Аккумулятор фиксированного шага. На 60 Гц, 120 Гц и 144 Гц игровая физика
 * идёт с одинаковой скоростью, а после сворачивания вкладки не «догоняет» минуты.
 */
export class FixedStepClock {
  constructor({ step = 1 / 60, maxFrameDelta = 0.1, maxSteps = 6 } = {}) {
    this.step = step;
    this.maxFrameDelta = maxFrameDelta;
    this.maxSteps = maxSteps;
    this.accumulator = 0;
  }

  reset() {
    this.accumulator = 0;
  }

  /** Доля шага, уже накопленная между двумя тиками: для интерполяции рендера. */
  get alpha() {
    if (!(this.step > 0)) return 1;
    return clamp(this.accumulator / this.step, 0, 1);
  }

  advance(frameDeltaSeconds, onStep) {
    if (!Number.isFinite(frameDeltaSeconds) || frameDeltaSeconds <= 0) return 0;
    this.accumulator += Math.min(frameDeltaSeconds, this.maxFrameDelta);
    let count = 0;
    while (this.accumulator + 1e-10 >= this.step && count < this.maxSteps) {
      onStep(this.step);
      this.accumulator -= this.step;
      if (this.accumulator < 0) this.accumulator = 0;
      count += 1;
    }
    if (count >= this.maxSteps) {
      this.accumulator = Math.min(this.accumulator, this.step);
    }
    return count;
  }
}

/** Расстояние между отрезками по осям (0, если перекрываются). */
function intervalGap(a0, a1, b0, b1) {
  if (a1 < b0) return b0 - a1;
  if (b1 < a0) return a0 - b1;
  return 0;
}

/**
 * true, если зазор между прямоугольниками меньше minGap по каждой из осей
 * (то есть прямоугольник B попадает внутрь прямоугольника A, расширенного на minGap).
 */
export function rectsTooClose(a, b, minGap = 0) {
  return !(
    a.x + a.w + minGap <= b.x ||
    b.x + b.w + minGap <= a.x ||
    a.y + a.h + minGap <= b.y ||
    b.y + b.h + minGap <= a.y
  );
}

export function circleIntersectsRect(cx, cy, radius, rect) {
  const nearestX = clamp(cx, rect.x, rect.x + rect.w);
  const nearestY = clamp(cy, rect.y, rect.y + rect.h);
  return distanceSq(cx, cy, nearestX, nearestY) < radius * radius - 1e-6;
}

export function collidesWithBarriers(x, y, radius, barriers) {
  for (const barrier of barriers) {
    if (circleIntersectsRect(x, y, radius, barrier)) return true;
  }
  return false;
}

/** Ближайший вектор выталкивания круга из прямоугольника (если есть пересечение). */
function pushCircleOutOfRect(x, y, radius, rect) {
  const nearestX = clamp(x, rect.x, rect.x + rect.w);
  const nearestY = clamp(y, rect.y, rect.y + rect.h);
  let dx = x - nearestX;
  let dy = y - nearestY;
  const distSq = dx * dx + dy * dy;
  if (distSq >= radius * radius - 1e-6) return null;

  if (distSq > 1e-9) {
    const dist = Math.sqrt(distSq);
    const overlap = radius - dist + 0.01;
    return { x: (dx / dist) * overlap, y: (dy / dist) * overlap };
  }

  // Центр строго внутри прямоугольника — выходим к ближайшей стороне.
  const left = x - rect.x;
  const right = rect.x + rect.w - x;
  const top = y - rect.y;
  const bottom = rect.y + rect.h - y;
  const minSide = Math.min(left, right, top, bottom);
  if (minSide === left) return { x: -(left + radius + 0.01), y: 0 };
  if (minSide === right) return { x: right + radius + 0.01, y: 0 };
  if (minSide === top) return { x: 0, y: -(top + radius + 0.01) };
  return { x: 0, y: bottom + radius + 0.01 };
}

/**
 * Перемещение круга с раздельным скольжением по осям (не залипает на стенах по диагонали),
 * подшагами против туннелирования и ограничением границами арены.
 */
export function moveWithBarriers(x, y, radius, dx, dy, barriers, worldSize, margin = 0) {
  const minBound = radius + margin;
  const maxBound = worldSize - radius - margin;
  let px = clamp(x, minBound, maxBound);
  let py = clamp(y, minBound, maxBound);
  let hitX = false;
  let hitY = false;

  const distanceToMove = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.ceil(distanceToMove / Math.max(3, radius * 0.45)));
  const stepX = dx / steps;
  const stepY = dy / steps;

  for (let i = 0; i < steps; i += 1) {
    const nextX = clamp(px + stepX, minBound, maxBound);
    if (!collidesWithBarriers(nextX, py, radius, barriers)) px = nextX;
    else hitX = true;

    const nextY = clamp(py + stepY, minBound, maxBound);
    if (!collidesWithBarriers(px, nextY, radius, barriers)) py = nextY;
    else hitY = true;
  }

  // Страховка от попадания внутрь препятствия при выталкивании другими сущностями.
  for (let pass = 0; pass < 3; pass += 1) {
    let moved = false;
    for (const barrier of barriers) {
      const push = pushCircleOutOfRect(px, py, radius, barrier);
      if (push) {
        px = clamp(px + push.x, minBound, maxBound);
        py = clamp(py + push.y, minBound, maxBound);
        moved = true;
      }
    }
    if (!moved) break;
  }

  return { x: px, y: py, hitX, hitY };
}

/**
 * Параметр t ∈ [0, 1] первой точки пересечения отрезка с расширенным на pad прямоугольником.
 * Метод slab (Ван-дер-Берга): возвращает 0, если старт уже внутри.
 */
export function segmentRectHitT(x0, y0, x1, y1, rect, pad = 0) {
  const minX = rect.x - pad;
  const maxX = rect.x + rect.w + pad;
  const minY = rect.y - pad;
  const maxY = rect.y + rect.h + pad;
  const dx = x1 - x0;
  const dy = y1 - y0;

  let tMin = 0;
  let tMax = 1;

  if (Math.abs(dx) < 1e-12) {
    if (x0 < minX || x0 > maxX) return null;
  } else {
    let t1 = (minX - x0) / dx;
    let t2 = (maxX - x0) / dx;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (Math.abs(dy) < 1e-12) {
    if (y0 < minY || y0 > maxY) return null;
  } else {
    let t1 = (minY - y0) / dy;
    let t2 = (maxY - y0) / dy;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  return tMin >= 0 && tMin <= 1 ? tMin : null;
}

export function firstBarrierHitT(x0, y0, x1, y1, barriers, pad = 0) {
  let best = null;
  for (const barrier of barriers) {
    const t = segmentRectHitT(x0, y0, x1, y1, barrier, pad);
    if (t !== null && (best === null || t < best)) best = t;
  }
  return best;
}

/** Пересечение отрезка с кругом, ближайший t ∈ [0, 1] или null. */
export function segmentCircleHitT(x0, y0, x1, y1, cx, cy, radius) {
  const fx = x0 - cx;
  const fy = y0 - cy;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const a = dx * dx + dy * dy;

  if (fx * fx + fy * fy <= radius * radius) return 0;
  if (a < 1e-12) return null;

  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - radius * radius;
  const discriminant = b * b - 4 * a * c;
  if (discriminant < 0) return null;

  const root = Math.sqrt(discriminant);
  const t1 = (-b - root) / (2 * a);
  const t2 = (-b + root) / (2 * a);
  if (t1 >= 0 && t1 <= 1) return t1;
  if (t2 >= 0 && t2 <= 1) return t2;
  return null;
}

export function hasLineOfSight(from, to, barriers, pad = 0) {
  return firstBarrierHitT(from.x, from.y, to.x, to.y, barriers, pad) === null;
}

export function raycastDistance(x, y, angle, maxDistance, barriers, pad = 0) {
  const endX = x + Math.cos(angle) * maxDistance;
  const endY = y + Math.sin(angle) * maxDistance;
  const t = firstBarrierHitT(x, y, endX, endY, barriers, pad);
  return t === null ? maxDistance : maxDistance * t;
}

/**
 * Масштаб камеры: на разных телефонах/ноутбуках игрок видит сопоставимый участок мира,
 * а не страдает от маленького окна и не обозревает всю карту с ультраширокого монитора.
 */
export function computeCameraZoom(width, height, touchMode = false) {
  const w = Math.max(1, Number(width) || 1);
  const h = Math.max(1, Number(height) || 1);
  if (touchMode) {
    if (h >= w) return Math.max(0.55, Math.min(w / 540, h / 840));
    return Math.max(0.58, Math.min(w / 1080, h / 560));
  }
  return Math.max(0.52, Math.min(w / 1440, h / 850));
}

/** Центр камеры (camera.x, camera.y — мировые координаты центра экрана). */
export function clampCameraCenter(center, viewSpan, worldSize) {
  if (viewSpan >= worldSize) return worldSize / 2;
  return clamp(center, viewSpan / 2, worldSize - viewSpan / 2);
}

export function worldToScreen(wx, wy, camera, viewWidth, viewHeight) {
  return {
    x: (wx - camera.x) * camera.zoom + viewWidth / 2,
    y: (wy - camera.y) * camera.zoom + viewHeight / 2,
  };
}

export function screenToWorld(sx, sy, camera, viewWidth, viewHeight) {
  return {
    x: (sx - viewWidth / 2) / camera.zoom + camera.x,
    y: (sy - viewHeight / 2) / camera.zoom + camera.y,
  };
}

/** Оценка размера шрифта подписи мема по худшему случаю ширины кириллицы. */
export function fitLabelFontSize(lines, maxWidth, maxHeight, maxFontSize = 20, minFontSize = 8) {
  const safeLines = Array.isArray(lines) && lines.length ? lines : ['?'];
  const maxChars = Math.max(1, ...safeLines.map((line) => String(line).length));
  const byWidth = maxWidth / (maxChars * 0.74);
  const byHeight = maxHeight / (safeLines.length * 1.08);
  const effectiveMin = Math.min(minFontSize, maxFontSize);
  return clamp(Math.min(byWidth, byHeight, maxFontSize), effectiveMin, maxFontSize);
}

export { intervalGap };
