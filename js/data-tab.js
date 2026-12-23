// Data tab: backup (JSON), import (Apple Notes or CSV), CSV export, restore (Merge / Replace),
// rest timer settings.

import { h, todayISO, toISO, fmtDate, fmtShort, toast } from './util.js';
import * as importUI from './import/import-ui.js';
import * as store from './storage.js';
import { TYPES, FILE_NAMES, renumberSets } from './records.js';
import { toCSV, buildBackup, parseBackup, planMerge } from './backup.js';
import { shareOrDownload } from './share.js';

const PRESETS = [60, 90, 120, 180];
const STALE_DAYS = 7; // iOS may clear web app data after about 7 days unused

let root;
let restore = null; // open restore preview: { error } or { backup, invalid, fileName }
let importing = false; // false, or the import screen's source ('notes' | 'csv') shown instead of the Data cards

export function init(el) { root = el; render(); }
export const refresh = () => render();

const current = () => Object.fromEntries(TYPES.map((t) => [t, store.getAll(t)]));
const countsOf = (data) => Object.fromEntries(TYPES.map((t) => [t, data[t].length]));
const total = (c) => TYPES.reduce((s, t) => s + c[t], 0);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const countText = (c) => `${plural(c.diet, 'meal')} · ${plural(c.weight, 'weigh-in')} · ${plural(c.sets, 'workout set')} · ${plural(c.sessions, 'workout day')}`;

function daysSince(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const [ty, tm, td] = todayISO().split('-').map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(y, m - 1, d)) / 86400000);
}

/** True when there is data and no backup in the last 7 days. Drives the tab-bar dot. */
export function backupStale() {
  if (!total(countsOf(current()))) return false;
  const { lastBackup } = store.getMeta();
  return !lastBackup || daysSince(lastBackup) >= STALE_DAYS;
}

function render() {
  if (importing) {
    importUI.open(root, () => { importing = false; render(); window.scrollTo({ top: 0 }); }, importing);
    return;
  }
  const data = current();
  root.replaceChildren(backupCard(data), importCard(), exportCard(), restoreCard(data), dangerCard(data), timerCard());
  window.dispatchEvent(new Event('ft:backup-status')); // app.js updates the tab-bar dot
}

function importCard() {
  const go = (source) => () => { importing = source; render(); window.scrollTo({ top: 0 }); };
  return h('section', { class: 'card' },
    h('h2', {}, 'Import'),
    h('p', { class: 'muted small' }, 'From Apple Notes or a spreadsheet. You check every row before anything is saved.'),
    h('div', { class: 'row' },
      h('button', { class: 'btn grow', onclick: go('notes') }, 'Paste notes'),
      h('button', { class: 'btn grow', onclick: go('csv') }, 'Spreadsheet (CSV)')));
}

// ---------------------------------------------------------------- Backup

function backupCard(data) {
  const { lastBackup } = store.getMeta();
  const stale = backupStale();
  let status = 'No backup yet.';
  if (lastBackup) {
    const n = daysSince(lastBackup);
    const ago = n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
    status = `Last backup: ${fmtDate(lastBackup)} (${ago}).`;
  }
  return h('section', { class: stale ? 'card warn' : 'card' },
    h('h2', {}, 'Backup'),
    h('div', {}, status),
    h('div', { class: 'muted small' }, `On this phone: ${countText(countsOf(data))}`),
    stale && h('p', { class: 'small' },
      'iOS can clear web app data. Back up at least weekly and save the file to iCloud Drive or Files.'),
    h('button', { class: 'btn primary wide', onclick: backupNow }, 'Back up now (JSON)'));
}

async function backupNow() {
  // Build the file before any await: iOS only allows share() during the tap.
  const json = buildBackup(current(), store.getSettings());
  const file = new File([json], `fitness-backup-${todayISO()}.json`, { type: 'application/json' });
  const result = await shareOrDownload([file], 'Fitness Tracker backup');
  if (result === 'cancelled') { toast('Backup cancelled'); return; }
  store.setMeta({ lastBackup: todayISO() });
  render();
  toast(result === 'shared' ? 'Backup ready. Save it to Files or iCloud Drive' : 'Backup downloaded');
}

// ---------------------------------------------------------------- CSV export

function exportCard() {
  return h('section', { class: 'card' },
    h('h2', {}, 'Export to CSV'),
    h('p', { class: 'muted small' },
      'Excel-friendly files: one each for diet, weight and workouts. ISO dates (YYYY-MM-DD), one row per meal, weigh-in or set.'),
    h('button', { class: 'btn wide', onclick: exportCSV }, 'Export CSV files'));
}

async function exportCSV() {
  const data = current();
  const files = TYPES.filter((t) => data[t].length).map((t) =>
    new File([toCSV(t, data[t])], `fitness-${FILE_NAMES[t]}-${todayISO()}.csv`, { type: 'text/csv' }));
  if (!files.length) { toast('Nothing to export yet'); return; }
  const result = await shareOrDownload(files, 'Fitness Tracker export');
  if (result !== 'cancelled') toast(`Exported ${files.length} CSV file${files.length > 1 ? 's' : ''}`);
}

// ---------------------------------------------------------------- Restore

