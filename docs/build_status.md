# Fitness Tracker: build status and handover

_Last updated: 23 Dec 2026. Resume from "Next steps" below._

## Objective

A personal fitness tracker for the iPhone home screen (a PWA). Log **diet, body weight and gym workouts in under 15 seconds per entry**, and **import existing records from Apple Notes** by pasting note text. Australian English throughout. Favour the simplest solution that works. Don't add features that weren't asked for; suggest extras in one line at the end.

### Hard requirements (from the original brief)

1. Plain HTML, CSS and vanilla JS. No build step, no frameworks, deployable to GitHub Pages. Installable via Safari "Add to Home Screen" with a manifest, icons and a service worker, and fully offline.
2. All data stays on the phone. No accounts, servers or tracking.
3. Mobile first: 44px tap targets, bottom tab bar, one-handed use, iPhone safe areas, dark mode, `inputmode="decimal"` number fields.
4. Tabs: **Diet** (meals, daily totals, recent meals in one tap), **Weight** (kg, trend line, 7 and 30 day change), **Workouts** (sets, reps and kg per set, pre-fill from the last session, rest timer, last session shown), **Data** (import, export, backup, restore).
5. Every entry is editable and deletable. The date defaults to today and can be backdated.
6. Export: CSV per type (Excel friendly, ISO dates, no merged fields) and a full JSON backup. Restore from JSON. iOS share sheet with a download fallback.
7. Apple Notes import: paste box, type picker, tolerant parser (varied dates, kg and lb, `3x10 @ 60`, `60kg x 10, 10, 8`, loose meal lines). A preview always shows unparsed lines flagged. Fix or discard rows before committing. Never silently drop or guess. Skip duplicates.

### Working agreement

- Build in stages. Review and test each stage, and wait for sign-off before the next.
- The owner packs the repo and pushes it to their **personal** GitHub. Claude creates files only, never git pushes.
- No work branding or config anywhere (including registry URLs in a lockfile). The repo is public, so personal details stay out (the test fixture is anonymised).

## Decisions agreed in planning

