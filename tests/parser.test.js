// Parser tests. The fixture is transcribed from real Apple Notes screenshots,
// with personal details (names, places, health notes) changed.
// Run from the project folder:  node --test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  parseNotes, parseDateAtStart, parseSetLine, parseWeightLine, parseMealLine,
  reconcile, rowStatus, isIncluded, toRecord,
} from '../js/import/parser.js';

const TODAY = '2026-12-21';
const EMPTY = { diet: [], weight: [], sets: [], sessions: [] };
const sample = fs.readFileSync(new URL('./fixtures/apple-notes-sample.txt', import.meta.url), 'utf8');
const parse = (text, opts = {}) => {
  const out = parseNotes(text, { year: 2026, today: TODAY, ...opts });
  reconcile(out.rows, opts.current || EMPTY);
  return out;
};
const setsOf = (rows, date, ex) => rows.filter((r) => r.type === 'sets' && r.rec.date === date && r.rec.exercise === ex)
  .map((r) => `${r.rec.set_no}:${r.rec.weight_kg}x${r.rec.reps}${r.rec.warmup ? 'W' : ''}${r.rec.effort ? ':' + r.rec.effort : ''}${r.rec.note ? ':' + r.rec.note : ''}`);

// ------------------------------------------------------------ the real sample

test('sample: every non-blank line is a row or a date/exercise line (nothing dropped)', () => {
  const { rows, stats } = parse(sample);
  const rowLines = new Set(rows.map((r) => r.line)).size;
  assert.equal(stats.lines, 46);
  assert.equal(rowLines + stats.context, stats.lines);
  assert.equal(rows.length, 45);
});

test('sample: 20 Nov chest press, with warm-up, effort and "2 good sets" expanded', () => {
  const { rows } = parse(sample);
  assert.deepEqual(setsOf(rows, '2026-11-20', 'chest press number 2'),
    ['1:12.5x10W', '2:17.5x10:Difficult', '3:15x10:Good', '4:15x10:Good', '5:15x10:Good']);
});

test('sample: "each side" and "no plates" go to the note, weight not doubled', () => {
  const { rows } = parse(sample);
  assert.deepEqual(setsOf(rows, '2026-11-20', 'hammer stretch leg press'),
    ['1:0x10W:no plates', '2:20x10:Good:each side', '3:30x10:Good:each side', '4:30x10:Good:each side', '5:20x12:each side']);
});

test('sample: 18 Dec pull ups keep "quick ones" as a note and 42.2 as written', () => {
  const { rows } = parse(sample);
  assert.deepEqual(setsOf(rows, '2026-12-18', 'assisted pull up'),
    ['1:47.5x10W', '2:42.5x8:OK:quick ones', '3:42.2x8:Difficult', '4:45x8:Good', '5:45x8:Good']);
});

test('sample: 24 May, "very difficult" and "set" with no number', () => {
  const { rows } = parse(sample);
  assert.deepEqual(setsOf(rows, '2026-05-24', 'assisted pull up'),
    ['1:55x10W', '2:50x10', '3:50x10:Very difficult', '4:52.5x10:Very difficult', '5:52.5x10:Very difficult']);
  assert.deepEqual(setsOf(rows, '2026-05-24', 'seated roll'),
    ['1:12.5x15W', '2:20x12', '3:20x15', '4:20x15', '5:27.5x6:Very difficult']);
});

test('sample: meals from date lines; stray line is a meal marked check', () => {
  const { rows } = parse(sample);
  const meals = rows.filter((r) => r.type === 'diet');
  assert.deepEqual(meals.map((r) => [r.rec.date, r.rec.meal, r.rec.description, rowStatus(r)]), [
    ['2026-11-20', 'Lunch', "full lunch at a friend's place", 'ok'],
    ['2026-12-18', 'Breakfast', 'morning 1 hot white coffee at home', 'ok'],
    ['2026-12-18', '', 'eggs 2 felt tired', 'check'],
    ['2026-05-24', 'Breakfast', 'full breakfast at the café', 'ok'],
  ]);
});

test('sample: "3*16 3sets" becomes 3 sets flagged for checking, never guessed', () => {
  const { rows } = parse(sample);
  const row = rows.filter((r) => r.rec && r.rec.exercise === 'right arm row');
  assert.equal(row.length, 3);
  assert.ok(row.every((r) => rowStatus(r) === 'check' && /Is 3 the weight/.test(r.reasons[0])));
  assert.ok(row.every(isIncluded), 'check rows are ticked by default');
});

