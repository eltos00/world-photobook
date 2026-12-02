<template>
  <div ref="root" class="reader" :class="[layout, { hideui: hideUi }]" tabindex="0" @keydown="onKey">
    <div v-if="!book" class="center muted">{{ err || '載入寫真集中…' }}</div>
    <template v-else>
      <header v-if="layout === 'masonry' || layout === 'double'" class="ui top" :inert="hideUi">
        <button class="icon-btn" aria-label="返回" @click="back"><Icon name="chevronLeft" /></button>
        <div class="ttl">
          <div class="serif name">{{ book.title }}</div>
          <div class="muted small">系統自動整理・非官方出版品 · {{ items.length }} 張<span v-if="book.mode === 'dynamic'"> · 動態更新</span></div>
        </div>
        <span class="spacer" />
        <div class="layouts hide-mobile">
          <button v-for="l in layouts" :key="l.k" class="chip" :class="{ on: layout === l.k }" @click="setLayout(l.k)">{{ l.n }}</button>
        </div>
        <select class="sel only-mobile" :value="layout" @change="setLayout(($event.target as HTMLSelectElement).value as any)">
          <option v-for="l in layouts" :key="l.k" :value="l.k">{{ l.n }}</option>
        </select>
        <button class="icon-btn" title="全螢幕" @click="fullscreen"><Icon name="expand" /></button>
        <button class="icon-btn" title="章節與設定" @click="panel = !panel"><Icon name="menu" /></button>
      </header>

      <div v-if="book.new_count && showNew && (layout === 'masonry' || layout === 'double')" class="ui newbar" :inert="hideUi">
        有 {{ book.new_count }} 張新加入的照片 <button class="btn small primary" @click="jumpNew">前往</button><button class="btn small ghost" @click="showNew = false">略過</button>
      </div>

      <!-- 瀑布流 -->
      <div v-if="layout === 'masonry' || masonryPreview" v-show="layout === 'masonry'" class="masonry" @scroll="hideMasonry" @click.self="hideUi = false">
        <template v-for="ch in chapters" :key="ch.name">
          <h3 class="serif chap">{{ ch.name }}</h3>
          <div class="mgrid">
            <button v-for="i in ch.idx" :key="items[i].photo_id" class="mcell" :class="{ seen: items[i].viewed }" @click="openMasonryPhoto(i)">
              <img :src="thumb(items[i], 500)" loading="lazy" referrerpolicy="no-referrer" alt="" />
            </button>
          </div>
        </template>
      </div>
      <button v-if="layout === 'masonry' && hideUi" class="masonry-wake" aria-label="顯示照片集操作介面" @click="hideUi = false">━</button>

      <!-- 單頁、翻頁及幻燈片使用共用照片檢視器。 -->
      <ImmersiveViewer v-if="layout !== 'double' && layout !== 'masonry'" :photos="viewPhotos" :start="idx" :title="book.title"
        :subtitle="`系統自動整理・非官方出版品 · ${idx + 1} / ${items.length}`" :autoplay="layout === 'slideshow'" menu
        :route-managed="!masonryPreview" @index="idx = $event" @close="closePhoto" @menu="panel = true" @controls="visible => { if (!visible) panel = false }" />
      <!-- 雙頁 -->
      <div v-else-if="layout === 'double'" class="stage" @pointerdown="pDown" @pointerup="pUp" @dblclick="zoom = zoom > 1 ? 1 : 2" @click.self="hideUi = !hideUi">
        <div v-if="layout === 'double'" class="spread">
          <figure v-for="i in spreadIdx" :key="items[i].photo_id" class="page">
            <img :src="full(items[i])" referrerpolicy="no-referrer" alt="" @error="onErr(items[i])" />
          </figure>
        </div>
        <div v-else class="single" :class="{ flip: layout === 'flip' }">
          <transition :name="transName">
            <img :key="cur.photo_id" class="photo" :src="full(cur)" referrerpolicy="no-referrer" alt="" :style="{ transform: `scale(${zoom})` }" @error="onErr(cur)" />
          </transition>
        </div>
        <button class="ui nav l icon-btn" aria-label="上一頁" @click.stop="go(-1)"><Icon name="chevronLeft" :size="26" /></button>
        <button class="ui nav r icon-btn" aria-label="下一頁" @click.stop="go(1)"><Icon name="chevronRight" :size="26" /></button>
      </div>

      <footer v-if="layout === 'double'" class="ui bottom">
        <div class="credit muted small">
          <span class="gold">{{ cur.chapter }}</span>
          <span v-if="cur.photographer"> · 攝影：{{ cur.photographer }}</span>
          <span v-if="cur.license"> · {{ cur.license }}</span>
          <a v-if="cur.page_url" :href="cur.page_url" target="_blank" rel="noopener noreferrer" class="gold"> · 原始來源</a>
        </div>
        <div class="row ctl">
          <span class="count serif">{{ idx + 1 }} / {{ items.length }}</span>
          <input class="range" type="range" min="0" :max="items.length - 1" :value="idx" @input="idx = Number(($event.target as HTMLInputElement).value)" />
        </div>
      </footer>

      <Teleport :key="String(immersive)" to=".iv" :disabled="!immersive"><aside v-if="panel" class="drawer panel ui-click">
        <div class="row"><b class="serif">寫真集</b><span class="spacer" /><button class="icon-btn" @click="panel = false"><Icon name="close" /></button></div>
        <div v-if="book.series.length > 1" class="vols">
          <router-link v-for="v in book.series" :key="v.id" :to="`/photobook/${v.id}`" class="chip" :class="{ on: v.id === book.id }">Vol.{{ String(v.vol).padStart(2, '0') }}</router-link>
        </div>
        <div class="muted small">檢視方式</div>
        <div class="row wrapbtn"><button v-for="l in layouts" :key="l.k" class="chip" :class="{ on: layout === l.k }" @click="setLayout(l.k); panel = false">{{ l.n }}</button></div>
        <div class="muted small">章節</div>
        <button v-for="ch in chapters" :key="ch.name" class="chapbtn" @click="idx = ch.idx[0]; panel = false">{{ ch.name }} <span class="muted">{{ ch.idx.length }}</span></button>
        <hr class="hr" />
        <label class="field">名稱<input v-model="title" class="input" @change="update({ title })" /></label>
        <div class="row">
          <button class="chip" :class="{ on: book.mode === 'dynamic' }" @click="update({ mode: 'dynamic' })">動態更新</button>
          <button class="chip" :class="{ on: book.mode === 'fixed' }" @click="update({ mode: 'fixed' })">固定內容</button>
        </div>
        <div class="row wrapbtn">
          <button class="btn small" @click="update({ cover_photo_id: cur.photo_id })">設目前照片為封面</button>
          <button class="btn small" :disabled="idx === 0" @click="move(-1)">往前移</button>
          <button class="btn small" :disabled="idx >= items.length - 1" @click="move(1)">往後移</button>
          <button class="btn small danger" @click="removeCur">移除此張</button>
        </div>
        <div class="row wrapbtn">
          <button v-if="book.mode === 'dynamic'" class="btn small" @click="refresh">立即檢查新照片</button>
          <FavButton type="photobook" :id="book.id" :on="book.favorite" />
          <router-link v-if="book.person" :to="`/person/${book.person.id}`" class="btn small">人物頁</router-link>
          <button class="btn small danger" @click="removeBook">刪除寫真集</button>
        </div>
        <p class="muted small">{{ book.description }}</p>
      </aside></Teleport>
    </template>
  </div>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import Icon from '../components/Icon.vue'
