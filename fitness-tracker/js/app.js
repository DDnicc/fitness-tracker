// App shell: bottom tab bar and tab switching.

import * as diet from './diet.js';
import * as weight from './weight.js';
import * as workouts from './workouts.js';
import * as dataTab from './data-tab.js';
import * as timer from './timer.js';

const TABS = [
  { id: 'diet', label: 'Diet', icon: '🍽️', mod: diet },
  { id: 'weight', label: 'Weight', icon: '⚖️', mod: weight },
  { id: 'workouts', label: 'Workouts', icon: '🏋️', mod: workouts },
  { id: 'data', label: 'Data', icon: '⚙️', mod: dataTab },
];

const bar = document.getElementById('tabbar');
const KEY = 'ft.v1.lastTab';

function remembered() {
  try { return localStorage.getItem(KEY); } catch { return null; }
}

/** Red dot on the Data tab when a backup is due. */
function updateBackupDot() {
  const btn = document.getElementById('tab-data');
  if (!btn) return; // tab bar not built yet
  const stale = dataTab.backupStale();
  btn.classList.toggle('badge', stale);
  btn.setAttribute('aria-label', stale ? 'Data, backup due' : 'Data');
}
window.addEventListener('ft:backup-status', updateBackupDot);

function show(id) {
  updateBackupDot();
  TABS.forEach((t) => {
    const on = t.id === id;
    document.getElementById(`panel-${t.id}`).classList.toggle('on', on);
    document.getElementById(`tab-${t.id}`).classList.toggle('on', on);
    document.getElementById(`tab-${t.id}`).setAttribute('aria-selected', on);
    if (on) t.mod.refresh(); // pick up changes made on other tabs
  });
  try { localStorage.setItem(KEY, id); } catch { /* private mode: fine */ }
}

TABS.forEach((t) => {
  t.mod.init(document.getElementById(`panel-${t.id}`));
  const btn = document.createElement('button');
  btn.id = `tab-${t.id}`;
  btn.setAttribute('role', 'tab');
  btn.innerHTML = `<span class="ico" aria-hidden="true">${t.icon}</span><span>${t.label}</span>`;
  btn.addEventListener('click', () => show(t.id));
  bar.append(btn);
});

timer.init(document.getElementById('timer'));
show(TABS.some((t) => t.id === remembered()) ? remembered() : 'workouts');

// Offline support. Registered after load so it never slows the first paint.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('Offline mode unavailable:', e));
  });
}
