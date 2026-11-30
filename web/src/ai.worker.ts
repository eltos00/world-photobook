// 本機 AI 執行緒：在手機／電腦瀏覽器內執行免費開源模型（不經過任何伺服器，模型下載後存在瀏覽器快取）
// 函式庫從公開 CDN 載入（只有使用本機 AI 時才下載，不打包進網站）
const LIB = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2'
let lib: any = null
async function load() {
  if (!lib) {
    lib = await import(/* @vite-ignore */ LIB)
    lib.env.allowLocalModels = false
    lib.env.useBrowserCache = true
  }
  return lib
}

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
      const { pipeline } = await load()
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
