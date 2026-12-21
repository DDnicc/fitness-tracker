// Export, backup and restore in headless Chromium (no share sheet on Linux, so the
// download fallback is exercised). Seeds data, exports, backs up, merges, replaces.
import fs from "node:fs";
import { startServer, launchBrowser, outDir, checker } from "../helpers.mjs";
const out = outDir("backup-restore");

const { ok, done } = checker();
const server = await startServer();
const browser = await launchBrowser();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, acceptDownloads: true, colorScheme: 'light' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const downloads = [];
page.on('download', (d) => downloads.push(d));
page.on('dialog', (d) => { console.log('   dialog:', d.message().replace(/\n+/g, ' ')); d.accept(); });

await page.goto(server.url);
await page.evaluate(() => {
  localStorage.clear();
  localStorage.setItem('ft.v1.diet', JSON.stringify([
    { id: 'm1', date: '2026-12-18', meal: 'Breakfast', description: 'hot white coffee, eggs 2', kcal: null, protein_g: null, carbs_g: null, fat_g: null, note: 'not sleeping well' },
    { id: 'm2', date: '2026-11-20', meal: 'Lunch', description: 'full lunch at a friend’s place', kcal: 750, protein_g: 40, carbs_g: 80, fat_g: 25, note: '' },
  ]));
  localStorage.setItem('ft.v1.weight', JSON.stringify([{ id: 'w1', date: '2026-12-18', kg: 70.8 }]));
  localStorage.setItem('ft.v1.sets', JSON.stringify([
    { id: 's1', date: '2026-12-18', exercise: 'assisted pull up', set_no: 1, weight_kg: 47.5, reps: 10, warmup: true, effort: '', note: '' },
    { id: 's2', date: '2026-12-18', exercise: 'assisted pull up', set_no: 2, weight_kg: 42.5, reps: 8, warmup: false, effort: 'OK', note: 'quick ones' },
    { id: 's3', date: '2026-12-18', exercise: 'assisted pull up', set_no: 3, weight_kg: 45, reps: 8, warmup: false, effort: 'Good', note: '' },
  ]));
});
await page.reload();

// Backup-due dot
ok(await page.$eval('#tab-data', (b) => b.classList.contains('badge')), 'red dot on Data tab: data exists, never backed up');
await page.click('#tab-data');
ok(await page.isVisible('.card.warn'), 'backup card highlighted as due');

// CSV export -> 3 downloads
await page.click('text=Export CSV files');
await page.waitForTimeout(1500);
const csvs = {};
for (const d of downloads.splice(0)) { const p = `${out}/${d.suggestedFilename()}`; await d.saveAs(p); csvs[d.suggestedFilename()] = fs.readFileSync(p, 'utf8'); }
const names = Object.keys(csvs).sort();
console.log('   files:', names.join(', '));
ok(names.length === 3 && names.every((n) => /^fitness-(diet|weight|workouts)-\d{4}-\d{2}-\d{2}\.csv$/.test(n)), 'three CSV files, one per type');
const wk = csvs[names.find((n) => n.includes('workouts'))];
ok(wk.split('\r\n')[0] === '\uFEFFdate,exercise,set_no,weight_kg,reps,warmup,effort,note', 'workouts header');
ok(wk.includes('2026-12-18,assisted pull up,2,42.5,8,FALSE,OK,quick ones'), 'workouts row correct');
const dt = csvs[names.find((n) => n.includes('diet'))];
ok(dt.includes('2026-11-20,Lunch,full lunch at a friend’s place,750,40,80,25,') && dt.indexOf('2026-11-20') < dt.indexOf('2026-12-18'), 'diet rows oldest first');
ok(dt.includes('"hot white coffee, eggs 2"'), 'comma in description quoted');

// JSON backup -> download, lastBackup set, dot cleared
await page.click('text=Back up now (JSON)');
await page.waitForTimeout(800);
const bk = downloads.splice(0)[0];
const backupPath = `${out}/${bk.suggestedFilename()}`;
await bk.saveAs(backupPath);
const bjson = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
ok(/^fitness-backup-\d{4}-\d{2}-\d{2}\.json$/.test(bk.suggestedFilename()) && bjson.counts.sets === 3, `backup file ${bk.suggestedFilename()} with 3 sets`);
ok(/Last backup: .*\(today\)/.test(await page.textContent('#panel-data')), 'last backup shows today');
ok(!(await page.$eval('#tab-data', (b) => b.classList.contains('badge'))), 'red dot cleared after backup');

// Lose a set and change a weight, then Merge
await page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('ft.v1.sets')); s.pop(); localStorage.setItem('ft.v1.sets', JSON.stringify(s));
  localStorage.setItem('ft.v1.weight', JSON.stringify([{ id: 'w9', date: '2026-12-18', kg: 71.5 }]));
});
await page.click('#tab-diet'); await page.click('#tab-data');
await page.setInputFiles('#panel-data input[type=file]', backupPath);
await page.waitForSelector('text=Merge (recommended)');
const preview = await page.textContent('#panel-data');
ok(/Adds 0 meals, 0 weigh-ins and 1 set that/.test(preview), 'merge preview: adds the 1 missing set');
ok(/Keeps this phone’s weight on 18 Dec/.test(preview), 'merge preview: weight clash explained');
await page.screenshot({ path: `${out}/restore-preview.png`, fullPage: true });
await page.click('button:text-is("Merge")');
let st = await page.evaluate(() => ({ sets: JSON.parse(localStorage.getItem('ft.v1.sets')), w: JSON.parse(localStorage.getItem('ft.v1.weight')) }));
ok(st.sets.length === 3 && st.sets.map((s) => s.set_no).join() === '1,2,3', 'merge restored the set, numbering 1,2,3');
ok(st.w.length === 1 && st.w[0].kg === 71.5, 'merge kept the phone’s weight (71.5)');

// Merge again -> nothing new
await page.setInputFiles('#panel-data input[type=file]', backupPath);
await page.waitForSelector('text=Merge (recommended)');
await page.click('button:text-is("Merge")');
ok(/Nothing new/.test(await page.textContent('#toast')), 'second merge adds nothing');

// Replace
await page.setInputFiles('#panel-data input[type=file]', backupPath);
await page.waitForSelector('text=Merge (recommended)');
await page.click('button:text-is("Replace everything")');
st = await page.evaluate(() => ({ w: JSON.parse(localStorage.getItem('ft.v1.weight')) }));
ok(st.w.length === 1 && st.w[0].kg === 70.8, 'replace loaded the backup’s weight (70.8)');

// Bad file
fs.writeFileSync(`${out}/bad.json`, '{"hello":1}');
await page.setInputFiles('#panel-data input[type=file]', `${out}/bad.json`);
await page.waitForSelector('.error');
ok(/isn’t a Fitness Tracker backup/.test(await page.textContent('#panel-data .error')), 'wrong file rejected with a message');

ok(errors.length === 0, `no page errors ${errors.join('; ')}`);
await page.click('#panel-data button:text-is("OK")');
await page.screenshot({ path: `${out}/data-tab.png`, fullPage: true });
await browser.close();
await server.close();
done();
