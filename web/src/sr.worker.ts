// 高清化（二）：本機 AI 超解析度。在使用者自己的瀏覽器內執行 Swin2SR（開源模型），不上傳任何圖片。
// 大圖切成小塊逐塊放大後再接回（避免手機記憶體不足），邊緣重疊以消除接縫。
const LIB = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2'
let lib: any = null
const pipes = new Map<string, any>()
const post = (m: any) => (self as any).postMessage(m)

const MODELS: Record<string, { id: string; scale: number; tile: number }> = {
  x2: { id: 'Xenova/swin2SR-lightweight-x2-64', scale: 2, tile: 192 },
  x4: { id: 'Xenova/swin2SR-compressed-sr-x4-48', scale: 4, tile: 96 },
}

async function getPipe(key: string, device: string, f16: boolean) {
  const k = `${key}|${device}`
  if (pipes.has(k)) return pipes.get(k)
  if (!lib) {
    lib = await import(/* @vite-ignore */ LIB)
    lib.env.allowLocalModels = false
    lib.env.useBrowserCache = true
  }
  const m = MODELS[key]
  // WebGPU：支援 fp16 就用 fp16（較小較快），否則 fp32；WASM：x2 用 fp32（8 MB）、x4 用 8-bit 量化（約 22 MB）
  const dtype = device === 'webgpu' ? (f16 ? 'fp16' : 'fp32') : key === 'x2' ? 'fp32' : 'q8'
  const p = await lib.pipeline('image-to-image', m.id, {
    device, dtype,
    progress_callback: (e: any) => { if (e.status === 'progress') post({ type: 'download', loaded: e.loaded || 0, total: e.total || 0, file: e.file || '' }) },
  })
  pipes.set(k, p)
  return p
}

self.onmessage = async (e: MessageEvent) => {
  const { id, blob, key, device, f16 } = e.data
  try {
    const m = MODELS[key]
    post({ type: 'stage', id, text: '載入 AI 模型…' })
    const pipe = await getPipe(key, device, f16)
    const bmp = await createImageBitmap(blob)
    const W = bmp.width, H = bmp.height, S = m.scale
    const src = new OffscreenCanvas(W, H)
    const sctx = src.getContext('2d')!
    sctx.drawImage(bmp, 0, 0)
    bmp.close()
    const out = new OffscreenCanvas(W * S, H * S)
    const octx = out.getContext('2d')!
    const T = m.tile, O = 12 // 每塊大小與重疊邊
    const xs: number[] = [], ys: number[] = []
    for (let x = 0; x < W; x += T) xs.push(x)
    for (let y = 0; y < H; y += T) ys.push(y)
    const total = xs.length * ys.length
    let done = 0
    const t0 = Date.now()
    for (const y of ys) for (const x of xs) {
      // 取塊時四周多拿 O 像素，放大後只貼回中間，接縫就不會出現
      const x0 = Math.max(0, x - O), y0 = Math.max(0, y - O)
      const x1 = Math.min(W, x + T + O), y1 = Math.min(H, y + T + O)
      const tw = x1 - x0, th = y1 - y0
      const d = sctx.getImageData(x0, y0, tw, th)
      const img = new lib.RawImage(new Uint8ClampedArray(d.data), tw, th, 4).rgb()
      const r = await pipe(img)
      const res = Array.isArray(r) ? r[0] : r
      const rgba = res.rgba ? res.rgba() : res
      const full = new ImageData(new Uint8ClampedArray(rgba.data), rgba.width, rgba.height)
      const tmp = new OffscreenCanvas(rgba.width, rgba.height)
      tmp.getContext('2d')!.putImageData(full, 0, 0)
      const cw = Math.min(T, W - x), ch = Math.min(T, H - y)
      octx.drawImage(tmp, (x - x0) * S, (y - y0) * S, cw * S, ch * S, x * S, y * S, cw * S, ch * S)
      done++
      const el = (Date.now() - t0) / 1000
      post({ type: 'progress', id, done, total, eta: Math.round((el / done) * (total - done)) })
    }
    const outBlob = await out.convertToBlob({ type: 'image/jpeg', quality: 0.93 })
    post({ type: 'result', id, blob: outBlob, w: W * S, h: H * S })
  } catch (err: any) {
    post({ type: 'error', id, error: String(err?.message || err).slice(0, 300) })
  }
}
export {}
