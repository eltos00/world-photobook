import type { Measured } from '../types'

type Point = { x: number; y: number; visibility: number; z?: number }
export type AppearanceContext = { shot?: string; facing?: string; pose?: string; angle?: string; clothing?: { label: string; p: number }[] }
export const appearanceLabels: Record<string, string> = {
  framing: '可見範圍', shoulders: '肩線／臀線', waist: '腰線外形', waistHip: '腰線／臀線',
  head: '頭部／全身', legs: '腿段／全身', halves: '上、下半身', covering: '衣料遮擋',
}
const thresholds = [0.4, 0.5, 0.6]

export function appearanceFields(mask: Float32Array, width: number, height: number, points: Point[], context: AppearanceContext) {
  const fields: Record<string, Measured> = {}
  const label = (key: string, value: string, method: string) => { fields[key] = { value, source: 'ai', method } }
  const visible = (i: number) => {
    const p = points[i]
    return p && p.visibility >= 0.65 && p.x > 0.025 && p.x < 0.975 && p.y > 0.025 && p.y < 0.975
  }
  const both = (a: number, b: number) => visible(a) && visible(b)
  const mid = (a: number, b: number, axis: 'x' | 'y') => (points[a][axis] + points[b][axis]) / 2
  const garment = context.clothing?.find(({ p }) => p >= 0.27)?.label || ''
  const bulky = /風衣|大衣|外套|皮草|浴袍|和服|睡袍|長裙|禮服|裙|西裝|大衣|斗篷/.test(garment)
  label('covering', bulky ? `${garment}可能改變外輪廓` : garment ? `${garment}可見，遮擋程度未知` : '未知', 'MobileNetV2 服裝類別')

  function region(threshold: number) {
    let top = height, bottom = -1, left = width, right = -1
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (mask[y * width + x] < threshold) continue
      top = Math.min(top, y); bottom = Math.max(bottom, y)
      left = Math.min(left, x); right = Math.max(right, x)
    }
    return { top, bottom, left, right }
  }
  function span(row: number, center: number, threshold: number) {
    if (row < 1 || row >= height - 1 || center < 1 || center >= width - 1) return null
    const offset = row * width
    if (mask[offset + center] < threshold) return null
    let left = center, right = center
    while (left > 0 && mask[offset + left - 1] >= threshold) left--
    while (right < width - 1 && mask[offset + right + 1] >= threshold) right++
    if (left === 0 || right === width - 1 || right - left < 6 ||
        Math.max(center - left, right - center) > 0.73 * (right - left)) return null
    return right - left + 1
  }

  const regions = thresholds.map(region)
  const full = context.shot === '全身' && [0, 11, 12, 23, 24, 25, 26, 27, 28, 31, 32].every(visible) &&
    regions.every((b) => b.top > height * 0.02 && b.bottom < height * 0.98 && b.left > 0 && b.right < width - 1 &&
      b.top < points[0].y * height && b.bottom >= Math.max(points[27].y, points[28].y) * height)
  label('framing', full ? '頭至腳可見' : '局部入鏡或有關節不可用', '骨架、分割邊界與既有景別')
  if (bulky || context.facing !== '正面' || context.pose !== '站姿' || context.angle !== '平視' ||
      !both(11, 12) || !both(23, 24)) return fields

  const shoulderY = mid(11, 12, 'y'), hipY = mid(23, 24, 'y')
  const torso = hipY - shoulderY
  const shoulderGap = Math.abs(points[11].x - points[12].x) * width
  if (torso * height < 30 || shoulderGap < torso * height * 0.5 ||
      [11, 23].some((i) => Math.abs(points[i].y - points[i + 1].y) > torso * 0.16) ||
      [11, 23].some((i) => Math.abs((points[i].z ?? 0) - (points[i + 1].z ?? 0)) * width > shoulderGap * 0.36)) return fields

  function percentage(key: string, samples: number[], method: string, min: number, max: number, spread = 13) {
    if (!samples.length || samples.some((n) => !Number.isFinite(n) || n < min || n > max)) return
    const range: [number, number] = [Math.floor(Math.min(...samples)), Math.ceil(Math.max(...samples))]
    if (range[1] - range[0] > spread) return
    fields[key] = { value: Math.round(samples[Math.floor(samples.length / 2)]), unit: '%', range, source: 'ai', method }
  }

  const rowWidth = (fraction: number, threshold: number, shift: number) => {
    const x = mid(11, 12, 'x') * (1 - fraction) + mid(23, 24, 'x') * fraction
    const result = span(Math.round((shoulderY + fraction * torso) * height) + shift, Math.round(x * width), threshold)
    return result && result < shoulderGap * 1.48 ? result : NaN
  }
  const widths = thresholds.flatMap((t) => [-2, 0, 2].map((shift) => ({
    shoulders: rowWidth(0.08, t, shift), chest: rowWidth(0.3, t, shift),
    waist: rowWidth(0.72, t, shift), hip: rowWidth(1, t, shift),
  })))
  percentage('shoulders', widths.map((s) => 100 * s.shoulders / s.hip), '分割掃描線：肩線相對臀線（含衣物）', 65, 175)
  percentage('waistHip', widths.map((s) => 100 * s.waist / s.hip), '分割掃描線：腰線相對臀線（含衣物）', 45, 140)
  if (widths.every((s) => s.waist <= 0.94 * Math.min(s.hip, s.chest))) {
    label('waist', '外輪廓在腰線處收窄', '胸、腰、臀三線在各遮罩閾值與列偏移下均支持')
  }

  if (!full || [23, 25, 27].some((i) => Math.abs(points[i].y - points[i + 1].y) > torso * 0.18)) return fields
  const legSamples = regions.flatMap((b) => [-2, 0, 2].map((dy) => 100 * (b.bottom - hipY * height + dy) / (b.bottom - b.top)))
  percentage('legs', legSamples, '髖線至腳底相對畫面全高', 36, 62, 7)
  if (fields.legs?.range && typeof fields.legs.value === 'number') {
    const [low, high] = fields.legs.range
    label('halves', `髖線以上 ${100 - high}–${100 - low}%／以下 ${low}–${high}%`, '分割全高與骨架髖線')
  }

  if (!both(7, 8) || /帽|頭盔|頭巾/.test(garment)) return fields
  const headX = Math.round(mid(7, 8, 'x') * width)
  const earY = mid(7, 8, 'y') * height
  const headSamples = thresholds.flatMap((threshold, i) => {
    const start = Math.ceil(Math.max(earY + 2, regions[i].top + 12))
    const end = Math.floor(shoulderY * height - 2)
    const earSpan = span(Math.round(earY), headX, threshold)
    const neck = Array.from({ length: Math.max(0, end - start + 1) }, (_, offset) => ({
      row: start + offset, span: span(start + offset, headX, threshold),
    })).filter((s) => s.span !== null).sort((a, b) => a.span! - b.span!)[0]
    if (!neck || !earSpan || neck.span! > 0.77 * earSpan) return [NaN]
    return [-2, 0, 2].map((dy) => 100 * (neck.row - regions[i].top + dy) / (regions[i].bottom - regions[i].top))
  })
  percentage('head', headSamples, '含頭髮的頭頂至頸線相對畫面全高', 8, 23, 5)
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
