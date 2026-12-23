// Workouts tab: one flat record per set.
// Set record: { id, date, exercise, set_no, weight_kg, reps, warmup, effort, note }
//
// The form is built once and updated in place (not re-rendered), so the keyboard
// and focus are never lost while you tap between fields.

import { h, todayISO, dateBar, calendar, num, fmtNum, fmtDate, toast, onNewDay } from './util.js';
import * as store from './storage.js';
import * as timer from './timer.js';
import { norm } from './records.js';

const EFFORTS = ['Good', 'OK', 'Difficult', 'Very difficult'];
const WEIGHT_STEP = 2.5;

const state = {
  date: todayISO(), exercise: '', weight: '', reps: '', warmup: false,
  effort: '', note: '', showNote: false, editingId: null,
  view: 'log', // 'log' | 'history'
  manageExercises: false,
};

// Exercises expanded (showing every set) in today's log; collapsed by default to one summary line.
const expandedToday = new Set();

// Sets are optional: the main record of "I worked out today" is this session
// marker (date + optional note), one per day, like a weigh-in. Draft kept
// separately from `state` since it's unrelated to the set form.
const sessionDraft = { note: '', showNote: false };
const sessionFor = (date) => store.getAll('sessions').find((r) => r.date === date);

// Exercise names match exactly after tidying: norm() lowercases, trims and collapses spaces.
const tidy = (s) => s.trim().replace(/\s+/g, ' ');

const allSets = () => store.getAll('sets');
const inGroup = (r, date, ex) => r.date === date && norm(r.exercise) === norm(ex);
const bySetNo = (a, b) => a.set_no - b.set_no;
const setsFor = (date, ex) => allSets().filter((r) => inGroup(r, date, ex)).sort(bySetNo);

/** Most recent earlier session of this exercise (before the selected date). */
function lastSession(ex) {
  if (!ex) return null;
  const prior = allSets().filter((r) => norm(r.exercise) === norm(ex) && r.date < state.date);
  if (!prior.length) return null;
  const date = prior.reduce((m, r) => (r.date > m ? r.date : m), '');
  return { date, sets: prior.filter((r) => r.date === date).sort(bySetNo) };
}

/** Distinct exercise names, most recently used first. */
function exerciseNames() {
  const seen = new Set();
  const out = [];
  [...allSets()].sort((a, b) => b.date.localeCompare(a.date)).forEach((r) => {
    const k = norm(r.exercise);
    if (!seen.has(k)) { seen.add(k); out.push(r.exercise); }
  });
  return out;
}

// ---- Pre-fill: set N copies a source session's set N (incl. its warm-up flag).
// Once past the end of the source session (or with no history), repeat today's latest set.
// Defaults to the last earlier session; pass `sourceSets` to copy a specific one instead
// (used to copy an exercise from the History page).
function prefill(sourceSets) {
  const today = setsFor(state.date, state.exercise);
  const source = sourceSets || lastSession(state.exercise)?.sets;
  const fromSource = source && source[today.length];
  const src = fromSource || today[today.length - 1] || null;
  state.weight = src ? fmtNum(src.weight_kg) : '';
  state.reps = src ? fmtNum(src.reps) : '';
  state.warmup = !!(fromSource && fromSource.warmup);
  state.effort = '';
  state.note = '';
  state.showNote = false;
}

// ---- UI (built once) ----
const el = {};

