// Reads one raw GFET data file (a port of gfet_curation/raw_files.py).
//
// Raw file layout (as written by the measurement software):
//   line 1      tab-separated "key:value" items (Device ID, Date, SMU Channel, V_gate(start), V_ds, ...)
//   line 2      the same ("Notes:...")
//   line 3      the column names, tab-separated: one column per channel (e.g. "ai5 -B2") and the gate voltage "V"
//   lines 4+    the values, whitespace-separated: the drain current of each channel (A) and V (V)
// Each column is a double sweep: the first half of the rows is the forward sweep, the second half the backward sweep.
const fs = require("fs");

const N_HEADER_LINES = 2;                         // "key:value" lines before the column names
const VOLTAGE_COLUMN = "V";
const DROPPED_HEADER_KEYS = ["Number of Samples"]; // wrong in the files (281 announced, 282 points per sweep)
const ENCODING = "latin1";                         // the header can hold bytes that are not UTF-8

// Channel name without any whitespace: "ai5 -B2" → "ai5-B2"
const harmonizeChannel = name => name.replace(/\s+/g, "");

// The date in `text` as YYYY-MM-DD: an ISO date, or a MM/DD/YYYY date (12/1/2026 → 2026-12-01). null when none.
function isoDate(text) {
  let year, month, day, m = text.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (m) [year, month, day] = m.slice(1).map(Number);
  else {
    m = text.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (!m) return null;
    [month, day, year] = m.slice(1).map(Number);
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return d.toISOString().slice(0, 10);
}

// The software writes the date and the instrument in one item with a broken separator:
// "Date:12/1/2026ÚQ device:PXI1Slot4/" → Date: "2026-12-01", Instrument_id: "PXI1Slot4"
function cleanDateInstrument(header) {
  const out = {};
  for (const [key, value] of Object.entries(header)) {
    if (key === "Date") {
      out.Date = isoDate(value) || value;
      const instrument = value.match(/device:\s*(.*?)\/*$/);
      if (instrument) out.Instrument_id = instrument[1].trim();
    } else if (key === "DAQ device") out.Instrument_id = value.replace(/\/+$/, "").trim();
    else out[key] = value;
  }
  return out;
}

function parseHeader(lines) {
  const header = {};
  for (const line of lines)
    for (const item of line.split("\t")) {
      const s = item.trim(), i = s.indexOf(":");
      const key = (i < 0 ? s : s.slice(0, i)).trim(), value = i < 0 ? "" : s.slice(i + 1).trim();
      if (key && !DROPPED_HEADER_KEYS.includes(key)) header[key] = value;
    }
  return cleanDateInstrument(header);
}

function columnNames(line) {
  line = line.trim();
  const names = (line.includes("\t") ? line.split(/\t+/) : line.split(/\s+/)).map(harmonizeChannel);
  if (!names.includes(VOLTAGE_COLUMN)) throw new Error(`no ${VOLTAGE_COLUMN} column in the column names`);
  if (new Set(names).size !== names.length) throw new Error(`repeated column names: ${names.join(", ")}`);
  return names;
}

// {header, curves: [{Channel, V_for, V_back, I_for, I_back}, ...] in the column order}. Throws when the layout is wrong.
function parseDataText(text) {
  const lines = text.split(/\r\n|\r|\n/);
  if (lines.length <= N_HEADER_LINES || !lines[N_HEADER_LINES].trim()) throw new Error("no column names");
  const header = parseHeader(lines.slice(0, N_HEADER_LINES));
  const names = columnNames(lines[N_HEADER_LINES]);
  const rows = [];
  for (let k = N_HEADER_LINES + 1; k < lines.length; k++) {
    if (!lines[k].trim()) continue;
    const values = lines[k].trim().split(/\s+/);
    if (values.length !== names.length) throw new Error(`line ${k + 1}: ${values.length} values for ${names.length} columns`);
    const row = values.map(Number);
    if (row.some(Number.isNaN)) throw new Error(`line ${k + 1}: value that is not a number`);
    if (!row.every(Number.isFinite)) throw new Error(`line ${k + 1}: infinite value`);
    rows.push(row);
  }
  if (!rows.length || rows.length % 2) throw new Error(`${rows.length} rows of values: an even number is needed (forward + backward sweep)`);
  const n = rows.length / 2, column = j => rows.map(r => r[j]);
  const V = column(names.indexOf(VOLTAGE_COLUMN));
  const curves = names.map((name, j) => [name, j]).filter(([name]) => name !== VOLTAGE_COLUMN).map(([Channel, j]) => {
    const I = column(j);
    return {Channel, V_for: V.slice(0, n), V_back: V.slice(n), I_for: I.slice(0, n), I_back: I.slice(n)};
  });
  return {header, curves};
}

const loadDataFile = filepath => parseDataText(fs.readFileSync(filepath, ENCODING));

module.exports = {parseDataText, loadDataFile, isoDate, harmonizeChannel};
