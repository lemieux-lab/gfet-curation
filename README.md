# gfet-curation

A desktop app ([Electron](https://www.electronjs.org)) to **label GFET transfer curves**: open data files, JSON files or
folders of them, label each curve *keep*, *uncertain* or *remove* (by hand, or with a model trained on the curves
labeled by hand), and download one JSON per data file. For now it is made for macOS only (not yet tested on Linux or
Windows).

**User guide**: [user_guide.pdf](user_guide.pdf), every step illustrated with screenshots of the app.

## Download the app (nothing to install)

1. On the [Releases page](https://github.com/lemieux-lab/gfet-curation/releases/latest), download
   `label-transfer-curves-<version>-universal.dmg` (Apple Silicon and Intel Macs).
2. Open it and drag **Label transfer curves** into **Applications**.
3. **The first time only**: the app is not signed by Apple, so macOS blocks it. Open it once (double-click, then
   *Done*), then in **System Settings › Privacy & Security**, click **Open Anyway** next to "Label transfer curves
   was blocked", and confirm. From then on it opens with a double-click.

Usage, JSON format and code: [electron/README.md](electron/README.md).

## For developers

Needs [Node.js](https://nodejs.org) (`brew install node`). From `electron/`: `npm install` once, then `npm start` to
run the app from its code, `npm test` for the tests, and `npm run dist` to build the `.dmg` (in `electron/dist/`) to
attach to a GitHub release.
