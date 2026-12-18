"""
GFET curation app: a local page, opened in the browser, for now made for macOS only (not yet tested on Linux or Windows).

1. Curate a new dataset: choose a data folder, e.g. somewhere/data. Every data file of the folder and of all its
   subfolders is loaded into one JSON file, always next to the folder and with its name: somewhere/data.json. It starts with the path of the data folder
   ("Data_folder"), then holds the curves ("Curves"), one entry per curve (file × channel): Path (relative to the
   folder), Header (the "key:value" items of the first two lines), Channel (without spaces: "ai5 -B2" → "ai5-B2"),
   V_for, V_back, I_for, I_back, and Status. Every field starts with a capital.
   A folder already curated (its JSON exists), or a subfolder of one, cannot be loaded: open its JSON instead.
   A folder whose subfolders were curated on their own before: the statuses of their JSON files are taken over into
   the JSON of the folder, then those JSON files are deleted.
   Or open an existing curated dataset: a JSON made before, to go on with its curation; the statuses are saved back
   into it. Its data folder is read again: the JSON is brought up to date (files deleted from the folder are taken out
   of it, new files come in uncertain), and the page lists what changed.
2. Curate the curves: they all start uncertain; mark each one kept or removed. One plot per curve, or the curves
   that share the values of the fields checked (path, channel, header items) on the same plot. The statuses are saved
   in the JSON.
   Or curate them with a model (gfet_curation/model.py, needs numpy and scikit-learn): trained on the curves curated by
   hand of this JSON and of other curated JSON files, it curates all the other curves (kept or removed, marked
   "Curated_by": "model" with its "Confidence"), to be checked by hand.

Run:    python3 curation_app.py [--folder FOLDER] [--port PORT] [--no-browser] [--verbose]
Only Python 3.10+ is needed (no other package; numpy and scikit-learn only to curate with a model). The server listens on this computer only (127.0.0.1).
"""
import argparse
import json
import math
import os
import random
import string
import subprocess
import sys
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

from gfet_curation.model import MODEL_FIELDS, by_model, is_example, train_and_predict
from gfet_curation.raw_files import STATUSES, check_entries, load_folder, read_entries, save_entries

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE_PATH = os.path.join(HERE, "gfet_curation", "app.html")
DEFAULT_FOLDER = os.path.join(os.path.dirname(HERE), "data")  # proposed at start: ../data, next to the repository
DEFAULT_PORT = 8765
V_TOL = 1e-3  # V: two curves have the same voltage sweep when their grids differ by less than this at every point

# Opens one of the system's dialogs in its own process (Tk must run on the main thread, and may be missing).
# argv: "folder" or "json", then the initial folder
NATIVE_DIALOG = """
import sys, tkinter
from tkinter import filedialog
root = tkinter.Tk(); root.withdraw(); root.attributes("-topmost", True)
kind, initial = sys.argv[1], sys.argv[2] or None
if kind == "json":
    path = filedialog.askopenfilename(initialdir=initial, title="Curation JSON",
                                      filetypes=[("JSON", "*.json"), ("All files", "*")])
else:
    path = filedialog.askdirectory(initialdir=initial, title="Data folder")
print(path or "")
"""

# On macOS, Tk's dialog stays hidden (or never shows) when the app is not in front: Apple's own dialog is used
# instead, brought to the front by "activate" (which takes about 2 s). argv: "folder" or "json", then the initial
# folder
NATIVE_DIALOG_MACOS = """
on run argv
    set dialogKind to item 1 of argv  -- not "kind" nor "initial": AppleScript words
    set startFolder to item 2 of argv
    if startFolder is "" then set startFolder to POSIX path of (path to home folder)
    activate
    if dialogKind is "json" then
        set chosenItem to choose file with prompt "Curation JSON" of type {"public.json"} ¬
            default location (POSIX file startFolder)
    else
        set chosenItem to choose folder with prompt "Data folder" default location (POSIX file startFolder)
    end if
    return POSIX path of chosenItem
end run
"""


def is_json(path):
    return path.strip().lower().endswith(".json")


def same_grid(V1, V2, v_tol=V_TOL):
    """Same voltage grid: same number of points, every point-to-point difference < `v_tol` V."""
    return len(V1) == len(V2) and all(abs(a - b) < v_tol for a, b in zip(V1, V2))


