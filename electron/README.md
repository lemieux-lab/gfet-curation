# GFET PickPlot (Electron app)

Label the GFET transfer curves of data files (keep / uncertain / remove) and download one JSON per data file.

## Install and run

To use the app, nothing to install: download the `.dmg` (macOS), `.zip` (Windows) or `.AppImage` (Linux) from the
[Releases page](https://github.com/lemieux-lab/gfet-curation/releases/latest) (see the [README](../README.md)).

To run it from its code: needs Node.js (`brew install node` on macOS). From this folder:

```bash
npm install   # once: installs Electron
npm start     # opens the app
npm test      # tests of the reading and writing of the files and of the model
npm run dist  # builds dist/gfet-pickplot-<version>-macos.dmg, for Apple Silicon and Intel
npm run dist:win    # dist/gfet-pickplot-<version>-windows.zip (x64): unzip, run GFET PickPlot.exe
npm run dist:linux  # dist/gfet-pickplot-<version>-linux.AppImage
```

The app built is signed ad hoc (no Apple developer account): macOS asks to allow it once (*Open Anyway*).

## Usage

1. Open **data files** (`.txt`), or folders of them (subfolders included), or **JSON files** downloaded before, or
   folders of them: click a box of the home page, or drop files or folders on it (to open other files, *Close all*
   first). A file that cannot be read is listed with the reason.

   **A data file is loaded once**, however it comes: given twice, in a folder and in one of its subfolders (in any
   order), or as a data file and as its JSON. Its JSON goes into the folders of the biggest folder given (B, then A
   holding B: `A/B/...`, like the rest of A). Its labels are merged curve by curve: a label by hand wins over one by
   the model, which wins over uncertain.
2. Label the curves: the tabs *uncertain* / *kept* / *removed* list the curves of each label. Going back to a tab
   opens it on the page where it was left; a click on the open tab goes to its page 1. To see several curves
   on one plot, check the fields they must share: *Channel*, *Date* (and *PBS_concentration*, *Soaking_time* when the
   files have them). *Gate voltage sweep* is always checked: only curves with the same sweep (same voltages, within
   1 mV) go on the same plot. Each curve of a plot has its colour and its own labels; a removed one fades.
3. **Label uncertain with a model** (optional): trains a model (a random forest) on the curves kept and removed by hand,
   then labels the uncertain curves kept or removed. Each gets a badge `model 83%`, its confidence; in each tab,
   the curves labeled by the model come first, the least sure first. A click on a label confirms or corrects one: it
   is then labeled by hand, and loses its badge. The message gives the accuracy of the model, estimated by
   cross-validation (with 3 examples of each label or more). It needs at least one curve kept and one removed by
   hand; the more, the better.

   **Run the model again** (the button, once the model has labeled curves): it is trained again on all the curves
   labeled by hand, the corrections included, and re-evaluates **only the curves with its badge**; a curve labeled by
   hand (even sent back to uncertain) is never touched again. It needs at least one curve labeled by hand since the
   last run (otherwise it would give the same labels); the message says how many curves changed label.
   The curves with the model badge are never training examples, even in the kept or removed tab: the model learns
   only from the curves labeled by hand.
4. **Download JSON**: all the JSON files go into one folder (choose where; it can be renamed), each in the folders of
   its data file: `labelled_example_data/example_data/20261104/run1/gfet_example.json`. The name proposed is `labelled_<folder>` when
   the files come from one folder (`labelled_example_data`), `labelled_<file>` for one file (`labelled_gfet_example`), and
   `labelled_gfet` for several files or folders selected together. When that
   folder exists, only the JSON files of the same name are replaced, after asking. A file is downloaded only once: the files that already have
   a JSON file (opened, or downloaded before) are left out, and the button is hidden when every file has one (JSON files
   opened, or all downloaded): Update writes their new labels (a second copy would not be kept up to date by Update).
5. **Update** (shown once a JSON file of this app is opened, or the JSON files downloaded): writes the labels again, in
   place and without asking, into the JSON files opened or downloaded since the app was opened (or since *Close all*).
   It writes nothing else. Its message says how many curves have another label than in their JSON file before, and stays
   in view when the page is scrolled, until it is closed. The files loaded from data files, or from a JSON of the older
   app, have no JSON file of their own yet: Download JSON them once, then Update writes to the files downloaded.

**Get CSV summary** (home page): choose JSON files of this app, or folders of them (or drop them on the box), then where to
save the CSV (proposed next to them, named after them: `labelled_example_data.csv` for the folder
`labelled_example_data`, `gfet_example.csv` for the file `gfet_example.json`). It writes one row per curve, to count or filter the labels in
Excel or pandas; the JSON files are not opened for labeling. The CSV is a snapshot: make it again after changing labels.

```
JSON_file,Date,Channel,Label,Curated_by,Confidence,Source_file
example_data/20261104/run1/gfet_example.json,2026-11-04,ai0-B4,kept,hand,,/…/example_data/20261104/run1/gfet_example.txt
example_data/20261104/run1/gfet_example.json,2026-11-04,ai1-B5,removed,model,0.735,/…/example_data/20261104/run1/gfet_example.txt
```

`Curated_by`: `hand` or `model` for a kept or removed curve, empty when uncertain; `Confidence`: the model's.
`PBS_concentration` and `Soaking_time` are columns too when a file has them. Comma-separated, UTF-8: in pandas
`pd.read_csv("labelled_example_data.csv")`; in an Excel set to French, open it with *Data › From Text/CSV*.

Before closing the app, or *Close all*, a warning lists what the last label changes were not written to: the JSON files
not updated, and the files never downloaded (click Download JSON).

A JSON of the older (Python) version of the app (one JSON for a whole folder) can also be opened: it is split into one JSON per data
file, its statuses as labels.

## JSON format (one per data file)

```json
{"Source_file": "/…/example_data/20261104/run1/gfet_example.txt",
 "Header": {"Date": "2026-11-04", "Instrument_id": "PXI1Slot4", "V_ds": "0.050", "…": "…"},
 "Curves": [{"Channel": "ai0-B4", "Label": "kept", "V_for": […], "V_back": […], "I_for": […], "I_back": […]}]}
```

`Label`: `uncertain`, `kept` or `removed`. A curve labeled by the model, not checked by hand, also has
`"Curated_by": "model"` and `"Confidence"` (0.5 to 1). Currents in A, voltages in V.

## Code (Electron process model)

- [main.js](main.js): the main process: the window, the system dialogs, reading and writing the files.
- [preload.js](preload.js): the only functions the page can call (`window.gfet`); the page has no access to Node.
- [renderer/](renderer/): the page (labeling, plots), it holds the labels in memory until they are downloaded.
- [src/model.js](src/model.js): the model (its own random forest: no package needed), run in a thread of its own by [src/modelWorker.js](src/modelWorker.js).
- [src/rawFile.js](src/rawFile.js): reads a raw data file;
  [src/files.js](src/files.js): folders, JSON files, writing (the JSON files and the CSV summary);
  [src/tempData.js](src/tempData.js): the app's internal files in a temporary folder, deleted when it closes (nothing kept).
