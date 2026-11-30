<template>
  <button v-if="!open" class="pp-tab ui" aria-expanded="false" @pointerdown.stop @click.stop="toggle(true)">
    人物資訊
  </button>
  <aside v-else class="pp" aria-label="人物資訊" @pointerdown.stop @pointermove.stop @pointerup.stop @wheel.stop @touchmove.stop>
    <header class="pp-head">
      <div class="pp-title">
        <!-- 有姓名時顯示姓名；沒有時顯示依來源國家與攝影風格自動產生的展示名稱 -->
        <h2 class="serif gold">{{ F('name').src !== 'none' ? F('name').value : F('display').value }}</h2>
        <span class="muted tiny" role="status">{{ F('name').src !== 'none' ? F('display').value + ' · ' : '' }}圖片理解 · {{ status }}</span>
      </div>
      <button class="chip" @click="editing = !editing">{{ editing ? '完成' : '編輯' }}</button>
      <button class="chip" aria-expanded="true" @click="toggle(false)">收合</button>
    </header>
    <div class="pp-body">
      <template v-if="!editing">
        <div v-for="(group, i) in groups" :key="i" class="pp-grid" :class="{ four: group.length === 4 }">
          <div v-for="item in group" :key="item.key">
            <span class="lab">{{ item.label }}</span>
            <span class="value">{{ show(item.key) }}</span>
          </div>
        </div>
        <p v-if="persona.minor" class="muted tiny">疑似未成年，身形資訊已隱藏。</p>

        <!-- 圖片內容理解（Qwen3.5-0.8B）：設定頁選擇模型後才出現；翻頁會立即中止 -->
        <div v-if="capState.model" class="pp-cap">
          <div class="pp-detail">
            <span class="lab">圖片描述（本機 AI）</span>
            <button v-if="!caption && !capBusy" class="chip" @click="runCaption">描述這張照片</button>
            <button v-if="capBusy" class="chip" @click="stopCaption">停止</button>
          </div>
          <div v-if="caption" class="cap-text">{{ caption.text }}</div>
          <div class="muted tiny">{{ capMsg || (caption ? `Qwen3.5-0.8B・${(caption.ms / 1000).toFixed(1)} 秒・只描述畫面內容，不判斷身分與年齡` : '') }}</div>
        </div>

        <details class="pp-more">
          <summary>視覺分析細節</summary>
          <div v-for="item in visualRows" :key="item.key" class="pp-detail">
            <span class="lab">{{ item.label }}</span><span>{{ show(item.key) }}</span>
          </div>
          <p v-if="error" class="muted tiny">{{ error }}</p>
          <p class="muted tiny">MediaPipe 姿勢＋MobileNetV2 服裝／場景＋畫質計算，在你的裝置上運算，不消耗搜尋 API 額度。<template v-if="vision?.ms">本張 {{ (vision.ms / 1000).toFixed(1) }} 秒。</template></p>
          <button class="chip" :disabled="busy" @click="reanalyze">重新分析</button>
        </details>
        <details class="pp-more">
          <summary>資料來源與完整欄位</summary>
          <div class="pp-detail"><span class="lab">公開人物資料</span><span>{{ persona.publicStatus }}</span></div>
          <div class="pp-detail"><span class="lab">尺寸資料</span><span>{{ persona.sizeStatus }}</span></div>
          <div v-for="item in sourceRows" :key="item.key" class="pp-detail">
            <span class="lab">{{ item.label }}</span><span class="src-val">{{ show(item.key) }}<em>{{ sourceLabel(item.key) }}</em></span>
          </div>
          <a v-if="origin" :href="origin" target="_blank" rel="noopener noreferrer" class="gold">開啟原始來源 ↗</a>
        </details>
        <details v-if="!persona.minor" :key="photoSession" class="pp-more" @toggle="updateTool">
          <summary>進階尺寸工具（本人同意）</summary>
          <BodySizePanel v-if="toolOpen" />
        </details>
      </template>

      <!-- 手動編輯：所有欄位都可輸入、儲存、清除；只存在這支裝置 -->
      <form v-else class="pp-form" @submit.prevent="save" @keydown.stop>
        <label v-for="r in EDIT" :key="r.k" class="pp-in">
          <span class="lab">{{ r.label }}</span>
          <select v-if="r.k === 'cup'" v-model="form.cup" class="input small">
            <option value="">（不填）</option><option v-for="c in [...JP_CUPS, 'K 以上']" :key="c" :value="c">{{ c }}</option>
          </select>
          <input v-else v-model="form[r.k]" class="input small" :inputmode="r.num ? 'decimal' : undefined" :placeholder="r.ph || (F(r.k).src !== 'none' ? F(r.k).value : '')" />
          <button v-if="form[r.k]" type="button" class="x" :aria-label="'清除' + r.label" @click="form[r.k] = ''">✕</button>
        </label>
        <div v-if="calcCup" class="muted tiny gold">依胸圍與下胸圍換算日規罩杯：{{ calcCup }}</div>
        <label class="check tiny"><input v-model="form.consent" type="checkbox" />身形數字是本人同意提供的皮尺實測資料（未勾選時身形欄位不顯示）</label>
        <div class="pp-detail">
          <button class="btn small primary">儲存</button>
          <button type="button" class="btn small" @click="clearAll">清除我輸入的全部資料</button>
        </div>
      </form>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue'