def sweep_ids(entries):
    """
    Number of the voltage sweep of each curve, and the sweeps: two curves have the same sweep when their forward
    grids are the same and their backward grids are the same (see `same_grid`). Curves can only go on the same plot
    when they have the same sweep.
    Returns ([sweep number of each curve], [dict(start, stop, n) of each sweep: first and last forward voltage, number
    of points per sweep]).
    """
    sweeps, ids = [], []
    for e in entries:
        for k, s in enumerate(sweeps):
            if same_grid(e["V_for"], s["V_for"]) and same_grid(e["V_back"], s["V_back"]):
                ids.append(k)
                break
        else:
            sweeps.append(e)
            ids.append(len(sweeps) - 1)
    return ids, [dict(start=s["V_for"][0] if s["V_for"] else None, stop=s["V_for"][-1] if s["V_for"] else None,
                      n=len(s["V_for"])) for s in sweeps]


def json_path_for(folder):
    """The JSON of a data folder: always next to it, with its name (somewhere/data → somewhere/data.json).
    Two data folders with the same name in different places thus never share a JSON, and a folder curated before is
    always recognized."""
    folder = os.path.abspath(os.path.expanduser(folder)).rstrip(os.sep) or os.sep
    return os.path.join(os.path.dirname(folder), f"{os.path.basename(folder)}.json")


def curated_json(folder):
    """The JSON that already holds `folder`: its own (it was curated before), or the one of the closest folder above
    it (it is part of a dataset curated before). None when there is none."""
    folder = os.path.abspath(os.path.expanduser(folder)).rstrip(os.sep) or os.sep
    while os.path.dirname(folder) != folder:  # up to the top of the disk
        if os.path.isfile(json_path_for(folder)):
            return json_path_for(folder)
        folder = os.path.dirname(folder)
    return None


def already_curated(folder):
    """The message shown when `folder` cannot be loaded because it was curated before, alone or as part of a bigger
    dataset; None when it can be loaded."""
    json_path = curated_json(folder)
    if not json_path:
        return None
    if json_path == json_path_for(folder):
        return f"⚠ This folder was already curated: {json_path} exists"
    return f"⚠ This folder is part of a folder already curated: {json_path} exists"


def _folders(paths):
    """Every folder (with "/") that holds one of the file `paths`, at any depth."""
    return {"/".join(p.split("/")[:k]) for p in paths for k in range(1, p.count("/") + 1)}


def _changes(before, after, keep=lambda folder: True):
    """(folders, files) in `after` and not in `before` (file paths with "/"): only the highest of the new folders that
    `keep` accepts, and only the files outside them."""
    folders = {f for f in _folders(after) - _folders(before) if keep(f)}
    top = sorted(f for f in folders if not any(f.startswith(g + "/") for g in folders))
    files = sorted(p for p in after - before if not any(p.startswith(f + "/") for f in top))
    return top, files


HIDDEN = "Hidden"  # field of a curve not shown until the model curates it (see Curation.show_percent): true
MIN_PERCENT = 20   # the smallest share of the channels of each file that can be shown


def visible(entry):
    """A curve shown in the curation: not hidden, or hidden but curated since (by the model, to be checked)."""
    return not entry.get(HIDDEN) or entry["Status"] != "uncertain"


def decision(entry):
    """The status of a curve and, when the model curated it, the model's fields (see gfet_curation.model); and Hidden
    when it is hidden."""
    return {"Status": entry["Status"], **{f: entry[f] for f in MODEL_FIELDS if by_model(entry) and f in entry},
            **({HIDDEN: True} if entry.get(HIDDEN) else {})}


def rank(d):
    """Which of two decisions on the same curve wins: curated by hand (2) > curated by the model (1) > uncertain (0)."""
    return 0 if d["Status"] == "uncertain" else 1 if by_model(d) else 2


