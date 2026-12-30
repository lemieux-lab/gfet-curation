// The page: choose files, label the curves, save or download the JSON files. It reaches the files only through
// window.gfet (preload.js); everything loaded stays in memory here until it is saved or downloaded.
const LABELS = ["uncertain", "kept", "removed"];  // also the order of the tabs
const BUTTONS = {kept: "keep", uncertain: "uncertain", removed: "remove"};
const HELP = {uncertain: "Label each curve: keep it, or remove it. The tiles stay on the page until you change tab.",
              kept: "Check the kept curves: send the wrong ones back to uncertain, or remove them.",
              removed: "Check the removed curves: send the wrong ones back to uncertain, or keep them."};
const MODEL_HELP = " The curves labeled by the model come first, the least sure first: a click on a label confirms or " +
                   "corrects one.";
const PAGE_SIZE = 24;
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

let items = [];                   // one per data file: {input, name, relPath, sourceFile, header, curves}
let tab = "uncertain", tabCurves = [], page = 0;  // the curves of the tab, fixed when it is opened
let places = {};  // where each tab was left: {tab: {here, after}}, the curves of its page and of the next pages
// item.dirty: its labels changed since its JSON was last written (or since it was loaded)

// What is not written yet, one line each, or "" when everything is: shown before closing the app or Close all
function pendingText() {
  const dirty = items.filter(it => it.dirty), stale = dirty.filter(it => it.jsonFile).length;
  const lines = [];
  if (stale) lines.push(`${plural(stale, "JSON file")} not updated with the last labels.`);
  if (dirty.length > stale) lines.push(`The labels of ${plural(dirty.length - stale, "file")} not downloaded: ` +
    "click Download JSON.");
  return lines.join("\n");
}
// Tells the main process what closing the app would lose
const sendPending = () => window.gfet.setPending(pendingText());
// The labels of these items changed: their JSON files are now out of date
function changed(changedItems) {
  for (const it of changedItems) it.dirty = true;
  sendPending();
}
// The label each curve has in its JSON file (or had when loaded), to count at Update the curves whose label changed
const writtenLabels = new WeakMap();
const setWritten = its => { for (const it of its) for (const c of it.curves) writtenLabels.set(c, c.Label); };
const allCurves = () => items.flatMap(item => item.curves.map(curve => ({item, curve})));
const byModel = c => c.Curated_by === "model";

/* ---------- Messages ---------- */
// sticky: stays in view under the top bar when the page is scrolled, until it is closed
function showMsg(html, error = false, sticky = false) {
  $("msg").innerHTML = `<div>${html}</div><button class="close" title="Close">✕</button>`;
  $("msg").className = "msg" + (error ? " error" : "") + (sticky ? " sticky" : ""); $("msg").hidden = false;
  $("msg").querySelector(".close").onclick = () => { $("msg").hidden = true; };
}
// The bar of the tabs sticks below a sticky message, not under it
new ResizeObserver(() => document.documentElement.style.setProperty("--msg-height",
  `${$("msg").classList.contains("sticky") ? $("msg").offsetHeight : 0}px`)).observe($("msg"), {box: "border-box"});
const htmlList = lines => "<ul>" + lines.map(l => `<li>${esc(l)}</li>`).join("") + "</ul>";

/* ---------- Loading ---------- */
// A data file is loaded once, however it comes (its file, a folder or a subfolder holding it, or its JSON): the key of
// an item is its data file, or the file it was read from when its data file is not known
const keyOf = it => it.sourceFile || it.input;
// Which of two labels of the same curve wins: by hand (2) > by the model (1) > uncertain (0); the same: the one loaded
const rank = c => c.Label === "uncertain" ? 0 : byModel(c) ? 1 : 2;
const depth = relPath => relPath.split("/").length;

// The labels of `item` (the same data file, loaded again) taken into `old`; returns how many labels changed
function mergeInto(old, item) {
  let changed = 0;
  const byChannel = new Map(old.curves.map(c => [c.Channel, c]));
  for (const c of item.curves) {
    const o = byChannel.get(c.Channel);
    if (!o) { old.curves.push(c); continue; }
    if (rank(c) <= rank(o)) continue;
    changed += o.Label !== c.Label;
    o.Label = c.Label; delete o.Curated_by; delete o.Confidence;
    if (byModel(c)) Object.assign(o, {Curated_by: c.Curated_by, Confidence: c.Confidence});
  }
  return changed;
}

