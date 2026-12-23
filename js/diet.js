// Diet tab: log meals, daily totals, recent-meal chips, edit/delete.
// calories and macros are optional; totals only count meals that have numbers.

import { h, todayISO, dateBar, calendar, num, fmtNum, fmtDate, toast, onNewDay } from './util.js';
import * as store from './storage.js';

const MEALS = ['Breakfast', 'Lunch', 'Dinner', 'Snack'];

function mealByTime() {
  const hr = new Date().getHours();
  if (hr < 11) return 'Breakfast';
  if (hr < 15) return 'Lunch';
  if (hr < 17) return 'Snack';
  if (hr < 21) return 'Dinner';
  return 'Snack';
}

const blank = () => ({ description: '', kcal: '', protein_g: '', carbs_g: '', fat_g: '', note: '' });
const state = { date: todayISO(), meal: mealByTime(), editingId: null, showNote: false, draft: blank() };

let root;
export function init(el) {
  root = el;
  render();
  onNewDay((prev, today) => {
    if (state.date !== prev || state.editingId) return; // keep backdated dates and open edits
    state.date = today;
    state.meal = mealByTime();
    render();
  });
}
export function refresh() {
  // The entry being edited may have gone (e.g. replaced by a restore): leave edit mode.
  if (state.editingId && !store.getAll('diet').some((r) => r.id === state.editingId)) resetForm();
  render();
}

function render() {
  const all = store.getAll('diet');
  const day = all.filter((r) => r.date === state.date);
  const onDate = (d) => { state.date = d; state.editingId = null; render(); };
  root.replaceChildren(
    dateBar(state.date, onDate),
    calendar(state.date, (iso) => all.some((r) => r.date === iso), onDate),
    totalsCard(day),
    formCard(all),
    listCard(day),
    historyCard(all),
  );
}

function totalsCard(day) {
  const sum = (k) => day.reduce((s, r) => s + (r[k] || 0), 0);
  const missing = day.filter((r) => r.kcal == null).length;
  let status = 'Nothing logged yet';
  if (day.length) status = missing ? `${missing} of ${day.length} meals have no calories` : `${day.length} meals`;
  return h('section', { class: 'card' },
    h('div', { class: 'big' }, fmtNum(sum('kcal')) || '0', h('span', { class: 'unit' }, ' kcal')),
    h('div', { class: 'muted' },
      `Protein ${fmtNum(sum('protein_g')) || 0} g · Carbs ${fmtNum(sum('carbs_g')) || 0} g · Fat ${fmtNum(sum('fat_g')) || 0} g`),
    h('div', { class: 'muted small' }, status),
  );
}

/** Most recent distinct meals for one-tap re-adding. Ordered by meal DATE (newest
 *  first), then by most recently saved, so a bulk import of old notes doesn't
 *  push today's meals out of the chips. */
function recentMeals(all) {
  const seen = new Set();
  const out = [];
  const ordered = all.map((r, i) => ({ r, i }))
    .sort((a, b) => b.r.date.localeCompare(a.r.date) || b.i - a.i)
    .map((x) => x.r);
  for (const r of ordered) {
    const k = r.description.trim().toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(r);
    if (out.length >= 8) break;
  }
  return out;
}

function formCard(all) {
  const d = state.draft;
  const numField = (label, key) => h('label', { class: 'field' }, label,
    h('input', { type: 'text', inputmode: 'decimal', value: d[key], 'aria-label': label,
      oninput: (e) => { d[key] = e.target.value; } }));

  const chips = recentMeals(all);

  return h('section', { class: 'card' },
    h('h2', {}, state.editingId ? 'Edit meal' : 'Add meal'),
    h('div', { class: 'seg' }, MEALS.map((m) =>
      h('button', { class: state.meal === m ? 'on' : '', 'aria-pressed': String(state.meal === m),
        onclick: () => { state.meal = state.meal === m ? '' : m; render(); } }, m))),
    h('input', { type: 'text', class: 'wide', placeholder: 'What did you eat?', autocomplete: 'off',
      enterkeyhint: 'done', value: d.description, 'aria-label': 'Description',
      oninput: (e) => { d.description = e.target.value; } }),
    h('div', { class: 'grid4' },
      numField('kcal', 'kcal'), numField('Protein g', 'protein_g'),
      numField('Carbs g', 'carbs_g'), numField('Fat g', 'fat_g')),
    state.showNote
      ? h('input', { type: 'text', class: 'wide', placeholder: 'Note', value: d.note,
          oninput: (e) => { d.note = e.target.value; } })
      : h('button', { class: 'link', onclick: () => { state.showNote = true; render(); } }, '+ note'),
    h('div', { class: 'row' },
      h('button', { class: 'btn primary grow', onclick: save }, state.editingId ? 'Save changes' : 'Add meal'),
      state.editingId && h('button', { class: 'btn', onclick: cancelEdit }, 'Cancel'),
      state.editingId && h('button', { class: 'btn danger', onclick: () => del(state.editingId) }, 'Delete')),
    !state.editingId && chips.length > 0 && h('div', {},
      h('div', { class: 'muted small' }, 'Recent meals (tap to add)'),
      h('div', { class: 'chips' }, chips.map((r) =>
        h('button', { class: 'chip', onclick: () => addFromRecent(r) }, r.description)))),
  );
}