| Area | Decision |
|---|---|
| Storage | `localStorage` behind `js/storage.js` only. Keys `ft.v1.diet`, `.weight`, `.sets`, `.settings`, `.meta`. |
| Workout set | One flat row per set: date, exercise, set_no, weight_kg, reps, warmup, effort (Good / OK / Difficult / Very difficult), note. |
| Diet | Description required. Meal, kcal, protein, carbs, fat and note optional. Totals count only meals that have numbers. |
| Weight | One per day, kg, one decimal, replace prompt. lb converted on import. |
| Quick entry | Meal and effort buttons, recent chips, pre-fill set N from last session's set N, "Same again", `+ note`. |
| Exercise names | Exact match after lowercase, trim and collapsing spaces. No fuzzy merging. |
| Rest timer | In-app, auto-starts on logging a set, 90 s default (60/90/120/180 in Data settings), beep and flash, Screen Wake Lock while running. No Shortcuts hand-off. |
| Import | "Mixed notes" auto-detect by default. Year box fixed at 2026. Stray lines become meals marked "check". Per-row fingerprint duplicates, matched one-for-one. |
| Restore | Merge by default (one-for-one, the phone's weigh-in wins on the same day). Replace everything needs confirmation. |
| Backup nudge | A red dot on the Data tab, and the card turns amber, when there's data and no backup for 7+ days. |
| Colours | Teal accent `#0B7F70` (light) / `#2DD4BF` (dark). Neutrals and status colours are in `css/app.css`. |
| Repo | `fitness-tracker`, public, MIT. Author name on hold (`[Your Name]` in LICENSE). |

## Where we are

| Stage | Status |
|---|---|
| 1. Core logging and storage | ✅ Built, reviewed twice, all fixes done |
| 2. Export, backup and restore | ✅ Built, reviewed, fixes done |
| 3. Apple Notes import and parser | ✅ Built, reviewed, fixes done |
| 4. PWA, offline and polish | 🔎 Built 21 Dec 2026, awaiting review and the on-phone checklist |
| 5. Deploy to GitHub Pages and iPhone install steps | 📝 `docs/deploy.md` written 21 Dec 2026. The owner deploys from a new laptop |

### File map

```
index.html              app shell, 4 tab panels, timer bar, tab bar; manifest, icon links
manifest.webmanifest    relative start_url/scope, standalone, teal theme, 192/512 + maskable icons
sw.js                   cache-first service worker; bump VERSION on every app change; ASSETS lists every file
icons/                  icon.svg (source), apple-touch-icon.png 180, icon-32/192/512.png
tools/make-icons.mjs    renders the PNGs from icon.svg with headless Chromium
.nojekyll               GitHub Pages serves files as-is
docs/deploy.md          push, enable Pages, install on iPhone, on-phone checklist, updating
css/app.css             all styles, light and dark tokens, safe areas
js/app.js               tabs, backup-due dot
js/util.js              h() DOM builder, dates, num(), toast(msg, undo, ms), onNewDay()
js/storage.js           the only localStorage access (add, addMany, update, remove, replaceAll, settings, meta)
js/records.js           TYPES, CSV COLUMNS, norm(), fingerprint(), validRecord(), clean(), renumberSets()
js/diet.js weight.js workouts.js timer.js   the tabs and the rest timer (Diet/Weight/Workouts have a calendar
                        with record dots next to the date bar; Workouts has a Log | History switch, and an
                        optional session marker so a day counts as done with zero sets)
js/data-tab.js          backup, import card (notes or CSV), CSV export, restore, danger-zone clear-all, timer settings
js/backup.js            pure: toCSV, buildBackup, parseBackup, planMerge
js/share.js             share sheet or download fallback
js/import/parser.js     pure: parseNotes, reconcile, rowStatus, isIncluded, toRecord, plus line parsers
js/import/csv.js        pure: parseCSV, guessType, guessColumns, parseCSVImport (CSV -> the same preview rows)
js/import/import-ui.js  notes paste box or CSV file + column matching, preview list, row editor, commit and Undo
tests/backup.test.js    unit tests (node --test)
tests/parser.test.js    unit tests incl. the real sample
tests/csv.test.js       CSV import unit tests incl. round trip of the app's own CSV exports
tests/fixtures/apple-notes-sample.txt   transcribed from the owner's Apple Notes screenshots, anonymised
tests/e2e/              helpers.mjs, run-all.mjs, README.md, jsdom/ (3 scripts), browser/ (5 scripts)
package.json            "type": "module", npm scripts, devDependencies jsdom + playwright-core (e2e only)
```

### Testing

- **Unit tests (in the repo):** `node --test` from the project folder. **62/62 pass** (incl. `tests/sw.test.js`: every app file is in `ASSETS`, manifest and icon paths are relative and exist).
- **End-to-end (in the repo, `tests/e2e/`):** `npm install` once, then `npm run test:e2e` (or `-- jsdom` / `-- browser`). 3 jsdom + 8 headless Chromium scripts, **11/11 pass** (23 Dec 2026; `browser/offline.mjs` added in Stage 4, served from `/fitness-tracker/`). Each browser script starts its own server on a free port; Chromium path via `CHROMIUM_PATH` or the usual Linux locations. Output goes to `tests/e2e/output/` (git-ignored). Details in `tests/e2e/README.md`.
- Parser result on the real sample: 46 lines → 45 rows (41 Ready, 4 Check), 9 lines used as dates or exercise names. Nothing dropped.

## Next steps

### ✅ Done 23 Dec 2026: reconciled two parallel branches of work
This project was worked on from two Claude sessions at once: this account (no GitHub
access; hands off a packed `.tgz` via the `incoming` GitHub branch) and a separate
Claude Code session with direct `git push` access. Each built real features the other
didn't have, so merging required a manual file-by-file reconciliation rather than a plain
`git merge` — see `feature/csv-import` branch history for the two independent lines before
they were combined. Everything below this point is the reconciled result. `sw.js` VERSION
is now v3.

- **From the direct-push session:** a clear-all "Danger zone" on the Data tab (with Undo);
  an optional workout session marker (date + note, one per day like weight) so a workout
  day counts as done with zero sets logged; a collapsed calendar dropdown next to the date
  bar on Diet/Weight/Workouts with a dot on days that have records; a "last 7 days" history
  card on Diet, grouped by day.
- **From this session (below, originally dated with their own VERSION bumps v2–v4,
  now folded into v3):** spreadsheet (CSV) import, the `touch-action: manipulation` fix,
  and the Workouts Log | History switch.
- The Workouts History view (below) was extended during reconciliation to also show
  session-only days ("Workout logged", no exercise lines) alongside days with sets.

### ✅ Done 23 Dec 2026: Spreadsheet (CSV) import (step 1 of the agreed import plan)
- Data tab "Import" card: **Paste notes** or **Spreadsheet (CSV)**. Same import screen, preview, editor, duplicates and Undo.
- One type per file, guessed from headers (Workouts if exercise + reps, Diet if description/kcal, else Weight), changeable. Each column matched by name and reassignable or ignored; one column per field. Set numbers come from row order (set columns ignored).
- Values: dates via the notes date reader (D/M), "60 kg", "62,5", "1,200" kcal, lb converted, yes/no/W warm-up, effort and meal words; anything unknown goes to the note with a reason, bad numbers/dates leave the row "Needs fixing". Strips the export's formula-guard apostrophe, so the app's own CSVs round-trip exactly. .xlsx/.numbers files get an "export as CSV" message.
- Known limit: "warm up" written in a Notes column stays a note (not the warm-up flag).
- Remaining agreed steps, one at a time: 2) paste from a spreadsheet (tab-separated) into the paste box, 3) Apple Health weight via an iOS Shortcut (not decided), 4) app presets (Strong, Hevy, MyFitnessPal) only if she uses them.

