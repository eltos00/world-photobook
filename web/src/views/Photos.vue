<template>
  <div class="page photos">
    <div class="head gallery-chrome">
      <h1 class="serif">攝影作品</h1>
      <div class="muted small">不需要知道模特兒姓名：依主題、攝影活動與來源自動整理。照片皆從原站即時載入，不下載保存。</div>
    </div>

    <div class="bar gallery-chrome">
      <input v-model="q" class="input" placeholder="關鍵字（例如 fashion show、水着、品牌名稱）" @keydown.enter="reload" />
      <button class="btn primary small" @click="reload">篩選</button>
    </div>
    <div class="chips gallery-chrome">
      <button v-for="t in THEMES" :key="t.key" class="chip" :class="{ on: theme === t.key }" @click="theme = t.key; reload()">{{ t.label }}</button>
    </div>
    <div class="row filters gallery-chrome">
      <select v-model="country" class="input small" @change="reload">
        <option value="">全部國家</option>
        <option v-for="c in COUNTRIES" :key="c[0]" :value="c[0]">{{ c[1] }}</option>
      </select>
      <select v-model.number="res" class="input small" @change="reload">
        <option :value="0">全部畫質</option>
        <option :value="1280">720p 以上</option>
        <option :value="1920">1080p 以上</option>
        <option :value="2560">2K 以上</option>
        <option :value="3840">4K 以上</option>
        <option :value="-1">解析度待確認</option>
      </select>
      <select v-model="sort" class="input small" @change="reload">
        <option value="relevance">相關度</option>
        <option value="resolution">解析度</option>
        <option value="newest">最新收錄</option>
      </select>
      <span class="spacer" />
      <div class="seg">
        <button :class="{ on: view === 'feed' }" @click="setView('feed')">瀑布流</button>
        <button :class="{ on: view === 'albums' }" @click="setView('albums')">寫真集</button>
      </div>
    </div>

    <div v-if="group" class="groupbar gallery-chrome">
      <span>寫真集：<b>{{ groupTitle || '主題精選' }}</b> · {{ total }} 張</span>
      <button class="btn small primary" :disabled="!photos.length" @click="open(0)">開始瀏覽</button>
      <button class="btn small" @click="group = ''; groupTitle = ''; reload()">返回全部</button>
    </div>

    <div class="row status muted small gallery-chrome">
      <span>{{ loading ? '載入中…' : view === 'feed' ? `共 ${total} 張` : `共 ${groups.length} 本自動寫真集` }}</span>
      <router-link v-if="pendingAge" to="/check" class="gold"> · 另有 {{ pendingAge }} 張待你審核（不確定的照片不會自動判定）</router-link>
      <span class="spacer" />
      <router-link class="btn small primary" :to="{ path: '/brave', query: q ? { q } : {} }">Brave 全網圖片搜尋</router-link>
      <button class="btn small" :disabled="searching" @click="searchMore">{{ searching ? '搜尋中…' : '自動搜尋更多' }}</button>
    </div>
    <div v-if="searchMsg" class="notice small">{{ searchMsg }}</div>
    <div v-if="justFound.length" class="found">
      <div class="muted small">剛搜尋到的照片（點擊預覽；標「待審」的要到待審核區判定後才會出現在下方）</div>
      <div class="strip">
        <button v-for="(p, i) in justFound" :key="p.id" class="ph" @click="previewList = justFound; open(i, true)">
          <img :src="(p.thumb_url || '').replace(/\/\d+px-/, '/250px-')" loading="lazy" referrerpolicy="no-referrer" alt="" />
          <span v-if="p.review_state === 'queued'" class="tag">待審</span>
        </button>
      </div>
    </div>

    <div v-if="view === 'feed' || group" class="masonry" data-photo-wall>
      <button v-for="(p, i) in photos" :key="p.id" class="tile" @click="open(i)">
        <img :src="thumb(p)" loading="lazy" referrerpolicy="no-referrer" :alt="p.title" @load="thumbSize.record(thumb(p),$event)" :style="{ aspectRatio: p.width && p.height ? `${p.width}/${p.height}` : '3/4' }" @error="($event.target as HTMLImageElement).style.visibility = 'hidden'" />
        <span class="badge gallery-chrome" :class="p.display ? 'a' : 'c'">{{ p.display ? '站內' : '原站' }}</span>
        <span class="res gallery-chrome">{{ thumbSize.label(thumb(p)) || '待確認' }}</span>
      </button>
    </div>
    <div v-if="(view === 'feed' || group) && photos.length < total" class="more">
      <button class="btn" :disabled="loading" @click="loadMore">載入更多</button>
    </div>

    <div v-if="view === 'albums' && !group" class="albums">
      <button v-for="g in groups" :key="g.group_key" class="album" @click="openGroup(g)">
        <img :src="g.cover" loading="lazy" referrerpolicy="no-referrer" alt="" />
        <div class="info">
          <div class="t">{{ groupName(g) }}</div>
          <div class="muted small">{{ g.count }} 張 · 高解析 {{ g.hires }} 張 · {{ g.kind === 'ev' ? '同一攝影活動' : g.kind === 'ph' ? '同一攝影師系列' : '主題精選' }}</div>
          <div class="muted tiny">系統自動整理，非官方出版品</div>
        </div>
      </button>
      <div v-if="!loading && !groups.length" class="muted">目前沒有可整理的寫真集（每本至少 3 張）。</div>
    </div>

    <ImmersiveViewer v-if="viewerOpen" :photos="previewMode ? previewList : photos" :start="viewerStart" @close="viewerOpen = false" @index="onViewerIndex" />
  </div>
