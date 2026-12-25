// All comparisons use tiny local samples. No identifying features are computed.
// Compare contrast and color layout at several crops, so a border, a different
// exposure or a photographed book on a table need not create another result.
const side = 32,
  grid = 10,
  cells = grid * grid;
const crops = [
  [1, 1],
  [0.8, 0.8],
  [0.68, 0.94],
  [0.78, 1],
  [0.6, 0.8],
  [0.5, 0.86],
  [0.62, 0.65],
  [1, 0.78],
  [0.9, 0.94],
  [0.8, 0.66],
  [0.48, 0.73],
];
const windows = [];
for (const [w, h] of crops) {
  for (const dx of w < 0.95 ? [0, -0.075, 0.075] : [0]) {
    for (const dy of h < 0.95 ? [0, -0.07, 0.07] : [0]) {
      const left = Math.max(0, Math.min(1 - w, (1 - w) / 2 + dx));
      const top = Math.max(0, Math.min(1 - h, (1 - h) / 2 + dy));
      const indices = [];
      for (let y = 0; y < grid; y++)
        for (let x = 0; x < grid; x++) {
          for (const oy of [0.25, 0.75])
            for (const ox of [0.25, 0.75]) {
              indices.push(
                Math.floor((top + ((y + oy) * h) / grid) * side) * side +
                  Math.floor((left + ((x + ox) * w) / grid) * side),
              );
            }
        }
      windows.push(new Uint16Array(indices));
    }
  }
}
function sample(data, indices) {
  const values = new Float32Array(cells * 3);
  const avg = [0, 0, 0];
  for (let i = 0; i < cells; i++) {
    let r = 0,
      g = 0,
      b = 0;
    for (let n = 0; n < 4; n++) {
      const p = indices[4 * i + n] * 4;
      r += data[p];
      g += data[p + 1];
      b += data[p + 2];
    }
    avg[0] += values[i] = (0.3 * r + 0.6 * g + 0.1 * b) / 4;
    avg[1] += values[cells + i] = (r - b) / 4;
    avg[2] += values[2 * cells + i] = (2 * g - r - b) / 8;
  }
  let energy = 0;
  for (let c = 0; c < 3; c++) {
    avg[c] /= cells;
    for (let i = 0; i < cells; i++) {
      const j = c * cells + i;
      values[j] = (values[j] - avg[c]) * (c ? 0.65 : 1);
      energy += values[j] ** 2;
    }
  }
  const rms = Math.sqrt(energy / cells);
  const norm = 1 / Math.sqrt(Math.max(energy, 1));
  for (let j = 0; j < values.length; j++) values[j] *= norm;
  return { values, avg, rms };
}
export function signature(rgba) {
  return windows.map((index) => sample(rgba, index));
}
export function describe(img) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = side;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, side, side);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, side, side);
  return signature(ctx.getImageData(0, 0, side, side).data);
}
function similarity(a, b) {
  const tint = Math.abs(a.avg[1] - b.avg[1]) + Math.abs(a.avg[2] - b.avg[2]);
  const exposure = Math.abs(a.avg[0] - b.avg[0]);
  if (a.rms < 3 || b.rms < 3)
    return a.rms < 3 && b.rms < 3 && exposure + tint < 3 ? 1 : 0;
  let v = 0;
  for (let j = 0; j < a.values.length; j++) v += a.values[j] * b.values[j];
  return (
    v - Math.max(0, tint - 18) * 0.002 - Math.max(0, exposure - 30) * 0.001
  );
}
export function compare(a, b) {
  let best = similarity(a[0], b[0]);
  if (best > 0.985 || a[0].rms < 3 || b[0].rms < 3) return best;
  for (let i = 1; i < a.length; i++) {
    if (a[i].rms >= 6)
      best = Math.max(
        best,
        similarity(a[i], b[0]),
        similarity(a[i], b[1]) - 0.025,
      );
    if (b[i].rms >= 6)
      best = Math.max(
        best,
        similarity(b[i], a[0]),
        similarity(b[i], a[1]) - 0.025,
      );
  }
  return best;
}

// Preserve search rank. A very close match to a discarded copy can also
// identify a duplicate, but require a stronger score to avoid long chains.
export function distinct(items, diverse) {
  const kept = [];
  return items.filter((item, index) => {
    const duplicate = item.scores.some((score, i) => {
      if (!diverse) return score >= 0.92;
      if (item.book && items[i].book) {
        if (item.book !== items[i].book) return score >= 0.92;
        if (kept[i]) return score >= 0.48;
      }
      return score >= (kept[i] ? 0.76 : 0.8);
    });
    kept[index] = !duplicate;
    return !duplicate;
  });
}
