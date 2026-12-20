// Loads what the user gives (data files, JSON files, folders of them) into "items", one per data file, and writes
// them back as one JSON per item. Runs in the main process (it needs the file system).
//
// An item: {input, name, relPath, sourceFile, header, curves: [{Channel, Label, V_for, V_back, I_for, I_back}]}
//   a curve labeled by the model also has Curated_by: "model" and Confidence (0.5 to 1), until it is labeled by hand
//   input       the file it was read from (absolute path), to skip a file given twice
//   name        what the page shows: the file, relative to what was given ("data/run1/gfet_example.txt")
//   relPath     where its JSON goes, relative to the folder chosen at download ("data/run1/gfet_example.json")
//   sourceFile  the raw data file it comes from (absolute path), or null when unknown
const fs = require("fs");
const path = require("path");
const {loadDataFile} = require("./rawFile");

const LABELS = ["uncertain", "kept", "removed"];
const EXTENSIONS = {data: [".txt"], json: [".json"]};
const CURVE_FIELDS = ["Channel", "V_for", "V_back", "I_for", "I_back"];

const hasExt = (name, kind) => EXTENSIONS[kind].includes(path.extname(name).toLowerCase());
const toJsonName = p => p.replace(/\.[^./]*$/, "") + ".json";
const posix = p => p.split(path.sep).join("/");

// Files of `kind` under `dir` (hidden files and folders skipped), relative to it, sorted
function findFiles(dir, kind) {
  const found = [];
  (function walk(sub) {
    for (const entry of fs.readdirSync(path.join(dir, sub), {withFileTypes: true})) {
      if (entry.name.startsWith(".")) continue;
      const rel = sub ? path.join(sub, entry.name) : entry.name;
      if (entry.isDirectory()) walk(rel);
      else if (entry.isFile() && hasExt(entry.name, kind)) found.push(rel);
    }
  })("");
  return found.sort();
}

function checkCurve(c, where) {
  const missing = CURVE_FIELDS.filter(f => !c || typeof c !== "object" || !(f in c));
  if (missing.length) throw new Error(`${where} has no ${missing.join(", ")}: not a JSON of this app?`);
  for (const f of CURVE_FIELDS.slice(1))
    if (!Array.isArray(c[f]) || !c[f].every(Number.isFinite)) throw new Error(`${where}: ${f} is not a list of numbers`);
  const label = c.Label ?? c.Status ?? c.status;  // Status: the JSON of the older (Python) version of the app
  const curve = {Channel: String(c.Channel), Label: LABELS.includes(label) ? label : "uncertain"};
  if (curve.Label !== "uncertain" && (c.Curated_by ?? c.sorted_by) === "model" && Number.isFinite(c.Confidence))
    Object.assign(curve, {Curated_by: "model", Confidence: c.Confidence});  // labeled by the model, to be checked
  return Object.assign(curve, {V_for: c.V_for, V_back: c.V_back, I_for: c.I_for, I_back: c.I_back});
}

// The items of one JSON file. Two formats:
//  - this app's, one data file: {Source_file, Header, Curves: [{Channel, Label, V_for, ...}]}
//  - the older app's, a whole folder: {Data_folder, Curves: [{Path, Header, Channel, Status, ...}]} (or a bare list):
//    split into one item per Path
function readJson(file, relPath) {
  let content = JSON.parse(fs.readFileSync(file, "utf8"));
  if (Array.isArray(content)) content = {Curves: content};
  if (!content || typeof content !== "object") throw new Error("not a JSON of this app");
  const curves = content.Curves ?? content.curves;
  if (!Array.isArray(curves) || !curves.length) throw new Error("no curves in this JSON");
  const isFolderJson = curves.some(c => c && typeof c === "object" && ("Path" in c || "path" in c));
  if (!isFolderJson)
    return [{input: file, name: relPath, relPath, sourceFile: content.Source_file ?? null,
             header: content.Header && typeof content.Header === "object" ? content.Header : {},
             curves: curves.map((c, k) => checkCurve(c, `Curve ${k + 1}`))}];
  const folder = content.Data_folder ?? content.data_folder ?? null, byPath = new Map();
  curves.forEach((c, k) => {
    const p = String(c.Path ?? c.path);
    if (!byPath.has(p)) byPath.set(p, {input: `${file}#${p}`, name: `${relPath} › ${p}`, relPath: toJsonName(relPath).slice(0, -5) + "/" + toJsonName(p),
      sourceFile: folder ? path.join(folder, p) : null, header: c.Header ?? c.header ?? {}, curves: []});
    byPath.get(p).curves.push(checkCurve(c, `Curve ${k + 1}`));
  });
  return [...byPath.values()];
}

// {items, errors: [{path, message}]} of the paths given (files or folders), read as `kind` ("data" or "json")
function loadPaths(paths, kind) {
  const items = [], errors = [];
  for (const p of paths) {
    let files;  // [absolute path, path relative to what was given, including its name]
    try {
      if (fs.statSync(p).isDirectory()) {
        // a data folder keeps its name in the paths of its JSON (data/run1/gfet_example.json); a folder of JSON files
        // is a download folder (labelled_gfet): opened again, downloaded again, its JSON keep the same paths
        files = findFiles(p, kind).map(rel => [path.join(p, rel),
                                               posix(kind === "data" ? path.join(path.basename(p), rel) : rel)]);
        if (!files.length) errors.push({path: p, message: `no ${EXTENSIONS[kind].join(" or ")} file in this folder`});
      } else if (hasExt(p, kind)) files = [[p, path.basename(p)]];
      else { errors.push({path: p, message: `not a ${EXTENSIONS[kind].join(" or ")} file`}); continue; }
    } catch (e) { errors.push({path: p, message: e.message}); continue; }
    for (const [file, rel] of files) {
      try {
        if (kind === "json") items.push(...readJson(file, rel));
        else {
          const {header, curves} = loadDataFile(file);
          if (!curves.length) throw new Error("no channel column");
          items.push({input: file, name: rel, relPath: toJsonName(rel), sourceFile: file, header,
                      curves: curves.map(c => ({Channel: c.Channel, Label: "uncertain", V_for: c.V_for, V_back: c.V_back,
                                                I_for: c.I_for, I_back: c.I_back}))});
        }
      } catch (e) { errors.push({path: file, message: e.message}); }
    }
  }
  return {items, errors};
}

// The JSON text of an item
const itemJson = item => JSON.stringify({
  Source_file: item.sourceFile, Header: item.header,
  Curves: item.curves.map(c => ({Channel: c.Channel, Label: c.Label,
                                 ...(c.Curated_by === "model" ? {Curated_by: "model", Confidence: c.Confidence} : {}),
                                 V_for: c.V_for, V_back: c.V_back, I_for: c.I_for, I_back: c.I_back})),
});

// Writes through a temporary file, so that an interrupted write never leaves half a JSON
function writeJson(target, item) {
  fs.mkdirSync(path.dirname(target), {recursive: true});
  const tmp = `${target}.tmp`;
  fs.writeFileSync(tmp, itemJson(item), "utf8");
  fs.renameSync(tmp, target);
}

module.exports = {loadPaths, writeJson, itemJson, findFiles, LABELS};
