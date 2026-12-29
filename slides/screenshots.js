// Remakes the app screenshots of the slides, with example_data (home, loaded, labeled, download, kept, group-sweep,
// update, reopened, updated, model-start, model, model-again), by driving the app's page (its preload and renderer) in a window
// of 1400 × 860 at 2x. The macOS dialogs and the drop-* images (the mouse dragging files) are not made here.
//
// From the root of the repository:
//   electron/node_modules/.bin/electron slides/screenshots.js [output folder, default slides/images]
const {app, BrowserWindow, ipcMain} = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");
const {Worker} = require("worker_threads");

const ROOT = path.join(__dirname, "..");
const E = path.join(ROOT, "electron");
const DATA = path.join(ROOT, "example_data");
const arg = process.argv.slice(2).find(a => !a.startsWith("-") && path.resolve(a) !== __filename);
const OUT = path.resolve(arg || path.join(__dirname, "images"));
const {loadPaths, writeJson, saveInPlace} = require(path.join(E, "src", "files"));

app.commandLine.appendSwitch("force-device-scale-factor", "2");
// The calls of main.js the page needs here (no dialog: the paths are given to load-paths); the model runs in its
// thread, as in main.js
ipcMain.handle("load-paths", (_e, paths, kind) => loadPaths(paths, kind));
ipcMain.handle("update", (_e, items) => saveInPlace(items));
ipcMain.handle("sort-with-model", (_e, examples, targets) => new Promise((resolve, reject) => {
  const worker = new Worker(path.join(E, "src", "modelWorker.js"), {workerData: {examples, targets}});
  worker.once("message", m => m.error ? reject(new Error(m.error)) : resolve(m.result));
  worker.once("error", reject);
}));
ipcMain.on("unsaved", () => {});
ipcMain.on("pending", () => {});

const sleep = ms => new Promise(r => setTimeout(r, ms));
let win;
const js = code => win.webContents.executeJavaScript(code);

// A new page; the scroll bar hidden unless asked for (the page is not scrolled)
async function fresh(scrollbar = false) {
  await win.loadFile(path.join(E, "renderer", "index.html"));
  await sleep(300);
  if (!scrollbar) await win.webContents.insertCSS("::-webkit-scrollbar { display: none; }");
}
async function load(p, kind = "data") {
  await js(`load(window.gfet.loadPaths(${JSON.stringify([p])}, "${kind}"))`); await sleep(300);
}
// A click on the label button `l` of tile k of the grid (one curve per tile)
const click = (k, l) => js(`document.querySelectorAll("#grid .tile")[${k}]` +
  `.querySelector('.choices button[data-l="${l}"]').click()`);
// Checks a field of "Same plot for the curves with the same"
const check = f => js(`(() => { const b = document.querySelector('#fields input[value="${f}"]');` +
  " b.checked = true; b.onchange(); })()");
// rect: only that part of the page ({x, y, width, height}, CSS pixels), the whole window otherwise
async function shot(name, rect) {
  // a new frame painted first (otherwise the capture can be the previous one)
  await sleep(300); win.webContents.invalidate();
  await js("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))"); await sleep(300);
  let img;
  // the capture fails now and then (UnknownVizError): tried again
  for (let k = 1; !img; k++) {
    try { img = await win.webContents.capturePage(rect); } catch (e) { if (k === 3) throw e; await sleep(1000); }
  }
  fs.writeFileSync(path.join(OUT, name + ".png"), img.toPNG());
  console.log(`${name}.png`, img.getSize());
}

