/**
 * Локальное хранилище настроек, рекордов и открытых скинов.
 * localStorage может быть недоступен (приватный режим, iframe, лимит квоты) — игра от этого не ломается.
 *
 * Надёжность рекордов: по умолчанию профиль пишется сразу в localStorage И sessionStorage
 * (и в память как последняя линия обороны), а при загрузке копии объединяются по максимуму —
 * если одно хранилище потерялось или не дописалось, рекорды всё равно восстановятся.
 */

import { SKINS, SKIN_ORDER } from './config.mjs';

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
    unlockedSkins: ['default'],
    // Легаси-флаг: держим в синхроне с unlockedSkins, чтобы старые сохранения читались.
    crossbowUnlocked: false,
    skin: 'default',
  };
}

function safeNonNegativeInt(value, fallback = 0, max = 1_000_000_000) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) return fallback;
  return Math.min(max, Math.floor(number));
}

export function hasSkinUnlocked(profile, skinId) {
  return Array.isArray(profile?.unlockedSkins) && profile.unlockedSkins.includes(skinId);
}

function normalizeUnlockedSkins(raw) {
  const unlocked = new Set(['default']);
  const incoming = Array.isArray(raw?.unlockedSkins) ? raw.unlockedSkins : [];
  for (const id of incoming) {
    if (SKINS[id]) unlocked.add(id);
  }
  if (raw?.crossbowUnlocked && SKINS.creeper) unlocked.add('creeper');
  return SKIN_ORDER.filter((id) => unlocked.has(id));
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

  defaults.unlockedSkins = normalizeUnlockedSkins(raw);
  defaults.crossbowUnlocked = defaults.unlockedSkins.includes('creeper');
  defaults.skin = defaults.unlockedSkins.includes(raw.skin) ? raw.skin : 'default';
  return defaults;
}

/** Объединяет два очищенных профиля: рекорды — по максимуму, скины — объединением. */
export function mergeProfiles(primary, secondary) {
  if (!primary) return secondary ? sanitizeProfile(secondary) : createDefaultProfile();
  const cleanPrimary = sanitizeProfile(primary);
  if (!secondary || typeof secondary !== 'object') return cleanPrimary;
  const cleanSecondary = sanitizeProfile(secondary);

  for (const id of DIFFICULTY_IDS) {
    cleanPrimary.records[id].bestWave = Math.max(
      cleanPrimary.records[id].bestWave,
      cleanSecondary.records[id].bestWave,
    );
    cleanPrimary.records[id].bestScore = Math.max(
      cleanPrimary.records[id].bestScore,
      cleanSecondary.records[id].bestScore,
    );
  }
  cleanPrimary.unlockedSkins = SKIN_ORDER.filter(
    (id) => cleanPrimary.unlockedSkins.includes(id) || cleanSecondary.unlockedSkins.includes(id),
  );
  cleanPrimary.crossbowUnlocked = cleanPrimary.unlockedSkins.includes('creeper');
  if (!cleanPrimary.unlockedSkins.includes(cleanPrimary.skin)) {
    cleanPrimary.skin = cleanPrimary.unlockedSkins.includes(cleanSecondary.skin)
      ? cleanSecondary.skin
      : 'default';
  }
  return cleanPrimary;
}

const memoryBackend = (() => {
  const map = new Map();
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
  };
})();

function tryBackend(name) {
  try {
    return globalThis[name] || null;
  } catch {
    return null;
  }
}

/** Все доступные хранилища по приоритету: local, session, память. */
function defaultBackends() {
  const backends = [];
  const local = tryBackend('localStorage');
  if (local) backends.push(local);
  const session = tryBackend('sessionStorage');
  if (session && session !== local) backends.push(session);
  backends.push(memoryBackend);
  return backends;
}

function readFrom(storage) {
  if (!storage) return null;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    return raw ? sanitizeProfile(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function writeTo(storage, payload) {
  if (!storage) return false;
  try {
    storage.setItem(STORAGE_KEY, payload);
    return true;
  } catch {
    return false;
  }
}

export function loadProfile(storage) {
  // Без аргумента — слияние всех доступных хранилищ (local + session + память).
  if (storage === undefined) {
    let merged = null;
    for (const backend of defaultBackends()) {
      const candidate = readFrom(backend);
      if (!candidate) continue;
      merged = merged ? mergeProfiles(merged, candidate) : candidate;
    }
    return merged || createDefaultProfile();
  }
  if (!storage) return createDefaultProfile();
  return readFrom(storage) || createDefaultProfile();
}

export function saveProfile(profile, storage) {
  const payload = JSON.stringify(sanitizeProfile(profile));
  if (storage !== undefined) {
    return writeTo(storage, payload);
  }
  // Дублируем запись: если localStorage переполнен или недоступен, sessionStorage
  // всё равно удержит рекорды до закрытия вкладки, а память — на время сессии.
  let anyOk = false;
  for (const backend of defaultBackends()) {
    if (writeTo(backend, payload)) anyOk = true;
  }
  return anyOk;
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
