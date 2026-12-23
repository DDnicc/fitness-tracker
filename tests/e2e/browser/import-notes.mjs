// Apple Notes import from paste to saved records, at iPhone size. Chromium.
import { startServer, launchBrowser, outDir, fixture, checker } from "../helpers.mjs";
const out = outDir("import-notes");
const sample = fixture("apple-notes-sample.txt");

const { ok, done } = checker();
const server = await startServer();
const browser = await launchBrowser();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: 'dark' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const ls = (k) => page.evaluate((k) => JSON.parse(localStorage.getItem('ft.v1.' + k) || '[]'), k);
const text = (sel) => page.textContent(sel);
const row = (n) => page.locator('.imp-row', { hasText: `Line ${n}:` });

await page.goto(server.url);
await page.evaluate(() => localStorage.clear());
await page.reload();

// ---------- open import, paste sample, preview ----------
await page.click('#tab-data');
await page.click('button:text-is("Paste notes")');
ok(await page.isVisible('text=Import from Apple Notes'), 'import screen opens from the Data tab');
await page.fill('textarea.paste', sample);
await page.click('button:text-is("Preview")');
await page.waitForSelector('.imp-preview');
const sum = await text('.imp-preview');
ok(/45 rows from 46 lines: 41 ready, 4 check\./.test(sum), 'summary: 45 rows from 46 lines, 41 ready, 4 check');
ok(/9 lines were used as dates or exercise names/.test(sum), 'summary: 9 date / exercise-name lines');
ok(await text('.imp-footer button') === 'Import 45 rows', 'import button counts ticked rows (45)');
ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390), 'no sideways scrolling on the preview');
await page.screenshot({ path: `${out}/preview-top.png` });
await row(17).scrollIntoViewIfNeeded();
await page.screenshot({ path: `${out}/preview-check-row.png` });

// ---------- fix the "eggs 2 felt tired" row: set meal to Breakfast, move comment to note ----------
ok(/Check this is food/.test(await row(17).textContent()), 'line 17 (eggs) flagged: check this is food');
await row(17).locator('button:text-is("Edit")').click();
const ed = page.locator('.imp-edit');
await ed.locator('select').nth(1).selectOption('Breakfast');
await ed.locator('label:has-text("Description") input').fill('eggs 2');
await ed.locator('label:has-text("Note") input').fill('felt tired');
await page.screenshot({ path: `${out}/editing-row.png` });
await ed.locator('button:text-is("Done")').click();
ok((await row(17).locator('.badge').textContent()) === 'Ready', 'after edit, line 17 is Ready');

// ---------- untick one of the 3 "right arm row" sets ----------
await row(56).first().locator('input[type=checkbox]').uncheck();
ok(await text('.imp-footer button') === 'Import 44 rows', 'unticking a row updates the count (44)');

// ---------- import ----------
await page.click('.imp-footer button');
const diet = await ls('diet'); const sets = await ls('sets');
ok(diet.length === 4 && sets.length === 40, `imported 4 meals and 40 sets -> ${diet.length} / ${sets.length}`);
ok(/Imported 4 meals, 40 sets/.test(await text('#toast')), 'toast confirms counts');
const eggs = diet.find((d) => d.description === 'eggs 2');
ok(eggs && eggs.meal === 'Breakfast' && eggs.note === 'felt tired', 'edited meal saved with meal time and note');
const ex = sets.filter((s) => s.date === '2026-12-18' && s.exercise === 'assisted pull up').map((s) => `${s.set_no}:${s.weight_kg}x${s.reps}`).join(' ');
ok(ex === '1:47.5x10 2:42.5x8 3:42.2x8 4:45x8 5:45x8', `18 Dec pull-ups stored in order -> ${ex}`);

// ---------- re-import the same text: duplicates ----------
await page.fill('textarea.paste', sample);
await page.click('button:text-is("Preview")');
await page.waitForSelector('.imp-preview');
const sum2 = await text('.imp-preview');
ok(/43 already imported/.test(sum2), `re-import: 43 already imported -> ${sum2.match(/rows from .*?\./)?.[0]}`);
ok(/2 check/.test(sum2), 're-import: the edited eggs line and the unticked set are offered again (2 check), not hidden');
await page.screenshot({ path: `${out}/reimport.png` });

// ---------- weight mode, lb, unparsed line fixed by editing ----------
await page.click('button:text-is("Clear")');
await page.click('.seg button:text-is("Weight")');
await page.fill('textarea.paste', '3/2 70.4\n4 Feb 155 lb\nfelt great');
await page.click('button:text-is("Preview")');
await page.waitForSelector('.imp-preview');
ok(/70.3 kg \(from 155 lb\)/.test(await text('.imp-preview')), 'lb converted and shown: 70.3 kg (from 155 lb)');
ok((await row(3).locator('.badge').textContent()) === 'Not understood' && await row(3).locator('input[type=checkbox]').isDisabled(), 'unparsed line flagged and cannot be ticked');
await row(3).locator('button:text-is("Edit")').click();
await page.locator('.imp-edit label:has-text("This line is a") select').selectOption('weight');
await page.locator('.imp-edit input[type=date]').fill('2026-02-05');
await page.locator('.imp-edit label:has-text("Weight (kg)") input').fill('70.1');
await page.locator('.imp-edit button:text-is("Done")').click();
ok((await row(3).locator('.badge').textContent()) === 'Ready', 'unparsed line fixed by choosing Weight + date + value');
await page.click('.imp-footer button');
const w = (await ls('weight')).map((x) => `${x.date}:${x.kg}`).sort().join(' ');
ok(w === '2026-02-03:70.4 2026-02-04:70.3 2026-02-05:70.1', `weights imported -> ${w}`);

// ---------- workouts mode: set with no exercise/date needs fixing ----------
await page.click('.seg button:text-is("Workouts")');
await page.fill('textarea.paste', '17.5*10 1 set');
await page.click('button:text-is("Preview")');
await page.waitForSelector('.imp-preview');
ok((await row(1).locator('.badge').textContent()) === 'Needs fixing', 'set without exercise/date: needs fixing');
ok(/Add a date/.test(await row(1).textContent()) && /Add the exercise name/.test(await row(1).textContent()), 'says exactly what is missing');

// ---------- back to Data, then Workouts uses imported history ----------
await page.click('button:text-is("‹ Back")');
ok(await page.isVisible('button:text-is("Paste notes")'), 'Back returns to the Data tab');
await page.click('#tab-workouts');
await page.fill('input[aria-label=Exercise]', 'assisted pull up');
await page.press('input[aria-label=Exercise]', 'Tab');
ok(/Last session · Fri, 18 Dec 2026/.test(await text('#panel-workouts .last')), 'Workouts shows imported 18 Dec as last session');
ok(await page.inputValue('#panel-workouts input[aria-label="Weight in kg"]') === '47.5', 'pre-fill uses imported history (47.5)');

ok(errors.length === 0, `no page errors ${errors.join('; ')}`);
await browser.close();
await server.close();
done();
