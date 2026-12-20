// The page: choose files, label the curves, download the JSON files. It reaches the files only through window.gfet
// (preload.js); everything loaded stays in memory here until it is downloaded.
const LABELS = ["uncertain", "kept", "removed"];  // also the order of the tabs
const BUTTONS = {kept: "keep", uncertain: "uncertain", removed: "remove"};
const HELP = {uncertain: "Label each curve: keep it, or remove it. The tiles stay on the page until you change tab.",
              kept: "Check the kept curves: send the wrong ones back to uncertain, or remove them.",
              removed: "Check the removed curves: send the wrong ones back to uncertain, or keep them."};
const PAGE_SIZE = 24;
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

let items = [];                   // one per data file: {input, name, relPath, sourceFile, header, curves}
let tab = "uncertain", tabCurves = [], page = 0;  // the curves of the tab, fixed when it is opened
let unsaved = false;              // labels changed since the last download

function setUnsaved(value) { unsaved = value; window.gfet.setUnsaved(value); }
const allCurves = () => items.flatMap(item => item.curves.map(curve => ({item, curve})));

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
  for (const id of ["addData", "addJson", "download", "clear"]) $(id).hidden = !loaded;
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
      showMsg(r.files.length === 1 ? `Saved ${esc(r.files[0])}.` :
        `Saved ${r.files.length} JSON files in ${esc(r.folder)}, in the folders of their data files.`);
    }
  } catch (e) { showMsg("Not saved: " + esc(e.message), true); }
  $("download").disabled = false;
};

/* ---------- Labeling ---------- */
function openTab(t) {
  tab = t; page = 0;
  tabCurves = allCurves().filter(({curve}) => curve.Label === t);
  showPage();
}

const nPages = () => Math.max(1, Math.ceil(tabCurves.length / PAGE_SIZE));

function showTabs() {
  const counts = Object.fromEntries(LABELS.map(l => [l, 0]));
  for (const {curve} of allCurves()) counts[curve.Label]++;
  $("tabs").innerHTML = LABELS.map(l => `<button class="${l}${l === tab ? " on" : ""}" data-l="${l}">${l} (${counts[l]})</button>`).join("");
  $("tabs").querySelectorAll("button").forEach(b => b.onclick = () => openTab(b.dataset.l));
}

function showPage() {
  page = Math.min(Math.max(page, 0), nPages() - 1);
  showTabs();
  $("help").textContent = HELP[tab];
  $("pageInfo").textContent = `Page ${page + 1} / ${nPages()} of the ${plural(tabCurves.length, "curve")} ${tab} when this tab was opened`;
  $("prev").disabled = page === 0; $("next").disabled = page === nPages() - 1;
  const shown = tabCurves.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  $("grid").innerHTML = shown.length ? shown.map(tile).join("") : `<p>No ${tab} curve when this tab was opened.</p>`;
  $("grid").querySelectorAll(".choices button").forEach(b => b.onclick = () => {
    const {curve} = shown[+b.dataset.k], box = b.closest(".tile");
    if (curve.Label !== b.dataset.l) setUnsaved(true);
    curve.Label = b.dataset.l;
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
  return `<div class="tile ${curve.Label}"><div class="name">${esc(item.name)} · ${esc(curve.Channel)}</div>` +
    `<div class="choices">${choices}</div>${plotCurve(curve)}` +
    `<details><summary>File header</summary><table>${header}</table></details></div>`;
}

$("prev").onclick = () => { page--; showPage(); };
$("next").onclick = () => { page++; showPage(); };

showInfo();
