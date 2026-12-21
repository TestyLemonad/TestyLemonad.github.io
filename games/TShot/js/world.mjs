/**
 * Процедурная арена и проверка точек появления.
 * Укрытия строятся симметрично с широкими проходами, а спавн никогда не ставит врагов внутрь стен.
 */

import { WORLD_SIZE } from './config.mjs';
import {
  clamp,
  collidesWithBarriers,
  distance,
  rectsTooClose,
} from './math.mjs';

const ARENA_TEMPLATES = [
  [
    { x: 215, y: 215, w: 128, h: 40, kind: 'crate' },
    { x: 455, y: 115, w: 40, h: 126, kind: 'wall' },
    { x: 150, y: 480, w: 128, h: 40, kind: 'crate' },
    { x: 535, y: 535, w: 112, h: 112, kind: 'metal' },
    { x: 790, y: 265, w: 140, h: 38, kind: 'wall' },
    { x: 290, y: 820, w: 150, h: 40, kind: 'crate' },
    { x: 820, y: 790, w: 42, h: 150, kind: 'wall' },
    { x: 900, y: 480, w: 110, h: 38, kind: 'metal' },
  ],
  [
    { x: 200, y: 245, w: 130, h: 38, kind: 'crate' },
    { x: 475, y: 120, w: 40, h: 130, kind: 'wall' },
    { x: 120, y: 520, w: 130, h: 40, kind: 'crate' },
    { x: 560, y: 510, w: 105, h: 105, kind: 'metal' },
    { x: 810, y: 270, w: 140, h: 38, kind: 'wall' },
    { x: 310, y: 835, w: 160, h: 40, kind: 'crate' },
    { x: 850, y: 790, w: 40, h: 150, kind: 'wall' },
    { x: 920, y: 490, w: 120, h: 38, kind: 'metal' },
  ],
  [
    { x: 235, y: 185, w: 110, h: 42, kind: 'metal' },
    { x: 465, y: 115, w: 42, h: 130, kind: 'crate' },
    { x: 175, y: 470, w: 115, h: 115, kind: 'crate' },
    { x: 545, y: 540, w: 120, h: 48, kind: 'wall' },
    { x: 805, y: 250, w: 130, h: 40, kind: 'wall' },
    { x: 300, y: 825, w: 145, h: 42, kind: 'metal' },
    { x: 835, y: 745, w: 42, h: 135, kind: 'wall' },
    { x: 900, y: 480, w: 110, h: 110, kind: 'crate' },
  ],
];

const MIN_CORRIDOR = 96;

/**
 * Строит арену с четырьмя зеркальными квадрантами и 12 поворотами шаблона.
 * Сначала отбираются базовые прямоугольники одного квадранта (с отступом от осей minGap/2),
 * затем они зеркалятся — поэтому симметрия и проходы не ломаются от фильтрации.
 */
export function createArena(random = Math.random, worldSize = WORLD_SIZE) {
  const size = Number(worldSize) || WORLD_SIZE;
  const center = size / 2;
  const templateIndex = Math.floor(Math.max(0, Math.min(0.999999, random())) * ARENA_TEMPLATES.length);
  const rotation = Math.floor(Math.max(0, Math.min(0.999999, random())) * 4);
  const minAxis = MIN_CORRIDOR / 2;
  const localAccepted = [];

  for (const item of ARENA_TEMPLATES[templateIndex]) {
    // Сначала честно поворачиваем блок (и его размеры!) относительно центра,
    // затем зеркалим во все четыре квадранта. Так симметрия, центр и ширина проходов
    // сохраняются для любого поворота шаблона.
    let ox = item.x;
    let oy = item.y;
    for (let r = 0; r < rotation; r += 1) [ox, oy] = [-oy, ox];
    const isQuarterTurn = rotation % 2 === 1;
    const w = isQuarterTurn ? item.h : item.w;
    const h = isQuarterTurn ? item.w : item.h;
    const local = {
      x: Math.abs(ox) - w / 2,
      y: Math.abs(oy) - h / 2,
      w,
      h,
      kind: item.kind,
    };
    if (local.x < minAxis || local.y < minAxis) continue;
    if (localAccepted.some((other) => rectsTooClose(local, other, MIN_CORRIDOR))) continue;
    localAccepted.push(local);
  }

  const barriers = [];
  let id = 1;
  for (const local of localAccepted) {
    const offsetCenterX = local.x + local.w / 2;
    const offsetCenterY = local.y + local.h / 2;
    const rightX = Math.round(center + offsetCenterX - local.w / 2);
    const bottomY = Math.round(center + offsetCenterY - local.h / 2);
    const leftX = size - rightX - local.w;
    const topY = size - bottomY - local.h;
    const shade = Math.round(random() * 100) / 100;
    for (const x of [leftX, rightX]) {
      for (const y of [topY, bottomY]) {
        barriers.push({
          id: `barrier-${id++}`,
          x,
          y,
          w: local.w,
          h: local.h,
          kind: local.kind,
          shade,
        });
      }
    }
  }

  return { size, barriers, templateIndex, rotation };
}

