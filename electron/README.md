# Label transfer curves (Electron app)

Label the GFET transfer curves of data files (keep / uncertain / remove) and download one JSON per data file.

## Install and run

Needs Node.js (`brew install node` on macOS). From this folder:

```bash
npm install   # once: installs Electron
npm start     # opens the app
npm test      # tests of the reading and writing of the files
```

## Usage

1. Open **data files** (`.txt`), or folders of them (subfolders included), or **JSON files** downloaded before, or
   folders of them: click a box of the home page, or drop files or folders on it. *Add data…* / *Add JSON…* add more
   later. A file given twice is loaded once; a file that cannot be read is listed with the reason.
2. Label the curves: the tabs *uncertain* / *kept* / *removed* list the curves of each label.
3. **Download JSON**: for one file, choose its name; for several, choose a folder: each JSON goes into the folders of
   its data file (`data/20261104/run1/gfet_example.json`). The app asks before replacing a file, and before closing
   when labels were not downloaded.

A JSON of the older Python app (one JSON for a whole folder) can also be opened: it is split into one JSON per data
file, its statuses as labels.

## JSON format (one per data file)

```json
{"Source_file": "/…/data/20261104/run1/gfet_example.txt",
 "Header": {"Date": "2026-11-04", "Instrument_id": "PXI1Slot4", "V_ds": "0.050", "…": "…"},
 "Curves": [{"Channel": "ai0-B4", "Label": "kept", "V_for": […], "V_back": […], "I_for": […], "I_back": […]}]}
```

`Label`: `uncertain`, `kept` or `removed`. Currents in A, voltages in V.

## Code (Electron process model)

- [main.js](main.js): the main process: the window, the system dialogs, reading and writing the files.
- [preload.js](preload.js): the only functions the page can call (`window.gfet`); the page has no access to Node.
- [renderer/](renderer/): the page (labeling, plots), it holds the labels in memory until they are downloaded.
- [src/rawFile.js](src/rawFile.js): reads a raw data file (same result as `gfet_curation/raw_files.py`);
  [src/files.js](src/files.js): folders, JSON files, writing.
