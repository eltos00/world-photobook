import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision'
import { angularCoverage, hullMesh, hullSection, type MaskView, type ViewCalibration } from './hull'

export type HullInput = { file: File; calibration: ViewCalibration }
export type HullRequest = { views: HullInput[]; height: number; levels: Record<string, number>; base: string }
const load = self.fetch.bind(self)
self.fetch = (input, init) => {
  const request = new Request(input, init)
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return Promise.reject(new Error('僅允許本機模型資源'))
  return load(request, { redirect: 'error' })
}

self.onmessage = async ({ data }: MessageEvent<HullRequest>) => {
  const start = performance.now()
  let segmenter: ImageSegmenter | undefined
  try {
    if (data.views.length < 4 || data.views.length > 6 || !angularCoverage(data.views.map((v) => v.calibration))) throw new Error('需四至六張已校準照片，並均勻涵蓋半圈視角')
    const files = await FilesetResolver.forVisionTasks(data.base + 'mp', true)
    segmenter = await ImageSegmenter.createFromOptions(files, {
      baseOptions: { modelAssetPath: data.base + 'models/selfie_segmenter.tflite', delegate: 'CPU' },
      runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false,
    })
    const views: MaskView[] = []
    for (const { file, calibration } of data.views) {
      if (file.size > 20 * 1024 * 1024) throw new Error('每張照片上限 20 MiB')
      const original = await createImageBitmap(file)
      try {
        if (original.width * original.height > 40_000_000) throw new Error('照片解析度超過上限')
        const scale = Math.min(1, 512 / Math.max(original.width, original.height))
        const bitmap = await createImageBitmap(original, { resizeWidth: Math.max(1, Math.round(original.width * scale)), resizeHeight: Math.max(1, Math.round(original.height * scale)) })
        try {
          segmenter.segment(bitmap, (result) => {
            const masks = result.confidenceMasks
            const mask = masks?.[masks.length - 1]
            if (!mask || Math.abs(mask.width / mask.height - original.width / original.height) > 0.03) throw new Error('遮罩座標與原圖不一致')
            const px = mask.width / original.width
            const py = mask.height / original.height
            const { angle, center, floor, pixelsPerCm } = calibration
            if (![angle, center, floor, pixelsPerCm].every(Number.isFinite) || center <= 0 || center >= original.width - 1 ||
              floor >= original.height || floor - data.height * pixelsPerCm < -2 || floor <= 0 || pixelsPerCm * py < 1) throw new Error('校準尺度、中心或地面不符合照片')
            views.push({ angle, center: center * px, floor: floor * py, pixelsPerCm: pixelsPerCm * py,
              width: mask.width, height: mask.height, mask: mask.getAsFloat32Array().slice() })
          })
        } finally { bitmap.close() }
      } finally { original.close() }
    }
    const mesh = hullMesh(views, data.height)
    if (!mesh) throw new Error('各視角的輪廓與校準無法形成連續外殼')
    const sections = Object.fromEntries(Object.entries(data.levels).map(([key, cm]) => [
      key, Number.isFinite(cm) && cm >= data.height * 0.42 && cm <= data.height * 0.87 ? hullSection(views, cm) : null,
    ]))
    self.postMessage({ ok: true, ms: Math.round(performance.now() - start), mesh, sections })
  } catch (e) { self.postMessage({ ok: false, error: e instanceof Error ? e.message : '立體分析失敗' }) }
  finally { segmenter?.close() }
}
