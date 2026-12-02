<template>
  <div ref="root" class="iv" :class="{ uioff: !ui }" tabindex="0" aria-label="照片檢視器"
       @wheel="onWheel" @pointerdown="pDown" @pointermove="pMove" @pointerup="pUp" @pointercancel="pCancel">
    <div class="track" :style="{ transform: `translate3d(${trackX}px, ${pullY}px, 0)` }">
      <div v-for="s in slides" :key="s.i" class="slide" :style="{ transform: `translate3d(${s.off * (W + GAP)}px, 0, 0)` }">
        <img v-if="s.src" :ref="(el) => { if (s.off === 0) imgBox.el = el as HTMLImageElement }" class="photo" :class="fit"
             :src="s.src" alt="" decoding="async" referrerpolicy="no-referrer" draggable="false"
             :style="photoStyle(s)" @load="recordSize(s, $event)" @error="s.off === 0 && onError()" />
        <div v-else-if="ui && s.off === 0" class="center ui-click">
          <div class="muted" style="margin-bottom:12px">此照片只能到原始網站觀看</div>
          <a class="btn primary ui-click" :href="s.p.page_url" target="_blank" rel="noopener noreferrer">前往原始頁面</a>
        </div>
      </div>
    </div>
    <div v-if="ui && !loaded && src && !paging" class="center muted loading">載入中…</div>

    <div class="ui top" :inert="!ui" @pointerdown.stop>
      <button class="icon-btn" aria-label="關閉" @click="close"><Icon name="close" /></button>
      <div class="ttl">
        <div class="name">{{ title || cur.title || '照片' }}</div>
        <div class="muted tiny">{{ subtitle || `${idx + 1} / ${photos.length}` }}</div>
      </div>
      <span class="spacer" />
      <button v-for="a in actions || []" :key="a.key" class="chip" @click="emit('action', a.key, idx)">{{ a.label }}</button>
      <button v-if="srAvail" class="chip" :class="{ on: aiOn && !!aiRes[idx], dim: !!srWhy }" :title="srWhy || 'AI 超高清：修復模糊與壓縮雜訊並放大（在你的裝置上處理，不上傳）'" @click="srClick">
        {{ srBusy ? '處理中' : aiRes[idx] ? (aiOn ? 'AI 超高清' : '原圖') : 'AI 超高清' }}
      </button>
      <select v-model="fit" class="speed photo-fit" aria-label="照片適應方式">
        <option v-for="(label, mode) in photoFits" :key="mode" :value="mode">{{ label }}</option>
      </select>
      <button class="icon-btn manual-fullscreen" aria-label="切換全螢幕" @click="toggleFs"><Icon name="expand" /></button>
      <button class="icon-btn" :title="playing ? '暫停' : '幻燈片'" @click="playing = !playing"><Icon :name="playing ? 'pause' : 'play'" /></button>
      <select v-if="playing" v-model.number="speed" class="speed" aria-label="幻燈片速度">
        <option v-for="x in [2, 3, 4, 6, 8]" :key="x" :value="x">{{ x }} 秒</option>
      </select>
      <button class="chip" title="傳到手機相簿，用 vivo 的 AI 高清編輯" :disabled="sharing" @click="toPhoneEditor">{{ sharing ? '準備中' : 'vivo 編輯' }}</button>
      <button v-if="menu" class="icon-btn" title="選單" @click="emit('menu')"><Icon name="menu" /></button>
    </div>

    <div class="ui bottom" :inert="!ui" @pointerdown.stop>
      <div class="meta">
        <span class="q" :class="qualityClass">{{ qualityLabel }}</span>
        <a v-if="origLink" class="chip openorig ui-click" :href="origLink" target="_blank" rel="noopener noreferrer" @pointerdown.stop>開啟原圖 ↗</a>
        <button v-if="cur.display === true && nat.w && !hugeBusy && !upg[idx]" class="chip" @click="tryUpgrade">尋找較大原圖</button>
        <span v-if="hugeStatus" class="muted small" role="status">{{ hugeStatus }}</span>
        <span v-if="shownDim"> · {{ shownDim }}</span><span v-else-if="cur.width"> · 原圖 {{ cur.width }}×{{ cur.height }}</span><span v-else> · 解析度待確認</span>
        <span> · {{ Math.round(z.s * 100) }}%</span>
        <span v-if="cur.author"> · 攝影：<a v-if="cur.author_url" :href="cur.author_url" target="_blank" rel="noopener noreferrer" class="gold">{{ cur.author }}</a><template v-else>{{ cur.author }}</template><template v-if="cur.engine === 'unsplash'"> on <a :href="'https://unsplash.com/?utm_source=world_photobook&utm_medium=referral'" target="_blank" rel="noopener noreferrer" class="gold">Unsplash</a></template><template v-else-if="cur.engine === 'pixabay'"> on Pixabay</template></span>
        <span v-if="cur.license"> · {{ cur.license }}</span>
        <a v-if="cur.page_url" class="gold" :href="cur.page_url" target="_blank" rel="noopener noreferrer"> · 原始來源</a>
      </div>
      <div v-if="photos.length > 1" class="row ctl">
        <button class="icon-btn page-button" aria-label="上一張" :disabled="idx === 0" @click="page(-1)"><Icon name="chevronLeft" /></button>
        <span class="count">{{ idx + 1 }} / {{ photos.length }}</span>
        <input class="range" aria-label="照片位置" type="range" min="0" :max="photos.length - 1" :value="idx" @input="jump(Number(($event.target as HTMLInputElement).value))" />
        <button class="icon-btn page-button" aria-label="下一張" :disabled="idx === photos.length - 1" @click="page(1)"><Icon name="chevronRight" /></button>
      </div>
    </div>
    <div v-if="srMsg && ui" class="srbox ui-click" @pointerdown.stop>
      <span class="srtext">{{ srMsg }}</span>
      <details v-if="srDetail" class="srdetail"><summary>技術細節</summary>{{ srDetail }}</details>
      <div v-if="srPct >= 0" class="bar"><i :style="{ width: srPct + '%' }" /></div>
      <button v-if="srBusy" class="chip" @click="srCancel">取消</button>
      <button v-else class="chip" @click="srMsg = ''; srDetail = ''">關閉</button>
    </div>
    <PersonaPanel v-if="personaOn && cur" :photo="cur" :src="src" :loaded="loaded" :visible="ui" :initially-open="photoSettings.autoPersona"
      :album-photos="sameAlbum ? photos : undefined" />
    <div v-if="ui"><slot /></div>
    <button v-if="!ui && !photoSettings.tap" class="viewer-wake ui-click" aria-label="顯示照片操作介面" @click="ui = true">⋯</button>
  </div>
