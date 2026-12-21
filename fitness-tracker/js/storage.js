// The ONLY file that touches localStorage. If we ever move to IndexedDB,
// only this file changes.
//
// Keys: ft.v1.diet, ft.v1.weight, ft.v1.sets, ft.v1.settings
// Every record has a string `id`.

const PREFIX = 'ft.v1.';

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    alert('Could not save. Storage may be full or blocked. Export a backup if you can.');
    return false;
  }
}

export const newId = () =>
  (globalThis.crypto && crypto.randomUUID)
    ? crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export const getAll = (type) => read(type, []);

/** Add a record. Returns the saved record (with id), or null if saving failed. */
export function add(type, rec) {
  const all = getAll(type);
  const saved = { ...rec, id: rec.id || newId() };
  all.push(saved);
  return write(type, all) ? saved : null;
}

/** Add many records in one write (used by restore and import). */
export function addMany(type, recs) {
  const all = getAll(type);
  const saved = recs.map((r) => ({ ...r, id: r.id || newId() }));
  all.push(...saved);
  return write(type, all) ? saved : null;
}

export function update(type, id, patch) {
  const all = getAll(type);
  const i = all.findIndex((r) => r.id === id);
  if (i < 0) return null;
  all[i] = { ...all[i], ...patch, id };
  return write(type, all) ? all[i] : null;
}

/** Remove a record. Returns the removed record (so callers can offer Undo). */
export function remove(type, id) {
  const all = getAll(type);
  const i = all.findIndex((r) => r.id === id);
  if (i < 0) return null;
  const [removed] = all.splice(i, 1);
  return write(type, all) ? removed : null;
}

/** Overwrite a whole collection (used for renumbering sets and, later, restore). */
export const replaceAll = (type, arr) => write(type, arr);

// ---- Settings ----
const DEFAULT_SETTINGS = { timerAuto: true, restSeconds: 90 };
export const getSettings = () => ({ ...DEFAULT_SETTINGS, ...read('settings', {}) });
export const setSettings = (patch) => write('settings', { ...getSettings(), ...patch });

// ---- Meta (e.g. { lastBackup: 'YYYY-MM-DD' }) ----
export const getMeta = () => read('meta', {});
export const setMeta = (patch) => write('meta', { ...getMeta(), ...patch });
