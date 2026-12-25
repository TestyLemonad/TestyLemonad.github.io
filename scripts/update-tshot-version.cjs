const { createHash } = require('node:crypto');
const { readFileSync, readdirSync, writeFileSync } = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const game = path.join(root, 'games/TShot');
const indexFile = path.join(game, 'index.html');
const workerFile = path.join(game, 'sw.js');

const sha256 = (data, encoding) => createHash('sha256').update(data).digest(encoding);
const shortHash = (data) => sha256(data, 'hex').slice(0, 12);
const integrity = (data) => `sha256-${sha256(data, 'base64')}`;

function replaceOnce(source, pattern, replacement) {
  const matches = source.match(new RegExp(pattern, 'g')) || [];
  if (matches.length !== 1) throw new Error(`Expected one match for ${pattern}, found ${matches.length}`);
  return source.replace(pattern, () => replacement);
}

/** Возвращает актуальное содержимое index.html и sw.js, ничего не записывая. */
function buildRelease() {
  const modules = readdirSync(path.join(game, 'js')).filter((name) => name.endsWith('.mjs')).sort();
  const versioned = {};
  for (const url of ['./styles.css', ...modules.map((name) => `./js/${name}`)]) {
    versioned[url] = `${url}?v=${shortHash(readFileSync(path.join(game, url)))}`;
  }

  const imports = Object.fromEntries(Object.entries(versioned).filter(([url]) => url.endsWith('.mjs')));
  const importMap = JSON.stringify({ imports }, null, 2).replace(/^/gm, '      ');
  const releaseMeta = (release) => `<meta name="tshot-release" content="${release}" />`;

  let html = readFileSync(indexFile, 'utf8');
  html = replaceOnce(html, /<link rel="stylesheet" href="\.\/styles\.css[^"]*" \/>/, `<link rel="stylesheet" href="${versioned['./styles.css']}" />`);
  html = replaceOnce(html, /<script type="module" src="\.\/js\/main\.mjs[^"]*">/, `<script type="module" src="${versioned['./js/main.mjs']}">`);
  html = replaceOnce(html, /<script type="importmap">[\s\S]*?<\/script>/, `<script type="importmap">\n${importMap}\n    </script>`);
  html = replaceOnce(html, /<meta name="tshot-release" content="[^"]*" \/>/, releaseMeta(''));

  const [snow] = html.match(/\/assets\/snow\.js\?v=[a-f0-9]+/);
  const precache = {};
  for (const url of [...Object.values(versioned), snow, '/minecraft.ttf']) {
    const file = url.split('?')[0];
    precache[url] = integrity(readFileSync(path.join(file.startsWith('/') ? root : game, file)));
  }

  // Номер релиза зависит от всех файлов игры, поэтому хеш самой страницы добавляется последним.
  const release = shortHash(html + JSON.stringify(precache));
  html = html.replace(releaseMeta(''), releaseMeta(release));
  precache['./'] = integrity(html);

  const entries = Object.entries(precache).map(([url, hash]) => `  '${url}': '${hash}',\n`).join('');
  const worker = replaceOnce(
    readFileSync(workerFile, 'utf8'),
    /const RELEASE = '[^']*';\nconst PRECACHE = \{[^}]*\};/,
    `const RELEASE = '${release}';\nconst PRECACHE = {\n${entries}};`,
  );
  return { release, files: { [indexFile]: html, [workerFile]: worker } };
}

module.exports = { buildRelease };

if (require.main === module) {
  const { release, files } = buildRelease();
  for (const [file, content] of Object.entries(files)) writeFileSync(file, content);
  console.log(`TShot release: ${release}`);
}
