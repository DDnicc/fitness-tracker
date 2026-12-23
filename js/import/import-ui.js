// Import screen: paste Apple Notes text or choose a spreadsheet (CSV) file, preview
// every row, fix or untick rows, then import. Nothing is saved until you tap Import.
// Both sources produce the same rows, so the preview, editor, commit and Undo are shared.

import { h, fmtShort, num, toast } from '../util.js';
import * as store from '../storage.js';
import { TYPES, renumberSets } from '../records.js';
import {
  parseNotes, reconcile, rowStatus, problems, isIncluded, toRecord, DEFAULT_YEAR,
} from './parser.js';
import { parseCSVImport, FIELDS, TYPE_LABELS } from './csv.js';

const MODES = [['mixed', 'Mixed notes'], ['diet', 'Diet'], ['weight', 'Weight'], ['workouts', 'Workouts']];
const STATUS = {
  ok: 'Ready', check: 'Check', duplicate: 'Already imported', clash: 'Clash', fix: 'Needs fixing', unparsed: 'Not understood',
};
const TYPE_LABEL = { diet: 'Meal', sets: 'Workout', weight: 'Weight' };
const MEALS = ['', 'Breakfast', 'Lunch', 'Dinner', 'Snack'];
const EFFORTS = ['', 'Good', 'OK', 'Difficult', 'Very difficult'];

// `dirty` = you've edited or (un)ticked rows since the last parse.
// source: 'notes' | 'csv'. csv = { fileName, text, headers, sample, type, cols, rowCount, error } for the chosen file.
const state = { source: 'notes', mode: 'mixed', year: String(DEFAULT_YEAR), text: '', csv: null,
  rows: null, stats: null, editing: null, draft: null, dirty: false };
let root;
let onClose;
let isOpen = false;
let footerBtn = null;

export function open(el, close, source = 'notes') {
  root = el;
  onClose = close;
  isOpen = true;
  // Switching between notes and CSV starts a fresh preview (ask first if it has edits).
  if (source !== state.source && (!state.rows || okToDiscard())) {
    Object.assign(state, { source, rows: null, stats: null, editing: null, draft: null, dirty: false });
  }
  // Data may have changed since the preview was made (e.g. imported or restored
  // elsewhere), so recheck "already imported" and clashes before showing it again.
  if (state.rows) reconcile(state.rows, current());
  render();
}

const current = () => Object.fromEntries(TYPES.map((t) => [t, store.getAll(t)]));

/** Re-reading the note throws away preview edits, so ask first if there are any. */
function okToDiscard() {
  if (!state.rows || !state.dirty) return true;
  const what = state.source === 'csv' ? 'file' : 'note';
  return confirm(`This reads the ${what} again from scratch and discards your changes to the preview. Continue?`);
}

function render() {
  root.replaceChildren(
    h('div', { class: 'row imp-head' },
      h('button', { class: 'btn', onclick: () => { isOpen = false; onClose(); } }, '‹ Back'),
      h('h2', { class: 'imp-title grow' }, state.source === 'csv' ? 'Import a spreadsheet (CSV)' : 'Import from Apple Notes')),
    state.source === 'csv' ? fileCard() : inputCard(),
    state.rows ? previewCard() : null,
  );
}

// ---------------------------------------------------------------- paste box

function inputCard() {
  return h('section', { class: 'card' },
    h('p', { class: 'muted small' },
      'In Apple Notes, open the note, tap Select All, then Copy. Paste it below. Nothing is saved until you tap Import.'),
    h('div', { class: 'seg wrap' }, MODES.map(([id, label]) =>
      h('button', { class: state.mode === id ? 'on' : '', 'aria-pressed': String(state.mode === id),
        onclick: () => {
          if (state.mode === id) return;
          if (!okToDiscard()) { render(); return; }
          state.mode = id;
          reparse();
        } }, label))),
    h('label', { class: 'field inline' }, 'Year for dates without one',
      h('input', { type: 'text', inputmode: 'numeric', value: state.year, class: 'year',
        onchange: (e) => {
          if (!okToDiscard()) { render(); return; } // render() puts the old year back
          state.year = e.target.value.trim();
          reparse();
        } })),
    h('textarea', { class: 'paste', rows: 10, placeholder: 'Paste your note here', 'aria-label': 'Note text',
      value: state.text, oninput: (e) => { state.text = e.target.value; } }),
    h('div', { class: 'row' },
      h('button', { class: 'btn primary grow', onclick: preview }, state.rows ? 'Preview again' : 'Preview'),
      state.text && h('button', { class: 'btn', onclick: () => {
        if (!okToDiscard()) return;
        Object.assign(state, { text: '', rows: null, dirty: false });
        render();
      } }, 'Clear')));
}

