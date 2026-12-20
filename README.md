# gfet-curation

A desktop app ([Electron](https://www.electronjs.org)) to **label GFET transfer curves**: open data files, JSON files or
folders of them, label each curve *keep*, *uncertain* or *remove* (by hand, or with a model trained on the curves
labeled by hand), and download one JSON per data file, with `labels.csv`, a summary with one row per curve. It runs on macOS, Windows and Linux (the Windows and Linux
versions are built but not yet tested).

**User guide**: [user_guide.pdf](user_guide.pdf), every step illustrated with screenshots of the app.

## Download the app (nothing to install)

On the [Releases page](https://github.com/lemieux-lab/gfet-curation/releases/latest), download the file for your
computer. The app is not signed (no paid developer account), so the system warns the first time only.

**macOS** (Apple Silicon and Intel): `label-transfer-curves-<version>-universal.dmg`
1. Open it and drag **Label transfer curves** into **Applications**.
2. The first time only, macOS blocks it. Open it once (double-click, then *Done*), then in **System Settings ›
   Privacy & Security**, click **Open Anyway** next to "Label transfer curves was blocked", and confirm. From then on
   it opens with a double-click.

**Windows** (64-bit): two files, the same app; choose one.
- `label-transfer-curves-<version>-windows-setup.exe`, the **installer**: asks whether to install the app for you
  only (no administrator rights needed) or for everyone on the computer, and in which folder; it adds shortcuts in the
  Start menu and on the desktop, and an uninstaller in Windows Settings. Then open the app from the Start menu. Best for regular use: it starts fast.
- `label-transfer-curves-<version>-windows-portable.exe`, the **portable** version: nothing is installed, no shortcut;
  double-click the file each time. It starts more slowly (it unpacks itself into a temporary folder at each launch).
  For a computer where you cannot or do not want to install anything, or to try the app.

The first time, Windows SmartScreen may say "Windows protected your PC": click **More info**, then **Run anyway**.

**Linux** (64-bit): `label-transfer-curves-<version>-linux-x86_64.AppImage`. Make it executable once
(`chmod +x label-transfer-curves-*.AppImage`, or *Properties › Allow executing file as program*), then double-click it.
On recent Ubuntu, AppImages need `libfuse2` (`sudo apt install libfuse2`).

Usage, JSON format and code: [electron/README.md](electron/README.md).

## For developers

Needs [Node.js](https://nodejs.org) (`brew install node`). From `electron/`: `npm install` once, then `npm start` to
run the app from its code, `npm test` for the tests, and `npm run dist` to build the `.dmg` (in `electron/dist/`) to
attach to a GitHub release; `npm run dist:win` and `npm run dist:linux` build the Windows `.exe` files and the Linux
`.AppImage` (all three from a Mac: `npm run dist:all`).

**Publish a new version**: change `version` in `electron/package.json` (e.g. `0.2.0`), commit, then push a tag with
the same number: `git tag v0.2.0 && git push origin v0.2.0`. The [Release workflow](.github/workflows/release.yml) runs
the tests, builds the app on macOS, Windows and Linux, and publishes the files as the GitHub release `v0.2.0`
(follow it in the *Actions* tab). It stops if the tag does not match `version`.
