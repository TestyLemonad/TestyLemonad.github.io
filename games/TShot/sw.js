/**
 * Офлайн-режим TShot. Каждый релиз лежит в отдельном кеше и скачивается целиком:
 * не скачался или не совпал по хешу хоть один файл — остаётся прошлая рабочая копия.
 *
 * Страница: сначала сеть, поэтому обновление видно с первой же загрузки, без сети — копия.
 * Файлы с ?v=хеш: сразу из копии. Чужая версия в URL означает, что страница новее копии, —
 * такой запрос уходит в сеть, чтобы не смешивать модули разных релизов.
 */

// Две константы ниже генерирует scripts/update-tshot-version.cjs — не править вручную.
const RELEASE = 'ca0f8ff21b5e';
const PRECACHE = {
  './styles.css?v=f5ac6d7239d6': 'sha256-9axtcjnWc/Cxg33dL66XJf202UYvv0aLb0fng661qe4=',
  './js/audio.mjs?v=2ddf48412eb4': 'sha256-Ld9IQS607IhwI5VNsZLDkcEqDWc3sNUO8F7rA+k+pRA=',
  './js/balance.mjs?v=c25d5e3563c8': 'sha256-wl1eNWPI2XvF6my5Pku32TQBzqxUzh+H2S7WqGBkw/o=',
  './js/config.mjs?v=0f18647955be': 'sha256-DxhkeVW+tmmPfX2Rn7wYLB059G4UvfWaHrvUZ7cj2oI=',
  './js/engine.mjs?v=6cc9e3d5a35f': 'sha256-bMnj1aNf147McbkMiXMXfE7nEBbxXleIZ767xlOGi1I=',
  './js/input.mjs?v=f28ae5961fcf': 'sha256-8orllh/PECJn8McHq2FXCG+lN81eB1cYuLJJi1NZtuY=',
  './js/main.mjs?v=2365569193c3': 'sha256-I2VWkZPDwFob72C+W6foJBevSa5bKW1apUrh88b//6M=',
  './js/math.mjs?v=556c7ca7e5cd': 'sha256-VWx8p+XNMQMYs5yqUd1Jt7e0/q1NuscpvXX96w0HiNk=',
  './js/pwa.mjs?v=7ef2c190a7b1': 'sha256-fvLBkKex3rowX5nRwV0UzEK/MknfGH6FY8t4WLLNOaU=',
  './js/renderer.mjs?v=c5d50e2b8352': 'sha256-xdUOK4NSeU81AiEB8wOspSTGxvsZsSDOE4+tIun1UCY=',
  './js/storage.mjs?v=8c3524e68c42': 'sha256-jDUk5oxCLgJnEk66cmw0HBxcbhm+YQrSbpolr/JB6vY=',
  './js/textures.mjs?v=4e549d08d1ab': 'sha256-TlSdCNGrFkLaF4eGMY/dXmD347hu+GryrltzeSsZnbA=',
  './js/ui.mjs?v=101ebb1e933b': 'sha256-EB67HpM7hkR3YQ1XBqtwtR1XvAVuVh1i+0DSLnJbiww=',
  './js/world.mjs?v=ef33b0529fcc': 'sha256-7zOwUp/Mv12GbTOKAUQHQDO1aOi1sQEU5Qw9E1Sk38k=',
  '/assets/snow.js?v=0be87fd056a8': 'sha256-C+h/0Fao2cVbrl/URUhTsi0v0dterN8mNXwDolcEMvM=',
  '/minecraft.ttf': 'sha256-CXjvuDYfHHVti61tAJiSQMgmsQ1LtYiIH4zA1GJPk/w=',
  './': 'sha256-2cvuRFh1yjp0Y3SKk/YK2xQ1OoML9tWkS1nnlUA0D34=',
};

const CACHE_PREFIX = 'tshot-';
const CACHE = CACHE_PREFIX + RELEASE;
const NETWORK_TIMEOUT_MS = 3000;

// URL без ?v= → URL, под которым файл лежит в кеше.
const STORED = new Map(
  Object.keys(PRECACHE).map((path) => {
    const { href } = new URL(path, self.location.href);
    return [href.split('?')[0], href];
  }),
);

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      cache.addAll(
        Object.entries(PRECACHE).map(
          ([path, integrity]) =>
            new Request(new URL(path, self.location.href), { integrity, cache: 'no-cache' }),
        ),
      ),
    ),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Кеши общие на весь домен: чужие (без нашего префикса) не трогаем.
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE)
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
      // Открытые вкладки сравнят релиз со своим и при отличии предложат перезапуск.
      for (const client of await self.clients.matchAll()) client.postMessage({ release: RELEASE });
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const stored = STORED.get((url.origin + url.pathname).replace(/index\.html$/, ''));
  if (!stored) return;

  if (request.mode === 'navigate') event.respondWith(networkFirst(request, stored));
  else if (request.url === stored) event.respondWith(cacheFirst(request));
  // Браузеры без import maps просят модули без версии.
  else if (!url.search) event.respondWith(networkFirst(request, stored));
});

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  return (await cache.match(request)) || fetch(request);
}

async function networkFirst(request, stored) {
  const network = fetch(request, { cache: 'no-cache' });
  const cached = await caches.open(CACHE).then((cache) => cache.match(stored));
  if (!cached) return network;
  const timeout = new Promise((resolve) => {
    setTimeout(resolve, NETWORK_TIMEOUT_MS, cached);
  });
  try {
    const response = await Promise.race([network, timeout]);
    return response.status < 500 ? response : cached;
  } catch {
    return cached;
  }
}
