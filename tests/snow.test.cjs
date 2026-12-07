const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync, readdirSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const source = readFileSync(path.join(root, 'assets/snow.js'), 'utf8');

async function loadSnow({
  url = 'https://example.com/', snow = 200, nosnow = 404,
  reduced = false, hidden = false, printing = false, canvasSupported = true,
} = {}) {
  const requests = [];
  const canvases = [];
  const frames = new Map();
  const windowEvents = {};
  const documentEvents = {};
  const media = {};
  let nextFrame = 0;
  const context = {
    setTransform() {}, clearRect() {}, beginPath() {}, arc() {}, fill() {},
  };
  const canvas = {
    style: {}, setAttribute(name, value) { this[name] = value; },
    getContext: () => canvasSupported ? context : null,
  };
  const document = {
    hidden,
    body: { append: (node) => canvases.push(node) },
    createElement: (tag) => { assert.equal(tag, 'canvas'); return canvas; },
    addEventListener: (event, callback) => { documentEvents[event] = callback; },
  };
  const window = {
    location: new URL(url), innerWidth: 1024, innerHeight: 768, devicePixelRatio: 3,
    matchMedia(query) {
      return media[query] = {
        matches: query === 'print' ? printing : reduced,
        addEventListener(event, callback) { this.change = callback; },
      };
    },
    addEventListener: (event, callback) => { windowEvents[event] = callback; },
    requestAnimationFrame(callback) { frames.set(++nextFrame, callback); return nextFrame; },
    cancelAnimationFrame(id) { frames.delete(id); },
  };
  vm.runInNewContext(source, {
    URL, window, document,
    async fetch(url, options) {
      requests.push({ url: url.href, options });
      const status = url.pathname === '/.snow' ? snow : nosnow;
      if (status instanceof Error) throw status;
      return { ok: status >= 200 && status < 300, status };
    },
  });
  await new Promise(setImmediate);
  return { requests, canvases, canvas, frames, window, document, media, windowEvents, documentEvents };
}

test('snow runs only when /.snow exists and the local .nosnow is absent', async () => {
  for (const [snow, nosnow, expected] of [
    [200, 404, 1], [204, 404, 1], [404, 404, 0], [404, 200, 0],
    [200, 200, 0], [200, 204, 0], [500, 404, 0], [200, 403, 0],
    [200, 500, 0], [200, 301, 0], [new Error('offline'), 404, 0],
    [200, new Error('offline'), 0],
  ]) {
    const result = await loadSnow({ snow, nosnow });
    assert.equal(result.canvases.length, expected, `${snow}/${nosnow}`);
    assert.equal(result.frames.size, expected);
  }
});

test('checks the exact page directory, not parent directories or query strings', async () => {
  for (const [url, expected] of [
    ['https://example.com/', 'https://example.com/.nosnow'],
    ['https://example.com/404.html', 'https://example.com/.nosnow'],
    ['https://example.com/history/text.html?test=1#top', 'https://example.com/history/.nosnow'],
    ['https://example.com/GGgram/test/', 'https://example.com/GGgram/test/.nosnow'],
    ['https://example.com/owngames/%D0%B0%D0%BD/', 'https://example.com/owngames/%D0%B0%D0%BD/.nosnow'],
  ]) {
    const { requests } = await loadSnow({ url });
    assert.deepEqual(requests.map((request) => request.url), ['https://example.com/.snow', expected]);
    for (const { options } of requests) {
      assert.equal(options.method, 'HEAD');
      assert.equal(options.cache, 'no-store');
      assert.equal(options.redirect, 'error');
    }
  }
});

test('overlay is decorative, click-through and bounded in resolution and density', async () => {
  const { canvas, frames, window, windowEvents } = await loadSnow();
  assert.equal(canvas['aria-hidden'], 'true');
  assert.match(canvas.style.cssText, /pointer-events: none/);
  assert.match(canvas.style.cssText, /position: fixed/);
  assert.equal(canvas.width, 2048);
  assert.equal(canvas.height, 1536);
  const [id, draw] = frames.entries().next().value;
  frames.delete(id);
  draw(100);
  assert.equal(frames.size, 1);
  window.innerWidth = 1920;
  window.innerHeight = 1080;
  windowEvents.resize();
  assert.equal(canvas.width, 3840);
  assert.equal(canvas.height, 2160);
});

test('hidden tabs and printing pause and resume without duplicate loops', async () => {
  const { canvas, frames, document, documentEvents, media, windowEvents } = await loadSnow();
  document.hidden = true;
  documentEvents.visibilitychange();
  assert.equal(frames.size, 0);
  assert.equal(canvas.style.display, 'none');
  document.hidden = false;
  documentEvents.visibilitychange();
  assert.equal(frames.size, 1);
  media.print.matches = true;
  media.print.change();
  assert.equal(frames.size, 0);
  media.print.matches = false;
  media.print.change();
  windowEvents.pageshow();
  assert.equal(frames.size, 1);
  windowEvents.pagehide();
  assert.equal(frames.size, 0);
  windowEvents.pageshow();
  assert.equal(frames.size, 1);
});

test('initial hidden state, printing and unsupported canvas are safe', async () => {
  for (const options of [{ hidden: true }, { printing: true }, { canvasSupported: false }]) {
    assert.equal((await loadSnow(options)).frames.size, 0);
  }
});

test('snow animates even when the system requests reduced motion', async () => {
  const { canvas, canvases, frames, media } = await loadSnow({ reduced: true });
  assert.equal(canvases.length, 1);
  assert.equal(canvas.style.display, 'block');
  assert.equal(frames.size, 1);
  assert.equal(media['(prefers-reduced-motion: reduce)'], undefined);
  const [id, draw] = frames.entries().next().value;
  frames.delete(id);
  draw(100);
  assert.equal(frames.size, 1);

  for (const options of [{ snow: 404 }, { nosnow: 200 }, { hidden: true }, { printing: true }]) {
    const result = await loadSnow({ ...options, reduced: true });
    assert.equal(result.frames.size, 0);
  }
});

test('all HTML pages load the shared script once with a current cache-busting version', () => {
  const version = createHash('sha256').update(source).digest('hex').slice(0, 12);
  const expected = `<script defer src="/assets/snow.js?v=${version}"></script>`;
  function checkDirectory(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const filename = path.join(directory, entry.name);
      if (entry.isDirectory()) checkDirectory(filename);
      else if (entry.name.endsWith('.html')) {
        const html = readFileSync(filename, 'utf8');
        assert.equal((html.match(/<script\b[^>]*src="\/assets\/snow\.js(?:\?[^"]*)?"[^>]*><\/script>/g) || []).length, 1, filename);
        assert.ok(html.includes(expected), `${filename}: run node scripts/update-snow-version.cjs`);
      }
    }
  }
  checkDirectory(root);
});

test('the messenger service worker does not intercept no-store flag requests', () => {
  const handlers = {};
  vm.runInNewContext(readFileSync(path.join(root, 'GGgram/test/sw.js'), 'utf8'), {
    self: { addEventListener: (event, callback) => { handlers[event] = callback; } },
  });
  for (const marker of ['.snow', '.nosnow']) {
    let intercepted = false;
    handlers.fetch({
      request: { url: `https://example.com/${marker}`, cache: 'no-store' },
      respondWith() { intercepted = true; },
    });
    assert.equal(intercepted, false);
  }
});
