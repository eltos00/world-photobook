<template>
  <div ref="root" class="iv" :class="{ hideui: hideUi }" tabindex="0" @keydown="onKey" @wheel.prevent="onWheel">
    <div class="stage" @pointerdown="pDown" @pointermove="pMove" @pointerup="pUp" @pointercancel="pUp">
      <img v-if="src" :key="cur.id + ':' + tier" ref="imgEl" class="photo" :src="src" :alt="cur.title || `第 ${idx + 1} 張`" referrerpolicy="no-referrer"
           draggable="false" :style="imgStyle" @load="onLoad" @error="onError" />
      <div v-if="!loaded && src" class="center muted">載入中…</div>
      <div v-if="!src" class="center">
        <div class="muted" style="margin-bottom:12px">此照片只能到原始網站觀看</div>
        <a class="btn primary" :href="cur.page_url" target="_blank" rel="noopener noreferrer">前往原始頁面</a>
      </div>
    </div>

    <div class="ui top">
      <button class="icon-btn" aria-label="關閉" @click="close"><Icon name="close" /></button>
      <div class="count">{{ idx + 1 }} <span class="muted">/ {{ photos.length }}</span></div>
      <span class="spacer" />
      <button class="chip" :class="{ on: mode === 'fit' }" @click="setMode('fit')">適應螢幕</button>
      <button class="chip" :class="{ on: mode === 'actual' }" @click="setMode('actual')">1:1</button>
      <button class="icon-btn" :title="playing ? '暫停' : '幻燈片'" @click="playing = !playing"><Icon :name="playing ? 'pause' : 'play'" /></button>
      <select v-model.number="speed" class="speed" aria-label="幻燈片速度">
        <option v-for="s in [2, 3, 4, 6, 8]" :key="s" :value="s">{{ s }} 秒</option>
      </select>
      <button class="icon-btn" title="全螢幕" @click="fullscreen"><Icon name="expand" /></button>
      <button class="icon-btn" title="隱藏介面（H）" @click="hideUi = true"><Icon name="eyeOff" /></button>
    </div>

    <div class="ui bottom">
      <div class="title">{{ cur.title }}</div>
      <div class="meta muted">
        <span class="q" :class="qualityClass">{{ qualityLabel }}</span>
        <span v-if="cur.width"> · 原圖 {{ cur.width }}×{{ cur.height }}</span>
        <span v-else> · 解析度待確認</span>
        <span> · {{ Math.round(z.scale * 100) }}%</span>
        <span v-if="cur.author"> · 攝影：{{ cur.author }}</span>
        <span v-if="cur.license"> · {{ cur.license }}</span>
        <a v-if="cur.page_url" class="gold" :href="cur.page_url" target="_blank" rel="noopener noreferrer"> · 原始頁面</a>
      </div>
    </div>
    <button v-if="hideUi" class="showui" aria-label="顯示介面" @click.stop="hideUi = false" />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import Icon from './Icon.vue'

const props = defineProps<{ photos: any[]; start?: number }>()
const emit = defineEmits<{ (e: 'close', idx: number): void; (e: 'index', idx: number): void }>()
const root = ref<HTMLElement>()
const imgEl = ref<HTMLImageElement>()
const idx = ref(Math.min(Math.max(0, props.start || 0), Math.max(0, props.photos.length - 1)))
const cur = computed(() => props.photos[idx.value] || {})
const hideUi = ref(false)
const playing = ref(false)
const speed = ref(Number(localStorage.getItem('wp-slide') || 4))
const mode = ref<'fit' | 'actual'>('fit')
const loaded = ref(false)
const tier = ref(0)
const z = reactive({ scale: 1, x: 0, y: 0 })

