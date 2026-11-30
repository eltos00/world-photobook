<template>
  <!-- 收合時只有一個小按鈕；展開時手機是底部抽屜、電腦是右側面板。面板內的觸控不會傳到檢視器（不影響縮放、拖曳、翻頁） -->
  <button v-if="!open" class="pp-tab ui" :class="{ busy }" @pointerdown.stop @click.stop="toggle(true)">
    <span class="dot" :class="busy ? 'run' : vision?.ok ? 'ok' : ''" />人物資訊<span class="muted tiny">{{ persona.fields.display.value }}</span>
  </button>
  <aside v-else class="pp" @pointerdown.stop @pointermove.stop @pointerup.stop @wheel.stop @touchmove.stop>
    <div class="pp-head">
      <b class="serif gold">人物資訊</b>
      <span class="muted tiny">{{ status }}</span>
      <span class="spacer" />
      <button class="chip" @click="editing = !editing">{{ editing ? '完成' : '編輯' }}</button>
      <button class="chip" aria-label="收合" @click="toggle(false)">收合</button>
    </div>
    <div v-if="persona.minor" class="pp-warn">網頁文字顯示可能是未成年人物，已隱藏所有身形資訊。</div>
    <div class="pp-body">
      <template v-if="!editing">
        <div v-for="r in ROWS" :key="r.k" class="pp-row">
          <span class="lab">{{ r.label }}</span>
          <span class="val" :class="{ unk: F(r.k).src === 'none' }">
            <a v-if="r.k === 'source' && F(r.k).src !== 'none'" :href="F(r.k).value" target="_blank" rel="noopener noreferrer" class="gold link">{{ F(r.k).note || F(r.k).value }}</a>
            <template v-else>{{ F(r.k).value }}</template>
          </span>
          <span class="src" :class="F(r.k).src">{{ SRC_LABEL[F(r.k).src] }}</span>
          <span v-if="F(r.k).note && r.k !== 'source'" class="note">{{ F(r.k).note }}</span>
        </div>
        <!-- 圖片內容理解（Qwen3.5-0.8B）：設定頁選擇模型後才出現；翻頁會立即中止 -->
        <div v-if="capState.model" class="pp-cap">
          <div class="row" style="gap:8px;align-items:center">
            <span class="lab">圖片描述</span><span class="src ai">本機 AI 視覺估算</span><span class="spacer" />
            <button v-if="!caption && !capBusy" class="chip" @click="runCaption">描述這張照片</button>
            <button v-if="capBusy" class="chip" @click="stopCaption">停止</button>
          </div>
          <div v-if="caption" class="cap-text">{{ caption.text }}</div>
          <div class="note">{{ capMsg || (caption ? `Qwen3.5-0.8B・${(caption.ms / 1000).toFixed(1)} 秒・只描述畫面內容，不判斷身分與年齡` : '') }}</div>
        </div>
        <details class="pp-more">
          <summary class="muted tiny">本機 AI 視覺分析細節</summary>
          <div v-for="r in AI_ROWS" :key="r.k" class="pp-row">
            <span class="lab">{{ r.label }}</span><span class="val" :class="{ unk: F(r.k).src === 'none' }">{{ F(r.k).value }}</span>
            <span class="src" :class="F(r.k).src">{{ SRC_LABEL[F(r.k).src] }}</span>
            <span v-if="F(r.k).note" class="note">{{ F(r.k).note }}</span>
          </div>
          <div v-if="vision?.clothing?.length || vision?.scene?.length" class="note">
            候選：{{ [...(vision?.clothing || []), ...(vision?.scene || [])].map((x) => `${x.label} ${Math.round(x.p * 100)}%`).join('、') }}
          </div>
          <div class="note">模型：MediaPipe Pose Landmarker lite（姿勢）＋ MobileNetV2（服裝、場景）；在你的裝置上運算，不消耗任何搜尋 API 額度。<template v-if="vision?.ms"> 本張耗時 {{ (vision.ms / 1000).toFixed(1) }} 秒。</template></div>
          <button class="chip" :disabled="busy" @click="run(true)">重新分析</button>
        </details>
        <BodySizePanel v-if="!persona.minor" :key="photoSession" />
        <!-- 擴充分析模組（web/src/image-analysis）預留區：有登錄模組時才顯示 -->
        <details v-if="visibleIaMods.length" class="pp-more">
          <summary class="muted tiny">擴充分析模組（{{ visibleIaMods.length }}）</summary>
          <div v-for="m in visibleIaMods" :key="m.id" class="note">
            <b>{{ m.label }}</b> v{{ m.version }}：<template v-if="iaRes[m.id]">{{ iaRes[m.id].ok ? `完成（${(iaRes[m.id].ms / 1000).toFixed(1)} 秒）` : iaRes[m.id].error }}</template><template v-else>尚無結果</template>
          </div>
        </details>
      </template>
      <form v-else class="pp-form" @submit.prevent="save">
        <label v-for="r in EDIT" :key="r.k" class="pp-in">
          <span class="lab">{{ r.label }}</span>
          <select v-if="r.k === 'cup'" v-model="form.cup" class="input small">
            <option value="">（不填）</option><option v-for="c in [...JP_CUPS, 'K 以上']" :key="c" :value="c">{{ c }}</option>
          </select>
          <input v-else v-model="form[r.k]" class="input small" :inputmode="r.num ? 'decimal' : undefined" :placeholder="r.ph || (F(r.k)?.src !== 'none' ? F(r.k)?.value : '')" />
          <button v-if="form[r.k]" type="button" class="x" :aria-label="'清除' + r.label" @click="form[r.k] = ''">✕</button>
        </label>
        <div v-if="calcCup" class="note gold">依胸圍與下胸圍換算日規罩杯：{{ calcCup }}（JIS：兩者差 10 cm＝A，每 2.5 cm 一級）</div>
        <label class="check small"><input v-model="form.consent" type="checkbox" />身形數字是本人同意提供的皮尺實測資料</label>
        <div class="note">只存在這支裝置。空白欄位會改回原始網頁或 AI 的資料。不從照片推測任何人的身形尺寸或年齡。</div>
        <div class="row gap">
          <button class="btn small primary">儲存</button>
          <button type="button" class="btn small" @click="clearAll">清除我輸入的全部資料</button>
        </div>
      </form>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { buildPersona, getUser, jpCup, JP_CUPS, setUser, SRC_LABEL, USER_KEYS, type Field, type UserData, type Vision, getVision, forgetVision, photoKey } from '../persona'
