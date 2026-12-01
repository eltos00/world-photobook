import { FilesetResolver, ImageSegmenter, PoseLandmarker } from '@mediapipe/tasks-vision'
import { appearanceFields, drawOutline, type AppearanceContext } from './appearance-geometry'
import type { AnalysisResult } from '../types'

// SDK 會在 Task 結束時嘗試傳送遙測。這個 Worker 只允許讀取同站資源。
const fetchAsset = self.fetch.bind(self)
self.fetch = (input, init) => {
  const request = new Request(input, init)
  if (new URL(request.url).origin !== self.location.origin || request.method !== 'GET') {
    return Promise.reject(new Error('本機分析僅允許讀取同站資源'))
  }
  return fetchAsset(request, { redirect: 'error' })
}

self.onmessage = async ({ data }: MessageEvent<{ bitmap: ImageBitmap; base: string; appearance: AppearanceContext }>) => {
  const { bitmap, base, appearance } = data
  const started = performance.now()
  const result: AnalysisResult = { module: 'appearance', version: '1.0.0', ok: false, ms: 0, fields: {} }
  let model: PoseLandmarker | undefined
  let segmenter: ImageSegmenter | undefined
  try {
    try {
      const files = await FilesetResolver.forVisionTasks(base + 'mp', true)
      model = await PoseLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: base + 'models/pose_landmarker_lite.task', delegate: 'CPU' },
        runningMode: 'IMAGE', numPoses: 2,
      })
      // 每個 Task 初始化後會清除 module loader 註冊的工廠。片段讓第二個
      // Task 重新執行同一份 loader，傳送到伺服器的資源網址維持相同。
      segmenter = await ImageSegmenter.createFromOptions({
        ...files, wasmLoaderPath: files.wasmLoaderPath + '#segmenter',
      }, {
        baseOptions: { modelAssetPath: base + 'models/selfie_segmenter.tflite', delegate: 'CPU' },
        runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false,
      })
    } catch { throw new Error('無法載入本機姿勢、分割模型或執行檔，請確認瀏覽器支援並重試') }

    const canvas = new OffscreenCanvas(1, 1)
    const pose = model.detect(bitmap)
    if (pose.landmarks.length !== 1) throw new Error('請選擇只有一位人物且清楚可見的照片')
    segmenter.segment(bitmap, (segmentation) => {
      const masks = segmentation.confidenceMasks
      const mask = masks?.[masks.length - 1]
      if (!mask) throw new Error('無法取得人物輪廓')
      const pixels = mask.getAsFloat32Array()
      const { width, height } = mask
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext('2d')
      if (!context) throw new Error('瀏覽器無法產生輪廓圖')
      const image = context.createImageData(width, height)
      if (!drawOutline(pixels, width, height, image.data)) throw new Error('輪廓訊號不足')
      context.putImageData(image, 0, 0)
      result.fields = appearanceFields(pixels, width, height, pose.landmarks[0], appearance)
    })
    result.outline = await canvas.convertToBlob()
    result.ok = true
  } catch (error) {
    result.error = error instanceof Error ? error.message : '本機分析失敗'
  } finally {
    bitmap.close()
    model?.close()
    segmenter?.close()
  }
  result.ms = Math.round(performance.now() - started)
  self.postMessage(result)
}