import FavButton from '../components/FavButton.vue'
import ImmersiveViewer from '../components/ImmersiveViewer.vue'
import { requestPhotoFullscreen } from '../photo-browsing/fullscreen'
import { photoSettings } from '../photo-browsing/preferences'
import { del, get, patch, post } from '../api'
import { useApp } from '../stores/app'

const props = defineProps<{ id: string }>()
const router = useRouter()
const app = useApp()
const root = ref<HTMLElement>()
const book = ref<any>(null)
const err = ref('')
const idx = ref(0)
const zoom = ref(1)
const hideUi = ref(false)
const panel = ref(false)
const playing = ref(false)
const speed = ref(app.settings.slideshow_sec || 4)
const showNew = ref(true)
const title = ref('')
const dir = ref(1)
const failed = ref<Record<number, boolean>>({})
type L = 'single' | 'double' | 'flip' | 'masonry' | 'slideshow'
const layouts: { k: L; n: string }[] = [{ k: 'single', n: '單頁' }, { k: 'double', n: '雙頁' }, { k: 'flip', n: '電子書翻頁' }, { k: 'masonry', n: '瀑布流' }, { k: 'slideshow', n: '幻燈片' }]
const layout = ref<L>((localStorage.getItem('wp-book-layout') as L) || 'single')
const items = computed<any[]>(() => book.value?.items || [])
const cur = computed(() => items.value[idx.value] || {})
const immersive = computed(() => !!book.value && layout.value !== 'double' && layout.value !== 'masonry')
const viewPhotos = computed(() => items.value.map((it) => ({ id: it.photo_id, image_url: it.image_url, thumb_url: it.thumb_url, page_url: it.page_url,
  display: it.display_allowed !== false, width: it.width, height: it.height, title: it.chapter, author: it.photographer, license: it.license })))
