<template>
  <section class="panel model-center" id="model-center">
    <h2 class="serif">AI 管理中心</h2>
    <div class="row options">
      <label>運算裝置 <select v-model="modelSettings.device" class="select" @change="changeDevice">
        <option value="auto">自動</option><option value="webgpu">優先 WebGPU</option><option value="wasm">WASM</option>
      </select></label>
      <label>閒置釋放 <select v-model.number="modelSettings.idle" class="select" @change="saveModelSettings">
        <option :value="0">工作階段內常駐</option><option :value="3">3 分鐘</option><option :value="10">10 分鐘</option><option :value="30">30 分鐘</option>
      </select></label>
      <button class="chip" @click="readStorage">檢查儲存空間</button>
    </div>
    <p class="muted small">{{ device }} · {{ storage }} · {{ ram }}</p>
    <div class="models">
      <article>
        <h3>圖像理解</h3>
        <select class="select" aria-label="視覺語言模型" :value="capState.model" @change="setVisionModel(read($event))">
          <option v-for="m in VISION_MODELS" :key="m.id" :value="m.id">{{ m.name }} · {{ m.size }}</option>
        </select>
        <p v-if="capState.model" class="muted small">Apache-2.0 · ONNX q4／q4f16 · WebGPU 或 WASM</p>
        <a v-if="capState.model" class="gold small" :href="capState.model==='smolvlm2-500m'?'https://huggingface.co/HuggingFaceTB/SmolVLM2-500M-Video-Instruct/tree/4cde9d208e19519c36917aa170fffc7e381aa0ad':'https://huggingface.co/onnx-community/Qwen3.5-0.8B-ONNX-OPT'" target="_blank" rel="noopener noreferrer">查看目前模型來源與版本 ↗</a>
        <p class="muted small">{{ label(capState.status) }} {{ capState.status==='loading' ? capProgress()+'%' : capState.device }} · {{ modelRuntime.caption.ms || '—' }} ms</p>
        <label><input :checked="capState.auto" type="checkbox" @change="setAutoCaption(check($event))" /> 開啟人物資訊時判讀圖片</label>
        <div class="row options"><button class="btn small" :disabled="!capState.model || capState.status==='loading'" @click="run(loadVision)">預載</button>
          <button class="chip" @click="unloadVision">釋放</button><button class="chip" :disabled="!capState.model" @click="erase(deleteVisionModel)">刪除模型</button></div>
        <p v-if="capState.error" class="small" role="status">{{ capState.error }}</p>
      </article>
      <article>
        <h3>文字理解</h3>
        <select v-model="textId" class="select" aria-label="文字理解模型"><option value="">選擇文字模型</option>
          <option v-for="m in MODELS" :key="m.id" :value="m.id">{{ m.name }} · {{ m.size }}</option></select>
        <p class="muted small">Qwen2.5 · Apache-2.0 · ONNX q4 · 用於翻譯和搜尋詞擴充</p>
        <p class="muted small">{{ label(aiState.status) }} {{ aiState.status==='loading' ? totalProgress()+'%' : aiState.device }} · {{ modelRuntime.text.ms || '—' }} ms</p>
        <div class="row options"><button class="btn small" :disabled="!textId || aiState.status==='loading'" @click="run(()=>loadModel(textId))">預載</button>
          <button class="chip" @click="unloadModel">釋放</button><button class="chip" @click="erase(deleteModels)">刪除文字模型</button></div>
        <p v-if="aiState.error" class="small" role="status">{{ aiState.error }}</p>
      </article>
      <article>
        <h3>分類、姿勢與輪廓</h3>
        <p class="muted small">Pose Landmarker Lite 5.8 MB · MediaPipe Tasks · Apache-2.0</p>
        <label><input v-model="modelSettings.classifier" type="checkbox" @change="saveModelSettings" /> MobileNetV2-12 · 14 MB · ONNX Model Zoo（Apache-2.0）</label>
        <label><input v-model="modelSettings.segmenter" type="checkbox" @change="saveModelSettings" /> Selfie Segmenter · 250 KB · Apache-2.0</label>
        <p class="muted small">{{ label(modelRuntime.visual.state) }} · 本次載入 {{ modelRuntime.visual.loads }} 次 · 上次工作 {{ modelRuntime.visual.ms || '—' }} ms</p>
        <div class="row options"><button class="btn small" @click="run(warmVisualModels)">預載姿勢與分類</button>
          <button class="chip" @click="unloadVisualModels">釋放</button></div>
        <p v-if="modelRuntime.visual.error" class="small">{{ modelRuntime.visual.error }}</p>
      </article>
    </div>
    <details class="diagnostics">
      <summary>AI 診斷資訊</summary>
      <p class="muted small">最近模型輸出 {{ analysisDiagnostics.lastSuccess ? new Date(analysisDiagnostics.lastSuccess).toLocaleString() : '尚無' }}</p>
      <p v-if="analysisDiagnostics.raw" class="small">{{ analysisDiagnostics.raw }}</p>
      <ul v-if="analysisDiagnostics.events.length" class="small">
        <li v-for="(entry, index) in analysisDiagnostics.events" :key="entry.at + index">
          {{ entry.stage }} · {{ entry.status }}<template v-if="entry.host"> · {{ entry.host }}</template><template v-if="entry.http"> · HTTP {{ entry.http }}</template>
        </li>
      </ul>
      <button class="chip" @click="copyDiagnostics">複製診斷報告</button>
    </details>
    <p v-if="message" class="small" role="status">{{ message }}</p>
  </section>
