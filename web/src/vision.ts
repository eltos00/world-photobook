// 本機 AI 寫真資訊：主執行緒只負責取得圖片並縮小，實際運算在背景執行緒（vision.worker.ts），不會讓翻頁、縮放卡頓。
// 圖片由瀏覽器直接向原網站讀取（不經本站伺服器）；原站不允許讀取時就不分析，不改用代理。
import { getVision, putVision, type Vision } from './persona'

let worker: Worker | null = null
let seq = 0
const waiting = new Map<number, (v: Vision) => void>()
const inflight = new Map<string, Promise<Vision>>()
const blockedHosts = new Set<string>()
const hostOf = (u: string) => { try { return new URL(u).hostname } catch { return '' } }

function getWorker() {
  if (worker) return worker
  worker = new Worker(new URL('./vision.worker.ts', import.meta.url), { type: 'module' })
  const base = new URL(import.meta.env.BASE_URL || './', location.href).href
  worker.postMessage({ type: 'init', base, ortBase: (globalThis as any).__WP_ORT_BASE__ })
  worker.onmessage = (e) => { const w = waiting.get(e.data.id); if (w) { waiting.delete(e.data.id); w(e.data.result) } }
  return worker
}

const fail = (error: string, w = 0, h = 0): Vision => ({ ok: false, error, ms: 0, people: 0, quality: { level: '無法判斷', w, h, sharp: 0, luma: 0 } })

/** 分析一張照片；同一張照片只算一次（結果存在這支裝置） */
export function analyze(p: any, url: string): Promise<Vision> {
  const cached = getVision(p)
  if (cached) return Promise.resolve(cached)
  if (!url || url.startsWith('data:')) return Promise.resolve(fail('沒有可分析的圖片'))
  const key = url
  if (inflight.has(key)) return inflight.get(key)!
  const job = (async (): Promise<Vision> => {
    let blob: Blob
    if (url.startsWith('blob:')) blob = await (await fetch(url)).blob()
    else {
      if (blockedHosts.has(hostOf(url))) return fail('原網站不允許讀取圖片資料，無法在本機分析（不改用代理）')
      try {
        const r = await fetch(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' })
        if (!r.ok) return fail(`原網站回應 ${r.status}`)
        blob = await r.blob()
      } catch {
        blockedHosts.add(hostOf(url))
        return fail('原網站不允許讀取圖片資料，無法在本機分析（不改用代理）')
      }
    }
    // 解碼與縮小交給瀏覽器在背景完成；長邊縮到 512 以內再送去分析
    const full = await createImageBitmap(blob)
    const srcW = full.width, srcH = full.height
    const k = Math.min(1, 512 / Math.max(srcW, srcH))
    const bmp = k < 1 ? await createImageBitmap(full, { resizeWidth: Math.round(srcW * k), resizeHeight: Math.round(srcH * k), resizeQuality: 'medium' }) : full
    if (bmp !== full) full.close()
    const id = ++seq
    const res = await new Promise<Vision>((resolve) => {
      const t = setTimeout(() => { waiting.delete(id); resolve(fail('分析逾時（模型首次下載可能較久，稍後會再試）', srcW, srcH)) }, 90000)
      waiting.set(id, (v) => { clearTimeout(t); resolve(v) })
      getWorker().postMessage({ id, bmp, srcW, srcH }, [bmp])
    })
    if (res.ok || /沒有偵測到人物/.test(res.error || '')) putVision(p, res) // 只保存成功結果，失敗的下次可重試
    return res
  })().catch((e) => fail(String(e?.message || e).slice(0, 120))).finally(() => inflight.delete(key))
  inflight.set(key, job)
  return job
}
