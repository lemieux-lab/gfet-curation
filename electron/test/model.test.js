// node --test test/  (from electron/)
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const {trainAndPredict} = require("../src/model");
const {loadPaths, writeJson} = require("../src/files");

// Synthetic curves: a V with its Dirac point (kept), or noise around a small current (removed)
function curve(kind, k) {
  let seed = k + 1;
  const noise = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
  const V = Array.from({length: 50}, (_, i) => -0.7 + 1.7 * i / 49);
  const I = v => kind === "kept" ? 1e-5 * (1 + 4 * Math.abs(v - 0.2 - 0.02 * (k % 5))) + 2e-7 * noise() : 1e-7 * (1 + noise());
  return {Channel: `c${k}`, Label: kind, V_for: V, V_back: [...V].reverse(), I_for: V.map(I), I_back: [...V].reverse().map(I)};
}

test("sorts curves like the examples labeled by hand, with a confidence, the same each time", () => {
  const examples = [...Array(6)].flatMap((_, k) => [curve("kept", k), curve("removed", k)]);
  const targets = [curve("kept", 10), curve("removed", 11), curve("kept", 12)];
  const r = trainAndPredict(examples, targets);
  assert.deepStrictEqual(r.predictions.map(p => p.label), ["kept", "removed", "kept"]);
  assert.ok(r.predictions.every(p => p.confidence >= 0.5 && p.confidence <= 1));
  assert.ok(r.accuracy > 0.9);
  assert.deepStrictEqual(trainAndPredict(examples, targets), r);
});

test("needs examples of both labels; too few for the accuracy gives null", () => {
  assert.throws(() => trainAndPredict([curve("kept", 0), curve("kept", 1)], [curve("kept", 2)]), /both kept and removed/);
  assert.strictEqual(trainAndPredict([curve("kept", 0), curve("removed", 1)], [curve("kept", 2)]).accuracy, null);
});

test("the JSON keeps what the model sorted (Curated_by, Confidence), and only that", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gfet-pickplot-")), file = path.join(dir, "a.json");
  const curves = [{...curve("kept", 0), Curated_by: "model", Confidence: 0.81}, curve("removed", 1)];
  writeJson(file, {sourceFile: null, header: {}, curves});
  const [item] = loadPaths([file], "json").items;
  assert.deepStrictEqual(item.curves.map(c => [c.Label, c.Curated_by, c.Confidence]), [["kept", "model", 0.81], ["removed", undefined, undefined]]);
});