// 畫質順序：來源允許的最高畫質 → 預覽圖 → 縮圖；沒有任何站內可用圖片時改為原站瀏覽。不把縮圖放大冒充原圖。
const STEPS = [330, 500, 960, 1280, 1920, 3840]
function commonsSized(u: string, w: number) {
  if (!/\/\d+px-/.test(u)) return ''
  const s = STEPS.find((x) => x >= w) || 3840
  return u.replace(/\/\d+px-/, `/${s}px-`)
}
function tiers(p: any): { url: string; label: string; kind: string }[] {
  const out: { url: string; label: string; kind: string }[] = []
  const want = Math.max(window.innerWidth, window.innerHeight) * (window.devicePixelRatio || 1)
  if (p.display) {
    const edge = Math.max(p.width || 0, p.height || 0)
    if (mode.value === 'actual' || !edge || edge <= want * 1.2) out.push({ url: p.image_url, label: '原圖', kind: 'full' })
    else {
      const sized = commonsSized(p.thumb_url || '', want)
      if (sized) out.push({ url: sized, label: `高畫質 ${STEPS.find((x) => x >= want) || 3840}px`, kind: 'full' })
      out.push({ url: p.image_url, label: '原圖', kind: 'full' })
    }
    if (p.preview_url) out.push({ url: p.preview_url, label: '預覽圖', kind: 'preview' })
  }
  if (p.thumb_url) out.push({ url: p.thumb_url, label: p.display ? '縮圖（非原圖）' : '來源縮圖（原圖請至原站）', kind: 'thumb' })
  return out.filter((t, i, a) => t.url && a.findIndex((x) => x.url === t.url) === i)
}
const list = computed(() => tiers(cur.value))
const src = computed(() => list.value[tier.value]?.url || '')
const qualityLabel = computed(() => list.value[tier.value]?.label || '僅原站瀏覽')
const qualityClass = computed(() => list.value[tier.value]?.kind || 'none')

function onLoad() { loaded.value = true; preload() }
function onError() { loaded.value = false; tier.value++ }
function reset() { z.scale = 1; z.x = 0; z.y = 0 }
watch(idx, () => { tier.value = 0; loaded.value = false; reset(); emit('index', idx.value) })

// 前後各兩張預載（只用瀏覽器一般快取，不另存）
const pre = new Map<string, HTMLImageElement>()
function preload() {
  const keep = new Set<string>()
  for (const d of [1, 2, -1, -2]) {
    const p = props.photos[idx.value + d]
    const u = p && tiers(p)[0]?.url
    if (!u) continue
    keep.add(u)
    if (!pre.has(u)) { const im = new Image(); im.referrerPolicy = 'no-referrer'; im.src = u; pre.set(u, im) }
  }
  for (const [u, im] of pre) if (!keep.has(u)) { im.src = ''; pre.delete(u) } // 釋放不再需要的預載圖片
}

function go(d: number) {
  const n = idx.value + d
  if (n < 0 || n >= props.photos.length) { if (playing.value && d > 0) idx.value = 0; return }
  idx.value = n
}
function close() { playing.value = false; if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); emit('close', idx.value) }
function fullscreen() { if (document.fullscreenElement) document.exitFullscreen(); else root.value?.requestFullscreen?.().catch(() => {}) }

function naturalScale() {
  const im = imgEl.value
  if (!im || !im.naturalWidth || !im.clientWidth) return 2
  return Math.max(1, (cur.value.width || im.naturalWidth) / im.clientWidth)
}
function setMode(m: 'fit' | 'actual') {
  mode.value = m
  tier.value = 0
  if (m === 'actual') nextTick(() => { z.scale = Math.min(10, naturalScale()); z.x = 0; z.y = 0 }); else reset()
}
function zoomAt(scale: number, cx: number, cy: number) {
  const s = Math.min(10, Math.max(1, scale))
  const r = root.value!.getBoundingClientRect()
  const ox = cx - r.left - r.width / 2, oy = cy - r.top - r.height / 2
  z.x = ox - ((ox - z.x) * s) / z.scale
  z.y = oy - ((oy - z.y) * s) / z.scale
  z.scale = s
  if (s === 1) { z.x = 0; z.y = 0 }
}
function onWheel(e: WheelEvent) { zoomAt(z.scale * Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY) }