import BodySizePanel from '../image-analysis/BodySizePanel.vue'
import { browsePersona, sizeKeys } from '../image-analysis/browse-persona'
import { sourceUrl } from '../image-analysis/sizes'
import { getUser, getVision, forgetVision, jpCup, JP_CUPS, setUser, USER_KEYS, type Field, type UserData, type Vision } from '../persona'
import { analyze } from '../vision'
import { capState, capProgress, describe, getCaption } from '../caption'

const props = defineProps<{ photo: any; src: string; loaded: boolean }>()
const groups = [
  [{ key: 'age', label: '年齡' }, { key: 'height', label: '身高' }],
  [{ key: 'bust', label: '胸圍' }, { key: 'waist', label: '腰圍' }, { key: 'hip', label: '臀圍' }, { key: 'cup', label: '日規罩杯' }],
  [{ key: 'clothing', label: '服裝類型' }, { key: 'style', label: '攝影風格' }],
]
const visualRows = [{ key: 'pose', label: '人物姿勢' }, { key: 'angle', label: '攝影角度' }, { key: 'composition', label: '照片構圖' }, { key: 'quality', label: '照片畫質' }]
const sourceRows = [
  { key: 'name', label: '人物姓名' }, { key: 'display', label: '展示名稱' }, { key: 'nationality', label: '國籍' }, { key: 'country', label: '作品來源國家' },
  ...groups.flat(), { key: 'quality', label: '照片畫質' }, { key: 'source', label: '原始來源網址' },
]
const EDIT: { k: typeof USER_KEYS[number]; label: string; num?: boolean; ph?: string }[] = [
  { k: 'name', label: '人物姓名' }, { k: 'display', label: '展示名稱' }, { k: 'nationality', label: '國籍' }, { k: 'country', label: '作品來源國家' },
  { k: 'age', label: '年齡（歲）', num: true }, { k: 'height', label: '身高 cm', num: true }, { k: 'bust', label: '胸圍 cm', num: true }, { k: 'under', label: '下胸圍 cm', num: true, ph: '用來換算罩杯' },
  { k: 'waist', label: '腰圍 cm', num: true }, { k: 'hip', label: '臀圍 cm', num: true }, { k: 'cup', label: '日規罩杯' }, { k: 'clothing', label: '服裝類型' },
  { k: 'style', label: '攝影風格' }, { k: 'quality', label: '照片畫質' }, { k: 'source', label: '原始來源網址', ph: 'https://…' },
]

