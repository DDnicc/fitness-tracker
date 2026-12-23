// PWA and offline: manifest and icons load, no 404s, the service worker caches the app,
// old caches are removed, and the app opens and saves entries with the network off.
// Served from /fitness-tracker/ like GitHub Pages, to catch any absolute path. Chromium.
import { startServer, launchBrowser, checker, ROOT } from '../helpers.mjs';
import fs from 'node:fs';
import path from 'node:path';

const { ok, done } = checker();
const server = await startServer({ base: '/fitness-tracker/' });
const browser = await launchBrowser();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const errors = [];
const bad = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('response', (r) => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`); });
const ls = (k) => page.evaluate((k) => JSON.parse(localStorage.getItem('ft.v1.' + k) || '[]'), k);

// A cache left by an older version, to check it gets cleaned up.
await page.goto(server.url + 'tests/fixtures/apple-notes-sample.txt');
await page.evaluate(() => caches.open('fitness-v0'));

// ---------- first visit online ----------
await page.goto(server.url);
await page.evaluate(() => localStorage.clear());
const sw = await page.evaluate(async () => {
  const reg = await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) await new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }));
  return { scope: reg.scope, controlled: !!navigator.serviceWorker.controller };
});
ok(sw.controlled && sw.scope === server.url, `service worker controls the page, scope ${sw.scope}`);
const caches = await page.evaluate(async () => {
  const names = await caches.keys();
  return { names, count: (await (await caches.open(names[0])).keys()).length };
});
const swVersion = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8').match(/const VERSION = '([^']+)'/)[1];
ok(caches.names.join() === `fitness-${swVersion}`, `one versioned cache, old one deleted -> ${caches.names.join(', ')}`);
ok(caches.count >= 20, `app files cached -> ${caches.count}`);

// ---------- manifest and icons ----------
const manifest = await page.evaluate(async () => {
  const href = document.querySelector('link[rel=manifest]').href;
  const m = await (await fetch(href)).json();
  const icons = await Promise.all(m.icons.map(async (i) => {
    const url = new URL(i.src, href).href;
    const img = new Image(); img.src = url; await img.decode();
    return `${i.sizes}:${img.naturalWidth}x${img.naturalHeight}`;
  }));
  return { name: m.name, display: m.display, start: new URL(m.start_url, href).href, icons };
});
ok(manifest.name === 'Fitness Tracker' && manifest.display === 'standalone', 'manifest: name and standalone display');
ok(manifest.start === server.url, `manifest start_url resolves to the app folder -> ${manifest.start}`);
ok(manifest.icons.every((s) => s.split(':')[0] === s.split(':')[1]), `icon sizes match the manifest -> ${manifest.icons.join(', ')}`);
const touch = await page.evaluate(async () => {
  const img = new Image(); img.src = document.querySelector('link[rel=apple-touch-icon]').href; await img.decode();
  return img.naturalWidth;
});
ok(touch === 180, `apple-touch-icon is 180×180 -> ${touch}`);

// ---------- offline ----------
await ctx.setOffline(true);
bad.length = 0;
const reallyOffline = await page.evaluate((u) => fetch(u).then(() => false, () => true), server.url + 'README.md');
ok(reallyOffline, 'network is really off (an uncached file fails to load)');
await page.reload();
ok(await page.locator('#tabbar button').count() === 4, 'offline: app opens with all four tabs');
await page.click('#tab-diet');
await page.fill('#panel-diet input[aria-label=Description]', 'banana');
await page.click('#panel-diet button:text-is("Add meal")');
ok((await ls('diet')).length === 1, 'offline: a meal saves');
await page.goto(server.url + '?source=homescreen');
ok(await page.isVisible('#panel-diet .item:has-text("banana")') || (await page.click('#tab-diet'), await page.isVisible('#panel-diet .item:has-text("banana")')),
  'offline: reopening with a query string still loads the app, meal still there');
await page.click('#tab-data');
await page.click('button:text-is("Paste notes")');
ok(await page.isVisible('text=Import from Apple Notes'), 'offline: import screen works');
await ctx.setOffline(false);

ok(bad.length === 0, `no failed requests ${bad.join('; ')}`);
ok(errors.length === 0, `no page errors ${errors.join('; ')}`);
await browser.close();
await server.close();
done();
