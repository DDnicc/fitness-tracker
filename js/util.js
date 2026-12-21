// Small shared helpers: DOM builder, date maths, number parsing, toast.

/** Build an element. Children are text-safe (never parsed as HTML). */
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v; // list `type` before `value` in attrs
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(kid));
  }
  return el;
}

// ---- Dates: always local-time ISO strings (YYYY-MM-DD) ----
const z = (n) => String(n).padStart(2, '0');
export const toISO = (d) => `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
export const todayISO = () => toISO(new Date());

export function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  return toISO(new Date(y, m - 1, d + n));
}

export function fmtDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-AU', {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
  });
}

/** Short date, e.g. "14 Dec". */
export function fmtShort(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });
}

// ---- New-day detection ----
// iOS keeps a home screen app alive in the background. If it comes back to the
// foreground on a new day, any tab still showing "today" must move to the new
// today. A date you deliberately backdated is left alone (callers check `prev`).
let seenToday = null;
const dayListeners = [];

function checkDay() {
  const t = todayISO();
  if (t === seenToday) return;
  const prev = seenToday;
  seenToday = t;
  dayListeners.forEach((fn) => fn(prev, t));
}

/** Register fn(prevToday, newToday), called when the calendar day changes. */
export function onNewDay(fn) {
  if (seenToday === null) {
    seenToday = todayISO();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') checkDay();
    });
    window.addEventListener('focus', checkDay);
    setInterval(checkDay, 60000); // also catches midnight while the app is open
  }
  dayListeners.push(fn);
}

// ---- Numbers ----
/** Parse user input to a number, or null if empty/invalid. Strict: "12", "12.5",
 *  "12,5" and ".5" are fine; "12abc" or "1.2.3" are rejected, not truncated. */
export function num(v) {
  if (v == null) return null;
  const s = String(v).trim().replace(',', '.');
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  return parseFloat(s);
}

/** Number to short text (max 2 decimals), '' for null. */
export const fmtNum = (n) => (n == null ? '' : String(Math.round(n * 100) / 100));

// ---- Date bar: previous / date picker / next / today ----
export function dateBar(iso, onChange) {
  const input = h('input', {
    type: 'date', value: iso, 'aria-label': 'Date',
    onchange: (e) => { if (e.target.value) onChange(e.target.value); },
  });
  const go = (n) => {
    const d = addDays(input.value || iso, n);
    input.value = d;
    onChange(d);
  };
  return h('div', { class: 'datebar' },
    h('button', { class: 'btn icon', 'aria-label': 'Previous day', onclick: () => go(-1) }, '‹'),
    input,
    h('button', { class: 'btn icon', 'aria-label': 'Next day', onclick: () => go(1) }, '›'),
    h('button', { class: 'btn', onclick: () => { const t = todayISO(); input.value = t; onChange(t); } }, 'Today'),
  );
}

// ---- Calendar: collapsed month grid with a dot on days that have records ----
const DOW = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

/** `hasRecord(iso)` flags a dot; `onPick(iso)` fires when a day is tapped. Starts
 *  collapsed, showing the month of `selectedIso`. */
export function calendar(selectedIso, hasRecord, onPick) {
  let month = selectedIso.slice(0, 7); // 'YYYY-MM' currently displayed
  const label = h('span', { class: 'cal-label' });
  const grid = h('div', { class: 'cal-grid' });

  function paint() {
    const [y, m] = month.split('-').map(Number);
    const first = new Date(y, m - 1, 1);
    label.textContent = first.toLocaleDateString('en-AU', { month: 'long', year: 'numeric' });
    const lastDay = new Date(y, m, 0).getDate();
    const cells = [...Array(first.getDay()).fill(null), ...Array.from({ length: lastDay }, (_, i) => i + 1)];
    grid.replaceChildren(...cells.map((d) => {
      if (d == null) return h('span', { class: 'cal-day blank' });
      const iso = `${y}-${z(m)}-${z(d)}`;
      return h('button', { class: `cal-day${iso === selectedIso ? ' sel' : ''}`, onclick: () => onPick(iso) },
        String(d), hasRecord(iso) ? h('span', { class: 'cal-dot' }) : null);
    }));
  }

  function shift(n) {
    const [y, m] = month.split('-').map(Number);
    const d = new Date(y, m - 1 + n, 1);
    month = `${d.getFullYear()}-${z(d.getMonth() + 1)}`;
    paint();
  }

  paint();
  return h('details', { class: 'cal' },
    h('summary', { class: 'cal-toggle' }, '📅 Calendar'),
    h('div', { class: 'cal-body' },
      h('div', { class: 'row between cal-nav' },
        h('button', { class: 'btn icon', 'aria-label': 'Previous month', onclick: () => shift(-1) }, '‹'),
        label,
        h('button', { class: 'btn icon', 'aria-label': 'Next month', onclick: () => shift(1) }, '›')),
      h('div', { class: 'cal-dow' }, DOW.map((d) => h('span', {}, d))),
      grid));
}

// ---- Toast with optional Undo ----
let toastTimer;
export function toast(msg, undoFn, ms = 5000) {
  let t = document.getElementById('toast');
  if (!t) { t = h('div', { id: 'toast', role: 'status' }); document.body.append(t); }
  // Only pass real nodes: replaceChildren would print `undefined` as text.
  const kids = [msg];
  // Hide first, then undo, so a message shown by undoFn isn't hidden straight away.
  if (undoFn) kids.push(h('button', { class: 'undo', onclick: () => { t.classList.remove('show'); undoFn(); } }, 'Undo'));
  t.replaceChildren(...kids);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}
