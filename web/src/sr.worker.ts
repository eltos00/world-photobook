// 高清化（二）：本機 AI 超解析度。在使用者自己的瀏覽器內執行 Swin2SR（開源模型），不上傳任何圖片。
// 大圖切成小塊逐塊放大後再接回（避免手機記憶體不足），邊緣重疊以消除接縫。
const LIB = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2'
let lib: any = null
const pipes = new Map<string, any>()
const post = (m: any) => (self as any).postMessage(m)

const MODELS: Record<string, { id: string; scale: number; tile: number }> = {
  // 每塊輸入大小 = 模型匯出時的 image_size（64／48），模型內部的記憶體規劃才會對得上
  x2: { id: 'Xenova/swin2SR-lightweight-x2-64', scale: 2, tile: 48 },
  x4: { id: 'Xenova/swin2SR-compressed-sr-x4-48', scale: 4, tile: 32 },
}
const OVERLAP = 8

async function getPipe(key: string, device: string, f16: boolean, safe = false) {
  const k = `${key}|${device}|${safe}`
  if (pipes.has(k)) return pipes.get(k)
  if (!lib) {
    lib = await import(/* @vite-ignore */ LIB)
    lib.env.allowLocalModels = false
    lib.env.useBrowserCache = true
  }
  const m = MODELS[key]
  // 已下載過的模型存在瀏覽器快取裡，這時只是從手機讀取，不是重新下載（transformers.js 讀快取時也會回報進度）
  let cached = false
  try {
    for (const name of await caches.keys()) {
      if (!/transformers/i.test(name)) continue
      const c = await caches.open(name)
      if ((await c.keys()).some((r) => r.url.includes(m.id) && r.url.includes('.onnx'))) { cached = true; break }
    }
  } catch { /* 無法檢查快取 */ }
  // WebGPU：支援 fp16 就用 fp16（較小較快），否則 fp32；WASM：x2 用 fp32（8 MB）、x4 用 8-bit 量化（約 22 MB）
  const dtype = safe ? 'fp32' : device === 'webgpu' ? (f16 ? 'fp16' : 'fp32') : key === 'x2' ? 'fp32' : 'q8'
  const p = await lib.pipeline('image-to-image', m.id, {
    device, dtype,
    // 安全模式：關閉記憶體重複使用與圖形最佳化（較慢但最穩定）
    session_options: safe ? { enableMemPattern: false, enableCpuMemArena: false, graphOptimizationLevel: 'disabled' } : { enableMemPattern: false },
    progress_callback: (e: any) => { if (e.status === 'progress') post({ type: 'download', cached, loaded: e.loaded || 0, total: e.total || 0, file: e.file || '' }) },
  })
  pipes.set(k, p)
  return p
}

self.onmessage = async (e: MessageEvent) => {
  const { id, blob, key, device, f16 } = e.data
  try {
    const m = MODELS[key]
    post({ type: 'stage', id, text: '載入 AI 模型…' })
    let pipe = await getPipe(key, device, f16)
    let safe = false
    const bmp = await createImageBitmap(blob)
    const W = bmp.width, H = bmp.height, S = m.scale
    // 每塊輸入都固定為 P×P（AI 引擎會重複使用記憶體，尺寸不一致會失敗）；P 為 8 的倍數，符合模型視窗大小
    const T = m.tile, O = OVERLAP, P = T + 2 * O
    const Wp = Math.max(W, P), Hp = Math.max(H, P)
    const src = new OffscreenCanvas(Wp, Hp)
    const sctx = src.getContext('2d', { willReadFrequently: true })!
    sctx.drawImage(bmp, 0, 0)
    // 圖片小於一塊時，用最邊緣的像素延伸補滿，避免黑邊影響邊緣畫質
    if (Wp > W) sctx.drawImage(bmp, W - 1, 0, 1, H, W, 0, Wp - W, H)
    if (Hp > H) sctx.drawImage(src, 0, H - 1, Wp, 1, 0, H, Wp, Hp - H)
    bmp.close()
    const out = new OffscreenCanvas(W * S, H * S)
    const octx = out.getContext('2d')!
    const xs: number[] = [], ys: number[] = []
    for (let x = 0; x < W; x += T) xs.push(x)
    for (let y = 0; y < H; y += T) ys.push(y)
    const total = xs.length * ys.length
    let done = 0
    const t0 = Date.now()
    const tmp = new OffscreenCanvas(P * S, P * S)
    const tctx = tmp.getContext('2d')!
    for (const y of ys) for (const x of xs) {
      // 取塊時四周多拿 O 像素（貼齊邊界時往內移），放大後只貼回中間，接縫就不會出現
      const x0 = Math.min(Math.max(0, x - O), Wp - P), y0 = Math.min(Math.max(0, y - O), Hp - P)
      const d = sctx.getImageData(x0, y0, P, P)
      const img = new lib.RawImage(new Uint8ClampedArray(d.data), P, P, 4).rgb()
      let r
      try { r = await pipe(img) }
      catch (err) {
        if (safe) throw err
        // 第一次失敗：改用 CPU（WASM）fp32 安全模式重試，之後全部用這個模式
        safe = true
        post({ type: 'stage', id, text: '改用相容模式重新處理…' })
        pipe = await getPipe(key, 'wasm', false, true)
        r = await pipe(img)
      }
      const res = Array.isArray(r) ? r[0] : r
      const rgba = res.rgba ? res.rgba() : res
      tctx.putImageData(new ImageData(new Uint8ClampedArray(rgba.data), rgba.width, rgba.height), 0, 0)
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