def sync_with_folder(entries, data_folder):
    """
    Brings the entries of a JSON up to date with the raw files of its data folder, read again: the curves of files
    deleted from the folder are taken out, the curves of new files come in uncertain, the others keep their status
    (and take the values read again). A file still there but that cannot be read any more keeps its curves.
    Returns (entries, check): check = dict(folder, found, updated, added_folders, added_files, deleted_folders,
    deleted_files, errors {path: message}). A curve curated by the model keeps its model's fields. found is False when the JSON has no data folder (older version of the
    app) or when it no longer exists: the entries are then kept as they are.
    """
    check = dict(folder=data_folder, found=False, updated=False, added_folders=[], added_files=[],
                 deleted_folders=[], deleted_files=[], errors={})
    if not data_folder or not os.path.isdir(data_folder):
        return entries, check
    raw, errors = load_folder(data_folder)
    decisions = {(e["Path"], e["Channel"]): decision(e) for e in entries}
    for entry in raw:
        entry.update(decisions.get((entry["Path"], entry["Channel"]), {"Status": "uncertain"}))
    unreadable = [e for e in entries if e["Path"] in errors]  # still there, cannot be read: kept as they are
    synced = sorted(raw + unreadable, key=lambda e: e["Path"])  # stable: the channels keep their order
    before = {e["Path"] for e in entries}
    after = {e["Path"] for e in raw} | (set(errors) & before)  # a new file that cannot be read is not added
    check.update(found=True, updated=synced != entries, errors=errors)
    check["added_folders"], check["added_files"] = _changes(before, after)
    # a folder still there (emptied of its data files) is not a deleted folder: its deleted files are listed
    gone = lambda folder: not os.path.isdir(os.path.join(data_folder, folder))
    check["deleted_folders"], check["deleted_files"] = _changes(after, before, gone)
    return synced, check


def subfolder_jsons(folder):
    """[(JSON, its data folder relative to `folder` with "/"), ...] of the subfolders of `folder`, at any depth,
    curated on their own before (their JSON exists, next to them), the highest first."""
    found = []
    for dirpath, dirnames, _ in os.walk(folder):
        dirnames[:] = sorted(d for d in dirnames if not d.startswith("."))
        for name in dirnames:
            json_path = json_path_for(os.path.join(dirpath, name))
            if os.path.isfile(json_path):
                found.append((json_path, os.path.relpath(os.path.join(dirpath, name), folder).replace(os.sep, "/")))
    return sorted(found, key=lambda f: (f[1].count("/"), f[1]))


def subfolder_statuses(folder):
    """
    The JSON files of the subfolders of `folder` curated before, each brought up to date with its subfolder as it is
    now (see `sync_with_folder`: files deleted since are taken out, new files come in uncertain).
    Returns (statuses, jsons): statuses = {(path relative to `folder`, channel): decision (see `decision`)}; a curve
    curated by hand is never lost to one curated by the model, nor either to an uncertain (see `rank`); when two JSON
    files disagree otherwise, the highest subfolder wins. jsons = [dict(json,
    updated, added_folders, added_files, deleted_folders, deleted_files), ...]: what changed in each subfolder since
    its JSON was made, with paths relative to `folder`. Raises ValueError when one of them cannot be read (nothing is
    merged or deleted then).
    """
    statuses, jsons = {}, []
    for json_path, prefix in subfolder_jsons(folder):
        try:
            _, entries = read_entries(json_path)
            entries = check_entries(entries)
        except (ValueError, UnicodeDecodeError) as error:
            raise ValueError(f"{json_path} (JSON of a subfolder) cannot be read, so it cannot be merged: "
                             f"{str(error).rstrip('.')}. Move or fix it first.") from None
        entries, check = sync_with_folder(entries, os.path.join(folder, *prefix.split("/")))
        jsons.append(dict(json=json_path, updated=check["updated"],
                          **{k: [f"{prefix}/{p}" for p in check[k]]
                             for k in ("added_folders", "added_files", "deleted_folders", "deleted_files")}))
        for e in entries:
            key = (f"{prefix}/{e['Path']}", e["Channel"])
            if key not in statuses or rank(decision(e)) > rank(statuses[key]):
                statuses[key] = decision(e)
    return statuses, jsons


