// 影像分析模組登錄表：網站主體只透過這裡呼叫擴充模組，模組之間互不影響。
// 任何模組丟出錯誤都只會變成 ok:false 的結果，不會讓照片檢視器或人物資訊面板壞掉。
import type { AnalysisInput, AnalysisModule, AnalysisResult } from './types'

const modules: AnalysisModule[] = []

export function register(m: AnalysisModule) {
  if (modules.some((x) => x.id === m.id)) throw new Error(`重複的分析模組 id：${m.id}`)
  modules.push(m)
}
export const listModules = () => modules.map((m) => ({ id: m.id, version: m.version, label: m.label, models: m.models }))

/** 尺寸類模組的強制檢查：只有本人上傳且同意校準的照片才能估算尺寸 */
export function measurementAllowed(i: Pick<AnalysisInput, 'origin' | 'calibration'>) {
  const c = i.calibration
  return i.origin === 'own_upload' && !!c && c.consent === true && c.adultConfirmed === true && Number.isFinite(c.heightCm) && c.heightCm > 0
}

const KEY = 'wp-ia-results'
function load(): Record<string, AnalysisResult> { try { return JSON.parse(localStorage.getItem(KEY) || '{}') } catch { return {} } }
export function cached(photoKey: string, m: Pick<AnalysisModule, 'id' | 'version'>): AnalysisResult | null {
  const r = load()[`${photoKey}|${m.id}`]
  return r && r.version === m.version ? r : null
}
function save(photoKey: string, r: AnalysisResult) {
  const all = load(); all[`${photoKey}|${r.module}`] = r
  const ks = Object.keys(all); if (ks.length > 600) for (const k of ks.slice(0, ks.length - 600)) delete all[k]
  try { localStorage.setItem(KEY, JSON.stringify(all)) } catch { /* 空間不足時略過 */ }
}

/** 執行所有接受這張照片的模組（依序、非同步）；結果逐一回呼，方便面板即時更新 */
export async function runAll(input: AnalysisInput, signal: AbortSignal, onResult: (r: AnalysisResult) => void) {
  for (const m of modules) {
    if (signal.aborted) return
    if (!m.accepts(input)) continue
    const hit = input.origin === 'search' ? cached(input.photoKey, m) : null
    if (hit) { onResult(hit); continue }
    const t0 = performance.now()
    let r: AnalysisResult
    try { r = await m.run(input, signal) } catch (e) { r = { module: m.id, version: m.version, ok: false, error: String((e as Error)?.message || e).slice(0, 200), ms: Math.round(performance.now() - t0), fields: {} } }
    // 防呆：估算數值必須附誤差範圍，否則整個欄位作廢（避免把猜測當事實）
    for (const [k, f] of Object.entries(r.fields)) if (f.source === 'ai' && typeof f.value === 'number' && !f.range) r.fields[k] = { ...f, value: null, note: '缺少誤差範圍，已作廢' }
    if (signal.aborted) return
    if (r.ok && input.origin === 'search' && !r.outline) save(input.photoKey, r)
    onResult(r)
  }
}