const open = ref((() => { try { return localStorage.getItem('wp-persona-open') === '1' } catch { return false } })())
const toolOpen = ref(false)
const photoSession = ref(0)
const editing = ref(false)
const rev = ref(0)
const busy = ref(false)
const failure = ref('')
const vision = shallowRef<Vision | null>(null)
const persona = computed(() => { void rev.value; return browsePersona(props.photo, vision.value) })
const F = (k: string): Field => persona.value.fields[k] || { value: '—', src: 'none' }
const origin = computed(() => sourceUrl(props.photo?.page_url || ''))

function toggle(next: boolean) {
  open.value = next
  toolOpen.value = false
  try { localStorage.setItem('wp-persona-open', next ? '1' : '0') } catch { /* 略過 */ }
}
function updateTool(event: Event) { toolOpen.value = (event.currentTarget as HTMLDetailsElement).open }
const show = (key: string) => F(key).src === 'none' ? '—' : F(key).value
function sourceLabel(key: string) {
  const field = F(key)
  switch (field.src) {
    case 'official': return '官方公開資料'
    case 'page': return '原始網頁資料'
    case 'user': return key === 'cup' ? '本人實測換算' : sizeKeys.some((size) => size === key) ? '本人實測' : '使用者提供'
    case 'ai': return '本機 AI 視覺估算'
    default: return '未確認'
  }
}
const error = computed(() => failure.value || (vision.value && !vision.value.ok ? vision.value.error : '') || ((vision.value as any)?.clsError ? '服裝或場景分類暫不可用' : ''))
const status = computed(() => {
  if (busy.value) return '正在分析'
  if (failure.value) return '分析失敗'
  const v = vision.value
  if (!v) return '等待分析'
  if (!v.ok && v.quality.level === '無法判斷') return '無法分析'
  if (!v.ok || (v as any).clsError) return '部分資料無法取得'
  return '分析完成'
})

// ── 自動分析：照片載入完成 0.24 秒後開始；翻頁立即中止前一張（結束背景執行緒）；結果存在這支裝置，同一張不重算 ──
let job: AbortController | null = null
function startAnalysis(delay = 240) {
  job?.abort(); job = null
  busy.value = false; failure.value = ''
  vision.value = getVision(props.photo)
  if (vision.value || !props.src || !props.loaded) return
  const ctl = new AbortController(); job = ctl
  const timer = window.setTimeout(async () => {
    if (ctl.signal.aborted) return
    busy.value = true
    const v = await analyze(props.photo, props.src, ctl.signal)
    if (ctl.signal.aborted) return
    busy.value = false
    vision.value = v
  }, delay)
  ctl.signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
}
function reanalyze() { forgetVision(props.photo); startAnalysis(0) }

// ── 圖片描述（Qwen3.5-0.8B）──
const caption = ref<{ text: string; ms: number } | null>(null)
const capBusy = ref(false)
const capMsg = ref('')
let capCtl: AbortController | null = null
let capTimer = 0
function stopCaption() { capCtl?.abort(); capCtl = null; capBusy.value = false; capMsg.value = '' }
async function runCaption() {
  if (!capState.model || capBusy.value || !props.src) return
  stopCaption()
  const ctl = new AbortController(); capCtl = ctl
  capBusy.value = true
  capMsg.value = capState.status === 'ready' ? '本機 AI 描述中…' : '載入 Qwen3.5-0.8B（第一次需下載約 650～720 MB）…'
  const tick = window.setInterval(() => { if (capState.status === 'loading') capMsg.value = `下載／載入模型 ${capProgress()}%…`; else if (capBusy.value) capMsg.value = '本機 AI 描述中…' }, 700)
  try { const v = await describe(props.photo, props.src, ctl.signal); if (capCtl === ctl) { caption.value = v; capMsg.value = '' } }
  catch (e: any) { if (capCtl === ctl && !ctl.signal.aborted) capMsg.value = e.message }
  finally { clearInterval(tick); if (capCtl === ctl) { capBusy.value = false; capCtl = null } }
}