// A JSON path no other item has: "data/run1/x.json", else "data/run1/x (2).json", ...
function uniqueRelPath(relPath, except) {
  const taken = new Set(items.filter(it => it !== except).map(it => it.relPath));
  let path = relPath;
  for (let k = 2; taken.has(path); k++) path = `${relPath.slice(0, -5)} (${k}).json`;
  return path;
}

async function load(promise) {
  let r;
  try { r = await promise; } catch (e) { return showMsg(esc(e.message), true); }
  if (!r) return;  // dialog canceled
  const byKey = new Map(items.map(it => [keyOf(it), it]));
  let added = 0, curves = 0, twice = 0, relabeled = 0;
  for (const item of r.items) {
    const old = byKey.get(keyOf(item));
    if (old) {
      twice++;
      const n = mergeInto(old, item);
      if (n) { relabeled += n; changed([old]); }
      if (!old.jsonFile && item.jsonFile) {
        old.jsonFile = item.jsonFile;
        const inFile = new Map(item.curves.map(c => [c.Channel, c.Label]));
        for (const c of old.curves) if (inFile.has(c.Channel)) writtenLabels.set(c, inFile.get(c.Channel));
      }
      // the folders of the biggest folder given win: B, then A holding B → its JSON goes to A/B/..., like the rest of A
      if (depth(item.relPath) > depth(old.relPath)) { old.relPath = uniqueRelPath(item.relPath, old); old.name = item.name; }
      continue;
    }
    item.relPath = uniqueRelPath(item.relPath);  // two files of the same name and folders, from different places
    setWritten([item]);
    items.push(item); byKey.set(keyOf(item), item); added++; curves += item.curves.length;
  }
  let html = `Loaded ${plural(added, "file")} (${plural(curves, "curve")}).`;
  if (twice) html += ` ${plural(twice, "file")} ${twice === 1 ? "was" : "were"} already loaded: kept once` +
    (relabeled ? `, ${plural(relabeled, "label")} taken from the new copy (a label by hand wins over one by the ` +
      "model, which wins over uncertain)." : ", with the labels already given.");
  if (r.errors.length) html += ` <b>${plural(r.errors.length, "file")} could not be read:</b>` +
    htmlList(r.errors.map(e => `${e.path}: ${e.message}`));
  showMsg(html, !added && !twice);
  if (added || twice) openTab(items.length === added ? "uncertain" : tab);
  showInfo();
}

function showInfo() {
  const loaded = items.length > 0;
  $("info").textContent = loaded ? `${plural(items.length, "file")} · ${plural(allCurves().length, "curve")}` : "";
  for (const id of ["download", "clear", "model"]) $(id).hidden = !loaded;
  $("update").hidden = !items.some(it => it.jsonFile);
  // Download JSON only for files that have no JSON file yet (a JSON opened, or downloaded before, is updated instead)
  $("download").hidden = items.every(it => it.jsonFile);
  $("home").hidden = loaded; $("labeling").hidden = !loaded;
}

for (const drop of document.querySelectorAll(".drop")) {
  const kind = drop.dataset.kind;
  drop.onclick = () => kind === "csv" ? csvSummary(null) : load(window.gfet.open(kind));
  drop.addEventListener("dragover", e => { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", e => {
    e.preventDefault(); drop.classList.remove("over");
    const paths = [...e.dataTransfer.files].map(f => window.gfet.pathOf(f)).filter(Boolean);
    if (!paths.length) return;
    if (kind === "csv") csvSummary(paths); else load(window.gfet.loadPaths(paths, kind));
  });
}

// CSV summary of JSON files (chosen when paths is null), written where the user chooses; nothing loaded for labeling
async function csvSummary(paths) {
  let r;
  try { r = await window.gfet.csvSummary(paths); } catch (e) { return showMsg("No CSV written: " + esc(e.message), true); }
  if (!r) return;  // dialog canceled
  let html = r.target ? `Saved the CSV summary of ${plural(r.files, "JSON file")} (${plural(r.curves, "curve")}) in ${esc(r.target)}.`
    : r.files ? "No CSV written." : "No CSV written: no JSON file of this app was found.";
  if (r.errors.length) html += ` <b>${plural(r.errors.length, "file")} could not be read:</b>` +
    htmlList(r.errors.map(e => `${e.path}: ${e.message}`));
  showMsg(html, !r.target);
}
// A file dropped elsewhere would replace the page
document.addEventListener("dragover", e => e.preventDefault());
document.addEventListener("drop", e => e.preventDefault());

