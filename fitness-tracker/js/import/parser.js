// Tolerant parser for text pasted from Apple Notes.
//
// It reads line by line, remembering the current DATE and EXERCISE:
//
//   24 May   full breakfast at the café      <- date line; the rest is a meal
//   assisted pull up                         <- exercise name (a set line follows)
//   warm up 55* 10 1 set                     <- set: 55 kg x 10, warm-up
//   52.5* 10 1set  a very difficult set      <- set: 52.5 kg x 10, effort "Very difficult"
//   (blank line)                             <- ends the exercise
//
// Rules agreed in planning:
//  - Never silently drop or guess. Every non-blank line becomes a preview row, or is
//    counted as a date/exercise-name line. Doubtful rows are marked "check" with a reason.
//  - Dates without a year use the year box (default 2026). D/M order for 3/2 (= 3 Feb).
//  - "2 sets" expands into 2 rows. "60kg x 10, 10, 8" becomes 3 rows.
//  - "each side" / "no plates" go into the note; weights are never doubled.
//  - In mixed mode, a line that isn't a date, set, exercise name or weight becomes a
//    meal; it's marked "check" unless it mentions a meal time (breakfast, lunch...).
//
// Pure functions: no DOM, no storage. Tested in tests/parser.test.js.

import { TYPES, norm, fingerprint, clean } from '../records.js';

export const DEFAULT_YEAR = 2026;
const LB_TO_KG = 0.45359237;
const round1 = (n) => Math.round(n * 10) / 10;
const tidy = (s) => s.replace(/\s+/g, ' ').trim();
const trimPunct = (s) => s.replace(/^[\s,.;:\-–]+|[\s,.;:\-–]+$/g, '');

// ============================================================ Dates

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
// Explicit month words with a boundary after, so "2 mars bars" is not 2 March.
const MONTH = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const WEEKDAY = '(?:(mon|tue|wed|thu|fri|sat|sun)[a-z]*\\.?,?\\s+)?'; // optional "Mon " / "Monday, "
const YEAR = '(?:,?\\s+(20[1-3]\\d))?';                               // optional 2010-2039 (so "2000 cal" isn't a year)
const END = '(?=$|[\\s,:;.\\-–])';
const RE_DMY = new RegExp(`^${WEEKDAY}(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH})\\.?${YEAR}${END}`, 'i');   // 3 Feb, Mon 3 Feb 2026
const RE_MDY = new RegExp(`^${WEEKDAY}(${MONTH})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?${YEAR}${END}`, 'i');   // Feb 3
const RE_SLASH = new RegExp(`^${WEEKDAY}(\\d{1,2})\\/(\\d{1,2})(?:\\/(\\d{4}|\\d{2}))?${END}`, 'i');   // 3/2, 3/2/26
const RE_ISO = new RegExp(`^${WEEKDAY}(\\d{4})-(\\d{2})-(\\d{2})${END}`, 'i');                          // 2026-02-03

const pad = (n) => String(n).padStart(2, '0');
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

/**
 * If `text` starts with a date, return { iso, rest, kind, reasons }, else null.
 * reasons flags a weekday that doesn't match, or a date in the future.
 */
export function parseDateAtStart(text, year = DEFAULT_YEAR, today = null) {
  let m; let d; let mo; let y; let kind;
  if ((m = RE_ISO.exec(text))) { kind = 'iso'; y = +m[2]; mo = +m[3]; d = +m[4]; }
  else if ((m = RE_DMY.exec(text))) { kind = 'words'; d = +m[2]; mo = MONTHS[m[3].slice(0, 3).toLowerCase()]; y = m[4] ? +m[4] : year; }
  else if ((m = RE_MDY.exec(text))) { kind = 'words'; mo = MONTHS[m[2].slice(0, 3).toLowerCase()]; d = +m[3]; y = m[4] ? +m[4] : year; }
  else if ((m = RE_SLASH.exec(text))) {
    kind = 'slash'; d = +m[2]; mo = +m[3];
    y = m[4] ? (m[4].length === 2 ? 2000 + +m[4] : +m[4]) : year;
  } else return null;

  const date = new Date(y, mo - 1, d);
  if (mo < 1 || mo > 12 || date.getMonth() !== mo - 1 || date.getDate() !== d) return null; // e.g. 31/2
  const iso = `${y}-${pad(mo)}-${pad(d)}`;
  const reasons = [];
  const weekday = m[1];
  if (weekday && weekday.slice(0, 3).toLowerCase() !== WEEKDAYS[date.getDay()]) {
    const actual = date.toLocaleDateString('en-AU', { weekday: 'long' });
    reasons.push(`“${weekday}” doesn’t match ${d} ${date.toLocaleDateString('en-AU', { month: 'short' })} ${y}, which is a ${actual}`);
  }
  const t = today || isoToday();
  if (iso > t) reasons.push('Date is in the future: check the year');
  return { iso, rest: trimPunct(text.slice(m[0].length)), kind, reasons };
}