function listCard(day) {
  if (!day.length) return h('div');
  return h('section', { class: 'card' },
    h('h2', {}, 'Logged'),
    h('ul', { class: 'list' }, day.map((r) => {
      const bits = [];
      if (r.kcal != null) bits.push(`${fmtNum(r.kcal)} kcal`);
      if (r.protein_g != null) bits.push(`P ${fmtNum(r.protein_g)}`);
      if (r.carbs_g != null) bits.push(`C ${fmtNum(r.carbs_g)}`);
      if (r.fat_g != null) bits.push(`F ${fmtNum(r.fat_g)}`);
      return h('li', {},
        h('button', { class: 'item', onclick: () => startEdit(r) },
          h('span', { class: 'tag' }, r.meal || '—'),
          h('span', { class: 'grow' }, r.description,
            bits.length ? h('span', { class: 'muted small block' }, bits.join(' · ')) : null,
            r.note ? h('span', { class: 'muted small block' }, r.note) : null)));
    })));
}

/** Last 7 days with meals, newest first, grouped by day (excludes the selected day,
 *  which is already shown in listCard above). */
function historyCard(all) {
  const byDate = new Map();
  all.forEach((r) => {
    if (r.date === state.date) return;
    if (!byDate.has(r.date)) byDate.set(r.date, []);
    byDate.get(r.date).push(r);
  });
  const dates = [...byDate.keys()].sort((a, b) => b.localeCompare(a)).slice(0, 7);
  if (!dates.length) return h('div');
  return h('section', { class: 'card' },
    h('h2', {}, 'History (last 7 days)'),
    dates.map((date) => {
      const rows = byDate.get(date);
      const kcal = rows.reduce((s, r) => s + (r.kcal || 0), 0);
      return h('div', { class: 'hist-day' },
        h('div', { class: 'row between' },
          h('strong', {}, fmtDate(date)),
          h('span', { class: 'muted small' }, `${fmtNum(kcal) || 0} kcal`)),
        h('ul', { class: 'list' }, rows.map((r) => h('li', {},
          h('button', { class: 'item', onclick: () => startEdit(r) },
            h('span', { class: 'tag' }, r.meal || '—'),
            h('span', { class: 'grow' }, r.description))))));
    }));
}

// ---- Actions ----
function save() {
  const d = state.draft;
  const description = d.description.trim();
  if (!description) { toast('Add a description'); return; }
  // Numbers are optional, but anything typed must be a valid number: never drop it silently.
  const nums = {};
  for (const [key, label] of [['kcal', 'kcal'], ['protein_g', 'Protein'], ['carbs_g', 'Carbs'], ['fat_g', 'Fat']]) {
    const raw = d[key].trim();
    const n = num(raw);
    if (raw && (n == null || n < 0)) { toast(`${label} must be a number (or leave it blank)`); return; }
    nums[key] = n;
  }
  const rec = { date: state.date, meal: state.meal, description, ...nums, note: d.note.trim() };
  if (state.editingId) {
    if (!store.update('diet', state.editingId, rec)) { toast('That meal no longer exists'); resetForm(); render(); return; }
  } else {
    store.add('diet', rec);
  }
  resetForm();
  render();
}

function addFromRecent(r) {
  const saved = store.add('diet', {
    date: state.date, meal: state.meal, description: r.description,
    kcal: r.kcal, protein_g: r.protein_g, carbs_g: r.carbs_g, fat_g: r.fat_g, note: '',
  });
  render();
  if (saved) toast(`Added “${r.description}”`, () => { store.remove('diet', saved.id); render(); });
}

function startEdit(r) {
  state.editingId = r.id;
  state.date = r.date;
  state.meal = r.meal || '';
  state.showNote = !!r.note;
  state.draft = {
    description: r.description, kcal: fmtNum(r.kcal), protein_g: fmtNum(r.protein_g),
    carbs_g: fmtNum(r.carbs_g), fat_g: fmtNum(r.fat_g), note: r.note || '',
  };
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function cancelEdit() { resetForm(); render(); }

function del(id) {
  const removed = store.remove('diet', id);
  resetForm();
  render();
  if (removed) toast('Meal deleted', () => { // Undo: put the same record back
    const all = store.getAll('diet'); all.push(removed); store.replaceAll('diet', all); render();
  });
}

function resetForm() {
  state.editingId = null; state.draft = blank(); state.showNote = false; state.meal = state.meal || mealByTime();
}
