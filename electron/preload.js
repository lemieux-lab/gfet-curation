// Preload: the only functions the page can call to reach the main process (window.gfet in the page)
const {contextBridge, ipcRenderer, webUtils} = require("electron");

contextBridge.exposeInMainWorld("gfet", {
  open: kind => ipcRenderer.invoke("open", kind),                       // kind: "data" or "json"
  loadPaths: (paths, kind) => ipcRenderer.invoke("load-paths", paths, kind),
  pathOf: file => webUtils.getPathForFile(file),                        // the path of a file dropped on the page
  download: items => ipcRenderer.invoke("download", items),
  update: items => ipcRenderer.invoke("update", items),                 // the items with a jsonFile, written back to it
  csvSummary: paths => ipcRenderer.invoke("csv-summary", paths),   // paths null: the user chooses them
  sortWithModel: (examples, targets) => ipcRenderer.invoke("sort-with-model", examples, targets),
  setPending: text => ipcRenderer.send("pending", text),        // what is not written yet ("" when everything is)
});
