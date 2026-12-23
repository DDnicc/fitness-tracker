// Unit tests for CSV export, JSON backup and merge planning.
// Run from the project folder:  node --test tests/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toCSV, buildBackup, parseBackup, planMerge } from '../js/backup.js';
import { renumberSets } from '../js/records.js';

const BOM = '\uFEFF';
const lines = (csv) => csv.replace(BOM, '').trimEnd().split('\r\n');

const meal = (o) => ({ id: o.id || 'm' + Math.random(), date: '2026-12-18', meal: 'Breakfast', description: 'eggs 2',
  kcal: null, protein_g: null, carbs_g: null, fat_g: null, note: '', ...o });
const set = (o) => ({ id: o.id || 's' + Math.random(), date: '2026-12-18', exercise: 'assisted pull up', set_no: 1,
  weight_kg: 47.5, reps: 10, warmup: false, effort: '', note: '', ...o });
const session = (o) => ({ id: o.id || 'sn' + Math.random(), date: '2026-12-18', note: '', ...o });

// ------------------------------------------------------------ CSV

test('diet CSV: BOM, header, CRLF, ISO dates, blanks for empty numbers', () => {
  const csv = toCSV('diet', [meal({ kcal: 320, protein_g: 18.5 })]);
  assert.ok(csv.startsWith(BOM), 'starts with UTF-8 BOM for Excel');
  assert.ok(csv.includes('\r\n'), 'CRLF line endings');
  assert.deepEqual(lines(csv), [
    'date,meal,description,kcal,protein_g,carbs_g,fat_g,note',
    '2026-12-18,Breakfast,eggs 2,320,18.5,,,',
  ]);
});

test('CSV quoting: commas, quotes and line breaks stay in one cell', () => {
  const csv = toCSV('diet', [meal({ description: 'toast, butter', note: 'said "great"\nnext line' })]);
  assert.equal(lines(csv.replace('\nnext', '\\nnext'))[1], '2026-12-18,Breakfast,"toast, butter",,,,,"said ""great""\\nnext line"');
});

test('CSV formula guard: text starting with = + - @ is kept as text', () => {
  const csv = toCSV('diet', [meal({ description: '=SUM(A1)', note: '- felt tired' })]);
  assert.equal(lines(csv)[1], "2026-12-18,Breakfast,'=SUM(A1),,,,,'- felt tired");
});

test('weight CSV: weight_kg column, oldest first', () => {
  const csv = toCSV('weight', [{ id: 'b', date: '2026-12-19', kg: 70.8 }, { id: 'a', date: '2026-12-01', kg: 72 }]);
  assert.deepEqual(lines(csv), ['date,weight_kg', '2026-12-01,72', '2026-12-19,70.8']);
});

test('workout sessions CSV: date, note', () => {
  const csv = toCSV('sessions', [session({ date: '2026-12-19', note: '' }), session({ date: '2026-12-18', note: 'leg day' })]);
  assert.deepEqual(lines(csv), ['date,note', '2026-12-18,leg day', '2026-12-19,']);
});

test('workouts CSV: one row per set, TRUE/FALSE warm-up, sessions in order done, sets numbered', () => {
  const rows = [
    set({ date: '2026-12-18', exercise: 'chest press', set_no: 2, weight_kg: 17.5, reps: 7, effort: 'Difficult' }),
    set({ date: '2026-12-18', exercise: 'chest press', set_no: 1, weight_kg: 15, reps: 10, warmup: true }),
    set({ date: '2026-12-18', exercise: 'assisted pull up', set_no: 1 }),
    set({ date: '2026-11-20', exercise: 'leg press', set_no: 1, weight_kg: 20, reps: 10, note: 'each side' }),
  ];
  assert.deepEqual(lines(toCSV('sets', rows)), [
    'date,exercise,set_no,weight_kg,reps,warmup,effort,note',
    '2026-11-20,leg press,1,20,10,FALSE,,each side',
    '2026-12-18,chest press,1,15,10,TRUE,,',
    '2026-12-18,chest press,2,17.5,7,FALSE,Difficult,',
    '2026-12-18,assisted pull up,1,47.5,10,FALSE,,',
  ]);
});

// ------------------------------------------------------------ Backup round trip and validation

const sample = () => ({
  diet: [meal({ id: 'm1' })],
  weight: [{ id: 'w1', date: '2026-12-18', kg: 70.8 }],
  sets: [set({ id: 's1' }), set({ id: 's2', set_no: 2, weight_kg: 42.5, reps: 8 })],
  sessions: [session({ id: 'sn1' })],
});

test('backup round trip keeps every record and setting', () => {
  const data = sample();
  const parsed = parseBackup(buildBackup(data, { timerAuto: false, restSeconds: 120 }, new Date('2026-12-21T09:00:00Z')));
  assert.equal(parsed.error, undefined);
  assert.deepEqual(parsed.backup.data, data);
  assert.deepEqual(parsed.backup.settings, { timerAuto: false, restSeconds: 120 });
  assert.equal(parsed.backup.exportedAt, '2026-12-21T09:00:00.000Z');
  assert.deepEqual(parsed.invalid, { diet: 0, weight: 0, sets: 0, sessions: 0 });
});

