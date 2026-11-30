// 高清化（二）：本機 AI 超解析度。在使用者自己的瀏覽器內執行 Real-ESRGAN（realesr-general-x4v3，開源 BSD-3，4.6 MB），不上傳任何圖片。
// 直接使用 onnxruntime-web（WebGPU，不支援時用 WASM）；大圖切成固定大小的小塊逐塊放大後再接回，邊緣重疊以消除接縫。
const ORT_VER = '1.31.1'
const ORT_BASE = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VER}/dist/`
const MODEL_URL = 'https://huggingface.co/jonathanst29/tinier-upscale-models/resolve/main/realesr-general-x4v3.onnx'
const CACHE = 'wp-sr-models'
const NATIVE = 4 // 模型固定放大 4 倍；要 2 倍時把 4 倍結果高品質縮小，比直接 2 倍更銳利
const T = 128, O = 8, P = T + 2 * O // 每塊核心 128、四周重疊 8，輸入固定 144×144

let ort: any = null
const sessions = new Map<string, any>()
const post = (m: any) => (self as any).postMessage(m)

async function modelBytes(id: number): Promise<Uint8Array> {
  let cache: Cache | null = null
  try { cache = await caches.open(CACHE) } catch { cache = null }
  const hit = cache ? await cache.match(MODEL_URL) : undefined
  if (hit) {
    post({ type: 'download', id, cached: true, loaded: 1, total: 1 })
    return new Uint8Array(await hit.arrayBuffer())
  }
  const r = await fetch(MODEL_URL)
  if (!r.ok || !r.body) throw new Error(`模型下載失敗（HTTP ${r.status}）`)
  const total = Number(r.headers.get('content-length') || 0)
  const reader = r.body.getReader()
  const parts: Uint8Array[] = []
  let got = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value); got += value.length
    post({ type: 'download', id, cached: false, loaded: got, total })
  }
  const buf = new Uint8Array(got)
  let o = 0
  for (const p of parts) { buf.set(p, o); o += p.length }
  try { await cache?.put(MODEL_URL, new Response(buf, { headers: { 'content-type': 'application/octet-stream' } })) } catch { /* 快取空間不足時下次再下載 */ }
  return buf
}

async function getSession(device: string, id: number) {
  if (sessions.has(device)) return sessions.get(device)
  if (!ort) {
    ort = await import(/* @vite-ignore */ ORT_BASE + 'ort.webgpu.min.mjs')
    ort.env.wasm.wasmPaths = ORT_BASE
    ort.env.logLevel = 'error'
  }
  const bytes = await modelBytes(id)
  post({ type: 'stage', id, text: device === 'webgpu' ? '啟動 AI（GPU 加速）…' : '啟動 AI（CPU 模式）…' })
  const s = await ort.InferenceSession.create(bytes, { executionProviders: device === 'webgpu' ? ['webgpu', 'wasm'] : ['wasm'], graphOptimizationLevel: 'all' })
  sessions.set(device, s)
  return s
}

self.onmessage = async (e: MessageEvent) => {
  const { id, blob, scale, device } = e.data
  try {
    post({ type: 'stage', id, text: '載入 AI 模型…' })
    let dev = device === 'webgpu' ? 'webgpu' : 'wasm'
    let sess
    try { sess = await getSession(dev, id) } catch (err) {
      if (dev !== 'webgpu') throw err
      dev = 'wasm'; sess = await getSession(dev, id)
    }
    const bmp = await createImageBitmap(blob)
    const W = bmp.width, H = bmp.height, S = scale as number
    const Wp = Math.max(W, P), Hp = Math.max(H, P)
    const src = new OffscreenCanvas(Wp, Hp)
    const sctx = src.getContext('2d', { willReadFrequently: true })!
    sctx.drawImage(bmp, 0, 0)
    // 圖片小於一塊時，用最邊緣的像素延伸補滿
    if (Wp > W) sctx.drawImage(bmp, W - 1, 0, 1, H, W, 0, Wp - W, H)
    if (Hp > H) sctx.drawImage(src, 0, H - 1, Wp, 1, 0, H, Wp, Hp - H)
    bmp.close()
    const out = new OffscreenCanvas(W * S, H * S)
    const octx = out.getContext('2d')!
    octx.imageSmoothingEnabled = true
    octx.imageSmoothingQuality = 'high'
    const tile = new OffscreenCanvas(P * NATIVE, P * NATIVE)
    const tctx = tile.getContext('2d')!
    const xs: number[] = [], ys: number[] = []
    for (let x = 0; x < W; x += T) xs.push(x)
    for (let y = 0; y < H; y += T) ys.push(y)
    const total = xs.length * ys.length
    const input = new Float32Array(3 * P * P)
    const N = P * P
    let done = 0
    const t0 = Date.now()
    for (const y of ys) for (const x of xs) {
      const x0 = Math.min(Math.max(0, x - O), Wp - P), y0 = Math.min(Math.max(0, y - O), Hp - P)
      const d = sctx.getImageData(x0, y0, P, P).data
      for (let i = 0; i < N; i++) { input[i] = d[i * 4] / 255; input[N + i] = d[i * 4 + 1] / 255; input[2 * N + i] = d[i * 4 + 2] / 255 }
      let res
      try { res = await sess.run({ [sess.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, P, P]) }) }
      catch (err) {
        if (dev !== 'webgpu') throw err
        // GPU 執行失敗：改用 CPU 繼續（只切換一次）
        post({ type: 'stage', id, text: 'GPU 不相容，改用 CPU 繼續…' })
        dev = 'wasm'; sess = await getSession(dev, id)
        res = await sess.run({ [sess.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, P, P]) })
      }
      const t = res[sess.outputNames[0]] || res[Object.keys(res)[0]]
      const od = t.data as Float32Array
      const OW = t.dims[3], OH = t.dims[2], ON = OW * OH
      const px = new Uint8ClampedArray(ON * 4)
      for (let i = 0; i < ON; i++) {
        px[i * 4] = od[i] * 255; px[i * 4 + 1] = od[ON + i] * 255; px[i * 4 + 2] = od[2 * ON + i] * 255; px[i * 4 + 3] = 255
      }
      tctx.putImageData(new ImageData(px, OW, OH), 0, 0)
      const cw = Math.min(T, W - x), ch = Math.min(T, H - y)
      octx.drawImage(tile, (x - x0) * NATIVE, (y - y0) * NATIVE, cw * NATIVE, ch * NATIVE, x * S, y * S, cw * S, ch * S)
      done++
      post({ type: 'progress', id, done, total, eta: Math.round(((Date.now() - t0) / 1000 / done) * (total - done)) })
    }
    const outBlob = await out.convertToBlob({ type: 'image/jpeg', quality: 0.93 })
    post({ type: 'result', id, blob: outBlob, w: W * S, h: H * S, device: dev })
  } catch (err: any) {
    post({ type: 'error', id, error: String(err?.message || err).slice(0, 400) })
  }
}
export {}
