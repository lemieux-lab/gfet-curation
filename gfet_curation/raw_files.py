"""
Load every raw GFET file of a folder (and of all its subfolders) into a list of JSON-ready entries, one per
transfer curve (one file × one channel).

Raw file layout (as written by the measurement software):
    line 1      tab-separated "key:value" items (Device ID, Date, SMU Channel, V_gate(start), V_ds, ...)
    line 2      the same ("Notes:...")
    line 3      the column names, tab-separated: one column per channel (e.g. "ai5 -B2") and the gate voltage "V"
    lines 4+    the values, whitespace-separated: the drain current of each channel (A) and V (V)
Each column is a double sweep: the first half of the rows is the forward sweep, the second half the backward sweep.
"""
import datetime
import json
import math
import os
import re

DATA_EXTENSIONS = (".txt",)  # files loaded (case ignored); hidden files and folders are skipped
N_HEADER_LINES = 2           # "key:value" lines before the column names
VOLTAGE_COLUMN = "V"
DROPPED_HEADER_KEYS = ("Number of Samples",)  # not kept: wrong in the files (281 announced, 282 points per sweep)
ENCODING = "latin-1"         # the header can hold bytes that are not UTF-8; latin-1 decodes any byte
STATUSES = ("uncertain", "kept", "removed")


def harmonize_channel(name):
    """Channel name without any whitespace: "ai5 -B2" → "ai5-B2"."""
    return re.sub(r"\s+", "", name)


def parse_header(lines):
    """{key: value} of the tab-separated "key:value" items of `lines` (values kept as text, "" when empty), without
    the keys of DROPPED_HEADER_KEYS."""
    header = {}
    for line in lines:
        for item in line.split("\t"):
            key, _, value = item.strip().partition(":")
            if key.strip() and key.strip() not in DROPPED_HEADER_KEYS:
                header[key.strip()] = value.strip()
    return _clean_date_instrument(header)


def iso_date(text):
    """The date in `text` as YYYY-MM-DD: an ISO date, or a MM/DD/YYYY date as written by the measurement software
    (12/1/2026 → 2026-12-01). None when `text` holds no valid date."""
    found = re.search(r"(\d{4})-(\d{2})-(\d{2})", text)
    if found:
        year, month, day = map(int, found.groups())
    else:
        found = re.search(r"(\d{1,2})/(\d{1,2})/(\d{4})", text)
        if not found:
            return None
        month, day, year = map(int, found.groups())
    try:
        return datetime.date(year, month, day).isoformat()
    except ValueError:  # e.g. month 13
        return None


def _clean_date_instrument(header):
    """The measurement software writes the date (MM/DD/YYYY) and the measurement instrument (its "DAQ device") in one
    item, with a broken separator between them: "Date:12/1/2026ÚQ device:PXI1Slot4/". Gives "Date": "2026-12-01" and
    "instrument_id": "PXI1Slot4" (right after the date). Called instrument, not device: a device is a channel of a chip.
    A Date without a valid date is left as it is. A well-separated "DAQ device:PXI1Slot4/" item is also given as
    "instrument_id": "PXI1Slot4"."""
    out = {}
    for key, value in header.items():
        if key == "Date":
            out["Date"] = iso_date(value) or value
            instrument = re.search(r"device:\s*(.*?)/*$", value)
            if instrument:
                out["instrument_id"] = instrument.group(1).strip()
        elif key == "DAQ device":
            out["instrument_id"] = value.rstrip("/").strip()
        else:
            out[key] = value
    return out