$("clear").onclick = () => {
  const pending = pendingText();
  if (pending && !confirm(`Not written yet:\n\n${pending}\n\nThese labels will be lost. Close all anyway?`)) return;
  items = []; places = {}; lastExamples = null; sendPending(); $("msg").hidden = true; showInfo();
};

/* ---------- Download: one JSON per data file ---------- */
// Only the files that have no JSON file yet: a file is never downloaded twice (Update would then write only to the
// last copy), its new labels go into its JSON file with Update
$("download").onclick = async () => {
  const toDownload = items.filter(it => !it.jsonFile), already = items.length - toDownload.length;
  if (!toDownload.length) return showMsg("<b>Nothing to download: every file already has its JSON file</b> (opened, or " +
    "downloaded before). Click <b>Update</b> to write the new labels into them: a new download would make a second " +
    "copy that Update would not keep up to date.", true);
  $("download").disabled = true;
  try {
    const r = await window.gfet.download(toDownload);
    if (r) {
      // Update now writes to these JSON files
      toDownload.forEach((it, k) => { it.jsonFile = r.files[k]; it.dirty = false; });
      setWritten(toDownload);
      sendPending();
      showInfo();
      showMsg(`Saved ${r.files.length === 1 ? "1 JSON file" : `${r.files.length} JSON files`} in ${esc(r.folder)}` +
        ". <b>Update</b> now writes to these files." +
        (already ? ` The other ${plural(already, "file")} already had ${already === 1 ? "its JSON file" : "their JSON files"}: ` +
          "not downloaded again, <b>Update</b> writes to them." : ""));
    }
  } catch (e) { showMsg("Not saved: " + esc(e.message), true); }
  $("download").disabled = false;
};

/* ---------- Update: the JSON files opened or downloaded written again in place ---------- */
$("update").onclick = async () => {
  const toSave = items.filter(it => it.jsonFile), others = items.length - toSave.length;
  $("update").disabled = true;
  try {
    await window.gfet.update(toSave);
    const relabeled = toSave.flatMap(it => it.curves).filter(c => writtenLabels.has(c) && writtenLabels.get(c) !== c.Label);
    setWritten(toSave);
    for (const it of toSave) it.dirty = false;
    sendPending();
    showMsg(`<b>JSON updated: ${plural(relabeled.length, "curve")} changed label</b>` + (others ? `. <b>${plural(others, "file")} ` +
      `${others === 1 ? "has" : "have"} no JSON file yet</b> (loaded from data files, or from a JSON of the older app): ` +
      "use <b>Download JSON</b> for them." : ""), false, true);
  } catch (e) { showMsg("Not updated: " + esc(e.message), true, true); }
  $("update").disabled = false;
};

/* ---------- Labeling: one plot per curve, or the curves that share the values of the checked fields ---------- */
// Colours of the curves of a plot (forward sweep solid, backward dashed, same colour)
const PALETTE = ["#0072B2", "#D55E00", "#009E73", "#CC79A7", "#E69F00", "#56B4E9", "#000000", "#882255", "#44AA99",
                 "#332288", "#999933", "#AA4499", "#117733", "#888888", "#6699CC", "#DDAA33"];
// The fields the curves can be grouped by: "Channel", or "header:<key>" (a key of the header of their file, offered
// only when some curves of the tab have it)
const GROUP_FIELDS = ["Channel", "header:Date", "header:PBS_concentration", "header:Soaking_time"];
const fieldValue = ({item, curve}, f) => f.startsWith("header:") ? item.header[f.slice(7)] ?? "" : curve[f];
const fieldName = f => f.replace(/^header:/, "");
let groupBy = [];  // the fields checked (not kept when the app closes: it keeps nothing)
let groups = [];  // the plots of the tab: [[{item, curve}, ...], ...]

