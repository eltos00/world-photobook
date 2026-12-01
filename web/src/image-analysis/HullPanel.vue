<template>
  <details @toggle="onToggle">
    <summary>B · 多視角立體分析</summary>
    <form v-if="open" class="hull-form" @submit.prevent="run" @keydown.stop>
      <p class="muted tiny">請使用同一成人、同一姿勢、手臂與軀幹分開的四至六張已校準照片。相機保持水平，僅接受近正交投影及已知尺度。立體結果為可見軀幹外殼。</p>
      <label>本人照片 <input type="file" accept="image/png,image/jpeg,image/webp" multiple @change="pick" /></label>
      <label>皮尺實測身高（cm） <input v-model.number="height" type="number" min="100" max="230" step="0.1" class="input small" required /></label>
      <div v-for="(view, i) in views" :key="i" class="hull-card">
        <b>{{ view.file.name }}</b>
        <label>相機角度（正面 0°，右側 90°） <input v-model.number="view.angle" type="number" step="any" class="input small" /></label>
        <label>人物中心 X（原圖像素） <input v-model.number="view.center" type="number" min="1" step="any" class="input small" /></label>
        <label>地面 Y（原圖像素） <input v-model.number="view.floor" type="number" min="1" step="any" class="input small" /></label>
        <label>標尺像素／cm <input v-model.number="view.pixelsPerCm" type="number" min="0.01" step="any" class="input small" /></label>
      </div>
      <div v-for="(title, key) in sizeLabels" :key="key" class="hull-card">
        <b>{{ title }}</b>
        <label>切面離地高度（cm） <input v-model.number="levels[key]" type="number" min="0" step="any" class="input small" /></label>
        <label>獨立皮尺值（cm，用於比較） <input v-model.number="tape[key]" type="number" min="1" max="300" step="any" class="input small" /></label>
      </div>
      <label><input v-model="consent" type="checkbox" required />照片均為已成年的本人，我同意本機重建，且已核對標定及照片使用權。</label>
      <button class="btn small" :disabled="busy || !allowed || !views.length">立體分析</button>
      <button v-if="busy" type="button" class="btn small" @click="cancel('已取消')">取消</button>
    </form>
    <p v-if="status" role="status" class="muted tiny">{{ status }}</p>
    <div v-if="fallback" class="muted tiny">
      A 模式 · {{ fallback.fields.coverage?.value || '無法取得輪廓' }}
      <img v-if="link" :src="link" alt="降級後的可見輪廓" class="fallback" />
    </div>
    <div v-if="result?.ok">
      <p>B 模式 · 軀幹網格 {{ result.mesh.points.length }} 個頂點 · {{ (result.ms / 1000).toFixed(2) }} 秒</p>
      <a v-if="link" :href="link" class="gold" download="torso-cm.obj">儲存本機 OBJ 網格（cm）</a>
      <p class="muted tiny">研究用外殼尺寸。區間反映遮罩與像素變動，真人誤差分布尚未驗證。預設面板不採用這些數字。</p>
      <div v-for="(item, key) in result.sections" :key="key" class="hull-card">
        <b>{{ sizeLabels[key as SizeKey] }}</b>
        <template v-if="item">
          <span>寬 {{ item.width.toFixed(1) }} cm／厚 {{ item.depth.toFixed(1) }} cm</span>
          <span>外殼圍度 {{ item.perimeter.toFixed(1) }} cm（{{ item.range.map((n) => n.toFixed(1)).join('–') }}）</span>
          <span v-if="comparison(item, key as SizeKey)">{{ comparison(item, key as SizeKey) }}</span>
        </template>
        <span v-else>未知</span>
      </div>
      <p>日規罩杯（本人皮尺值） · {{ tapeCup || '—' }}</p>
    </div>
  </details>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue'
import { measurementAllowed } from './registry'
import { sizeLabels, type SizeKey } from './sizes'
import { jpCup } from '../persona'
import { runOutline } from './modules/body-outline'
import type { AnalysisResult } from './types'
import type { Section, ViewCalibration } from './hull'
import type { HullRequest } from './hull.worker'

