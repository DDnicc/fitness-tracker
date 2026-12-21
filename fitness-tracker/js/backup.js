// CSV export, JSON backup, backup validation and merge planning.
// Pure functions (no DOM, no storage) so they can be unit-tested in Node.

import { TYPES, COLUMNS, norm, fingerprint, validRecord, clean } from './records.js';

export const BACKUP_APP = 'fitness-tracker';
export const BACKUP_VERSION = 1;

// ---------------------------------------------------------------- CSV

// Excel runs text starting with = + - @ as a formula (e.g. a note "- felt tired"
// shows #NAME?). A leading apostrophe makes Excel keep it as plain text.
const FORMULA_START = /^[=+\-@\t\r]/;

function cell(v) {
  if (v == null) return '';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'number') return String(v);
  let s = String(v);
  if (FORMULA_START.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const value = (type, r, col) => (type === 'weight' && col === 'weight_kg' ? r.kg : r[col]);

/** Oldest first. Sets: by date, then the order exercises were done that day, then set number. */
function sortRows(type, rows) {
  const indexed = rows.map((r, i) => ({ r, i }));
  if (type !== 'sets') {
    return indexed.sort((a, b) => a.r.date.localeCompare(b.r.date) || a.i - b.i).map((x) => x.r);
  }
  const groupStart = new Map(); // first position of each date+exercise group
  indexed.forEach(({ r, i }) => {
    const k = `${r.date}|${norm(r.exercise)}`;
    if (!groupStart.has(k)) groupStart.set(k, i);
  });
  const g = (r) => groupStart.get(`${r.date}|${norm(r.exercise)}`);
  return indexed
    .sort((a, b) => a.r.date.localeCompare(b.r.date) || g(a.r) - g(b.r) || a.r.set_no - b.r.set_no)
    .map((x) => x.r);
}

/**
 * One CSV per type. Excel friendly: UTF-8 BOM (so Excel reads accents/emoji),
 * a consistent header row, ISO dates, CRLF line endings, RFC 4180 quoting,
 * blanks for empty numbers, one value per column (nothing merged).
 */
export function toCSV(type, rows) {
  const cols = COLUMNS[type];
  const lines = [cols.join(',')];
  for (const r of sortRows(type, rows)) lines.push(cols.map((c) => cell(value(type, r, c))).join(','));
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

// ---------------------------------------------------------------- JSON backup

export function buildBackup(data, settings, now = new Date()) {
  const counts = Object.fromEntries(TYPES.map((t) => [t, data[t].length]));
  return JSON.stringify({
    app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: now.toISOString(), counts, data, settings,
  }, null, 2);
}

function cleanSettings(s) {
  const out = {};
  if (s && typeof s.timerAuto === 'boolean') out.timerAuto = s.timerAuto;
  if (s && Number.isInteger(s.restSeconds) && s.restSeconds > 0 && s.restSeconds <= 600) out.restSeconds = s.restSeconds;
  return out;
}

/**
 * Read a backup file's text. Never throws.
 * Returns { error } or { backup: { exportedAt, data, settings }, invalid: {type: count} }.
 * Damaged rows are counted (and shown to the user), never silently dropped.
 */
export function parseBackup(text) {
  let obj;
  try { obj = JSON.parse(text); } catch { return { error: 'This file isn’t a valid backup (it can’t be read as JSON).' }; }
  if (!obj || obj.app !== BACKUP_APP || typeof obj.data !== 'object' || !obj.data) {
    return { error: 'This file isn’t a Fitness Tracker backup.' };
  }
  if (typeof obj.version !== 'number') return { error: 'This file isn’t a Fitness Tracker backup.' };
  if (obj.version > BACKUP_VERSION) {
    return { error: 'This backup was made by a newer version of the app. Update the app first.' };
  }
  const data = {};
  const invalid = {};
  for (const t of TYPES) {
    const rows = Array.isArray(obj.data[t]) ? obj.data[t] : [];
    data[t] = [];
    invalid[t] = 0;
    for (const r of rows) {
      if (validRecord(t, r)) data[t].push(clean(t, r));
      else invalid[t]++;
    }
  }
  const exportedAt = typeof obj.exportedAt === 'string' && !Number.isNaN(Date.parse(obj.exportedAt)) ? obj.exportedAt : null;
  return { backup: { exportedAt, data, settings: cleanSettings(obj.settings) }, invalid };
}

// ---------------------------------------------------------------- Merge

/**
 * Work out what "Merge" would add, without changing anything.
 *  - Matching is one-for-one: each row already on the phone cancels out ONE identical
 *    backup row. So two identical coffees on the same morning both survive a restore
 *    onto an empty phone, and a phone that already has one coffee gets just one more.
 *  - Weight is one per day: if the phone already has a weight on that date, the phone's wins.
 *  - A backup row whose id clashes with a different phone row gets a fresh id.
 * Returns { add: {type: rows[]}, dupes: {type: count}, weightClashes: rows[] }.
 */
export function planMerge(current, incoming) {
  const add = {};
  const dupes = {};
  const weightClashes = [];
  for (const t of TYPES) {
    const onPhone = new Map(); // fingerprint -> copies on the phone not yet matched
    current[t].forEach((r) => {
      const fp = fingerprint(t, r);
      onPhone.set(fp, (onPhone.get(fp) || 0) + 1);
    });
    const ids = new Set(current[t].map((r) => r.id));
    const weightDates = new Set(t === 'weight' ? current.weight.map((r) => r.date) : []);
    add[t] = [];
    dupes[t] = 0;
    for (const r of incoming[t]) {
      const fp = fingerprint(t, r);
      const unmatched = onPhone.get(fp) || 0;
      if (unmatched > 0) { onPhone.set(fp, unmatched - 1); dupes[t]++; continue; }
      if (t === 'weight' && weightDates.has(r.date)) { weightClashes.push(r); continue; }
      if (t === 'weight') weightDates.add(r.date);
      if (r.id && ids.has(r.id)) {
        const { id, ...rest } = r; // storage assigns a new id
        add[t].push(rest);
      } else {
        if (r.id) ids.add(r.id);
        add[t].push(r);
      }
    }
  }
  return { add, dupes, weightClashes };
}
