import { smolModelCache } from './image-analysis/model-cache'
// 本機圖片內容理解：Qwen3.5-0.8B（多模態，Apache-2.0）在使用者瀏覽器內執行，不經任何伺服器、不消耗搜尋 API 額度。
// 函式庫與本機文字 AI 相同（Transformers.js 4.3.2，jsDelivr），模型檔從 Hugging Face 下載後存在瀏覽器快取。
const LIB = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2'
const SMOL = 'HuggingFaceTB/SmolVLM2-500M-Video-Instruct'
const REVISION = '4cde9d208e19519c36917aa170fffc7e381aa0ad'
const MODEL = 'onnx-community/Qwen3.5-0.8B-ONNX-OPT'
let lib: any = null
let processor: any = null
let model: any = null
let loadedKey = ''
let stopper: any = null
let activeId: number | undefined
let activeModel = ''
let inference = Promise.resolve()
const cancelled = new Set<number>()

const IMAGE_PROMPT = 'List the visible clothing and setting in under twelve words. Start with the clothing, no introduction.'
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
  let stage = '模型操作'
  try {
    if (type === 'load') {
      const { device, f16, selection } = e.data
      const key = `${device}|${f16}|${selection}`
      if (model && loadedKey === key) { post({ type: 'ready', device }); return }
      stage = '模型執行庫'
      const L = await getLib()
      stage = '模型權重或處理器'
      const progress_callback = (p: any) => post({ type: 'progress', file: p.file || '', status: p.status, loaded: p.loaded || 0, total: p.total || 0 })
      activeModel = selection
      if (selection === 'smolvlm2-500m') {
        const localCache = await smolModelCache().catch(() => undefined)
        if (localCache) {
          L.env.useCustomCache = true
          L.env.customCache = localCache
        }
        const options = { revision: REVISION, progress_callback }
        processor = await L.AutoProcessor.from_pretrained(SMOL, options)
        // 預設會放大到 2048 後切片，單張手機分析改用一張全圖。
        processor.image_processor.size = { longest_edge: 384 }
        const load = (target: string, dtype: Record<string, string>) =>
          L.AutoModelForImageTextToText.from_pretrained(SMOL, { ...options, dtype, device: target })
        const portable = { embed_tokens: 'int8', vision_encoder: 'q4', decoder_model_merged: 'q4' }
        try {
          model = await load(device, device === 'webgpu' && f16 ? {
            embed_tokens: 'int8', vision_encoder: 'q4f16', decoder_model_merged: 'q4f16',
          } : portable)
        } catch (error) {
          if (device !== 'webgpu') throw error
          post({ type: 'fallback' })
          model = await load('wasm', portable)
          loadedKey = key
          post({ type: 'ready', device: 'wasm' })
          return
        }
      } else {
        processor = await L.AutoProcessor.from_pretrained(MODEL, { progress_callback })
        model = await L.Qwen3_5ForConditionalGeneration.from_pretrained(MODEL, { dtype: dtypeFor(device, f16), device, progress_callback })
      }
      loadedKey = key
      post({ type: 'ready', device })
    } else if (type === 'describe') {
      const next = inference.then(async () => {
        if (cancelled.delete(id)) { post({ type: 'result', id, interrupted: true }); return }
        activeId = id
        if (!model) throw new Error('模型尚未載入')
        const L = await getLib()
        stage = '圖片解碼或預處理'
        const raw = await L.RawImage.fromBlob(e.data.blob)
        // 長邊縮到 448（官方示範尺寸），保持比例；尺寸取 32 的倍數以符合視覺編碼器
        const smol = activeModel === 'smolvlm2-500m'
        const k = Math.min(1, (smol ? 320 : 448) / Math.max(raw.width, raw.height))
        const w = Math.max(32, Math.round((raw.width * k) / 32) * 32), h = Math.max(32, Math.round((raw.height * k) / 32) * 32)
        const img = await raw.resize(w, h)
        const prompt = `<|im_start|>user\n<|vision_start|><|image_pad|><|vision_end|>${PROMPT}<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n`
        const chat = smol ? processor.apply_chat_template([
          { role: 'user', content: [{ type: 'image' }, { type: 'text', text: IMAGE_PROMPT }] },
        ], { add_generation_prompt: true }) : prompt
        const inputs = smol ? await processor(chat, [img], { do_image_splitting: false }) : await processor(chat, img)
        if (cancelled.delete(id)) { post({ type: 'result', id, interrupted: true }); return }
        stopper = new L.InterruptableStoppingCriteria()
        const t0 = performance.now()
        stage = '圖片推論'
        let partial = ''
        const streamer = smol && L.TextStreamer ? new L.TextStreamer(processor.tokenizer, {
          skip_prompt: true, skip_special_tokens: true,
          callback_function: (piece: string) => {
            if (cancelled.has(id)) return
            partial += piece
            if (partial.trim().length >= 14) post({ type: 'partial', id, text: partial.trim() })
          },
        }) : undefined
        const out = await model.generate({ ...inputs, max_new_tokens: smol ? 22 : 220, do_sample: false,
          repetition_penalty: 1.05, stopping_criteria: stopper, ...(streamer ? { streamer } : {}) })
        const interrupted = stopper.interrupted
        stopper = null
        const gen = out.slice(null, [inputs.input_ids.dims.at(-1), null])
        const text = String(processor.batch_decode(gen, { skip_special_tokens: true })[0] || '').trim()
        post({ type: 'result', id, text, interrupted, ms: Math.round(performance.now() - t0) })
      }).finally(() => { activeId = undefined; stopper = null; cancelled.delete(id) })
      inference = next.catch(() => undefined)
      await next
    } else if (type === 'interrupt') {
      cancelled.add(id)
      if (activeId === id) stopper?.interrupt()
    } else if (type === 'unload') {
      try { await model?.dispose?.() } catch { /* 略過 */ }
      model = null; processor = null; loadedKey = ''
      post({ type: 'unloaded' })
    }
  } catch (err: any) {
    stopper = null
    post({ type: 'error', id, message: stage + '：' + String(err?.message || err).slice(0, 220) })
  }
}
export {}
