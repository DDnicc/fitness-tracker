// Workouts Log | History switch: day cards, one line per exercise, tap a day to open it in Log. Chromium.
import { startServer, launchBrowser, outDir, checker } from "../helpers.mjs";
const out = outDir("workout-history");
const server = await startServer();
const browser = await launchBrowser();
const { ok, done } = checker();

const set = (date, exercise, set_no, weight_kg, reps, warmup = false, effort = '') =>
  ({ id: `${date}-${exercise}-${set_no}`, date, exercise, set_no, weight_kg, reps, warmup, effort, note: '' });
const sets = [
  set('2026-12-18', 'assisted pull up', 1, 47.5, 10, true),
  set('2026-12-18', 'assisted pull up', 2, 42.5, 8, false, 'OK'),
  set('2026-12-18', 'assisted pull up', 3, 42.2, 8, false, 'Difficult'),
  set('2026-12-18', 'assisted pull up', 4, 45, 8, false, 'Good'),
  set('2026-12-18', 'assisted pull up', 5, 45, 8, false, 'Good'),
  set('2026-12-18', 'chest press number 2', 1, 15, 10, true, 'Good'),
  set('2026-12-18', 'chest press number 2', 2, 17.5, 7, false, 'Difficult'),
  set('2026-12-18', 'chest press number 2', 3, 15, 10, false, 'Good'),
  set('2026-11-20', 'chest press number 2', 1, 12.5, 10, true),
  set('2026-11-20', 'chest press number 2', 2, 17.5, 10, false, 'Difficult'),
];

for (const scheme of ['light', 'dark']) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: scheme });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(server.url);
  await page.evaluate(() => localStorage.clear());
  await page.reload();

  // Empty state first.
  await page.click('#tab-workouts');
  await page.click('#panel-workouts .view-switch button:nth-child(2)');
  ok((await page.textContent('#panel-workouts')).includes('No workouts yet'), `${scheme}: empty history message`);

  await page.evaluate((s) => localStorage.setItem('ft.v1.sets', JSON.stringify(s)), sets);
  await page.reload();
  await page.click('#tab-workouts');
  await page.click('#panel-workouts .view-switch button:nth-child(2)');
  const cards = await page.$$eval('#panel-workouts .card.day', (cs) => cs.map((c) => c.innerText));
  ok(cards.length === 2, `${scheme}: 2 day cards -> ${cards.length}`);
  ok(cards[0].includes('18 Dec') && cards[1].includes('20 Nov'), `${scheme}: newest day first`);
  ok(cards[0].includes('2 exercises · 8 sets'), `${scheme}: day summary`);
  ok(cards[0].includes('W 47.5×10 · 42.5×8 · 42.2×8 · 45×8 ×2'), `${scheme}: pull up line with repeats collapsed`);
  ok(cards[0].includes('W 15×10 · 17.5×7 · 15×10'), `${scheme}: chest press line`);
  ok(cards[1].includes('1 exercise · 2 sets'), `${scheme}: singular "exercise"`);
  const widest = await page.$$eval('#panel-workouts .card.day', (cs) => Math.max(...cs.map((c) => c.scrollWidth - c.clientWidth)));
  ok(widest <= 0, `${scheme}: no horizontal overflow in day cards`);
  await page.screenshot({ path: `${out}/history-${scheme}.png`, fullPage: true });

  // Tap a day: back to Log on that date, with that day's sets listed.
  await page.click('#panel-workouts .card.day >> nth=1');
  ok(await page.isVisible('#panel-workouts .view-switch button.on:text("Log")'), `${scheme}: tapping a day switches to Log`);
  const logText = await page.textContent('#panel-workouts');
  ok(logText.includes('12.5 kg × 10') && !logText.includes('47.5 kg × 10'), `${scheme}: Log shows 20 Nov sets only`);
  ok(errors.length === 0, `${scheme}: no page errors ${errors.join('; ')}`);
  await ctx.close();
}

await browser.close();
await server.close();
done();
