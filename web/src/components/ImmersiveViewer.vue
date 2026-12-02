<template>
  <div ref="root" class="iv" :class="{ uioff: !ui }" :style="{ background: `rgba(0,0,0,${bgAlpha})` }" tabindex="0"
       @wheel="onWheel" @pointerdown="pDown" @pointermove="pMove" @pointerup="pUp" @pointercancel="pUp">
    <div class="track" :style="{ transform: `translate3d(${trackX}px, ${pullY}px, 0)` }">
      <div v-for="s in slides" :key="s.i" class="slide" :style="{ transform: `translate3d(${s.off * (W + GAP)}px, 0, 0)` }">
        <img v-if="s.src" :ref="(el) => { if (s.off === 0) imgBox.el = el as HTMLImageElement }" class="photo" :class="fill"
             :src="s.src" alt="" decoding="async" referrerpolicy="no-referrer" draggable="false"
             :style="s.off === 0 ? imgStyle : undefined" @load="s.off === 0 && onLoad()" @error="s.off === 0 ? onError() : (($event.target as HTMLImageElement).style.visibility = 'hidden')" />
        <div v-else class="center">
          <div class="muted" style="margin-bottom:12px">此照片只能到原始網站觀看</div>
          <a class="btn primary ui-click" :href="s.p.page_url" target="_blank" rel="noopener noreferrer">前往原始頁面</a>
        </div>
      </div>
    </div>
    <div v-if="!loaded && src" class="center muted loading">載入中…</div>

    <div class="ui top" @pointerdown.stop="poke">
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
      <button class="chip" :class="{ on: fill === 'cover' }" title="填滿螢幕邊緣" @click="toggleFill">{{ fill === 'cover' ? '填滿' : '完整' }}</button>
      <button class="icon-btn" :title="playing ? '暫停' : '幻燈片'" @click="playing = !playing"><Icon :name="playing ? 'pause' : 'play'" /></button>
      <select v-if="playing" v-model.number="speed" class="speed" aria-label="幻燈片速度" @focus="hold = true" @blur="hold = false; poke()">
        <option v-for="x in [2, 3, 4, 6, 8]" :key="x" :value="x">{{ x }} 秒</option>
      </select>
      <button class="chip" title="傳到手機相簿，用 vivo 的 AI 高清編輯" :disabled="sharing" @click="toPhoneEditor">{{ sharing ? '準備中' : 'vivo 編輯' }}</button>
      <button v-if="menu" class="icon-btn" title="選單" @click="emit('menu')"><Icon name="menu" /></button>
    </div>

    <div class="ui bottom" @pointerdown.stop="poke">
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
        <span class="count">{{ idx + 1 }} / {{ photos.length }}</span>
        <input class="range" type="range" min="0" :max="photos.length - 1" :value="idx" @input="jump(Number(($event.target as HTMLInputElement).value))" />
      </div>
    </div>
    <div v-if="srMsg" class="srbox ui-click" @pointerdown.stop>
      <span class="srtext">{{ srMsg }}</span>
      <details v-if="srDetail" class="srdetail"><summary>技術細節</summary>{{ srDetail }}</details>
      <div v-if="srPct >= 0" class="bar"><i :style="{ width: srPct + '%' }" /></div>
      <button v-if="srBusy" class="chip" @click="srCancel">取消</button>
      <button v-else class="chip" @click="srMsg = ''; srDetail = ''">關閉</button>
    </div>
    <PersonaPanel v-if="personaOn && cur" :photo="cur" :src="src" :loaded="loaded" :album-photos="sameAlbum ? photos : undefined" @reveal="poke" />
    <slot />
  </div>
</template>

<script setup lang="ts">
// 沉浸式檢視器：全螢幕到螢幕邊緣、操作介面 3 秒內自動淡出、1–30 倍縮放、慣性漂移與邊界回彈、跟手翻頁
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import Icon from './Icon.vue'
import PersonaPanel from './PersonaPanel.vue'
import { personaEnabled } from '../persona'
import { findLarger } from '../hires'
import { cancelUpscale, corsBlocked, upscale } from '../sr'
import { findSr, saveSr } from '../srstore'

