// Spreadsheet (CSV) import: read a CSV file into the same preview rows as the notes
// import, so the preview, row editor, duplicate check, commit and Undo are shared.
//
// One type per file (Workouts, Diet or Weight), guessed from the header row and
// changeable. Each column is matched to a field by its name, and every column can be
// reassigned or ignored on screen. Rules carried over from the notes import:
//  - Never silently drop or guess. Every data row becomes a preview row. A value that
//    can't be read is left blank and the row says why (so it's "Needs fixing" or "Check").
//  - Dates use the notes date reader (ISO, 3/2/2026 as D/M, "3 Feb 2026"...).
//  - lb is converted to kg. Set numbers come from row order, not a set column.
//
// Pure functions: no DOM, no storage. Tested in tests/csv.test.js.

import { parseDateAtStart, DEFAULT_YEAR } from './parser.js';
import { num } from '../util.js';

const LB_TO_KG = 0.45359237;
const round1 = (n) => Math.round(n * 10) / 10;

// ============================================================ CSV text -> cells

/** Pick the delimiter used most in the header line (outside quotes): , ; or tab. */
function sniffDelimiter(text) {
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === '\n' || ch === '\r')) break;
    else if (!quoted && ch in counts) counts[ch]++;
  }
  return Object.keys(counts).reduce((a, b) => (counts[b] > counts[a] ? b : a), ',');
}

/**
 * RFC 4180 CSV -> [{ line, cells }], where `line` is the line each record starts on.
 * Handles a UTF-8 BOM, CRLF, quoted commas, quotes and line breaks. Blank lines are skipped.
 */
export function parseCSV(text) {
  const s = String(text).replace(/^\uFEFF/, '');
  const delim = sniffDelimiter(s);
  const records = [];
  let cells = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let start = 1;
  const endCell = () => { cells.push(cell); cell = ''; };
  const endRecord = () => {
    endCell();
    if (cells.some((c) => c.trim() !== '')) records.push({ line: start, cells });
    cells = [];
  };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false;
      else { if (ch === '\n') line++; cell += ch; }
    } else if (ch === '"' && cell.trim() === '') { cell = ''; quoted = true; } else if (ch === delim) endCell();
    else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      endRecord();
      line++;
      start = line;
    } else cell += ch;
  }
  if (cell !== '' || cells.length) endRecord();
  return records;
}

/** Excel, Numbers and zip files start with "PK". They need saving as CSV first. */
export const looksLikeSpreadsheetFile = (text) => String(text).startsWith('PK\u0003\u0004');

// ============================================================ Columns

export const TYPE_LABELS = { sets: 'Workouts', diet: 'Diet', weight: 'Weight' };

/** Fields a column can be, per type, with on-screen labels. */
export const FIELDS = {
  sets: { date: 'Date', exercise: 'Exercise', weight_kg: 'Weight (kg)', weight_lb: 'Weight (lb)', reps: 'Reps', warmup: 'Warm-up', effort: 'Effort', note: 'Note' },
  diet: { date: 'Date', meal: 'Meal', description: 'Description', kcal: 'kcal', protein_g: 'Protein g', carbs_g: 'Carbs g', fat_g: 'Fat g', note: 'Note' },
  weight: { date: 'Date', weight_kg: 'Weight (kg)', weight_lb: 'Weight (lb)' },
};

// Header names (lowercased, letters and digits only) that mean each field.
const NAMES = {
  date: ['date', 'day', 'datetime', 'dateandtime', 'starttime', 'workoutdate'],
  exercise: ['exercise', 'exercisename', 'exercisetitle', 'movement', 'lift'],
  weight_kg: ['weightkg', 'weightkgs', 'kg', 'kgs', 'weight', 'load', 'loadkg', 'bodyweight', 'bodyweightkg', 'bw'],
  weight_lb: ['weightlb', 'weightlbs', 'lb', 'lbs', 'bodyweightlb', 'bodyweightlbs'],
  reps: ['reps', 'rep', 'repetitions'],
  warmup: ['warmup', 'settype'],
  effort: ['effort', 'feel', 'feeling', 'difficulty'],
  note: ['note', 'notes', 'comment', 'comments'],
  meal: ['meal', 'mealtype', 'mealtime'],
  description: ['description', 'food', 'item', 'fooditem', 'desc', 'name'],
  kcal: ['kcal', 'calories', 'cal', 'cals', 'energy', 'energykcal'],
  protein_g: ['protein', 'proteing', 'prot'],
  carbs_g: ['carbs', 'carbsg', 'carb', 'carbohydrates', 'carbohydratesg'],
  fat_g: ['fat', 'fatg', 'fats', 'totalfat'],
};
const key = (h) => String(h).toLowerCase().replace(/[^a-z0-9]/g, '');