import { analyze } from '../vision'
import { capState, capProgress, describe, getCaption } from '../caption'
import BodySizePanel from '../image-analysis/BodySizePanel.vue'
import { bodyModuleId } from '../image-analysis/modules/body-outline'
import { listModules, cached as iaCached, type AnalysisResult } from '../image-analysis'

const props = defineProps<{ photo: any; src: string; loaded: boolean }>()
const ROWS = [
  { k: 'name', label: '人物姓名' }, { k: 'display', label: '展示名稱' }, { k: 'nationality', label: '國籍' }, { k: 'country', label: '作品來源國家' },
  { k: 'age', label: '年齡' }, { k: 'height', label: '身高' }, { k: 'bust', label: '胸圍' }, { k: 'waist', label: '腰圍' }, { k: 'hip', label: '臀圍' },
  { k: 'cup', label: '日規罩杯' }, { k: 'clothing', label: '服裝類型' }, { k: 'style', label: '攝影風格' }, { k: 'quality', label: '照片畫質' }, { k: 'source', label: '原始來源網址' },
]
const AI_ROWS = [{ k: 'angle', label: '攝影角度' }, { k: 'pose', label: '人體姿勢' }, { k: 'composition', label: '照片構圖' }]
const EDIT: { k: typeof USER_KEYS[number]; label: string; num?: boolean; ph?: string }[] = [
  { k: 'name', label: '人物姓名' }, { k: 'display', label: '展示名稱' }, { k: 'nationality', label: '國籍' }, { k: 'country', label: '作品來源國家' },
  { k: 'age', label: '年齡（歲）', num: true }, { k: 'height', label: '身高 cm', num: true }, { k: 'bust', label: '胸圍 cm', num: true }, { k: 'under', label: '下胸圍 cm', num: true, ph: '用來換算罩杯' },
  { k: 'waist', label: '腰圍 cm', num: true }, { k: 'hip', label: '臀圍 cm', num: true }, { k: 'cup', label: '日規罩杯' }, { k: 'clothing', label: '服裝類型' },
  { k: 'style', label: '攝影風格' }, { k: 'quality', label: '照片畫質' }, { k: 'source', label: '原始來源網址', ph: 'https://…' },
]