export function init(root) {
  el.exList = h('datalist', { id: 'exercise-list' });
  el.exInput = h('input', { type: 'text', class: 'wide', list: 'exercise-list', placeholder: 'Exercise',
    autocomplete: 'off', autocapitalize: 'none', 'aria-label': 'Exercise',
    onchange: (e) => {
      const v = tidy(e.target.value);
      // While editing a set, renaming the exercise must not cancel the edit.
      if (state.editingId) { state.exercise = v; renderLast(); return; }
      if (v !== state.exercise) selectExercise(v);
    } });
  el.chips = h('div', { class: 'chips' });
  el.manageBtn = h('button', { class: 'link', onclick: () => { state.manageExercises = !state.manageExercises; renderChips(); } });
  el.manageList = h('ul', { class: 'list' });
  el.last = h('div', { class: 'last' });
  el.weight = h('input', { type: 'text', inputmode: 'decimal', 'aria-label': 'Weight in kg',
    oninput: (e) => { state.weight = e.target.value; } });
  el.reps = h('input', { type: 'text', inputmode: 'numeric', 'aria-label': 'Reps',
    oninput: (e) => { state.reps = e.target.value; } });
  el.warmup = h('button', { class: 'toggle', onclick: () => { state.warmup = !state.warmup; syncFields(); } }, 'Warm-up');
  el.efforts = EFFORTS.map((name) => h('button', {
    onclick: () => { state.effort = state.effort === name ? '' : name; syncFields(); },
  }, name));
  el.noteBtn = h('button', { class: 'link', onclick: () => { state.showNote = true; syncFields(); el.note.focus(); } }, '+ note');
  el.note = h('input', { type: 'text', class: 'wide', placeholder: 'Note', 'aria-label': 'Note',
    oninput: (e) => { state.note = e.target.value; } });
  el.formTitle = h('h2', {});
  el.logBtn = h('button', { class: 'btn primary grow', onclick: logSet }, 'Log set');
  el.againBtn = h('button', { class: 'btn', onclick: sameAgain }, 'Same again');
  el.cancelBtn = h('button', { class: 'btn', onclick: cancelEdit }, 'Cancel');
  el.delBtn = h('button', { class: 'btn danger', onclick: () => deleteSet(state.editingId) }, 'Delete');
  el.today = h('div');

  const stepper = (label, input, onStep) => h('div', { class: 'stepper' },
    h('div', { class: 'muted small' }, label),
    h('div', { class: 'row tight' },
      h('button', { class: 'btn icon', 'aria-label': `Decrease ${label}`, onclick: () => onStep(-1) }, '−'),
      input,
      h('button', { class: 'btn icon', 'aria-label': `Increase ${label}`, onclick: () => onStep(1) }, '+')));

  const step = (key, input, size) => (dir) => {
    const cur = num(input.value) ?? 0;
    const next = Math.max(0, Math.round((cur + dir * size) * 100) / 100);
    state[key] = fmtNum(next);
    input.value = state[key];
  };

  el.form = h('section', { class: 'card' },
    el.formTitle,
    el.exInput, el.exList, el.chips, el.manageBtn, el.manageList,
    el.last,
    h('div', { class: 'grid2' },
      stepper('kg', el.weight, step('weight', el.weight, WEIGHT_STEP)),
      stepper('reps', el.reps, step('reps', el.reps, 1))),
    h('div', { class: 'seg wrap' }, el.efforts),
    h('div', { class: 'row' }, el.warmup, el.noteBtn),
    el.note,
    h('div', { class: 'row' }, el.logBtn, el.againBtn, el.cancelBtn, el.delBtn));

  el.dateSlot = h('div');
  el.calSlot = h('div');
  el.historyList = h('div');
  el.sessionWrap = h('div');
  el.views = ['log', 'history'].map((v) => h('button', { onclick: () => setView(v) },
    v === 'log' ? 'Log' : 'History'));
  el.logView = h('div', {}, el.dateSlot, el.sessionWrap, el.form, el.today);
  el.history = h('div', {}, el.calSlot, el.historyList);
  root.replaceChildren(h('div', { class: 'seg view-switch' }, el.views), el.logView, el.history);
  renderDate();
  refresh();

  onNewDay((prev, today) => {
    if (state.date !== prev || state.editingId) return; // keep backdated dates and open edits
    onDate(today);
    renderDate();
  });
}

function renderDate() {
  el.dateSlot.replaceChildren(dateBar(state.date, onDate));
}

export function refresh() {
  // The set being edited may have gone (e.g. replaced by a restore): leave edit mode.
  if (state.editingId && !allSets().some((s) => s.id === state.editingId)) {
    state.editingId = null;
    prefill();
  }
  renderChips();
  renderLast();
  renderToday();
  renderSession();
  syncFields();
  renderView();
}

// ---- Log | History switch ----
function setView(v) {
  state.view = v;
  renderView();
  window.scrollTo(0, 0);
}

function renderView() {
  el.views.forEach((b, i) => {
    const on = state.view === (i === 0 ? 'log' : 'history');
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on);
  });
  el.logView.hidden = state.view !== 'log';
  el.history.hidden = state.view !== 'history';
  if (state.view === 'history') renderHistory();
}

/** Quick-reference calendar shown in History: tapping a day jumps to it in Log, same as tapping its card. */
function renderCalendar() {
  const hasRecord = (iso) => allSets().some((r) => r.date === iso) || store.getAll('sessions').some((r) => r.date === iso);
  el.calSlot.replaceChildren(calendar(state.date, hasRecord, (iso) => { onDate(iso); renderDate(); setView('log'); }));
}

