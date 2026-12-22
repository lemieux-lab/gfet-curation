# Label transfer curves (Electron app)

Label the GFET transfer curves of data files (keep / uncertain / remove) and download one JSON per data file.

## Install and run

To use the app, nothing to install: download the `.dmg` (macOS), `.zip` (Windows) or `.AppImage` (Linux) from the
[Releases page](https://github.com/lemieux-lab/gfet-curation/releases/latest) (see the [README](../README.md)).

To run it from its code: needs Node.js (`brew install node` on macOS). From this folder:

```bash
npm install   # once: installs Electron
npm start     # opens the app
npm test      # tests of the reading and writing of the files and of the model
npm run dist  # builds dist/label-transfer-curves-<version>-macos.dmg, for Apple Silicon and Intel
npm run dist:win    # dist/label-transfer-curves-<version>-windows.zip (x64): unzip, run Label transfer curves.exe
npm run dist:linux  # dist/label-transfer-curves-<version>-linux.AppImage
```

The app built is signed ad hoc (no Apple developer account): macOS asks to allow it once (*Open Anyway*).

## Usage

1. Open **data files** (`.txt`), or folders of them (subfolders included), or **JSON files** downloaded before, or
   folders of them: click a box of the home page, or drop files or folders on it. *Add data…* / *Add JSON…* add more
   later. A file that cannot be read is listed with the reason.

   **A data file is loaded once**, however it comes: given twice, in a folder and in one of its subfolders (in any
   order), or as a data file and as its JSON. Its JSON goes into the folders of the biggest folder given (B, then A
   holding B: `A/B/...`, like the rest of A). Its labels are merged curve by curve: a label by hand wins over one by
   the model, which wins over uncertain.
2. Label the curves: the tabs *uncertain* / *kept* / *removed* list the curves of each label. To see several curves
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
   `labelled_gfet` otherwise. When that
   folder exists, only the JSON files of the same name are replaced, after asking. The app also asks before closing
   when labels were not downloaded.

   The folder also gets **`labels.csv`**, one row per curve of all its JSON files (rebuilt at each download), to count
   or filter the labels in Excel or pandas: see [labels.csv](#labelscsv-one-row-per-curve).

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

## labels.csv (one row per curve)

```
JSON_file,Date,Channel,Label,Curated_by,Confidence,Source_file
example_data/20261104/run1/gfet_example.json,2026-11-04,ai0-B4,kept,hand,,/…/example_data/20261104/run1/gfet_example.txt
example_data/20261104/run1/gfet_example.json,2026-11-04,ai1-B5,removed,model,0.735,/…/example_data/20261104/run1/gfet_example.txt
```

`Curated_by`: `hand` or `model` for a kept or removed curve, empty when uncertain; `Confidence`: the model's.
`PBS_concentration` and `Soaking_time` are columns too when a file has them. Comma-separated, UTF-8: in pandas
`pd.read_csv("labels.csv")`; in an Excel set to French, open it with *Data › From Text/CSV*. The JSON files remain the
reference: the CSV is rebuilt from them.

## Code (Electron process model)

- [main.js](main.js): the main process: the window, the system dialogs, reading and writing the files.
- [preload.js](preload.js): the only functions the page can call (`window.gfet`); the page has no access to Node.
- [renderer/](renderer/): the page (labeling, plots), it holds the labels in memory until they are downloaded.
- [src/model.js](src/model.js): the model (its own random forest: no package needed), run in a thread of its own by [src/modelWorker.js](src/modelWorker.js).
- [src/rawFile.js](src/rawFile.js): reads a raw data file;
  [src/files.js](src/files.js): folders, JSON files, writing (the JSON files and labels.csv);
  [src/tempData.js](src/tempData.js): the app's internal files in a temporary folder, deleted when it closes (nothing kept).