function isoToday() {
  const n = new Date();
  return `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`;
}

// ============================================================ Sets

const NUM = '(\\d+(?:\\.\\d+)?)';
const UNIT = '(kgs?|lbs?)?';
const OP = '\\s*[x×*]\\s*';
// "3x10 @ 60"  -> 3 sets of 10 reps at 60
const RE_SETS_AT = new RegExp(`^(\\d+)${OP}(\\d+)\\s*@\\s*${NUM}\\s*${UNIT}`, 'i');
// "17.5*10", "55* 10", "60kg x 10, 10, 8", "20 each side*10", "no plates *10"
const RE_WEIGHT_REPS = new RegExp(`^(?:${NUM}|(no\\s+plates?))\\s*${UNIT}\\s*((?:each|per)\\s+side)?${OP}(\\d+(?:\\s*,\\s*\\d+)*)`, 'i');

// Effort words, strongest first. Mapped onto the app's four buttons.
const EFFORTS = [
  [/\bvery\s+(?:difficult|hard)\b/gi, 'Very difficult'],
  [/\b(?:difficult|hard|tough)\b/gi, 'Difficult'],
  [/\b(?:ok|okay)\b/gi, 'OK'],
  [/\b(?:good|easy)\b/gi, 'Good'],
];
// "2 sets", "1set", "2 good sets", "1 very difficult set"
const COUNT = /(\d+)\s*(?:(?:very\s+)?(?:good|ok|okay|difficult|hard|tough|easy)\s+)?sets?\b/gi;
// Gym shorthand "x2" / "2x" for a set count. Read, but always flagged so you can see it.
const SHORT_COUNT = /(?:^|\s)(?:x\s*(\d+)|(\d+)\s*x)(?=$|[\s,.;])/i;
// "not good", "no ok", "wasn't hard": an effort word we must NOT take at face value.
const NEGATED = /\b(?:not|no|wasn'?t|isn'?t|never)\s+(?:very\s+|that\s+|so\s+)?(?:good|ok|okay|difficult|hard|tough|easy)\b/i;

/** From the text after "weight*reps": set count, effort, leftover note, and reasons to check. */
function setExtras(rest) {
  const reasons = [];
  let note = rest;
  let count = 1; // "set" alone or nothing = 1 set
  const c = new RegExp(COUNT.source, 'i').exec(rest);
  if (c) {
    count = parseInt(c[1], 10);
  } else {
    const s = SHORT_COUNT.exec(rest);
    if (s) {
      count = parseInt(s[1] || s[2], 10);
      note = note.replace(s[0], ' ');
      reasons.push(`Read “${s[0].trim()}” as ${count} set${count === 1 ? '' : 's'}`);
    }
  }
  note = note.replace(COUNT, ' ');

  let effort = '';
  if (NEGATED.test(rest)) {
    // Don't flip "not good" into Good: leave effort blank and keep the words in the note.
    reasons.push('Effort with “not” or “no” isn’t guessed. It’s kept in the note');
  } else {
    for (const [re, label] of EFFORTS) {
      if (new RegExp(re.source, 'i').test(rest)) { effort = label; break; }
    }
    for (const [re] of EFFORTS) note = note.replace(re, ' ');
  }
  note = trimPunct(tidy(note.replace(/\b(?:a|an|sets?)\b/gi, ' ')));
  // Safety net: a number the parser didn't use might be a missed set count or weight.
  if (/\d/.test(note)) reasons.push(`The note has a number that wasn’t used: “${note}”`);
  return { count, effort, note, reasons };
}

