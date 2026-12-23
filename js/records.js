// Record shapes, CSV columns, normalisation and fingerprints.
// Shared by export/restore (Stage 2) and the Apple Notes import (Stage 3).
// Pure functions: no DOM, no storage, so they run in Node tests too.

export const TYPES = ['diet', 'weight', 'sets', 'sessions'];

/** File-name word per type (sets are "workouts" to a human). */
export const FILE_NAMES = { diet: 'diet', weight: 'weight', sets: 'workouts', sessions: 'workout-sessions' };

/** CSV columns per type, in order. Weight records store `kg`, exported as `weight_kg`. */
export const COLUMNS = {
  diet: ['date', 'meal', 'description', 'kcal', 'protein_g', 'carbs_g', 'fat_g', 'note'],
  weight: ['date', 'weight_kg'],
  sets: ['date', 'exercise', 'set_no', 'weight_kg', 'reps', 'warmup', 'effort', 'note'],
  sessions: ['date', 'note'],
};

/** Lowercase, trim, single spaces. Used for exercise matching and fingerprints. */
export const norm = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Per-row fingerprint for duplicate detection (agreed in planning):
 *   set:     date + exercise + set number + weight + reps
 *   meal:    date + meal + description
 *   weight:  date + value
 *   session: date (one per day, like weight)
 */
export function fingerprint(type, r) {
  if (type === 'sets') return [r.date, norm(r.exercise), r.set_no, r.weight_kg, r.reps].join('|');
  if (type === 'diet') return [r.date, norm(r.meal), norm(r.description)].join('|');
  if (type === 'sessions') return r.date;
  return [r.date, r.kg].join('|');
}

// ---- Validation (used when reading a backup file) ----
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const optNum = (v) => v == null || (isNum(v) && v >= 0);
const isText = (v) => typeof v === 'string' && v.trim() !== '';

export function validRecord(type, r) {
  if (!r || typeof r !== 'object' || !ISO_DATE.test(r.date)) return false;
  if (type === 'weight') return isNum(r.kg) && r.kg > 0;
  if (type === 'sessions') return true; // date is enough; note is optional
  if (type === 'diet') {
    return isText(r.description) && ['kcal', 'protein_g', 'carbs_g', 'fat_g'].every((k) => optNum(r[k]));
  }
  return isText(r.exercise) && isNum(r.weight_kg) && r.weight_kg >= 0
    && isNum(r.reps) && r.reps > 0 && Number.isInteger(r.set_no) && r.set_no > 0;
}

/** Return a record with exactly the expected fields (drops unknown keys, fills blanks). */
export function clean(type, r) {
  const id = typeof r.id === 'string' && r.id ? { id: r.id } : {};
  const text = (v) => (typeof v === 'string' ? v.trim() : '');
  const n = (v) => (isNum(v) ? v : null);
  if (type === 'weight') return { ...id, date: r.date, kg: r.kg };
  if (type === 'sessions') return { ...id, date: r.date, note: text(r.note) };
  if (type === 'diet') {
    return {
      ...id, date: r.date, meal: text(r.meal), description: text(r.description),
      kcal: n(r.kcal), protein_g: n(r.protein_g), carbs_g: n(r.carbs_g), fat_g: n(r.fat_g), note: text(r.note),
    };
  }
  return {
    ...id, date: r.date, exercise: text(r.exercise).replace(/\s+/g, ' '), set_no: r.set_no,
    weight_kg: r.weight_kg, reps: r.reps, warmup: r.warmup === true, effort: text(r.effort), note: text(r.note),
  };
}

/** Renumber set_no 1..n within each date + exercise group, keeping current order. Mutates and returns `all`. */
export function renumberSets(all) {
  const groups = new Map();
  all.forEach((r) => {
    const k = `${r.date}|${norm(r.exercise)}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  });
  groups.forEach((g) => g.sort((a, b) => a.set_no - b.set_no).forEach((r, i) => { r.set_no = i + 1; }));
  return all;
}