</template>

<script setup lang="ts">
// 沉浸式檢視器：可切換工具列、1–10 倍縮放、慣性漂移與跟手翻頁。
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, reactive, ref, watch } from 'vue'
import Icon from './Icon.vue'
import PersonaPanel from './PersonaPanel.vue'
import { personaEnabled } from '../persona'
import { findLarger } from '../hires'
import { cancelUpscale, corsBlocked, upscale } from '../sr'
import { findSr, saveSr } from '../srstore'
import { photoFits, photoSettings } from '../photo-browsing/preferences'
import { activePhotoViewers, releasePhotoFullscreen } from '../photo-browsing/fullscreen'

const props = defineProps<{ photos: any[]; start?: number; title?: string; subtitle?: string; autoplay?: boolean; menu?: boolean; actions?: { key: string; label: string }[]; sameAlbum?: boolean; routeManaged?: boolean }>()
const emit = defineEmits<{ (e: 'close', idx: number): void; (e: 'index', idx: number): void; (e: 'menu'): void; (e: 'action', key: string, idx: number): void; (e: 'controls', visible: boolean): void }>()

const GAP = 24
const MAX = 10
const root = ref<HTMLElement>()
const imgBox: { el: HTMLImageElement | null } = { el: null }
const idx = ref(Math.min(Math.max(0, props.start || 0), Math.max(0, props.photos.length - 1)))
const cur = computed(() => props.photos[idx.value] || {})
const W = ref(innerWidth), H = ref(innerHeight)
const z = reactive({ s: 1, x: 0, y: 0 })
const trackX = ref(0), pullY = ref(0)
const loaded = ref(false)
const personaOn = personaEnabled()
const tier = ref(0)
const hi = ref(false)
const ui = ref(personaOn && photoSettings.autoPersona)
watch(ui, visible => emit('controls', visible))
const paging = ref(false)
const playing = ref(!!props.autoplay)
const speed = ref(Number(localStorage.getItem('wp-slide') || 4))
const fit = ref(photoSettings.fit)
const nat = reactive({ w: 0, h: 0 })
const imageSizes = reactive(new Map<string, { w: number; h: number }>())

