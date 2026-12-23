// Weight tab: one weigh-in per day (kg), trend line, change over 7 and 30 days.

import { h, todayISO, addDays, dateBar, calendar, num, fmtNum, fmtDate, fmtShort, toast, onNewDay } from './util.js';
import * as store from './storage.js';

const state = { date: todayISO(), kg: null, editingId: null }; // kg null = prefill from latest

let root;
export function init(el) {
  root = el;
  render();
  onNewDay((prev, today) => {
    if (state.date !== prev) return; // keep backdated dates
    state.date = today;
    state.kg = null;
    render();
  });
}
export const refresh = () => render();

const byDate = () => store.getAll('weight').sort((a, b) => a.date.localeCompare(b.date));

function render() {
  const all = byDate();
  if (state.kg == null) {
    const same = all.find((r) => r.date === state.date);
    const latest = all[all.length - 1];
    state.kg = fmtNum((same || latest || {}).kg);
  }
  const onDate = (d) => { state.date = d; state.kg = null; render(); };
  root.replaceChildren(
    dateBar(state.date, onDate),
    calendar(state.date, (iso) => all.some((r) => r.date === iso), onDate),
    formCard(all),
    changesCard(all),
    trendCard(all),
    listCard(all),
  );
}

function formCard(all) {
  const existing = all.find((r) => r.date === state.date);
  return h('section', { class: 'card' },
    h('h2', {}, existing ? 'Edit weigh-in' : 'Log weight'),
    h('div', { class: 'row' },
      h('input', { type: 'text', inputmode: 'decimal', class: 'grow big-input', value: state.kg,
        'aria-label': 'Weight in kg', oninput: (e) => { state.kg = e.target.value; } }),
      h('span', { class: 'unit' }, 'kg')),
    h('div', { class: 'row' },
      h('button', { class: 'btn primary grow', onclick: save }, existing ? 'Update' : 'Save'),
      existing && h('button', { class: 'btn danger', onclick: () => del(existing.id) }, 'Delete')),
  );
}

/** Latest weigh-in minus the most recent one on/before (latest date − days).
 *  Returns { diff, from, to } so the tile can show exactly which dates it compares. */
function changeOver(all, days) {
  if (all.length < 2) return null;
  const latest = all[all.length - 1];
  const target = addDays(latest.date, -days);
  const base = [...all].reverse().find((r) => r.date <= target);
  return base ? { diff: latest.kg - base.kg, from: base.date, to: latest.date } : null;
}

function changesCard(all) {
  const tile = (label, c) => h('div', { class: 'tile' },
    h('div', { class: 'muted small' }, label),
    h('div', { class: 'big' }, c == null ? '—' : `${c.diff > 0 ? '+' : ''}${(Math.round(c.diff * 10) / 10).toFixed(1)} kg`),
    h('div', { class: 'muted small' }, c == null ? 'Needs an earlier weigh-in' : `${fmtShort(c.from)} → ${fmtShort(c.to)}`));
  return h('section', { class: 'card tiles' }, tile('Last 7 days', changeOver(all, 7)), tile('Last 30 days', changeOver(all, 30)));
}

function trendCard(all) {
  const pts = all.slice(-60);
  if (pts.length < 2) {
    return h('section', { class: 'card' }, h('h2', {}, 'Trend'), h('p', { class: 'muted' }, 'Log two weigh-ins to see a trend.'));
  }
  const W = 320, H = 120, P = 14;
  const t = (iso) => new Date(iso).getTime();
  const t0 = t(pts[0].date), t1 = t(pts[pts.length - 1].date);
  const lo = Math.min(...pts.map((p) => p.kg)) - 0.3;
  const hi = Math.max(...pts.map((p) => p.kg)) + 0.3;
  const x = (p) => P + ((t(p.date) - t0) / (t1 - t0 || 1)) * (W - 2 * P);
  const y = (p) => H - P - ((p.kg - lo) / (hi - lo || 1)) * (H - 2 * P);
  const line = pts.map((p) => `${x(p).toFixed(1)},${y(p).toFixed(1)}`).join(' ');
  const last = pts[pts.length - 1];
  const wrap = h('div', { class: 'trend' });
  // Only numbers go into this string, so innerHTML is safe here.
  wrap.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Weight trend">
    <polyline points="${line}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="${x(last).toFixed(1)}" cy="${y(last).toFixed(1)}" r="4" fill="var(--accent)"/>
    <text x="4" y="12" font-size="10" fill="var(--muted)">${(Math.round(hi * 10) / 10).toFixed(1)}</text>
    <text x="4" y="${H - 4}" font-size="10" fill="var(--muted)">${(Math.round(lo * 10) / 10).toFixed(1)}</text>
  </svg>`;
  return h('section', { class: 'card' },
    h('h2', {}, `Trend (last ${pts.length} weigh-ins)`), wrap,
    h('div', { class: 'row between muted small' }, h('span', {}, fmtDate(pts[0].date)), h('span', {}, fmtDate(last.date))));
}

function listCard(all) {
  if (!all.length) return h('div');
  return h('section', { class: 'card' },
    h('h2', {}, 'History'),
    h('ul', { class: 'list' }, [...all].reverse().slice(0, 30).map((r) =>
      h('li', {}, h('button', { class: 'item', onclick: () => { state.date = r.date; state.kg = null; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); } },
        h('span', { class: 'grow' }, fmtDate(r.date)), h('strong', {}, `${fmtNum(r.kg)} kg`))))));
}

function save() {
  const kg = num(state.kg);
  if (kg == null || kg <= 0 || kg > 500) { toast('Enter a weight in kg'); return; }
  const rounded = Math.round(kg * 10) / 10; // one decimal place
  const existing = store.getAll('weight').find((r) => r.date === state.date);
  if (existing) {
    if (existing.kg !== rounded &&
        !confirm(`Replace ${fmtNum(existing.kg)} kg on ${fmtDate(state.date)} with ${fmtNum(rounded)} kg?`)) return;
    store.update('weight', existing.id, { kg: rounded });
  } else {
    store.add('weight', { date: state.date, kg: rounded });
  }
  state.kg = null;
  render();
  toast('Weight saved');
}

function del(id) {
  const removed = store.remove('weight', id);
  state.kg = null;
  render();
  if (removed) toast('Weigh-in deleted', () => {
    const all = store.getAll('weight'); all.push(removed); store.replaceAll('weight', all); state.kg = null; render();
  });
}
