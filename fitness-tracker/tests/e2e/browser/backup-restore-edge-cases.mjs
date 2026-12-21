// Backup and restore edge cases: identical entries, iOS file picker, bad files, open edits. Chromium.
import fs from "node:fs";
import { startServer, launchBrowser, outDir, checker } from "../helpers.mjs";
const out = outDir("backup-restore");

const { ok, done } = checker();
const server = await startServer();
const browser = await launchBrowser();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('dialog', (d) => d.accept());
const ls = (k) => page.evaluate((k) => JSON.parse(localStorage.getItem('ft.v1.' + k) || '[]'), k);
const coffee = (id) => ({ id, date: '2026-12-18', meal: 'Breakfast', description: 'hot white coffee', kcal: null, protein_g: null, carbs_g: null, fat_g: null, note: '' });

await page.goto(server.url);

// ---------- Fix 1: two identical coffees survive a restore onto an empty phone ----------
await page.evaluate((rows) => { localStorage.clear(); localStorage.setItem('ft.v1.diet', JSON.stringify(rows)); }, [coffee('c1'), coffee('c2')]);
await page.reload();
await page.click('#tab-data');
const dl = page.waitForEvent('download');
await page.click('text=Back up now (JSON)');
const backupPath = `${out}/coffees-backup.json`;
await (await dl).saveAs(backupPath);
await page.evaluate(() => localStorage.setItem('ft.v1.diet', '[]')); // "new phone"
await page.click('#tab-diet'); await page.click('#tab-data');

// ---------- Fix 2: tapping the label opens the native file chooser (no scripted click) ----------
const accept = await page.$eval('#panel-data input[type=file]', (i) => i.getAttribute('accept'));
ok(accept === null, 'file input has no accept filter (iOS greys out .json otherwise)');
const chooserP = page.waitForEvent('filechooser', { timeout: 5000 });
await page.click('label:has-text("Choose backup file")');
const chooser = await chooserP.catch(() => null);
ok(!!chooser, 'tapping "Choose backup file" opens the file chooser');
await chooser.setFiles(backupPath);
await page.waitForSelector('text=Merge (recommended)');
ok(/Adds 2 meals, 0 weigh-ins and 0 sets/.test(await page.textContent('#panel-data')), 'preview: adds 2 meals (both coffees)');
await page.click('button:text-is("Merge")');
ok((await ls('diet')).length === 2, 'fix 1: both coffees restored');
await page.setInputFiles('#panel-data input[type=file]', backupPath);
await page.waitForSelector('text=Merge (recommended)');
await page.click('button:text-is("Merge")');
ok((await ls('diet')).length === 2 && /Nothing new/.test(await page.textContent('#toast')), 'fix 1: merging again adds nothing');

// ---------- Fix 3: file with no version ----------
fs.writeFileSync(`${out}/noversion.json`, '{"app":"fitness-tracker","data":{}}');
await page.setInputFiles('#panel-data input[type=file]', `${out}/noversion.json`);
await page.waitForSelector('#panel-data .error');
ok(/isn’t a Fitness Tracker backup/.test(await page.textContent('#panel-data .error')), 'fix 3: no-version file says "isn’t a Fitness Tracker backup"');
ok(await page.isVisible('label:has-text("Choose backup file")'), 'after an error you can pick another file straight away');
await page.click('#panel-data button:text-is("OK")');

// ---------- Fix 4: an open edit is closed when a restore removes that entry ----------
await page.evaluate(() => localStorage.setItem('ft.v1.sets', JSON.stringify([
  { id: 'gone', date: new Date().toISOString().slice(0, 10), exercise: 'seated row', set_no: 1, weight_kg: 20, reps: 12, warmup: false, effort: '', note: '' }])));
await page.click('#tab-workouts');
await page.click('#panel-workouts .item');
ok(await page.isVisible('#panel-workouts button:text-is("Save changes")'), 'set opened for editing');
// meal open for editing too (dated today so it shows on the Diet tab)
await page.evaluate(() => localStorage.setItem('ft.v1.diet', JSON.stringify([{ id: 'todaymeal', date: new Date().toISOString().slice(0, 10), meal: 'Lunch', description: 'sandwich', kcal: null, protein_g: null, carbs_g: null, fat_g: null, note: '' }])));
await page.click('#tab-diet');
await page.click('#panel-diet .item');
ok(await page.isVisible('#panel-diet button:text-is("Save changes")'), 'meal opened for editing');
// Replace with the coffee backup (contains no sets, and coffees with ids c1/c2)
await page.evaluate(() => localStorage.setItem('ft.v1.diet', JSON.stringify([{ id: 'other', date: '2026-12-18', meal: 'Lunch', description: 'x', kcal: null, protein_g: null, carbs_g: null, fat_g: null, note: '' }])));
await page.click('#tab-data');
await page.setInputFiles('#panel-data input[type=file]', backupPath);
await page.waitForSelector('text=Merge (recommended)');
await page.click('button:text-is("Replace everything")');
ok((await ls('sets')).length === 0, 'replace removed the set being edited');
await page.click('#tab-workouts');
ok(await page.isVisible('#panel-workouts button:text-is("Log set")') && !(await page.isVisible('#panel-workouts button:text-is("Save changes")')),
  'fix 4: Workouts left edit mode (shows "Log set")');
await page.click('#tab-diet');
ok(!(await page.isVisible('#panel-diet button:text-is("Save changes")')), 'fix 4: Diet left edit mode');

ok(errors.length === 0, `no page errors ${errors.join('; ')}`);
await page.click('#tab-data');
await page.screenshot({ path: `${out}/data-tab-after-fixes.png` });
await browser.close();
await server.close();
done();