function validYear() {
  const y = Number(state.year);
  return Number.isInteger(y) && y >= 2000 && y <= 2100 ? y : null;
}

function preview() {
  if (!state.text.trim()) { toast('Paste some note text first'); return; }
  if (!validYear()) { toast('Enter a year like 2026'); return; }
  if (!okToDiscard()) return;
  reparse();
  root.querySelector('.imp-preview')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/** Parse again (after a mode, year or text change). Clears earlier edits. */
function reparse() {
  if (!state.text.trim() || !validYear()) { render(); return; }
  const { rows, stats } = parseNotes(state.text, { mode: state.mode, year: validYear() });
  reconcile(rows, current());
  Object.assign(state, { rows, stats, editing: null, draft: null, dirty: false });
  render();
}

// ---------------------------------------------------------------- CSV file

function fileCard() {
  const c = state.csv;
  // Same picker as Restore: a real <label> opens the iOS picker natively, and no
  // `accept` filter, because iOS can grey out .csv files.
  const picker = h('label', { class: 'btn wide file-btn' + (c ? '' : ' primary') }, c ? 'Choose another file' : 'Choose CSV file',
    h('input', { type: 'file', class: 'visually-hidden', onchange: (e) => { readFile(e.target.files[0]); e.target.value = ''; } }));
  const kids = [h('p', { class: 'muted small' },
    'One kind of record per file: workouts, meals or weigh-ins, with column names in the first row. '
    + 'Excel or Numbers? Export as CSV first. Nothing is saved until you tap Import.')];
  if (c && c.error) kids.push(h('p', { class: 'error' }, c.error));
  if (c && !c.error) {
    kids.push(h('div', {}, h('strong', {}, c.fileName), h('span', { class: 'muted small' }, ` · ${c.rowCount} row${c.rowCount === 1 ? '' : 's'}`)),
      h('div', { class: 'muted small' }, 'This file has'),
      h('div', { class: 'seg wrap' }, Object.entries(TYPE_LABELS).map(([t, label]) =>
        h('button', { class: c.type === t ? 'on' : '', 'aria-pressed': String(c.type === t),
          onclick: () => { if (c.type === t || !okToDiscard()) return; c.type = t; c.cols = null; reparseCSV(); } }, label))),
      c.type ? columnsView(c) : h('p', { class: 'imp-why small' }, 'Couldn’t tell from the column names. Choose what this file has.'));
  }
  kids.push(picker);
  return h('section', { class: 'card' }, ...kids);
}

/** Each column name with what it's read as. Change one to fix a wrong guess. */
function columnsView(c) {
  const fields = FIELDS[c.type];
  return h('div', { class: 'imp-cols' },
    h('div', { class: 'muted small' }, 'Columns'),
    ...c.headers.map((name, i) => h('label', { class: 'field inline' },
      h('span', { class: 'grow' }, name || `Column ${i + 1}`, c.sample[i] ? h('span', { class: 'muted block' }, `e.g. ${c.sample[i]}`) : null),
      h('select', { 'aria-label': `Column ${name || i + 1} is`,
        onchange: (e) => {
          if (!okToDiscard()) { render(); return; }
          const f = e.target.value;
          c.cols = c.cols.map((x, j) => (j === i ? f : x === f ? '' : x)); // one column per field
          reparseCSV();
        } },
      h('option', { value: '', selected: c.cols[i] ? null : true }, 'Ignore'),
      ...Object.entries(fields).map(([f, label]) => h('option', { value: f, selected: c.cols[i] === f ? true : null }, label))))));
}

async function readFile(file) {
  if (!file) return;
  if (!okToDiscard()) return;
  let text;
  try { text = await file.text(); } catch { text = null; }
  state.csv = { fileName: file.name, text };
  if (text == null) state.csv.error = 'Couldn’t read that file. Try choosing it again.';
  reparseCSV();
  root.querySelector('.imp-preview')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/** Read the chosen file again with its type and columns. Clears earlier edits. */
function reparseCSV() {
  const c = state.csv;
  Object.assign(state, { rows: null, stats: null, editing: null, draft: null, dirty: false });
  if (!c || c.text == null) { render(); return; }
  const out = parseCSVImport(c.text, { type: c.type, cols: c.cols, year: validYear() || DEFAULT_YEAR });
  if (out.error) { c.error = out.error; render(); return; }
  c.error = '';
  Object.assign(c, { headers: out.headers, sample: out.sample, type: out.type, cols: out.cols, rowCount: out.stats.lines });
  if (out.type) {
    reconcile(out.rows, current());
    Object.assign(state, { rows: out.rows, stats: out.stats });
  }
  render();
}

// ---------------------------------------------------------------- preview

function previewCard() {
  const rows = state.rows;
  const count = (s) => rows.filter((r) => rowStatus(r) === s).length;
  const parts = Object.keys(STATUS).map((s) => [s, count(s)]).filter(([, n]) => n).map(([s, n]) => `${n} ${STATUS[s].toLowerCase()}`);

  footerBtn = h('button', { class: 'btn primary grow', onclick: commit });
  updateFooter();
  return h('section', { class: 'card imp-preview' },
    h('h2', {}, 'Preview'),
    state.source === 'csv'
      ? h('div', {}, `${rows.length} rows: ${parts.join(', ')}.`)
      : h('div', {}, `${rows.length} rows from ${state.stats.lines} lines: ${parts.join(', ')}.`),
    h('div', { class: 'muted small' }, state.source === 'csv'
      ? 'Tap Edit to fix a row; untick rows you don’t want.'
      : `${state.stats.context} lines were used as dates or exercise names. Tap Edit to fix a row; untick rows you don’t want.`),
    rows.length ? h('ul', { class: 'imp-list' }, rows.map(rowView)) : h('p', { class: 'muted' }, 'Nothing found to import.'),
    h('div', { class: 'imp-footer row' }, footerBtn));
}

/** Refresh just the Import button. Ticking a box calls only this, not a full redraw,
 *  so long notes (1,000+ rows) stay quick to work through. */
function updateFooter() {
  if (!footerBtn) return;
  const n = state.rows.filter(isIncluded).length;
  footerBtn.disabled = n === 0;
  footerBtn.textContent = n ? `Import ${n} row${n > 1 ? 's' : ''}` : 'Nothing ticked';
}

function summary(r) {
  if (!r.type) return ['Not understood', '']; // no record to describe
  const x = r.rec;
  const when = x.date ? fmtShort(x.date) : 'No date';
  if (r.type === 'sets') {
    return [`${when} · ${x.exercise || 'No exercise'} · set ${x.set_no || '?'}`,
      `${x.weight_kg ?? '?'} kg × ${x.reps ?? '?'}${x.warmup ? ' · warm-up' : ''}${x.effort ? ` · ${x.effort}` : ''}${x.note ? ` · ${x.note}` : ''}`];
  }
  if (r.type === 'diet') {
    const n = [x.kcal != null && `${x.kcal} kcal`, x.protein_g != null && `P ${x.protein_g}`,
      x.carbs_g != null && `C ${x.carbs_g}`, x.fat_g != null && `F ${x.fat_g}`].filter(Boolean).join(' · ');
    return [`${when} · ${x.meal || 'No meal time'}`, `${x.description}${n ? ` · ${n}` : ''}`];
  }
  return [when, `${x.kg ?? '?'} kg${r.fromLb ? ` (from ${r.fromLb} lb)` : ''}`];
}

function rowView(r) {
  const st = rowStatus(r);
  const locked = st === 'fix' || st === 'unparsed';
  const [line1, line2] = summary(r);
  const why = st === 'duplicate' ? ['Already on this phone, so skipped unless you tick it']
    : st === 'clash' ? [r.clash]
      : [...problems(r).filter((p) => r.type), ...r.reasons];
  if (st === 'unparsed') why.unshift(...problems(r));

  return h('li', { class: `imp-row st-${st}` },
    h('label', { class: 'imp-check' },
      h('input', { type: 'checkbox', checked: isIncluded(r) ? true : null, disabled: locked ? true : null,
        'aria-label': `Include line ${r.line}`,
        onchange: (e) => { r.include = e.target.checked; state.dirty = true; updateFooter(); } })),
    h('div', { class: 'grow imp-body' },
      h('div', { class: 'imp-meta' },
        h('span', { class: `badge b-${st}` }, STATUS[st]),
        r.type && h('span', { class: 'muted small' }, TYPE_LABEL[r.type])),
      h('div', { class: 'imp-main' }, line1),
      line2 && h('div', {}, line2),
      why.length > 0 && h('div', { class: 'imp-why small' }, why.join('. ')),
      h('div', { class: 'muted small' }, `Line ${r.line}: ${r.source}`),
      state.editing === r.key ? editor(r) : h('button', { class: 'link', onclick: () => startEdit(r) }, 'Edit')));
}

// ---------------------------------------------------------------- editing a row

function blankRec(type, r) {
  const date = (r.rec && r.rec.date) || '';
  if (type === 'diet') return { date, meal: '', description: r.source, kcal: null, protein_g: null, carbs_g: null, fat_g: null, note: '' };
  if (type === 'sets') return { date, exercise: '', set_no: 0, weight_kg: null, reps: null, warmup: false, effort: '', note: '' };
  return { date, kg: null };
}

function startEdit(r) {
  const type = r.type || 'diet';
  state.editing = r.key;
  state.draft = { type, ...(r.type ? { ...r.rec } : blankRec(type, r)) };
  render();
}

function editor(r) {
  const d = state.draft;
  const text = (label, key, attrs = {}) => h('label', { class: 'field' }, label,
    h('input', { type: 'text', value: d[key] ?? '', ...attrs, oninput: (e) => { d[key] = e.target.value; } }));
  const numF = (label, key) => text(label, key, { inputmode: 'decimal' });
  const select = (label, key, options) => h('label', { class: 'field' }, label,
    h('select', { onchange: (e) => { d[key] = e.target.value; } },
      options.map((o) => h('option', { value: o, selected: (d[key] || '') === o ? true : null }, o || '—'))));

  const typeSelect = h('label', { class: 'field' }, 'This line is a',
    h('select', { onchange: (e) => { state.draft = { type: e.target.value, ...blankRec(e.target.value, { rec: d, source: r.source }) }; render(); } },
      Object.entries(TYPE_LABEL).map(([t, label]) => h('option', { value: t, selected: d.type === t ? true : null }, label))));

  const fields = [];
  if (d.type === 'diet') {
    fields.push(select('Meal', 'meal', MEALS), text('Description', 'description'),
      h('div', { class: 'grid4' }, numF('kcal', 'kcal'), numF('Protein g', 'protein_g'), numF('Carbs g', 'carbs_g'), numF('Fat g', 'fat_g')),
      text('Note', 'note'));
  } else if (d.type === 'sets') {
    fields.push(text('Exercise', 'exercise'),
      h('div', { class: 'grid4' }, numF('kg', 'weight_kg'), numF('Reps', 'reps')),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: d.warmup ? true : null,
        onchange: (e) => { d.warmup = e.target.checked; } }), 'Warm-up'),
      select('Effort', 'effort', EFFORTS), text('Note', 'note'));
  } else {
    fields.push(numF('Weight (kg)', 'kg'));
  }

  return h('div', { class: 'imp-edit' },
    typeSelect,
    h('label', { class: 'field' }, 'Date',
      h('input', { type: 'date', value: d.date || '', onchange: (e) => { d.date = e.target.value; } })),
    ...fields,
    h('div', { class: 'row' },
      h('button', { class: 'btn primary grow', onclick: () => saveEdit(r) }, 'Done'),
      h('button', { class: 'btn', onclick: () => { state.editing = null; state.draft = null; render(); } }, 'Cancel')));
}