function restoreCard(data) {
  // A real <label> around the file input opens the iOS picker natively (no
  // scripted click on a hidden input), and there's no `accept` filter, because iOS
  // can grey out .json files. The contents are validated after picking anyway.
  const picker = h('label', { class: 'btn wide file-btn' }, 'Choose backup file',
    h('input', { type: 'file', class: 'visually-hidden', onchange: (e) => readFile(e.target.files[0]) }));
  const close = () => { restore = null; render(); };
  const kids = [h('h2', {}, 'Restore from backup')];

  if (!restore) {
    kids.push(
      h('p', { class: 'muted small' }, 'Choose a JSON backup. You’ll see what it contains before anything changes.'),
      picker);
  } else if (restore.error) {
    kids.push(h('p', { class: 'error' }, restore.error), h('button', { class: 'btn', onclick: close }, 'OK'), picker);
  } else {
    const { backup, invalid, fileName } = restore;
    const plan = planMerge(data, backup.data);
    const inc = countsOf(backup.data);
    const cur = countsOf(data);
    const adds = countsOf(plan.add);
    const dupes = total(plan.dupes);
    const bad = total(invalid);
    const when = backup.exportedAt ? fmtDate(toISO(new Date(backup.exportedAt))) : 'an unknown date';
    const clashDates = plan.weightClashes.map((r) => fmtShort(r.date));

    kids.push(
      h('div', {}, h('strong', {}, fileName)),
      h('div', {}, `Backup from ${when}: ${countText(inc)}.`),
      bad > 0 && h('p', { class: 'error small' },
        `${bad} damaged row${bad > 1 ? 's' : ''} in this file can’t be read and won’t be restored.`),

      h('div', { class: 'subhead' }, 'Merge (recommended)'),
      h('div', { class: 'small' },
        `Adds ${plural(adds.diet, 'meal')}, ${plural(adds.weight, 'weigh-in')} and ${plural(adds.sets, 'set')} that aren’t on this phone.`
        + (dupes ? ` Skips ${dupes} already here.` : '')),
      clashDates.length > 0 && h('div', { class: 'small' },
        `Keeps this phone’s weight on ${clashDates.slice(0, 3).join(', ')}${clashDates.length > 3 ? ` and ${clashDates.length - 3} more` : ''} (one weigh-in per day).`),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary grow', onclick: () => doMerge(plan) }, 'Merge'),
        h('button', { class: 'btn', onclick: close }, 'Cancel')),
      h('div', { class: 'subhead' }, 'Replace everything'),
      h('div', { class: 'small muted' }, `Deletes this phone’s ${countText(cur)} and loads the backup instead.`),
      total(cur) > 0 && h('button', { class: 'btn wide', onclick: backupNow }, 'Back up this phone first'),
      h('button', { class: 'btn danger wide', onclick: () => doReplace(backup, cur, inc) }, 'Replace everything'));
  }
  return h('section', { class: 'card' }, kids);
}

async function readFile(file) {
  if (!file) return;
  let text;
  try { text = await file.text(); } catch { restore = { error: 'Couldn’t read that file.' }; render(); return; }
  const result = parseBackup(text);
  restore = result.error ? { error: result.error } : { ...result, fileName: file.name };
  render();
}

function doMerge(plan) {
  TYPES.forEach((t) => { if (plan.add[t].length) store.addMany(t, plan.add[t]); });
  if (plan.add.sets.length) store.replaceAll('sets', renumberSets(store.getAll('sets')));
  const n = total(countsOf(plan.add));
  restore = null;
  render();
  toast(n ? `Merged: ${n} row${n > 1 ? 's' : ''} added` : 'Nothing new: everything is already on this phone');
}

function doReplace(backup, cur, inc) {
  const ok = confirm(
    `Replace this phone’s ${countText(cur)}\n\nwith the backup’s ${countText(inc)}?\n\nThis can’t be undone.`);
  if (!ok) return;
  // One write per type, so a storage failure can't leave a half-empty collection.
  TYPES.forEach((t) => store.replaceAll(t, backup.data[t].map((r) => (r.id ? r : { ...r, id: store.newId() }))));
  store.setSettings(backup.settings);
  restore = null;
  render();
  toast('Backup restored');
}

// ---------------------------------------------------------------- Danger zone

function dangerCard(data) {
  const n = total(countsOf(data));
  return h('section', { class: 'card' },
    h('h2', {}, 'Danger zone'),
    h('p', { class: 'muted small' },
      'If an import or restore went wrong, clear everything on this phone and start again.'),
    n > 0 && h('button', { class: 'btn wide', onclick: backupNow }, 'Back up this phone first'),
    h('button', { class: 'btn danger wide', onclick: () => clearAll(data) }, 'Clear all records'));
}

function clearAll(data) {
  const counts = countsOf(data);
  if (!total(counts)) { toast('Nothing to clear'); return; }
  const ok = confirm(`Delete this phone’s ${countText(counts)}?\n\nTap Undo right after if you change your mind.`);
  if (!ok) return;
  TYPES.forEach((t) => store.replaceAll(t, []));
  render();
  toast('All records cleared', () => {
    TYPES.forEach((t) => store.replaceAll(t, data[t]));
    render();
  });
}

// ---------------------------------------------------------------- Settings

function timerCard() {
  const s = store.getSettings();
  return h('section', { class: 'card' },
    h('h2', {}, 'Rest timer'),
    h('label', { class: 'check' },
      h('input', { type: 'checkbox', checked: s.timerAuto ? true : null,
        onchange: (e) => { store.setSettings({ timerAuto: e.target.checked }); } }),
      'Start automatically when I log a set'),
    h('div', { class: 'muted small' }, 'Default rest length'),
    h('div', { class: 'seg' }, PRESETS.map((p) =>
      h('button', { class: s.restSeconds === p ? 'on' : '', 'aria-pressed': String(s.restSeconds === p),
        onclick: () => { store.setSettings({ restSeconds: p }); render(); } }, `${p}s`))));
}
