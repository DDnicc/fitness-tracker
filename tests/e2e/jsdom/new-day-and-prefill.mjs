// Dates move to the new day on resume, and set N pre-fills from last session's set N. jsdom.
import { jsdomPage, appModuleUrl, checker } from '../helpers.mjs';

const w = await jsdomPage({ pretendToBeVisual: true });

// Controllable clock: shift "now" forward to simulate reopening the app tomorrow.
const RealDate = Date;
let offsetMs = 0;
class FakeDate extends RealDate {
  constructor(...a) { if (a.length === 0) super(RealDate.now() + offsetMs); else super(...a); }
  static now() { return RealDate.now() + offsetMs; }
}
globalThis.Date = FakeDate;

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const shift = (n) => { const d = new FakeDate(); d.setDate(d.getDate() + n); return iso(d); };
const T = shift(0);

// Seed a previous session 3 days ago: warm-up + two working sets.
localStorage.setItem('ft.v1.sets', JSON.stringify([
  { id: 'a', date: shift(-3), exercise: 'assisted pull up', set_no: 1, weight_kg: 47.5, reps: 10, warmup: true, effort: '', note: '' },
  { id: 'b', date: shift(-3), exercise: 'assisted pull up', set_no: 2, weight_kg: 42.5, reps: 8, warmup: false, effort: '', note: '' },
  { id: 'c', date: shift(-3), exercise: 'assisted pull up', set_no: 3, weight_kg: 45, reps: 8, warmup: false, effort: '', note: '' },
]));

const { ok, done } = checker();
const $ = (s, r = document) => r.querySelector(s);
const btn = (t, r = document) => [...r.querySelectorAll('button')].find((b) => b.textContent.trim() === t);
const fire = (el, t) => el.dispatchEvent(new w.Event(t, { bubbles: true }));
const type = (el, v) => { el.value = v; fire(el, 'input'); fire(el, 'change'); };

await import(appModuleUrl());

// ---------- #5 pre-fill set N from last session's set N ----------
$('#tab-workouts').click();
const wo = $('#panel-workouts');
const kg = () => $('input[aria-label="Weight in kg"]', wo).value;
const reps = () => $('input[aria-label=Reps]', wo).value;
const warm = () => btn('Warm-up', wo).classList.contains('on');
type($('input[aria-label=Exercise]', wo), 'assisted pull up');
ok(kg() === '47.5' && reps() === '10' && warm(), `set 1 pre-fills last session's warm-up (47.5×10, warm-up on) -> ${kg()}×${reps()} warm=${warm()}`);
btn('Log set', wo).click();
ok(kg() === '42.5' && reps() === '8' && !warm(), `set 2 pre-fills last session's set 2 (42.5×8) -> ${kg()}×${reps()} warm=${warm()}`);
btn('Log set', wo).click();
ok(kg() === '45' && reps() === '8', `set 3 pre-fills last session's set 3 (45×8) -> ${kg()}×${reps()}`);
btn('Log set', wo).click();
ok(kg() === '45' && reps() === '8' && !warm(), `set 4 (past last session) repeats today's latest -> ${kg()}×${reps()}`);
btn('Same again', wo).click();
ok(JSON.parse(localStorage.getItem('ft.v1.sets')).filter((s) => s.date === T).length === 4, 'Same again logged set 4');

// ---------- #1 new day ----------
$('#tab-weight').click();
const wtDate = $('#panel-weight input[type=date]');
type(wtDate, shift(-5)); // deliberately backdated
ok($('#panel-weight input[type=date]').value === shift(-5), 'weight tab backdated');

offsetMs = 24 * 3600 * 1000; // it's now tomorrow
document.dispatchEvent(new w.Event('visibilitychange'));
const T1 = shift(0);
ok(T1 !== T, `clock moved to ${T1}`);
ok($('#panel-workouts input[type=date]').value === T1, `workouts date moved to new today -> ${$('#panel-workouts input[type=date]').value}`);
ok($('#panel-diet input[type=date]').value === T1, `diet date moved to new today -> ${$('#panel-diet input[type=date]').value}`);
ok($('#panel-weight input[type=date]').value === shift(-6), `weight backdated date kept -> ${$('#panel-weight input[type=date]').value}`);

// Logging on the new day goes to the new date
$('#tab-workouts').click();
btn('Log set', wo).click();
const newDaySets = JSON.parse(localStorage.getItem('ft.v1.sets')).filter((s) => s.date === T1);
ok(newDaySets.length === 1, 'set logged after resume is saved to the new day');

done();
