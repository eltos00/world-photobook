// 沿用既有姿勢、分類和畫質管線。視覺模型不會收到人物資料。
import '../vision.worker'

const readAsset = self.fetch.bind(self)
self.fetch = (input, init) => {
  const request = new Request(input, init)
  const url = new URL(request.url)
  const runtime = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/'
  if (request.method !== 'GET' || (url.origin !== self.location.origin && !url.href.startsWith(runtime))) {
    return Promise.reject(new Error('視覺分析只允許讀取模型與執行檔'))
  }
  return readAsset(request, { redirect: 'error' })
}
