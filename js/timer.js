// Rest timer. Stores an END TIME (not a tick count), so it stays correct if iOS
// pauses the page. Keeps the screen awake while running (Screen Wake Lock) so the
// beep and flash at zero are seen. iOS web apps cannot alert while the phone is locked.

import { getSettings } from './storage.js';
import { h } from './util.js';

let bar, timeEl;
let endAt = 0;
let intervalId = null;
let hideId = null;
let audioCtx = null;
let wakeLock = null;

export function init(el) {
  bar = el;
  timeEl = h('span', { class: 't-time' });
  bar.append(
    h('span', { class: 't-label' }, 'Rest'),
    timeEl,
    h('button', { class: 'btn', onclick: () => adjust(-15) }, '−15'),
    h('button', { class: 'btn', onclick: () => adjust(15) }, '+15'),
    h('button', { class: 'btn', onclick: stop }, 'Skip'),
  );
  document.addEventListener('visibilitychange', onVisible);
}

/** Call from a tap handler so iOS lets the beep play later. */
export function unlock() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch { /* no audio: flash only */ }
}

/** Start the timer if "auto-start" is on in Settings. */
export function maybeStart() {
  const s = getSettings();
  if (s.timerAuto) start(s.restSeconds);
}

export function start(seconds) {
  clearTimeout(hideId);
  bar.classList.remove('done');
  bar.hidden = false;
  endAt = Date.now() + seconds * 1000;
  clearInterval(intervalId);
  intervalId = setInterval(tick, 250);
  acquireLock();
  tick();
}

export function stop() {
  clearInterval(intervalId);
  clearTimeout(hideId);
  endAt = 0;
  bar.hidden = true;
  bar.classList.remove('done');
  releaseLock();
}

function adjust(delta) {
  if (!endAt) return;
  endAt += delta * 1000;
  tick();
}

function tick() {
  if (!endAt) return;
  const remaining = Math.ceil((endAt - Date.now()) / 1000);
  if (remaining <= 0) { finish(); return; }
  const m = Math.floor(remaining / 60);
  timeEl.textContent = `${m}:${String(remaining % 60).padStart(2, '0')}`;
}

function finish() {
  clearInterval(intervalId);
  endAt = 0;
  timeEl.textContent = 'Go!';
  bar.classList.add('done'); // CSS flash
  beep();
  releaseLock();
  hideId = setTimeout(() => { bar.hidden = true; bar.classList.remove('done'); }, 4000);
}

function beep() {
  if (!audioCtx) return;
  try {
    for (let i = 0; i < 3; i++) {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.frequency.value = 880;
      gain.gain.value = 0.2;
      osc.connect(gain).connect(audioCtx.destination);
      const t = audioCtx.currentTime + i * 0.25;
      osc.start(t);
      osc.stop(t + 0.15);
    }
  } catch { /* ignore */ }
}

// ---- Screen Wake Lock (best effort) ----
async function acquireLock() {
  try {
    if ('wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    }
  } catch { wakeLock = null; }
}

function releaseLock() {
  try { if (wakeLock) wakeLock.release(); } catch { /* ignore */ }
  wakeLock = null;
}

// iOS drops the lock when the app is hidden; take it again on return.
function onVisible() {
  if (document.visibilityState === 'visible' && endAt) { acquireLock(); tick(); }
}