// The voltage sweep of each curve: two curves have the same sweep when their forward voltages are the same and their
// backward voltages are the same (same number of points, every point within V_TOL). Only curves with the same sweep
// go on the same plot.
const V_TOL = 1e-3;
const sweeps = [], sweepIds = new WeakMap();
const sameGrid = (a, b) => a.length === b.length && a.every((v, k) => Math.abs(v - b[k]) < V_TOL);
function sweepOf(c) {
  if (!sweepIds.has(c)) {
    let k = sweeps.findIndex(s => sameGrid(c.V_for, s.V_for) && sameGrid(c.V_back, s.V_back));
    if (k < 0) k = sweeps.push(c) - 1;
    sweepIds.set(c, k);
  }
  return sweepIds.get(c);
}

function openTab(t) {
  tab = t; page = 0;
  // the curves labeled by the model first, the least sure first; then the others, in their order
  const sureness = c => byModel(c) ? c.Confidence : 2;
  tabCurves = allCurves().filter(({curve}) => curve.Label === t).map((x, k) => [x, k])
    .sort(([a, i], [b, j]) => sureness(a.curve) - sureness(b.curve) || i - j).map(([x]) => x);
  showFields(); makeGroups(); showPage();
}

// A click on another tab: opens it where it was left. The place is kept as curves, not as a page number: the tab lists
// again its curves when it opens, so the same number could skip curves never seen. A click on the open tab: page 1.
function switchTab(t) {
  if (t === tab) return openTab(t);
  const end = (page + 1) * perPage();
  places[tab] = page && {here: groups.slice(page * perPage(), end).flat(), after: groups.slice(end).flat()};
  openTab(t);
  if (!places[t]) return;
  const still = xs => xs.map(x => x.curve).filter(c => c.Label === t);
  const here = still(places[t].here);
  // the middle curve of the page left (its page number hardly moves), or the next one if none is still in the tab
  const curve = here[Math.floor(here.length / 2)] || still(places[t].after)[0];
  page = curve ? Math.floor(groups.findIndex(g => g.some(x => x.curve === curve)) / perPage()) : nPages() - 1;
  showPage();
}

// The plots of the tab: the curves with the same values of the checked fields AND the same sweep, in their order
function makeGroups() {
  if (!groupBy.length) { groups = tabCurves.map(x => [x]); return; }
  const byKey = new Map();
  for (const x of tabCurves) {
    const key = JSON.stringify([...groupBy.map(f => fieldValue(x, f)), sweepOf(x.curve)]);
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(x);
  }
  groups = [...byKey.values()];
}

// The checkboxes of the fields; Gate voltage sweep is always checked
function showFields() {
  const fields = GROUP_FIELDS.filter(f => !f.startsWith("header:") || tabCurves.some(({item}) => f.slice(7) in item.header));
  const box = f => `<label><input type="checkbox" value="${esc(f)}"${groupBy.includes(f) ? " checked" : ""}> ${esc(fieldName(f))}</label>`;
  $("fields").innerHTML = "<span>Same plot for the curves with the same:</span>" +
    '<label title="Always: only curves with the same gate voltage sweep can go on the same plot">' +
    '<input type="checkbox" checked disabled> Gate voltage sweep</label>' + fields.map(box).join("");
  $("fields").querySelectorAll("input:not([disabled])").forEach(b => b.onchange = () => {
    groupBy = [...$("fields").querySelectorAll("input:checked:not([disabled])")].map(x => x.value);
    page = 0; makeGroups(); showPage();
  });
}

const perPage = () => groupBy.length ? 12 : 24;
const nPages = () => Math.max(1, Math.ceil(groups.length / perPage()));

function showTabs() {
  const counts = Object.fromEntries(LABELS.map(l => [l, 0])), model = {...counts};
  for (const {curve} of allCurves()) { counts[curve.Label]++; model[curve.Label] += byModel(curve); }
  $("tabs").innerHTML = LABELS.map(l => `<button class="${l}${l === tab ? " on" : ""}" data-l="${l}">${l} ` +
    `(${counts[l]}${model[l] ? ` · ${model[l]} by the model` : ""})</button>`).join("");
  $("tabs").querySelectorAll("button").forEach(b => b.onclick = () => switchTab(b.dataset.l));
  showModelButton();
}

