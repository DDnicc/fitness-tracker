# End-to-end tests

These drive the real app (`index.html` and `js/`) the way a person would: tapping buttons, typing, importing notes and restoring backups. They're a check before trying things on the iPhone, not a replacement for it.

## Run them

```sh
npm install          # once: installs jsdom and playwright-core (dev only)
npm run test:e2e     # all scripts
npm run test:e2e -- jsdom     # just the jsdom ones (no browser needed)
npm run test:e2e -- browser   # just the Chromium ones
node tests/e2e/browser/layout.mjs   # one script
```

The unit tests don't need any of this: `node --test` still runs with nothing installed.

## What you need

- **jsdom suites:** Node only.
- **Browser suites:** a Chromium or Chrome binary. The scripts look in `/usr/local/bin/chromium`, `/usr/bin/chromium` and `/usr/bin/chromium-browser`. Anywhere else, set `CHROMIUM_PATH`, for example on a Mac:
  ```sh
  CHROMIUM_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" npm run test:e2e -- browser
  ```
- Each browser script starts its own small web server on a free port, so nothing else needs to be running.

Screenshots and downloaded files land in `tests/e2e/output/` (not committed).

## The scripts

| Script | Checks |
|---|---|
| `jsdom/core-logging.mjs` | Add, edit, delete and undo on Diet, Weight and Workouts; rest timer starts; last-session pre-fill |
| `jsdom/new-day-and-prefill.mjs` | Dates move to the new day when the app is reopened; set N pre-fills from last session's set N |
| `jsdom/entry-details.mjs` | Recent meal chip order, number validation messages, weight change tiles, friendly dates |
| `browser/layout.mjs` | iPhone 13 and SE sizes with safe areas: 16px inputs, button rows fit, timer doesn't hide Log set |
| `browser/backup-restore.mjs` | Backup-due dot, CSV export, JSON backup, Merge and Replace, wrong file rejected |
| `browser/backup-restore-edge-cases.mjs` | Identical entries survive a restore, file picker works on iOS, open edits close after a restore |
| `browser/import-notes.mjs` | Apple Notes sample: preview counts, fixing rows, duplicates on re-import, lb to kg |
| `browser/import-screen.mjs` | Fast ticking in long previews, confirm before discarding edits, recheck on reopen, Undo import |
| `browser/offline.mjs` | Served from `/fitness-tracker/` like GitHub Pages: manifest and icons, no 404s, service worker cache and clean-up, app works with the network off |