class Curation:
    """The curves loaded and their statuses; every change of status is saved to the JSON file."""

    def __init__(self):
        self.lock = threading.Lock()
        self.folder = self.json_path = None
        self.entries = []
        # the model can be run only in the session where the JSON was created, and if Train a model? was answered Yes
        # (see show_percent)
        self.can_model = False
        self.new_json = False  # the JSON was created in this session
        # A new dataset is curated in memory until Create JSON (see create_json): nothing is written before
        self.created = False
        self.pending_sub_jsons = []  # the JSON files of subfolders merged, deleted when the JSON is created

    def open(self, path):
        """Loads a data folder into the JSON next to it, or opens a JSON made before."""
        path = os.path.abspath(os.path.expanduser(path)).rstrip(os.sep) or os.sep
        if os.path.isfile(path) and is_json(path):
            return self._open_json(path)
        if not os.path.isdir(path):
            raise ValueError(f"Neither a folder nor a .json file: {path}")
        return self._load_folder(path)

    def _open_json(self, json_path):
        """Opens a JSON made before, brought up to date with its data folder (see `sync_with_folder`): the statuses
        are saved back into it."""
        try:
            data_folder, entries = read_entries(json_path)
            entries = check_entries(entries)
        except (ValueError, UnicodeDecodeError) as error:
            raise ValueError(f"Not a JSON of this app: {error}") from None
        entries, check = sync_with_folder(entries, data_folder)
        if check["updated"]:
            save_entries(entries, json_path, data_folder)
        with self.lock:
            self.folder, self.json_path, self.entries, self.can_model = data_folder, json_path, entries, False
            self.new_json, self.created, self.pending_sub_jsons = False, True, []
        return dict(errors=check.pop("errors"), restored=0, merged=[], check=check, **self.summary())

    def _load_folder(self, folder):
        """Loads a data folder, to be curated in memory: its JSON, next to it, is written only by `create_json`
        (Create JSON), and the JSON files of its subfolders merged are deleted only then. Refused when the folder, or
        a folder above it, was curated before (its JSON exists): open that JSON instead."""
        if os.path.dirname(folder) == folder:
            raise ValueError("Choose a data folder, not the top of the disk.")
        json_path = json_path_for(folder)
        blocked = already_curated(folder)
        if blocked:
            raise ValueError(blocked)
        statuses, sub_jsons = subfolder_statuses(folder)  # before anything is written
        entries, errors = load_folder(folder)
        if not entries:
            raise ValueError(f"No data file could be read in {folder}" +
                             (f" ({len(errors)} files skipped)." if errors else " (no .txt file in it)."))
        restored = 0
        for entry in entries:
            merged = statuses.get((entry["Path"], entry["Channel"]))
            if merged and merged["Status"] in STATUSES:
                entry.update(merged)
                restored += merged["Status"] != "uncertain"
        with self.lock:
            self.folder, self.json_path, self.entries, self.can_model = folder, json_path, entries, False
            self.new_json, self.created, self.pending_sub_jsons = True, False, sub_jsons
        return dict(errors=errors, restored=restored, merged=sub_jsons, **self.summary())

    def create_json(self):
        """Create JSON: writes the JSON of the dataset loaded (with what was curated so far), then deletes the JSON
        files of its subfolders merged; from then on, every change is saved in it. Returns the JSON files deleted."""
        with self.lock:
            if not self.json_path or self.created:
                raise ValueError("No new dataset to create a JSON for.")
            blocked = already_curated(self.folder)  # e.g. created meanwhile by another window
            if blocked:
                raise ValueError(blocked)
            save_entries(self.entries, self.json_path, self.folder)
            self.created = True
            for sub_json in self.pending_sub_jsons:  # only once everything is saved in the JSON of the folder
                for path in (sub_json["json"], f"{sub_json['json']}.tmp"):
                    if os.path.exists(path):
                        os.remove(path)
            deleted, self.pending_sub_jsons = self.pending_sub_jsons, []
        return deleted

    def _save(self):
        """Saves the JSON, once it is created (before: the curation is kept in memory)."""
        if self.created:
            save_entries(self.entries, self.json_path, self.folder)

    def summary(self):
        """counts and by_model: the curves shown of each status, and those curated by the model; n_hidden: the curves
        hidden (not shown while uncertain); can_model: whether the model can be run (only in the session where the
        JSON was created, and once Train a model? was answered Yes)."""
        counts, by_the_model, hidden = {s: 0 for s in STATUSES}, {s: 0 for s in STATUSES}, 0
        for entry in self.entries:
            if not visible(entry):
                hidden += 1
                continue
            counts[entry["Status"]] += 1
            by_the_model[entry["Status"]] += by_model(entry)
        return dict(folder=self.folder, json_path=self.json_path, counts=counts, by_model=by_the_model, n_hidden=hidden,
                    can_model=self.can_model, created=self.created,
                    n_entries=len(self.entries), n_files=len({e["Path"] for e in self.entries}))

    def ids(self, status):
        """Curves whose status is `status`: their index, the fields to group them by (path, channel, header) and the
        number of their voltage sweep, and the confidence of the model when it curated them (None otherwise), without
        their values; and the sweeps (see `sweep_ids`)."""
        sweep, sweeps = sweep_ids(self.entries)
        return [{"id": i, "Path": e["Path"], "Channel": e["Channel"], "Header": e.get("Header", {}), "sweep": sweep[i],
                 "Confidence": e.get("Confidence") if by_model(e) else None}
                for i, e in enumerate(self.entries) if e["Status"] == status and visible(e)], sweeps

    def get(self, ids):
        """The curves `ids`."""
        return [dict(id=i, **self.entries[i]) for i in ids if 0 <= i < len(self.entries)]

    def set_statuses(self, statuses):
        """`statuses`: {curve id: status}, chosen by hand. Saves the JSON when something changed; returns the number of
        curves changed. A curve curated by the model and given a status by hand (even the same one: confirmed) is then
        curated by hand; a hidden curve given a status by hand is no longer hidden."""
        with self.lock:
            changed = 0
            for i, status in statuses.items():
                i = int(i)
                if status not in STATUSES or not 0 <= i < len(self.entries):
                    continue
                entry = self.entries[i]
                if entry["Status"] != status or by_model(entry):
                    entry["Status"] = status
                    for f in (*MODEL_FIELDS, HIDDEN):
                        entry.pop(f, None)
                    changed += 1
            if changed:
                self._save()
        return changed

    def model_sort(self, other_jsons=()):
        """
        Trains the model on the curves curated by hand (kept or removed) of this JSON and of `other_jsons`, then curates
        every other curve of this JSON (uncertain, or curated by the model before): kept or removed, with the model's
        fields (see gfet_curation.model). Saves the JSON. Returns dict(examples [dict(json, kept, removed), ...],
        accuracy (None when too few examples), kept, removed: curves curated, **summary).
        """
        with self.lock:
            if not self.json_path:
                raise ValueError("No dataset is open.")
            if not self.can_model:
                raise ValueError("The model can only be run when the JSON is created (Curate a new dataset), after "
                                 "answering Yes to Train a model?, not on a JSON opened again.")
            examples = [e for e in self.entries if is_example(e)]
            sources = [dict(json=self.json_path, kept=sum(e["Status"] == "kept" for e in examples),
                            removed=sum(e["Status"] == "removed" for e in examples))]
            for json_path in dict.fromkeys(os.path.abspath(os.path.expanduser(p)) for p in other_jsons):
                if json_path == self.json_path:
                    continue
                try:
                    _, others = read_entries(json_path)
                    others = [e for e in check_entries(others) if is_example(e)]
                except (OSError, ValueError, UnicodeDecodeError) as error:
                    raise ValueError(f"{json_path} cannot be used as examples: {error}") from None
                examples += others
                sources.append(dict(json=json_path, kept=sum(e["Status"] == "kept" for e in others),
                                    removed=sum(e["Status"] == "removed" for e in others)))
            targets = [e for e in self.entries if not is_example(e)]
            n_hidden = sum(bool(e.get(HIDDEN)) for e in targets)
            predictions, accuracy = train_and_predict(examples, targets)
            for entry, (status, confidence) in zip(targets, predictions):
                entry.update(Status=status, Curated_by="model", Confidence=round(confidence, 3))
            self._save()
            sorted_as = [s for s, _ in predictions]
        return dict(examples=sources, accuracy=accuracy, kept=sorted_as.count("kept"),
                    removed=sorted_as.count("removed"), hidden=n_hidden, **self.summary())

    def show_percent(self, percent):
        """
        Shows only `percent` % (MIN_PERCENT to 100) of the channels of each file, drawn at random (rounded up: at
        least one per file): the other uncertain curves get "Hidden": true, are not shown while uncertain, and are left
        to the model, trained on the curves shown and curated by hand. Curves already curated are never hidden. Saves
        the JSON; returns the number of curves hidden. Answers Yes to Train a model?: only for a JSON just created, and
        the model can then be run.
        """
        if not MIN_PERCENT <= percent <= 100:
            raise ValueError(f"The share of the channels shown must be between {MIN_PERCENT} and 100 %.")
        with self.lock:
            if not self.new_json:
                raise ValueError("A share of the channels can only be chosen when the JSON is created.")
            self.can_model = True
            by_file = {}
            for entry in self.entries:
                by_file.setdefault(entry["Path"], []).append(entry)
            hidden = 0
            for curves in by_file.values():
                shown = {id(e) for e in random.sample(curves, math.ceil(len(curves) * percent / 100))}
                for entry in curves:
                    if id(entry) not in shown and entry["Status"] == "uncertain" and not entry.get(HIDDEN):
                        entry[HIDDEN] = True
                        hidden += 1
            if hidden:
                self._save()
        return hidden

    def show_all(self):
        """Shows every hidden curve (they stay uncertain, or as the model curated them); returns their number."""
        with self.lock:
            shown = 0
            for entry in self.entries:
                if entry.pop(HIDDEN, None):
                    shown += 1
            if shown:
                self._save()
        return shown

    def model_undo(self):
        """Sends every curve curated by the model back to uncertain (a hidden one is hidden again); returns their
        number. Only when the model can be run."""
        with self.lock:
            if not self.can_model:
                raise ValueError("The model can only be run, or undone, when the JSON is created.")
            undone = 0
            for entry in self.entries:
                if by_model(entry):
                    entry["Status"] = "uncertain"
                    for f in MODEL_FIELDS:
                        entry.pop(f, None)
                    undone += 1
            if undone:
                self._save()
        return undone