// ---------------------------------------------------------------- 畫質：來源允許的最高畫質 → 預覽 → 縮圖（不把縮圖冒充原圖）
const STEPS = [330, 500, 960, 1280, 1920, 2560, 3840]
const want = () => Math.max(innerWidth, innerHeight) * (devicePixelRatio || 1)
function commonsSized(u: string, w: number) {
  if (!/\/\d+px-/.test(u)) return ''
  return u.replace(/\/\d+px-/, `/${STEPS.find((x) => x >= w) || 3840}px-`)
}
// 不允許其他網站直接顯示原圖的來源（Facebook／Instagram／Threads／TikTok 的圖片網址需要登入或有效期簽章）：直接用來源縮圖，不再嘗試原圖
const NO_HOTLINK = /(^|\.)(fbsbx\.com|fbcdn\.net|facebook\.com|fb\.com|cdninstagram\.com|instagram\.com|threads\.net|tiktokcdn\.com|tiktok\.com|tiktokcdn-us\.com)$/i
// 這次瀏覽中原圖載入失敗過的網站：同網站的其他照片直接用縮圖，避免每張都卡在「載入中」
const badHosts = reactive(new Set<string>())
const hostOfUrl = (u: string) => { try { return new URL(u).hostname.toLowerCase() } catch { return '' } }
const hotlinkOk = (u: string) => { const h = hostOfUrl(u); return !!h && !NO_HOTLINK.test(h) && !badHosts.has(h) }
function tiers(p: any, high = false): { url: string; label: string; kind: string }[] {
  const out: { url: string; label: string; kind: string }[] = []
  if (p.display) {
    const edge = Math.max(p.width || 0, p.height || 0)
    if (high || !edge || edge <= want() * 1.2) out.push({ url: p.image_url, label: '原圖', kind: 'full' })
    else {
      const sized = commonsSized(p.thumb_url || '', want())
      if (sized) out.push({ url: sized, label: `高畫質 ${STEPS.find((x) => x >= want()) || 3840}px`, kind: 'full' })
      if (p.large_url) out.push({ url: p.large_url, label: '高畫質（來源允許尺寸）', kind: 'full' })
      out.push({ url: p.image_url, label: '原圖', kind: 'full' })
    }
    if (p.preview_url) out.push({ url: p.preview_url, label: '預覽圖', kind: 'preview' })
  }
  // 未授權照片：直接從原網站載入原圖（不經過我們的伺服器、不下載保存）；原站擋住或失效時自動退回來源縮圖
  else if (p.image_url && hotlinkOk(p.image_url) && p.age_review !== 'pending' && p.age_review !== 'rejected') out.push({ url: p.image_url, label: '原站原圖', kind: 'full' })
  if (p.thumb_url) out.push({ url: p.thumb_url, label: p.display ? '縮圖（非原圖）' : p.image_url && !hotlinkOk(p.image_url) ? '來源縮圖（原站不開放外部顯示原圖）' : '來源縮圖（原圖載入失敗）', kind: 'thumb' })
  return out.filter((t, i, a) => t.url && a.findIndex((x) => x.url === t.url) === i)
}
const list = computed(() => tiers(cur.value, hi.value || fit.value === 'original' || fit.value === 'pixel'))
const baseSrc = computed(() => list.value[Math.min(tier.value, list.value.length)]?.url || '')
// ── 高清化：(1) 原站大圖自動升級 (2) 本機 AI 超解析度（只處理來源允許顯示的照片）
const upg = reactive<Record<number, { url: string; w: number; h: number }>>({})
const aiRes = reactive<Record<number, { url: string; w: number; h: number; scale: number; saved?: boolean }>>({})
// 修復過的照片（任何一次搜尋）都存在這支手機上：打開同一張就直接顯示，不必重新運算
const looked = new Set<number>()
async function loadSaved(i: number) {
  if (looked.has(i) || aiRes[i]) return
  looked.add(i)
  const p = props.photos[i]
  if (!p || String(p.image_url || '').startsWith('blob:')) return
  const hit = await findSr(p)
  if (hit && !aiRes[i]) aiRes[i] = { url: URL.createObjectURL(hit.blob), w: hit.w, h: hit.h, scale: 4, saved: true }
}
const aiOn = ref(true)
const srBusy = ref(false), srMsg = ref(''), srPct = ref(-1), srDetail = ref('')
const hugeBusy=ref(false), hugeStatus=ref('')
let upgradeJob:{stop:boolean}|undefined
const src = computed(() => (aiOn.value && aiRes[idx.value]?.url) || (tier.value === 0 && upg[idx.value]?.url) || baseSrc.value)
const qualityLabel = computed(() => aiOn.value && aiRes[idx.value] ? (aiRes[idx.value].saved ? 'AI 超高清・已保存（非原圖）' : 'AI 超高清（非原圖）') : tier.value === 0 && upg[idx.value] ? '原站大圖' : list.value[tier.value]?.label || '僅原站瀏覽')
const qualityClass = computed(() => aiOn.value && aiRes[idx.value] ? 'ai' : tier.value === 0 && upg[idx.value] ? 'full' : list.value[tier.value]?.kind || 'none')
// 原站不允許在本站顯示原圖時：提供「開啟原圖」，由你的瀏覽器在新分頁直接向原站開啟（不經本站伺服器、不下載保存）
const origLink = computed(() => {
  const p = cur.value
  if (!p || p.display || !p.image_url || !/^https?:\/\//i.test(p.image_url)) return ''
  if (p.age_review === 'pending' || p.age_review === 'rejected') return ''
  return list.value[tier.value]?.kind === 'thumb' || (aiOn.value && aiRes[idx.value]) ? p.image_url : ''
})
const shownDim = computed(() => nat.w ? `${nat.w}×${nat.h}` : '')
// AI 只處理畫面上正在顯示的那張圖（未授權照片就是來源縮圖），在本機放大，不另外抓原圖
const srAvail = computed(() => !!baseSrc.value)
const srWhy = computed(() => {
  const u = upg[idx.value]?.url || baseSrc.value
  if (corsBlocked(u) && (!cur.value.thumb_url || corsBlocked(cur.value.thumb_url))) return '這個網站不允許瀏覽器讀取圖片資料，無法 AI 處理'
  if (nat.w && Math.max(nat.w, nat.h) >= 4096 && !aiRes[idx.value]) return '已是超高畫質（長邊 ≥ 4096px），不需要 AI 處理'
  return ''
})
function stopUpgrade() {
  if (upgradeJob) upgradeJob.stop=true
  upgradeJob=undefined
  hugeBusy.value=false
  hugeStatus.value=''
}
async function tryUpgrade() {
  const i=idx.value
  const source=baseSrc.value
  if (hugeBusy.value || cur.value.display!==true || list.value[tier.value]?.kind!=='full' ||
      upg[i] || aiRes[i] || !nat.w || !hotlinkOk(source)) {
    hugeStatus.value='目前沒有可探查的原圖來源'
    return
  }
  const request={stop:false}; upgradeJob=request
  hugeBusy.value=true
  hugeStatus.value='正在探查較大原圖'
  try {
    const result=await findLarger(source,nat.w,request)
    if (request.stop || idx.value!==i) return
    if (result) upg[i]=result
    hugeStatus.value=result?'已找到較大版本':'未找到較大的公開版本'
  } finally { if (upgradeJob===request) hugeBusy.value=false }
}
async function srClick() {
  const i = idx.value
  if (srBusy.value) return
  if (aiRes[i]) { aiOn.value = !aiOn.value; return }
  if (srWhy.value) { srMsg.value = srWhy.value; srPct.value = -1; return }
  if (!nat.w) { srMsg.value = '圖片尚未載入完成'; return }
  srBusy.value = true; srPct.value = 0; srDetail.value = ''; srMsg.value = '準備 AI 超高清…'
  try {
    const prog = (m: any) => {
      if (m.type === 'download') { srMsg.value = `${m.cached ? '從手機載入 AI 模型（已下載過，不耗流量）' : '第一次使用，下載 AI 模型（之後不用再下載）'} ${m.total ? Math.round(m.loaded / m.total * 100) + '%' : ''}`; srPct.value = m.total ? Math.round(m.loaded / m.total * 100) : 0 }
      else if (m.type === 'stage') srMsg.value = m.text
      else if (m.type === 'progress') { srPct.value = Math.round(m.done / m.total * 100); srMsg.value = `AI 超高清修復中 ${m.done}／${m.total} 塊${m.eta ? `，約剩 ${m.eta} 秒` : ''}` }
    }
    const first = upg[i]?.url || baseSrc.value
    // 超高清：強力修復模型（先縮到長邊 1024 再放大 4 倍修復，輸出最高約 4096px）；失敗時自動改用快速模型
    const run = async (u: string) => {
      try { return await upscale(u, 'x4', prog, true) }
      catch (e: any) {
        if (e.kind !== 'model') throw e
        srMsg.value = '強力模型無法在這支手機執行，改用快速模型…'
        return await upscale(u, Math.max(nat.w, nat.h) <= 700 ? 'x4' : 'x2', prog)
      }
    }
    let r
    try { r = await run(first) }
    catch (e: any) {
      // 原站不允許讀取圖片資料時，改用來源縮圖
      const th = props.photos[i]?.thumb_url
      if (e.kind !== 'cors' || !th || th === first) throw e
      srMsg.value = '原站不允許讀取，改用來源縮圖做 AI 超高清…'
      r = await run(th)
    }
    aiRes[i] = { url: r.url, w: r.w, h: r.h, scale: 4, saved: true }; aiOn.value = true
    saveSr(props.photos[i], r.blob, r.w, r.h)
    srMsg.value = i === idx.value ? '已完成，並收錄到「AI 超高清相簿」（收藏 → AI 超高清相簿）' : `第 ${i + 1} 張已完成 AI 超高清，已收錄到相簿`
    srPct.value = -1
    setTimeout(() => { if (!srBusy.value && srMsg.value.startsWith('已完成')) srMsg.value = '' }, 3500)
  } catch (e: any) {
    srPct.value = -1
    if (e.kind === 'model') { srMsg.value = 'AI 處理失敗，這張照片目前無法超高清化。'; srDetail.value = e.message }
    else srMsg.value = e.kind === 'cancel' ? '' : e.message
  } finally { srBusy.value = false }
}
// 傳到手機內建相簿編輯（例如 vivo 相冊的 AI 修復）：網頁無法直接開啟別的 App 的編輯畫面，
// 所以用系統分享選單把這張圖交給相簿；不支援分享時改為存到手機。優先使用已完成的 AI 超高清版本。
const sharing = ref(false)
async function toPhoneEditor() {
  if (sharing.value) return
  sharing.value = true
  const p = cur.value
  const cands = [aiOn.value && aiRes[idx.value]?.url, upg[idx.value]?.url, baseSrc.value, p.thumb_url].filter(Boolean) as string[]
  let blob: Blob | null = null
  for (const u of [...new Set(cands)]) {
    try {
      const r = await fetch(u, u.startsWith('blob:') ? {} : { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' })
      if (r.ok) { blob = await r.blob(); if (blob.size > 1000) break }
    } catch { /* 原站不允許讀取，試下一個 */ }
  }
  sharing.value = false
  if (!blob) { srMsg.value = '這個網站不允許瀏覽器讀取圖片，無法傳到相簿。可按底部「原始來源」到原站長按圖片儲存。'; srPct.value = -1; return }
  const ext = /png/.test(blob.type) ? 'png' : /webp/.test(blob.type) ? 'webp' : 'jpg'
  const name = `world-photobook-${Date.now()}.${ext}`
  const file = new File([blob], name, { type: blob.type || 'image/jpeg' })
  const nav = navigator as any
  if (nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file] })
      srMsg.value = '在分享選單選「相冊」或「儲存到相冊」，再到 vivo 相冊打開這張照片 → 編輯 → AI 修復／超清。'; srPct.value = -1
      setTimeout(() => { if (srMsg.value.startsWith('在分享選單')) srMsg.value = '' }, 6000)
      return
    } catch (e: any) { if (e?.name === 'AbortError') return }
  }
  // 不支援分享檔案：直接存到手機（下載資料夾，vivo 相冊會自動出現）
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file); a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  srMsg.value = '已存到手機的「下載」資料夾，打開 vivo 相冊即可看到 → 編輯 → AI 修復／超清。'; srPct.value = -1
}
function srCancel() { cancelUpscale(); srBusy.value = false; srMsg.value = '' }
const slides = computed(() => [-1, 0, 1].map((off) => {
  const i = idx.value + off
  const p = props.photos[i]
  if (!p) return null
  return { i, off, p, src: off === 0 ? src.value : tiers(p, fit.value === 'original' || fit.value === 'pixel')[0]?.url || '' }
}).filter(Boolean) as { i: number; off: number; p: any; src: string }[])

