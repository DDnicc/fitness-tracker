// Spreadsheet (CSV) import tests. Run from the project folder:  node --test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCSV, parseCSVImport, guessType, guessColumns } from '../js/import/csv.js';
import { reconcile, rowStatus, isIncluded, toRecord } from '../js/import/parser.js';
import { toCSV } from '../js/backup.js';

const TODAY = '2026-12-23';
const EMPTY = { diet: [], weight: [], sets: [], sessions: [] };
const read = (text, opts = {}) => {
  const out = parseCSVImport(text, { today: TODAY, ...opts });
  if (out.rows) reconcile(out.rows, opts.current || EMPTY);
  return out;
};

test('parseCSV: BOM, CRLF, quotes, embedded commas, quotes and line breaks, blank lines', () => {
  const recs = parseCSV('\uFEFFa,b,c\r\n1,"x, y","say ""hi"""\r\n\r\n2,"two\nlines",\r\n');
  assert.deepEqual(recs.map((r) => r.cells), [['a', 'b', 'c'], ['1', 'x, y', 'say "hi"'], ['2', 'two\nlines', '']]);
  assert.deepEqual(recs.map((r) => r.line), [1, 2, 4]);
});

test('parseCSV: semicolon and tab delimiters are detected', () => {
  assert.deepEqual(parseCSV('a;b\n1,5;2').map((r) => r.cells), [['a', 'b'], ['1,5', '2']]);
  assert.deepEqual(parseCSV('a\tb\n1\t2').map((r) => r.cells), [['a', 'b'], ['1', '2']]);
});

test('guessType and guessColumns from common header names', () => {
  assert.equal(guessType(['Date', 'Exercise Name', 'Weight (kg)', 'Reps']), 'sets');
  assert.equal(guessType(['date', 'food', 'calories']), 'diet');
  assert.equal(guessType(['Date', 'Body weight']), 'weight');
  assert.equal(guessType(['foo', 'bar']), null);
  assert.deepEqual(guessColumns(['Date', 'Exercise', 'kg', 'Reps', 'Set Order', 'Notes'], 'sets'),
    ['date', 'exercise', 'weight_kg', 'reps', '', 'note']);
});

test('round trip: the app’s own CSV exports import back exactly', () => {
  const data = {
    sets: [
      { date: '2026-12-18', exercise: 'assisted pull up', set_no: 1, weight_kg: 47.5, reps: 10, warmup: true, effort: '', note: '' },
      { date: '2026-12-18', exercise: 'assisted pull up', set_no: 2, weight_kg: 42.5, reps: 8, warmup: false, effort: 'OK', note: '- quick, "fast" ones' },
    ],
    diet: [{ date: '2026-12-18', meal: 'Breakfast', description: 'eggs, toast', kcal: 420, protein_g: 22, carbs_g: null, fat_g: 20, note: '=yum' }],
    weight: [{ date: '2026-12-18', kg: 71.2 }],
  };
  for (const type of ['sets', 'diet', 'weight']) {
    const out = read(toCSV(type, data[type]));
    assert.equal(out.type, type);
    assert.ok(out.rows.every((r) => rowStatus(r) === 'ok'), `${type}: all ready`);
    assert.deepEqual(out.rows.map(toRecord), data[type], `${type}: same records`);
  }
});

test('importing the same CSV twice marks every row as already imported', () => {
  const csv = 'date,weight_kg\n2026-12-01,71.2\n2026-12-02,71.0\n';
  const current = { ...EMPTY, weight: read(csv).rows.map(toRecord) };
  const again = read(csv, { current });
  assert.deepEqual(again.rows.map(rowStatus), ['duplicate', 'duplicate']);
  assert.equal(again.rows.filter(isIncluded).length, 0);
});

test('spreadsheet-style values: D/M dates, units, lb, yes/no, effort words, thousands', () => {
  const out = read([
    'Date,Exercise,Weight (lb),Reps,Warm up,Feel',
    '18/12/2026,Leg Press,135,10,yes,hard',
    '18 Dec 2026,Leg Press,,8,no,meh',
  ].join('\n'));
  const [a, b] = out.rows.map(toRecord);
  assert.deepEqual([a.date, a.exercise, a.weight_kg, a.warmup, a.effort, a.note], ['2026-12-18', 'Leg Press', 61.2, true, 'Difficult', 'from 135 lb']);
  assert.equal(a.set_no, 1);
  assert.equal(b.set_no, 2);
  assert.equal(rowStatus(out.rows[1]), 'fix', 'missing weight needs fixing');
  assert.match(out.rows[1].reasons.join(), /Effort “meh”/);
  assert.equal(b.note, 'meh', 'unknown effort kept in the note');

  const diet = read('date,meal,description,calories\n2026-12-01,Morning tea,cake,"1,200"\n');
  const d = toRecord(diet.rows[0]);
  assert.equal(d.kcal, 1200);
  assert.equal(d.meal, '');
  assert.equal(d.note, 'Morning tea');
  assert.equal(rowStatus(diet.rows[0]), 'check');
});

test('bad values are never guessed: bad date and bad number need fixing', () => {
  const out = read('date,exercise,kg,reps\nsoon,squat,60,10\n2026-12-01,squat,sixty,10\n');
  assert.deepEqual(out.rows.map(rowStatus), ['fix', 'fix']);
  assert.match(out.rows[0].reasons.join(), /Date “soon” not understood/);
  assert.match(out.rows[1].reasons.join(), /Weight “sixty” isn’t a number/);
});

test('chosen type and columns override the guess', () => {
  const out = read('when,what,num\n2026-12-01,coffee,90\n', { type: 'diet', cols: ['date', 'description', 'kcal'] });
  assert.deepEqual(toRecord(out.rows[0]), { date: '2026-12-01', meal: '', description: 'coffee', kcal: 90, protein_g: null, carbs_g: null, fat_g: null, note: '' });
  const unknown = read('when,what,num\n2026-12-01,coffee,90\n');
  assert.equal(unknown.type, null);
  assert.deepEqual(unknown.rows, []);
});

test('Excel/Numbers files and empty files get a clear message', () => {
  assert.match(parseCSVImport('PK\u0003\u0004...').error, /Save it as CSV/);
  assert.match(parseCSVImport('').error, /empty/);
});

test('extra cells past the header are flagged, not silently dropped', () => {
  const out = read('date,weight_kg\n2026-12-01,71.2,oops\n');
  assert.match(out.rows[0].reasons.join(), /more cells/);
  assert.equal(rowStatus(out.rows[0]), 'check');
});