def browse(path):
    """Subfolders and .json files of `path` for the browser of the page. "" = the drives on Windows, "/" elsewhere."""
    if not path and os.name == "nt":
        drives = [f"{d}:\\" for d in string.ascii_uppercase if os.path.exists(f"{d}:\\")]
        return dict(path="", parent=None, dirs=[dict(name=d, path=d) for d in drives], files=[])
    path = os.path.abspath(os.path.expanduser(path or os.sep))
    if not os.path.isdir(path):
        path = os.path.dirname(path)
    names = sorted((n for n in os.listdir(path) if not n.startswith(".")), key=str.lower)
    dirs = [n for n in names if os.path.isdir(os.path.join(path, n))]
    files = [n for n in names if is_json(n) and os.path.isfile(os.path.join(path, n))]
    parent = os.path.dirname(path)
    if parent == path:  # top of the drive
        parent = "" if os.name == "nt" else None
    return dict(path=path, parent=parent, dirs=[dict(name=n, path=os.path.join(path, n)) for n in dirs],
                files=[dict(name=n, path=os.path.join(path, n)) for n in files])


def pick_native(kind, initial):
    """Folder (kind "folder") or JSON file (kind "json") chosen in the system's dialog ("" when cancelled). Raises RuntimeError when there is no dialog (no
    display, e.g. on a remote machine, or Python without Tk)."""
    if initial and os.path.isfile(initial):
        initial = os.path.dirname(initial)
    if initial and not os.path.isdir(initial):
        initial = ""
    if sys.platform == "darwin":
        command = ["osascript", "-e", NATIVE_DIALOG_MACOS, kind, initial or ""]
    else:
        command = [sys.executable, "-c", NATIVE_DIALOG, kind, initial or ""]
    try:
        done = subprocess.run(command, capture_output=True, text=True, timeout=600)
    except subprocess.TimeoutExpired:
        return ""
    if done.returncode != 0:
        if sys.platform == "darwin" and "-128" in done.stderr:  # cancelled
            return ""
        raise RuntimeError(f"No system dialog here ({done.stderr.strip() or 'no display, or Python without Tk'}): "
                           "use the list of folders of the page.")
    path = done.stdout.strip()
    return path.rstrip("/") or path


