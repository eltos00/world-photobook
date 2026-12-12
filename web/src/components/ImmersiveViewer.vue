<template>
  <div ref="root" class="iv" :class="{ uioff: !ui }" :style="viewportStyle" tabindex="0" aria-label="照片檢視器"
       @wheel="onWheel" @pointerdown="pDown" @pointermove="pMove" @pointerup="pUp" @pointercancel="pCancel">
    <div class="track" @contextmenu.prevent :style="{ transform: `translate3d(${trackX}px, ${pullY}px, 0)` }">
      <div v-for="s in slides" :key="s.i" class="slide" :style="{ transform: `translate3d(${s.off * (W + GAP)}px, 0, 0)` }">
        <div v-if="s.asset" v-decoded-image="s.asset.image" class="photo" :class="fit"
             :data-quality="s.asset.kind" :style="photoStyle(s)" />
        <div v-else-if="s.off === 0 && s.settled" class="center">
          <div class="muted" style="margin-bottom:12px">圖片暫時無法顯示</div>
          <a v-if="ui && currentSource.sourcePageUrl" class="btn primary ui-click" :href="currentSource.sourcePageUrl" target="_blank" rel="noopener noreferrer">前往原始頁面</a>
        </div>
      </div>
    </div>
    <span v-if="album && currentAsset" class="source-count" :style="sourceCountStyle"
          :title="sourceCountKnown ? '來源相簿' : `已取得 ${albumIndices.length} 張 · 總數未知`"
          :aria-label="sourceCountKnown ? `來源照片 ${innerIndex + 1} / ${sourceCountKnown}` : `來源照片 ${innerIndex + 1} · 已取得 ${albumIndices.length} 張 · 總數未知`">
      {{ sourceLoading ? '讀取中…' : `${innerIndex + 1} / ${sourceCountKnown || '?'}` }}
    </span>
    <div v-if="ui && !loaded && !currentFrame?.settled && !paging" class="center muted loading">載入中…</div>

    <div ref="topControls" class="ui top" :inert="!ui" @pointerdown.stop>
      <button class="icon-btn" aria-label="關閉" @click="close"><Icon name="close" /></button>
      <div class="ttl">
        <div class="name">{{ title || cur.title || '照片' }}</div>
        <div class="muted tiny">{{ subtitle || `${album ? '搜尋結果 ' : ''}${outerIndex + 1} / ${outerCount}` }}</div>
      </div>
      <span class="spacer" />
      <button v-for="a in actions || []" :key="a.key" class="chip" @click="emit('action', a.key, idx, cur)">{{ a.label }}</button>
      <button v-if="srAvail" class="chip" :class="{ on: aiOn && !!aiRes[idx], dim: !!srWhy }" :title="srWhy || 'AI 超高清：修復模糊與壓縮雜訊並放大（在你的裝置上處理，不上傳）'" @click="srClick">
        {{ srBusy ? '處理中' : aiRes[idx] && aiOn ? '切回來源圖' : 'AI 超高清' }}
      </button>
      <select v-model="fit" class="speed photo-fit" aria-label="照片適應方式">
        <option v-for="(label, mode) in photoFits" :key="mode" :value="mode">{{ label }}</option>
      </select>
      <button class="icon-btn manual-fullscreen" aria-label="切換瀏覽器原生全螢幕" @click="toggleFs"><Icon name="expand" /></button>
      <button class="icon-btn" :title="playing ? '暫停' : '幻燈片'" @click="playing = !playing"><Icon :name="playing ? 'pause' : 'play'" /></button>
      <select v-if="playing" v-model.number="speed" class="speed" aria-label="幻燈片速度">
        <option v-for="x in [2, 3, 4, 6, 8]" :key="x" :value="x">{{ x }} 秒</option>
      </select>
      <button class="chip" title="傳到手機相簿，用 vivo 的 AI 高清編輯" :disabled="sharing" @click="toPhoneEditor">{{ sharing ? '準備中' : 'vivo 編輯' }}</button>
      <button v-if="menu" class="icon-btn" title="選單" @click="emit('menu')"><Icon name="menu" /></button>
    </div>

    <div ref="bottomControls" class="ui bottom" :inert="!ui" @pointerdown.stop>
      <div v-if="album" class="source-footer">
        <div v-if="caption" class="source-copy" :class="{ expanded: captionOpen }" @wheel.stop>
          <button class="source-caption ui-click" :aria-expanded="captionOpen"
                  :title="caption.type === 'summary' ? '來源摘要' : undefined"
                  @click="captionOpen = !captionOpen">{{ caption.text }}</button>
        </div>
        <div class="source-tools-row">
          <PhotoPersonTools :key="currentPhotoId" inline :photo="cur" :visible="ui" :src="src" />
        </div>
      </div>
      <div class="meta">
        <span class="q" :class="qualityClass">{{ qualityLabel }}</span>
        <a v-if="origLink" class="chip openorig ui-click" :href="origLink" target="_blank" rel="noopener noreferrer" @pointerdown.stop>開啟原圖 ↗</a>
        <button v-if="!localOnly && cur.display === true && currentAsset?.kind === 'original' && !hugeBusy && !upg[idx]" class="chip" @click="tryUpgrade">尋找較大原圖</button>
        <span v-if="hugeStatus" class="muted small" role="status">{{ hugeStatus }}</span>
        <span v-if="shownDim"> · {{ shownDim }}</span><span v-else> · 解析度待確認</span>
        <details v-if="currentFrame?.failures.length" class="load-errors"><summary>載入紀錄</summary>
          <div v-for="failure in currentFrame.failures" :key="failure.url">{{ qualityNames[failure.kind] }} · {{ failure.reason === 'decode' ? '無法解碼' : failure.reason === 'timeout' ? '載入逾時' : '瀏覽器載入失敗' }}</div>
        </details>
        <span> · {{ Math.round(z.s * 100) }}%</span>
        <span v-if="album && !sourceCountKnown && !sourceLoading"> · 已取得 {{ albumIndices.length }} 張，總數未知</span>
        <span v-if="cur.author"> · 攝影：<a v-if="cur.author_url" :href="cur.author_url" target="_blank" rel="noopener noreferrer" class="gold">{{ cur.author }}</a><template v-else>{{ cur.author }}</template><template v-if="cur.engine === 'unsplash'"> on <a :href="'https://unsplash.com/?utm_source=world_photobook&utm_medium=referral'" target="_blank" rel="noopener noreferrer" class="gold">Unsplash</a></template><template v-else-if="cur.engine === 'pixabay'"> on Pixabay</template></span>
        <a v-if="licenseLink" class="gold" :href="licenseLink" target="_blank" rel="noopener noreferrer"> · 開放授權 ↗</a>
        <span v-else-if="cur.license"> · {{ cur.license }}</span>
        <a v-if="currentSource.sourcePageUrl" class="gold origin-page" :href="currentSource.sourcePageUrl" target="_blank" rel="noopener noreferrer"> · {{ album && onlySourcePreview ? '到原站看原圖' : '原始來源' }} ↗</a>
      </div>
      <div v-if="outerCount > 1" class="row ctl">
        <button class="icon-btn page-button" :aria-label="album ? '上一筆搜尋結果' : '上一張'" :disabled="outerIndex === 0" @click="turnOuter(-1)"><Icon name="chevronLeft" /></button>
        <span class="count">{{ album ? '搜尋結果 ' : '' }}{{ outerIndex + 1 }} / {{ outerCount }}</span>
        <input class="range" :aria-label="album ? '搜尋結果位置' : '照片位置'" type="range" min="0" :max="outerCount - 1" :value="outerIndex" @input="jumpOuter(Number(($event.target as HTMLInputElement).value))" />
        <button class="icon-btn page-button" :aria-label="album ? '下一筆搜尋結果' : '下一張'" :disabled="outerIndex === outerCount - 1" @click="turnOuter(1)"><Icon name="chevronRight" /></button>
      </div>
    </div>
    <div v-if="srMsg && ui" class="srbox ui-click" @pointerdown.stop>
      <span class="srtext">{{ srMsg }}</span>
      <details v-if="srDetail" class="srdetail"><summary>技術細節</summary>{{ srDetail }}</details>
      <div v-if="srPct >= 0" class="bar"><i :style="{ width: srPct + '%' }" /></div>
      <button v-if="srBusy" class="chip" @click="srCancel">取消</button>
      <button v-else class="chip" @click="srMsg = ''; srDetail = ''">關閉</button>
    </div>
    <PhotoPersonTools v-if="!localOnly && !album && !advancedPerson" :photo="cur" :visible="ui" :src="src"
      @advanced="advancedPerson=true" />
    <button v-if="advancedPerson && ui" class="return-person chip" @pointerdown.stop @click="advancedPerson=false">返回人物資料庫</button>
    <PersonaPanel v-if="advancedPerson && cur" :initially-open="true" :photo="cur" :src="src" :loaded="loaded" :visible="ui"
      :album-photos="sameAlbum ? photos : undefined" />
    <div v-if="ui"><slot /></div>
    <button v-if="!ui && !photoSettings.tap" class="viewer-wake ui-click" aria-label="顯示照片操作介面" @click="ui = true">⋯</button>
  </div>
