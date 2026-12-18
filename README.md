# gfet-curation

A small app to load the GFET transfer curves of a folder into one JSON file and curate them by hand. For now it is made for macOS only (not yet tested on Linux or Windows).

**User guide**: [user_guide.pdf](user_guide.pdf), every step of the curation illustrated with screenshots of the app.

## Installation

Python 3.10 or later, nothing else: run `python3 curation_app.py` from this folder (or `pip install -e .` to import `gfet_curation` elsewhere).

## Usage

```bash
python3 curation_app.py
```

The app opens a page in your browser (otherwise open the address printed in the terminal). Stop it with Ctrl+C. If something does not work, run it with `--verbose`: every request the page sends is printed in the terminal.

The home page has two buttons:

1. **Curate a new dataset**: choose the folder that holds the raw data, e.g. `data` (in the list of folders of the page, or with *Browse folder…*, the system's dialog, which takes about 2 seconds to open on macOS), then *Load this folder*. By default it proposes `../data`, next to this repository (`--folder` to change).

   Every `.txt` file of the folder and of its subfolders is read into **`data.json`, always next to the folder and with its name**: two data folders with the same name in different places never share a JSON. Every curve starts `uncertain`. A file that cannot be read is skipped and listed on the page with the reason. The data folder itself is never written.

   - **Folder already curated** (its JSON exists): the page says `⚠ This folder was already curated: …/data.json exists`, *Load this folder* is blocked (a folder is never loaded twice), and an *Open this JSON* button opens that JSON to go on with its curation.
   - **Subfolder of a folder already curated**, at any depth: blocked the same way (`⚠ This folder is part of a folder already curated: …/data.json exists`), since its curves are already in that JSON; *Open this JSON* opens it.
   - **Subfolders curated on their own before** (e.g. `data/20261104.json` next to `data/20261104`, at any depth): *Load this folder* first says `⚠ 2 subfolders of this folder were already curated. Their JSON will be used, merged into …/data.json, then deleted:` and lists them; the button becomes *Load and merge*. On that second click, each of those JSON files is brought up to date with its subfolder as it is now (deleted files taken out, new files added as `uncertain`), their statuses are taken over into `data.json` (a `kept` or `removed` is never lost to an `uncertain`), and only once `data.json` is saved are they deleted. The summary at the top of the curation says so, and lists, for each of them that had to be updated, the new and deleted folders and files (`⚠ …/data/20261104.json updated:`). If one of them cannot be read, nothing is loaded, merged or deleted.
2. **Open an existing curated dataset**: choose a JSON made before (in the list, or with *Browse JSON…*), then *Open this JSON*. It is opened to go on with its curation; the statuses are saved back into it. Its data folder (`data_folder`, at the start of the JSON) is read again and compared with the JSON:
   - files or folders **deleted** from the data folder are taken out of the JSON;
   - **new** files or folders are added as `uncertain`;
   - the other curves keep their status.

   The JSON is then saved, and the top of the curation lists the new and deleted folders and files and says that the JSON was updated (or that it matches its data folder). A file still there but that cannot be read any more keeps its curves as they are; a new one that cannot be read is not added; both are listed. When the data folder no longer exists, or the JSON does not record it (made by an older version of the app), the JSON is opened as it is and the page says it could not be checked.

Then **curate**: one plot per curve (one file × one channel; forward sweep solid, backward dashed). Mark each curve *keep* or *remove*, then check the *kept* and *removed* tabs.

**Several curves on the same plot**: above the plots, check `channel` and/or `Date` (from the header of the file); the curves that have the same values of the checked fields go on the same plot, each in its own colour, with one row per curve below it to mark it *keep*, *uncertain* or *remove* (a removed curve is faded on the plot). E.g. `channel`: one plot per device with all its runs; `Date`: one plot per day with all its curves; both: one plot per device and per day. Nothing checked: one plot per curve. **Necessary condition** (the *gate voltage sweep* box, always checked, cannot be unchecked): curves go on the same plot only if they also have the same voltage sweep (same number of points, and forward `V_for` and backward `V_back` voltages within `V_TOL` = 1 mV at every point, set in `curation_app.py`); curves of a group with another sweep go on another plot, nothing is removed. The choice is remembered by the browser.

 The statuses are saved in the JSON on every page change. The summary of what was loaded stays at the top until it is closed (✕); *‹ Home* saves the page and goes back to the two buttons.

```
somewhere/
├── data/                  ← raw data (read, never written)
│   ├── 20261104/run1/gfet_example.txt
│   └── …
└── data.json              ← the path of data/, then its curves and their statuses
```

## Terms

| Term | Meaning | Example |
|---|---|---|
| device | a channel of a chip | `ai5-B2` of a chip |
| channel | the name of a device's column in a raw file (`channel` field of the JSON, spaces removed) | `ai5-B2` |
| instrument | the measurement instrument, written by the software as its "DAQ device" (`instrument_id` in `header`) | `PXI1Slot4` |
| `Device ID` | a field of the raw file header, kept as the software writes it (empty in the test files); not a device in the sense above | `""` |

The word *device* is kept for the channel of a chip: the instrument is never called device in this app, even where the raw files do ("DAQ device").

## The JSON

It starts with the path of the data folder, then holds the curves:

```json
{"data_folder": "/Users/me/Desktop/data", "curves": [{"path": "20261104/run1/gfet_example.txt", "channel": "ai0-B4", …}, …]}
```

A JSON made by an older version of the app (a plain list of curves, without `data_folder`) can still be opened.

Each entry of `curves` is one curve (one file × one channel):

| Field | Content |
|---|---|
| `path` | path of the file from the loaded folder, with `/` (e.g. `a_folder/file1.txt`) |
| `header` | the `key:value` items of the first two lines of the file, as text (`Date`, `instrument_id`, `V_ds`, `R_shunt`, `Notes`, …). The date and the measurement instrument (the software's "DAQ device"), written in one broken item by the software (`Date:12/1/2026ÚQ device:PXI1Slot4/`), are split into `Date`: `2026-12-01` and `instrument_id`: `PXI1Slot4` (named instrument, not device: a device is a channel of a chip); the date (MM/DD/YYYY in the raw files) is written YYYY-MM-DD. `Number of Samples` is left out |
| `channel` | channel name without spaces (`ai5 -B2` → `ai5-B2`) |
| `V_for`, `V_back`, `I_for`, `I_back` | forward and backward sweeps: first and second half of the rows |
| `status` | `uncertain`, `kept` or `removed` |

Files expected: two header lines, then the column names separated by tabs (one per channel, plus `V`), then the values. Every `.txt` file of the folder and of all its subfolders is loaded.
