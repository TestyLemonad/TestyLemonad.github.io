/**
 * Локальное хранилище настроек, рекордов и открытого арбалета.
 * localStorage может быть недоступен (приватный режим, iframe, лимит квоты) — игра от этого не ломается.
 */

export const STORAGE_KEY = 'tshot.profile.v2';

const DIFFICULTY_IDS = ['easy', 'normal', 'hard'];
const TOUCH_MODES = ['auto', 'on', 'off'];

export function createDefaultProfile() {
  return {
    settings: {
      sound: true,
      shake: true,
      autoFire: false,
      touchControls: 'auto',
    },
    records: {
      easy: { bestWave: 0, bestScore: 0 },
      normal: { bestWave: 0, bestScore: 0 },
      hard: { bestWave: 0, bestScore: 0 },
    },
    crossbowUnlocked: false,
    skin: 'default',
  };
}

function safeNonNegativeInt(value, fallback = 0, max = 1_000_000_000) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) return fallback;
  return Math.min(max, Math.floor(number));
}

export function sanitizeProfile(raw) {
  const defaults = createDefaultProfile();
  if (!raw || typeof raw !== 'object') return defaults;

  const settings = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  defaults.settings.sound = settings.sound !== undefined ? Boolean(settings.sound) : true;
  defaults.settings.shake = settings.shake !== undefined ? Boolean(settings.shake) : true;
  defaults.settings.autoFire =
    settings.autoFire !== undefined ? Boolean(settings.autoFire) : false;
  if (TOUCH_MODES.includes(settings.touchControls)) {
    defaults.settings.touchControls = settings.touchControls;
  }

  for (const id of DIFFICULTY_IDS) {
    const incoming = raw.records?.[id];
    if (incoming && typeof incoming === 'object') {
      defaults.records[id].bestWave = safeNonNegativeInt(incoming.bestWave, 0, 1_000_000);
      defaults.records[id].bestScore = safeNonNegativeInt(incoming.bestScore, 0, 1_000_000_000);
    }
  }

  defaults.crossbowUnlocked = Boolean(raw.crossbowUnlocked);
  defaults.skin =
    defaults.crossbowUnlocked && raw.skin === 'creeper' ? 'creeper' : 'default';
  return defaults;
}

function defaultStorage() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

export function loadProfile(storage = defaultStorage()) {
  if (!storage) return createDefaultProfile();
  try {
    const raw = storage.getItem(STORAGE_KEY);
    return raw ? sanitizeProfile(JSON.parse(raw)) : createDefaultProfile();
  } catch {
    return createDefaultProfile();
  }
}

export function saveProfile(profile, storage = defaultStorage()) {
  if (!storage) return false;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(sanitizeProfile(profile)));
    return true;
  } catch {
    return false;
  }
}

/** Обновляет рекорды сложности и сообщает, побит ли рекорд волн/очков. */
export function recordRun(profile, difficultyId, wave, score) {
  const targetDifficulty = DIFFICULTY_IDS.includes(difficultyId) ? difficultyId : 'normal';
  const record = profile.records[targetDifficulty];
  const safeWave = safeNonNegativeInt(wave, 1, 1_000_000);
  const safeScore = safeNonNegativeInt(score, 0, 1_000_000_000);
  const isNewBestWave = safeWave > record.bestWave;
  const isNewBestScore = safeScore > record.bestScore;
  record.bestWave = Math.max(record.bestWave, safeWave);
  record.bestScore = Math.max(record.bestScore, safeScore);
  return { isNewBestWave, isNewBestScore };
}

export function touchControlsLabel(mode) {
  if (mode === 'on') return 'вкл.';
  if (mode === 'off') return 'выкл.';
  return 'авто';
}