function onLoad() {
  loaded.value = true
  const im = imgBox.el; if (im) { nat.w = im.naturalWidth; nat.h = im.naturalHeight }
  preload()
}
function recordSize(slide: { src: string; off: number }, event: Event) {
  const img = event.target as HTMLImageElement
  if (img.naturalWidth && img.naturalHeight) {
    if (imageSizes.size >= 50 && !imageSizes.has(slide.src)) imageSizes.delete(imageSizes.keys().next().value!)
    imageSizes.set(slide.src, { w: img.naturalWidth, h: img.naturalHeight })
  }
  if (slide.off === 0) onLoad()
}
function onError() {
  const t = list.value[tier.value]
  // 未授權照片的原圖失敗：記住這個網站，同網站其他照片直接用縮圖
  if (t?.kind === 'full' && !cur.value.display) {
    const h = hostOfUrl(t.url)
    if (h) { badHosts.add(h); if (!list.value.some((x) => x.url === t.url)) { tier.value = 0; return } } // 原圖已從清單移除，第 0 層就是縮圖
  }
  if (tier.value < list.value.length) tier.value++
}
// 原站原圖 8 秒還沒載入（常見於擋外連但不回錯誤的網站）：改用來源縮圖
let slowT = 0
watch(src, () => {
  clearTimeout(slowT)
  const t = list.value[tier.value]
  if (t?.kind === 'full' && !cur.value.display && tier.value < list.value.length - 1) slowT = window.setTimeout(() => { if (!loaded.value && list.value[tier.value]?.url === t.url) onError() }, 8000)
}, { immediate: true })
// 換頁時若圖片已在快取中（前後頁預載過），load 事件不會再觸發，需自行檢查，否則「載入中」會一直顯示
watch([src, idx], () => nextTick(() => { const im = imgBox.el; if (im && im.complete && im.naturalWidth) onLoad() }))
watch(idx, (i) => { loadSaved(i); loadSaved(i + 1) }, { immediate: true })
watch(idx, () => {
  hideForChange()
  stopUpgrade(); clearTap(); tier.value = 0; hi.value = false; loaded.value = false
  Object.assign(z, { s: 1, x: 0, y: 0 }); Object.assign(nat, { w: 0, h: 0 })
  srMsg.value = ''; hugeStatus.value = ''
  emit('index', idx.value)
})
// 放大超過 1.4 倍時，若來源允許則換成原圖，細節不會只是放大的模糊預覽
watch(() => z.s > 1.4, (big) => { if (big && cur.value.display && !hi.value && src.value !== cur.value.image_url) { hi.value = true; tier.value = 0 } })

