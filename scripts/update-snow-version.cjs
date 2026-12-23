const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { readFileSync, readdirSync, writeFileSync } = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const source = readFileSync(path.join(root, 'assets/snow.js'));
const version = createHash('sha256').update(source).digest('hex').slice(0, 12);
const script = `<script defer src="/assets/snow.js?v=${version}"></script>`;
let updated = 0;

function updateDirectory(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const filename = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      updateDirectory(filename);
    } else if (entry.name.endsWith('.html')) {
      const html = readFileSync(filename, 'utf8');
      const next = html.replace(/<script defer src="\/assets\/snow\.js(?:\?v=[a-f0-9]+)?"><\/script>/g, script);
      if (next !== html) {
        writeFileSync(filename, next);
        updated++;
      }
    }
  }
}

updateDirectory(root);
console.log(`Snow script version: ${version}; updated HTML files: ${updated}`);

// snow.js входит в офлайн-копию TShot, поэтому её релиз тоже меняется.
execFileSync(process.execPath, [path.join(__dirname, 'update-tshot-version.cjs')], { stdio: 'inherit' });