test('parseBackup rejects non-JSON, other apps and newer versions with a message', () => {
  assert.match(parseBackup('not json').error, /valid backup/);
  assert.match(parseBackup('{"app":"other","data":{}}').error, /isn’t a Fitness Tracker backup/);
  assert.match(parseBackup('{"app":"fitness-tracker","version":99,"data":{}}').error, /newer version/);
  assert.match(parseBackup('{"app":"fitness-tracker","data":{}}').error, /isn’t a Fitness Tracker backup/,
    'missing version is "not a backup", not "newer version"');
});

test('parseBackup counts damaged rows instead of silently dropping them', () => {
  const text = JSON.stringify({ app: 'fitness-tracker', version: 1, data: {
    diet: [meal({ id: 'ok' }), { date: 'yesterday', description: 'x' }],
    weight: [{ date: '2026-12-18', kg: -1 }],
    sets: [set({ id: 'ok' }), set({ id: 'bad', reps: 'ten' })],
  } });
  const { backup, invalid } = parseBackup(text);
  assert.deepEqual(invalid, { diet: 1, weight: 1, sets: 1, sessions: 0 });
  assert.equal(backup.data.diet.length, 1);
  assert.equal(backup.data.sets.length, 1);
});

// ------------------------------------------------------------ Merge

const empty = () => ({ diet: [], weight: [], sets: [], sessions: [] });

test('merging the same backup twice adds nothing', () => {
  const data = sample();
  const plan = planMerge(data, sample());
  assert.deepEqual(plan.add, { diet: [], weight: [], sets: [], sessions: [] });
  assert.deepEqual(plan.dupes, { diet: 1, weight: 1, sets: 2, sessions: 1 });
});

test('merge adds only rows missing from the phone', () => {
  const phone = sample();
  phone.sets.pop(); // phone lost set 2
  const plan = planMerge(phone, sample());
  assert.equal(plan.add.sets.length, 1);
  assert.equal(plan.add.sets[0].set_no, 2);
});

test('merge: one weigh-in per day, the phone’s value wins', () => {
  const phone = { ...empty(), weight: [{ id: 'p', date: '2026-12-18', kg: 71 }] };
  const backup = { ...empty(), weight: [{ id: 'b', date: '2026-12-18', kg: 70.8 }, { id: 'c', date: '2026-12-17', kg: 71.2 }] };
  const plan = planMerge(phone, backup);
  assert.deepEqual(plan.add.weight.map((r) => r.date), ['2026-12-17']);
  assert.deepEqual(plan.weightClashes.map((r) => r.kg), [70.8]);
});

test('merge: one session per day, the phone’s value wins (like weight)', () => {
  const phone = { ...empty(), sessions: [session({ id: 'p', date: '2026-12-18', note: 'leg day' })] };
  const backup = { ...empty(), sessions: [session({ id: 'b', date: '2026-12-18', note: 'different note' }), session({ id: 'c', date: '2026-12-17' })] };
  const plan = planMerge(phone, backup);
  assert.deepEqual(plan.add.sessions.map((r) => r.date), ['2026-12-17']);
});

test('merge: an id clash with a different row gets a fresh id', () => {
  const phone = { ...empty(), diet: [meal({ id: 'same', description: 'eggs' })] };
  const backup = { ...empty(), diet: [meal({ id: 'same', description: 'coffee' })] };
  const plan = planMerge(phone, backup);
  assert.equal(plan.add.diet.length, 1);
  assert.equal(plan.add.diet[0].id, undefined, 'id removed so storage assigns a new one');
});

test('merge: repeated entries in a backup (two identical coffees) are all restored onto an empty phone', () => {
  const backup = { ...empty(), diet: [meal({ id: 'a' }), meal({ id: 'b' })] };
  const plan = planMerge(empty(), backup);
  assert.equal(plan.add.diet.length, 2);
  assert.equal(plan.dupes.diet, 0);
});

test('merge: matching is one-for-one (phone has 1 coffee, backup has 2 -> adds 1)', () => {
  const phone = { ...empty(), diet: [meal({ id: 'p' })] };
  const backup = { ...empty(), diet: [meal({ id: 'a' }), meal({ id: 'b' })] };
  const plan = planMerge(phone, backup);
  assert.equal(plan.add.diet.length, 1);
  assert.equal(plan.dupes.diet, 1);
});

test('merge: after merging the two coffees, merging again adds nothing', () => {
  const backup = { ...empty(), diet: [meal({ id: 'a' }), meal({ id: 'b' })] };
  const plan = planMerge({ ...empty(), diet: [meal({ id: 'a' }), meal({ id: 'b' })] }, backup);
  assert.equal(plan.add.diet.length, 0);
  assert.equal(plan.dupes.diet, 2);
});

test('renumberSets closes gaps and clashes per date + exercise', () => {
  const all = [set({ set_no: 1 }), set({ set_no: 3 }), set({ set_no: 3, reps: 6 }), set({ exercise: 'Leg  Press', set_no: 5 })];
  renumberSets(all);
  assert.deepEqual(all.map((r) => r.set_no), [1, 2, 3, 1]);
});
