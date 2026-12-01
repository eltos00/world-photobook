<template>
  <section class="body-size" @keydown.stop>
    <h3 class="serif">本機輪廓與尺寸評估</h3>
    <details @toggle="stopWhenClosed">
      <summary>照片輪廓與二維比例</summary>
      <p class="muted">請上傳本人的單人正面照，雙手與軀幹分開。分析使用你選擇的檔案，照片和結果只保留在本次面板。</p>
      <label>本人照片 <input type="file" accept="image/jpeg,image/png,image/webp" @change="pickPhoto" /></label>
      <label>實測身高（cm） <input v-model.number="height" class="input small" type="number" min="1" max="300" step="0.1" /></label>
      <label class="check"><input v-model="photoConsent" type="checkbox" />我在這張照片中已成年，並同意使用照片及實測身高在本機分析。</label>
      <div class="actions">
        <button type="button" class="btn small" :disabled="running || !photo || !calibration" @click="analyzePhoto">分析照片</button>
        <button v-if="running" type="button" class="btn small" @click="cancel()">取消分析</button>
      </div>
      <p v-if="photoStatus" role="status" class="muted">{{ photoStatus }}</p>
      <template v-if="result">
        <p>來源為本機 MediaPipe Pose Landmarker Lite 與 Selfie Segmenter。身高用於校準同意檢查，畫面只顯示二維寬度比。</p>
        <img v-if="outlineUrl" :src="outlineUrl" alt="上傳照片中可見的人物輪廓" class="outline" />
        <dl>
          <template v-for="(label, key) in ratioLabels" :key="key">
            <dt>{{ label }}</dt>
            <dd v-if="result.fields[key]?.value != null">{{ result.fields[key].value }}%（閾值範圍 {{ result.fields[key].range?.join('～') }}%）</dd>
            <dd v-else>未知（姿勢或遮罩訊號不足）</dd>
          </template>
        </dl>
        <p class="muted">可信度有限。範圍反映遮罩閾值變動，衣料、遮擋和透視也會影響寬度。</p>
      </template>
    </details>

    <details>
      <summary>圍度管理與尺寸換算</summary>
      <p class="muted">本次面板的獨立尺寸紀錄。離開照片或收合人物資訊面板會清除。</p>
      <form @submit.prevent>
        <label>資料類型
          <select v-model="kind" class="input small">
            <option value="tape">本人皮尺實測</option>
            <option value="public">經授權的公開量測資料</option>
            <option value="calibrated">有量測依據的校準估算</option>
          </select>
        </label>
        <p v-if="kind === 'public'" class="muted">公開來源 · {{ origin || '這張照片未附原始網頁' }}</p>
        <template v-if="kind === 'calibrated'">
          <label>校準方法與來源 <input v-model.trim="reference" class="input small" maxlength="200" required /></label>
          <label>各圍度誤差 ± cm <input v-model.number="tolerance" class="input small" type="number" min="0.01" max="50" step="0.01" required /></label>
        </template>
        <label v-for="(label, key) in sizeLabels" :key="key">{{ label }}（cm）
          <input v-model.number="measurements[key]" class="input small" type="number" min="1" max="300" step="0.01" placeholder="未知" />
        </label>
        <label class="check"><input v-model="sizeConsent" type="checkbox" required />確認人物已成年，且本人同意在此使用這些圍度資料。</label>
        <label v-if="kind === 'public'" class="check"><input v-model="publicPermission" type="checkbox" required />確認來源允許重用，且資料明示為實際量測。</label>
        <div class="actions">
          <button type="button" class="btn small" @click="clearMeasurements">清除圍度紀錄</button>
        </div>
        <p v-if="measurementError" role="alert">{{ measurementError }}</p>
      </form>
      <details>
        <summary>指定日本品牌尺寸表</summary>
        <form @submit.prevent="saveChart">
          <label>品牌尺寸表 JSON <textarea v-model="chartText" class="input small" rows="4" maxlength="100000" required /></label>
          <p class="muted">填入 brand、source、bra、clothing。各列填 size，內衣填 under、difference，服裝填 bust、waist、hip。各區間用 [下限, 上限]（cm），缺少的品類填 []。</p>
          <label class="check"><input v-model="chartPermission" type="checkbox" required />確認資料來自指定日本品牌，並允許在此使用。</label>
          <div class="actions">
            <button type="submit" class="btn small">套用尺寸表</button>
            <button type="button" class="btn small" @click="clearChart">清除尺寸表</button>
          </div>
          <p v-if="chartError" role="alert">{{ chartError }}</p>
        </form>
        <p v-if="chart">已套用 <a :href="chart.source" target="_blank" rel="noopener noreferrer">{{ chart.brand }}</a> 的尺寸表。</p>
      </details>
      <div v-if="saved && sizeResult" aria-live="polite">
        <p>來源為{{ kindLabels[saved.kind] }}。<a v-if="saved.kind === 'public'" :href="saved.reference" target="_blank" rel="noopener noreferrer">查看來源</a><template v-else-if="saved.kind === 'calibrated'">方法與來源為{{ saved.reference }}。</template></p>
        <p class="muted">{{ saved.kind === 'calibrated' ? '可信度取決於提供的校準方法與誤差。' : '可信度取決於來源的量測準確度；尺碼為試穿參考。' }}</p>
        <dl>
          <template v-for="(label, key) in sizeLabels" :key="key">
            <dt>{{ label }}</dt><dd>{{ showMeasurement(saved.values[key]) }}</dd>
          </template>
          <dt><a href="https://www.wacoal.jp/advice/contents/post-15.html" target="_blank" rel="noopener noreferrer">日規罩杯參考</a></dt><dd>{{ sizeResult.cup || '未知' }}</dd>
          <dt>品牌罩杯與底圍</dt><dd>{{ sizeResult.bra.join('、') || '未知' }}</dd>
          <dt>品牌服裝尺寸</dt><dd>{{ sizeResult.clothing.join('、') || '未知' }}</dd>
        </dl>
        <p v-if="chart">尺寸表來源為 <a :href="chart.source" target="_blank" rel="noopener noreferrer">{{ chart.brand }}</a>。</p>
        <p v-else class="muted">套用品牌尺寸表後可查對該品牌尺碼。</p>
      </div>
    </details>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue'
