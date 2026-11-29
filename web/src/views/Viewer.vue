<template>
  <div ref="root" class="viewer" :class="{ hideui: hideUi }" tabindex="0" @keydown="onKey" @wheel.prevent="onWheel">
    <div v-if="state === 'loading'" class="center muted">載入相簿照片中…</div>
    <div v-else-if="state === 'denied'" class="center">
      <div class="serif" style="font-size:20px">{{ message }}</div>
      <div class="row" style="justify-content:center;margin-top:16px">
        <a class="btn primary" :href="origUrl" target="_blank" rel="noopener noreferrer">前往原始網站</a>
        <button class="btn" @click="close">返回</button>
      </div>
    </div>
    <template v-else-if="photos.length">
      <div class="stage" @pointerdown="pDown" @pointermove="pMove" @pointerup="pUp" @pointercancel="pUp" @dblclick="toggleZoom">
        <img :key="cur.id" ref="imgEl" class="photo" :class="fit" :src="useLocal[cur.id] ? cur.image_url : fullSrc(cur)" :alt="`第 ${idx + 1} 張`" referrerpolicy="no-referrer"
             draggable="false" :style="imgStyle" @load="onLoad" @error="useLocal[cur.id] = true" />
        <div v-if="!loaded" class="center muted spin">載入中…</div>
      </div>

      <div class="ui topbar">
        <button class="icon-btn" aria-label="返回" @click="close"><Icon name="chevronLeft" /></button>
        <div class="count serif">{{ idx + 1 }} <span class="muted">/ {{ photos.length }}</span></div>
        <span class="spacer" />
        <div class="fits">
          <button v-for="m in fits" :key="m.key" class="chip" :class="{ on: fit === m.key }" @click="setFit(m.key)">{{ m.label }}</button>
        </div>
        <button class="icon-btn" :title="playing ? '暫停幻燈片' : '幻燈片播放'" @click="playing = !playing"><Icon :name="playing ? 'pause' : 'play'" /></button>
        <select v-model.number="speed" class="speed" title="播放速度">
          <option v-for="s in [2, 3, 4, 6, 8, 12]" :key="s" :value="s">{{ s }} 秒</option>
        </select>
        <button class="icon-btn" title="全螢幕" @click="fullscreen"><Icon name="expand" /></button>
        <button class="icon-btn" title="隱藏介面（H）" @click="hideUi = true"><Icon name="eyeOff" /></button>
      </div>

      <button class="ui nav l icon-btn" aria-label="上一張" @click="go(-1)"><Icon name="chevronLeft" :size="26" /></button>
      <button class="ui nav r icon-btn" aria-label="下一張" @click="go(1)"><Icon name="chevronRight" :size="26" /></button>

      <div class="ui bottom">
        <div class="credit muted">
          <span v-if="cur.author">攝影：{{ cur.author }}</span>
          <span v-if="cur.license"> · {{ cur.license }}</span>
          <a v-if="cur.page_url" :href="cur.page_url" target="_blank" rel="noopener noreferrer" class="gold"> · 原始頁面</a>
        </div>
        <div ref="strip" class="strip">
          <button v-for="(p, i) in photos" :key="p.id" :class="{ on: i === idx }" :aria-label="`第 ${i + 1} 張`" @click="jump(i)">
            <img :src="stripLocal[p.id] ? p.image_url : thumbSrc(p)" loading="lazy" referrerpolicy="no-referrer" alt="" @error="stripLocal[p.id] = true" />
          </button>
        </div>
      </div>
      <button v-if="hideUi" class="showui" aria-label="顯示介面" @click="hideUi = false" />
    </template>
    <div v-else class="center muted">此相簿目前沒有可站內瀏覽的照片。<a class="gold" :href="origUrl" target="_blank" rel="noopener noreferrer">前往原始網站</a></div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Icon from '../components/Icon.vue'
import { get, post } from '../api'
import { useApp } from '../stores/app'

const props = defineProps<{ id: string }>()
const route = useRoute()
const router = useRouter()
const app = useApp()
const root = ref<HTMLElement>()
const imgEl = ref<HTMLImageElement>()
const strip = ref<HTMLElement>()
const photos = ref<any[]>([])
const state = ref<'loading' | 'ok' | 'denied'>('loading')
const message = ref('')
const origUrl = ref('')
const idx = ref(Math.max(0, parseInt(String(route.query.i || '0')) || 0))
const hideUi = ref(false)
const playing = ref(false)
const speed = ref<number>(app.settings.slideshow_sec || 4)
const fit = ref<'contain' | 'actual' | 'fill'>((localStorage.getItem('wp-fit') as any) || 'contain')
const fits = [{ key: 'actual' as const, label: '原始比例' }, { key: 'contain' as const, label: '適應畫面' }, { key: 'fill' as const, label: '填滿畫面' }]
const loaded = ref(false)
// 原站直接載入失敗時，改用本機授權縮圖快取（僅限具展示授權的相簿）
const useLocal = reactive<Record<number, boolean>>({})
const stripLocal = reactive<Record<number, boolean>>({})
const z = reactive({ scale: 1, x: 0, y: 0 })
const cur = computed(() => photos.value[idx.value] || {})