</template>

<script setup lang="ts">
// 沉浸式檢視器：可切換工具列、1–10 倍縮放、慣性漂移與跟手翻頁。
import { androidNative, shareNativePhoto } from '../android/platform'
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, reactive, ref, shallowReactive, watch } from 'vue'
import Icon from './Icon.vue'
import PersonaPanel from './PersonaPanel.vue'
import PhotoPersonTools from '../people-catalog/PhotoPersonTools.vue'
import { findLarger } from '../hires'
import { cancelUpscale, corsBlocked, upscale } from '../sr'
import { findSr, saveSr } from '../srstore'
import { photoFits, photoSettings } from '../photo-browsing/preferences'
import { activePhotoViewers } from '../photo-browsing/fullscreen'
import { resolvePhotoSource, resolutionLabel, type PhotoKind } from '../photo-browsing/photo-source'
import { catalogOwner } from '../people-catalog/store'
import { sourceAlbums, restoreSourcePosition, saveSourcePosition, sourcePhotoId, sourceDigest, type SourceAlbum } from '../photo-browsing/source-album'
import { supportsPublicGallery, getPublicSourceGallery, cachedPublicGallery, cachePublicGallery, type PublicSourceGallery } from '../photo-browsing/public-source-gallery'
import { commonsSource, type CommonsSource } from '../photo-browsing/commons-source'
import { progressivePhotos, type DecodedPhoto } from '../photo-browsing/progressive-photo'