const pre = new Map<string, HTMLImageElement>()
function preload() {
  const keep = new Set<string>()
  for (const d of [1, 2, -1, -2]) {
    const p = props.photos[idx.value + d]
    const u = p && tiers(p)[0]?.url
    if (!u) continue
    keep.add(u)
    if (!pre.has(u)) { const im = new Image(); im.referrerPolicy = 'no-referrer'; im.decoding = 'async'; im.src = u; pre.set(u, im) }
  }
  for (const [u, im] of pre) if (!keep.has(u)) { im.src = ''; pre.delete(u) }
}

function hideForChange() {
  if (photoSettings.hideOnChange) ui.value = false
}

// ---------------------------------------------------------------- 幾何
function contentSize() {
  const nw = nat.w || cur.value.width || W.value, nh = nat.h || cur.value.height || H.value
  const k = fit.value === 'cover' ? Math.max(W.value / nw, H.value / nh) : fit.value === 'original' ? 1 :
    fit.value === 'pixel' ? 1 / dpr.value : Math.min(W.value / nw, H.value / nh)
  return { cw: nw * k, ch: nh * k }
}
function bounds(s = z.s) {
  const { cw, ch } = contentSize()
  return { mx: Math.max(0, (cw * s - W.value) / 2), my: Math.max(0, (ch * s - H.value) / 2) }
}
const rubber = (over: number, dim: number) => Math.sign(over) * (1 - 1 / ((Math.abs(over) * 0.55) / dim + 1)) * dim
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
function zoomAt(s: number, cx: number, cy: number) {
  const ox = cx - W.value / 2, oy = cy - H.value / 2
  z.x = ox - ((ox - z.x) * s) / z.s
  z.y = oy - ((oy - z.y) * s) / z.s
  z.s = s
}
const dpr = ref(devicePixelRatio || 1)
const intrinsicFit = computed(() => fit.value === 'original' || fit.value === 'pixel')
function isPannable() {
  const box = bounds()
  return z.s > 1.01 || (intrinsicFit.value && (box.mx > 1 || box.my > 1))
}
function photoStyle(slide: { src: string; off: number; p: any }) {
  const transform = slide.off === 0 ? `translate3d(${z.x}px, ${z.y}px, 0) scale(${z.s})` : undefined
  const size = imageSizes.get(slide.src) || (slide.off === 0 && nat.w ? nat : { w: slide.p.width, h: slide.p.height })
  if (!intrinsicFit.value || !size.w || !size.h) return { transform }
  const ratio = fit.value === 'pixel' ? dpr.value : 1
  return { transform, width: size.w / ratio + 'px', height: size.h / ratio + 'px' }
}
watch(fit, () => { stop(); Object.assign(z, { s: 1, x: 0, y: 0 }) })

// ---------------------------------------------------------------- 動畫
let raf = 0
const stop = () => { cancelAnimationFrame(raf); raf = 0 }
const ease = (p: number) => 1 - Math.pow(1 - p, 3)
function tween(dur: number, step: (k: number) => void, done?: () => void) {
  stop()
  const t0 = performance.now()
  const f = (t: number) => {
    const p = Math.min(1, (t - t0) / dur)
    step(ease(p))
    if (p < 1) raf = requestAnimationFrame(f); else { raf = 0; done?.() }
  }
  raf = requestAnimationFrame(f)
}
// 把縮放比例與位置平滑帶回合法範圍
function settle(dur = 320) {
  const s1 = clamp(z.s, 1, MAX)
  const tmp = { s: z.s, x: z.x, y: z.y }
  if (s1 !== z.s) { const ox = 0, oy = 0; tmp.x = ox - ((ox - z.x) * s1) / z.s; tmp.y = oy - ((oy - z.y) * s1) / z.s }
  const b = bounds(s1)
  const centered = s1 === 1 && !intrinsicFit.value
  const tx = centered ? 0 : clamp(tmp.x, -b.mx, b.mx), ty = centered ? 0 : clamp(tmp.y, -b.my, b.my)
  const f = { s: z.s, x: z.x, y: z.y }
  if (Math.abs(f.s - s1) < 1e-3 && Math.abs(f.x - tx) < 0.5 && Math.abs(f.y - ty) < 0.5) { z.s = s1; z.x = tx; z.y = ty; return }
  tween(dur, (k) => { z.s = f.s + (s1 - f.s) * k; z.x = f.x + (tx - f.x) * k; z.y = f.y + (ty - f.y) * k })
}
// 慣性漂移：放手後依速度繼續滑行並逐漸減速，碰到邊界以彈簧回彈
function fling(vx: number, vy: number) {
  stop()
  let last = performance.now()
  const v = { x: vx, y: vy }
  const f = (t: number) => {
    const dt = Math.min(32, t - last); last = t
    const b = bounds()
    let moving = false
    for (const ax of ['x', 'y'] as const) {
      const lim = ax === 'x' ? b.mx : b.my
      const pos = z[ax]
      if (pos < -lim || pos > lim) {
        const target = pos < -lim ? -lim : lim
        v[ax] += (-(pos - target) * 0.00025 - v[ax] * 0.032) * dt
        z[ax] = pos + v[ax] * dt
        if (Math.abs(z[ax] - target) < 0.4 && Math.abs(v[ax]) < 0.02) { z[ax] = target; v[ax] = 0 } else moving = true
      } else {
        v[ax] *= Math.exp(-dt / 325)
        z[ax] = pos + v[ax] * dt
        if (Math.abs(v[ax]) > 0.01) moving = true; else v[ax] = 0
      }
    }
    raf = moving ? requestAnimationFrame(f) : 0
  }
  raf = requestAnimationFrame(f)
}
// 翻頁：跟手滑動後以減速曲線滑到下一張
function page(d: number, v = 0) {
  if (paging.value) return
  const n = idx.value + d
  if (n < 0 || n >= props.photos.length) {
    if (playing.value && d > 0 && props.photos.length > 1) { jump(0); return }
    tween(260, (k) => { trackX.value = trackX.value * (1 - k) }); return
  }
  const from = trackX.value, to = -d * (W.value + GAP)
  hideForChange()
  clearTap()
  paging.value = true
  const dist = Math.abs(to - from)
  const dur = clamp(v ? dist / Math.max(Math.abs(v), 1.2) : 340, 180, 420)
  tween(dur, (k) => { trackX.value = from + (to - from) * k }, () => { idx.value = n; trackX.value = 0; paging.value = false })
}
function jump(n: number) { stop(); paging.value = false; trackX.value = 0; idx.value = clamp(n, 0, props.photos.length - 1) }

