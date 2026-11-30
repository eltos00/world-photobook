<template>
  <button v-if="!open" class="pp-tab ui" aria-expanded="false" @pointerdown.stop @click.stop="toggle(true)">
    人物資訊
  </button>
  <aside v-else class="pp" aria-label="人物資訊" @pointerdown.stop @pointermove.stop @pointerup.stop @wheel.stop @touchmove.stop @keydown.stop>
    <header class="pp-head">
      <div class="pp-title">
        <h2 class="serif gold">{{ show('name') }}</h2>
        <span class="muted tiny" role="status">圖片理解 · {{ status }}</span>
      </div>
      <button class="chip" aria-expanded="true" @click="toggle(false)">收合</button>
    </header>
    <div class="pp-body">
      <div v-for="(group, i) in groups" :key="i" class="pp-grid" :class="{ four: group.length === 4 }">
        <div v-for="item in group" :key="item.key">
          <span class="lab">{{ item.label }}</span>
          <span class="value">{{ show(item.key) }}</span>
        </div>
      </div>
      <p v-if="persona.minor" class="muted tiny">疑似未成年，身形資訊已隱藏。</p>
      <details class="pp-more">
        <summary>視覺分析細節</summary>
        <img v-if="outlineUrl && !persona.minor" :src="outlineUrl" alt="目前照片的可見人物輪廓" class="pp-outline" />
        <div v-for="item in visualRows" :key="item.key" class="pp-detail">
          <span class="lab">{{ item.label }}</span><span>{{ show(item.key) }}</span>
        </div>
        <p v-if="error" class="muted tiny">{{ error }}</p>
      </details>
      <details class="pp-more">
        <summary>資料來源</summary>
        <div class="pp-detail"><span class="lab">公開人物資料</span><span>{{ persona.publicStatus }}</span></div>
        <div class="pp-detail"><span class="lab">尺寸資料</span><span>{{ persona.sizeStatus }}</span></div>
        <a v-if="origin" :href="origin" target="_blank" rel="noopener noreferrer" class="gold">開啟原始來源 ↗</a>
        <div v-for="item in sourceRows" :key="item.key" class="pp-detail">
          <span class="lab">{{ item.label }}</span><span>{{ sourceLabel(item.key) }}</span>
        </div>
      </details>
      <details v-if="!persona.minor" :key="photoSession" class="pp-more" @toggle="updateTool">
        <summary>進階尺寸工具</summary>
        <BodySizePanel v-if="toolOpen" />
      </details>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import BodySizePanel from '../image-analysis/BodySizePanel.vue'
import { analyzeBrowse, cachedBrowse, type BrowseResult } from '../image-analysis/browse-vision'
import { browsePersona, sizeKeys } from '../image-analysis/browse-persona'
import { sourceUrl } from '../image-analysis/sizes'

const props = defineProps<{ photo: any; src: string; loaded: boolean }>()
const groups = [
  [{ key: 'age', label: '年齡' }, { key: 'height', label: '身高' }],
  [{ key: 'bust', label: '胸圍' }, { key: 'waist', label: '腰圍' }, { key: 'hip', label: '臀圍' }, { key: 'cup', label: '日規罩杯' }],
  [{ key: 'clothing', label: '服裝風格' }, { key: 'style', label: '攝影風格' }],
]
const visualRows = [{ key: 'pose', label: '人物姿勢' }, { key: 'angle', label: '攝影角度' }, { key: 'quality', label: '畫質' }]
const sourceRows = [{ key: 'name', label: '人物名稱' }, ...groups.flat(), ...visualRows]
const open = ref((() => { try { return localStorage.getItem('wp-persona-open') === '1' } catch { return false } })())
const toolOpen = ref(false)
const photoSession = ref(0)
const busy = ref(false)
const failure = ref('')
const outlineUrl = ref('')
const result = shallowRef<BrowseResult>()
const subject = computed(() => browsePersona(props.photo, null))
const persona = computed(() => browsePersona(props.photo, result.value?.vision ?? null))
const origin = computed(() => sourceUrl(props.photo?.page_url || ''))