const spreadIdx = computed(() => { const s = idx.value - (idx.value % 2); return [s, s + 1].filter((i) => i < items.value.length) })
const chapters = computed(() => {
  const out: { name: string; idx: number[] }[] = []
  items.value.forEach((it, i) => { const n = it.chapter || '未分類'; const last = out[out.length - 1]; if (last && last.name === n) last.idx.push(i); else out.push({ name: n, idx: [i] }) })
  return out
})
const transName = computed(() => (layout.value === 'flip' ? (dir.value > 0 ? 'turn-next' : 'turn-prev') : 'fade'))
const thumb = (it: any, w: number) => (it.thumb_url && /\/\d+px-/.test(it.thumb_url) ? it.thumb_url.replace(/\/\d+px-/, `/${w}px-`) : it.thumb_url || it.image_url)
function full(it: any) {
  if (!it) return ''
  if (failed.value[it.photo_id]) return it.image_url
  const w = Math.min(2560, Math.ceil((Math.max(innerWidth, innerHeight) * (devicePixelRatio || 1)) / 320) * 320)
  return it.thumb_url && /\/\d+px-/.test(it.thumb_url) && (!it.width || it.width > w) ? it.thumb_url.replace(/\/\d+px-/, `/${w}px-`) : it.image_url
}
function onErr(it: any) { if (it && !failed.value[it.photo_id]) failed.value = { ...failed.value, [it.photo_id]: true } }

async function load() {
  err.value = ''
  try {
    book.value = await get(`/photobooks/${props.id}`)
    title.value = book.value.title
    const pid = book.value.progress?.photo_id
    const i = pid ? items.value.findIndex((x) => x.photo_id === pid) : -1
    idx.value = i >= 0 ? i : 0
    showNew.value = !!book.value.new_count
  } catch (e: any) { err.value = e.message }
}
let saveT = 0
watch(idx, (i, old) => {
  dir.value = i >= (old ?? 0) ? 1 : -1
  zoom.value = 1
  clearTimeout(saveT)
  saveT = window.setTimeout(() => { const it = items.value[i]; if (it) post(`/photobooks/${props.id}/progress`, { photo_id: it.photo_id, position: i }).catch(() => {}) }, 500)
  for (const d of [1, 2]) { const n = items.value[i + d]; if (n) { const im = new Image(); im.referrerPolicy = 'no-referrer'; im.src = full(n) } }
})
watch(() => props.id, load)
function go(d: number) {
  const step = layout.value === 'double' ? 2 : 1
  const n = idx.value + d * step
  if (n < 0 || n >= items.value.length) { if (d > 0 && n >= items.value.length) app.toast('已經是最後一頁'); return }
  idx.value = n
}
function setLayout(l: L) { layout.value = l; localStorage.setItem('wp-book-layout', l); playing.value = l === 'slideshow' }
const masonryPreview = ref(false)
function openMasonryPhoto(index: number) {
  requestPhotoFullscreen()
  idx.value = index
  panel.value = false
  masonryPreview.value = true
  layout.value = 'single'
}
function hideMasonry() {
  if (layout.value === 'masonry' && photoSettings.gallery && matchMedia('(max-width: 760px)').matches) hideUi.value = true
}
function closePhoto() {
  if (!masonryPreview.value) { back(); return }
  layout.value = 'masonry'
  masonryPreview.value = false
  panel.value = false
}
function jumpNew() {
  const since = book.value.progress?.last_opened_at || book.value.created_at
  const i = items.value.findIndex((x) => x.added_at > since)
  if (i >= 0) idx.value = i
  showNew.value = false
}
function back() { if (document.fullscreenElement) document.exitFullscreen(); router.back() }
function fullscreen() { if (document.fullscreenElement) document.exitFullscreen(); else root.value?.requestFullscreen?.().catch(() => app.toast('此瀏覽器不支援全螢幕', 'error')) }
function onKey(e: KeyboardEvent) {
  if (immersive.value) { if (e.key === 'Escape' && panel.value) { e.stopPropagation(); panel.value = false } return }
  if (['ArrowRight', 'PageDown'].includes(e.key)) go(1)
  else if (['ArrowLeft', 'PageUp'].includes(e.key)) go(-1)
  else if (e.key === 'Escape') { if (panel.value) panel.value = false; else back() }
  else if (e.key === 'h' || e.key === 'H') hideUi.value = !hideUi.value
  else if (e.key === ' ') { e.preventDefault(); if (layout.value === 'slideshow') playing.value = !playing.value; else go(1) }
  else if (e.key === 'f' || e.key === 'F') fullscreen()
}
let x0 = 0, t0 = 0
const pDown = (e: PointerEvent) => { x0 = e.clientX; t0 = Date.now() }
const pUp = (e: PointerEvent) => { const dx = e.clientX - x0; if (zoom.value === 1 && Math.abs(dx) > 50 && Date.now() - t0 < 700) go(dx < 0 ? 1 : -1) }
let playT = 0
watch([playing, speed], () => { clearInterval(playT); if (playing.value) playT = window.setInterval(() => { if (idx.value < items.value.length - 1) idx.value++; else playing.value = false }, speed.value * 1000) })