// ------------------------------------------------------------ formats from the brief

test('dates: 3/2, 3 Feb, Mon 3 Feb 2026, Feb 3, ISO, ordinal', () => {
  const iso = (t) => parseDateAtStart(t, 2026, TODAY)?.iso;
  assert.equal(iso('3/2'), '2026-02-03');          // Australian D/M
  assert.equal(iso('3/2/25'), '2025-02-03');
  assert.equal(iso('3 Feb'), '2026-02-03');
  assert.equal(iso('Tue 3 Feb 2026'), '2026-02-03');
  assert.equal(iso('Feb 3'), '2026-02-03');
  assert.equal(iso('3rd February'), '2026-02-03');
  assert.equal(iso('2026-02-03'), '2026-02-03');
  assert.equal(iso('31/2'), undefined, 'impossible date rejected');
  assert.equal(iso('2 mars bars'), undefined, '"mars" is not March');
});

test('dates: a wrong weekday or a future date is flagged', () => {
  assert.match(parseDateAtStart('Mon 3 Feb 2026', 2026, TODAY).reasons[0], /doesn’t match .* Tuesday/);
  assert.match(parseDateAtStart('28 Dec', 2026, TODAY).reasons[0], /future/);
});

test('dates: "1/2 avocado" is a meal, not 1 February', () => {
  const { rows } = parse('5 Mar\n1/2 avocado on toast');
  assert.equal(rows[0].type, 'diet');
  assert.equal(rows[0].rec.date, '2026-03-05');
  assert.equal(rows[0].rec.description, '1/2 avocado on toast');
});

test('sets: "3x10 @ 60" is 3 sets of 10 at 60 kg', () => {
  const s = parseSetLine('3x10 @ 60');
  assert.equal(s.items.length, 3);
  assert.deepEqual(s.items[0], { weight_kg: 60, reps: 10, warmup: false, effort: '', note: '' });
});

test('sets: "60kg x 10, 10, 8" is three sets', () => {
  assert.deepEqual(parseSetLine('60kg x 10, 10, 8').items.map((i) => `${i.weight_kg}x${i.reps}`), ['60x10', '60x10', '60x8']);
});

test('sets: lb converted to kg, original kept in the note', () => {
  const s = parseSetLine('100 lb x 8');
  assert.equal(s.items[0].weight_kg, 45.4);
  assert.equal(s.items[0].note, 'from 100 lb');
});

test('sets: plain text is not a set', () => {
  assert.equal(parseSetLine('assisted pull up'), null);
  assert.equal(parseSetLine('eggs 2'), null);
});

test('weight: kg, lb, "weight" keyword; bare numbers only in Weight mode', () => {
  assert.equal(parseWeightLine('71.2kg').kg, 71.2);
  assert.deepEqual(parseWeightLine('155 lb'), { kg: 70.3, fromLb: 155, reasons: [] });
  assert.equal(parseWeightLine('weight 70.5').kg, 70.5);
  assert.equal(parseWeightLine('70.5'), null, 'mixed mode needs a unit or the word weight');
  assert.equal(parseWeightLine('70.5', { needUnitOrWord: false }).kg, 70.5);
  assert.equal(parseWeightLine('eggs 2'), null);
});

test('weight mode: dated lines, lb shown, clash with the phone flagged and unticked', () => {
  const current = { ...EMPTY, weight: [{ id: 'p', date: '2026-02-03', kg: 71 }] };
  const { rows } = parse('3/2 70.4\n4 Feb 155 lb\nfelt great', { mode: 'weight', current });
  assert.deepEqual(rows.map((r) => [r.type, r.rec && r.rec.kg, rowStatus(r)]), [
    ['weight', 70.4, 'clash'], ['weight', 70.3, 'ok'], [null, null, 'unparsed'],
  ]);
  assert.equal(rows[1].fromLb, 155);
  assert.equal(isIncluded(rows[0]), false);
});

test('meals: calories and macros pulled out of loose lines', () => {
  assert.deepEqual(parseMealLine('lunch chicken salad 450 kcal protein 35g'), {
    meal: 'Lunch', description: 'lunch chicken salad', kcal: 450, protein_g: 35, carbs_g: null, fat_g: null,
  });
  assert.equal(parseMealLine('dinner pasta 600cal, 20g fat').fat_g, 20);
});

