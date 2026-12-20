// Plot of transfer curves (SVG text): forward sweep solid, backward dashed, current in µA
function niceTicks(lo, hi, n = 5) {
  const raw = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw);
  const ticks = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9 * step; v += step) ticks.push(+v.toPrecision(12));
  return ticks;
}

// curves: [{c: a curve, color, faded}, ...], on the same axes (a faded one: removed, in a group)
function plotCurves(curves, W = 340, H = 210) {
  const L = 46, R = 8, T = 8, B = 30;
  const lines = curves.flatMap(({c, color, faded}) => [[c.V_for, c.I_for, false], [c.V_back, c.I_back, true]]
    .map(([V, I, back]) => [V, I.map(i => i * 1e6), back, color, faded]));
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;  // (no Math.min(...): long arrays overflow)
  for (const [V, I] of lines) {
    for (const v of V) { if (v < x0) x0 = v; if (v > x1) x1 = v; }
    for (const i of I) { if (i < y0) y0 = i; if (i > y1) y1 = i; }
  }
  if (x1 === x0) { x0 -= 1; x1 += 1; }
  const pad = (y1 - y0) * 0.05 || Math.abs(y0) * 0.05 || 1e-3; y0 -= pad; y1 += pad;
  const X = v => L + (v - x0) / (x1 - x0) * (W - L - R), Y = i => H - B - (i - y0) / (y1 - y0) * (H - T - B);
  const out = [`<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-size="9" fill="#5f6670">`,
    `<rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="none" stroke="#b5bbc2"/>`];
  for (const v of niceTicks(x0, x1)) out.push(`<line x1="${X(v)}" x2="${X(v)}" y1="${H - B}" y2="${H - B + 3}" stroke="#b5bbc2"/>` +
    `<text x="${X(v)}" y="${H - B + 12}" text-anchor="middle">${v}</text>`);
  for (const i of niceTicks(y0, y1)) out.push(`<line x1="${L - 3}" x2="${L}" y1="${Y(i)}" y2="${Y(i)}" stroke="#b5bbc2"/>` +
    `<text x="${L - 5}" y="${Y(i) + 3}" text-anchor="end">${i}</text>`);
  out.push(`<text x="${(L + W - R) / 2}" y="${H - 4}" text-anchor="middle">V (V)</text>` +
    `<text transform="translate(10 ${(T + H - B) / 2}) rotate(-90)" text-anchor="middle">I (µA)</text>`);
  for (const [V, I, back, color, faded] of lines) {
    const pts = V.map((v, k) => `${X(v).toFixed(1)},${Y(I[k]).toFixed(1)}`).join(" ");
    out.push(`<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.3"` +
      `${back ? ' stroke-dasharray="4 3"' : ""} opacity="${faded ? 0.15 : back ? 0.75 : 1}"/>`);
  }
  return out.join("") + "</svg>";
}

const plotCurve = c => plotCurves([{c, color: "#0072B2"}]);