async function update(p: any) { try { book.value = { ...book.value, ...(await patch(`/photobooks/${props.id}`, p)) }; app.toast('已更新') } catch (e: any) { app.toast(e.message, 'error') } }
async function move(d: number) {
  const ids = items.value.map((x) => x.photo_id)
  const i = idx.value, j = i + d
  ;[ids[i], ids[j]] = [ids[j], ids[i]]
  await post(`/photobooks/${props.id}/reorder`, { ids })
  await load(); idx.value = j
  app.toast('已調整順序（寫真集改為固定內容）')
}
async function removeCur() {
  if (!confirm('從這本寫真集移除目前照片？')) return
  await del(`/photobooks/${props.id}/items/${cur.value.photo_id}`)
  const keep = idx.value
  await load(); idx.value = Math.min(keep, items.value.length - 1)
}
async function refresh() { const r = await post(`/photobooks/${props.id}/refresh`); app.toast(`新增 ${r.added} 張`); await load() }
async function removeBook() { if (confirm('確定刪除這本虛擬寫真集？（照片本身不會被刪除）')) { await del(`/photobooks/${props.id}`); router.replace('/photobooks') } }
onMounted(() => { load(); root.value?.focus(); playing.value = layout.value === 'slideshow' })
onBeforeUnmount(() => { clearInterval(playT); clearTimeout(saveT) })
</script>
<style scoped>
.reader { position: fixed; inset: 0; z-index: 60; background: #060607; color: #efe6d2; outline: none; display: flex; flex-direction: column; overflow: hidden; }
.center { margin: auto; }
.ui { transition: opacity 180ms ease, translate 180ms ease, visibility 0s; z-index: 3; }
.hideui .ui { opacity: 0; pointer-events: none; visibility: hidden; transition-delay: 0s, 0s, 180ms; }
.hideui .top { translate: 0 -100%; }
.hideui .bottom { translate: 0 100%; }
.top { display: flex; align-items: center; gap: 10px; padding: calc(10px + env(safe-area-inset-top)) 14px 10px; background: linear-gradient(180deg, rgba(0,0,0,.8), transparent); position: absolute; top: 0; left: 0; right: 0; }
.ttl { min-width: 0; }
.name { font-size: 17px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.small { font-size: 12px; }
.layouts { display: flex; gap: 6px; }
.layouts .chip { color: #cfc6b2; border-color: rgba(255,255,255,.2); }
.layouts .chip.on { color: #15120b; }
.sel { min-height: 38px; border-radius: 999px; background: rgba(20,20,23,.7); border: 1px solid rgba(255,255,255,.2); color: #efe6d2; padding: 0 10px; }
.icon-btn { background: rgba(20,20,23,.6); border-color: rgba(255,255,255,.18); color: #efe6d2; }
.newbar { position: absolute; top: calc(70px + env(safe-area-inset-top)); left: 50%; transform: translateX(-50%); background: rgba(20,20,23,.9); border: 1px solid var(--gold); border-radius: 999px; padding: 6px 8px 6px 16px; display: flex; gap: 8px; align-items: center; font-size: 13px; }
.stage { position: relative; flex: 1; display: grid; place-items: center; overflow: hidden; perspective: 2000px; touch-action: pan-y; }
.single, .spread { width: 100%; height: 100%; display: grid; place-items: center; }
.photo { max-width: 100vw; max-height: 100dvh; object-fit: contain; transition: transform .2s; grid-area: 1 / 1; }
.spread { grid-template-columns: 1fr 1fr; gap: 4px; padding: 70px 70px 90px; }
.page { margin: 0; height: 100%; display: grid; place-items: center; background: #0c0c0e; box-shadow: inset 0 0 40px rgba(0,0,0,.6); }
.page:first-child { place-items: center end; border-radius: 8px 0 0 8px; } .page:last-child { place-items: center start; border-radius: 0 8px 8px 0; }
.page img { max-width: 100%; max-height: 100%; object-fit: contain; }
.flip .photo { max-height: calc(100dvh - 160px); max-width: calc(100vw - 140px); box-shadow: 0 20px 60px rgba(0,0,0,.7); border-radius: 2px 6px 6px 2px; transform-origin: left center; backface-visibility: hidden; }
.turn-next-enter-active, .turn-next-leave-active, .turn-prev-enter-active, .turn-prev-leave-active { transition: transform .7s cubic-bezier(.3,.7,.2,1), opacity .7s; }
.turn-next-leave-to { transform: rotateY(-100deg); opacity: .2; }
.turn-next-enter-from { opacity: 0; }
.turn-prev-enter-from { transform: rotateY(-100deg); opacity: .2; }
.turn-prev-leave-to { opacity: 0; }
.nav { position: absolute; top: 50%; transform: translateY(-50%); width: 52px; height: 52px; }
.nav.l { left: 14px; } .nav.r { right: 14px; }
.bottom { position: absolute; left: 0; right: 0; bottom: 0; padding: 10px 16px calc(12px + env(safe-area-inset-bottom)); background: linear-gradient(0deg, rgba(0,0,0,.85), transparent); display: grid; gap: 6px; }
.credit { text-align: center; }
.ctl { gap: 12px; flex-wrap: nowrap; }
.count { font-size: 15px; white-space: nowrap; }
.range { flex: 1; accent-color: var(--gold); }
.masonry { flex: 1; overflow-y: auto; padding: calc(80px + env(safe-area-inset-top)) clamp(12px, 3vw, 40px) 40px; }
.hideui .masonry { padding-top: env(safe-area-inset-top); padding-bottom: env(safe-area-inset-bottom); }
.masonry-wake { position: absolute; right: 8px; bottom: env(safe-area-inset-bottom); width: 44px; min-height: 32px; border: 0; background: transparent; color: var(--gold); z-index: 4; }
.chap { color: var(--gold); font-weight: 500; margin: 24px 0 12px; }
.mgrid { columns: 4 220px; column-gap: 10px; }
.mcell { display: block; width: 100%; margin: 0 0 10px; padding: 0; border: 0; background: none; cursor: pointer; break-inside: avoid; border-radius: 8px; overflow: hidden; }
.mcell img { width: 100%; display: block; }
.mcell.seen { opacity: .75; }
.drawer { position: absolute; right: 0; top: 0; bottom: 0; width: min(360px, 92vw); z-index: 20; overflow-y: auto; touch-action: pan-y; overscroll-behavior: contain; border-radius: 0; display: grid; gap: 10px; align-content: start;
  background: rgba(14,14,16,.96); padding-top: calc(18px + env(safe-area-inset-top)); }
.vols { display: flex; gap: 6px; flex-wrap: wrap; }
.chapbtn { display: flex; justify-content: space-between; padding: 8px 10px; border: 1px solid var(--line); border-radius: 10px; background: transparent; color: inherit; cursor: pointer; text-align: left; }
.chapbtn:hover { border-color: var(--gold); }
.wrapbtn { flex-wrap: wrap; }
@media (max-width: 760px) { .nav { display: none; } .spread { padding: 70px 6px 100px; } .flip .photo { max-width: calc(100vw - 24px); } }
</style>
