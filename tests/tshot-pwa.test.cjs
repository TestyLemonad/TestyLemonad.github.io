const assert = require('node:assert/strict');
const { existsSync, readFileSync, readdirSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { buildRelease } = require('../scripts/update-tshot-version.cjs');

const root = path.resolve(__dirname, '..');
const game = path.join(root, 'games/TShot');
const html = readFileSync(path.join(game, 'index.html'), 'utf8');
const workerSource = readFileSync(path.join(game, 'sw.js'), 'utf8');
const BASE = 'https://example.com/games/TShot/';

/** Запускает sw.js с поддельными сетью и Cache Storage. */
function loadWorker({ source = workerSource, network, stores = new Map() } = {}) {
  const handlers = {};
  const messages = [];
  const timers = [];
  const calls = [];
  const key = (request) => new URL(request.url ?? request, BASE).href;
  const fetch = async (request, options) => {
    calls.push({ url: key(request), options });
    return network(key(request));
  };
  const context = {
    URL,
    Request: class {
      constructor(url, options) {
        Object.assign(this, { url: String(url), method: 'GET', ...options });
      }
    },
    fetch,
    setTimeout: (callback, delay, value) => timers.push({ delay, fire: () => callback(value) }),
    caches: {
      keys: async () => [...stores.keys()],
      delete: async (name) => stores.delete(name),
      open: async (name) => {
        if (!stores.has(name)) stores.set(name, new Map());
        const store = stores.get(name);
        return {
          match: async (request) => store.get(key(request)),
          addAll: async (requests) => {
            const responses = await Promise.all(requests.map((request) => fetch(request)));
            if (responses.some(({ status }) => status !== 200)) throw new TypeError('bad response');
            requests.forEach((request, index) => store.set(key(request), responses[index]));
          },
        };
      },
    },
    self: {
      location: new URL('sw.js', BASE),
      addEventListener: (type, callback) => { handlers[type] = callback; },
      skipWaiting() {},
      clients: {
        claim: async () => {},
        matchAll: async () => [{ postMessage: (message) => messages.push(message) }],
      },
    },
  };
  vm.runInNewContext(`${source}\nglobalThis.exported = { RELEASE, PRECACHE };`, context);

  return {
    ...context.exported, stores, messages, timers, calls,
    async lifecycle(type) {
      let done;
      handlers[type]({ waitUntil: (promise) => { done = promise; } });
      await done;
    },
    /** undefined — service worker не вмешался, запрос выполнит сам браузер. */
    request(url, options = {}) {
      let response;
      handlers.fetch({
        request: { url: new URL(url, BASE).href, method: 'GET', mode: 'cors', ...options },
        respondWith: (promise) => { response = promise; },
      });
      return response;
    },
  };
}

const online = (label) => async (url) => ({ status: 200, body: `${label} ${url}` });
const offline = async () => { throw new TypeError('Failed to fetch'); };

async function installedWorker(network) {
  const installed = loadWorker({ network: online('cached') });
  await installed.lifecycle('install');
  await installed.lifecycle('activate');
  return loadWorker({ network, stores: installed.stores });
}

test('file versions, import map and offline file list are up to date', () => {
  for (const [file, expected] of Object.entries(buildRelease().files)) {
    assert.ok(
      readFileSync(file, 'utf8') === expected,
      `${path.relative(root, file)} is outdated: run node scripts/update-tshot-version.cjs`,
    );
  }
});

test('every module import is versioned and available offline', () => {
  const { PRECACHE } = loadWorker();
  const { imports } = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
  assert.ok(html.indexOf('type="importmap"') < html.indexOf('type="module"'));

  for (const name of readdirSync(path.join(game, 'js'))) {
    const source = readFileSync(path.join(game, 'js', name), 'utf8');
    for (const [, specifier] of source.matchAll(/^(?:import|export)\b[^;]*?from '([^']+)'/gm)) {
      const target = imports[`./js/${path.posix.normalize(specifier)}`];
      assert.match(target ?? '', /\?v=[a-f0-9]{12}$/, `${name} → ${specifier}`);
      assert.ok(PRECACHE[target], `${target} is missing from the offline copy`);
    }
  }
  const pageFiles = [...html.matchAll(/<(?:script|link rel="stylesheet")[^>]*(?:src|href)="([^"]+)"/g)];
  assert.equal(pageFiles.length, 3);
  for (const [, url] of pageFiles) assert.ok(PRECACHE[url], url);
});