import { measurementAllowed, runAll, type AnalysisResult, type Calibration } from './index'
import { bodyModuleId } from './modules/body-outline'
import { ratioLabels } from './modules/body-geometry'
import { evaluateSizes, parseChart, sizeLabels, sourceUrl, type BrandChart, type Measurements, type Range, type SizeKey } from './sizes'

const props = defineProps<{
  origin?: string
  confirmedMeasurements?: Partial<Record<SizeKey, string>>
}>()
const photo = shallowRef<File>()
const height = ref<number | string>('')
const photoConsent = ref(false)
const calibration = computed<Calibration | undefined>(() => {
  const cm = Number(height.value)
  if (photoConsent.value && Number.isFinite(cm) && cm >= 1 && cm <= 300) return { consent: true, adultConfirmed: true, heightCm: cm }
})
const running = ref(false)
const photoStatus = ref('')
const result = shallowRef<AnalysisResult>()
const outlineUrl = ref('')
let controller: AbortController | undefined

function clearResult() {
  if (outlineUrl.value) URL.revokeObjectURL(outlineUrl.value)
  outlineUrl.value = ''
  result.value = undefined
}
function cancel(message = '已取消分析') {
  controller?.abort()
  controller = undefined
  running.value = false
  photoStatus.value = message
  clearResult()
}
function stopWhenClosed(event: Event) {
  if (!(event.currentTarget as HTMLDetailsElement).open && running.value) cancel()
}
function pickPhoto(event: Event) {
  const input = event.target as HTMLInputElement
  const selected = input.files?.[0]
  photo.value = undefined
  if (!selected) return
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(selected.type) || selected.size > 20 * 1024 * 1024) {
    input.value = ''
    photoStatus.value = '請選擇 20 MB 以下的 JPEG、PNG 或 WebP 照片'
    return
  }
  photo.value = selected
}
watch([photo, height, photoConsent], () => cancel(''), { flush: 'sync' })
onBeforeUnmount(() => cancel(''))

async function analyzePhoto() {
  const upload = photo.value
  const context = { origin: 'own_upload' as const, calibration: calibration.value }
  if (!upload || running.value || !measurementAllowed(context)) return
  clearResult()
  const job = new AbortController()
  controller = job
  running.value = true
  photoStatus.value = '正在準備照片與載入本機模型…'
  let original: ImageBitmap | undefined
  let bitmap: ImageBitmap | undefined
  try {
    original = await createImageBitmap(upload)
    if (job.signal.aborted) return
    const { width, height } = original
    if (width * height > 40_000_000) throw new Error('照片解析度過高，請選擇 4,000 萬像素以下的照片')
    const scale = Math.min(1, 512 / Math.max(width, height))
    bitmap = await createImageBitmap(original, {
      resizeWidth: Math.max(1, Math.round(width * scale)),
      resizeHeight: Math.max(1, Math.round(height * scale)),
      resizeQuality: 'high',
    })
    original.close()
    original = undefined
    await runAll({ ...context, bitmap, photoKey: '', srcWidth: width, srcHeight: height }, job.signal, (value) => {
      if (value.module !== bodyModuleId || job.signal.aborted) return
      if (!value.ok || !value.outline) {
        photoStatus.value = value.error || '無法完成照片分析'
        return
      }
      outlineUrl.value = URL.createObjectURL(value.outline)
      result.value = value
      photoStatus.value = `分析完成（${(value.ms / 1000).toFixed(2)} 秒，含模型載入）`
    })
  } catch (error) {
    if (!job.signal.aborted) photoStatus.value = error instanceof Error && error.message.startsWith('照片解析度')
      ? error.message : '無法讀取或分析照片，請確認檔案格式並重試'
  } finally {
    original?.close()
    bitmap?.close()
    if (controller === job) { controller = undefined; running.value = false }
  }
}