export function isSpawnPositionValid(
  x,
  y,
  radius,
  barriers,
  worldSize = WORLD_SIZE,
  playerPosition = null,
  minPlayerDistance = 0,
) {
  const edge = 42 + radius;
  if (
    x < edge ||
    x > worldSize - edge ||
    y < edge ||
    y > worldSize - edge
  ) {
    return false;
  }
  if (collidesWithBarriers(x, y, radius, barriers)) return false;
  if (
    playerPosition &&
    distance(x, y, playerPosition.x, playerPosition.y) < minPlayerDistance
  ) {
    return false;
  }
  return true;
}

/**
 * Ищет валидную позицию без пересечения с препятствиями и с безопасным расстоянием до игрока.
 * Для волн используется кольцо вокруг игрока; для аптечек — произвольные точки арены.
 */
export function findOpenPosition({
  random = Math.random,
  barriers = [],
  worldSize = WORLD_SIZE,
  radius = 20,
  playerX = worldSize / 2,
  playerY = worldSize / 2,
  minPlayerDistance = 480,
  preferredDistance = 880,
  ringSpread = 0.16,
  ringMode = false,
  attempts = 60,
} = {}) {
  const edge = 46 + radius;
  const minX = edge;
  const maxX = worldSize - edge;
  const clampX = (v) => clamp(v, minX, maxX);
  const clampY = (v) => clamp(v, minX, maxX);
  const player = { x: playerX, y: playerY };

  let bestFallback = null;
  let bestFallbackDistance = -1;
  const considerFallback = (x, y) => {
    if (!isSpawnPositionValid(x, y, radius, barriers, worldSize)) return;
    const d = distance(x, y, playerX, playerY);
    if (d > bestFallbackDistance) {
      bestFallbackDistance = d;
      bestFallback = { x, y };
    }
  };

  for (let i = 0; i < attempts; i += 1) {
    let x;
    let y;
    if (ringMode) {
      const angle = random() * Math.PI * 2;
      const ringRadius = preferredDistance * (1 - ringSpread + random() * ringSpread * 2);
      x = clampX(playerX + Math.cos(angle) * ringRadius);
      y = clampY(playerY + Math.sin(angle) * ringRadius);
    } else {
      x = clampX(minX + random() * (maxX - minX));
      y = clampY(minX + random() * (maxX - minX));
    }
    if (isSpawnPositionValid(x, y, radius, barriers, worldSize, player, minPlayerDistance)) {
      return { x, y };
    }
    considerFallback(x, y);
  }

  // Плотное сканирование сеткой надёжнее, чем старый фолбэк «случайная точка прямо сквозь стену».
  const gridStep = 110;
  let bestGrid = null;
  let bestGridScore = -Infinity;
  for (let y = minX; y <= maxX; y += gridStep) {
    for (let x = minX; x <= maxX; x += gridStep) {
      if (!isSpawnPositionValid(x, y, radius, barriers, worldSize)) continue;
      const d = distance(x, y, playerX, playerY);
      const score = (d >= minPlayerDistance ? 100000 : 0) + Math.min(d, 1300);
      if (score > bestGridScore) {
        bestGridScore = score;
        bestGrid = { x, y };
      }
    }
  }

  return bestGrid || bestFallback || { x: worldSize / 2, y: worldSize / 2 };
}

export function findNearbyPosition({
  random = Math.random,
  barriers = [],
  worldSize = WORLD_SIZE,
  originX,
  originY,
  radius = 18,
  aroundRadius = 85,
  playerX,
  playerY,
  minPlayerDistance = 150,
  attempts = 40,
} = {}) {
  for (let i = 0; i < attempts; i += 1) {
    const angle = random() * Math.PI * 2;
    const r = aroundRadius * (0.35 + random() * 0.65);
    const x = originX + Math.cos(angle) * r;
    const y = originY + Math.sin(angle) * r;
    if (
      isSpawnPositionValid(
        x,
        y,
        radius,
        barriers,
        worldSize,
        { x: playerX, y: playerY },
        minPlayerDistance,
      )
    ) {
      return { x, y };
    }
  }

  return findOpenPosition({
    random,
    barriers,
    worldSize,
    radius,
    playerX,
    playerY,
    minPlayerDistance,
    preferredDistance: 640,
    ringMode: true,
    attempts: 30,
  });
}
