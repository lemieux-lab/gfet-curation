// node --test test/  (from electron/)
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const {parseDataText, isoDate} = require("../src/rawFile");
const {loadPaths, writeJson, writeCsv, saveInPlace} = require("../src/files");

const RAW = "Device ID:\tDate:11/4/2026\u00daQ device:PXI1Slot4/\tV_ds:0.050\tNumber of Samples:2\nNotes:\n" +
  "ai0-B4\t\tai2 -B3\t\tV\n1e-6\t2e-6\t-0.7\n1.1e-6\t2.1e-6\t1.0\n1.2e-6\t2.2e-6\t1.0\n1.3e-6\t2.3e-6\t-0.7\n";

function tmpDir() { return fs.mkdtempSync(path.join(os.tmpdir(), "gfet-pickplot-")); }

test("parses a raw file: header, channels without spaces, forward and backward sweeps", () => {
  const {header, curves} = parseDataText(RAW);
  assert.deepStrictEqual(header, {"Device ID": "", Date: "2026-11-04", Instrument_id: "PXI1Slot4", V_ds: "0.050", Notes: ""});
  assert.deepStrictEqual(curves.map(c => c.Channel), ["ai0-B4", "ai2-B3"]);
  assert.deepStrictEqual(curves[1], {Channel: "ai2-B3", V_for: [-0.7, 1], V_back: [1, -0.7], I_for: [2e-6, 2.1e-6], I_back: [2.2e-6, 2.3e-6]});
});

test("rejects a wrong layout", () => {
  assert.throws(() => parseDataText(RAW.replace("\tV\n", "\tX\n")), /no V column/);
  assert.throws(() => parseDataText(RAW.replace("2.1e-6\t", "")), /line 5: 2 values for 3 columns/);
  assert.throws(() => parseDataText(RAW + "1\t2\t3\n"), /even number/);
  assert.strictEqual(isoDate("13/1/2026"), null);
});

test("folders: every .txt of the subfolders, one JSON each, with the folders kept; round trip with labels", () => {
  const dir = tmpDir(), data = path.join(dir, "data");
  for (const run of ["run1", "run2"]) {
    fs.mkdirSync(path.join(data, run), {recursive: true});
    fs.writeFileSync(path.join(data, run, "gfet_example.txt"), RAW, "latin1");
  }
  fs.writeFileSync(path.join(data, "bad.txt"), "nothing");
  fs.writeFileSync(path.join(data, ".hidden.txt"), RAW);
  const {items, errors} = loadPaths([data], "data");
  assert.deepStrictEqual(items.map(i => i.relPath), ["data/run1/gfet_example.json", "data/run2/gfet_example.json"]);
  assert.deepStrictEqual(errors.map(e => path.basename(e.path)), ["bad.txt"]);
  assert.ok(items.every(i => i.curves.every(c => c.Label === "uncertain")));

  items[0].curves[0].Label = "kept"; items[0].curves[1].Label = "removed";
  const out = path.join(dir, "out");
  for (const it of items) writeJson(path.join(out, it.relPath), it);
  const again = loadPaths([out], "json");  // the download folder, opened again: the same paths
  assert.deepStrictEqual(again.errors, []);
  assert.deepStrictEqual(again.items.map(i => i.relPath), ["data/run1/gfet_example.json", "data/run2/gfet_example.json"]);
  assert.deepStrictEqual(again.items[0].curves.map(c => c.Label), ["kept", "removed"]);
  assert.deepStrictEqual(again.items[0].curves, items[0].curves);
  assert.strictEqual(again.items[0].sourceFile, path.join(data, "run1", "gfet_example.txt"));
  assert.deepStrictEqual(again.items[0].header, items[0].header);
});

test("reads a JSON of the older app (a whole folder): one item per data file, its statuses as labels", () => {
  const dir = tmpDir(), file = path.join(dir, "data.json");
  const curve = (Path, Channel, Status) => ({Path, Header: {Date: "2026-11-04"}, Channel, Status, V_for: [0, 1], V_back: [1, 0], I_for: [1, 2], I_back: [2, 1]});
  fs.writeFileSync(file, JSON.stringify({Data_folder: "/x/data", Curves: [curve("run1/a.txt", "c1", "kept"),
    curve("run1/a.txt", "c2", "removed"), curve("run2/a.txt", "c1", "uncertain")]}));
  const {items, errors} = loadPaths([file], "json");
  assert.deepStrictEqual(errors, []);
  assert.deepStrictEqual(items.map(i => [i.relPath, i.sourceFile, i.curves.map(c => c.Label)]),
    [["data/run1/a.json", "/x/data/run1/a.txt", ["kept", "removed"]], ["data/run2/a.json", "/x/data/run2/a.txt", ["uncertain"]]]);
});

