// The page: choose files, label the curves, download the JSON files. It reaches the files only through window.gfet
// (preload.js); everything loaded stays in memory here until it is downloaded.
const LABELS = ["uncertain", "kept", "removed"];  // also the order of the tabs
const BUTTONS = {kept: "keep", uncertain: "uncertain", removed: "remove"};
const HELP = {uncertain: "Label each curve: keep it, or remove it. The tiles stay on the page until you change tab.",
              kept: "Check the kept curves: send the wrong ones back to uncertain, or remove them.",
              removed: "Check the removed curves: send the wrong ones back to uncertain, or keep them."};
const MODEL_HELP = " The curves sorted by the model come first, the least sure first: a click on a label confirms or " +
                   "corrects one.";
const PAGE_SIZE = 24;
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

let items = [];                   // one per data file: {input, name, relPath, sourceFile, header, curves}
let tab = "uncertain", tabCurves = [], page = 0;  // the curves of the tab, fixed when it is opened
let unsaved = false;              // labels changed since the last download

function setUnsaved(value) { unsaved = value; window.gfet.setUnsaved(value); }
const allCurves = () => items.flatMap(item => item.curves.map(curve => ({item, curve})));
const byModel = c => c.Curated_by === "model";

/* ---------- Messages ---------- */
function showMsg(html, error = false) {
  $("msg").innerHTML = `<div>${html}</div><button class="close" title="Close">✕</button>`;
  $("msg").className = error ? "msg error" : "msg"; $("msg").hidden = false;
  $("msg").querySelector(".close").onclick = () => { $("msg").hidden = true; };
}
const htmlList = lines => "<ul>" + lines.map(l => `<li>${esc(l)}</li>`).join("") + "</ul>";

/* ---------- Loading ---------- */
async function load(promise) {
  let r;
  try { r = await promise; } catch (e) { return showMsg(esc(e.message), true); }
  if (!r) return;  // dialog canceled
  const inputs = new Set(items.map(it => it.input)), relPaths = new Set(items.map(it => it.relPath));
  let added = 0, curves = 0, twice = 0;
  for (const item of r.items) {
    if (inputs.has(item.input)) { twice++; continue; }
    // two files with the same name and folders (given from different places) never share a JSON
    for (let k = 2, base = item.relPath.slice(0, -5); relPaths.has(item.relPath); k++) item.relPath = `${base} (${k}).json`;
    inputs.add(item.input); relPaths.add(item.relPath);
    items.push(item); added++; curves += item.curves.length;
  }
  let html = `Loaded ${plural(added, "file")} (${plural(curves, "curve")}).`;
  if (twice) html += ` ${plural(twice, "file")} already loaded, skipped.`;
  if (r.errors.length) html += ` <b>${plural(r.errors.length, "file")} could not be read:</b>` +
    htmlList(r.errors.map(e => `${e.path}: ${e.message}`));
  showMsg(html, !added);
  if (added) openTab(items.length === added ? "uncertain" : tab);
  showInfo();
}

function showInfo() {
  const loaded = items.length > 0;
  $("info").textContent = loaded ? `${plural(items.length, "file")} · ${plural(allCurves().length, "curve")}` : "";
  for (const id of ["addData", "addJson", "download", "clear", "model"]) $(id).hidden = !loaded;
  $("home").hidden = loaded; $("labeling").hidden = !loaded;
}

for (const drop of document.querySelectorAll(".drop")) {
  const kind = drop.dataset.kind;
  drop.onclick = () => load(window.gfet.open(kind));
  drop.addEventListener("dragover", e => { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", e => {
    e.preventDefault(); drop.classList.remove("over");
    const paths = [...e.dataTransfer.files].map(f => window.gfet.pathOf(f)).filter(Boolean);
    if (paths.length) load(window.gfet.loadPaths(paths, kind));
  });
}
// A file dropped elsewhere would replace the page
document.addEventListener("dragover", e => e.preventDefault());
document.addEventListener("drop", e => e.preventDefault());
$("addData").onclick = () => load(window.gfet.open("data"));
$("addJson").onclick = () => load(window.gfet.open("json"));

$("clear").onclick = () => {
  if (unsaved && !confirm("The labels were not downloaded: they will be lost. Close all anyway?")) return;
  items = []; setUnsaved(false); $("msg").hidden = true; showInfo();
};

/* ---------- Download: one JSON per data file ---------- */
$("download").onclick = async () => {
  $("download").disabled = true;
  try {
    const r = await window.gfet.download(items);
    if (r) {
      setUnsaved(false);
      showMsg(`Saved ${r.files.length === 1 ? "1 JSON file" : `${r.files.length} JSON files`} in ${esc(r.folder)}` +
        ", in the folders of their data files.");
    }
  } catch (e) { showMsg("Not saved: " + esc(e.message), true); }
  $("download").disabled = false;
};

/* ---------- Labeling ---------- */
function openTab(t) {
  tab = t; page = 0;
  // the curves sorted by the model first, the least sure first; then the others, in their order
  const sureness = c => byModel(c) ? c.Confidence : 2;
  tabCurves = allCurves().filter(({curve}) => curve.Label === t).map((x, k) => [x, k])
    .sort(([a, i], [b, j]) => sureness(a.curve) - sureness(b.curve) || i - j).map(([x]) => x);
  showPage();
}

