// Main process: the window, the system dialogs and the file system. The page (renderer/) has no access to Node: it
// asks for these through the functions of preload.js.
const {app, BrowserWindow, dialog, ipcMain} = require("electron");
const fs = require("fs");
const path = require("path");
const {Worker} = require("worker_threads");
const {loadPaths, writeJson, writeLabelsCsv} = require("./src/files");
const {cleanStale, makeTempDataDir, removeDir, removeAfterExit} = require("./src/tempData");

// Nothing kept between launches (see src/tempData.js): the internal files go into a temporary folder of this launch,
// set before anything is written, and deleted when the app closes (and again once it has exited)
const tmpRoot = app.getPath("temp");
cleanStale(tmpRoot);
const dataDir = makeTempDataDir(tmpRoot);
app.setPath("userData", dataDir);
app.setPath("sessionData", dataDir);
app.setPath("crashDumps", path.join(dataDir, "crashes"));
app.setAppLogsPath(path.join(dataDir, "logs"));
app.on("will-quit", () => { removeDir(dataDir); removeAfterExit(dataDir); });

let win;
let unsaved = false;  // labels changed since the last download: closing the window asks first

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 860, title: "Label transfer curves",
    webPreferences: {preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true,
                     nodeIntegration: false},
  });
  win.loadFile(path.join(__dirname, "renderer", "index.html"));
  win.on("close", e => {
    if (!unsaved) return;
    const answer = dialog.showMessageBoxSync(win, {
      type: "warning", buttons: ["Cancel", "Quit without downloading"], defaultId: 0, cancelId: 0,
      message: "The labels were not downloaded", detail: "The labels given since the last download will be lost.",
    });
    if (answer === 0) e.preventDefault();
  });
}

// The user chooses files or folders (both at once on macOS), read as data files or JSON files
ipcMain.handle("open", async (_e, kind) => {
  const r = await dialog.showOpenDialog(win, {
    title: kind === "json" ? "Open JSON files or folders" : "Open data files or folders",
    properties: ["openFile", "openDirectory", "multiSelections"],
    filters: kind === "json" ? [{name: "JSON", extensions: ["json"]}] : [{name: "Data files", extensions: ["txt"]}],
  });
  return r.canceled ? null : loadPaths(r.filePaths, kind);
});

// Files or folders dropped on the page
ipcMain.handle("load-paths", (_e, paths, kind) => loadPaths(paths, kind));

// The name proposed for the download folder: labelled_<the file> for one file (labelled_gfet_example),
// labelled_<the folder> when all the files come from one folder (labelled_data), labelled_gfet otherwise
function downloadFolderName(items) {
  if (items.length === 1) return "labelled_" + path.basename(items[0].relPath).replace(/\.json$/i, "");
  const tops = new Set(items.map(it => it.relPath.split("/")[0]));
  const [top] = tops;
  return tops.size === 1 && !top.toLowerCase().endsWith(".json") ? `labelled_${top}` : "labelled_gfet";
}

// One JSON per item, all in one folder (see downloadFolderName; the user chooses where and may rename it), each
// with the folders of its data file: labelled_data/data/run1/gfet_example.json; then labels.csv, one row per curve
// of all the JSON files of the folder
ipcMain.handle("download", async (_e, items) => {
  const r = await dialog.showSaveDialog(win, {
    title: `Save the ${items.length === 1 ? "JSON file" : `${items.length} JSON files`} in a folder`,
    buttonLabel: "Save", nameFieldLabel: "Folder:", defaultPath: downloadFolderName(items),
    properties: ["createDirectory", "showOverwriteConfirmation"],
  });
  if (r.canceled || !r.filePath) return null;
  const folder = r.filePath;
  if (fs.existsSync(folder) && !fs.statSync(folder).isDirectory())
    throw new Error(`${folder} is a file, not a folder: choose another name`);
  const targets = items.map(it => path.join(folder, ...it.relPath.split("/")));
  // an existing folder is kept: only the JSON files of the same name are replaced, after asking
  const existing = targets.filter(t => fs.existsSync(t));
  if (existing.length && dialog.showMessageBoxSync(win, {
    type: "warning", buttons: ["Cancel", "Replace"], defaultId: 0, cancelId: 0,
    message: `${existing.length} of these JSON files already exist in ${path.basename(folder)}`,
    detail: `They will be replaced, e.g. ${existing[0]}. The other files of the folder are kept.`,
  }) === 0) return null;
  items.forEach((it, k) => writeJson(targets[k], it));
  return {folder, files: targets, csv: writeLabelsCsv(folder)};
});

// Trains the model on the examples (labeled by hand) and labels the targets, in a thread of its own
ipcMain.handle("sort-with-model", (_e, examples, targets) => new Promise((resolve, reject) => {
  const worker = new Worker(path.join(__dirname, "src", "modelWorker.js"), {workerData: {examples, targets}});
  worker.once("message", m => m.error ? reject(new Error(m.error)) : resolve(m.result));
  worker.once("error", reject);
}));

ipcMain.on("unsaved", (_e, value) => { unsaved = !!value; });

app.whenReady().then(createWindow);
app.on("window-all-closed", () => app.quit());
