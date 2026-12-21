# Fitness Tracker

A personal fitness tracker for the iPhone home screen. Log diet, body weight and gym workouts in seconds.

- Plain HTML, CSS and JavaScript. No build step, no frameworks.
- All data stays on your phone (localStorage). No accounts, no servers, no tracking.
- Installable from Safari (Share → Add to Home Screen) and works fully offline.

## Run locally

```sh
python3 -m http.server 8000
```

Then open http://localhost:8000. (ES modules need a web server; opening `index.html` directly won't work.)

## Changing the app

The service worker (`sw.js`) serves every file from its cache, so edits don't show up until it updates.
After changing any app file, **bump `VERSION` in `sw.js`** (`v1` → `v2`). Phones pick up the new version
the next time the app is opened online, and use it from the launch after that.
If you add a file, add it to `ASSETS` in `sw.js` too (`node --test` fails if you forget).

The icon is `icons/icon.svg`. After changing it, regenerate the PNGs with `node tools/make-icons.mjs` (needs `npm install`).

## Tests

```sh
node --test          # unit tests, no installs needed (Node 18 or later)
npm install          # once, for the end-to-end tests
npm run test:e2e     # end-to-end tests in jsdom and headless Chromium
```

See `tests/e2e/README.md` for what the end-to-end tests cover and how to point them at a browser.

## Status

Built in stages: core logging, export, import from Apple Notes, then PWA and offline.
Deploy and install steps will be added in `docs/deploy.md`.