/**
 * Parse a set line. Returns null if it isn't one, else
 * { items: [{ weight_kg, reps, warmup, effort, note }], reasons: [] }.
 */
export function parseSetLine(text) {
  let s = text.trim();
  let warmup = false;
  const wu = /^warm[\s-]?up\b[\s:,\-–]*/i.exec(s);
  if (wu) { warmup = true; s = s.slice(wu[0].length); }

  let weight; let unit; let reps; let setCount = null; let side = ''; let plates = false; let rest;
  let m = RE_SETS_AT.exec(s);
  if (m) {
    setCount = +m[1]; reps = [+m[2]]; weight = +m[3]; unit = m[4]; rest = s.slice(m[0].length);
  } else if ((m = RE_WEIGHT_REPS.exec(s))) {
    if (m[2]) { plates = true; weight = 0; } else weight = +m[1];
    unit = m[3]; side = m[4] ? tidy(m[4].toLowerCase()) : '';
    reps = m[5].split(',').map((x) => +x.trim());
    rest = s.slice(m[0].length);
  } else return null;

  const extras = setExtras(rest);
  const notes = [];
  const reasons = [...extras.reasons];
  if (plates) notes.push('no plates');
  if (side) notes.push(side);
  let kg = weight;
  if (unit && /^lb/i.test(unit)) { kg = round1(weight * LB_TO_KG); notes.push(`from ${weight} lb`); }
  if (extras.note) notes.push(extras.note);

  // A rep list ("10, 10, 8") is already one entry per set.
  const count = reps.length > 1 ? 1 : (setCount ?? extras.count);

  // Doubtful readings get flagged, never guessed. "3*16 3sets": is 3 the weight or a set count?
  if (!unit && !plates && Number.isInteger(weight) && weight > 0 && weight <= 5) {
    reasons.push(`Is ${weight} the weight in kg? It could be a set count`);
  }
  if (count > 10) reasons.push(`${count} sets looks unusual`);
  if (reps.some((r) => r === 0 || r > 50)) reasons.push('Unusual number of reps');

  const items = [];
  for (const r of reps) {
    for (let i = 0; i < count; i++) items.push({ weight_kg: kg, reps: r, warmup, effort: extras.effort, note: notes.join('; ') });
  }
  return { items, reasons };
}

// ============================================================ Body weight

// "71.2kg", "weight 70.5", "bw: 155 lb", "70.4" (weight mode only)
const RE_WEIGHT_LINE = /^((?:body\s*)?(?:weight|weighed|weigh-in|wt|bw)\b\s*[:\-–]?\s*)?(\d{2,3}(?:\.\d+)?)\s*(kgs?|lbs?)?\b\s*(.*)$/i;

/** In mixed mode a weight needs a unit or the word "weight" (so "eggs 2" is never a weight). */
export function parseWeightLine(text, { needUnitOrWord = true } = {}) {
  const m = RE_WEIGHT_LINE.exec(text.trim());
  if (!m) return null;
  const [, word, value, unit, extra] = m;
  if (needUnitOrWord && !unit && !word) return null;
  const v = +value;
  const fromLb = unit && /^lb/i.test(unit) ? v : null;
  const kg = round1(fromLb ? v * LB_TO_KG : v);
  const reasons = [];
  if (kg < 30 || kg > 300) {
    if (needUnitOrWord) return null;
    reasons.push('That weight looks out of range');
  }
  if (extra.trim()) reasons.push(`Extra text isn’t kept: “${extra.trim()}”`);
  return { kg, fromLb, reasons };
}

// ============================================================ Meals

const MEAL_WORDS = [
  [/\b(?:breakfast|brekkie|brekky|morning)\b/i, 'Breakfast'],
  [/\b(?:lunch|midday)\b/i, 'Lunch'],
  [/\b(?:dinner|supper|evening)\b/i, 'Dinner'],
  [/\b(?:snacks?|afternoon)\b/i, 'Snack'],
];
const NUTRIENTS = {
  kcal: '(?:kcals?|calories|cals?)',
  protein_g: '(?:protein|prot)',
  carbs_g: '(?:carbs?|carbohydrates?)',
  fat_g: '(?:fats?)',
};

