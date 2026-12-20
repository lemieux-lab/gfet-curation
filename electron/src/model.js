// Sorts curves with a model trained on curves labeled by hand (kept or removed), with its own random forest (no
// package needed). On 3,051 curves labeled by hand it was as accurate as the random forest of scikit-learn on the
// same features (balanced accuracy 0.79 with 30 examples, 0.88 with 200, 0.92 with 2,000).
//
// Each curve is described by a fixed-length vector of features: its forward and backward currents on a common grid of
// the gate voltage, scaled by the largest current, and a few numbers (current levels, on/off ratio, Dirac point of each
// sweep, hysteresis, noise, voltage range). The forest gives, for each curve to sort, kept or removed and its
// confidence (the share of the trees' votes for it, 0.5 to 1).
const GRID = 40;      // points of the common voltage grid of each sweep
const N_TREES = 200;
const CV_TREES = 100; // trees of the forests of the cross-validation (an estimate of the accuracy: fewer suffice)
const MIN_CV = 3;     // examples of each label needed to estimate the accuracy by cross-validation
const TINY = 1e-15;

// The current at the grid voltages (linear interpolation, constant beyond the ends, like numpy.interp)
function onGrid(V, I, grid) {
  const order = V.map((v, k) => k).sort((a, b) => V[a] - V[b] || a - b);
  const xs = order.map(k => V[k]), ys = order.map(k => I[k]);
  return grid.map(g => {
    if (g <= xs[0]) return ys[0];
    if (g >= xs[xs.length - 1]) return ys[ys.length - 1];
    let lo = 0, hi = xs.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (xs[mid] <= g) lo = mid; else hi = mid; }
    return xs[hi] === xs[lo] ? ys[hi] : ys[lo] + (ys[hi] - ys[lo]) * (g - xs[lo]) / (xs[hi] - xs[lo]);
  });
}

const argmin = a => a.reduce((best, v, k) => v < a[best] ? k : best, 0);
const std = a => { const m = a.reduce((s, v) => s + v, 0) / a.length; return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length); };

// The features of one curve (always of the same length)
function features(c) {
  const V = [...c.V_for, ...c.V_back], I = [...c.I_for, ...c.I_back];
  let lo = Infinity, hi = -Infinity, scale = 0, minAbs = Infinity, kMax = 0;
  V.forEach(v => { if (v < lo) lo = v; if (v > hi) hi = v; });
  I.forEach((i, k) => { const a = Math.abs(i); if (a > scale) { scale = a; kMax = k; } if (a < minAbs) minAbs = a; });
  scale = scale || TINY;
  const grid = Array.from({length: GRID}, (_, k) => hi > lo ? lo + (hi - lo) * k / (GRID - 1) : lo);
  const gFor = onGrid(c.V_for, c.I_for, grid), gBack = onGrid(c.V_back, c.I_back, grid);
  const diracFor = c.V_for[argmin(c.I_for.map(Math.abs))], diracBack = c.V_back[argmin(c.I_back.map(Math.abs))];
  const d2 = c.I_for.slice(2).map((i, k) => i - 2 * c.I_for[k + 1] + c.I_for[k]);
  const noise = d2.length ? std(d2) / scale : 0;
  const hysteresis = gFor.reduce((s, g, k) => s + Math.abs(g - gBack[k]), 0) / GRID / scale;
  return [...gFor.map(g => g / scale), ...gBack.map(g => g / scale),
          Math.log10(scale), Math.log10(minAbs + TINY), Math.log10(scale / (minAbs + TINY)),
          diracFor, diracBack, diracBack - diracFor, hysteresis, noise, lo, hi, c.V_for.length, Math.sign(I[kMax])];
}

