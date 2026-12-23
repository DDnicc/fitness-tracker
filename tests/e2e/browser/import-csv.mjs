// Spreadsheet (CSV) import from the Data tab: pick a file, guessed type and columns,
// fix a column, preview, import, Undo, duplicates on a second import, Excel file message. Chromium.
import { startServer, launchBrowser, outDir, checker } from "../helpers.mjs";
const out = outDir("import-csv");
const { ok, done } = checker();
const server = await startServer();
const browser = await launchBrowser();
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const ls = (k) => page.evaluate((k) => JSON.parse(localStorage.getItem('ft.v1.' + k) || '[]'), k);
const pick = (name, text) => page.setInputFiles('.imp-head ~ .card input[type=file]', { name, mimeType: 'text/csv', buffer: Buffer.from(text) });
const footer = () => page.textContent('.imp-footer button');

const workouts = [
  'Date,Exercise Name,Weight (kg),Reps,Set Order,Notes,Gym',
  '18/12/2026,Assisted pull up,47.5,10,1,warm up,City',
  '18/12/2026,Assisted pull up,45,8,2,"slow, controlled",City',
  '18/12/2026,Leg press,sixty,10,1,,City',
].join('\r\n');

await page.goto(server.url);
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.click('#tab-data');
await page.click('button:text-is("Spreadsheet (CSV)")');
ok(await page.isVisible('text=Import a spreadsheet (CSV)'), 'CSV import screen opens from the Data tab');

await pick('strong-export.csv', workouts);
await page.waitForSelector('.imp-preview');
ok(await page.isVisible('.seg button.on:text-is("Workouts")'), 'type guessed: Workouts');
const chosen = await page.$$eval('.imp-cols select', (ss) => ss.map((s) => s.value));
ok(chosen.join() === 'date,exercise,weight_kg,reps,,note,', `columns guessed -> ${chosen.join()}`);
ok((await page.textContent('.imp-preview')).includes('3 rows: 2 ready, 1 needs fixing'), 'preview counts');
ok((await page.textContent('.imp-preview')).includes('Weight “sixty” isn’t a number'), 'bad number explained, not guessed');
await page.screenshot({ path: `${out}/csv-preview.png`, fullPage: true });

// Map the "Gym" column to Note instead: Notes becomes ignored (one column per field).
await page.selectOption('.imp-cols select >> nth=6', 'note');
const after = await page.$$eval('.imp-cols select', (ss) => ss.map((s) => s.value));
ok(after[5] === '' && after[6] === 'note', `remapping moves the field -> ${after.join()}`);
ok((await page.textContent('.imp-preview')).includes('City'), 'preview uses the new column');

ok(/Import 2 rows/.test(await footer()), `footer -> ${await footer()}`);
await page.click('.imp-footer button');
let sets = await ls('sets');
ok(sets.length === 2 && sets[0].date === '2026-12-18' && sets[0].note === 'City' && sets[1].set_no === 2, 'imported 2 sets with set numbers');
await page.click('#toast .undo');
ok((await ls('sets')).length === 0, 'Undo removes the import');
ok(await page.isVisible('.imp-preview'), 'Undo brings the preview back');
await page.click('.imp-footer button');

// Same file again: everything already imported.
await pick('strong-export.csv', workouts);
await page.waitForSelector('.imp-preview');
ok((await page.textContent('.imp-preview')).includes('2 already imported'), 'second import: duplicates found');
ok(/Nothing ticked|Import 0/.test(await footer()) || (await footer()) === 'Nothing ticked', 'second import: nothing ticked');

// Excel file: clear message, no preview.
await pick('book.xlsx', 'PK\u0003\u0004rest-of-zip');
ok((await page.textContent('.imp-head ~ .card')).includes('Save it as CSV first'), 'xlsx: told to export as CSV');
ok(!(await page.isVisible('.imp-preview')), 'xlsx: no preview');

// Weight CSV with lb, guessed as Weight.
await pick('weights.csv', 'Date,Body weight (lb)\n2026-12-01,157\n');
await page.waitForSelector('.imp-preview');
ok(await page.isVisible('.seg button.on:text-is("Weight")'), 'weight file guessed');
ok((await page.textContent('.imp-preview')).includes('71.2 kg (from 157 lb)'), 'lb converted');

// Back to notes: the notes screen still works.
await page.click('button:text-is("‹ Back")');
await page.click('button:text-is("Paste notes")');
ok(await page.isVisible('textarea.paste'), 'Paste notes opens the notes screen');

const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
ok(!overflow, 'no horizontal scroll');
ok(errors.length === 0, `no page errors ${errors.join('; ')}`);
await browser.close();
await server.close();
done();
