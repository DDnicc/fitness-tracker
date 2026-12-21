// Checks the service worker caches every app file, and the manifest points at real files.
// A missing entry would make that file fail offline, so this catches it before deploy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const sw = read('sw.js');
const assets = JSON.parse(sw.match(/const ASSETS = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"').replace(/,\s*\]/, ']'));

function filesIn(dir) {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? filesIn(`${dir}/${e.name}`) : [`${dir}/${e.name}`]);
}

test('sw.js caches every file in css/, js/ and icons/, plus the shell', () => {
  const expected = ['./', 'index.html', 'manifest.webmanifest', ...['css', 'js', 'icons'].flatMap(filesIn)];
  const missing = expected.filter((f) => !assets.includes(f));
  assert.deepEqual(missing, [], `add these to ASSETS in sw.js: ${missing.join(', ')}`);
});

test('every file sw.js caches exists, and paths are relative', () => {
  for (const a of assets) {
    assert.ok(!a.startsWith('/'), `${a} must be relative (GitHub Pages serves from /fitness-tracker/)`);
    if (a !== './') assert.ok(fs.existsSync(path.join(ROOT, a)), `${a} is in ASSETS but doesn't exist`);
  }
});

test('manifest uses relative paths and its icons exist', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  assert.equal(m.start_url, './');
  assert.equal(m.scope, './');
  assert.equal(m.display, 'standalone');
  const sizes = m.icons.map((i) => i.sizes);
  assert.ok(sizes.includes('192x192') && sizes.includes('512x512'));
  assert.ok(m.icons.some((i) => i.purpose === 'maskable'));
  for (const i of m.icons) {
    assert.ok(!i.src.startsWith('/'), `${i.src} must be relative`);
    assert.ok(fs.existsSync(path.join(ROOT, i.src)), `${i.src} doesn't exist`);
  }
});

test('index.html links the manifest, apple-touch-icon and favicon that exist', () => {
  const html = read('index.html');
  for (const rel of ['manifest', 'apple-touch-icon', 'icon']) {
    const href = html.match(new RegExp(`<link rel="${rel}" href="([^"]+)"`))?.[1];
    assert.ok(href, `<link rel="${rel}"> missing`);
    assert.ok(fs.existsSync(path.join(ROOT, href)), `${href} doesn't exist`);
  }
});
