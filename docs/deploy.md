# Deploy to GitHub Pages and install on iPhone

Replace `<your-username>` with your GitHub username throughout.
The app will live at `https://<your-username>.github.io/fitness-tracker/`.

## 1. Before you push

From the `fitness-tracker` folder:

```sh
node --test          # should say: pass 50, fail 0
npm install          # once, for the end-to-end tests
npm run test:e2e     # should end: All 9 scripts passed
```

On a Mac, the browser tests need Chrome's path:
`CHROMIUM_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" npm run test:e2e`

Optional: put your name in `LICENSE` in place of `[Your Name]`.

## 2. Create the repo and push

1. On github.com: **New repository**. Name `fitness-tracker`, **Public** (free GitHub Pages needs a public repo).
   Leave "Add a README", ".gitignore" and "license" **unticked**, because the folder already has them.
2. In the `fitness-tracker` folder:
   ```sh
   git init -b main
   git add .
   git status            # check: no node_modules/, no tests/e2e/output/, no backup or CSV files
   git commit -m "Fitness tracker: first version"
   git remote add origin https://github.com/<your-username>/fitness-tracker.git
   git push -u origin main
   ```

## 3. Turn on GitHub Pages

1. In the repo: **Settings → Pages**.
2. **Source:** Deploy from a branch. **Branch:** `main`, folder `/ (root)`. **Save**.
3. Wait a minute or two. The **Actions** tab shows "pages build and deployment". When it's green, the URL is shown at the top of Settings → Pages.
4. Open `https://<your-username>.github.io/fitness-tracker/` on the laptop to check it loads.

The `.nojekyll` file in the repo tells GitHub to serve the files as they are, without running them through its Jekyll site builder.

## 4. Install on the iPhone

**Install first, then add data.** The home screen app keeps its own data, separate from Safari's.
Anything you enter or import in a Safari tab won't show up in the installed app.

1. Open the URL in **Safari** on the iPhone.
2. Tap **Share** (the square with the arrow) → **Add to Home Screen** → check the name says "Fitness" → **Add**.
3. Close Safari. Open **Fitness** from the home screen. It should open full screen, with no Safari address bar.
4. **Check it works offline:** with the app opened once online, turn on Aeroplane Mode, close the app fully (swipe it away), and open it again. It should load as normal. Turn Aeroplane Mode off.
5. **Bring in your notes:** Data → **Paste notes** → paste from Apple Notes (or **Spreadsheet (CSV)** for a CSV file) → Preview → fix or untick rows → Import.
6. Data → **Back up now** and save the file to Files (iCloud Drive is a good place).

> **Deleting the home screen icon deletes all the app's data.** Back up first if you ever remove or reinstall it.
> Restore from a backup with Data → Choose backup file.

## 5. On-phone checklist

Things that can only be checked on a real iPhone. Note anything that's off and bring it back for fixing.

- [ ] **Rest timer:** log a set with the **silent switch on**. Does it beep? (If not, a sound toggle can be added. iOS may pause music when the app plays sound, which is why it isn't on by default.)
- [ ] **Screen stays on** while the timer runs in the installed app.
- [ ] **The timer bar doesn't cover Log set.**
- [ ] **Export CSV files:** the share sheet opens and all 3 CSVs save to Files.
- [ ] **Back up now:** the JSON file saves to Files.
- [ ] **Restore:** in Choose backup file, the `.json` backup can be picked (not greyed out).
- [ ] **CSV apostrophes:** open the workouts CSV in Excel, Numbers and Google Sheets. Notes that start with `-`, `+`, `=` or `@` have a leading `'` so spreadsheets don't treat them as formulas. Does the `'` show? If it's annoying, it can be removed.
- [ ] **Data stays separate:** something entered in the installed app doesn't appear when you open the URL in a Safari tab (that's expected).

## Updating the app later

1. Make the change, then bump `VERSION` in `sw.js` (`v1` → `v2`). Without this, phones keep the old version.
2. Run the tests (step 1), commit and push.
3. Wait for the green Pages build.
4. On the phone, open the app while online, close it fully, and open it again. The new version shows from that second launch.

Your data isn't touched by updates. It lives on the phone, not in the app files.