function showPage() {
  page = Math.min(Math.max(page, 0), nPages() - 1);
  showTabs();
  $("help").textContent = HELP[tab] + (tabCurves.some(x => byModel(x.curve)) ? MODEL_HELP : "");
  $("pageInfo").textContent = `Page ${page + 1} / ${nPages()} of the ${plural(tabCurves.length, "curve")} ${tab} when ` +
    `this tab was opened${groupBy.length ? ` (${plural(groups.length, "plot")})` : ""}`;
  $("prev").disabled = page === 0; $("next").disabled = page === nPages() - 1;
  const shown = groups.slice(page * perPage(), (page + 1) * perPage());
  $("grid").innerHTML = shown.length ? shown.map((g, k) => groupBy.length ? groupTile(g, k) : tile(g[0], k)).join("") :
    `<p>No ${tab} curve when this tab was opened.</p>`;
  $("grid").querySelectorAll(".choices button").forEach(b => b.onclick = () => {
    const g = shown[+b.dataset.g], {curve} = g[+b.dataset.k], box = b.closest(".curve-row") || b.closest(".tile");
    if (curve.Label !== b.dataset.l || byModel(curve)) changed([g[+b.dataset.k].item]);
    curve.Label = b.dataset.l;
    delete curve.Curated_by; delete curve.Confidence;  // now labeled by hand
    box.querySelector(".by-model")?.remove();
    box.classList.remove(...LABELS); box.classList.add(curve.Label);
    box.querySelectorAll(".choices button").forEach(x => x.classList.toggle("on", x === b));
    if (groupBy.length) b.closest(".tile").querySelector(".plot").innerHTML = groupPlot(g);  // a removed curve fades
    showTabs();
  });
  window.scrollTo(0, 0);
}

function choicesHtml(curve, g, k) {
  return '<div class="choices">' + ["kept", "uncertain", "removed"].map(l => `<button class="${l}` +
    `${curve.Label === l ? " on" : ""}" data-g="${g}" data-k="${k}" data-l="${l}">${BUTTONS[l]}</button>`).join("") + "</div>";
}
// The mark of a curve labeled by the model, with its confidence
function modelMark(curve) {
  if (!byModel(curve)) return "";
  const sure = Math.round(curve.Confidence * 100);
  return `<span class="by-model" title="Labeled by the model, ${sure}% sure">model ${sure}%</span>`;
}
const headerHtml = (item, title) => `<details><summary>${title}</summary><table>` + Object.entries(item.header)
  .map(([key, v]) => `<tr><td>${esc(key)}</td><td>${esc(v)}</td></tr>`).join("") + "</table></details>";

function tile({item, curve}, g) {  // one curve
  return `<div class="tile ${curve.Label}"><div class="name">${esc(item.name)} · ${esc(curve.Channel)}${modelMark(curve)}</div>` +
    `${choicesHtml(curve, g, 0)}${plotCurve(curve)}${headerHtml(item, "File header")}</div>`;
}

// The plot of a group: each curve in its colour, a removed one faded
const groupPlot = g => plotCurves(g.map(({curve}, k) => ({c: curve, color: PALETTE[k % PALETTE.length], faded: curve.Label === "removed"})));

function groupTile(g, gk) {  // the curves that share the values of the checked fields, and the same sweep
  const title = groupBy.map(f => `${esc(fieldName(f))}: ${esc(fieldValue(g[0], f))}`).join(" · ");
  const rows = g.map(({item, curve}, k) => `<div class="curve-row ${curve.Label}">` +
    `<svg class="swatch" width="14" height="4"><rect width="14" height="4" rx="2" fill="${PALETTE[k % PALETTE.length]}"/></svg>` +
    `<span class="curve-name" title="${esc(item.name)} · ${esc(curve.Channel)}">` +
    `${esc(groupBy.includes("Channel") ? item.name : `${item.name} · ${curve.Channel}`)}</span>` +
    `${modelMark(curve)}${choicesHtml(curve, gk, k)}</div>`).join("");
  return `<div class="tile group"><div class="name">${title} <small>(${plural(g.length, "curve")})</small></div>` +
    `<div class="plot">${groupPlot(g)}</div>${rows}${headerHtml(g[0].item, "File header (first curve)")}</div>`;
}

