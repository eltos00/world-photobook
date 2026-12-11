import { getDocument, GlobalWorkerOptions, PasswordResponses } from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'

GlobalWorkerOptions.workerSrc = workerUrl

const pdfAssets = new URL(`${import.meta.env.BASE_URL}pdf-support/`, location.href).href

export async function* pdfPages(file: File, progress: (text: string) => void) {
  const task = getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapUrl: pdfAssets + 'cmaps/',
    standardFontDataUrl: pdfAssets + 'standard_fonts/',
    wasmUrl: pdfAssets + 'wasm/',
    iccUrl: pdfAssets + 'iccs/',
    useSystemFonts: true,
    enableXfa: false,
    canvasMaxAreaInBytes: 64 * 1024 * 1024,
  })
  task.onPassword = (update: (value: Error) => void, reason: number) => {
    update(new Error(reason === PasswordResponses.NEED_PASSWORD ? 'PDF 需要密碼' : '無法解鎖 PDF'))
  }
  try {
    const pdf = await task.promise
    for (let number = 1; number <= pdf.numPages; number++) {
      progress(`${file.name} · 第 ${number}／${pdf.numPages} 頁`)
      const page = await pdf.getPage(number)
      const canvas = document.createElement('canvas')
      try {
        const size = page.getViewport({ scale: 1 })
        const viewport = page.getViewport({ scale: Math.min(4, 2304 / Math.max(size.width, size.height)) })
        canvas.width = Math.max(1, Math.ceil(viewport.width))
        canvas.height = Math.max(1, Math.ceil(viewport.height))
        await page.render({ canvas, viewport }).promise
        const blob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(value => value ? resolve(value) : reject(new Error('無法轉換 PDF 頁面')), 'image/webp', .92)
        })
        yield new File([blob], `${file.name} · 第 ${number} 頁`, { type: blob.type })
      } finally {
        canvas.width = canvas.height = 0
        page.cleanup()
      }
    }
  } finally { await task.destroy() }
}
