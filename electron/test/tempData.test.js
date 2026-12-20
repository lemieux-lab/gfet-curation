const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const {cleanStale, makeTempDataDir, removeDir, PREFIX} = require("../src/tempData");

test("temporary data folder: made per launch, deleted at closing, left-overs of closed apps deleted at launch", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gfet-tmproot-"));
  const alive = makeTempDataDir(root, 111), dead = makeTempDataDir(root, 222), mine = makeTempDataDir(root);
  const noPid = fs.mkdtempSync(path.join(root, PREFIX));  // crashed before writing its pid
  const other = fs.mkdirSync(path.join(root, "someone-else"), {recursive: true}) ?? path.join(root, "someone-else");
  fs.writeFileSync(path.join(dead, "cache"), "x");
  cleanStale(root, pid => pid === 111 || pid === process.pid);
  assert.ok(fs.existsSync(alive) && fs.existsSync(mine) && fs.existsSync(other));
  assert.ok(!fs.existsSync(dead) && !fs.existsSync(noPid));
  assert.strictEqual(fs.readFileSync(path.join(mine, "pid"), "utf8"), String(process.pid));
  removeDir(mine);
  assert.ok(!fs.existsSync(mine));
  fs.rmSync(root, {recursive: true, force: true});
});

test("removeAfterExit: the folder is deleted once the process has exited", async () => {
  const {spawn} = require("child_process");
  const {removeAfterExit} = require("../src/tempData");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gfet-tmproot-"));
  const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 600)"]);
  const dir = makeTempDataDir(root, child.pid);
  removeAfterExit(dir, child.pid);
  await new Promise(r => setTimeout(r, 300));
  assert.ok(fs.existsSync(dir));          // still running: kept
  await new Promise(r => setTimeout(r, 1500));
  assert.ok(!fs.existsSync(dir));         // exited: deleted
  fs.rmSync(root, {recursive: true, force: true});
});
