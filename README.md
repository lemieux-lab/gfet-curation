# gfet-curation

A desktop app ([Electron](https://www.electronjs.org)) to **label GFET transfer curves**: open data files, JSON files or
folders of them, label each curve *keep*, *uncertain* or *remove* (by hand, or with a model trained on the curves
labeled by hand), and download one JSON per data file. For now it is made for macOS only (not yet tested on Linux or
Windows).

**User guide**: [user_guide.pdf](user_guide.pdf), every step illustrated with screenshots of the app.

## Installation and usage

Needs [Node.js](https://nodejs.org) (`brew install node` on macOS). Then:

```bash
git clone https://github.com/lemieux-lab/gfet-curation.git
cd gfet-curation/electron
npm install   # once: installs Electron
npm start     # opens the app
```

Everything else (usage, JSON format, code): [electron/README.md](electron/README.md).
