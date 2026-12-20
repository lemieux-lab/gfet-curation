// Preload: the only functions the page can call to reach the main process (window.gfet in the page)
const {contextBridge, ipcRenderer, webUtils} = require("electron");

contextBridge.exposeInMainWorld("gfet", {
  open: kind => ipcRenderer.invoke("open", kind),                       // kind: "data" or "json"
  loadPaths: (paths, kind) => ipcRenderer.invoke("load-paths", paths, kind),
  pathOf: file => webUtils.getPathForFile(file),                        // the path of a file dropped on the page
  download: items => ipcRenderer.invoke("download", items),
  sortWithModel: (examples, targets) => ipcRenderer.invoke("sort-with-model", examples, targets),
  setUnsaved: value => ipcRenderer.send("unsaved", value),
});