function fullSrc(p: any) {
  const w = Math.min(3840, Math.ceil(Math.max(window.innerWidth, window.innerHeight) * (window.devicePixelRatio || 1) / 320) * 320)
  if (fit.value !== 'actual' && p.thumb_url && /\/\d+px-/.test(p.thumb_url)) return p.thumb_url.replace(/\/\d+px-/, `/${w}px-`)
  return p.image_url
}
function thumbSrc(p: any) { return (p.thumb_url || p.image_url || '').replace(/\/\d+px-/, '/200px-') }
const imgStyle = computed(() => ({ transform: `translate(${z.x}px, ${z.y}px) scale(${z.scale})` }))

async function load() {
  try {
    const r = await get(`/albums/${props.id}/photos`)
    if (!r.display_allowed) { state.value = 'denied'; message.value = r.message; origUrl.value = r.url; return }
    photos.value = r.photos
    const a = await get(`/albums/${props.id}`)
    origUrl.value = a.url
    if (idx.value >= photos.value.length) idx.value = 0
    state.value = 'ok'
    post(`/albums/${props.id}/history`, { index: idx.value, open: true }).catch(() => {})
    nextTick(scrollStrip)
  } catch (e: any) { state.value = 'denied'; message.value = e.message }
}

let saveT = 0
watch(idx, i => {
  loaded.value = false; resetZoom()
  router.replace({ query: { ...route.query, i: String(i) } })
  clearTimeout(saveT)
  saveT = window.setTimeout(() => post(`/albums/${props.id}/history`, { index: i }).catch(() => {}), 600)
  preload(); nextTick(scrollStrip)
})
function preload() {
  for (const d of [1, 2, -1]) {
    const p = photos.value[idx.value + d]
    if (p) { const im = new Image(); im.referrerPolicy = 'no-referrer'; im.src = fullSrc(p) }
  }
}
function scrollStrip() {
  const el = strip.value?.children[idx.value] as HTMLElement | undefined
  el?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' })
}
function onLoad() { loaded.value = true; if (idx.value === 0) preload() }
function go(d: number) { if (!photos.value.length) return; idx.value = (idx.value + d + photos.value.length) % photos.value.length }
function jump(i: number) { idx.value = i }
function close() { if (document.fullscreenElement) document.exitFullscreen(); router.replace(`/album/${props.id}`) }
function setFit(m: typeof fit.value) { fit.value = m; localStorage.setItem('wp-fit', m); resetZoom() }
function resetZoom() { z.scale = 1; z.x = 0; z.y = 0 }
function toggleZoom(e?: MouseEvent) {
  if (z.scale > 1) return resetZoom()
  z.scale = 2.2
  if (e) { z.x = (window.innerWidth / 2 - e.clientX) * 1.2; z.y = (window.innerHeight / 2 - e.clientY) * 1.2 }
}
function fullscreen() {
  if (document.fullscreenElement) document.exitFullscreen()
  else root.value?.requestFullscreen?.().catch(() => app.toast('此瀏覽器不支援全螢幕', 'error'))
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'ArrowRight' || e.key === 'PageDown') go(1)
  else if (e.key === 'ArrowLeft' || e.key === 'PageUp') go(-1)
  else if (e.key === 'Escape') { if (hideUi.value) hideUi.value = false; else close() }
  else if (e.key === 'h' || e.key === 'H') hideUi.value = !hideUi.value
  else if (e.key === ' ') { e.preventDefault(); playing.value = !playing.value }
  else if (e.key === 'f' || e.key === 'F') fullscreen()
  else if (e.key === '+' || e.key === '=') z.scale = Math.min(6, z.scale * 1.25)
  else if (e.key === '-') { z.scale = Math.max(1, z.scale / 1.25); if (z.scale === 1) resetZoom() }
  else if (e.key === 'Home') idx.value = 0
  else if (e.key === 'End') idx.value = photos.value.length - 1
}
function onWheel(e: WheelEvent) {
  const f = e.deltaY < 0 ? 1.12 : 1 / 1.12
  z.scale = Math.min(6, Math.max(1, z.scale * f))
  if (z.scale === 1) resetZoom()
}