### ✅ Fixed 23 Dec 2026: iPhone zoomed in on quick taps (top-left ‹ Previous day)
- Cause: iOS double-tap zoom. Fix: `touch-action: manipulation` on `html` (pinch zoom still works). Check added to `browser/layout.mjs`. Needs confirming on the iPhone.

### ✅ Done 23 Dec 2026: Workouts history view
- Log | History switch at the top of the Workouts tab (tab bar stays at 4). History lists workout days newest first, one card per day ("2 exercises · 8 sets", or "Workout logged" for a session-only day), one line per exercise: `W 47.5×10 · 42.5×8 · 45×8 ×2` (identical consecutive sets collapsed). Tapping a day opens it in Log on that date for editing. Effort and notes are not shown in History.
- New e2e `browser/workout-history.mjs`. `core-logging.mjs` no longer hardcodes a date; `offline.mjs` reads VERSION from sw.js. Switch gap is 8px so Log set still clears the timer on iPhone 13 (2px clearance, tight).

### ✅ Done 21 Dec 2026: e2e tests moved into the repo
Portable, renamed, split into `jsdom/` and `browser/`, shared `helpers.mjs`, `npm run test:e2e`. `node --test` still runs install-free (46/46) and doesn't pick up the e2e scripts.

### Stage 4: PWA, offline and polish (built 21 Dec 2026, awaiting the owner's review)
- Manifest, teal dumbbell icons (one full-bleed design, dumbbell inside the maskable safe zone), favicon 404 gone.
- `sw.js`: cache-first, `fitness-v1` cache, `cache: 'reload'` on install so a new version never caches stale files, old `fitness-*` caches deleted, navigations (incl. `?query`) get the cached shell. `skipWaiting` + `clients.claim`, so an update applies on the next launch.
- Registered in `app.js` after `load`. Light/dark `theme-color` metas.
- Updating the app means bumping `VERSION` in `sw.js` (documented in README).

### Stage 4 on-phone checklist (needs the owner's iPhone)
- Rest timer: beep with the **silent switch on** (decided: leave as is, and only add a toggle if it's missing, because iOS `playback` audio may pause music). Wake Lock holds in the installed app. The timer bar doesn't cover Log set.
- Share sheet: 3 CSVs and the JSON backup save to Files.
- The restore picker shows the `.json` backup (not greyed out).
- How the CSV formula-guard apostrophe (`'- felt tired`) shows in Excel, Numbers and Google Sheets. Remove the guard if it's annoying.
- Install from Safari, then check that data stays on the home screen app (separate from Safari tabs).

### Stage 5: deploy (resume here on the new laptop)
- The project was packed on 21 Dec 2026 and moved to a new laptop. There's no git history yet and no Claude memory of this project there, so this file is the whole handover.
- The owner follows `docs/deploy.md`: run the tests, `git init`, push to their personal GitHub, enable Pages, install on the iPhone, then work through the on-phone checklist (section 5 of deploy.md, same items as the Stage 4 list above).
- Next for Claude: fix whatever the checklist turns up (remember to bump `VERSION` in `sw.js`), then Stage 4 and 5 sign-off.

### Open items
- Author name for LICENSE and README (on hold).
- Real **weight** note samples were never provided. The weight parser is tested on synthetic lines only.
- Known and accepted: importing a day also logged in the app for the same exercise interleaves set numbers. `42.2`-style typos are kept as written.
- Optional: add a fitness-tracker row to `cc-playground/.claude/CLAUDE.md` (it lists only the other two tools).