/* ---------- Label the uncertain curves with a model, trained on the curves labeled by hand ---------- */
// The first run (no curve labeled by the model yet) labels the uncertain curves. Each later run is trained again on
// the curves labeled by hand (the corrections included) and re-evaluates only the curves labeled by the model (the
// ones with its mark): a curve the user labeled, even uncertain, is never touched again.
const isExample = c => c.Label !== "uncertain" && !byModel(c);
let lastExamples = null;  // the examples of the last run: run again with the same ones, it would give the same labels
const examplesKey = curves => curves.map((c, k) => isExample(c) ? k + c.Label[0] : "").join(",");

function showModelButton() {
  const again = allCurves().some(({curve}) => byModel(curve));
  $("model").textContent = again ? "Run the model again" : "Label uncertain with a model";
  $("model").title = again ? "Trains the model again on the curves labeled by hand (your corrections included), then " +
    "re-evaluates only the curves labeled by the model" : "Trains a model on the curves kept and removed by hand, then " +
    "labels the uncertain curves";
}

$("model").onclick = async () => {
  const curves = allCurves().map(x => x.curve);
  const again = curves.some(byModel);
  const examples = curves.filter(isExample), targets = curves.filter(again ? byModel : c => c.Label === "uncertain");
  const nKept = examples.filter(c => c.Label === "kept").length, nRemoved = examples.length - nKept;
  if (!nKept || !nRemoved) return showMsg("To train the model, first label by hand at least one curve <b>keep</b> and " +
    `one <b>remove</b> (now ${nKept} kept, ${nRemoved} removed). The more, the better.`, true);
  if (!targets.length) return showMsg("No uncertain curve to label.");
  const key = examplesKey(curves);
  if (again && key === lastExamples) return showMsg("Nothing was labeled by hand since the last run, so the model " +
    "would give the same labels. First correct at least one curve labeled by the model (or label others), then run it again.", true);
  $("model").disabled = true;
  showMsg(`Training the model on ${plural(examples.length, "curve")} labeled by hand, then ` +
          `${again ? "re-evaluating the" : "labeling"} ${plural(targets.length, "curve")}${again ? " labeled by the model" : ""}…`);
  try {
    const r = await window.gfet.sortWithModel(examples, targets);
    let nChanged = 0;
    r.predictions.forEach(({label, confidence}, k) => {
      nChanged += targets[k].Label !== label;
      Object.assign(targets[k], {Label: label, Curated_by: "model", Confidence: Math.round(confidence * 1000) / 1000});
    });
    lastExamples = key;
    const itemOf = new Map(allCurves().map(({item, curve}) => [curve, item]));
    changed([...new Set(targets.map(c => itemOf.get(c)))]);
    const kept = r.predictions.filter(p => p.label === "kept").length, unsure = r.predictions.filter(p => p.confidence < 0.7).length;
    showMsg((again ? `<b>The model re-evaluated the ${plural(targets.length, "curve")} it had labeled: ${nChanged} ` +
        `changed label</b> (now ${kept} kept, ${targets.length - kept} removed), ` :
        `<b>The model labeled ${plural(targets.length, "curve")}: ${kept} kept, ${targets.length - kept} removed</b>, `) +
      `trained on ${r.nKept} kept and ${r.nRemoved} removed by hand. ` +
      (r.accuracy === null ? "Too few examples to estimate its accuracy (3 of each label are needed). " :
        `Estimated accuracy: ${Math.round(r.accuracy * 100)}% (cross-validation). `) +
      `${unsure ? `${plural(unsure, "curve")} less than 70% sure. ` : ""}` +
      "Check its labels in the kept and removed tabs: the curves labeled by the model come first, the least sure first. " +
      "Correct the wrong ones, then <b>Run the model again</b>: it re-evaluates only the curves it labeled.");
    places = {};  // the order of the tabs changed: each opens on its least sure curves
    openTab(kept ? "kept" : "removed");
  } catch (e) { showMsg("The model could not run: " + esc(e.message), true); }
  $("model").disabled = false;
};

$("prev").onclick = () => { page--; showPage(); };
$("next").onclick = () => { page++; showPage(); };

showInfo();