// 觸控：單指左右滑動切換、雙指縮放、放大時拖曳、雙擊放大
const pts = new Map<number, { x: number; y: number }>()
let start = { x: 0, y: 0, t: 0, dist: 0, scale: 1, zx: 0, zy: 0 }
let lastTap = 0
function pDown(e: PointerEvent) {
  (e.target as HTMLElement).setPointerCapture?.(e.pointerId)
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (pts.size === 1) start = { x: e.clientX, y: e.clientY, t: Date.now(), dist: 0, scale: z.scale, zx: z.x, zy: z.y }
  if (pts.size === 2) { const [a, b] = [...pts.values()]; start.dist = Math.hypot(a.x - b.x, a.y - b.y); start.scale = z.scale }
}
function pMove(e: PointerEvent) {
  if (!pts.has(e.pointerId)) return
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (pts.size === 2 && start.dist) {
    const [a, b] = [...pts.values()]
    z.scale = Math.min(6, Math.max(1, start.scale * Math.hypot(a.x - b.x, a.y - b.y) / start.dist))
  } else if (pts.size === 1 && (z.scale > 1 || fit.value !== 'contain')) {
    z.x = start.zx + (e.clientX - start.x); z.y = start.zy + (e.clientY - start.y)
  }
}
function pUp(e: PointerEvent) {
  const was = pts.size
  pts.delete(e.pointerId)
  if (was !== 1) return
  const dx = e.clientX - start.x, dy = e.clientY - start.y, dt = Date.now() - start.t
  if (z.scale === 1 && fit.value === 'contain' && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) && dt < 700) { go(dx < 0 ? 1 : -1); return }
  if (Math.abs(dx) < 8 && Math.abs(dy) < 8 && dt < 300 && e.pointerType !== 'mouse') {
    if (Date.now() - lastTap < 320) { toggleZoom(e as any); lastTap = 0 }
    else { lastTap = Date.now(); setTimeout(() => { if (lastTap && Date.now() - lastTap >= 300) { hideUi.value = !hideUi.value; lastTap = 0 } }, 330) }
  }
  if (z.scale === 1 && fit.value === 'contain') { z.x = 0; z.y = 0 }
}

let playT = 0
watch([playing, speed], () => {
  clearInterval(playT)
  if (playing.value) playT = window.setInterval(() => go(1), speed.value * 1000)
})
// Android 返回鍵：先退出全螢幕
function onPop() { if (document.fullscreenElement) document.exitFullscreen() }
onMounted(() => { load(); root.value?.focus(); window.addEventListener('popstate', onPop) })
onBeforeUnmount(() => { clearInterval(playT); clearTimeout(saveT); window.removeEventListener('popstate', onPop) })
</script>

<style scoped>
.viewer { position: fixed; inset: 0; z-index: 60; background: #050506; color: #efe6d2; outline: none; overflow: hidden; touch-action: none; user-select: none; }
.stage { position: absolute; inset: 0; display: grid; place-items: center; overflow: hidden; }
.photo { max-width: none; transition: transform .18s ease-out; will-change: transform; }
.photo.contain { max-width: 100vw; max-height: 100vh; max-height: 100dvh; object-fit: contain; }
.photo.fill { min-width: 100vw; min-height: 100dvh; object-fit: contain; max-width: none; }
.photo.actual { width: auto; height: auto; }
.center { position: absolute; inset: 0; display: grid; place-content: center; text-align: center; padding: 20px; gap: 6px; }
.spin { pointer-events: none; }
.ui { transition: opacity .3s; }
.hideui .ui { opacity: 0; pointer-events: none; }
.topbar { position: absolute; top: 0; left: 0; right: 0; display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  padding: calc(10px + env(safe-area-inset-top)) 14px 10px; background: linear-gradient(180deg, rgba(0,0,0,.75), transparent); }
.count { font-size: 18px; letter-spacing: .08em; }
.fits { display: flex; gap: 6px; }
.fits .chip { color: #cfc6b2; border-color: rgba(255,255,255,.2); }
.fits .chip.on { color: #15120b; }
.speed { min-height: 40px; border-radius: 999px; background: rgba(20,20,23,.7); border: 1px solid rgba(255,255,255,.2); color: #efe6d2; padding: 0 10px; }
.icon-btn { background: rgba(20,20,23,.6); border-color: rgba(255,255,255,.18); color: #efe6d2; }
.nav { position: absolute; top: 50%; transform: translateY(-50%); width: 52px; height: 52px; }
.nav.l { left: 14px; } .nav.r { right: 14px; }
.bottom { position: absolute; left: 0; right: 0; bottom: 0; padding: 10px 14px calc(10px + env(safe-area-inset-bottom)); background: linear-gradient(0deg, rgba(0,0,0,.8), transparent); }
.credit { font-size: 12px; text-align: center; margin-bottom: 8px; }
.strip { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; justify-content: safe center; }
.strip::-webkit-scrollbar { display: none; }
.strip button { flex: 0 0 auto; width: 52px; height: 70px; padding: 0; border: 1px solid transparent; border-radius: 6px; overflow: hidden; opacity: .5; cursor: pointer; background: #111; }
.strip button.on { opacity: 1; border-color: var(--gold); }
.strip img { width: 100%; height: 100%; object-fit: cover; }
.showui { position: absolute; top: 0; right: 0; width: 70px; height: 70px; background: transparent; border: 0; cursor: pointer; }
@media (max-width: 760px) {
  .nav { display: none; }
  .fits .chip { padding: 4px 10px; font-size: 12px; }
  .speed { display: none; }
  .strip button { width: 42px; height: 56px; }
}
</style>