const props = defineProps<{ photos: any[]; start?: number; title?: string; subtitle?: string; autoplay?: boolean; menu?: boolean; actions?: { key: string; label: string }[]; sameAlbum?: boolean; routeManaged?: boolean; sourceMode?: boolean; localOnly?: boolean }>()
const emit = defineEmits<{ (e: 'close', idx: number): void; (e: 'index', idx: number): void; (e: 'menu'): void; (e: 'action', key: string, idx: number, photo: Record<string, unknown>): void; (e: 'controls', visible: boolean): void }>()

const GAP = 24
const MAX = 10
const root = ref<HTMLElement>()
const topControls = ref<HTMLElement>(), bottomControls = ref<HTMLElement>()
const controlHeights = reactive({ top: 0, bottom: 0 })
let controlObserver: ResizeObserver | undefined
const idx = ref(Math.min(Math.max(0, props.start || 0), Math.max(0, props.photos.length - 1)))
const grouped = computed(() => props.sourceMode ? sourceAlbums(props.photos) : undefined)
type LoadedGallery = { indices: number[]; data: PublicSourceGallery }
const loadedGalleries = shallowReactive(new Map<string, LoadedGallery>())
const sourceItems = shallowReactive(new Map<number, { photo: Record<string, unknown>; album: SourceAlbum }>())
let nextExtra = 0
function photoAt(index: number) { return sourceItems.get(index)?.photo || props.photos[index] }
const album = computed(() => sourceItems.get(idx.value)?.album || grouped.value?.byPhoto[idx.value])
const outerIndex = computed(() => album.value ? grouped.value!.list.indexOf(album.value) : idx.value)
const outerCount = computed(() => grouped.value?.list.length ?? props.photos.length)
const currentGallery = computed(() => album.value && loadedGalleries.get(album.value.id))
const albumIndices = computed(() => currentGallery.value?.indices || album.value?.indices || [])
const caption = computed(() => {
  const saved = album.value?.caption
  const fetched = currentGallery.value?.data.caption
  return saved?.type === 'post' ? saved : fetched || saved
})
const captionOpen = ref(false)
const verified = ref<CommonsSource>()
const sourceLoading = ref(false)
function installGallery(current: SourceAlbum, data: PublicSourceGallery) {
  if (loadedGalleries.has(current.id)) return
  const indices = data.photos.map(photo => {
    const existing = current.indices.find(index => sourcePhotoId(props.photos[index]) === photo.assetId)
    if (existing !== undefined) {
      sourceItems.set(existing, { photo: { ...props.photos[existing], ...photo, access: 'licensed', temp_display: false,
        targetPersonId: props.photos[existing].targetPersonId, searchSessionId: props.photos[existing].searchSessionId }, album: current })
      return existing
    }
    const index = props.photos.length + nextExtra++
    sourceItems.set(index, { photo, album: current })
    return index
  })
  const rest = current.indices.filter(index => !indices.includes(index))
  loadedGalleries.set(current.id, { indices: [...indices, ...rest], data: { ...data, complete: data.complete && !rest.length } })
}
watch(album, (current, _, cleanup) => {
  captionOpen.value = false
  verified.value = undefined
  sourceLoading.value = false
  if (!current || loadedGalleries.has(current.id)) return
  const source = props.photos[current.indices[0]]
  const isCommons = current.platform === 'commons.wikimedia.org'
  const page = resolvePhotoSource(source).sourcePageUrl
  if (isCommons ? current.indices.length !== 1 : !supportsPublicGallery(page)) return
  const key = sourceDigest(catalogOwner.value + ':' + current.id)
  const cached = !isCommons && sessionStorage.getItem('wp-private')!=='1' && cachedPublicGallery(key)
  if (cached) { installGallery(current, cached); return }
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 4500)
  cleanup(() => { controller.abort(); clearTimeout(timeout) })
  sourceLoading.value = true
  const request = isCommons ? commonsSource(source, controller.signal).then(result => {
    if (!controller.signal.aborted) verified.value = result
  }) : getPublicSourceGallery(page, controller.signal).then(result => {
    if (controller.signal.aborted || !result) return
    installGallery(current, result)
    if (sessionStorage.getItem('wp-private')!=='1') cachePublicGallery(key, result)
  })
  void request.catch(() => { /* API 不可用時維持已取得圖片與原站連結 */ }).finally(() => {
    clearTimeout(timeout)
    if (album.value === current) sourceLoading.value = false
  })
}, { immediate: true })
const sourceCountKnown = computed(() => verified.value?.count || (currentGallery.value?.data.complete ? albumIndices.value.length : undefined))
const innerIndex = computed(() => Math.max(0, albumIndices.value.indexOf(idx.value)))
function adjacent(step: number) {
  if (album.value) return albumIndices.value[innerIndex.value + step]
  const index = idx.value + step
  return index >= 0 && index < props.photos.length ? index : undefined
}
const cur = computed(() => photoAt(idx.value) || {})
const currentPhotoId = computed(() => sourcePhotoId(cur.value))
const W = ref(innerWidth), H = ref(innerHeight)
const z = reactive({ s: 1, x: 0, y: 0 })
const trackX = ref(0), pullY = ref(0)
const advancedPerson=ref(false)
watch(idx,()=>{advancedPerson.value=false})
const ui = ref(!!props.sourceMode || !!props.localOnly)
watch(ui, visible => emit('controls', visible))
const paging = ref(false)
const playing = ref(!!props.autoplay)
const speed = ref(Number(localStorage.getItem('wp-slide') || 4))
const fit = ref(photoSettings.fit)
const viewport=reactive({width:0,height:0,x:0,y:0})
const viewportStyle=computed(()=>viewport.width ? {
  '--photo-width':viewport.width+'px','--photo-height':viewport.height+'px',
  '--photo-left':viewport.x+'px','--photo-top':viewport.y+'px',
} : undefined)
const photoLoader=progressivePhotos()
const currentSource=computed(()=>resolvePhotoSource(cur.value))
const currentFrame=computed(()=>photoLoader.frames.get(idx.value))
const onlySourcePreview = computed(() => !verified.value && !currentSource.value.tiers.some(tier => tier.kind !== 'thumb'))
const baseSrc=computed(()=>currentFrame.value?.base?.url || '')
const vDecodedImage={
  mounted(el:HTMLElement,{value}:{value:HTMLImageElement}) { el.replaceChildren(value) },
  updated(el:HTMLElement,{value,oldValue}:{value:HTMLImageElement;oldValue:HTMLImageElement}) {
    if (value!==oldValue) el.replaceChildren(value)
  },
}
const upg = reactive<Record<number, { url: string; w: number; h: number }>>({})
const aiRes = reactive<Record<number, { url: string; w: number; h: number; scale: number; saved?: boolean }>>({})
// 修復過的照片（任何一次搜尋）都存在這支手機上：打開同一張就直接顯示，不必重新運算
const looked = new Set<number>()
let disposed=false
async function loadSaved(i: number) {
  if (looked.has(i) || aiRes[i]) return
  looked.add(i)
  const p = photoAt(i)
  if (!p || String(p.image_url || '').startsWith('blob:')) return
  const hit = await findSr(p)
  if (hit && !disposed && photoAt(i)===p && retained(i) && !aiRes[i]) aiRes[i] = { url: URL.createObjectURL(hit.blob), w: hit.w, h: hit.h, scale: 4, saved: true }
}
const aiOn = ref(false)
const srBusy = ref(false), srMsg = ref(''), srPct = ref(-1), srDetail = ref('')
const hugeBusy=ref(false), hugeStatus=ref('')
let upgradeJob:{stop:boolean}|undefined
const wantedExtra=computed(()=>{
  if (aiOn.value && aiRes[idx.value]) return {url:aiRes[idx.value].url,kind:'ai'} as const
  if (upg[idx.value]) return {url:upg[idx.value].url,kind:'high'} as const
})
const currentAsset=computed(()=>currentFrame.value?.extra || currentFrame.value?.base)
const src=computed(()=>currentAsset.value?.url || '')
const loaded=computed(()=>!!currentAsset.value)
const nat=computed(()=>({w:currentAsset.value?.width || 0,h:currentAsset.value?.height || 0}))
const qualityNames:Record<PhotoKind,string>={original:'原圖',high:'高解析度',preview:'預覽圖',thumb:'縮圖',ai:'AI 超高清'}
const qualityLabel=computed(()=>{
  const asset=currentAsset.value
  if (!asset) return currentFrame.value?.settled ? '圖片未載入' : '載入中'
  const resolution=resolutionLabel(asset.width,asset.height)
  return qualityNames[asset.kind]+(resolution ? ' · '+resolution : '')
})
const qualityClass=computed(()=>currentAsset.value?.kind || 'none')
const licenseLink=computed(()=>typeof cur.value.license==='string' && /^https:\/\/creativecommons\.org\//i.test(cur.value.license) ? cur.value.license : '')
const origLink=computed(()=>props.localOnly || cur.value.age_review==='pending' || cur.value.age_review==='rejected' ? '' : currentSource.value.originLink)
const shownDim=computed(()=>nat.value.w ? `${nat.value.w}×${nat.value.h}` : '')
const srAvail=computed(()=>!!baseSrc.value && (!props.sourceMode || !onlySourcePreview.value))
const srWhy=computed(()=>{
  const u=baseSrc.value
  if (corsBlocked(u) && (!cur.value.thumb_url || corsBlocked(cur.value.thumb_url))) return '此來源無法讀取圖片資料供 AI 處理'
  if (nat.value.w && Math.max(nat.value.w,nat.value.h)>=4096 && !aiRes[idx.value]) return '已達超高畫質'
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
  if (hugeBusy.value || cur.value.display!==true || currentAsset.value?.kind!=='original' ||
      upg[i] || aiRes[i] || !nat.value.w) {
    hugeStatus.value='目前沒有可探查的原圖來源'
    return
  }
  const request={stop:false}; upgradeJob=request
  hugeBusy.value=true
  hugeStatus.value='正在探查較大原圖'
  try {
    const result=await findLarger(source,nat.value.w,request)
    if (request.stop || idx.value!==i) return
    if (result) upg[i]=result
    hugeStatus.value=result?'已找到較大版本':'未找到較大的公開版本'
  } finally { if (upgradeJob===request) hugeBusy.value=false }
}
async function srClick() {
  const i = idx.value
  const photo = cur.value
  const edge = Math.max(nat.value.w, nat.value.h)
  if (srBusy.value) return
  if (aiRes[i]) { aiOn.value = !aiOn.value; return }
  if (srWhy.value) { srMsg.value = srWhy.value; srPct.value = -1; return }
  if (!nat.value.w) { srMsg.value = '圖片尚未載入完成'; return }
  srBusy.value = true; srPct.value = 0; srDetail.value = ''; srMsg.value = '準備 AI 超高清…'
  try {
    const prog = (m: any) => {
      if (disposed || cur.value !== photo) return
      if (m.type === 'download') { srMsg.value = `${m.cached ? '從手機載入 AI 模型（已下載過，不耗流量）' : '第一次使用，下載 AI 模型（之後不用再下載）'} ${m.total ? Math.round(m.loaded / m.total * 100) + '%' : ''}`; srPct.value = m.total ? Math.round(m.loaded / m.total * 100) : 0 }
      else if (m.type === 'stage') srMsg.value = m.text
      else if (m.type === 'progress') { srPct.value = Math.round(m.done / m.total * 100); srMsg.value = `AI 超高清修復中 ${m.done}／${m.total} 塊${m.eta ? `，約剩 ${m.eta} 秒` : ''}` }
    }
    const first = upg[i]?.url || baseSrc.value
    // 超高清：強力修復模型（先縮到長邊 1024 再放大 4 倍修復，輸出最高約 4096px）；失敗時自動改用快速模型
    const run = async (u: string) => {
      try { return await upscale(u, 'x4', prog, true) }
      catch (e: any) {
        if (e.kind !== 'model' || disposed || cur.value !== photo) throw e
        srMsg.value = '強力模型無法在這支手機執行，改用快速模型…'
        return await upscale(u, edge <= 700 ? 'x4' : 'x2', prog)
      }
    }
    let r
    try { r = await run(first) }
    catch (e: any) {
      // 原站不允許讀取圖片資料時，改用來源縮圖
      const th = photo.thumb_url
      if (e.kind !== 'cors' || !th || th === first || disposed || cur.value !== photo) throw e
      srMsg.value = '原站不允許讀取，改用來源縮圖做 AI 超高清…'
      r = await run(th)
    }
    if (!disposed) saveSr(photo, r.blob, r.w, r.h)
    if (disposed || cur.value !== photo) { URL.revokeObjectURL(r.url); return }
    aiRes[i] = { url: r.url, w: r.w, h: r.h, scale: 4, saved: true }; aiOn.value = true
    srMsg.value = '已完成，並收錄到「AI 超高清相簿」（收藏 → AI 超高清相簿）'
    srPct.value = -1
    setTimeout(() => { if (!srBusy.value && srMsg.value.startsWith('已完成')) srMsg.value = '' }, 3500)
  } catch (e: any) {
    if (disposed || cur.value !== photo) return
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
  if (androidNative && p.download_allowed!==true && p.download_allowed!==1 && !String(p.image_url||'').startsWith('blob:')) {
    sharing.value=false
    srMsg.value='這張照片的來源尚未確認匯出授權。'
    srPct.value=-1
    return
  }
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
  if(androidNative){
    try{await shareNativePhoto(file);srMsg.value='已開啟 Android 分享選單。'}
    catch{srMsg.value='Android 無法分享這個圖片檔案。'}
    srPct.value=-1
    return
  }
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
function retained(index: number) {
  return index === idx.value || index === adjacent(-1) || index === adjacent(1)
}
const neighbors=computed(()=>[0,-1,1].flatMap(off=>{
  const index=off ? adjacent(off) : idx.value
  if (index===undefined) return []
  const p=photoAt(index)
  if (!p) return []
  const tiers=resolvePhotoSource(p).tiers
  const variants=off===0 ? verified.value?.tiers || [] : []
  // 維持原圖優先，補上官方高解析版本並保留搜尋縮圖作為備援。
  const merged=[...tiers.filter(tier=>tier.kind==='original'),...variants,...tiers.filter(tier=>tier.kind!=='original')]
  return [{index,off,p,tiers:merged.filter((tier,i)=>merged.findIndex(item=>item.url===tier.url)===i)}]
}))
const slides=computed(()=>neighbors.value.map(({index,off,p})=>{
  const frame=photoLoader.frames.get(index)
  return {i:index,off,p,asset:off===0 ? currentAsset.value : frame?.base,settled:frame?.settled}
}))
function syncPhotos() {
  photoLoader.sync(neighbors.value,idx.value)
}
watch(neighbors,syncPhotos,{immediate:true})
watch([idx,wantedExtra],([i,tier],[last])=>{
  if (last!==i) photoLoader.enhance(last)
  photoLoader.enhance(i,tier)
},{flush:'post'})
watch(idx, i=>{ void loadSaved(i) },{immediate:true})
watch(idx, () => {
  if (!album.value) hideForChange()
  if (album.value && sessionStorage.getItem('wp-private')!=='1') saveSourcePosition(album.value, cur.value, catalogOwner.value)
  stopUpgrade(); clearTap(); aiOn.value=false
  for (const [index,result] of Object.entries(aiRes)) if (!retained(Number(index))) {
    URL.revokeObjectURL(result.url); delete aiRes[Number(index)]
  }
  for (const index of looked) if (!retained(index)) looked.delete(index)
  Object.assign(z, { s: 1, x: 0, y: 0 })
  srMsg.value = ''; hugeStatus.value = ''
  emit('index', idx.value < props.photos.length ? idx.value : album.value?.indices[0] ?? 0)
})

function hideForChange() { ui.value=false }

// ---------------------------------------------------------------- 幾何
const sourceFit = computed(() => !!album.value && fit.value === 'contain')
const photoHeight = computed(() => sourceFit.value ?
  H.value - Math.min(controlHeights.top, H.value * .18) - Math.min(controlHeights.bottom, H.value * .32) : H.value)
const photoCenterY = computed(() => sourceFit.value ? Math.min(controlHeights.top, H.value * .18) + photoHeight.value / 2 : H.value / 2)
function contentSize() {
  const nw = nat.value.w || currentSource.value.imageWidth || W.value, nh = nat.value.h || currentSource.value.imageHeight || H.value
  const k = fit.value === 'cover' ? Math.max(W.value / nw, H.value / nh) : fit.value === 'original' ? 1 :
    fit.value === 'pixel' ? 1 / dpr.value : Math.min(W.value / nw, photoHeight.value / nh)
  return { cw: nw * k, ch: nh * k }
}
function bounds(s = z.s) {
  const { cw, ch } = contentSize()
  return { mx: Math.max(0, (cw * s - W.value) / 2), my: Math.max(0, (ch * s - photoHeight.value) / 2) }
}
const rubber = (over: number, dim: number) => Math.sign(over) * (1 - 1 / ((Math.abs(over) * 0.55) / dim + 1)) * dim
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
function zoomAt(s: number, cx: number, cy: number) {
  const ox = cx - viewport.x - W.value / 2, oy = cy - viewport.y - photoCenterY.value
  z.x = ox - ((ox - z.x) * s) / z.s
  z.y = oy - ((oy - z.y) * s) / z.s
  z.s = s
}
const dpr = ref(devicePixelRatio || 1)
const sourceCountStyle = computed(() => {
  const { cw, ch } = contentSize()
  const right = W.value / 2 + cw * z.s / 2 + z.x + trackX.value
  const bottom = photoCenterY.value + ch * z.s / 2 + z.y + pullY.value
  return { right: `max(${Math.max(0, W.value - right) + 10}px, env(safe-area-inset-right))`,
    bottom: `max(${Math.max(0, H.value - bottom) + 10}px, calc(env(safe-area-inset-bottom) + 10px))` }
})
const intrinsicFit = computed(() => fit.value === 'original' || fit.value === 'pixel')
function isPannable() {
  const box = bounds()
  return z.s > 1.01 || (intrinsicFit.value && (box.mx > 1 || box.my > 1))
}
function photoStyle(slide: { asset?: DecodedPhoto; off: number }) {
  const shift = photoCenterY.value - H.value / 2
  const transform = slide.off === 0 ? `translate3d(${z.x}px, ${z.y + shift}px, 0) scale(${z.s})` : `translateY(${shift}px)`
  if (sourceFit.value) return { transform, height: photoHeight.value + 'px' }
  const size=slide.asset
  if (!intrinsicFit.value || !size?.width || !size.height) return { transform }
  const ratio = fit.value === 'pixel' ? dpr.value : 1
  return { transform, width: size.width / ratio + 'px', height: size.height / ratio + 'px' }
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
  const n = adjacent(d)
  if (n === undefined) {
    if (playing.value && d > 0) {
      const first = album.value ? albumIndices.value[0] : 0
      if (first !== idx.value) { jump(first); return }
    }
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
function jump(n: number) { stop(); paging.value = false; trackX.value = 0; pullY.value = 0; idx.value = sourceItems.has(n) ? n : clamp(n, 0, props.photos.length - 1) }
function jumpOuter(position: number) {
  if (!grouped.value) return jump(position)
  const next = grouped.value.list[position]
  if (!next || next === album.value) return
  const cache = sessionStorage.getItem('wp-private')!=='1' && cachedPublicGallery(sourceDigest(catalogOwner.value + ':' + next.id))
  if (cache) installGallery(next, cache)
  const indices = loadedGalleries.get(next.id)?.indices || next.indices
  jump(sessionStorage.getItem('wp-private')==='1' ? indices[0] : restoreSourcePosition(next, indices, photoAt, catalogOwner.value))
}
function turnOuter(step: number) {
  if (album.value) jumpOuter(outerIndex.value + step)
  else page(step)
}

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
    const px = (pinch.mx - viewport.x - W.value / 2 - pinch.zx) / pinch.s, py = (pinch.my - viewport.y - photoCenterY.value - pinch.zy) / pinch.s
    z.s = s; z.x = t.mx - viewport.x - W.value / 2 - px * s; z.y = t.my - viewport.y - photoCenterY.value - py * s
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
    if (Math.abs(dx)>12) hideForChange()
    const edge = adjacent(dx > 0 ? -1 : 1) === undefined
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
      if ((dx < -W.value * 0.18 || vx < -0.35) && adjacent(1) !== undefined) page(1, vx)
      else if ((dx > W.value * 0.18 || vx > 0.35) && adjacent(-1) !== undefined) page(-1, vx)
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
      const s1 = 3, ox = e.clientX - viewport.x - W.value / 2, oy = e.clientY - viewport.y - photoCenterY.value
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
  if (k !== 'Escape' && (e.target as HTMLElement)?.closest?.('.ui-click, input, select, textarea')) return
  if (k === 'ArrowRight' || k === 'PageDown' || k === 'AudioVolumeDown' || k === 'VolumeDown') { e.preventDefault(); page(1) }
  else if (k === 'ArrowLeft' || k === 'PageUp' || k === 'AudioVolumeUp' || k === 'VolumeUp') { e.preventDefault(); page(-1) }
  else if (k === 'Escape') close()
  else if (k === 'h' || k === 'H' || (k === 'Enter' && e.target === root.value)) ui.value = !ui.value
  else if (k === ' ') { e.preventDefault(); playing.value = !playing.value }
  else if (k === '+' || k === '=') { zoomAt(Math.min(MAX, z.s * 1.3), viewport.x + W.value / 2, viewport.y + photoCenterY.value); settle(0) }
  else if (k === '-') { zoomAt(Math.max(1, z.s / 1.3), viewport.x + W.value / 2, viewport.y + photoCenterY.value); settle(0) }
  else if (k === '0') { stop(); Object.assign(z, { s: 1, x: 0, y: 0 }) }
}

function toggleFs() {
  const element=root.value
  if (!element) return
  if (document.fullscreenElement===element) void document.exitFullscreen().catch(()=>{})
  else if (!document.fullscreenElement && element.requestFullscreen) void element.requestFullscreen().catch(()=>{})
}
// 手機「返回」鍵：先關閉照片檢視，而不是離開整個搜尋頁（開啟時多推一筆同網址的歷史紀錄）
let pushed = false, closing = false
function onPop() { if (closing) return; pushed = false; close() }
function close() {
  if (closing) return
  closing = true
  playing.value = false
  if (document.fullscreenElement===root.value) void document.exitFullscreen().catch(() => {})
  removeEventListener('popstate', onPop)
  if (pushed && history.state?.wpViewer) history.back()
  emit('close', idx.value)
}
function onResize() {
  const visual=window.visualViewport
  Object.assign(viewport,{width:visual?.width || innerWidth,height:visual?.height || innerHeight,x:visual?.offsetLeft || 0,y:visual?.offsetTop || 0})
  if (W.value===viewport.width && H.value===viewport.height && dpr.value===(devicePixelRatio || 1)) return
  W.value = viewport.width; H.value = viewport.height; dpr.value = devicePixelRatio || 1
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
  if (props.sourceMode && topControls.value && bottomControls.value) {
    const measure = () => {
      controlHeights.top = topControls.value?.offsetHeight || 0
      controlHeights.bottom = bottomControls.value?.offsetHeight || 0
    }
    measure()
    controlObserver = new ResizeObserver(measure)
    controlObserver.observe(topControls.value)
    controlObserver.observe(bottomControls.value)
  }
  document.addEventListener('keydown', onKey)
  addEventListener('resize', onResize)
  window.visualViewport?.addEventListener('resize',onResize)
  window.visualViewport?.addEventListener('scroll',onResize)
  syncPhotos()
}
function deactivate() {
  if (!active) return
  active = false
  activePhotoViewers.value--
  if (document.fullscreenElement===root.value) void document.exitFullscreen().catch(()=>{})
  window.visualViewport?.removeEventListener('resize',onResize)
  window.visualViewport?.removeEventListener('scroll',onResize)
  photoLoader.clear()
  controlObserver?.disconnect()
  document.removeEventListener('keydown', onKey); removeEventListener('resize', onResize)
}
onMounted(() => {
  if (album.value && idx.value === album.value.indices[0] && sessionStorage.getItem('wp-private')!=='1') {
    const saved = restoreSourcePosition(album.value, albumIndices.value, photoAt, catalogOwner.value)
    if (saved !== idx.value) jump(saved)
  }
  activate()
  if (!props.routeManaged) {
    try { history.pushState({ ...history.state, wpViewer: true }, ''); pushed = true; addEventListener('popstate', onPop) } catch { /* 不支援時維持原行為 */ }
  }
})
onActivated(activate)
onDeactivated(() => { deactivate(); ui.value = false; pushed = false; removeEventListener('popstate', onPop) })
onBeforeUnmount(() => {
  disposed=true
  deactivate()
  stopUpgrade()
  stop(); cancelAnimationFrame(wheelRaf); clearInterval(timer); clearTap()
  if (srBusy.value) cancelUpscale()
  removeEventListener('popstate', onPop)
  if (pushed && !closing && history.state?.wpViewer) { closing = true; history.back() }
  for (const r of Object.values(aiRes)) URL.revokeObjectURL(r.url)
})
</script>

<style scoped>
.iv { position: fixed; inset: 0; inset: var(--photo-top, 0px) auto auto var(--photo-left, 0px); width: 100vw; width: var(--photo-width, 100dvw); height: 100vh; height: var(--photo-height, 100dvh); z-index: 200; background: #000; color: #eee; outline: none; user-select: none; -webkit-user-select: none; overflow: hidden; overscroll-behavior: none; }
:global(body:has(.iv)) { overflow: hidden; }
.track { touch-action:none; position: absolute; inset: 0; will-change: transform; }
.slide { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; will-change: transform; }
.photo { flex: none; width: 100%; height: 100%; object-fit: contain; transform-origin: center center; will-change: transform; backface-visibility: hidden; -webkit-touch-callout: none; }
.photo :deep(img) { display:block; width:100%; height:100%; object-fit:contain; }
.photo.cover :deep(img) { object-fit:cover; }
.load-errors { display:inline-block; margin-inline:6px; }
.center { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 20px; }
.loading { pointer-events: none; }
.center.ui-click { touch-action: manipulation; }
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
.source-count { position:absolute; z-index:2; border-radius:12px; padding:3px 8px; background:#000a; color:#fff3d8; font-size:12px; font-variant-numeric:tabular-nums; pointer-events:none; }
.source-tools-row { min-height:44px; }
.source-footer { display:flex; flex-direction:column; align-items:stretch; gap:2px; }
.source-copy { touch-action:pan-y; }
.source-copy.expanded { max-height:min(24dvh,12rem); overflow:auto; overscroll-behavior:contain; }
.source-caption { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden; background:none; color:#eee3cf; border:0; text-align:left; padding:0 3px; width:100%; white-space:pre-wrap; overflow-wrap:anywhere; font:inherit; font-size:13px; line-height:1.45; cursor:pointer; touch-action:pan-y; }
.expanded .source-caption { display:block; }
.page-button { flex: none; }
.photo-fit { min-height: 34px; max-width: 9em; }
.viewer-wake { position: absolute; right: max(8px, env(safe-area-inset-right)); bottom: max(5px, env(safe-area-inset-bottom)); min-width: 44px; min-height: 36px; color: #c9a65b; background: #111; border: 0; border-radius: 20px; }
@media (max-width: 480px) { .top .ttl { flex: 1; } .top .spacer { display: none; } }
@media (prefers-reduced-motion: reduce) { .ui { transition: none; } }
.q.original, .q.high { color: #9be59b; } .q.preview { color: #e5d79b; } .q.thumb { color: #e5a59b; }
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
.return-person{position:absolute;top:calc(65px + env(safe-area-inset-top));right:10px;z-index:16}
</style>
