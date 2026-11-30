import type { Measured } from '../types'

type Point = { x: number; y: number; visibility: number }
const thresholds = [0.4, 0.5, 0.6]
const method = 'MediaPipe Pose Landmarker Lite ＋ Selfie Segmenter・人物遮罩掃描線'

export const ratioLabels = { chestRatio: '胸線／肩線', waistRatio: '腰線／肩線', hipRatio: '臀線／肩線' }
type RatioKey = keyof typeof ratioLabels

export function bodyRatios(mask: Float32Array, w: number, h: number, points: Point[]) {
  const fields: Record<RatioKey, Measured> = {
    chestRatio: { value: null, source: 'none', method },
    waistRatio: { value: null, source: 'none', method },
    hipRatio: { value: null, source: 'none', method },
  }
  const [a, b, c, d] = [11, 12, 23, 24].map((index) => points[index])
  if (![a, b, c, d].every((p) => p && p.visibility >= 0.65 && p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1)) return fields
  const span = (a.y + b.y) / 2
  const hip = (c.y + d.y) / 2
  const torso = hip - span
  const shoulderGap = Math.abs(a.x - b.x) * w
  const hipGap = Math.abs(c.x - d.x) * w
  // 側身、明顯傾斜或軀幹太短時略過比例，仍可顯示輪廓。
  if (torso * h < 30 || shoulderGap < torso * h * 0.42 || hipGap < shoulderGap * 0.38 ||
      Math.abs(a.y - b.y) > torso * 0.2 || Math.abs(c.y - d.y) > torso * 0.2 ||
      Math.sign(a.x - b.x) !== Math.sign(c.x - d.x)) return fields

  function width(fraction: number, threshold: number) {
    const centerShoulder = (a.x + b.x) / 2
    const centerHip = (c.x + d.x) / 2
    const x = Math.floor((centerShoulder + (centerHip - centerShoulder) * fraction) * w)
    const y = Math.floor((span + torso * fraction) * h)
    const widths: number[] = []
    for (let row = y - 1; row <= y + 1; row++) {
      if (row < 0 || row >= h) return null
      const offset = row * w
      if (mask[offset + x] < threshold) return null
      let left = x, right = x
      while (left > 0 && mask[offset + left - 1] >= threshold) left--
      while (right < w - 1 && mask[offset + right + 1] >= threshold) right++
      const pixels = right - left + 1
      // 遮罩碰到邊界、有明顯偏斜、或掃描線與手臂合併時不輸出數字。
      if (left === 0 || right === w - 1 || pixels < 12 || pixels > shoulderGap * 1.62 ||
          Math.max(x - left, right - x) > pixels * 0.72) return null
      widths.push(pixels)
    }
    return widths.sort((x, y) => x - y)[1]
  }

  const shoulder = thresholds.map((t) => width(0.02, t))
  const rows = { chestRatio: 0.25, waistRatio: 0.72, hipRatio: 1 }
  for (const key of Object.keys(rows) as RatioKey[]) {
    const target = thresholds.map((t) => width(rows[key], t))
    if (!shoulder.every((v) => v !== null) || !target.every((v) => v !== null)) continue
    const low = Math.floor(100 * Math.min(...target) / Math.max(...shoulder))
    const high = Math.ceil(100 * Math.max(...target) / Math.min(...shoulder))
    fields[key] = {
      value: Math.round(100 * target[1] / shoulder[1]), unit: '%', source: 'ai', method,
      range: [low, high],
      note: '範圍反映遮罩閾值變動；衣料、手臂與透視可造成更大偏差。',
    }
  }
  return fields
}

export function drawOutline(mask: Float32Array, w: number, h: number, rgba: Uint8ClampedArray) {
  let edges = 0
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (mask[i] < 0.5) continue
      if (x && y && x < w - 1 && y < h - 1 &&
          mask[i - 1] >= 0.5 && mask[i + 1] >= 0.5 && mask[i - w] >= 0.5 && mask[i + w] >= 0.5) continue
      rgba[i * 4] = 233
      rgba[i * 4 + 1] = 196
      rgba[i * 4 + 2] = 106
      rgba[i * 4 + 3] = 255
      edges++
    }
  }
  return edges
}