const kindLabels = { tape: '本人皮尺實測', public: '經授權的公開量測資料', calibrated: '有量測依據的校準估算' }
type Kind = keyof typeof kindLabels
const kind = ref<Kind>('tape')
const reference = ref('')
const tolerance = ref<number | string>('')
const measurements = reactive<Record<SizeKey, number | string>>({ bust: '', under: '', waist: '', hip: '', ...props.confirmedMeasurements })
const sizeConsent = ref(!!props.confirmedMeasurements)
const publicPermission = ref(false)
const saved = shallowRef<{ kind: Kind; reference: string; values: Measurements }>()
const measurementError = ref('')
const chartText = ref('')
const chartPermission = ref(false)
const chart = shallowRef<BrandChart | null>(null)
const chartError = ref('')
const sizeResult = computed(() => sizeConsent.value && saved.value ? evaluateSizes(saved.value.values, chart.value) : null)

watch([kind, reference, tolerance, measurements, sizeConsent, publicPermission, () => props.origin], recalculate, { immediate: true })
watch([kind, () => props.origin], () => { publicPermission.value = false }, { flush: 'sync' })
watch(chartText, () => { chartPermission.value = false; chartError.value = '' }, { flush: 'sync' })
watch(chartPermission, (allowed) => { if (!allowed) chart.value = null }, { flush: 'sync' })

function recalculate() {
  saved.value = undefined
  measurementError.value = ''
  if (!sizeConsent.value || Object.values(measurements).every((value) => value === '')) return
  const source = kind.value === 'public' ? sourceUrl(props.origin || '') : reference.value
  const error = kind.value === 'calibrated' ? Number(tolerance.value) : 0
  if ((kind.value === 'public' && (!publicPermission.value || !source)) ||
      (kind.value === 'calibrated' && (!source || !(error > 0 && error <= 50)))) {
    measurementError.value = '請確認來源授權或填寫校準方法與誤差'
    return
  }
  const values: Measurements = {}
  for (const key of Object.keys(sizeLabels) as SizeKey[]) {
    const entry = measurements[key]
    if (entry === '') continue
    const value = Number(entry)
    if (!Number.isFinite(value) || value - error < 1 || value + error > 300) {
      measurementError.value = `${sizeLabels[key]}連同誤差須介於 1 至 300 cm`
      return
    }
    values[key] = [value - error, value + error]
  }
  if (!Object.keys(values).length) { measurementError.value = '請至少輸入一項圍度'; return }
  measurementError.value = ''
  saved.value = { kind: kind.value, reference: source, values }
}
function clearMeasurements() {
  for (const key of Object.keys(sizeLabels) as SizeKey[]) measurements[key] = ''
  sizeConsent.value = false
  publicPermission.value = false
  reference.value = ''
  tolerance.value = ''
  saved.value = undefined
}
function saveChart() {
  chartError.value = ''
  if (!chartPermission.value) return
  try { chart.value = parseChart(chartText.value) }
  catch { chartError.value = '無法讀取尺寸表，請檢查 JSON、來源網址和尺碼區間。' }
}
function clearChart() {
  chart.value = null
  chartText.value = ''
  chartPermission.value = false
  chartError.value = ''
}
function showMeasurement(range?: Range) {
  if (!range) return '未知'
  if (range[0] === range[1]) return `${range[0]} cm`
  return `${range.map((n) => n.toFixed(2)).join('～')} cm（校準估算）`
}
</script>

<style scoped>
.body-size { margin-top: 14px; border-top: 1px solid #50432b; font-size: 13px; }
h3, summary, a { color: #e9c46a; }
h3 { margin: 12px 0 6px; font-size: 16px; }
summary { cursor: pointer; padding: 6px 0; }
p { margin: 6px 0; overflow-wrap: anywhere; }
form { display: grid; gap: 6px; }
label { display: grid; gap: 3px; margin: 4px 0; }
label.check { display: flex; align-items: start; gap: 6px; }
input, select, textarea { min-width: 0; max-width: 100%; }
.actions { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0; }
.outline { display: block; max-height: 200px; max-width: 100%; margin: 8px auto; background: #101012; }
dl { display: grid; grid-template-columns: auto 1fr; gap: 4px 8px; }
dt { color: #b9a46a; }
dd { margin: 0; }
</style>
