import { reactive } from 'vue'

export type Stage = '圖片輸入' | '來源文字' | '模型載入' | '圖片推論' | '公開資料' | 'Supabase 閘道'
type Event = { stage: Stage; status: string; host?: string; http?: number; at: string }
export const analysisDiagnostics = reactive({ events: [] as Event[], raw: '', lastSuccess: '' })

export function diagnostic(stage: Stage, status: string, details: { host?: string; http?: number } = {}) {
  analysisDiagnostics.events.unshift({ stage, status, ...details, at: new Date().toISOString() })
  if (analysisDiagnostics.events.length > 32) analysisDiagnostics.events.pop()
}

export function recordModelOutput(text: string) {
  analysisDiagnostics.raw = text
  analysisDiagnostics.lastSuccess = new Date().toISOString()
  diagnostic('圖片推論', '模型已輸出文字')
}

export function requestHost(value: string) {
  try { return new URL(value).hostname || undefined } catch { return undefined }
}

export function diagnosisReport(model: string, status: string, device: string) {
  return JSON.stringify({ model, status, device, lastSuccess: analysisDiagnostics.lastSuccess,
    events: analysisDiagnostics.events }, null, 2)
}

if (typeof document !== 'undefined') {
  document.addEventListener('securitypolicyviolation', event => {
    if (!['connect-src', 'img-src', 'worker-src', 'script-src', 'script-src-elem'].includes(event.effectiveDirective)) return
    diagnostic(event.effectiveDirective === 'img-src' || event.effectiveDirective === 'connect-src' ? '圖片輸入' : '模型載入',
      '瀏覽器 CSP 政策攔截 ' + event.effectiveDirective, { host: requestHost(event.blockedURI) })
  })
}