test('mixed mode: weight line needs a unit; "eggs 2" stays a meal', () => {
  const { rows } = parse('18 Dec\nweight 70.8\neggs 2');
  assert.deepEqual(rows.map((r) => r.type), ['weight', 'diet']);
});

// ------------------------------------------------------------ problems and duplicates

test('a set with no exercise name or date needs fixing and is not ticked', () => {
  const { rows } = parse('17.5*10 1 set');
  assert.equal(rowStatus(rows[0]), 'fix');
  assert.equal(isIncluded(rows[0]), false);
});

test('workouts mode: a line that is not a set or exercise is "not understood"', () => {
  const { rows } = parse('18 Dec\nfelt great today', { mode: 'workouts' });
  assert.equal(rowStatus(rows[0]), 'unparsed');
});

test('importing the same text twice: every row is a duplicate on the second go', () => {
  const first = parse(sample);
  const current = { diet: [], weight: [], sets: [], sessions: [] };
  first.rows.filter(isIncluded).forEach((r) => current[r.type].push(toRecord(r)));
  const second = parse(sample, { current });
  const included = second.rows.filter(isIncluded);
  assert.equal(included.length, 0);
  assert.equal(second.rows.filter((r) => rowStatus(r) === 'duplicate').length, 45);
});

test('two identical meals in one paste are both kept (one-for-one matching)', () => {
  const { rows } = parse('18 Dec\nmorning coffee\nmorning coffee');
  assert.deepEqual(rows.map(rowStatus), ['ok', 'ok']);
});

// ------------------------------------------------------------ review fixes (Stage 3)

const ex = (r) => r.rec.exercise;

test('A: exercise name, blank line, then sets: name kept, sets flagged (not dropped)', () => {
  const { rows } = parse('18 Dec\nassisted pull up\n\n47.5*10 1 set');
  assert.equal(ex(rows[0]), 'assisted pull up');
  assert.equal(rowStatus(rows[0]), 'check');
  assert.match(rows[0].reasons.join(), /from line 2, across a blank line/);
});

test('A: a blank line still ends an exercise once it has sets', () => {
  const { rows } = parse('18 Dec\nchest press\n15*10\n\n20*10');
  assert.equal(ex(rows[0]), 'chest press');
  assert.equal(ex(rows[1]), '');
  assert.equal(rowStatus(rows[1]), 'fix');
});

test('B: "not good" is not read as Good; words kept in the note and flagged', () => {
  const { rows } = parse('18 Dec\nchest press\n15*10 1 set not good');
  assert.equal(rows[0].rec.effort, '');
  assert.equal(rows[0].rec.note, 'not good');
  assert.equal(rowStatus(rows[0]), 'check');
});

test('C: "x2" and "2x" read as set counts, and flagged so you can see it', () => {
  for (const tail of ['x2', '2x', 'x 2']) {
    const { rows } = parse(`18 Dec\nchest press\n15*10 ${tail}`);
    assert.equal(rows.length, 2, tail);
    assert.equal(rows[0].rec.note, '', tail);
    assert.match(rows[0].reasons.join(), /Read “.*” as 2 sets/, tail);
  }
});

test('C: any leftover number in a note is flagged', () => {
  const { rows } = parse('18 Dec\nchest press\n15*10 1 set seat 4');
  assert.equal(rows[0].rec.note, 'seat 4');
  assert.match(rows[0].reasons.join(), /number that wasn’t used: “seat 4”/);
});

test('D: a meal on a date line is never taken as an exercise name', () => {
  const { rows } = parse('24 May full breakfast at the café\n55*10 1 set');
  assert.deepEqual([rows[0].type, rows[0].rec.meal, rowStatus(rows[0])], ['diet', 'Breakfast', 'ok']);
  assert.equal(ex(rows[1]), '');
  assert.equal(rowStatus(rows[1]), 'fix');
});

test('D: a line with a meal word above sets is a meal, not an exercise', () => {
  const { rows } = parse('18 Dec\nlunch at work\n15*10');
  assert.equal(rows[0].type, 'diet');
  assert.equal(rowStatus(rows[1]), 'fix');
});

test('records produced are valid for storage', () => {
  const { rows } = parse(sample);
  const set = toRecord(rows.find((r) => r.type === 'sets'));
  assert.deepEqual(Object.keys(set).sort(), ['date', 'effort', 'exercise', 'note', 'reps', 'set_no', 'warmup', 'weight_kg']);
});
