// 本機圖片內容理解：Qwen3.5-0.8B（多模態，Apache-2.0）在使用者瀏覽器內執行，不經任何伺服器、不消耗搜尋 API 額度。
// 函式庫與本機文字 AI 相同（Transformers.js 4.3.2，jsDelivr），模型檔從 Hugging Face 下載後存在瀏覽器快取。
const LIB = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2'
const MODEL = 'onnx-community/Qwen3.5-0.8B-ONNX-OPT'
let lib: any = null
let processor: any = null
let model: any = null
let loadedKey = ''
let stopper: any = null
const post = (m: any) => (self as any).postMessage(m)

async function getLib() {
  if (!lib) {
    lib = await import(/* @vite-ignore */ LIB)
    lib.env.allowLocalModels = false
    lib.env.useBrowserCache = true
  }
  return lib
}

// 依裝置選擇權重：WebGPU＋f16 用 q4f16（約 645 MB）；WebGPU 無 f16 或 WASM 用 q4（約 715 MB）
function dtypeFor(device: string, f16: boolean) {
  if (device === 'webgpu' && f16) return { embed_tokens: 'q4f16', vision_encoder: 'q4f16', decoder_model_merged: 'q4f16' }
  return { embed_tokens: 'q4', vision_encoder: 'q4', decoder_model_merged: 'q4' }
}

const PROMPT = [
  '請用繁體中文描述這張照片，3 到 5 句，依序說明：',
  '1. 場景與背景；2. 服裝類型與顏色；3. 人物姿勢與拍攝角度；4. 光線、色調與攝影風格；5. 構圖。',
  '只描述畫面上看得到的內容。不要猜測人物的身分、姓名、年齡、國籍，也不要描述或評論身材尺寸。',
].join('\n')

self.onmessage = async (e: MessageEvent) => {
  const { type, id } = e.data
  try {
    if (type === 'load') {
      const { device, f16 } = e.data
      const key = `${device}|${f16}`
      if (model && loadedKey === key) { post({ type: 'ready', device }); return }
      const L = await getLib()
      const progress_callback = (p: any) => post({ type: 'progress', file: p.file || '', status: p.status, loaded: p.loaded || 0, total: p.total || 0 })
      processor = await L.AutoProcessor.from_pretrained(MODEL, { progress_callback })
      model = await L.Qwen3_5ForConditionalGeneration.from_pretrained(MODEL, { dtype: dtypeFor(device, f16), device, progress_callback })
      loadedKey = key
      post({ type: 'ready', device })
    } else if (type === 'describe') {
      if (!model) throw new Error('模型尚未載入')
      const L = await getLib()
      const raw = await L.RawImage.fromBlob(e.data.blob)
      // 長邊縮到 448（官方示範尺寸），保持比例；尺寸取 32 的倍數以符合視覺編碼器
      const k = 448 / Math.max(raw.width, raw.height)
      const w = Math.max(32, Math.round((raw.width * k) / 32) * 32), h = Math.max(32, Math.round((raw.height * k) / 32) * 32)
      const img = await raw.resize(w, h)
      const prompt = `<|im_start|>user\n<|vision_start|><|image_pad|><|vision_end|>${PROMPT}<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n`
      const inputs = await processor(prompt, img)
      stopper = new L.InterruptableStoppingCriteria()
      const t0 = performance.now()
      const out = await model.generate({ ...inputs, max_new_tokens: 220, do_sample: false, repetition_penalty: 1.05, stopping_criteria: stopper })
      const interrupted = stopper.interrupted
      stopper = null
      const gen = out.slice(null, [inputs.input_ids.dims.at(-1), null])
      const text = String(processor.batch_decode(gen, { skip_special_tokens: true })[0] || '').trim()
      post({ type: 'result', id, text, interrupted, ms: Math.round(performance.now() - t0) })
    } else if (type === 'interrupt') {
      stopper?.interrupt()
    } else if (type === 'unload') {
      try { await model?.dispose?.() } catch { /* 略過 */ }
      model = null; processor = null; loadedKey = ''
      post({ type: 'unloaded' })
    }
  } catch (err: any) {
    stopper = null
    post({ type: 'error', id, message: String(err?.message || err).slice(0, 300) })
  }
}
export {}