def load_file(filepath):
    """
    Header and curves of one raw file.
    Returns (header {key: value}, [dict(channel, V_for, V_back, I_for, I_back), ...] in the column order).
    Raises ValueError when the file does not have the expected layout.
    """
    with open(filepath, encoding=ENCODING) as f:
        lines = f.read().splitlines()
    if len(lines) <= N_HEADER_LINES:
        raise ValueError("no column names")
    header = parse_header(lines[:N_HEADER_LINES])
    names_line = lines[N_HEADER_LINES].strip()
    names = re.split(r"\t+", names_line) if "\t" in names_line else names_line.split()
    names = [harmonize_channel(n) for n in names]
    if VOLTAGE_COLUMN not in names:
        raise ValueError(f"no {VOLTAGE_COLUMN} column in the column names")
    if len(set(names)) != len(names):
        raise ValueError(f"repeated column names: {names}")

    rows = []
    for number, line in enumerate(lines[N_HEADER_LINES + 1:], start=N_HEADER_LINES + 2):
        if not line.strip():
            continue
        values = line.split()
        if len(values) != len(names):
            raise ValueError(f"line {number}: {len(values)} values for {len(names)} columns")
        try:
            row = [float(v) for v in values]
        except ValueError:
            raise ValueError(f"line {number}: value that is not a number") from None
        if not all(map(math.isfinite, row)):
            raise ValueError(f"line {number}: infinite or NaN value")
        rows.append(row)
    if not rows or len(rows) % 2:
        raise ValueError(f"{len(rows)} rows of values: an even number is needed (forward + backward sweep)")

    columns = dict(zip(names, map(list, zip(*rows))))
    V = columns.pop(VOLTAGE_COLUMN)
    n = len(V) // 2
    curves = [dict(channel=channel, V_for=V[:n], V_back=V[n:], I_for=I[:n], I_back=I[n:])
              for channel, I in columns.items()]
    return header, curves


def find_files(root):
    """Paths of the data files under `root`, relative to it with "/" separators, sorted."""
    found = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if not d.startswith(".")]
        for name in filenames:
            if not name.startswith(".") and name.lower().endswith(DATA_EXTENSIONS):
                found.append(os.path.relpath(os.path.join(dirpath, name), root).replace(os.sep, "/"))
    return sorted(found)


def load_folder(root):
    """
    Every curve of every data file under `root`.
    Returns (entries, errors): entries = [dict(path, header, channel, V_for, V_back, I_for, I_back, status), ...],
    path relative to `root` with "/" separators, status "uncertain"; errors = {path: message} of the files that
    could not be read (they are skipped).
    """
    entries, errors = [], {}
    for path in find_files(root):
        try:
            header, curves = load_file(os.path.join(root, path))
        except (OSError, ValueError) as error:
            errors[path] = str(error)
            continue
        for curve in curves:
            entries.append(dict(path=path, header=header, **curve, status="uncertain"))
    return entries, errors


ENTRY_FIELDS = ("path", "channel", "V_for", "V_back", "I_for", "I_back")  # needed in a JSON opened instead of a folder


def check_entries(entries):
    """Entries of a JSON opened instead of a folder: raises ValueError when one lacks a field of ENTRY_FIELDS; a
    missing or unknown status becomes "uncertain", a missing header {}."""
    if not isinstance(entries, list) or not entries:
        raise ValueError("The JSON must be a non-empty list of entries (one per curve).")
    for number, entry in enumerate(entries):
        missing = [f for f in ENTRY_FIELDS if not isinstance(entry, dict) or f not in entry]
        if missing:
            raise ValueError(f"Entry {number} of the JSON has no {', '.join(missing)}: not a curation JSON?")
        entry.setdefault("header", {})
        if entry.get("status") not in STATUSES:
            entry["status"] = "uncertain"
    return entries


def save_entries(entries, json_path, data_folder=None):
    """Writes the curation JSON: {"data_folder": the raw data folder (absolute path), "curves": entries}, the data
    folder first. Written to a temporary file first, then renamed, so that an interrupted save never leaves a
    half-written file."""
    os.makedirs(os.path.dirname(os.path.abspath(json_path)), exist_ok=True)
    tmp = f"{json_path}.tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(dict(data_folder=data_folder, curves=entries), f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, json_path)


def read_entries(json_path):
    """(data folder, entries) of a JSON saved by `save_entries`. A JSON of an older version of the app, a plain list
    of entries, gives (None, the list)."""
    with open(json_path, encoding="utf-8") as f:
        content = json.load(f)
    if isinstance(content, dict):
        return content.get("data_folder"), content.get("curves")
    return None, content