// ---------------------------------------------------------------- 手勢
const pts = new Map<number, { x: number; y: number }>()
let hist: { t: number; x: number; y: number }[] = []
let g = { x: 0, y: 0, zx: 0, zy: 0, t: 0, axis: '' as '' | 'h' | 'v' | 'pan' }
let pinch = { d: 1, s: 1, mx: 0, my: 0, zx: 0, zy: 0 }
let moved = false, pinched = false, tapT = 0
let lastTap: { at: number; x: number; y: number } | undefined
const tapDelay = 285
function clearTap() { clearTimeout(tapT); lastTap = undefined }
const two = () => { const [a, b] = [...pts.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 } }
function velocity() {
  const now = performance.now()
  const h = hist.filter((p) => now - p.t < 90)
  if (h.length < 2) return { vx: 0, vy: 0 }
  const a = h[0], b = h[h.length - 1], dt = Math.max(8, b.t - a.t)
  return { vx: (b.x - a.x) / dt, vy: (b.y - a.y) / dt }
}
function pDown(e: PointerEvent) {
  if (paging.value || e.button > 0 || (e.target as HTMLElement).closest('.ui, .ui-click')) return
  root.value?.setPointerCapture?.(e.pointerId)
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY })
  stop()
  if (pts.size === 1) {
    g = { x: e.clientX, y: e.clientY, zx: z.x, zy: z.y, t: Date.now(), axis: isPannable() ? 'pan' : '' }
    hist = [{ t: performance.now(), x: e.clientX, y: e.clientY }]
    moved = false; pinched = false
  } else if (pts.size === 2) {
    const t = two()
    pinch = { d: t.d, s: z.s, mx: t.mx, my: t.my, zx: z.x, zy: z.y }
    pinched = true; moved = true
    clearTap()
    if (trackX.value || pullY.value) { trackX.value = 0; pullY.value = 0 }
  }
}
function pMove(e: PointerEvent) {
  if (!pts.has(e.pointerId)) return
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (pts.size >= 2) {
    const t = two()
    const s = clamp((pinch.s * t.d) / pinch.d, 1, MAX)
    // 讓手指中點下方的同一處內容跟著手指移動
    const px = (pinch.mx - W.value / 2 - pinch.zx) / pinch.s, py = (pinch.my - H.value / 2 - pinch.zy) / pinch.s
    z.s = s; z.x = t.mx - W.value / 2 - px * s; z.y = t.my - H.value / 2 - py * s
    return
  }
  hist.push({ t: performance.now(), x: e.clientX, y: e.clientY })
  if (hist.length > 12) hist.shift()
  const dx = e.clientX - g.x, dy = e.clientY - g.y
  if (!moved && Math.abs(dx) + Math.abs(dy) > 6) { moved = true; clearTap() }
  if (!moved || pinched) return
  if (g.axis === 'pan') {
    const b = bounds()
    const nx = g.zx + dx, ny = g.zy + dy
    z.x = nx > b.mx ? b.mx + rubber(nx - b.mx, W.value) : nx < -b.mx ? -b.mx + rubber(nx + b.mx, W.value) : nx
    z.y = ny > b.my ? b.my + rubber(ny - b.my, H.value) : ny < -b.my ? -b.my + rubber(ny + b.my, H.value) : ny
    return
  }
  if (!g.axis) g.axis = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v'
  if (g.axis === 'h') {
    if (Math.abs(dx) > 12 && ((dx < 0 && idx.value < props.photos.length - 1) || (dx > 0 && idx.value > 0))) hideForChange()
    const edge = (dx > 0 && idx.value === 0) || (dx < 0 && idx.value >= props.photos.length - 1)
    trackX.value = edge ? rubber(dx, W.value) : dx
  } else pullY.value = dy > 0 ? dy : rubber(dy, H.value) * 0.5
}
function pUp(e: PointerEvent) {
  if (!pts.has(e.pointerId)) return
  const wasPinch = pts.size >= 2
  pts.delete(e.pointerId)
  if (wasPinch) {
    if (pts.size === 1) { const [p] = [...pts.values()]; g = { x: p.x, y: p.y, zx: z.x, zy: z.y, t: Date.now(), axis: 'pan' }; hist = [] }
    else settle()
    return
  }
  if (pts.size) return
  if (pinched) { settle(); return }
  const { vx, vy } = velocity()
  if (moved) {
    if (g.axis === 'pan') {
      const b = bounds()
      if (Math.abs(z.x) > b.mx + 0.5 || Math.abs(z.y) > b.my + 0.5) fling(vx * 0.4, vy * 0.4); else fling(vx, vy)
    } else if (g.axis === 'h') {
      const dx = trackX.value
      if ((dx < -W.value * 0.18 || vx < -0.35) && idx.value < props.photos.length - 1) page(1, vx)
      else if ((dx > W.value * 0.18 || vx > 0.35) && idx.value > 0) page(-1, vx)
      else { const f = trackX.value; tween(300, (k) => { trackX.value = f * (1 - k) }) }
    } else if (g.axis === 'v') {
      if (pullY.value > 140 || vy > 0.6) close()
      else { const f = pullY.value; tween(300, (k) => { pullY.value = f * (1 - k) }) }
    }
    return
  }
  // 判定完雙擊才執行單擊，照片與黑邊採用同一個操作。
  const now = Date.now()
  if (photoSettings.doubleTap && lastTap && now - lastTap.at < tapDelay &&
      Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 44) {
    clearTap()
    if (z.s > 1.05) { const f = { s: z.s, x: z.x, y: z.y }; tween(320, (k) => { z.s = f.s + (1 - f.s) * k; z.x = f.x * (1 - k); z.y = f.y * (1 - k) }) }
    else {
      const s1 = 3, ox = e.clientX - W.value / 2, oy = e.clientY - H.value / 2
      const b = bounds(s1)
      const tx = clamp(ox - ox * s1, -b.mx, b.mx), ty = clamp(oy - oy * s1, -b.my, b.my)
      const f = { s: z.s, x: z.x, y: z.y }
      tween(320, (k) => { z.s = f.s + (s1 - f.s) * k; z.x = f.x + (tx - f.x) * k; z.y = f.y + (ty - f.y) * k })
    }
    return
  }
  clearTap()
  if (!photoSettings.doubleTap) { if (photoSettings.tap) ui.value = !ui.value; return }
  lastTap = { at: now, x: e.clientX, y: e.clientY }
  tapT = window.setTimeout(() => { lastTap = undefined; if (photoSettings.tap) ui.value = !ui.value }, tapDelay)
}
function pCancel() {
  pts.clear(); clearTap(); trackX.value = 0; pullY.value = 0
  settle()
}

