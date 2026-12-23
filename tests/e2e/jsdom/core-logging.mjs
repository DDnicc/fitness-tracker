// Core logging on all four tabs (Stage 1), in jsdom. Not a substitute for a real iPhone.
import { jsdomPage, appModuleUrl, checker, ROOT } from '../helpers.mjs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const w = await jsdomPage();
const { ok, done } = checker();
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const btn = (text, root = document) => $$('button', root).find((b) => b.textContent.trim() === text);
const fire = (el, type) => el.dispatchEvent(new w.Event(type, { bubbles: true }));
const type = (el, v) => { el.value = v; fire(el, 'input'); fire(el, 'change'); };
const store = (k) => JSON.parse(localStorage.getItem('ft.v1.' + k) || '[]');

await import(appModuleUrl());

// ---------- Diet ----------
$('#tab-diet').click();
const diet = $('#panel-diet');
type($('input[aria-label=Description]', diet), 'hot white coffee');
btn('Add meal', diet).click();
ok(store('diet').length === 1 && store('diet')[0].description === 'hot white coffee', 'diet: add meal');
ok(store('diet')[0].kcal === null, 'diet: kcal optional (null)');
$$('.chip', diet).find((c) => c.textContent === 'hot white coffee').click();
ok(store('diet').length === 2, 'diet: recent chip re-adds in one tap');
btn('Undo', document).click();
ok(store('diet').length === 1, 'diet: undo chip add');
$$('.item', diet)[0].click();
ok(!!btn('Save changes', diet), 'diet: tap entry opens edit');
btn('Delete', diet).click();
ok(store('diet').length === 0, 'diet: delete');

// ---------- Weight ----------
$('#tab-weight').click();
const wt = $('#panel-weight');
type($('input[aria-label="Weight in kg"]', wt), '71.24');
btn('Save', wt).click();
ok(store('weight').length === 1 && store('weight')[0].kg === 71.2, 'weight: saved to 1 decimal');
type($('input[aria-label="Weight in kg"]', wt), '70.8');
btn('Update', wt).click();
ok(store('weight').length === 1 && store('weight')[0].kg === 70.8, 'weight: one per day, replaced');

// ---------- Workouts ----------
$('#tab-workouts').click();
const wo = $('#panel-workouts');
const ex = $('input[aria-label=Exercise]', wo);
type(ex, 'assisted pull up');
type($('input[aria-label="Weight in kg"]', wo), '47.5');
type($('input[aria-label=Reps]', wo), '10');
btn('Warm-up', wo).click();
btn('Log set', wo).click();
let sets = store('sets');
ok(sets.length === 1 && sets[0].set_no === 1 && sets[0].warmup === true && sets[0].weight_kg === 47.5, 'workout: log warm-up set');
ok(!$('#timer').hidden, 'timer: auto-starts after logging');
ok($('input[aria-label=Reps]', wo).value === '10', 'workout: weight/reps kept for next set');
btn('Same again', wo).click();
sets = store('sets');
ok(sets.length === 2 && sets[1].set_no === 2, 'workout: Same again adds set 2');

// edit a set and rename its exercise (regression check)
$$('.item', wo)[1].click();
ok(!!btn('Save changes', wo), 'workout: tap set opens edit');
type(ex, 'assisted pull up wide');
ok(!!btn('Save changes', wo), 'workout: still in edit mode after renaming exercise');
btn('Save changes', wo).click();
sets = store('sets');
ok(sets.some((s) => s.exercise === 'assisted pull up wide' && s.set_no === 1)
   && sets.some((s) => s.exercise === 'assisted pull up' && s.set_no === 1), 'workout: renamed set moved to its own group, both renumbered');

// delete + undo renumbering
btn('Same again', wo)?.click();
type(ex, 'assisted pull up'); fire(ex, 'change');
btn('Same again', wo).click();
sets = store('sets').filter((s) => s.exercise === 'assisted pull up').map((s) => s.set_no).sort();
ok(sets.join() === '1,2', 'workout: two sets numbered 1,2 -> ' + sets.join());
$$('.item', wo)[0].click();
btn('Delete', wo).click();
sets = store('sets').filter((s) => s.exercise === 'assisted pull up').map((s) => s.set_no).sort();
ok(sets.join() === '1', 'workout: delete renumbers -> ' + sets.join());
btn('Undo', document).click();
sets = store('sets').filter((s) => s.exercise === 'assisted pull up').map((s) => s.set_no).sort();
ok(sets.join() === '1,2', 'workout: undo restores numbering -> ' + sets.join());

// last-session pre-fill on a later date
const dateInput = $('input[type=date]', wo);
const { todayISO, addDays } = await import(pathToFileURL(path.join(ROOT, 'js/util.js')).href);
dateInput.value = addDays(todayISO(), 1); fire(dateInput, 'change'); // any day after the sets just logged
type(ex, 'assisted pull up'); fire(ex, 'change');
ok(/Last session/.test($('.last', wo).textContent), 'workout: last session shown on a later date');
ok($('input[aria-label="Weight in kg"]', wo).value === '47.5', 'workout: pre-filled from last session');

// ---------- Data tab ----------
$('#tab-data').click();
ok(/\d+ meals/.test($('#panel-data').textContent), 'data: counts shown');

done();