app.whenReady().then(async () => {
  try {
    fs.mkdirSync(OUT, {recursive: true});
    win = new BrowserWindow({width: 1400, height: 860, useContentSize: true,
      webPreferences: {preload: path.join(E, "preload.js"), contextIsolation: true, sandbox: true, backgroundThrottling: false}});

    // home: nothing loaded, the mouse on the box Load raw data; only the top of the page (the rest is empty)
    await fresh(); await js(`document.querySelector('.drop[data-kind="data"]').classList.add("over")`);
    await shot("home", {x: 0, y: 0, width: 1400, height: 300});

    // loaded: the 9 files; labeled: 4 curves removed
    await fresh(); await load(DATA); await shot("loaded");
    for (const k of [0, 12, 14, 22]) await click(k, "removed");
    await js("window.scrollTo(0, 0)"); await shot("labeled");

    // download: the page of labeled, Download JSON circled in red, most curves still uncertain
    // a red ring around an element (on), or none
    const ring = (sel, on) => js(`void Object.assign(document.querySelector('${sel}').style,` +
      (on ? `{outline: "3px solid #d62728", outlineOffset: "4px", borderRadius: "6px"})` : `{outline: ""})`));
    await ring("#download", true);
    await shot("download");
    await ring("#download", false);

    // kept: every curve labeled, removed when it never passes 1 µA or rises steeply at the start (27 curves)
    await js(`(() => { for (const {curve: c} of allCurves()) {
      const I = c.I_for.map(Math.abs), mid = I[Math.floor(I.length / 2)];
      c.Label = Math.max(...I) < 1e-6 || I[0] > 3 * mid ? "removed" : "kept"; }
      openTab("kept"); })()`);
    // the tab kept circled in red
    await ring("#tabs .kept", true);
    await shot("kept");

    // group-sweep: by channel, page 2: plots of several curves, then the first plots with 1 curve (the longer sweep of 20261209/run2)
    await fresh(true); await load(DATA); await check("Channel");
    await js(`document.getElementById("next").click()`); await sleep(300);
    // scrolled so that the row above it (plots of several curves) starts right under the bar
    await js(`(() => { const ts = [...document.querySelectorAll("#grid .tile")];
      const k = ts.findIndex(t => t.querySelector(".name small").textContent === "(1 curve)");
      const above = ts[k - 4], bar = document.querySelector(".bar").getBoundingClientRect().bottom;
      window.scrollBy(0, above.getBoundingClientRect().top - bar - 10); })()`);
    // the boxes (Gate voltage sweep, always checked, and those that can be checked) in one red ring
    await js(`(() => { const ls = [...document.querySelectorAll("#fields label")];
      const w = document.createElement("span"); ls[0].before(w); w.append(...ls);
      Object.assign(w.style, {outline: "3px solid #d62728", outlineOffset: "4px", borderRadius: "6px", display: "inline-flex", gap: "inherit", fontWeight: "normal"}); })()`);
    await shot("group-sweep");

    // update: just after Download JSON (the 4 curves of labeled removed): Update in its place, circled in red
    await fresh(); await load(DATA);
    for (const k of [0, 12, 14, 22]) await click(k, "removed");
    await js(`(() => { for (const it of items) it.jsonFile = "labelled_example_data/" + it.relPath.replace(/\\.[^.]*$/, ".json");
      showInfo(); showMsg("Saved 9 JSON files in /Users/me/Documents/labelled_example_data. <b>Update</b> now writes to these files.");
      window.scrollTo(0, 0); })()`);
    await ring("#update", true);
    await shot("update");

    // reopened: these labels downloaded (one JSON per data file, 4 curves removed, the others uncertain), then the
    // folder of JSON opened in a new page: on the tab uncertain, the work goes on; Update circled in red
    const json = fs.mkdtempSync(path.join(os.tmpdir(), "gfet-screenshots-"));
    const folder = path.join(json, "labelled_example_data");
    for (const it of await js("items")) writeJson(path.join(folder, ...it.relPath.split("/")), it);
    await fresh(); await load(folder, "json");
    await ring("#update", true);
    await shot("reopened");

    // updated: 3 more curves labeled in this page, scrolled down, then Update: its message stays under the top bar
    for (const [k, l] of [[4, "kept"], [5, "removed"], [7, "kept"]]) await click(k, l);
    await js("window.scrollTo(0, 330)");
    await js(`document.getElementById("update").click()`); await sleep(500);
    console.log("updated:", await js(`document.getElementById("msg").innerText`));
    await shot("updated");
    fs.rmSync(json, {recursive: true, force: true});

    // model-start: the curves of the first 6 files labeled by hand (removed when they never pass 1 µA or rise steeply
    // at the start, kept otherwise), those of the last 3 files uncertain
    const byHand = `(() => { allCurves().forEach(({curve: c}, k) => { if (k >= 96) return;
      const I = c.I_for.map(Math.abs), mid = I[Math.floor(I.length / 2)];
      c.Label = Math.max(...I) < 1e-6 || I[0] > 3 * mid ? "removed" : "kept"; }); openTab("uncertain"); })()`;
    await fresh(); await load(DATA); await js(byHand); await js("window.scrollTo(0, 0)");
    await shot("model-start");

    // model: Label uncertain with a model, then the tab removed, the least sure first (with example_data the model
    // agrees with the labels by hand everywhere: its least sure curves are among the removed ones)
    const runModel = async () => {
      await js(`document.getElementById("model").click()`); await sleep(300);
      while (await js(`document.getElementById("model").disabled`)) await sleep(200);
      await sleep(300); await js("window.scrollTo(0, 0)");
    };
    await runModel();
    console.log("model:", await js(`document.getElementById("msg").innerText`));
    await js(`openTab("removed")`);
    await shot("model");

    // model-again: the 2 least sure curves confirmed (removed), then Run the model again
    await click(0, "removed"); await click(1, "removed");
    await runModel();
    console.log("model again:", await js(`document.getElementById("msg").innerText`));
    await js(`openTab("removed")`);
    await shot("model-again");
  } catch (e) {
    console.error("Screenshots not made:", e.message);
    process.exitCode = 1;
  }
  app.quit();
});