// 觸控：單指拖曳／滑動翻頁、雙指縮放、雙擊放大還原、點螢幕左右邊緣翻頁、點中間顯示或隱藏介面
const pts = new Map<number, { x: number; y: number }>()
let start = { x: 0, y: 0, t: 0, zx: 0, zy: 0 }
let pinch = { d: 0, s: 1 }
let moved = false
let lastTap = 0
const dist = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y) }
function pDown(e: PointerEvent) {
  (e.target as HTMLElement).setPointerCapture?.(e.pointerId)
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (pts.size === 1) { start = { x: e.clientX, y: e.clientY, t: Date.now(), zx: z.x, zy: z.y }; moved = false }
  if (pts.size === 2) { pinch = { d: dist(), s: z.scale }; moved = true }
}
function pMove(e: PointerEvent) {
  if (!pts.has(e.pointerId)) return
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (pts.size === 2) {
    const [a, b] = [...pts.values()]
    zoomAt(pinch.s * (dist() / pinch.d), (a.x + b.x) / 2, (a.y + b.y) / 2)
    return
  }
  const dx = e.clientX - start.x, dy = e.clientY - start.y
  if (Math.abs(dx) + Math.abs(dy) > 8) moved = true
  if (z.scale > 1) { z.x = start.zx + dx; z.y = start.zy + dy }
}
function pUp(e: PointerEvent) {
  const wasPinch = pts.size >= 2
  pts.delete(e.pointerId)
  if (wasPinch || pts.size) return
  const dx = e.clientX - start.x, dy = e.clientY - start.y
  if (z.scale === 1 && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.3) { go(dx < 0 ? 1 : -1); return }
  if (moved) return
  const now = Date.now()
  if (now - lastTap < 280) { lastTap = 0; if (z.scale > 1) reset(); else zoomAt(2.5, e.clientX, e.clientY); return }
  lastTap = now
  const x = e.clientX, w = window.innerWidth
  setTimeout(() => {
    if (lastTap !== now) return
    if (z.scale > 1) return
    if (x < w * 0.25) go(-1)
    else if (x > w * 0.75) go(1)
    else hideUi.value = !hideUi.value
  }, 290)
}

function onKey(e: KeyboardEvent) {
  const k = e.key
  if (k === 'ArrowRight' || k === 'PageDown' || k === 'AudioVolumeDown' || k === 'VolumeDown') { e.preventDefault(); go(1) }
  else if (k === 'ArrowLeft' || k === 'PageUp' || k === 'AudioVolumeUp' || k === 'VolumeUp') { e.preventDefault(); go(-1) }
  else if (k === 'Escape') close()
  else if (k === 'h' || k === 'H') hideUi.value = !hideUi.value
  else if (k === ' ') { e.preventDefault(); playing.value = !playing.value }
  else if (k === '+' || k === '=') zoomAt(z.scale * 1.25, innerWidth / 2, innerHeight / 2)
  else if (k === '-') zoomAt(z.scale / 1.25, innerWidth / 2, innerHeight / 2)
  else if (k === '0') reset()
  else if (k === 'f' || k === 'F') fullscreen()
}
const imgStyle = computed(() => ({ transform: `translate3d(${z.x}px, ${z.y}px, 0) scale(${z.scale})` }))

let timer: number | undefined
watch([playing, speed], () => {
  localStorage.setItem('wp-slide', String(speed.value))
  clearInterval(timer)
  if (playing.value) timer = window.setInterval(() => go(1), speed.value * 1000)
})
onMounted(() => { root.value?.focus(); document.addEventListener('keydown', onKey) })
onBeforeUnmount(() => { clearInterval(timer); document.removeEventListener('keydown', onKey); for (const im of pre.values()) im.src = ''; pre.clear() })
</script>

<style scoped>
.iv { position: fixed; inset: 0; z-index: 200; background: #000; color: #eee; outline: none; touch-action: none; user-select: none; }
.stage { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; overflow: hidden; }
.photo { max-width: 100%; max-height: 100%; object-fit: contain; transform-origin: center center; will-change: transform; transition: none; }
.center { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 20px; }
.ui { position: absolute; left: 0; right: 0; padding: 10px 12px; display: flex; align-items: center; gap: 8px; transition: opacity .2s; }
.top { top: 0; background: linear-gradient(#000c, #0000); padding-top: calc(10px + env(safe-area-inset-top)); }
.bottom { bottom: 0; flex-direction: column; align-items: flex-start; gap: 4px; background: linear-gradient(#0000, #000d); padding-bottom: calc(12px + env(safe-area-inset-bottom)); }
.hideui .ui { opacity: 0; pointer-events: none; }
.spacer { flex: 1; }
.count { font-size: 15px; }
.title { font-size: 14px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.meta { font-size: 12px; }
.q.full { color: #9be59b; } .q.preview { color: #e5d79b; } .q.thumb { color: #e5a59b; }
.chip { font-size: 12px; padding: 4px 10px; border-radius: 999px; border: 1px solid #555; background: #0006; color: #ddd; }
.chip.on { border-color: var(--gold, #d4b46a); color: var(--gold, #d4b46a); }
.speed { background: #0008; color: #ddd; border: 1px solid #555; border-radius: 8px; padding: 3px; }
.showui { position: absolute; top: 0; right: 0; width: 64px; height: 64px; background: transparent; border: 0; }
</style>
