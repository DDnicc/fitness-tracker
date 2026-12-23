// Import screen behaviour: fast ticking, confirm before discarding edits, recheck on reopen, Undo. Chromium.
import { startServer, launchBrowser, fixture, checker } from "../helpers.mjs";
const sample = fixture("apple-notes-sample.txt");

const { ok, done } = checker();
const server = await startServer();
const browser = await launchBrowser();
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const ls = (k) => page.evaluate((k) => JSON.parse(localStorage.getItem('ft.v1.' + k) || '[]'), k);
const footer = () => page.textContent('.imp-footer button');
const row = (n) => page.locator('.imp-row', { hasText: `Line ${n}:` });
const openImport = async () => { await page.click('#tab-data'); await page.click('button:text-is("Paste notes")'); };
const previewText = async (t) => { await page.fill('textarea.paste', t); await page.click('button:text-is("Preview"), button:text-is("Preview again")'); await page.waitForSelector('.imp-preview'); };

await page.goto(server.url);
await page.evaluate(() => localStorage.clear());
await page.reload();
await openImport();

// ---------- 5: ticking a box in a long note is quick ----------
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'];
let big = '';
for (let i = 0; i < 40; i++) big += sample.replace(/^20 Nov/m, `${(i % 28) + 1} ${months[i % 6]}`).replace(/^18 Dec/m, `${(i % 28) + 1} Jul`).replace(/^24 May/m, `${(i % 28) + 1} Aug`) + '\n';
await previewText(big);
const nRows = await page.$$eval('.imp-row', (r) => r.length);
const ms = await page.evaluate(async () => {
  const box = document.querySelectorAll('.imp-row input[type=checkbox]')[5];
  const t = performance.now();
  box.click();
  return Math.round(performance.now() - t);
});
ok(ms < 50, `5: untick in a ${nRows}-row preview takes ${ms} ms (was ~800 ms with a full redraw)`);
ok(/Import \d+ rows/.test(await footer()), '5: Import button count updated');
await page.click('button:text-is("Clear")', { noWaitAfter: true }).catch(() => {});
// Clear asks first because a box was unticked -> accept
page.once('dialog', (d) => d.accept());
await page.click('button:text-is("Clear")');
await page.waitForSelector('.imp-preview', { state: 'detached' });

// ---------- 6: changing type/year after edits asks first ----------
await previewText(sample);
await row(56).first().locator('input[type=checkbox]').uncheck();
ok(await footer() === 'Import 44 rows', '6: one row unticked (44)');
let asked = '';
page.once('dialog', (d) => { asked = d.message(); d.dismiss(); });
await page.click('.seg button:text-is("Weight")');
ok(/discards your changes/.test(asked), '6: changing type asks before discarding edits');
ok(await page.getAttribute('.seg button:text-is("Mixed notes")', 'aria-pressed') === 'true' && await footer() === 'Import 44 rows',
  '6: Cancel keeps Mixed notes and the unticked row');
page.once('dialog', (d) => { asked = d.message(); d.dismiss(); });
await page.fill('input.year', '2025');
await page.press('input.year', 'Tab');
ok(await page.inputValue('input.year') === '2026' && await footer() === 'Import 44 rows', '6: Cancel on a year change puts 2026 back, edits kept');
page.once('dialog', (d) => d.accept());
await page.click('.seg button:text-is("Workouts")');
ok(await page.getAttribute('.seg button:text-is("Workouts")', 'aria-pressed') === 'true', '6: OK re-reads as Workouts');
page.removeAllListeners('dialog');
await page.click('.seg button:text-is("Mixed notes")'); // no edits now -> no question
ok(await page.getAttribute('.seg button:text-is("Mixed notes")', 'aria-pressed') === 'true', '6: with no edits it switches without asking');

// ---------- 7: reopening rechecks "already imported" ----------
await previewText(sample);
ok((await row(1).locator('.badge').textContent()) === 'Ready', '7: line 1 (lunch) is Ready');
await page.click('button:text-is("‹ Back")');
await page.evaluate(() => localStorage.setItem('ft.v1.diet', JSON.stringify([{ id: 'x', date: '2026-11-20', meal: 'Lunch',
  description: "full lunch at a friend's place", kcal: null, protein_g: null, carbs_g: null, fat_g: null, note: '' }])));
await page.click('button:text-is("Paste notes")');
ok((await row(1).locator('.badge').textContent()) === 'Already imported', '7: after the lunch is added elsewhere, reopening shows it as Already imported');
await page.evaluate(() => localStorage.setItem('ft.v1.diet', '[]'));
await page.click('button:text-is("‹ Back")'); await page.click('button:text-is("Paste notes")');

// ---------- 8: undo an import ----------
ok(await footer() === 'Import 45 rows', '8: 45 rows ready to import');
await page.click('.imp-footer button');
ok((await ls('sets')).length === 41 && (await ls('diet')).length === 4, '8: imported 4 meals, 41 sets');
ok(await page.isVisible('#toast .undo'), '8: toast offers Undo');
await page.click('#toast .undo');
ok((await ls('sets')).length === 0 && (await ls('diet')).length === 0, '8: Undo removed exactly the imported rows');
ok(/Import undone/.test(await page.textContent('#toast')) && await page.isVisible('#toast.show'), '8: "Import undone" message stays visible');
ok(await footer() === 'Import 45 rows', '8: the preview is back, ready to fix and import again');

// undo with a replaced weigh-in and existing data untouched
await page.evaluate(() => {
  localStorage.setItem('ft.v1.weight', JSON.stringify([{ id: 'p', date: '2026-02-03', kg: 71 }]));
  localStorage.setItem('ft.v1.sets', JSON.stringify([{ id: 'keep', date: '2026-01-01', exercise: 'row', set_no: 1, weight_kg: 20, reps: 10, warmup: false, effort: '', note: '' }]));
});
await page.click('button:text-is("‹ Back")'); await page.click('button:text-is("Paste notes")');
page.once('dialog', (d) => d.accept());
await page.click('.seg button:text-is("Weight")');
await previewText('3/2 70.4\n4 Feb 70.9');
await row(1).locator('input[type=checkbox]').check(); // tick the clash = replace 71 with 70.4
await page.click('.imp-footer button');
let w = (await ls('weight')).map((x) => `${x.date}:${x.kg}`).sort().join(' ');
ok(w === '2026-02-03:70.4 2026-02-04:70.9', `8: clash replaced and new weigh-in added -> ${w}`);
await page.click('#toast .undo');
w = (await ls('weight')).map((x) => `${x.date}:${x.kg}`).sort().join(' ');
ok(w === '2026-02-03:71', `8: Undo restored the replaced 71 kg and removed the new one -> ${w}`);
ok((await ls('sets')).length === 1 && (await ls('sets'))[0].id === 'keep', '8: data that was already there is untouched');

ok(errors.length === 0, `no page errors ${errors.join('; ')}`);
await browser.close();
await server.close();
done();