test("a file of the wrong kind, or a JSON that is not one of this app, is an error", () => {
  const dir = tmpDir(), file = path.join(dir, "x.json");
  fs.writeFileSync(file, JSON.stringify({Curves: [{Channel: "c"}]}));
  assert.match(loadPaths([file], "json").errors[0].message, /no V_for, V_back, I_for, I_back/);
  assert.match(loadPaths([file], "data").errors[0].message, /not a \.txt file/);
});

test("CSV summary: one row per curve of the items, who labeled it, the model's confidence", () => {
  const dir = tmpDir(), data = path.join(dir, "data, 2026");  // a comma in the path: the cell is quoted
  for (const run of ["run1", "run2"]) {
    fs.mkdirSync(path.join(data, run), {recursive: true});
    fs.writeFileSync(path.join(data, run, "gfet_example.txt"), RAW, "latin1");
  }
  const {items} = loadPaths([data], "data");
  items[0].curves[0].Label = "kept";
  Object.assign(items[0].curves[1], {Label: "removed", Curated_by: "model", Confidence: 0.73456});
  items[1].header.PBS_concentration = "0.1x";
  const target = path.join(dir, "labels.csv");
  writeCsv(target, items);
  const text = fs.readFileSync(target, "utf8");
  assert.ok(text.startsWith("\ufeff"));
  assert.ok(!fs.existsSync(`${target}.tmp`));
  const src = f => `"${path.join(data, f, "gfet_example.txt")}"`;
  assert.deepStrictEqual(text.slice(1).split("\r\n"), [
    "JSON_file,Date,PBS_concentration,Channel,Label,Curated_by,Confidence,Source_file",
    `"data, 2026/run1/gfet_example.json",2026-11-04,,ai0-B4,kept,hand,,${src("run1")}`,
    `"data, 2026/run1/gfet_example.json",2026-11-04,,ai2-B3,removed,model,0.735,${src("run1")}`,
    `"data, 2026/run2/gfet_example.json",2026-11-04,0.1x,ai0-B4,uncertain,,,${src("run2")}`,
    `"data, 2026/run2/gfet_example.json",2026-11-04,0.1x,ai2-B3,uncertain,,,${src("run2")}`,
    ""]);
});

test("Save: the JSON files opened written back in place, and nothing else", () => {
  const dir = tmpDir(), data = path.join(dir, "data");
  for (const run of ["run1", "run2"]) {
    fs.mkdirSync(path.join(data, run), {recursive: true});
    fs.writeFileSync(path.join(data, run, "gfet_example.txt"), RAW, "latin1");
  }
  const out = path.join(dir, "labelled_data");
  for (const it of loadPaths([data], "data").items) writeJson(path.join(out, it.relPath), it);
  const before = findAll(out);

  // the folder opened: each JSON file knows its own path
  const {items} = loadPaths([out], "json");
  assert.deepStrictEqual(items.map(i => i.jsonFile), items.map(i => path.join(out, i.relPath)));
  items[0].curves[0].Label = "kept";
  assert.deepStrictEqual(saveInPlace(items), items.map(i => i.jsonFile));
  assert.deepStrictEqual(loadPaths([items[0].jsonFile], "json").items[0].curves.map(c => c.Label), ["kept", "uncertain"]);

  // one JSON file opened alone: only it is written
  const one = loadPaths([path.join(out, "data", "run2", "gfet_example.json")], "json").items;
  one[0].curves[1].Label = "removed";
  saveInPlace(one);
  assert.deepStrictEqual(loadPaths([out], "json").items.map(i => i.curves.map(c => c.Label)),
    [["kept", "uncertain"], ["uncertain", "removed"]]);
  assert.deepStrictEqual(findAll(out), before);  // no other file made (no temporary file)

  // a JSON of the older app has no JSON file to write back
  const old = path.join(dir, "old.json");
  fs.writeFileSync(old, JSON.stringify({Curves: [{Path: "a.txt", Channel: "c", Status: "kept", V_for: [0], V_back: [0], I_for: [1], I_back: [1]}]}));
  assert.strictEqual(loadPaths([old], "json").items[0].jsonFile, undefined);
});

function findAll(dir) {
  return fs.readdirSync(dir, {recursive: true}).map(String).sort();
}