</template>

<script setup lang="ts">
import { thumbnailResolutions } from '../photo-browsing/thumbnail-resolution'
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import ImmersiveViewer from '../components/ImmersiveViewer.vue'
import { braveImageBatch } from '../photo-browsing/image-search-service'
import { normalizeSearchImage, searchViewerPhoto } from '../photo-browsing/search-result'
import { get, searchEngine } from '../api'

defineOptions({ name: 'Photos' })
const THEMES = [
  { key: '', label: '全部' }, { key: 'lingerie', label: '內衣品牌' }, { key: 'bikini', label: '比基尼' }, { key: 'swimsuit', label: '泳裝' },
  { key: 'fashion', label: '時尚攝影' }, { key: 'gravure', label: '寫真偶像' }, { key: 'race_queen', label: '賽車模特' }, { key: 'beach', label: '海灘度假' },
]
const COUNTRIES = [['tw', '台灣'], ['jp', '日本'], ['kr', '韓國'], ['hk', '香港'], ['cn', '中國'], ['th', '泰國'], ['us', '美國'], ['br', '巴西'], ['gb', '英國'], ['fr', '法國']]
const route = useRoute()
const router = useRouter()
const q = ref(String(route.query.q || ''))
const theme = ref(String(route.query.theme || ''))
const country = ref(String(route.query.country || ''))
const res = ref(Number(route.query.res || 0))
const sort = ref(String(route.query.sort || 'relevance'))
const view = ref<'feed' | 'albums'>((route.query.view as any) || 'feed')
const group = ref(String(route.query.group || ''))
const groupTitle = ref(String(route.query.gt || ''))
const photos = ref<any[]>([])
const groups = ref<any[]>([])
const total = ref(0)
const pendingAge = ref(0)
const loading = ref(false)
const searching = ref(false)
const searchMsg = ref('')
const viewerOpen = ref(false)
const viewerStart = ref(0)
const PAGE = 60

function thumb(p: any) { return (p.thumb_url || p.preview_url || '').replace(/\/\d+px-/, '/330px-') || p.thumb_url }
const thumbSize=thumbnailResolutions()
function groupName(g: any) {
  if (g.title) return g.title
  const t = THEMES.find((x) => x.key === g.theme)?.label || '攝影'
  const c = COUNTRIES.find((x) => x[0] === g.country)?.[1] || '全球'
  return `${c}${t}精選`
}
function sync() {
  router.replace({ query: { q: q.value || undefined, theme: theme.value || undefined, country: country.value || undefined, res: res.value || undefined,
    sort: sort.value !== 'relevance' ? sort.value : undefined, view: view.value !== 'feed' ? view.value : undefined, group: group.value || undefined, gt: groupTitle.value || undefined } })
}
async function fetchFeed(off: number) {
  return get('/photos/feed', { q: q.value, theme: theme.value, country: country.value, res: res.value, sort: sort.value, off, lim: PAGE, group: group.value })
}
async function reload() {
  sync()
  loading.value = true
  try {
    if (view.value === 'albums' && !group.value) {
      groups.value = (await get('/photos/groups', { theme: theme.value, country: country.value })).items
    } else {
      const r = await fetchFeed(0)
      photos.value = r.photos; total.value = r.total; pendingAge.value = r.queued
    }
    const r2 = view.value === 'albums' && !group.value ? await fetchFeed(0) : null
    pendingAge.value = (r2 || { queued: pendingAge.value }).queued
  } finally { loading.value = false }
}
async function loadMore() {
  loading.value = true
  try { const r = await fetchFeed(photos.value.length); photos.value.push(...r.photos); total.value = r.total; pendingAge.value = r.queued } finally { loading.value = false }
}
function setView(v: 'feed' | 'albums') { view.value = v; group.value = ''; groupTitle.value = ''; reload() }
function openGroup(g: any) { group.value = g.group_key; groupTitle.value = groupName(g); reload() }
const justFound = ref<any[]>([])
const previewList = ref<any[]>([])
const previewMode = ref(false)
function open(i: number, preview = false) { previewMode.value = preview; viewerStart.value = i; viewerOpen.value = true }
async function onViewerIndex(i: number) { if (previewMode.value) return; if (i >= photos.value.length - 3 && photos.value.length < total.value && !loading.value) await loadMore() }
async function searchMore() {
  searching.value = true; searchMsg.value = ''
  if (q.value.trim()) {
    justFound.value=[]
    try {
      const batch=await braveImageBatch({q:q.value.trim(),region:country.value,count:50})
      if (!batch.ok) throw new Error(batch.error || 'Brave 圖片搜尋暫不可用')
      const unique=new Map()
      for (const row of batch.items) {
        const image=normalizeSearchImage(row)
        if (image && (res.value===-1 ? !image.width || !image.height : !res.value || !image.width || !image.height || Math.max(image.width,image.height)>=res.value))
          unique.set(image.assetId,searchViewerPhoto(image))
      }
      justFound.value=[...unique.values()]
      searchMsg.value=justFound.value.length ? `找到 ${justFound.value.length} 張搜尋縮圖` : '圖片搜尋未回傳可顯示的照片'
    } catch (error) { searchMsg.value=(error as Error).message }
    finally { searching.value=false }
    return
  }
  const since = new Date(Date.now() - 5000).toISOString()
  const poll = window.setInterval(async () => { try { justFound.value = (await get('/discovery/found', { since })).items.map((p: any) => ({ ...p, display: p.display_allowed })) } catch { /* 略過 */ } }, 4000)
  try {
    const r = await searchEngine('engine_search', { country: country.value || 'global', theme: theme.value || 'swimsuit', depth: 'deep', target: 100, label: '網站：自動搜尋更多' })
    const t = r.totals || {}
    searchMsg.value = `找到 ${t.candidates || 0} 張候選、去重後 ${t.deduped || 0} 張，可瀏覽 ${t.visible ?? '—'} 張（高解析 ${t.hires_1080 || 0} 張），耗時 ${Math.round((r.elapsed_ms || 0) / 1000)} 秒。` +
      (Object.keys(r.excluded || {}).length ? ' 排除：' + Object.entries(r.excluded).map(([k, v]) => `${k} ${v}`).join('、') : '')
    await reload()
  } catch (e: any) { searchMsg.value = '搜尋失敗：' + e.message } finally {
    clearInterval(poll); searching.value = false
    try { justFound.value = (await get('/discovery/found', { since })).items.map((p: any) => ({ ...p, display: p.display_allowed })) } catch { /* 略過 */ }
  }
}
onMounted(reload)
</script>