type View = { file: File } & Record<keyof ViewCalibration, number | string>
type Success = { ok: true; ms: number; mesh: { points: number[][]; faces: number[][] }; sections: Record<string, Section | null> }
const open = ref(false)
const consent = ref(false)
const height = ref<number | string>('')
const views = ref<View[]>([])
const levels = reactive<Record<SizeKey, number | string>>({ bust: '', under: '', waist: '', hip: '' })
const tape = reactive<Record<SizeKey, number | string>>({ bust: '', under: '', waist: '', hip: '' })
const tapeCup = computed(() => consent.value && jpCup(Number(tape.bust), Number(tape.under)))
function comparison(section: Section, key: SizeKey) {
  const reference = Number(tape[key])
  if (!(reference > 0 && reference <= 300)) return ''
  const signed = section.perimeter - reference
  return `對皮尺值差 ${signed.toFixed(1)} cm` +
    (Math.abs(signed) > Math.max(4, reference * 0.1) ? '，超過研究容許差' : '，單次比較')
}
const allowed = computed(() => consent.value && measurementAllowed({
  origin: 'own_upload', calibration: { consent: true, adultConfirmed: true, heightCm: Number(height.value) },
}))
const status = ref('')
const busy = ref(false)
const result = shallowRef<Success>()
const fallback = shallowRef<AnalysisResult>()
const link = ref('')
let job: AbortController | undefined
function cancel(message = '') {
  job?.abort()
  job = undefined
  if (link.value) URL.revokeObjectURL(link.value)
  link.value = ''
  busy.value = false
  result.value = undefined
  fallback.value = undefined
  status.value = message
}
function onToggle(event: Event) {
  open.value = (event.currentTarget as HTMLDetailsElement).open
  if (!open.value) cancel()
}
function pick(event: Event) {
  views.value = Array.from((event.target as HTMLInputElement).files || []).slice(0, 6).map((file) => ({
    file, angle: '', center: '', floor: '', pixelsPerCm: '',
  }))
}
watch([views, levels, height, consent], () => cancel(), { deep: true })
onBeforeUnmount(() => cancel())

async function run() {
  if (!allowed.value || !views.value.length) return
  cancel()
  const current = new AbortController()
  job = current
  busy.value = true
  status.value = '正在建立多視角外殼…'
  try {
    const data: HullRequest = {
      height: Number(height.value), base: new URL(import.meta.env.BASE_URL, document.baseURI).href,
      views: views.value.map(({ file, angle, center, floor, pixelsPerCm }) => ({
        file, calibration: { angle: angle === '' ? NaN : Number(angle), center: Number(center), floor: Number(floor), pixelsPerCm: Number(pixelsPerCm) },
      })),
      levels: Object.fromEntries(Object.entries(levels).map(([key, n]) => [key, Number(n)])),
    }
    const worker = new Worker(new URL('./hull.worker.ts', import.meta.url), { type: 'module' })
    try {
      const response = await new Promise<Success | { ok: false; error: string }>((resolve, reject) => {
        const stop = () => finish(() => reject(current.signal.reason))
        const timeout = setTimeout(() => finish(() => reject(new Error('立體分析逾時'))), 25_000)
        const finish = (done: () => void) => { clearTimeout(timeout); current.signal.removeEventListener('abort', stop); done() }
        current.signal.addEventListener('abort', stop, { once: true })
        worker.onmessage = (event) => finish(() => resolve(event.data))
        worker.onerror = worker.onmessageerror = () => finish(() => reject(new Error('無法啟動立體分析')))
        try { worker.postMessage(data) } catch (error) { finish(() => reject(error)) }
      })
      if (!response.ok) throw new Error(response.error)
      if (current.signal.aborted) return
      result.value = response
      const obj = ['# World Photobook torso visual hull; coordinates in cm',
        ...response.mesh.points.map((point) => 'v ' + point.map((n) => n.toFixed(4)).join(' ')),
        ...response.mesh.faces.map((face) => 'f ' + face.join(' '))].join('\n')
      link.value = URL.createObjectURL(new Blob([obj], { type: 'text/plain' }))
      status.value = '校準外殼分析完成'
    } finally { worker.terminate() }
  } catch (error) {
    if (current.signal.aborted) return
    status.value = (error instanceof Error ? error.message : '立體分析失敗') + '，改為 A 模式。'
    const file = views.value[0]?.file
    if (!file || file.size > 20 * 1024 * 1024) return
    let full: ImageBitmap | undefined
    let bitmap: ImageBitmap | undefined
    try {
      full = await createImageBitmap(file)
      if (full.width * full.height > 40_000_000 || current.signal.aborted) return
      const scale = Math.min(1, 512 / Math.max(full.width, full.height))
      bitmap = await createImageBitmap(full, { resizeWidth: Math.max(1, Math.round(full.width * scale)), resizeHeight: Math.max(1, Math.round(full.height * scale)) })
      const outline = await runOutline(bitmap, current.signal)
      if (!current.signal.aborted && outline.ok && outline.outline) {
        fallback.value = outline
        link.value = URL.createObjectURL(outline.outline)
      }
    } catch { /* 保留立體分析失敗原因 */ }
    finally { full?.close(); bitmap?.close() }
  } finally {
    if (job === current) { busy.value = false; job = undefined }
  }
}
</script>

<style scoped>
summary, .gold { color: #e9c46a; cursor: pointer; }
.hull-form, .hull-card { display: grid; gap: 4px; margin: 6px 0; }
.hull-card { padding: 6px; border: 1px solid #55452a; }
.hull-card label, .hull-form > label { display: grid; gap: 2px; }
.fallback { display: block; height: 100px; max-width: 100%; }
</style>