watch(() => props.photo, () => { photoSession.value++; toolOpen.value = false; editing.value = false }, { flush: 'sync' })
watch(() => [props.photo, props.src, props.loaded] as const, () => {
  startAnalysis()
  stopCaption(); clearTimeout(capTimer)
  caption.value = capState.model ? getCaption(props.photo) : null
  // 自動描述：面板展開、照片停留 1.5 秒後才開始（快速翻頁不會排隊）
  if (capState.model && capState.auto && !caption.value && props.loaded && open.value) capTimer = window.setTimeout(runCaption, 1500)
}, { immediate: true })
onBeforeUnmount(() => { job?.abort(); stopCaption(); clearTimeout(capTimer) })

// ── 編輯 ──
const form = reactive<UserData & Record<string, any>>({})
watch(editing, (on) => {
  if (!on) return
  const u = getUser(props.photo, persona.value.names[0])?.data || {}
  for (const k of USER_KEYS) form[k] = u[k] || ''
  form.consent = !!u.consent
})
const calcCup = computed(() => jpCup(Number(form.bust) || 0, Number(form.under) || 0))
function save() { setUser(props.photo, { ...form }); rev.value++; editing.value = false }
function clearAll() {
  if (!confirm('清除你為這張照片輸入的全部資料？')) return
  setUser(props.photo, null); rev.value++; editing.value = false
}
</script>

<style scoped>
.pp-tab { position: absolute; left: 12px; bottom: 96px; z-index: 6; padding: 6px 12px; border-radius: 999px; background: #100e0be8; border: 1px solid #b19147; color: #e9c46a; }
.pp { position: absolute; z-index: 7; inset: auto 0 0; max-height: 45vh; max-height: 45dvh; display: flex; flex-direction: column; background: rgba(12, 11, 9, .96); border-top: 1px solid #8f753c; border-radius: 16px 16px 0 0; color: #eee; touch-action: pan-y; font-size: 13px; }
.pp-head { display: flex; align-items: center; gap: 8px; padding: 9px 14px 7px; border-bottom: 1px solid #4c3f26; }
.pp-title { min-width: 0; flex: 1; }
.pp-title h2 { font-size: 18px; margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pp-title .tiny { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pp-body { min-height: 0; overflow-y: auto; padding: 0 14px max(8px, env(safe-area-inset-bottom)); overscroll-behavior: contain; }
.pp-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; padding: 6px 0; border-bottom: 1px solid #332a1c; }
.pp-grid.four { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.pp-grid span { display: block; overflow-wrap: anywhere; }
.lab { color: #c9b17b; font-size: 11px; }
.value { font-variant-numeric: tabular-nums; }
.pp-cap { padding: 6px 0; border-bottom: 1px solid #332a1c; }
.cap-text { margin: 4px 0 2px; line-height: 1.6; white-space: pre-wrap; }
.pp-more { border-bottom: 1px solid #332a1c; }
.pp-more > summary { padding: 6px 0; cursor: pointer; color: #e9c46a; }
.pp-detail { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 3px 0; }
.src-val { text-align: right; overflow-wrap: anywhere; }
.src-val em { display: block; font-style: normal; font-size: 11px; color: #8d8d8d; }
.pp-form { display: grid; gap: 6px; padding: 8px 0; }
.pp-in { display: grid; grid-template-columns: 88px 1fr 24px; align-items: center; gap: 6px; }
.pp-in .input { width: 100%; min-width: 0; }
.x { background: none; border: 0; color: #999; }
.gold { color: #e9c46a; }
@media (min-width: 900px) and (hover: hover) {
  .pp { inset: 64px 0 auto auto; width: 340px; max-height: calc(100dvh - 84px); border-left: 1px solid #8f753c; border-radius: 0 0 0 12px; }
  .pp-tab { left: auto; right: 16px; }
}
</style>