def make_handler(curation, default_folder, verbose=False):
    class Handler(BaseHTTPRequestHandler):
        def _send(self, body, content_type="application/json; charset=utf-8", code=200):
            data = body if isinstance(body, bytes) else json.dumps(body, allow_nan=False).encode()
            self.send_response(code)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            url = urlparse(self.path)
            query = {k: v[0] for k, v in parse_qs(url.query).items()}
            try:
                if url.path == "/":
                    with open(PAGE_PATH, "rb") as f:
                        self._send(f.read(), "text/html; charset=utf-8")
                elif url.path == "/api/state":
                    self._send(dict(default_folder=default_folder, **curation.summary()))
                elif url.path == "/api/browse":
                    self._send(browse(query.get("path", "")))
                elif url.path == "/api/json_path":
                    # The JSON of a data folder; why it cannot be loaded (None: it can), and the JSON that already
                    # holds it then
                    path = query.get("path", "")
                    self._send(dict(json_path=json_path_for(path), blocked=already_curated(path),
                                    curated_json=curated_json(path)))
                elif url.path == "/api/sub_jsons":
                    # The JSON files of the subfolders curated before, to be merged (walks the whole folder: asked
                    # only when the folder is about to be loaded, not while browsing)
                    path = query.get("path", "")
                    self._send(dict(sub_jsons=subfolder_statuses(path)[1] if os.path.isdir(path) else []))
                elif url.path == "/api/ids":
                    curves, sweeps = curation.ids(query.get("status", "uncertain"))
                    self._send(dict(curves=curves, sweeps=sweeps, v_tol=V_TOL))
                else:
                    self.send_error(404)
            except (OSError, ValueError) as error:
                self._send(dict(error=str(error)), code=400)

        def do_POST(self):
            url = urlparse(self.path)
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
            try:
                if url.path == "/api/open":
                    self._send(curation.open(body["path"]))
                elif url.path == "/api/pick":
                    self._send(dict(path=pick_native(body.get("kind", "folder"), body.get("initial", ""))))
                elif url.path == "/api/entries":
                    self._send(dict(entries=curation.get(body["ids"])))
                elif url.path == "/api/status":
                    changed = curation.set_statuses(body["statuses"])
                    self._send(dict(changed=changed, **curation.summary()))
                elif url.path == "/api/model_sort":
                    self._send(curation.model_sort(body.get("jsons", [])))
                elif url.path == "/api/create_json":
                    deleted = curation.create_json()
                    self._send(dict(deleted=[d["json"] for d in deleted], **curation.summary()))
                elif url.path == "/api/show_percent":
                    self._send(dict(hidden=curation.show_percent(float(body["percent"])), **curation.summary()))
                elif url.path == "/api/show_all":
                    self._send(dict(shown=curation.show_all(), **curation.summary()))
                elif url.path == "/api/model_undo":
                    self._send(dict(undone=curation.model_undo(), **curation.summary()))
                else:
                    self.send_error(404)
            except (OSError, ValueError, RuntimeError) as error:
                self._send(dict(error=str(error)), code=400)

        def log_message(self, format, *args):
            if verbose:  # every request received, e.g. "POST /api/open HTTP/1.1" 200
                print(f"[request] {format % args}", file=sys.stderr, flush=True)

    return Handler


def main():
    parser = argparse.ArgumentParser(description="Load the GFET data of a folder into the JSON next to it and "
                                                 "curate it by hand")
    parser.add_argument("--folder", default=DEFAULT_FOLDER if os.path.isdir(DEFAULT_FOLDER) else os.path.expanduser("~"),
                        help="data folder (or JSON) proposed at start (default: ../data)")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help=f"default {DEFAULT_PORT}; another free port "
                        "is used if it is taken")
    parser.add_argument("--no-browser", action="store_true", help="do not open the browser")
    parser.add_argument("--verbose", action="store_true", help="print every request received (to find a problem)")
    args = parser.parse_args()

    handler = make_handler(Curation(), os.path.abspath(args.folder), args.verbose)
    try:
        server = ThreadingHTTPServer(("127.0.0.1", args.port), handler)
    except OSError:
        server = ThreadingHTTPServer(("127.0.0.1", 0), handler)  # port taken: any free one
    url = f"http://localhost:{server.server_address[1]}"
    print(f"[info] GFET curation: open {url}  (Ctrl+C to stop)", flush=True)
    if not args.no_browser:
        threading.Timer(0.5, webbrowser.open, [url]).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n[info] Stopped")


if __name__ == "__main__":
    main()