function renderSession() {
  const s = sessionFor(state.date);
  if (s) {
    el.sessionWrap.replaceChildren(h('section', { class: 'card' },
      h('div', { class: 'row between' },
        h('div', {}, h('strong', {}, 'Workout logged'),
          s.note ? h('span', { class: 'muted small block' }, s.note) : null),
        h('button', { class: 'btn danger', onclick: () => deleteSession(s.id) }, 'Delete'))));
    return;
  }
  el.sessionWrap.replaceChildren(h('section', { class: 'card' },
    h('p', { class: 'muted small' }, 'No sets needed — this just marks the day as a workout day.'),
    h('div', { class: 'row' },
      h('button', { class: 'btn wide', onclick: logSession }, 'Log workout'),
      !sessionDraft.showNote && h('button', { class: 'link', onclick: () => { sessionDraft.showNote = true; renderSession(); } }, '+ note')),
    sessionDraft.showNote && h('input', { type: 'text', class: 'wide', placeholder: 'Note', value: sessionDraft.note,
      oninput: (e) => { sessionDraft.note = e.target.value; } })));
}

function logSession() {
  store.add('sessions', { date: state.date, note: sessionDraft.note.trim() });
  sessionDraft.note = '';
  sessionDraft.showNote = false;
  renderSession();
  toast('Workout logged');
}

function deleteSession(id) {
  const removed = store.remove('sessions', id);
  renderSession();
  if (removed) toast('Workout day removed', () => {
    const all = store.getAll('sessions'); all.push(removed); store.replaceAll('sessions', all); renderSession();
  });
}

function onDate(d) {
  state.date = d;
  state.editingId = null;
  prefill();
  refresh();
}

function selectExercise(name) {
  state.exercise = tidy(name);
  el.exInput.value = state.exercise;
  state.editingId = null;
  prefill();
  refresh();
}

