// 本機 AI 執行緒：在手機／電腦瀏覽器內執行免費開源模型（不經過任何伺服器，模型下載後存在瀏覽器快取）
import { env, pipeline } from '@huggingface/transformers'

env.allowLocalModels = false
env.useBrowserCache = true

let gen: any = null
let current = ''

const post = (m: any) => (self as any).postMessage(m)

self.onmessage = async (e: MessageEvent) => {
  const { type, id } = e.data
  try {
    if (type === 'load') {
      const { model, device } = e.data
      if (gen && current === `${model}|${device}`) { post({ type: 'ready', model, device }); return }
      gen = null
      gen = await pipeline('text-generation', model, {
        dtype: 'q4',
        device,
        progress_callback: (p: any) => post({ type: 'progress', file: p.file || '', status: p.status, loaded: p.loaded || 0, total: p.total || 0 }),
      })
      current = `${model}|${device}`
      post({ type: 'ready', model, device })
    } else if (type === 'generate') {
      if (!gen) throw new Error('模型尚未載入')
      const out = await gen(e.data.messages, { max_new_tokens: e.data.max_new_tokens || 400, do_sample: false, repetition_penalty: 1.1 })
      const msgs = out?.[0]?.generated_text
      const text = Array.isArray(msgs) ? String(msgs[msgs.length - 1]?.content || '') : String(msgs || '')
      post({ type: 'result', id, text: text.trim() })
    } else if (type === 'unload') {
      gen = null; current = ''
      post({ type: 'unloaded' })
    }
  } catch (err: any) {
    post({ type: 'error', id, message: String(err?.message || err) })
  }
}
