/**
 * Процедурные текстуры-плашки и скин крипера.
 * Текст мемов рисуется поверх отдельно — в экранных координатах и с адаптивным шрифтом,
 * поэтому он не превращается в размытые 5-пиксельные кляксы на телефоне.
 */

import { ENEMY_LABELS } from './config.mjs';

const GRUNT_PALETTES = [
  ['#f04452', '#a9162c'],
  ['#4caf50', '#1f6e35'],
  ['#3b82f6', '#1d4ed8'],
  ['#a855f7', '#6b21a8'],
  ['#f59e0b', '#b45309'],
  ['#ec4899', '#9d174d'],
  ['#14b8a6', '#0f766e'],
];

const KIND_PALETTES = {
  runner: [
    ['#22d3ee', '#0e7490'],
    ['#818cf8', '#4338ca'],
    ['#f472b6', '#be185d'],
    ['#34d399', '#047857'],
  ],
  shooter: [
    ['#0ea5e9', '#1e3a8a'],
    ['#38bdf8', '#0f4c81'],
    ['#2dd4bf', '#134e4a'],
    ['#60a5fa', '#1e40af'],
  ],
  tank: [
    ['#6b7c3b', '#384520'],
    ['#7c6242', '#453422'],
    ['#64748b', '#334155'],
    ['#82734b', '#4b4226'],
  ],
  boss: [
    ['#dc2626', '#5c0f17'],
    ['#9333ea', '#3b0764'],
    ['#ea580c', '#7c2d12'],
    ['#e11d48', '#4c0519'],
    ['#475569', '#111827'],
    ['#b91c1c', '#3f0712'],
  ],
};

function roundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawWatermark(ctx, kind, center, size) {
  ctx.save();
  ctx.translate(center, center);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';

  if (kind === 'runner') {
    ctx.beginPath();
    ctx.moveTo(size * 0.08, -size * 0.44);
    ctx.lineTo(-size * 0.3, size * 0.03);
    ctx.lineTo(-size * 0.03, size * 0.03);
    ctx.lineTo(-size * 0.16, size * 0.45);
    ctx.lineTo(size * 0.32, -size * 0.08);
    ctx.lineTo(size * 0.04, -size * 0.08);
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'shooter') {
    ctx.lineWidth = size * 0.09;
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-size * 0.45, 0);
    ctx.lineTo(size * 0.45, 0);
    ctx.moveTo(0, -size * 0.45);
    ctx.lineTo(0, size * 0.45);
    ctx.stroke();
  } else if (kind === 'tank') {
    ctx.beginPath();
    ctx.moveTo(0, -size * 0.42);
    ctx.lineTo(size * 0.36, -size * 0.26);
    ctx.lineTo(size * 0.3, size * 0.16);
    ctx.lineTo(0, size * 0.42);
    ctx.lineTo(-size * 0.3, size * 0.16);
    ctx.lineTo(-size * 0.36, -size * 0.26);
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'boss') {
    ctx.fillStyle = 'rgba(255, 210, 70, 0.24)';
    ctx.beginPath();
    ctx.moveTo(-size * 0.38, size * 0.2);
    ctx.lineTo(-size * 0.42, -size * 0.22);
    ctx.lineTo(-size * 0.18, -size * 0.02);
    ctx.lineTo(0, -size * 0.36);
    ctx.lineTo(size * 0.18, -size * 0.02);
    ctx.lineTo(size * 0.42, -size * 0.22);
    ctx.lineTo(size * 0.38, size * 0.2);
    ctx.closePath();
    ctx.fill();
  } else {
    // Простые глаза-блики на фоне у классического мема.
    ctx.fillStyle = 'rgba(255,255,255,0.11)';
    ctx.beginPath();
    ctx.arc(-size * 0.24, -size * 0.16, size * 0.11, 0, Math.PI * 2);
    ctx.arc(size * 0.24, -size * 0.16, size * 0.11, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function createCreeperCanvas(size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const cell = size / 8;
  const greens = ['#32b82e', '#3fc93a', '#28a427', '#51d747', '#1f8f22', '#45c640'];
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      ctx.fillStyle = greens[(x * 7 + y * 13 + x * y) % greens.length];
      ctx.fillRect(Math.floor(x * cell), Math.floor(y * cell), Math.ceil(cell), Math.ceil(cell));
    }
  }

  const rows = [
    '........',
    '.XX..XX.',
    '.XX..XX.',
    '...XX...',
    '..XXXX..',
    '.XXXXXX.',
    '.XX..XX.',
    '........',
  ];
  ctx.fillStyle = '#101810';
  rows.forEach((row, y) => {
    [...row].forEach((char, x) => {
      if (char === 'X') ctx.fillRect(x * cell, y * cell, cell + 0.3, cell + 0.3);
    });
  });
  return canvas;
}

export function createTextureCache() {
  const cache = new Map();
  const creeper = createCreeperCanvas(128);

  function buildEnemySprite(kind, variantIndex) {
    const size = 192;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return canvas;

    const labels = ENEMY_LABELS[kind] || ENEMY_LABELS.grunt;
    const index = ((variantIndex % labels.length) + labels.length) % labels.length;
    const paletteList =
      kind === 'grunt'
        ? GRUNT_PALETTES
        : KIND_PALETTES[kind] || GRUNT_PALETTES;
    const [topColor, bottomColor] = paletteList[index % paletteList.length];

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.4)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 4;
    roundedRect(ctx, 12, 10, 168, 170, kind === 'boss' ? 36 : 30);
    const gradient = ctx.createLinearGradient(0, 10, 0, 182);
    gradient.addColorStop(0, topColor);
    gradient.addColorStop(1, bottomColor);
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.restore();

    roundedRect(ctx, 12, 10, 168, 170, kind === 'boss' ? 36 : 30);
    ctx.lineWidth = kind === 'tank' ? 14 : kind === 'boss' ? 12 : 9;
    ctx.strokeStyle =
      kind === 'boss'
        ? '#fbbf24'
        : kind === 'shooter'
          ? '#7dd3fc'
          : kind === 'runner'
            ? '#a5f3fc'
            : kind === 'tank'
              ? '#c2b98a'
              : 'rgba(255,255,255,0.75)';
    ctx.stroke();

    // Верхний блик объёма.
    roundedRect(ctx, 23, 21, 146, 48, 22);
    const shine = ctx.createLinearGradient(0, 21, 0, 69);
    shine.addColorStop(0, 'rgba(255,255,255,0.24)');
    shine.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = shine;
    ctx.fill();

    if (kind === 'boss') {
      roundedRect(ctx, 25, 23, 142, 144, 27);
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255, 236, 153, 0.55)';
      ctx.stroke();
    }

    drawWatermark(ctx, kind, size / 2, size * 0.56);

    if (kind === 'tank') {
      ctx.fillStyle = 'rgba(25,28,22,0.7)';
      for (const [rx, ry] of [[31, 32], [161, 32], [31, 160], [161, 160]]) {
        ctx.beginPath();
        ctx.arc(rx, ry, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    return canvas;
  }

  return {
    creeper,
    getEnemySprite(kind, variant = 0) {
      const key = `${kind}:${variant}`;
      if (!cache.has(key)) cache.set(key, buildEnemySprite(kind, variant));
      return cache.get(key);
    },
  };
}
