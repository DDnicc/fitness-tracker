// Recent-chip order, number validation, weight tile dates, friendly last-session date. jsdom.
import { jsdomPage, appModuleUrl, checker } from '../helpers.mjs';

const w = await jsdomPage({ pretendToBeVisual: true });

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const shift = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
const short = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' }); };

// #7 seed: today's coffee saved FIRST, then an old imported meal saved LAST
localStorage.setItem('ft.v1.diet', JSON.stringify([
  { id: 'd1', date: shift(0), meal: 'Breakfast', description: 'hot white coffee', kcal: null, protein_g: null, carbs_g: null, fat_g: null, note: '' },
  { id: 'd2', date: shift(-200), meal: 'Lunch', description: 'old imported lunch', kcal: null, protein_g: null, carbs_g: null, fat_g: null, note: '' },
]));
// #8 seed weights
localStorage.setItem('ft.v1.weight', JSON.stringify([
  { id: 'w1', date: shift(-10), kg: 72 }, { id: 'w2', date: shift(-7), kg: 71.5 }, { id: 'w3', date: shift(-2), kg: 71 },
]));
// #10 seed a previous workout
localStorage.setItem('ft.v1.sets', JSON.stringify([
  { id: 's1', date: shift(-3), exercise: 'seated row', set_no: 1, weight_kg: 20, reps: 12, warmup: false, effort: '', note: '' },
]));

const { ok, done } = checker();
const $ = (s, r = document) => r.querySelector(s);
const btn = (t, r = document) => [...r.querySelectorAll('button')].find((b) => b.textContent.trim() === t);
const fire = (el, t) => el.dispatchEvent(new w.Event(t, { bubbles: true }));
const type = (el, v) => { el.value = v; fire(el, 'input'); fire(el, 'change'); };
const diet = () => JSON.parse(localStorage.getItem('ft.v1.diet'));

await import(appModuleUrl());

// ---------- #7 ----------
$('#tab-diet').click();
const chips = [...document.querySelectorAll('#panel-diet .chip')].map((c) => c.textContent);
ok(chips[0] === 'hot white coffee', `#7 chips ordered by meal date (newest first) -> ${chips.join(' | ')}`);

// ---------- #9 ----------
const dp = $('#panel-diet');
type($('input[aria-label=Description]', dp), 'eggs 2');
type($('input[aria-label=kcal]', dp), '12abc');
btn('Add meal', dp).click();
ok(diet().length === 2, '#9 "12abc" in kcal is rejected, nothing saved');
ok($("#toast").textContent === "kcal must be a number (or leave it blank)", `#9 message shown -> "${$('#toast').textContent.replace('Undo', '')}"`);
type($('input[aria-label=kcal]', dp), '-5');
btn('Add meal', dp).click();
ok(diet().length === 2, '#9 negative kcal rejected');
type($('input[aria-label=kcal]', dp), '150,5');
btn('Add meal', dp).click();
ok(diet().length === 3 && diet()[2].kcal === 150.5, '#9 "150,5" accepted as 150.5');
type($('input[aria-label=Description]', dp), 'toast');
btn('Add meal', dp).click();
ok(diet().length === 4 && diet()[3].kcal === null, '#9 blank kcal still allowed (null)');

// ---------- #8 ----------
$('#tab-weight').click();
const tiles = [...document.querySelectorAll('#panel-weight .tile')].map((t) => t.textContent);
ok(tiles[0].includes('-1.0 kg') && tiles[0].includes(`${short(shift(-10))} → ${short(shift(-2))}`), `#8 7-day tile shows dates compared -> "${tiles[0]}"`);
ok(tiles[1].includes('—') && tiles[1].includes('Needs an earlier weigh-in'), `#8 30-day tile explains the dash -> "${tiles[1]}"`);

// ---------- #10 ----------
$('#tab-workouts').click();
type($('input[aria-label=Exercise]', $('#panel-workouts')), 'seated row');
const lastTxt = $('#panel-workouts .last').textContent;
ok(!/\d{4}-\d{2}-\d{2}/.test(lastTxt) && /Last session · \w{3}/.test(lastTxt), `#10 friendly last-session date -> "${lastTxt}"`);

done();