const props = defineProps<{ photos: any[]; start?: number; title?: string; subtitle?: string; autoplay?: boolean; menu?: boolean; actions?: { key: string; label: string }[]; sameAlbum?: boolean; routeManaged?: boolean }>()
const emit = defineEmits<{ (e: 'close', idx: number): void; (e: 'index', idx: number): void; (e: 'menu'): void; (e: 'action', key: string, idx: number): void }>()

const GAP = 24
const MAX = 30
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
const ui = ref(true)
const hold = ref(false)
const playing = ref(!!props.autoplay)
const speed = ref(Number(localStorage.getItem('wp-slide') || 4))
const fill = ref<'contain' | 'cover'>((localStorage.getItem('wp-fill') as any) || 'contain')
const nat = reactive({ w: 0, h: 0 })
const bgAlpha = computed(() => Math.max(0.2, 1 - Math.abs(pullY.value) / 500))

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
const list = computed(() => tiers(cur.value, hi.value))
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
  return { i, off, p, src: off === 0 ? src.value : tiers(p)[0]?.url || '' }
}).filter(Boolean) as { i: number; off: number; p: any; src: string }[])

function onLoad() {
  loaded.value = true
  const im = imgBox.el; if (im) { nat.w = im.naturalWidth; nat.h = im.naturalHeight }
  preload()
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
watch(src, () => nextTick(() => { const im = imgBox.el; if (im && im.complete && im.naturalWidth) onLoad() }))
watch(idx, (i) => { loadSaved(i); loadSaved(i + 1) }, { immediate: true })
watch(idx, () => { stopUpgrade(); tier.value = 0; hi.value = false; loaded.value = false; z.s = 1; z.x = 0; z.y = 0; nat.w = 0; emit('index', idx.value) })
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

// ---------------------------------------------------------------- 介面淡出：最後一次操作後 2 秒開始淡出，0.9 秒內完全消失
const ui_ = { t: 0 }
function poke() {
  ui.value = true
  clearTimeout(ui_.t)
  ui_.t = window.setTimeout(() => { if (!hold.value) ui.value = false }, 2000)
}
let lastMouse = 0

// ---------------------------------------------------------------- 幾何
function contentSize() {
  const nw = nat.w || cur.value.width || W.value, nh = nat.h || cur.value.height || H.value
  const k = fill.value === 'cover' ? Math.max(W.value / nw, H.value / nh) : Math.min(W.value / nw, H.value / nh)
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
const imgStyle = computed(() => ({ transform: `translate3d(${z.x}px, ${z.y}px, 0) scale(${z.s})` }))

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
  const tx = s1 === 1 ? 0 : clamp(tmp.x, -b.mx, b.mx), ty = s1 === 1 ? 0 : clamp(tmp.y, -b.my, b.my)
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
  const n = idx.value + d
  if (n < 0 || n >= props.photos.length) {
    if (playing.value && d > 0 && props.photos.length > 1) { jump(0); return }
    tween(260, (k) => { trackX.value = trackX.value * (1 - k) }); return
  }
  const from = trackX.value, to = -d * (W.value + GAP)
  const dist = Math.abs(to - from)
  const dur = clamp(v ? dist / Math.max(Math.abs(v), 1.2) : 340, 180, 420)
  tween(dur, (k) => { trackX.value = from + (to - from) * k }, () => { idx.value = n; trackX.value = 0 })
}
function jump(n: number) { stop(); trackX.value = 0; idx.value = clamp(n, 0, props.photos.length - 1) }

// ---------------------------------------------------------------- 手勢
const pts = new Map<number, { x: number; y: number }>()
let hist: { t: number; x: number; y: number }[] = []
let g = { x: 0, y: 0, zx: 0, zy: 0, t: 0, axis: '' as '' | 'h' | 'v' | 'pan' }
let pinch = { d: 1, s: 1, mx: 0, my: 0, zx: 0, zy: 0 }
let moved = false, pinched = false, lastTap = 0, tapT = 0
const two = () => { const [a, b] = [...pts.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 } }
function velocity() {
  const now = performance.now()
  const h = hist.filter((p) => now - p.t < 90)
  if (h.length < 2) return { vx: 0, vy: 0 }
  const a = h[0], b = h[h.length - 1], dt = Math.max(8, b.t - a.t)
  return { vx: (b.x - a.x) / dt, vy: (b.y - a.y) / dt }
}
function pDown(e: PointerEvent) {
  if ((e.target as HTMLElement).closest('.ui, .ui-click')) return
  root.value?.setPointerCapture?.(e.pointerId)
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY })
  stop()
  if (pts.size === 1) {
    g = { x: e.clientX, y: e.clientY, zx: z.x, zy: z.y, t: Date.now(), axis: z.s > 1.01 ? 'pan' : '' }
    hist = [{ t: performance.now(), x: e.clientX, y: e.clientY }]
    moved = false; pinched = false
  } else if (pts.size === 2) {
    const t = two()
    pinch = { d: t.d, s: z.s, mx: t.mx, my: t.my, zx: z.x, zy: z.y }
    pinched = true; moved = true
    if (trackX.value || pullY.value) { trackX.value = 0; pullY.value = 0 }
  }
}
function pMove(e: PointerEvent) {
  if (e.pointerType === 'mouse' && !pts.size) { const n = Date.now(); if (n - lastMouse > 150) { lastMouse = n; poke() } }
  if (!pts.has(e.pointerId)) return
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (pts.size >= 2) {
    const t = two()
    let s = (pinch.s * t.d) / pinch.d
    if (s < 1) s = 1 - rubber(1 - s, 1) * 0.6
    if (s > MAX) s = MAX + rubber(s - MAX, MAX) * 0.3
    // 讓手指中點下方的同一處內容跟著手指移動
    const px = (pinch.mx - W.value / 2 - pinch.zx) / pinch.s, py = (pinch.my - H.value / 2 - pinch.zy) / pinch.s
    z.s = s; z.x = t.mx - W.value / 2 - px * s; z.y = t.my - H.value / 2 - py * s
    return
  }
  hist.push({ t: performance.now(), x: e.clientX, y: e.clientY })
  if (hist.length > 12) hist.shift()
  const dx = e.clientX - g.x, dy = e.clientY - g.y
  if (!moved && Math.abs(dx) + Math.abs(dy) > 6) moved = true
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
  // 點擊：雙擊縮放；單擊左右 25% 翻頁、中間顯示／隱藏介面
  const now = Date.now()
  if (now - lastTap < 280) {
    lastTap = 0; clearTimeout(tapT)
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
  lastTap = now
  const x = e.clientX
  tapT = window.setTimeout(() => {
    if (z.s > 1.05) { ui.value ? (ui.value = false) : poke(); return }
    if (x < W.value * 0.25) page(-1)
    else if (x > W.value * 0.75) page(1)
    else if (ui.value) { clearTimeout(ui_.t); ui.value = false } else poke()
  }, 260)
}

// 滑鼠滾輪：以游標位置為中心平滑縮放
let wheelTarget = 1, wheelRaf = 0, wc = { x: 0, y: 0 }
function onWheel(e: WheelEvent) {
  if ((e.target as HTMLElement).closest('.ui-click')) return
  e.preventDefault()
  if (Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.5 && z.s <= 1.01) { if (Math.abs(e.deltaX) > 30 && !raf) page(e.deltaX > 0 ? 1 : -1); return }
  stop()
  wheelTarget = clamp((wheelRaf ? wheelTarget : z.s) * Math.exp(-e.deltaY * 0.0022), 1, MAX)
  wc = { x: e.clientX, y: e.clientY }
  if (wheelRaf) return
  const f = () => {
    const s = z.s + (wheelTarget - z.s) * 0.22
    zoomAt(Math.abs(wheelTarget - s) < 0.002 ? wheelTarget : s, wc.x, wc.y)
    const b = bounds()
    z.x = clamp(z.x, -b.mx, b.mx); z.y = clamp(z.y, -b.my, b.my)
    if (z.s === 1) { z.x = 0; z.y = 0 }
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
  else if (k === 'h' || k === 'H') { if (ui.value) ui.value = false; else poke() }
  else if (k === ' ') { e.preventDefault(); playing.value = !playing.value }
  else if (k === '+' || k === '=') { zoomAt(Math.min(MAX, z.s * 1.3), W.value / 2, H.value / 2); settle(0) }
  else if (k === '-') { zoomAt(Math.max(1, z.s / 1.3), W.value / 2, H.value / 2); settle(0) }
  else if (k === '0') { stop(); Object.assign(z, { s: 1, x: 0, y: 0 }) }
  else if (k === 'f' || k === 'F') toggleFs()
}

function toggleFill() { fill.value = fill.value === 'cover' ? 'contain' : 'cover'; localStorage.setItem('wp-fill', fill.value); Object.assign(z, { s: 1, x: 0, y: 0 }) }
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
function onResize() { W.value = innerWidth; H.value = innerHeight; settle(0) }

let timer: number | undefined
watch([playing, speed], () => {
  localStorage.setItem('wp-slide', String(speed.value))
  clearInterval(timer)
  if (playing.value) timer = window.setInterval(() => { if (z.s <= 1.01 && !pts.size) page(1) }, speed.value * 1000)
}, { immediate: true })
watch(() => props.start, (s) => { if (s !== undefined && s !== idx.value) jump(s) })
onMounted(() => {
  root.value?.focus()
  document.addEventListener('keydown', onKey)
  addEventListener('resize', onResize)
  if (localStorage.getItem('wp-auto-fs') === '1') enterFs()
  if (!props.routeManaged) {
    try { history.pushState({ ...history.state, wpViewer: true }, ''); pushed = true; addEventListener('popstate', onPop) } catch { /* 不支援時維持原行為 */ }
  }
  poke()
})
onBeforeUnmount(() => {
  stopUpgrade()
  stop(); cancelAnimationFrame(wheelRaf); clearInterval(timer); clearTimeout(ui_.t); clearTimeout(tapT)
  document.removeEventListener('keydown', onKey); removeEventListener('resize', onResize)
  for (const im of pre.values()) im.src = ''
  pre.clear()
  if (srBusy.value) cancelUpscale()
  removeEventListener('popstate', onPop)
  if (pushed && !closing && history.state?.wpViewer) { closing = true; history.back() }
  for (const r of Object.values(aiRes)) URL.revokeObjectURL(r.url)
})
</script>

<style scoped>
.iv { position: fixed; inset: 0; z-index: 200; color: #eee; outline: none; touch-action: none; user-select: none; -webkit-user-select: none; overflow: hidden; overscroll-behavior: none; }
.track { position: absolute; inset: 0; will-change: transform; }
.slide { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; will-change: transform; }
.photo { width: 100vw; height: 100vh; height: 100dvh; object-fit: contain; transform-origin: center center; will-change: transform; backface-visibility: hidden; -webkit-touch-callout: none; }
.photo.cover { object-fit: cover; }
.center { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 20px; }
.loading { pointer-events: none; }
.ui { position: absolute; left: 0; right: 0; padding: 10px 12px; display: flex; align-items: center; gap: 8px; opacity: 1; transition: opacity .9s ease, transform .9s ease; }
.uioff .ui { opacity: 0; pointer-events: none; }
.uioff .ui.top { transform: translateY(-8px); } .uioff .ui.bottom { transform: translateY(8px); }
.top { top: 0; background: linear-gradient(#000b, #0000); padding-top: calc(10px + env(safe-area-inset-top)); }
.bottom { bottom: 0; flex-direction: column; align-items: stretch; gap: 6px; background: linear-gradient(#0000, #000c); padding-bottom: calc(12px + env(safe-area-inset-bottom)); }
.ttl { min-width: 0; } .name { font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 46vw; }
.tiny { font-size: 11px; }
.spacer { flex: 1; }
.meta { font-size: 12px; color: #bbb; text-align: center; }
.ctl { gap: 10px; align-items: center; }
.count { font-size: 14px; white-space: nowrap; }
.range { flex: 1; accent-color: var(--gold, #d4b46a); }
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
