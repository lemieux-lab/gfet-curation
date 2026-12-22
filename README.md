# GFET PickPlot

A desktop app ([Electron](https://www.electronjs.org)) to **view and label GFET transfer curves**: open data files, JSON files or
folders of them, label each curve *keep*, *uncertain* or *remove* (by hand, or with a model trained on the curves
labeled by hand), and save one JSON per data file. It runs on macOS, Windows and Linux.

**User guide**: [user_guide.pdf](user_guide.pdf).

## Download the app (nothing to install)

On the [Releases page](https://github.com/lemieux-lab/gfet-curation/releases/latest), download the file for your
computer. The app is not signed (no paid developer account), so the system warns the first time only.

**macOS** (Apple Silicon and Intel): `gfet-pickplot-<version>-macos.dmg`
1. Open it and drag **GFET PickPlot** into **Applications**.
2. The first time only, macOS blocks it. Open it once (double-click, then *Done*), then in **System Settings ›
   Privacy & Security**, click **Open Anyway** next to "GFET PickPlot was blocked", and confirm. From then on
   it opens with a double-click.

To remove the app, quit it, then in Finder › Applications drag **GFET PickPlot** to the Trash (or right-click it ›
*Move to Trash*) and empty the Trash. That is all: it keeps nothing on the Mac between launches, and your labels
(the JSON files you saved) are not touched. Optionally, macOS may leave a small settings file:
in Finder, *Go › Go to Folder…* (⇧⌘G), type `~/Library/Preferences`, and move `org.lemieuxlab.gfet-pickplot.plist`
to the Trash.

**Windows** (64-bit): `gfet-pickplot-<version>-windows.zip`. Nothing is installed.
1. Right-click the zip, **Extract All…**, and choose where (Desktop, a USB key…): it makes a folder.
   Double-clicking the zip only shows its content: the app does not run from there.
2. In that folder, double-click **GFET PickPlot.exe** (among many other files: they are the app). To find it
   faster, right-click it › *Show more options* › *Create shortcut*, and move the shortcut to the Desktop.
3. The first time, Windows SmartScreen may say "Windows protected your PC": click **More info**, then **Run anyway**.

To remove the app, delete the folder.

**Linux** (x86-64, not ARM): `gfet-pickplot-<version>-linux.AppImage`. Make it executable once
(`chmod +x gfet-pickplot-*.AppImage`, or *Properties › Executable as Program*), then run it
(`./gfet-pickplot-*.AppImage`, or double-click it if your file manager allows it).
It needs FUSE 2: `sudo apt install libfuse2` on Ubuntu 22.04 and later (`libfuse2t64` on 24.04), `sudo dnf install
fuse-libs` on Fedora; without admin rights, run it with `--appimage-extract-and-run`. On Ubuntu 24.04, if it still
does not start, add `--no-sandbox`. If *Load raw data* opens no file dialog (remote session, minimal desktop), run it with
`--xdg-portal-required-version=99`. To remove it, delete the file.

The app keeps nothing on the computer between launches: its internal files (caches) go into a temporary folder,
deleted when it closes. It writes only the JSON files, where you choose.

Usage, JSON format and code: [electron/README.md](electron/README.md).

## For developers

Needs [Node.js](https://nodejs.org) (`brew install node`). From `electron/`: `npm install` once, then `npm start` to
run the app from its code, `npm test` for the tests, and `npm run dist` to build the `.dmg` (in `electron/dist/`) to
attach to a GitHub release; `npm run dist:win` and `npm run dist:linux` build the Windows `.exe` files and the Linux
`.AppImage` (all three from a Mac: `npm run dist:all`).

**Publish a new version**: change `version` in `electron/package.json` (e.g. `1.0.0`), commit, then push a tag with
the same number: `git tag v1.0.0 && git push origin v1.0.0`. The [Release workflow](.github/workflows/release.yml) runs
the tests, builds the app on macOS, Windows and Linux, and publishes the files as the GitHub release `v1.0.0`
(follow it in the *Actions* tab), then deletes the older releases and their tags (only the latest is offered).
It stops if the tag does not match `version`.