/** Loose meal line -> { meal, description, kcal, protein_g, carbs_g, fat_g }. */
export function parseMealLine(text) {
  let desc = text.trim();
  const nums = { kcal: null, protein_g: null, carbs_g: null, fat_g: null };
  for (const [key, word] of Object.entries(NUTRIENTS)) {
    const numFirst = new RegExp(`(\\d+(?:\\.\\d+)?)\\s*g?\\s*${word}\\b`, 'i'); // "300 kcal", "30g protein"
    const wordFirst = new RegExp(`\\b${word}\\s*:?\\s*(\\d+(?:\\.\\d+)?)\\s*g?\\b`, 'i'); // "protein 30g"
    const m = numFirst.exec(desc) || wordFirst.exec(desc);
    if (m) {
      nums[key] = parseFloat(m[1]);
      desc = `${desc.slice(0, m.index)} ${desc.slice(m.index + m[0].length)}`; // the number now lives in its own field
    }
  }
  desc = trimPunct(tidy(desc)) || text.trim();
  const found = MEAL_WORDS.find(([re]) => re.test(text));
  return { meal: found ? found[1] : '', description: desc, ...nums };
}

// ============================================================ Whole note

/**
 * Parse pasted note text.
 * mode: 'mixed' (default), 'diet', 'weight' or 'workouts'.
 * Returns { rows, stats: { lines, context } }. Each row:
 *   { key, line, source, type: 'diet'|'sets'|'weight'|null, rec, reasons[], include, fromLb }
 * `context` counts lines used only as a date or an exercise name.
 */
export function parseNotes(text, { mode = 'mixed', year = DEFAULT_YEAR, today = null } = {}) {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const rows = [];
  const wants = (t) => mode === 'mixed' || mode === t;
  let date = '';
  let dateReasons = [];
  let exercise = '';
  let exerciseLine = 0;   // line number the exercise name came from
  let exerciseGap = false; // name and its first set separated by a blank line
  let setsUnderName = 0;
  let nonBlank = 0;
  let context = 0;

  const nextIndex = (i) => {
    for (let j = i + 1; j < lines.length; j++) if (lines[j].trim()) return j;
    return -1;
  };
  const endExercise = () => { exercise = ''; exerciseGap = false; setsUnderName = 0; };
  const add = (type, rec, i, reasons, extra = {}) =>
    rows.push({ key: rows.length, line: i + 1, source: lines[i].trim(), type, rec, reasons: [...dateReasons, ...reasons], include: null, ...extra });

  lines.forEach((raw, i) => {
    const text = raw.trim();
    if (!text) {
      // A blank line ends an exercise, but only once it has sets. So a name, a blank
      // line, then sets still go together (flagged below), rather than losing the name.
      if (setsUnderName > 0) endExercise();
      return;
    }
    nonBlank++;

    let body = text;
    let fromDateLine = false;
    const d = parseDateAtStart(text, year, today);
    // "1/2 avocado" must not become 1 Feb: a slash date only counts on its own or before a weight.
    const slashOk = d && (d.kind !== 'slash' || !d.rest || parseWeightLine(d.rest, { needUnitOrWord: mode !== 'weight' }));
    if (d && slashOk) {
      date = d.iso;
      dateReasons = d.reasons;
      endExercise();
      body = d.rest;
      fromDateLine = true;
      if (!body) { context++; return; }
    }

    if (wants('workouts')) {
      const s = parseSetLine(body);
      if (s) {
        const reasons = [...s.reasons];
        if (exercise && exerciseGap) reasons.push(`Exercise “${exercise}” is from line ${exerciseLine}, across a blank line`);
        s.items.forEach((it) => add('sets', { date, exercise, set_no: 0, ...it }, i, reasons));
        setsUnderName++;
        return;
      }
      // An exercise name is a line with sets below it. Text after a date, or a line
      // that mentions a meal time, is never taken as an exercise name.
      const j = nextIndex(i);
      const mealish = MEAL_WORDS.some(([re]) => re.test(body));
      if (!fromDateLine && !mealish && /[a-z]/i.test(body) && j >= 0 && parseSetLine(lines[j].trim())) {
        exercise = tidy(body.replace(/:$/, ''));
        exerciseLine = i + 1;
        exerciseGap = j > i + 1;
        setsUnderName = 0;
        context++;
        return;
      }
    }
    if (wants('weight')) {
      const w = parseWeightLine(body, { needUnitOrWord: mode !== 'weight' });
      if (w) { add('weight', { date, kg: w.kg }, i, w.reasons, { fromLb: w.fromLb }); return; }
    }
    if (wants('diet')) {
      const meal = parseMealLine(body);
      const reasons = mode === 'mixed' && !meal.meal ? ['Check this is food (no meal time found)'] : [];
      add('diet', { date, ...meal, note: '' }, i, reasons);
      return;
    }
    add(null, null, i, []);
  });

  return { rows, stats: { lines: nonBlank, context } };
}

