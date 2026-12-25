---
name: fitness-tracker
stack: vanilla HTML/CSS/JS ES modules, no build step
deploy: GitHub Pages — see docs/deploy.md
status: active
---

# CLAUDE.md

## What this is

A personal fitness tracker PWA for the iPhone home screen: log diet, body weight and gym workouts, import existing records from Apple Notes or a CSV, back up/restore, and work fully offline. Plain HTML, CSS and vanilla JS ES modules — **no build step, no frameworks**. All data stays in the browser's `localStorage`; no accounts, servers or tracking. Australian English throughout.

See `docs/build_status.md` for the full history, agreed decisions and current stage — read it before resuming work, since it is the authoritative handover doc. `docs/deploy.md` covers pushing to GitHub Pages and installing on an iPhone.

## Commands

```sh
python3 -m http.server 8000   # run locally; open http://localhost:8000 (ES modules need a server, not file://)

node --test                   # unit tests, no install needed (Node 18+)
node --test tests/backup.test.js   # run a single unit test file

npm install                   # once, for e2e tests and tools/make-icons.mjs
npm run test:e2e              # all end-to-end tests (jsdom + headless Chromium)
npm run test:e2e -- jsdom     # just the jsdom suites (no browser needed)
npm run test:e2e -- browser   # just the Chromium suites
node tests/e2e/browser/layout.mjs   # run one e2e script directly

node tools/make-icons.mjs     # regenerate icons/*.png from icons/icon.svg (needs npm install)
```

Browser e2e tests need a Chromium/Chrome binary; set `CHROMIUM_PATH` if it's not at one of the usual Linux paths (see `tests/e2e/README.md`).

## Critical workflow rule: the service worker caches everything

`sw.js` serves every app file cache-first, so **code changes will not show up on a phone or in a fresh browser load until `VERSION` in `sw.js` is bumped** (e.g. `v3` → `v4`). If you add a new file under `css/`, `js/` or `icons/`, you must also add it to the `ASSETS` array in `sw.js` — `tests/sw.test.js` fails the build if you forget.

## Architecture

**Data flow:** `js/storage.js` is the *only* file that touches `localStorage` — everything else goes through its `add`/`addMany`/`update`/`remove`/`replaceAll`/`getSettings`/`getMeta` API. Keys are namespaced `ft.v1.*` (`diet`, `weight`, `sets`, `sessions`, `settings`, `meta`); every record has a string `id`. If storage ever moves to IndexedDB, only this file changes.

**Shared record model:** `js/records.js` defines `TYPES` (`diet`, `weight`, `sets`, `sessions`), their CSV `COLUMNS`, and pure functions used across the app: `norm()` (case/whitespace normalisation for matching), `fingerprint()` (per-row duplicate detection — different formula per type), `validRecord()`/`clean()` (used when reading a backup or import file), and `renumberSets()`. These are pure (no DOM/storage) so they're unit-testable in Node.

**App shell:** `js/app.js` wires up the bottom tab bar. Each tab is a module (`js/diet.js`, `js/weight.js`, `js/workouts.js`, `js/data-tab.js`) exposing `init(el)` and `refresh()`; switching tabs calls `refresh()` so changes made on one tab are picked up on another. Diet/Weight/Workouts share a calendar dropdown (dot on days with records) and new-day detection from `js/util.js`'s `onNewDay()` (an installed iPhone app can sit backgrounded across midnight).

**Workouts tab** has a Log | History switch: Log is the entry form (pre-fills set N from the last session's set N, has an optional session-only marker for a workout day with zero sets); History lists past days newest-first with collapsed identical-consecutive-sets display, and tapping a day reopens it in Log for editing.

**Export/backup/restore** (`js/backup.js`) is pure (no DOM/storage): `toCSV`, `buildBackup`, `parseBackup`, `planMerge`. CSV cells that start with `=+-@` get a leading `'` so Excel doesn't treat notes as formulas. Restore defaults to Merge (one-for-one by fingerprint, phone's same-day weigh-in wins); Replace-everything needs confirmation. `js/data-tab.js` is the UI for all of this plus the danger-zone clear-all and rest-timer settings; `js/share.js` wraps the iOS share sheet with a download fallback.

**Apple Notes / CSV import** lives under `js/import/`: `parser.js` (pure — tolerant free-text parsing: varied dates, kg/lb, `3x10 @ 60`, `60kg x 10, 10, 8`, loose meal lines; never silently drops a line, flags unparsed ones for review) and `csv.js` (pure — header/type guessing, column matching, reuses the same preview-row shape as the notes parser) are both driven by `import-ui.js`, which renders the shared preview/edit/commit/Undo screen regardless of source.

**Rest timer** (`js/timer.js`) auto-starts on logging a set, uses Screen Wake Lock while running, and is a single persistent bar shown across tabs (not owned by the Workouts tab).

## Testing conventions

- Pure logic (`records.js`, `backup.js`, `import/parser.js`, `import/csv.js`) is unit-tested with `node --test` against `tests/*.test.js` — no DOM needed.
- `tests/e2e/jsdom/*.mjs` drive the real app in jsdom (no browser) for interaction flows (add/edit/delete/undo, new-day rollover, pre-fill).
- `tests/e2e/browser/*.mjs` drive the real app in headless Chromium for things jsdom can't verify: iPhone viewport layout/safe areas, the service worker cache and offline behaviour, and the iOS file-picker/share-sheet paths.
- `tests/fixtures/apple-notes-sample.txt` is an anonymised real sample used to regression-test the notes parser end to end.

## Project-specific constraints

- No accounts, servers, analytics or tracking of any kind — this is a hard requirement, not a style preference.
- No work branding or internal config anywhere, including registry URLs in the lockfile — the repo is public.
- Mobile-first conventions already in place and expected to be preserved: 44px tap targets, bottom tab bar, iPhone safe areas, dark mode, `inputmode="decimal"` on number fields, `touch-action: manipulation` on `html` (fixes iOS double-tap zoom on quick taps).
- Exercise name matching is exact after `norm()` (lowercase/trim/collapse-whitespace) — no fuzzy merging, by design.
- Claude creates files only in this repo; the owner handles `git push` to their personal GitHub.
