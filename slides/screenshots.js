// Remakes the app screenshots of the slides made with example_data (home, loaded, labeled, kept, reopened, twice,
// group-*), by driving the app's page (its preload and renderer) in a window of 1400 × 860 at 2x. The other screenshots
// (the macOS dialogs, and the model ones, made with labelled_pbase_dataset) are not made here.
//
// From the root of the repository:
//   electron/node_modules/.bin/electron slides/screenshots.js [output folder, default slides/images]
const {app, BrowserWindow, ipcMain} = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");

const ROOT = path.join(__dirname, "..");
const E = path.join(ROOT, "electron");
const DATA = path.join(ROOT, "example_data");
const arg = process.argv.slice(2).find(a => !a.startsWith("-") && path.resolve(a) !== __filename);
const OUT = path.resolve(arg || path.join(__dirname, "images"));
const {loadPaths, writeJson} = require(path.join(E, "src", "files"));

app.commandLine.appendSwitch("force-device-scale-factor", "2");
// The two calls of main.js the page needs here (no dialog: the paths are given to load-paths)
ipcMain.handle("load-paths", (_e, paths, kind) => loadPaths(paths, kind));
ipcMain.on("unsaved", () => {});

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
  await sleep(600);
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
      webPreferences: {preload: path.join(E, "preload.js"), contextIsolation: true, sandbox: true}});

    // home: nothing loaded, the mouse on the box Load raw data; only the top of the page (the rest is empty)
    await fresh(); await js(`document.querySelector('.drop[data-kind="data"]').classList.add("over")`);
    await shot("home", {x: 0, y: 0, width: 1400, height: 300});

    // loaded: the 9 files; labeled: 4 curves removed
    await fresh(); await load(DATA); await shot("loaded");
    for (const k of [0, 12, 14, 22]) await click(k, "removed");
    await js("window.scrollTo(0, 0)"); await shot("labeled");

    // kept: every curve labeled, removed when it never passes 1 µA or rises steeply at the start (27 curves)
    await js(`(() => { for (const {curve: c} of allCurves()) {
      const I = c.I_for.map(Math.abs), mid = I[Math.floor(I.length / 2)];
      c.Label = Math.max(...I) < 1e-6 || I[0] > 3 * mid ? "removed" : "kept"; }
      openTab("kept"); })()`);
    await shot("kept");

    // reopened: these labels downloaded (one JSON per data file), then the folder of JSON opened in a new page
    const json = fs.mkdtempSync(path.join(os.tmpdir(), "gfet-screenshots-"));
    const folder = path.join(json, "labelled_example_data");
    for (const it of await js("items")) writeJson(path.join(folder, ...it.relPath.split("/")), it);
    await fresh(); await load(folder, "json"); await shot("reopened");
    fs.rmSync(json, {recursive: true, force: true});

    // twice: one date, 3 curves labeled, then the whole folder that holds it
    await fresh(); await load(path.join(DATA, "20261104"));
    await click(0, "removed"); await click(1, "kept"); await click(2, "kept");
    await load(DATA); await shot("twice");

    // group-channel, then group-both: by channel, then by channel and date
    await fresh(); await load(DATA); await check("Channel"); await shot("group-channel");
    await check("header:Date"); await shot("group-both");

    // group-sweep: by channel, page 2, scrolled to the first plot with 1 curve (the longer sweep of 20261209/run2)
    await fresh(true); await load(DATA); await check("Channel");
    await js(`document.getElementById("next").click()`); await sleep(300);
    await js(`(() => { const t = [...document.querySelectorAll("#grid .tile")]
      .find(t => t.querySelector(".name small").textContent === "(1 curve)");
      window.scrollBy(0, t.getBoundingClientRect().top - 300); })()`);
    await shot("group-sweep");
  } catch (e) {
    console.error("Screenshots not made:", e.message);
    process.exitCode = 1;
  }
  app.quit();
});