const nPages = () => Math.max(1, Math.ceil(tabCurves.length / PAGE_SIZE));

function showTabs() {
  const counts = Object.fromEntries(LABELS.map(l => [l, 0])), model = {...counts};
  for (const {curve} of allCurves()) { counts[curve.Label]++; model[curve.Label] += byModel(curve); }
  $("tabs").innerHTML = LABELS.map(l => `<button class="${l}${l === tab ? " on" : ""}" data-l="${l}">${l} ` +
    `(${counts[l]}${model[l] ? ` · ${model[l]} by the model` : ""})</button>`).join("");
  $("tabs").querySelectorAll("button").forEach(b => b.onclick = () => openTab(b.dataset.l));
}

function showPage() {
  page = Math.min(Math.max(page, 0), nPages() - 1);
  showTabs();
  $("help").textContent = HELP[tab] + (tabCurves.some(x => byModel(x.curve)) ? MODEL_HELP : "");
  $("pageInfo").textContent = `Page ${page + 1} / ${nPages()} of the ${plural(tabCurves.length, "curve")} ${tab} when this tab was opened`;
  $("prev").disabled = page === 0; $("next").disabled = page === nPages() - 1;
  const shown = tabCurves.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  $("grid").innerHTML = shown.length ? shown.map(tile).join("") : `<p>No ${tab} curve when this tab was opened.</p>`;
  $("grid").querySelectorAll(".choices button").forEach(b => b.onclick = () => {
    const {curve} = shown[+b.dataset.k], box = b.closest(".tile");
    if (curve.Label !== b.dataset.l || byModel(curve)) setUnsaved(true);
    curve.Label = b.dataset.l;
    delete curve.Curated_by; delete curve.Confidence;  // now labeled by hand
    box.querySelector(".by-model")?.remove();
    box.className = `tile ${curve.Label}`;
    box.querySelectorAll(".choices button").forEach(x => x.classList.toggle("on", x === b));
    showTabs();
  });
  window.scrollTo(0, 0);
}

function tile({item, curve}, k) {
  const choices = ["kept", "uncertain", "removed"].map(l =>
    `<button class="${l}${curve.Label === l ? " on" : ""}" data-k="${k}" data-l="${l}">${BUTTONS[l]}</button>`).join("");
  const header = Object.entries(item.header).map(([key, v]) => `<tr><td>${esc(key)}</td><td>${esc(v)}</td></tr>`).join("");
  const sure = byModel(curve) ? Math.round(curve.Confidence * 100) : null;
  const mark = sure === null ? "" : `<span class="by-model" title="Sorted by the model, ${sure}% sure">model ${sure}%</span>`;
  return `<div class="tile ${curve.Label}"><div class="name">${esc(item.name)} · ${esc(curve.Channel)}${mark}</div>` +
    `<div class="choices">${choices}</div>${plotCurve(curve)}` +
    `<details><summary>File header</summary><table>${header}</table></details></div>`;
}

/* ---------- Sort the uncertain curves with a model, trained on the curves labeled by hand ---------- */
// Examples: the curves kept or removed by hand. Sorted: the uncertain curves, and those the model sorted before (it
// may now do better, with more examples).
$("model").onclick = async () => {
  const curves = allCurves().map(x => x.curve);
  const examples = curves.filter(c => c.Label !== "uncertain" && !byModel(c)), targets = curves.filter(c => c.Label === "uncertain" || byModel(c));
  const nKept = examples.filter(c => c.Label === "kept").length, nRemoved = examples.length - nKept;
  if (!nKept || !nRemoved) return showMsg("To train the model, first label by hand at least one curve <b>keep</b> and " +
    `one <b>remove</b> (now ${nKept} kept, ${nRemoved} removed). The more, the better.`, true);
  if (!targets.length) return showMsg("No uncertain curve to sort.");
  $("model").disabled = true;
  showMsg(`Training the model on ${plural(examples.length, "curve")} labeled by hand, then sorting ` +
          `${plural(targets.length, "curve")}…`);
  try {
    const r = await window.gfet.sortWithModel(examples, targets);
    r.predictions.forEach(({label, confidence}, k) =>
      Object.assign(targets[k], {Label: label, Curated_by: "model", Confidence: Math.round(confidence * 1000) / 1000}));
    setUnsaved(true);
    const kept = r.predictions.filter(p => p.label === "kept").length, unsure = r.predictions.filter(p => p.confidence < 0.7).length;
    showMsg(`<b>The model sorted ${plural(targets.length, "curve")}: ${kept} kept, ${targets.length - kept} removed</b>, ` +
      `trained on ${r.nKept} kept and ${r.nRemoved} removed by hand. ` +
      (r.accuracy === null ? "Too few examples to estimate its accuracy (3 of each label are needed). " :
        `Estimated accuracy: ${Math.round(r.accuracy * 100)}% (cross-validation). `) +
      `${unsure ? `${plural(unsure, "curve")} less than 70% sure. ` : ""}` +
      "Check its labels in the kept and removed tabs: its curves come first, the least sure first.");
    openTab(kept ? "kept" : "removed");
  } catch (e) { showMsg("The model could not run: " + esc(e.message), true); }
  $("model").disabled = false;
};

$("prev").onclick = () => { page--; showPage(); };
$("next").onclick = () => { page++; showPage(); };

showInfo();
