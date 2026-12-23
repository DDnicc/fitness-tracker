// Layout at iPhone sizes with simulated safe areas: input font size, button rows, timer vs Log set. Chromium.
import { startServer, launchBrowser, outDir, checker } from "../helpers.mjs";
const out = outDir("layout");
const server = await startServer();
const browser = await launchBrowser();
const { ok, done } = checker();

// env(safe-area-inset-*) is 0 in desktop Chromium, so emulate the real insets.
const devices = [
  { name: 'iPhone 13 (390×844, insets 47/34)', w: 390, h: 844, top: 47, bottom: 34, file: 's1-fixed-iphone13.png', mustFit: true },
  { name: 'iPhone SE (375×667, insets 20/0)', w: 375, h: 667, top: 20, bottom: 0, file: 's1-fixed-iphoneSE.png', mustFit: false },
];

for (const d of devices) {
  const ctx = await browser.newContext({ viewport: { width: d.w, height: d.h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: 'dark' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(server.url);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.addStyleTag({ content: `
    body{padding-top:${d.top}px!important}
    .tabbar{padding-bottom:${d.bottom}px!important}
    .timer{bottom:calc(var(--tabbar) + ${d.bottom}px + 8px)!important}
    main{padding-bottom:calc(var(--tabbar) + ${d.bottom}px + 96px)!important}` });

  console.log(`\n== ${d.name} ==`);
  // Double-tap zoom off (iOS zoomed on quick taps of ‹ Previous day); pinch zoom is untouched.
  ok(await page.evaluate(() => getComputedStyle(document.documentElement).touchAction) === 'manipulation', 'no double-tap zoom (touch-action: manipulation)');
  // #2 font size of diet number boxes
  await page.click('#tab-diet');
  const fonts = await page.$$eval('#panel-diet .field input', (es) => es.map((e) => getComputedStyle(e).fontSize));
  ok(fonts.every((f) => parseFloat(f) >= 16), `#2 diet number boxes ≥16px -> ${[...new Set(fonts)].join(',')}`);
  // #4 no segmented row overflows its card
  const overflow = await page.$$eval('.seg', (segs) => segs.filter((s) => s.offsetParent).map((s) => {
    const card = s.closest('.card').getBoundingClientRect();
    return [...s.children].some((b) => b.getBoundingClientRect().right > card.right - 1);
  }));
  ok(!overflow.some(Boolean), '#4 meal buttons fit inside the card');
  await page.click('#panel-diet .seg button:nth-child(1)'); // select Breakfast (bold) state
  const overflowSel = await page.$eval('#panel-diet .seg', (s) => {
    const card = s.closest('.card').getBoundingClientRect();
    return [...s.children].some((b) => b.getBoundingClientRect().right > card.right - 1);
  });
  // (tapping toggles it off if already on; either way check both states)
  ok(!overflowSel, '#4 meal buttons fit after toggling selection');

  // #3 timer vs Log set
  await page.click('#tab-workouts');
  await page.fill('input[aria-label=Exercise]', 'assisted pull up');
  await page.press('input[aria-label=Exercise]', 'Tab');
  await page.fill('#panel-workouts input[aria-label="Weight in kg"]', '47.5');
  await page.fill('#panel-workouts input[aria-label=Reps]', '10');
  await page.click('text=Log set');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(200);
  const rect = (sel) => page.$eval(sel, (e) => { const b = e.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), h: Math.round(b.height) }; });
  const timer = await rect('#timer');
  const logBtn = await page.$$eval('#panel-workouts button', (bs) => { const b = bs.find((x) => x.textContent === 'Log set').getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom) }; });
  const effortsOneRow = await page.$$eval('#panel-workouts .seg button', (bs) => new Set(bs.map((b) => Math.round(b.getBoundingClientRect().top))).size === 1);
  console.log(`   timer height ${timer.h}px, timer top ${timer.top}, Log set bottom ${logBtn.bottom} (clearance ${timer.top - logBtn.bottom}px)`);
  ok(timer.h <= 72, `#3 timer is a single row (${timer.h}px)`);
  if (d.mustFit) ok(logBtn.bottom <= timer.top, '#3 Log set is visible above the timer without scrolling');
  else console.log(`   INFO small phone: Log set ${logBtn.bottom <= timer.top ? 'visible' : 'needs one scroll'} above timer`);
  // Can it always be scrolled clear of the timer?
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const logAfter = await page.$$eval('#panel-workouts button', (bs) => Math.round(bs.find((x) => x.textContent === 'Log set').getBoundingClientRect().bottom));
  ok(logAfter <= timer.top || logBtn.bottom <= timer.top, '#3 Log set can always be scrolled clear of the timer');
  console.log(`   effort buttons on one row: ${effortsOneRow}`);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${out}/${d.file}` });
  ok(errors.length === 0, `no page errors ${errors.join('; ')}`);
  await ctx.close();
}
await browser.close();
await server.close();
done();