// 滑鼠滾輪：以游標位置為中心平滑縮放
let wheelTarget = 1, wheelRaf = 0, wc = { x: 0, y: 0 }
function onWheel(e: WheelEvent) {
  if (paging.value || (e.target as HTMLElement).closest('.ui, .ui-click')) return
  e.preventDefault()
  if (Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.5 && !isPannable()) { if (Math.abs(e.deltaX) > 30 && !raf) page(e.deltaX > 0 ? 1 : -1); return }
  stop()
  wheelTarget = clamp((wheelRaf ? wheelTarget : z.s) * Math.exp(-e.deltaY * 0.0022), 1, MAX)
  wc = { x: e.clientX, y: e.clientY }
  if (wheelRaf) return
  const f = () => {
    const s = z.s + (wheelTarget - z.s) * 0.22
    zoomAt(Math.abs(wheelTarget - s) < 0.002 ? wheelTarget : s, wc.x, wc.y)
    const b = bounds()
    z.x = clamp(z.x, -b.mx, b.mx); z.y = clamp(z.y, -b.my, b.my)
    if (z.s === 1 && !intrinsicFit.value) { z.x = 0; z.y = 0 }
    wheelRaf = z.s !== wheelTarget ? requestAnimationFrame(f) : 0
  }
  wheelRaf = requestAnimationFrame(f)
}

function onKey(e: KeyboardEvent) {
  const k = e.key
  if ((e.target as HTMLElement)?.closest?.('.ui-click, input, select, textarea')) return
  if (k === 'ArrowRight' || k === 'PageDown' || k === 'AudioVolumeDown' || k === 'VolumeDown') { e.preventDefault(); page(1) }
  else if (k === 'ArrowLeft' || k === 'PageUp' || k === 'AudioVolumeUp' || k === 'VolumeUp') { e.preventDefault(); page(-1) }
  else if (k === 'Escape') close()
  else if (k === 'h' || k === 'H' || (k === 'Enter' && e.target === root.value)) ui.value = !ui.value
  else if (k === ' ') { e.preventDefault(); playing.value = !playing.value }
  else if (k === '+' || k === '=') { zoomAt(Math.min(MAX, z.s * 1.3), W.value / 2, H.value / 2); settle(0) }
  else if (k === '-') { zoomAt(Math.max(1, z.s / 1.3), W.value / 2, H.value / 2); settle(0) }
  else if (k === '0') { stop(); Object.assign(z, { s: 1, x: 0, y: 0 }) }
  else if (k === 'f' || k === 'F') toggleFs()
}

function enterFs() {
  const el = root.value as any
  if (!document.fullscreenElement && el?.requestFullscreen) el.requestFullscreen({ navigationUI: 'hide' }).catch(() => {})
}
function toggleFs() { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else enterFs() }
// 手機「返回」鍵：先關閉照片檢視，而不是離開整個搜尋頁（開啟時多推一筆同網址的歷史紀錄）
let pushed = false, closing = false
function onPop() { if (closing) return; pushed = false; close() }
function close() {
  if (closing) return
  closing = true
  playing.value = false
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
  removeEventListener('popstate', onPop)
  if (pushed && history.state?.wpViewer) history.back()
  emit('close', idx.value)
}
function onResize() {
  const box = root.value?.getBoundingClientRect()
  W.value = box?.width || innerWidth; H.value = box?.height || innerHeight; dpr.value = devicePixelRatio || 1
  if (paging.value) jump(idx.value)
  settle(0)
}