// A seeded random generator (mulberry32): the same examples always give the same model
function random(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Each feature is cut once into at most BINS intervals (at its quantiles): a split is then searched among these cuts,
// by counting the examples of each interval, with no sorting (the "histogram" method of LightGBM). Returns the cuts of
// each feature (thresholds, increasing) and the interval of each example for each feature.
const BINS = 64;
function binFeatures(X) {
  return X[0].map((_, f) => {
    const sorted = Float64Array.from(X, x => x[f]).sort(), cuts = [];
    for (let q = 1; q < BINS; q++) {
      const k = Math.floor(q * sorted.length / BINS), a = sorted[k - 1], b = sorted[k];
      if (k > 0 && a < b && (!cuts.length || (a + b) / 2 > cuts[cuts.length - 1])) cuts.push((a + b) / 2);
    }
    if (!cuts.length) for (let k = 1; k < sorted.length; k++) if (sorted[k] > sorted[k - 1]) { cuts.push((sorted[k] + sorted[k - 1]) / 2); break; }
    const bins = Uint8Array.from(X, x => { let i = 0; while (i < cuts.length && x[f] > cuts[i]) i++; return i; });
    return {cuts, bins};
  });
}

// A classification tree (gini, weighted classes), grown to pure leaves. y: 1 kept, 0 removed, w: the weight of each
// class, rows: the examples of the node. Leaf: P(kept).
function growTree(binned, y, w, rows, rand, mtry, depth = 0) {
  let w0 = 0, w1 = 0;
  for (const r of rows) y[r] ? w1 += w[1] : w0 += w[0];
  const leaf = {p: w1 / (w0 + w1)};
  if (!w0 || !w1 || rows.length < 2 || depth > 40) return leaf;
  const tried = new Set(), h0 = new Float64Array(BINS), h1 = new Float64Array(BINS);
  // a split must lower the weighted gini of the node
  let best = null, bestImpurity = (w0 + w1) - (w0 * w0 + w1 * w1) / (w0 + w1);
  while (tried.size < Math.min(mtry, binned.length)) {
    const f = Math.floor(rand() * binned.length);
    if (tried.has(f)) continue;
    tried.add(f);
    const {cuts, bins} = binned[f];
    h0.fill(0); h1.fill(0);
    for (const r of rows) y[r] ? h1[bins[r]] += w[1] : h0[bins[r]] += w[0];
    let l0 = 0, l1 = 0;
    for (let j = 0; j < cuts.length; j++) {  // left: the intervals 0..j (values <= cuts[j])
      l0 += h0[j]; l1 += h1[j];
      const r0 = w0 - l0, r1 = w1 - l1, L = l0 + l1, R = r0 + r1;
      if (!L || !R) continue;
      const impurity = L - (l0 * l0 + l1 * l1) / L + R - (r0 * r0 + r1 * r1) / R;
      if (impurity < bestImpurity - 1e-12) { bestImpurity = impurity; best = {f, j, t: cuts[j]}; }
    }
  }
  if (!best) return leaf;
  const bins = binned[best.f].bins, left = rows.filter(r => bins[r] <= best.j), right = rows.filter(r => bins[r] > best.j);
  return {f: best.f, t: best.t, left: growTree(binned, y, w, left, rand, mtry, depth + 1),
          right: growTree(binned, y, w, right, rand, mtry, depth + 1)};
}

const treeP = (node, x) => { while (node.left) node = x[node.f] <= node.t ? node.left : node.right; return node.p; };

// A random forest (bootstrap samples, sqrt(features) tried per split, classes weighted to count the same)
function trainForest(X, y, seed = 0, nTrees = N_TREES) {
  const rand = random(seed), n = y.length, n1 = y.reduce((s, v) => s + v, 0);
  const w = [n / (2 * (n - n1)), n / (2 * n1)], mtry = Math.max(1, Math.round(Math.sqrt(X[0].length)));
  const binned = binFeatures(X), trees = [];
  for (let k = 0; k < nTrees; k++) {
    const rows = Array.from({length: n}, () => Math.floor(rand() * n));
    trees.push(growTree(binned, y, w, rows, rand, mtry));
  }
  return x => trees.reduce((s, t) => s + treeP(t, x), 0) / trees.length;  // P(kept)
}

// The balanced accuracy of the forest by stratified cross-validation (k folds), or null with too few examples
function crossValidate(X, y, seed = 0) {
  const byLabel = [0, 1].map(l => y.map((v, k) => k).filter(k => y[k] === l));
  if (Math.min(...byLabel.map(a => a.length)) < MIN_CV) return null;
  const k = Math.min(5, ...byLabel.map(a => a.length)), rand = random(seed + 1), fold = new Array(y.length);
  for (const rows of byLabel) {
    const shuffled = [...rows];
    for (let i = shuffled.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]; }
    shuffled.forEach((r, i) => { fold[r] = i % k; });
  }
  let total = 0;
  for (let f = 0; f < k; f++) {
    const train = y.map((v, r) => r).filter(r => fold[r] !== f), test = y.map((v, r) => r).filter(r => fold[r] === f);
    const predict = trainForest(train.map(r => X[r]), train.map(r => y[r]), seed, CV_TREES);
    const right = [0, 0], count = [0, 0];
    for (const r of test) { count[y[r]]++; if ((predict(X[r]) >= 0.5 ? 1 : 0) === y[r]) right[y[r]]++; }
    total += (right[0] / count[0] + right[1] / count[1]) / 2;
  }
  return total / k;
}

// Trains on `examples` (curves with Label kept or removed) and sorts `targets`.
// Returns {predictions: [{label, confidence}] in the order of targets, accuracy (or null)}.
function trainAndPredict(examples, targets, seed = 0) {
  const nKept = examples.filter(e => e.Label === "kept").length, nRemoved = examples.length - nKept;
  if (!nKept || !nRemoved)
    throw new Error(`The model needs curves labeled by hand both kept and removed (now ${nKept} kept, ${nRemoved} removed).`);
  const X = examples.map(features), y = examples.map(e => e.Label === "kept" ? 1 : 0);
  const accuracy = crossValidate(X, y, seed);
  const predict = trainForest(X, y, seed);
  const predictions = targets.map(t => {
    const p = predict(features(t));
    return p >= 0.5 ? {label: "kept", confidence: p} : {label: "removed", confidence: 1 - p};
  });
  return {predictions, accuracy, nKept, nRemoved};
}

module.exports = {features, trainAndPredict, trainForest};