test('manifest is linked and its icons exist', () => {
  assert.match(html, /<link rel="manifest" href="\.\/manifest\.webmanifest" \/>/);
  const manifest = JSON.parse(readFileSync(path.join(game, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.start_url, './');
  for (const { src, sizes } of manifest.icons) {
    const png = readFileSync(path.join(game, src));
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, sizes, src);
  }
  assert.deepEqual(
    manifest.icons.filter(({ purpose }) => purpose === 'maskable').map(({ src }) => src),
    ['./icons/icon-maskable-512.png'],
  );
  for (const [tag, size] of [
    ['apple-touch-icon', 180],
    ['icon', 32],
  ]) {
    const [, href] = html.match(new RegExp(`<link rel="${tag}"[^>]*sizes="${size}x${size}"[^>]*href="([^"]+)"`));
    const png = readFileSync(path.join(game, href));
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, `${size}x${size}`, href);
  }
  assert.ok(existsSync(path.join(game, 'icon.png')), 'иконка с фоном из main');
  assert.ok(existsSync(path.join(game, 'icon_no_bg.png')), 'иконка без фона из main');
});

test('the whole game loads from the offline copy when there is no network', async () => {
  const worker = await installedWorker(offline);
  for (const page of ['./', './?utm=1', './index.html']) {
    assert.equal((await worker.request(page, { mode: 'navigate' })).body, `cached ${BASE}`);
  }
  for (const url of Object.keys(worker.PRECACHE)) {
    assert.equal((await worker.request(url)).body, `cached ${new URL(url, BASE).href}`);
  }
  // Браузер без import maps запрашивает модуль без версии.
  assert.match((await worker.request('./js/config.mjs')).body, /^cached .*config\.mjs\?v=/);
});

test('online page is always fresh, versioned files come from the copy', async () => {
  const worker = await installedWorker(online('fresh'));
  assert.equal((await worker.request('./', { mode: 'navigate' })).body, `fresh ${BASE}`);
  assert.equal(worker.calls[0].options.cache, 'no-cache');
  assert.equal((await worker.request('./js/config.mjs')).body, `fresh ${BASE}js/config.mjs`);

  worker.calls.length = 0;
  const [versioned] = Object.keys(worker.PRECACHE);
  assert.match((await worker.request(versioned)).body, /^cached /);
  assert.equal(worker.calls.length, 0);
});

test('requests outside the current release go straight to the network', async () => {
  const worker = await installedWorker(online('fresh'));
  assert.equal(worker.request('./js/config.mjs?v=000000000000'), undefined);
  assert.equal(worker.request('./missing.html', { mode: 'navigate' }), undefined);
  assert.equal(worker.request('https://other.example/games/TShot/', { mode: 'navigate' }), undefined);
  for (const marker of ['/.snow', './.nosnow']) {
    assert.equal(worker.request(marker, { method: 'HEAD', cache: 'no-store' }), undefined);
  }
});

test('a hanging or broken server falls back to the offline copy', async () => {
  const hanging = await installedWorker(() => new Promise(() => {}));
  const response = hanging.request('./', { mode: 'navigate' });
  while (!hanging.timers.length) await new Promise(setImmediate);
  assert.equal(hanging.timers[0].delay, 3000);
  hanging.timers[0].fire();
  assert.equal((await response).body, `cached ${BASE}`);

  const broken = await installedWorker(async () => ({ status: 503 }));
  assert.equal((await broken.request('./', { mode: 'navigate' })).body, `cached ${BASE}`);
});

test('a new release replaces only the old TShot copy and notifies open pages', async () => {
  const { stores, RELEASE } = await installedWorker(offline);
  stores.set('gggram-v3', new Map());
  const source = workerSource.replace(/const RELEASE = '[^']*'/, "const RELEASE = 'next'");

  const failed = loadWorker({ source, stores, network: async () => ({ status: 404 }) });
  await assert.rejects(failed.lifecycle('install'));
  assert.ok(stores.get(`tshot-${RELEASE}`).size > 0, 'old copy survives a failed update');

  const next = loadWorker({ source, stores, network: online('next') });
  await next.lifecycle('install');
  await next.lifecycle('activate');
  assert.deepEqual([...stores.keys()].sort(), ['gggram-v3', 'tshot-next']);
  assert.deepEqual(next.messages.map(({ release }) => release), ['next']);
});

test('the messenger service worker keeps the TShot offline copy', async () => {
  const stores = new Map([['gggram-v1', new Map()], ['tshot-abc', new Map()]]);
  const worker = loadWorker({
    source: `const RELEASE = null, PRECACHE = null;\n${readFileSync(path.join(root, 'GGgram/test/sw.js'), 'utf8')}`,
    stores,
  });
  await worker.lifecycle('activate');
  assert.deepEqual([...stores.keys()], ['tshot-abc']);
});