let timer: number | undefined
watch([playing, speed], () => {
  localStorage.setItem('wp-slide', String(speed.value))
  clearInterval(timer)
  if (playing.value) timer = window.setInterval(() => { if (active && !isPannable() && !pts.size) page(1) }, speed.value * 1000)
}, { immediate: true })
watch(() => props.start, (s) => { if (s !== undefined && s !== idx.value) jump(s) })
let active = false
function activate() {
  if (active) return
  active = true
  activePhotoViewers.value++
  onResize()
  root.value?.focus()
  document.addEventListener('keydown', onKey)
  addEventListener('resize', onResize)
}
function deactivate() {
  if (!active) return
  active = false
  activePhotoViewers.value--
  if (!activePhotoViewers.value) releasePhotoFullscreen()
  document.removeEventListener('keydown', onKey); removeEventListener('resize', onResize)
}
onMounted(() => {
  activate()
  if (!props.routeManaged) {
    try { history.pushState({ ...history.state, wpViewer: true }, ''); pushed = true; addEventListener('popstate', onPop) } catch { /* 不支援時維持原行為 */ }
  }
})
onActivated(activate)
onDeactivated(() => { deactivate(); ui.value = false; pushed = false; removeEventListener('popstate', onPop) })
onBeforeUnmount(() => {
  deactivate()
  stopUpgrade()
  stop(); cancelAnimationFrame(wheelRaf); clearInterval(timer); clearTimeout(slowT); clearTap()
  for (const im of pre.values()) im.src = ''
  pre.clear()
  if (srBusy.value) cancelUpscale()
  removeEventListener('popstate', onPop)
  if (pushed && !closing && history.state?.wpViewer) { closing = true; history.back() }
  for (const r of Object.values(aiRes)) URL.revokeObjectURL(r.url)
})
</script>

<style scoped>
.iv { position: fixed; inset: 0; height: 100vh; height: 100dvh; z-index: 200; background: #000; color: #eee; outline: none; touch-action: none; user-select: none; -webkit-user-select: none; overflow: hidden; overscroll-behavior: none; }
:global(body:has(.iv)) { overflow: hidden; }
.track { position: absolute; inset: 0; will-change: transform; }
.slide { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; will-change: transform; }
.photo { flex: none; width: 100%; height: 100%; object-fit: contain; transform-origin: center center; will-change: transform; backface-visibility: hidden; -webkit-touch-callout: none; }
.photo.cover { object-fit: cover; }
.center { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 20px; }
.loading { pointer-events: none; }
.ui { position: absolute; left: 0; right: 0; padding: 10px max(12px, env(safe-area-inset-right)) 10px max(12px, env(safe-area-inset-left)); display: flex; align-items: center; gap: 8px; opacity: 1; transition: opacity 180ms ease, transform 180ms ease, visibility 0s; }
.uioff .ui { opacity: 0; pointer-events: none; visibility: hidden; transition-delay: 0s, 0s, 180ms; }
.uioff .ui.top { transform: translateY(-100%); } .uioff .ui.bottom { transform: translateY(100%); }
.top { top: 0; flex-wrap: wrap; background: linear-gradient(#000b, #0000); padding-top: calc(10px + env(safe-area-inset-top)); }
.bottom { bottom: 0; flex-direction: column; align-items: stretch; gap: 6px; background: linear-gradient(#0000, #000c); padding-bottom: calc(12px + env(safe-area-inset-bottom)); }
.ttl { min-width: 0; } .name { font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 46vw; }
.tiny { font-size: 11px; }
.spacer { flex: 1; }
.meta { font-size: 12px; color: #bbb; text-align: center; }
.ctl { gap: 10px; align-items: center; }
.count { font-size: 14px; white-space: nowrap; }
.range { flex: 1; accent-color: var(--gold, #d4b46a); }
.page-button { flex: none; }
.photo-fit { min-height: 34px; max-width: 9em; }
.viewer-wake { position: absolute; right: max(8px, env(safe-area-inset-right)); bottom: max(5px, env(safe-area-inset-bottom)); min-width: 44px; min-height: 36px; color: #c9a65b; background: #111; border: 0; border-radius: 20px; }
@media (max-width: 480px) { .top .ttl { flex: 1; } .top .spacer { display: none; } }
@media (prefers-reduced-motion: reduce) { .ui { transition: none; } }
.q.full { color: #9be59b; } .q.preview { color: #e5d79b; } .q.thumb { color: #e5a59b; }
.chip { font-size: 12px; padding: 4px 10px; border-radius: 999px; border: 1px solid #555; background: #0006; color: #ddd; }
.chip.dim { opacity: .45; }
.q.ai { color: #9bd3e5; }
.srbox { position: absolute; left: 50%; bottom: calc(86px + env(safe-area-inset-bottom)); transform: translateX(-50%); z-index: 3; display: flex; align-items: center; gap: 10px;
  padding: 10px 14px; border-radius: 14px; background: #000c; border: 1px solid #c9a85c55; font-size: 13px; color: #eee; max-width: 92vw; flex-wrap: wrap; justify-content: center; }
.srtext { overflow-wrap: anywhere; text-align: center; }
.srdetail { width: 100%; font-size: 11px; color: #999; overflow-wrap: anywhere; max-height: 30vh; overflow-y: auto; }
.srbox { box-sizing: border-box; width: min(92vw, 560px); }
.srbox .bar { width: 120px; height: 4px; border-radius: 2px; background: #333; overflow: hidden; }
.srbox .bar i { display: block; height: 100%; background: var(--gold, #d4b46a); transition: width .3s; }
.chip.on { border-color: var(--gold, #d4b46a); color: var(--gold, #d4b46a); }
.speed { background: #0008; color: #ddd; border: 1px solid #555; border-radius: 8px; padding: 3px; }
.openorig { display: inline-block; margin: 0 6px; padding: 2px 10px; font-size: 12px; color: #e9c46a; border-color: #e9c46a; text-decoration: none; }
</style>