<style scoped>
.photos { padding-bottom: 100px; }
.head h1 { margin: 0 0 4px; }
.small { font-size: 13px; } .tiny { font-size: 11px; }
.bar { display: flex; gap: 8px; margin: 14px 0 8px; }
.bar .input { flex: 1; }
.chips { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 6px; }
.chip { white-space: nowrap; padding: 6px 12px; border-radius: 999px; border: 1px solid var(--line, #333); background: transparent; color: inherit; }
.chip.on { border-color: var(--gold, #d4b46a); color: var(--gold, #d4b46a); }
.filters { gap: 8px; flex-wrap: wrap; align-items: center; margin: 6px 0; }
.input.small { padding: 6px 8px; font-size: 13px; }
.spacer { flex: 1; }
.seg { display: inline-flex; border: 1px solid var(--line, #333); border-radius: 999px; overflow: hidden; }
.seg button { background: transparent; border: 0; color: inherit; padding: 6px 14px; }
.seg button.on { background: var(--gold, #d4b46a); color: #111; }
.status { gap: 6px; align-items: center; margin: 8px 0; flex-wrap: wrap; }
.notice { padding: 8px 12px; border: 1px solid var(--line, #333); border-radius: 10px; margin-bottom: 10px; }
.groupbar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin: 8px 0; }
.masonry { columns: 2 160px; column-gap: 8px; }
@media (min-width: 900px) { .masonry { columns: 4 200px; } }
.tile { position: relative; display: block; width: 100%; margin: 0 0 8px; padding: 0; border: 0; background: #1a1a1d; border-radius: 10px; overflow: hidden; break-inside: avoid; cursor: zoom-in; }
.tile img { display: block; width: 100%; height: auto; object-fit: cover; }
.badge, .res { position: absolute; font-size: 11px; padding: 2px 6px; border-radius: 6px; background: #000a; color: #eee; }
.badge { top: 6px; left: 6px; } .badge.a { color: #9be59b; } .badge.c { color: #e5c99b; }
.res { bottom: 6px; right: 6px; }
.found { display: grid; gap: 6px; margin-bottom: 12px; }
.strip { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 4px; }
.ph { position: relative; flex: 0 0 auto; width: 84px; height: 112px; padding: 0; border: 0; border-radius: 8px; overflow: hidden; background: #1a1a1d; }
.ph img { width: 100%; height: 100%; object-fit: cover; display: block; }
.ph .tag { position: absolute; left: 4px; top: 4px; font-size: 10px; padding: 1px 5px; border-radius: 5px; background: #000b; color: #e5c99b; }
.more { text-align: center; margin: 16px 0; }
.albums { display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 12px; }
.album { text-align: left; padding: 0; border: 1px solid var(--line, #333); background: transparent; color: inherit; border-radius: 12px; overflow: hidden; }
.album img { width: 100%; aspect-ratio: 3/4; object-fit: cover; display: block; background: #1a1a1d; }
.album .info { padding: 8px 10px; }
.album .t { font-size: 14px; line-height: 1.3; max-height: 2.6em; overflow: hidden; }
</style>