/** From History: log this exercise again today, pre-filled from that day's sets. */
function copyExerciseToToday(name, sets) {
  state.date = todayISO();
  state.exercise = tidy(name);
  el.exInput.value = state.exercise;
  state.editingId = null;
  prefill(sets);
  renderDate();
  refresh();
  setView('log');
  el.form.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

/** Push `state` into the form controls. */
function syncFields() {
  el.weight.value = state.weight;
  el.reps.value = state.reps;
  el.note.value = state.note;
  el.warmup.classList.toggle('on', state.warmup);
  el.warmup.setAttribute('aria-pressed', state.warmup);
  el.efforts.forEach((b, i) => {
    const on = state.effort === EFFORTS[i];
    b.className = on ? `on e${i}` : '';
    b.setAttribute('aria-pressed', on);
  });
  el.note.hidden = !state.showNote;
  el.noteBtn.hidden = state.showNote;
  const editing = !!state.editingId;
  el.formTitle.textContent = editing ? 'Edit set' : 'Log a set';
  el.logBtn.textContent = editing ? 'Save changes' : 'Log set';
  el.cancelBtn.hidden = !editing;
  el.delBtn.hidden = !editing;
  el.againBtn.hidden = editing;
  el.againBtn.disabled = !setsFor(state.date, state.exercise).length;
}

function renderChips() {
  const names = exerciseNames();
  el.exList.replaceChildren(...names.map((n) => h('option', { value: n })));

  el.manageBtn.textContent = state.manageExercises ? 'Done' : 'Edit names';
  el.manageBtn.hidden = !names.length;
  el.chips.hidden = state.manageExercises;
  el.manageList.hidden = !state.manageExercises;

  if (state.manageExercises) {
    el.manageList.replaceChildren(...names.map((n) => h('li', {},
      h('div', { class: 'item between' },
        h('span', { class: 'grow' }, n),
        h('div', { class: 'row tight' },
          h('button', { class: 'btn', onclick: () => renameExercise(n) }, 'Rename'),
          h('button', { class: 'btn danger', onclick: () => deleteExercise(n) }, 'Delete'))))));
    return;
  }
  el.chips.replaceChildren(...names.slice(0, 6).map((n) =>
    h('button', { class: norm(n) === norm(state.exercise) ? 'chip on' : 'chip', onclick: () => selectExercise(n) }, n)));
}

/** Rename an exercise on every set that has it. */
function renameExercise(name) {
  const next = prompt('Rename exercise', name);
  if (next == null) return; // cancelled
  const tidied = tidy(next);
  if (!tidied) { toast("Name can't be empty"); return; }
  if (tidied === name) return;
  const all = allSets();
  let count = 0;
  all.forEach((r) => { if (norm(r.exercise) === norm(name)) { r.exercise = tidied; count++; } });
  store.replaceAll('sets', all);
  if (norm(state.exercise) === norm(name)) { state.exercise = tidied; el.exInput.value = tidied; }
  refresh();
  toast(`Renamed ${count} set${count === 1 ? '' : 's'} to "${tidied}"`);
}

/** Delete an exercise and every set logged under it. */
function deleteExercise(name) {
  const all = allSets();
  const matching = all.filter((r) => norm(r.exercise) === norm(name));
  if (!matching.length) return;
  const ok = confirm(`Delete "${name}" and its ${matching.length} logged set${matching.length === 1 ? '' : 's'}?\n\nTap Undo right after if you change your mind.`);
  if (!ok) return;
  store.replaceAll('sets', all.filter((r) => norm(r.exercise) !== norm(name)));
  if (matching.some((r) => r.id === state.editingId)) state.editingId = null;
  if (norm(state.exercise) === norm(name)) { state.exercise = ''; el.exInput.value = ''; }
  prefill();
  refresh();
  toast(`"${name}" deleted`, () => {
    store.replaceAll('sets', [...allSets(), ...matching]);
    refresh();
  });
}

function renderLast() {
  const last = lastSession(state.exercise);
  if (!last) {
    el.last.replaceChildren(state.exercise ? h('span', { class: 'muted small' }, 'No earlier session for this exercise') : '');
    return;
  }
  const text = last.sets.map((s) => `${s.warmup ? 'W ' : ''}${fmtNum(s.weight_kg)}×${fmtNum(s.reps)}`).join(', ');
  el.last.replaceChildren(
    h('div', { class: 'muted small' }, `Last session · ${fmtDate(last.date)}`),
    h('div', {}, text));
}

function renderToday() {
  const day = allSets().filter((r) => r.date === state.date);
  if (!day.length) { el.today.replaceChildren(); return; }
  const groups = [];
  day.forEach((r) => {
    let g = groups.find((x) => norm(x.name) === norm(r.exercise));
    if (!g) { g = { name: r.exercise, sets: [] }; groups.push(g); }
    g.sets.push(r);
  });
  el.today.replaceChildren(...groups.map((g) => {
    const sets = g.sets.sort(bySetNo);
    const key = norm(g.name);
    const expanded = expandedToday.has(key);
    return h('section', { class: 'card' },
      h('div', { class: 'row between' },
        h('h2', { class: 'grow' }, g.name),
        h('button', { class: 'link', 'aria-expanded': String(expanded), onclick: () => {
          if (expanded) expandedToday.delete(key); else expandedToday.add(key);
          renderToday();
        } }, expanded ? 'Hide' : 'Show')),
      !expanded ? h('div', { class: 'muted small' }, setsLine(sets)) : null,
      expanded ? h('ul', { class: 'list' }, sets.map((s) =>
        h('li', {}, h('button', { class: 'item', onclick: () => startEdit(s) },
          h('span', { class: 'tag' }, s.set_no),
          h('span', { class: 'grow' },
            `${s.warmup ? 'Warm-up · ' : ''}${fmtNum(s.weight_kg)} kg × ${fmtNum(s.reps)}`,
            (s.effort || s.note)
              ? h('span', { class: 'muted small block' }, [s.effort, s.note].filter(Boolean).join(' · ')) : null))))) : null);
  }));
}

/** One exercise's sets on one line: "47.5×10 · 42.5×8 · 45×8 ×2" (identical
 *  consecutive sets collapsed), warm-ups prefixed "W ". */
export function setsLine(sets) {
  const parts = [];
  sets.forEach((s) => {
    const text = `${s.warmup ? 'W ' : ''}${fmtNum(s.weight_kg)}×${fmtNum(s.reps)}`;
    const prev = parts[parts.length - 1];
    if (prev && prev.text === text) prev.n += 1;
    else parts.push({ text, n: 1 });
  });
  return parts.map((p) => (p.n > 1 ? `${p.text} ×${p.n}` : p.text)).join(' · ');
}

/** Every workout day, newest first: one card per day, one line per exercise.
 *  A day with only a session marker (no sets) shows as "Workout logged". Tapping
 *  the day header opens it in Log view on that date for editing; tapping an
 *  exercise within the day copies it into today's Log instead. */
function renderHistory() {
  renderCalendar();
  const sets = allSets();
  const sessions = store.getAll('sessions');
  const byDate = new Map();
  sets.forEach((r) => {
    if (!byDate.has(r.date)) byDate.set(r.date, []);
    byDate.get(r.date).push(r);
  });
  const dates = new Set([...byDate.keys(), ...sessions.map((r) => r.date)]);
  const sorted = [...dates].sort().reverse();
  if (!sorted.length) {
    el.historyList.replaceChildren(h('p', { class: 'muted' }, 'No workouts yet. Log a set or a workout day and it shows up here.'));
    return;
  }
  el.historyList.replaceChildren(...sorted.map((date) => {
    const daySets = byDate.get(date) || [];
    const session = sessions.find((r) => r.date === date);
    const groups = [];
    daySets.forEach((r) => {
      let g = groups.find((x) => norm(x.name) === norm(r.exercise));
      if (!g) { g = { name: r.exercise, sets: [] }; groups.push(g); }
      g.sets.push(r);
    });
    return h('section', { class: 'card day' },
      h('button', { class: 'item', onclick: () => { onDate(date); renderDate(); setView('log'); } },
        h('strong', { class: 'grow' }, fmtDate(date)),
        h('span', { class: 'muted small' }, groups.length
          ? `${groups.length} exercise${groups.length === 1 ? '' : 's'} · ${daySets.length} set${daySets.length === 1 ? '' : 's'}`
          : 'Workout logged')),
      session && session.note ? h('div', { class: 'muted small' }, session.note) : null,
      groups.length ? h('ul', { class: 'list' }, groups.map((g) => {
        const groupSets = g.sets.sort(bySetNo);
        return h('li', {},
          h('button', { class: 'item', 'aria-label': `Copy ${g.name} to today's log`,
            onclick: () => copyExerciseToToday(g.name, groupSets) },
            h('span', { class: 'grow' }, g.name,
              h('span', { class: 'muted small block' }, setsLine(groupSets))),
            h('span', { class: 'muted small', 'aria-hidden': true }, 'Copy')));
      })) : null);
  }));
}

// ---- Actions ----
function renumber(date, ex) {
  const all = allSets();
  all.filter((r) => inGroup(r, date, ex)).sort(bySetNo).forEach((r, i) => { r.set_no = i + 1; });
  store.replaceAll('sets', all);
}

function logSet() {
  const ex = tidy(el.exInput.value);
  const w = num(el.weight.value);
  const r = num(el.reps.value);
  if (!ex) { toast('Choose an exercise'); return; }
  if (w == null || w < 0) { toast('Enter a weight (0 if none)'); return; }
  if (r == null || r <= 0) { toast('Enter the reps'); return; }
  timer.unlock();

  const rec = {
    date: state.date, exercise: ex, weight_kg: w, reps: r,
    warmup: state.warmup, effort: state.effort, note: state.note.trim(),
  };

  if (state.editingId) {
    const old = allSets().find((s) => s.id === state.editingId);
    if (!old) { toast('That set no longer exists'); state.editingId = null; prefill(); refresh(); return; }
    const moved = !inGroup(old, state.date, ex);
    store.update('sets', state.editingId, moved ? { ...rec, set_no: setsFor(state.date, ex).length + 1 } : rec);
    if (moved) renumber(old.date, old.exercise);
    renumber(state.date, ex);
    state.editingId = null;
    state.exercise = ex;
    prefill();
    toast('Set updated');
  } else {
    store.add('sets', { ...rec, set_no: setsFor(state.date, ex).length + 1 });
    timer.maybeStart();
    state.exercise = ex;
    prefill(); // load the next set from last session (or repeat this one)
  }
  refresh();
}

/** Log a copy of today's latest set for this exercise in one tap. */
function sameAgain() {
  const ex = tidy(el.exInput.value);
  const today = setsFor(state.date, ex);
  if (!today.length) return;
  const last = today[today.length - 1];
  timer.unlock();
  store.add('sets', {
    date: state.date, exercise: last.exercise, set_no: today.length + 1,
    weight_kg: last.weight_kg, reps: last.reps, warmup: last.warmup, effort: '', note: '',
  });
  timer.maybeStart();
  prefill();
  refresh();
  toast('Set added');
}

function startEdit(s) {
  state.editingId = s.id;
  state.exercise = s.exercise;
  el.exInput.value = s.exercise;
  state.weight = fmtNum(s.weight_kg);
  state.reps = fmtNum(s.reps);
  state.warmup = !!s.warmup;
  state.effort = s.effort || '';
  state.note = s.note || '';
  state.showNote = !!s.note;
  refresh();
  el.form.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function cancelEdit() {
  state.editingId = null;
  prefill();
  refresh();
}

function deleteSet(id) {
  const removed = store.remove('sets', id);
  if (!removed) return;
  renumber(removed.date, removed.exercise);
  state.editingId = null;
  prefill();
  refresh();
  toast('Set deleted', () => { // Undo: shift later sets down again, then reinsert
    const all = allSets();
    all.forEach((r) => { if (inGroup(r, removed.date, removed.exercise) && r.set_no >= removed.set_no) r.set_no++; });
    all.push(removed);
    store.replaceAll('sets', all);
    refresh();
  });
}