function toggle(next: boolean) {
  open.value = next
  toolOpen.value = false
  try { localStorage.setItem('wp-persona-open', next ? '1' : '0') } catch { /* 略過 */ }
}
function updateTool(event: Event) { toolOpen.value = (event.currentTarget as HTMLDetailsElement).open }
const show = (key: string) => persona.value.fields[key].src === 'none' ? '—' : persona.value.fields[key].value
function sourceLabel(key: string) {
  const field = persona.value.fields[key]
  switch (field.src) {
    case 'official': return '官方公開資料'
    case 'page': return '原始來源公開資料'
    case 'user': return key === 'cup' ? '由本人實測換算' : sizeKeys.some((size) => size === key) ? '本人實測' : '使用者提供'
    case 'ai': return '本機視覺估算'
    default: return '未知'
  }
}
const error = computed(() => failure.value || result.value?.vision.error ||
  (result.value?.vision.clsError ? '服裝或場景分類暫不可用' : ''))
const status = computed(() => {
  if (busy.value) return '正在分析'
  if (failure.value) return '分析失敗'
  const current = result.value
  if (!current) return '等待分析'
  if (!current.vision.ok && current.vision.quality.level === '無法判斷') return '分析失敗'
  if (!current.vision.ok || current.vision.clsError || current.outlineMissing) return '部分資料無法取得'
  return '分析完成'
})
function setResult(next?: BrowseResult) {
  if (outlineUrl.value) URL.revokeObjectURL(outlineUrl.value)
  outlineUrl.value = next?.outline ? URL.createObjectURL(next.outline) : ''
  result.value = next
}

watch(() => props.photo, () => { photoSession.value++; toolOpen.value = false }, { flush: 'sync' })
watch(() => [props.photo, props.src, props.loaded, subject.value.minor] as const, ([, src, loaded, minor], _, cleanup) => {
  busy.value = false
  failure.value = ''
  setResult(src && loaded ? cachedBrowse(src, minor) : undefined)
  if (result.value || !src || !loaded) return
  const job = new AbortController()
  const timer = window.setTimeout(async () => {
    busy.value = true
    try {
      const value = await analyzeBrowse(src, minor, job.signal)
      if (!job.signal.aborted) setResult(value)
    } catch {
      if (!job.signal.aborted) failure.value = '圖片或本機模型暫不可用'
    } finally {
      if (!job.signal.aborted) busy.value = false
    }
  }, 240)
  cleanup(() => { clearTimeout(timer); job.abort() })
}, { immediate: true, flush: 'sync' })
onBeforeUnmount(() => setResult())
</script>

<style scoped>
.pp-tab { position: absolute; left: 12px; bottom: 96px; z-index: 6; padding: 6px 12px; border-radius: 999px; background: #100e0be8; border: 1px solid #b19147; color: #e9c46a; }
.pp { position: absolute; z-index: 7; inset: auto 0 0; max-height: 45vh; max-height: 45dvh; display: flex; flex-direction: column; background: rgba(12, 11, 9, .96); border-top: 1px solid #8f753c; border-radius: 16px 16px 0 0; color: #eee; touch-action: pan-y; font-size: 13px; }
.pp-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 9px 14px 7px; border-bottom: 1px solid #4c3f26; }
.pp-title { min-width: 0; }
.pp-title h2 { font-size: 18px; margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pp-body { min-height: 0; overflow-y: auto; padding: 0 14px max(8px, env(safe-area-inset-bottom)); overscroll-behavior: contain; }
.pp-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; padding: 6px 0; border-bottom: 1px solid #332a1c; }
.pp-grid.four { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.pp-grid span { display: block; overflow-wrap: anywhere; }
.lab { color: #c9b17b; font-size: 11px; }
.value { font-variant-numeric: tabular-nums; }
.pp-more { border-bottom: 1px solid #332a1c; }
.pp-more > summary { padding: 6px 0; cursor: pointer; color: #e9c46a; }
.pp-detail { display: flex; justify-content: space-between; gap: 10px; padding: 3px 0; }
.pp-outline { display: block; width: auto; max-width: 100%; height: 130px; margin: 4px auto; }
@media (min-width: 900px) and (hover: hover) {
  .pp { inset: 64px 0 auto auto; width: 340px; max-height: calc(100dvh - 84px); border-left: 1px solid #8f753c; border-radius: 0 0 0 12px; }
  .pp-tab { left: auto; right: 16px; }
}
</style>