/** For each header, the field it means for `type`, or '' (ignored). First match wins. */
export function guessColumns(headers, type) {
  const taken = new Set();
  return headers.map((h) => {
    const k = key(h);
    const field = Object.keys(FIELDS[type]).find((f) => !taken.has(f) && NAMES[f].includes(k));
    if (field) taken.add(field);
    return field || '';
  });
}

/** Workouts if there are exercise and reps columns, else Diet if food or kcal, else Weight. null if none fit. */
export function guessType(headers) {
  const has = (type, ...fields) => fields.every((f) => guessColumns(headers, type).includes(f));
  if (has('sets', 'exercise', 'reps')) return 'sets';
  if (has('diet', 'description') || has('diet', 'kcal')) return 'diet';
  if (has('weight', 'date', 'weight_kg') || has('weight', 'date', 'weight_lb')) return 'weight';
  return null;
}

// ============================================================ Cells -> values

// The app's CSV export puts ' before text starting with = + - @ so Excel keeps it as text.
const unguard = (s) => s.trim().replace(/^'(?=[=+\-@])/, '');

/** Number cell: "60", "62,5", "60 kg", "1,200" (thousands, for kcal etc.). null if blank. */
function numCell(raw, { thousands = false } = {}) {
  let s = raw.trim().replace(/\s*(kgs?|lbs?|g|kcal|cals?)$/i, '');
  if (!s) return { value: null };
  if (thousands && /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  const n = num(s);
  return n == null || n < 0 ? { value: null, bad: raw.trim() } : { value: n };
}

const TRUE_WORDS = ['true', 'yes', 'y', '1', 'x', '✓', 'w', 'warmup', 'warm-up', 'warm up'];
const FALSE_WORDS = ['', 'false', 'no', 'n', '0', 'normal', 'working', 'work'];
const EFFORT_WORDS = { good: 'Good', easy: 'Good', ok: 'OK', okay: 'OK', difficult: 'Difficult', hard: 'Difficult',
  'very difficult': 'Very difficult', 'very hard': 'Very difficult' };
const MEAL_WORDS = { breakfast: 'Breakfast', brekkie: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', supper: 'Dinner', snack: 'Snack', snacks: 'Snack' };

const addNote = (rec, text) => { rec.note = rec.note ? `${rec.note} · ${text}` : text; };

/** One data row -> the record for `type`, plus reasons to check it. */
function readRow(cells, cols, type, year, today) {
  const get = (field) => { const i = cols.indexOf(field); return i >= 0 ? unguard(cells[i] ?? '') : ''; };
  const has = (field) => cols.includes(field);
  const reasons = [];
  const numField = (field, label, opts) => {
    const { value, bad } = numCell(get(field), opts);
    if (bad) reasons.push(`${label} “${bad}” isn’t a number`);
    return value;
  };

  let date = '';
  const rawDate = get('date');
  if (rawDate) {
    const d = parseDateAtStart(rawDate, year, today);
    if (d && !/[a-z]{2}/i.test(d.rest)) { date = d.iso; reasons.push(...d.reasons); } else reasons.push(`Date “${rawDate}” not understood`);
  }

  // kg column wins; a lb column is used (and converted) when there's no kg value.
  const weightKg = () => {
    const kg = has('weight_kg') ? numField('weight_kg', 'Weight') : null;
    if (kg != null || !has('weight_lb')) return { kg, fromLb: null };
    const lb = numField('weight_lb', 'Weight (lb)');
    return lb == null ? { kg: null, fromLb: null } : { kg: round1(lb * LB_TO_KG), fromLb: lb };
  };

  if (type === 'weight') {
    const { kg, fromLb } = weightKg();
    if (kg != null && (kg < 30 || kg > 300)) reasons.push('That weight looks out of range');
    return { rec: { date, kg: kg == null ? null : round1(kg) }, reasons, fromLb };
  }

  if (type === 'sets') {
    const { kg, fromLb } = weightKg();
    const rec = { date, exercise: get('exercise').replace(/\s+/g, ' '), set_no: 0, weight_kg: kg,
      reps: numField('reps', 'Reps'), warmup: false, effort: '', note: get('note') };
    if (fromLb != null) addNote(rec, `from ${fromLb} lb`);
    const w = get('warmup').toLowerCase();
    if (TRUE_WORDS.includes(w)) rec.warmup = true;
    else if (!FALSE_WORDS.includes(w)) { addNote(rec, get('warmup')); reasons.push(`Warm-up “${get('warmup')}” not understood. It’s kept in the note`); }
    const e = get('effort');
    if (e) {
      const label = EFFORT_WORDS[e.toLowerCase().replace(/\s+/g, ' ')];
      if (label) rec.effort = label;
      else { addNote(rec, e); reasons.push(`Effort “${e}” isn’t Good, OK, Difficult or Very difficult. It’s kept in the note`); }
    }
    return { rec, reasons, fromLb: null };
  }

  // diet
  const rec = { date, meal: '', description: get('description'), kcal: numField('kcal', 'kcal', { thousands: true }),
    protein_g: numField('protein_g', 'Protein', { thousands: true }), carbs_g: numField('carbs_g', 'Carbs', { thousands: true }),
    fat_g: numField('fat_g', 'Fat', { thousands: true }), note: get('note') };
  const m = get('meal');
  if (m) {
    const label = MEAL_WORDS[m.toLowerCase()];
    if (label) rec.meal = label;
    else { addNote(rec, m); reasons.push(`Meal “${m}” isn’t Breakfast, Lunch, Dinner or Snack. It’s kept in the note`); }
  }
  return { rec, reasons, fromLb: null };
}

// ============================================================ Whole file

/**
 * Read CSV text into preview rows (same shape as parseNotes rows).
 * Without `type`/`cols` they're guessed from the header row.
 * Returns { error } or { headers, sample, type, cols, rows, stats: { lines, context: 0 } }.
 * type is null when it can't be guessed: then rows is [] until a type is chosen.
 */
export function parseCSVImport(text, { type, cols, year = DEFAULT_YEAR, today = null } = {}) {
  if (looksLikeSpreadsheetFile(text)) {
    return { error: 'This is a spreadsheet file, not a CSV. Save it as CSV first: in Numbers, File › Export To › CSV; in Excel, File › Save As › CSV UTF-8.' };
  }
  const records = parseCSV(text);
  if (!records.length) return { error: 'This file is empty.' };
  const [head, ...data] = records;
  const headers = head.cells.map((c) => c.trim());
  const t = type ?? guessType(headers);
  const c = t ? (cols ?? guessColumns(headers, t)) : headers.map(() => '');
  const rows = !t ? [] : data.map((r, i) => {
    const { rec, reasons, fromLb } = readRow(r.cells, c, t, year, today);
    if (r.cells.length > headers.length && r.cells.slice(headers.length).some((x) => x.trim())) {
      reasons.push('This row has more cells than there are column names. The extra cells aren’t kept');
    }
    return { key: i, line: r.line, source: r.cells.map((x) => x.trim()).join(', '), type: t, rec, reasons, include: null, fromLb };
  });
  // First non-blank value in each column, shown next to the column name.
  const sample = headers.map((_, i) => (data.find((r) => (r.cells[i] || '').trim())?.cells[i] || '').trim().slice(0, 30));
  return { headers, sample, type: t, cols: c, rows, stats: { lines: data.length, context: 0 } };
}