</template>
<script setup lang="ts">
import { onMounted,ref } from 'vue'
import { analysisDiagnostics, diagnosisReport } from '../image-analysis/diagnostics'
import { setVisionModel,setAutoCaption,capState,capProgress,loadVision,unloadVision,deleteVisionModel,VISION_MODELS } from '../caption'
import { aiState,MODELS,loadModel,totalProgress,unloadModel,deleteModels,detectWebGPU } from '../ai'
import { modelSettings,modelRuntime,saveModelSettings } from '../model-manager'
import { unloadVisualModels,warmVisualModels } from '../vision'
const textId=ref(aiState.model), device=ref('正在偵測 WebGPU'),storage=ref('尚未讀取儲存空間'),message=ref('')
const ram=(navigator as Navigator&{deviceMemory?:number}).deviceMemory?
  '瀏覽器回報裝置記憶體級距 '+(navigator as Navigator&{deviceMemory?:number}).deviceMemory+' GB':'瀏覽器未提供記憶體讀數'
const label=(s:string)=>({idle:'尚未載入',loading:'下載／載入中',ready:'已載入',error:'載入失敗'}[s]||s)
const read=(e:Event)=>(e.target as HTMLSelectElement).value
const check=(e:Event)=>(e.target as HTMLInputElement).checked
function changeDevice() { saveModelSettings(); unloadVision(); void unloadModel() }
async function readStorage() {
  try {
    const info=await navigator.storage.estimate()
    const format=(n:number|undefined)=>n==null?'—':Math.round(n/1048576)+' MB'
    storage.value='本站儲存 '+format(info.usage)+' / '+format(info.quota)
    if (info.usage!=null && info.quota!=null && info.quota-info.usage<350_000_000) storage.value+=' · 剩餘空間不足以下載部分模型'
  } catch { storage.value='瀏覽器未提供儲存空間資訊' }
}
async function copyDiagnostics() {
  try {
    await navigator.clipboard.writeText(diagnosisReport(capState.model, capState.status, capState.device))
    message.value = '已複製診斷報告'
  } catch { message.value = '目前無法複製診斷報告' }
}
async function run(action:()=>Promise<unknown>) {
  message.value=''
  try { await action(); await readStorage() }
  catch (e) { message.value=e instanceof Error?e.message:'模型處理失敗' }
}
async function erase(action:()=>Promise<unknown>) {
  if (confirm('刪除模型快取？再次使用需要下載。搜尋紀錄與照片索引會保留。')) await run(action)
}
onMounted(async()=>{device.value=await detectWebGPU()?'瀏覽器提供 WebGPU':'未偵測到 WebGPU'; await readStorage()})
</script>
<style scoped>
.model-center,.models article { display:grid; gap:.55rem }
.models { display:grid; gap:.8rem; grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr)) }
.models article { align-content:start; padding:.7rem; border:1px solid var(--line); border-radius:10px }
.diagnostics { overflow-wrap:anywhere }
.diagnostics ul { max-height:16rem; overflow:auto; padding-inline-start:1.5rem }
.options { flex-wrap:wrap; gap:.4rem }
</style>
