// Renders icons/icon.svg to the PNG sizes the app needs, using headless Chromium.
// Only needed if you change the icon. Run: npm install, then node tools/make-icons.mjs
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, launchBrowser } from '../tests/e2e/helpers.mjs';

const svg = fs.readFileSync(path.join(ROOT, 'icons/icon.svg'), 'utf8');
const SIZES = { 'icon-32.png': 32, 'apple-touch-icon.png': 180, 'icon-192.png': 192, 'icon-512.png': 512 };

const browser = await launchBrowser();
const page = await browser.newPage();
for (const [name, size] of Object.entries(SIZES)) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  await page.screenshot({ path: path.join(ROOT, 'icons', name), clip: { x: 0, y: 0, width: size, height: size } });
  console.log('wrote icons/' + name);
}
await browser.close();
