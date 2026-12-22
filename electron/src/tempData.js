// Nothing of the app is kept between launches: its internal files (Chromium caches, local storage, logs, crash
// reports) go into a folder of its own in the system's temporary folder, deleted when the app closes. A folder left
// behind (a file still locked on Windows at closing, a crash) is deleted at the next launch, unless the app that made
// it is still running (its process id is in the folder's "pid" file).
const fs = require("fs");
const path = require("path");
const {spawn} = require("child_process");

const PREFIX = "gfet-pickplot-";
const OLD_PREFIXES = ["label-transfer-curves-", "gfet-curator-"];  // the app's former names: their folders left behind are deleted too

const isRunning = pid => {
  try { process.kill(pid, 0); return true; }
  catch (e) { return e.code === "EPERM"; }  // EPERM: it exists but belongs to someone else
};

// Deletes the folders of this app under tmpRoot whose app is not running any more
function cleanStale(tmpRoot, running = isRunning) {
  let entries;
  try { entries = fs.readdirSync(tmpRoot, {withFileTypes: true}); } catch { return; }
  for (const e of entries) {
    if (!e.isDirectory() || ![PREFIX, ...OLD_PREFIXES].some(p => e.name.startsWith(p))) continue;
    const dir = path.join(tmpRoot, e.name);
    let pid = NaN;
    try { pid = Number(fs.readFileSync(path.join(dir, "pid"), "utf8")); } catch {}
    if (Number.isInteger(pid) && pid > 0 && running(pid)) continue;
    fs.rmSync(dir, {recursive: true, force: true, maxRetries: 2});
  }
}

// A new folder for this launch, with its "pid" file
function makeTempDataDir(tmpRoot, pid = process.pid) {
  const dir = fs.mkdtempSync(path.join(tmpRoot, PREFIX));
  fs.writeFileSync(path.join(dir, "pid"), String(pid));
  return dir;
}

function removeDir(dir) {
  try { fs.rmSync(dir, {recursive: true, force: true, maxRetries: 2}); } catch {}  // the next launch will retry
}

// Chromium still writes a few files after the app's last event: a detached process (the app's own executable, run as
// Node) waits until the app has exited, then deletes the folder
const WAIT_AND_REMOVE = `
const [pid, dir] = process.argv.slice(-2), fs = require("fs");
const alive = () => { try { process.kill(Number(pid), 0); return true; } catch (e) { return e.code === "EPERM"; } };
const start = Date.now();
(function check() {
  if (alive() && Date.now() - start < 60000) return setTimeout(check, 200);
  try { fs.rmSync(dir, {recursive: true, force: true, maxRetries: 5, retryDelay: 200}); } catch {}
})();`;
function removeAfterExit(dir, pid = process.pid, execPath = process.execPath) {
  try {
    spawn(execPath, ["-e", WAIT_AND_REMOVE, String(pid), dir],
          {detached: true, stdio: "ignore", windowsHide: true, env: {...process.env, ELECTRON_RUN_AS_NODE: "1"}}).unref();
  } catch {}  // the next launch deletes it
}

module.exports = {cleanStale, makeTempDataDir, removeDir, removeAfterExit, PREFIX};