const open = ref((() => { try { return localStorage.getItem('wp-persona-open') === '1' } catch { return false } })())
function toggle(v: boolean) { open.value = v; try { localStorage.setItem('wp-persona-open', v ? '1' : '0') } catch { /* 略過 */ } if (v) schedule(0) }
const editing = ref(false)
const vision = ref<Vision | null>(null)
const busy = ref(false)
const photoSession = ref(0)
watch(() => props.photo, () => { photoSession.value++ })
const rev = ref(0) // 使用者資料變更後重新組合欄位
// 擴充模組結果：目前只讀取已保存的結果（模組的執行流程由 image-analysis 模組自行負責）
const visibleIaMods = listModules().filter((module) => module.id !== bodyModuleId)
const iaRes = computed<Record<string, AnalysisResult>>(() => {
  void rev.value
  const out: Record<string, AnalysisResult> = {}
  const k = photoKey(props.photo)
  for (const m of visibleIaMods) { const r = iaCached(k, m); if (r) out[m.id] = r }
  return out
})
const extra = computed(() => Object.assign({}, ...Object.values(iaRes.value).filter((r) => r.ok).map((r) => r.fields)))
const persona = computed(() => { void rev.value; return buildPersona(props.photo, vision.value, extra.value) })
const F = (k: string): Field => persona.value.fields[k] || { value: '未確認', src: 'none' }
const status = computed(() => busy.value ? '本機 AI 分析中…' : vision.value ? (vision.value.ok ? `已分析・${(vision.value.ms / 1000).toFixed(1)} 秒` : vision.value.error || '無法分析') : '等待分析')

// 非同步分析：照片載入完成並停留 0.7 秒後才開始（快速翻頁時不會排隊運算）；同一張照片只分析一次
let timer = 0
let token = 0
function schedule(delay = 700) {
  clearTimeout(timer)
  const p = props.photo
  vision.value = getVision(p)
  if (vision.value || !props.loaded || !props.src) return
  timer = window.setTimeout(() => run(false), delay)
}
async function run(force: boolean) {
  const p = props.photo, src = props.src, my = ++token
  if (force) forgetVision(p)
  busy.value = true
  const idle = (window as any).requestIdleCallback as undefined | ((cb: () => void, o?: any) => void)
  await new Promise<void>((r) => (idle ? idle(() => r(), { timeout: 1200 }) : setTimeout(r, 0)))
  const v = await analyze(p, src)
  if (my !== token) return
  vision.value = v; busy.value = false
}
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
  try { const v = await describe(props.photo, props.src, ctl.signal); if (capCtl === ctl) caption.value = v; if (capCtl === ctl) capMsg.value = '' }
  catch (e: any) { if (capCtl === ctl && !ctl.signal.aborted) capMsg.value = e.message }
  finally { clearInterval(tick); if (capCtl === ctl) { capBusy.value = false; capCtl = null } }
}
watch(() => [props.photo, props.loaded, props.src] as const, () => {
  stopCaption(); clearTimeout(capTimer)
  caption.value = capState.model ? getCaption(props.photo) : null
  // 自動描述：照片載入完成並停留 1.5 秒、面板展開時才開始（快速翻頁不會排隊）
  if (capState.model && capState.auto && !caption.value && props.loaded && open.value) capTimer = window.setTimeout(runCaption, 1500)
}, { immediate: true })
watch(() => [props.photo, props.loaded, props.src] as const, () => { token++; busy.value = false; editing.value = false; schedule() }, { immediate: true })
onBeforeUnmount(() => { clearTimeout(timer); token++; stopCaption(); clearTimeout(capTimer) })

