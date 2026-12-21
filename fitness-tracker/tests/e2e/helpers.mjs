// Shared setup for the e2e scripts: repo paths, a static server, Chromium.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const fixture = (name) => fs.readFileSync(path.join(ROOT, 'tests/fixtures', name), 'utf8');
export const appModuleUrl = () => pathToFileURL(path.join(ROOT, 'js/app.js')).href;

// Screenshots and downloaded files go here (git-ignored).
export function outDir(sub = '') {
  const dir = path.join(ROOT, 'tests/e2e/output', sub);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// Pass/fail counter used by every script.
export function checker() {
  let fails = 0;
  const ok = (c, m) => { console.log(c ? 'PASS' : 'FAIL', m); if (!c) fails++; };
  const done = () => { console.log(fails ? `\n${fails} FAILED` : '\nAll passed'); process.exit(fails ? 1 : 0); };
  return { ok, done };
}

// jsdom page with the app's HTML (scripts stripped; the test imports app.js itself).
export async function jsdomPage(options = {}) {
  const { JSDOM } = await import('jsdom');
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace(/<script[^>]*><\/script>/g, '');
  const dom = new JSDOM(html, { url: 'http://localhost/', ...options });
  const w = dom.window;
  Object.assign(globalThis, {
    window: w, Event: w.Event, document: w.document, localStorage: w.localStorage,
    confirm: () => true, alert: (m) => console.log('ALERT:', m),
  });
  w.scrollTo = () => {};
  w.Element.prototype.scrollIntoView = () => {};
  return w;
}

const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.txt': 'text/plain',
};

// Serves the repo on a free port. Returns { url, close }.
// base: URL folder to serve under, e.g. '/fitness-tracker/' like GitHub Pages.
export function startServer({ base = '/' } = {}) {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (!p.startsWith(base)) { res.writeHead(404).end('Not found'); return; }
    p = '/' + p.slice(base.length);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(ROOT, p);
    if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404).end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    url: `http://localhost:${server.address().port}${base}`,
    close: () => new Promise((r) => server.close(r)),
  })));
}

// Headless Chromium. Set CHROMIUM_PATH to use a specific browser binary.
export async function launchBrowser() {
  const { chromium } = await import('playwright-core');
  const executablePath = process.env.CHROMIUM_PATH || ['/usr/local/bin/chromium', '/usr/bin/chromium', '/usr/bin/chromium-browser']
    .find((p) => fs.existsSync(p));
  if (!executablePath) throw new Error('Chromium not found. Set CHROMIUM_PATH to your Chromium or Chrome binary.');
  return chromium.launch({ executablePath, args: ['--no-sandbox'] });
}
