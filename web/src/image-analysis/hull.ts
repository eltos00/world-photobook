export type ViewCalibration = { angle: number; center: number; floor: number; pixelsPerCm: number }
export type MaskView = ViewCalibration & { width: number; height: number; mask: Float32Array }
type Point = [number, number]
export type Section = { height: number; width: number; depth: number; perimeter: number; range: [number, number]; ring: Point[] }
const directions = Array.from({ length: 48 }, (_, i) => [Math.cos(i * Math.PI / 24), Math.sin(i * Math.PI / 24)] as Point)

export function angularCoverage(views: ViewCalibration[]) {
  const angles = [...new Set(views.map((v) => ((v.angle % 180) + 180) % 180))].sort((a, b) => a - b)
  return angles.length >= 4 && angles.every((angle, i) => (angles[i + 1] ?? angles[0] + 180) - angle <= 60)
}

function clip(poly: Point[], normal: Point, limit: number) {
  const distance = ([x, y]: Point) => x * normal[0] + y * normal[1] - limit
  const next: Point[] = []
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length]
    const da = distance(a), db = distance(b)
    if (da <= 0) next.push(a)
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const ratio = da / (da - db)
      next.push([a[0] + ratio * (b[0] - a[0]), a[1] + ratio * (b[1] - a[1])])
    }
  }
  return next
}

function slice(views: MaskView[], height: number, threshold: number): Point[] | null {
  let shape: Point[] = [[-100, -100], [100, -100], [100, 100], [-100, 100]]
  for (const view of views) {
    const row = Math.round(view.floor - height * view.pixelsPerCm)
    if (row < 1 || row >= view.height - 1) return null
    const index = row * view.width
    let left = Math.round(view.center), right = left
    if (left < 1 || right >= view.width - 1 || view.mask[index + left] < threshold) return null
    // 只量中心相連的遮罩。避免不與軀幹相連的手臂或背景拉大外殼。
    while (left > 0 && view.mask[index + left - 1] >= threshold) left--
    while (right < view.width - 1 && view.mask[index + right + 1] >= threshold) right++
    if (left === 0 || right === view.width - 1 || right - left < 3) return null
    const a = view.angle * Math.PI / 180
    const normal: Point = [Math.cos(a), Math.sin(a)]
    shape = clip(shape, normal, (right + 0.5 - view.center) / view.pixelsPerCm)
    shape = clip(shape, [-normal[0], -normal[1]], (view.center - left + 0.5) / view.pixelsPerCm)
    if (shape.length < 3) return null
  }
  return shape
}

function perimeter(shape: Point[]) {
  return shape.reduce((total, a, i) => {
    const b = shape[(i + 1) % shape.length]
    return total + Math.hypot(b[0] - a[0], b[1] - a[1])
  }, 0)
}

export function hullSection(views: MaskView[], height: number, bands = true): Section | null {
  const shape = slice(views, height, 0.5)
  if (!shape) return null
  const span = (axis: 0 | 1) => Math.max(...shape.map((p) => p[axis])) - Math.min(...shape.map((p) => p[axis]))
  const length = perimeter(shape)
  const intervals = bands ? [slice(views, height, 0.4), slice(views, height, 0.6)].map((p) => p ? perimeter(p) : null) : [length, length]
  if (intervals.some((value) => value == null)) return null
  // 僅表示分割閾值敏感度及像素量化，不代表真人誤差區間。
  const quantization = 2 * Math.PI / Math.min(...views.map((v) => v.pixelsPerCm))
  const range: [number, number] = [Math.max(0, Math.min(length, ...intervals as number[]) - quantization), Math.max(length, ...intervals as number[]) + quantization]
  const ring = directions.map(([x, y]): Point => {
    let hit = Infinity
    for (let i = 0; i < shape.length; i++) {
      const [ax, ay] = shape[i], [bx, by] = shape[(i + 1) % shape.length]
      const nx = by - ay, ny = ax - bx
      const dot = nx * x + ny * y
      if (dot > 0) hit = Math.min(hit, (nx * ax + ny * ay) / dot)
    }
    return [hit * x, hit * y]
  })
  if (ring.some((p) => !p.every(Number.isFinite))) return null
  return { height, width: span(0), depth: span(1), perimeter: length, range, ring }
}

export function hullMesh(views: MaskView[], height: number) {
  if (!angularCoverage(views) || !(height >= 100 && height <= 230)) return null
  const rings: Section[] = []
  // 中心線須落在所有遮罩內。分開的雙腿或缺失區域停止拼接。
  for (let y = Math.ceil(height * 0.42); y <= Math.floor(height * 0.87); y += 2) {
    const ring = hullSection(views, y, false)
    if (!ring) return null
    rings.push(ring)
  }
  if (rings.length < 10) return null
  const points = rings.flatMap((r) => r.ring.map(([x, z]) => [x, r.height, z]))
  const count = directions.length
  const faces = rings.slice(1).flatMap((_, level) => directions.map((_, i) => {
    const a = level * count + i + 1, b = level * count + (i + 1) % count + 1
    return [b, a, a + count, b + count]
  }))
  faces.push(directions.map((_, i) => i + 1), directions.map((_, i) => (rings.length - 1) * count + count - i))
  return { points, faces }
}