// 編輯
const form = reactive<UserData & Record<string, any>>({})
watch(editing, (on) => {
  if (!on) return
  const u = getUser(props.photo, persona.value.names[0])?.data || {}
  for (const k of USER_KEYS) form[k] = u[k] || ''
  form.consent = !!u.consent
})
const calcCup = computed(() => jpCup(Number(form.bust) || 0, Number(form.under) || 0))
function save() {
  setUser(props.photo, { ...form })
  rev.value++; editing.value = false
}
function clearAll() {
  if (!confirm('清除你為這張照片輸入的全部資料？')) return
  setUser(props.photo, null); rev.value++; editing.value = false
}
</script>

<style scoped>
.pp-tab { position: absolute; left: 12px; bottom: 96px; z-index: 6; display: flex; align-items: center; gap: 6px; max-width: 70vw; padding: 6px 12px; border-radius: 999px;
  background: rgba(10, 10, 12, .72); border: 1px solid rgba(212, 175, 55, .55); color: #e9c46a; font-size: 13px; backdrop-filter: blur(6px); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pp-tab .muted { overflow: hidden; text-overflow: ellipsis; }
.dot { width: 7px; height: 7px; border-radius: 50%; background: #666; flex: none; }
.dot.ok { background: #e9c46a; } .dot.run { background: #e9c46a; animation: pulse 1s infinite; }
@keyframes pulse { 50% { opacity: .3 } }
.pp { position: absolute; z-index: 7; left: 0; right: 0; bottom: 0; max-height: 58vh; display: flex; flex-direction: column; background: rgba(12, 11, 9, .94);
  border-top: 1px solid rgba(212, 175, 55, .5); border-radius: 16px 16px 0 0; backdrop-filter: blur(10px); touch-action: pan-y; color: #eee; }
@media (min-width: 900px) {
  .pp { left: auto; top: 64px; right: 0; bottom: 0; width: 340px; max-height: none; border-top: 0; border-left: 1px solid rgba(212, 175, 55, .5); border-radius: 0; }
  .pp-tab { left: auto; right: 16px; bottom: 96px; }
}
.pp-head { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-bottom: 1px solid rgba(212, 175, 55, .2); }
.pp-body { overflow-y: auto; padding: 6px 14px 18px; overscroll-behavior: contain; }
.pp-row { display: grid; grid-template-columns: 92px 1fr auto; gap: 2px 8px; padding: 7px 0; border-bottom: 1px solid rgba(255, 255, 255, .06); align-items: baseline; font-size: 14px; }
.lab { color: #b9a46a; font-size: 12.5px; }
.val { word-break: break-all; } .val.unk { color: #777; }
.link { text-decoration: none; }
.src { font-size: 11px; padding: 1px 7px; border-radius: 999px; border: 1px solid #555; color: #aaa; white-space: nowrap; }
.src.official { border-color: #e9c46a; color: #e9c46a; } .src.page { border-color: #c9a227; color: #d8c27a; }
.src.ai { border-color: #7aa7d8; color: #9cc2ea; } .src.user { border-color: #8fcf9a; color: #a9e0b2; } .src.none { border-color: #444; color: #777; }
.note { grid-column: 2 / -1; font-size: 11.5px; color: #8d8d8d; margin-top: 2px; }
.pp-warn { margin: 8px 14px 0; padding: 8px 10px; border: 1px solid #a33; border-radius: 8px; color: #f0a0a0; font-size: 13px; }
.pp-cap { margin-top: 10px; padding: 8px 0; border-bottom: 1px solid rgba(255, 255, 255, .06); }
.cap-text { margin: 6px 0 2px; font-size: 14px; line-height: 1.6; white-space: pre-wrap; }
.pp-more { margin-top: 10px; } .pp-more summary { cursor: pointer; padding: 6px 0; }
.pp-form { display: grid; gap: 8px; padding-top: 6px; }
.pp-in { display: grid; grid-template-columns: 92px 1fr 28px; align-items: center; gap: 8px; }
.pp-in .input { width: 100%; min-width: 0; }
.x { background: none; border: 0; color: #999; font-size: 14px; }
.gap { gap: 8px; }
.gold { color: #e9c46a; }
</style>