// ============================================================ Status, duplicates, commit

/** What's missing before a row can be imported. */
export function problems(r) {
  if (!r.type) return ['Not understood. Tap Edit to choose what it is'];
  const x = r.rec;
  const p = [];
  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
  if (!x.date) p.push('Add a date (none found above this line)');
  if (r.type === 'sets') {
    if (!x.exercise) p.push('Add the exercise name (none found above this line)');
    if (!isNum(x.weight_kg) || x.weight_kg < 0) p.push('Add the weight');
    if (!isNum(x.reps) || x.reps <= 0) p.push('Add the reps');
  }
  if (r.type === 'diet' && !x.description) p.push('Add a description');
  if (r.type === 'weight' && !(isNum(x.kg) && x.kg > 0)) p.push('Add the weight');
  return p;
}

/**
 * Number sets within each date + exercise (in paste order), then mark duplicates and
 * weight clashes against what's already on the phone. Matching is one-for-one, so
 * importing the same text twice marks every row as a duplicate, while two genuinely
 * identical meals in one paste are both kept. Mutates and returns rows.
 */
export function reconcile(rows, current) {
  const counters = new Map();
  for (const r of rows) {
    if (r.type !== 'sets') continue;
    if (r.rec.date && r.rec.exercise) {
      const k = `${r.rec.date}|${norm(r.rec.exercise)}`;
      counters.set(k, (counters.get(k) || 0) + 1);
      r.rec.set_no = counters.get(k);
    } else r.rec.set_no = 0;
  }

  const left = {};
  for (const t of TYPES) {
    left[t] = new Map();
    current[t].forEach((x) => { const fp = fingerprint(t, x); left[t].set(fp, (left[t].get(fp) || 0) + 1); });
  }
  const phoneWeight = new Map(current.weight.map((w) => [w.date, w.kg]));
  const pasteWeight = new Set();

  for (const r of rows) {
    r.dup = false;
    r.clash = '';
    if (!r.type || problems(r).length) continue;
    const fp = fingerprint(r.type, r.rec);
    const n = left[r.type].get(fp) || 0;
    if (n > 0) { left[r.type].set(fp, n - 1); r.dup = true; continue; }
    if (r.type === 'weight') {
      if (phoneWeight.has(r.rec.date)) r.clash = `This phone already has ${phoneWeight.get(r.rec.date)} kg on this date. Tick to replace it`;
      else if (pasteWeight.has(r.rec.date)) r.clash = 'Another weight for this date is above. Keep only one';
      pasteWeight.add(r.rec.date);
    }
  }
  return rows;
}

/** ok | check | duplicate | clash | fix | unparsed */
export function rowStatus(r) {
  if (!r.type) return 'unparsed';
  if (problems(r).length) return 'fix';
  if (r.dup) return 'duplicate';
  if (r.clash) return 'clash';
  if (r.reasons.length) return 'check';
  return 'ok';
}

/** Ticked? Ready and check rows are in by default; duplicates and clashes are out until ticked. */
export function isIncluded(r) {
  const s = rowStatus(r);
  if (s === 'fix' || s === 'unparsed') return false;
  return r.include ?? (s === 'ok' || s === 'check');
}

/** The record to save for a row. */
export const toRecord = (r) => clean(r.type, r.rec);
