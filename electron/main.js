// Main process: the window, the system dialogs and the file system. The page (renderer/) has no access to Node: it
// asks for these through the functions of preload.js.
const {app, BrowserWindow, dialog, ipcMain} = require("electron");
const fs = require("fs");
const path = require("path");
const {loadPaths, writeJson} = require("./src/files");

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

// One JSON per item: for one item, the user names the file; for several, chooses a folder, where they go with the
// folders they were in ("data/run1/gfet_example.json")
ipcMain.handle("download", async (_e, items) => {
  let targets, folder;
  if (items.length === 1) {
    const r = await dialog.showSaveDialog(win, {title: "Save the JSON", defaultPath: path.basename(items[0].relPath),
                                                filters: [{name: "JSON", extensions: ["json"]}]});
    if (r.canceled) return null;
    targets = [r.filePath];  // the system dialog already asked before replacing it
    folder = path.dirname(r.filePath);
  } else {
    const r = await dialog.showOpenDialog(win, {title: `Choose where to save the ${items.length} JSON files`,
      buttonLabel: "Save here", properties: ["openDirectory", "createDirectory"]});
    if (r.canceled) return null;
    folder = r.filePaths[0];
    targets = items.map(it => path.join(folder, ...it.relPath.split("/")));
    const existing = targets.filter(t => fs.existsSync(t));
    if (existing.length && dialog.showMessageBoxSync(win, {
      type: "warning", buttons: ["Cancel", "Replace"], defaultId: 0, cancelId: 0,
      message: `${existing.length} of these JSON files already exist in this folder`,
      detail: `They will be replaced, e.g. ${existing[0]}`,
    }) === 0) return null;
  }
  items.forEach((it, k) => writeJson(targets[k], it));
  return {folder, files: targets};
});

ipcMain.on("unsaved", (_e, value) => { unsaved = !!value; });

app.whenReady().then(createWindow);
app.on("window-all-closed", () => app.quit());