function saveEdit(r) {
  const { type, ...d } = state.draft;
  // Typed numbers must be valid: never turn "abc" into a blank silently.
  const numKeys = { diet: ['kcal', 'protein_g', 'carbs_g', 'fat_g'], sets: ['weight_kg', 'reps'], weight: ['kg'] }[type];
  for (const k of numKeys) {
    if (d[k] == null || d[k] === '') { d[k] = null; continue; }
    const n = num(d[k]);
    if (n == null || n < 0) { toast('Numbers only, please (or leave it blank)'); return; }
    d[k] = n;
  }
  if (type === 'weight' && d.kg != null) d.kg = Math.round(d.kg * 10) / 10;
  if (type === 'sets') d.exercise = String(d.exercise || '').trim().replace(/\s+/g, ' ');
  if (type === 'diet') d.description = String(d.description || '').trim();

  Object.assign(r, { type, rec: d, reasons: [], include: null, fromLb: null });
  state.editing = null;
  state.draft = null;
  state.dirty = true;
  reconcile(state.rows, current());
  const left = problems(r);
  if (left.length) toast(`Still needed: ${left[0].replace(/ \(.*\)$/, '')}`);
  render();
}

// ---------------------------------------------------------------- import

function commit() {
  const chosen = state.rows.filter(isIncluded);
  // One weigh-in per day: don't let two ticked rows fight over a date.
  const weightDates = chosen.filter((r) => r.type === 'weight').map((r) => r.rec.date);
  const twice = weightDates.find((d, i) => weightDates.indexOf(d) !== i);
  if (twice) { toast(`Two weights are ticked for ${fmtShort(twice)}. Untick one`); return; }

  const by = { diet: [], sets: [], weight: [] };
  chosen.forEach((r) => by[r.type].push(toRecord(r)));

  // Remember exactly what this import changes, so Undo can reverse it.
  const snapshot = { source: state.source, text: state.text, csv: state.csv, rows: state.rows, stats: state.stats, dirty: state.dirty };
  const added = { diet: [], sets: [], weight: [] };
  const replaced = []; // weigh-ins overwritten by a ticked clash: { id, kg }
  const ids = (saved) => (saved || []).map((r) => r.id);
  if (by.diet.length) added.diet = ids(store.addMany('diet', by.diet));
  if (by.sets.length) {
    added.sets = ids(store.addMany('sets', by.sets));
    store.replaceAll('sets', renumberSets(store.getAll('sets')));
  }
  for (const w of by.weight) {
    const existing = store.getAll('weight').find((x) => x.date === w.date);
    if (existing) { // ticked clash = replace
      replaced.push({ id: existing.id, kg: existing.kg });
      store.update('weight', existing.id, { kg: w.kg });
    } else {
      const saved = store.add('weight', w);
      if (saved) added.weight.push(saved.id);
    }
  }
  const msg = [by.diet.length && `${by.diet.length} meals`, by.sets.length && `${by.sets.length} sets`,
    by.weight.length && `${by.weight.length} weigh-ins`].filter(Boolean).join(', ');
  Object.assign(state, { text: '', csv: null, rows: null, stats: null, editing: null, draft: null, dirty: false });
  render();
  window.scrollTo({ top: 0 });
  toast(`Imported ${msg}`, () => undoImport(added, replaced, snapshot), 10000);
}

/** Remove exactly what an import added, put back replaced weigh-ins, and restore the preview. */
function undoImport(added, replaced, snapshot) {
  for (const t of TYPES) {
    const gone = new Set(added[t]);
    if (gone.size) store.replaceAll(t, store.getAll(t).filter((r) => !gone.has(r.id)));
  }
  if (added.sets.length) store.replaceAll('sets', renumberSets(store.getAll('sets')));
  replaced.forEach((w) => store.update('weight', w.id, { kg: w.kg }));
  Object.assign(state, snapshot, { editing: null, draft: null });
  reconcile(state.rows, current());
  if (isOpen) render();
  toast('Import undone. Your preview is back');
}
