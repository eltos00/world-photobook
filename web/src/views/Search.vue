<template>
  <div class="page">
    <form class="big-search" @submit.prevent="submit">
      <Icon name="search" :size="22" />
      <input v-model="q" type="search" placeholder="例如：日本成年女星最新比基尼寫真" enterkeyhint="search" />
      <button class="btn primary">搜尋</button>
    </form>
    <div v-if="!active" class="examples">
      <div class="eyebrow">試試自然語言搜尋</div>
      <div class="chips wrap">
        <button v-for="e in examples" :key="e" class="chip" @click="q = e; submit()">{{ e }}</button>
      </div>
    </div>

    <template v-if="active">
      <div class="parsed row">
        <span class="muted">解析：</span>
        <span v-for="c in parsed?.categories || []" :key="'c' + c" class="badge free">{{ app.catName(c) }}</span>
        <span v-for="c in parsed?.countries || []" :key="'n' + c" class="badge">{{ app.countryName(c) }}</span>
        <span v-for="m in parsed?.modifiers || []" :key="'m' + m" class="badge">{{ modName[m] || m }}</span>
        <span v-for="k in parsed?.keywords || []" :key="'k' + k" class="badge ok">「{{ k }}」</span>
        <span v-if="lastRes?.fuzzy" class="badge warn">模糊比對結果</span>
        <span class="spacer" />
        <button class="btn small" @click="showExpand = !showExpand"><Icon name="globe" :size="15" />多語言擴充詞</button>
        <router-link class="btn small primary" :to="{ path: '/brave', query: { q: String(route.query.q || '') } }">用 Brave 搜尋全網圖片</router-link>
        <button v-if="!lastRes?.name" class="btn small" :disabled="aiBusy" @click="aiSearch"><Icon name="sparkle" :size="15" />{{ aiBusy ? '本機 AI 翻譯中…' : '本機 AI 翻成日／韓／英搜尋' }}</button>
      </div>
      <div v-if="lastRes?.name" class="panel namehit">
        <div class="row">
          <Icon name="globe" :size="16" />
          <span>已自動轉換語言：<b>{{ lastRes.name.label }}</b></span>
          <span v-if="lastRes.name.description" class="muted small">（{{ lastRes.name.description }}）</span>
        </div>
        <div class="chips wrap"><span v-for="n in lastRes.name.names.slice(0, 10)" :key="n" class="chip">{{ n }}</span></div>
        <div v-if="!lastRes.name.in_db" class="row">
          <template v-if="lastRes.name.female && lastRes.name.adult">
            <span class="muted small">資料庫尚未收錄此人物。</span>
            <button class="btn primary small" :disabled="adding" @click="addPerson(lastRes.name.qid)">{{ adding ? '正在自動收錄並蒐集她的公開照片（約 1 分鐘）…' : '重新收錄並蒐集公開照片' }}</button>
          </template>
          <span v-else class="muted small">{{ lastRes.name.adult === false ? '依公開資料未滿 18 歲，依規定不收錄。' : lastRes.name.adult === undefined ? '無法以公開出生日期確認成年，依規定不自動收錄。' : '此人物不在收錄範圍。' }}</span>
        </div>
        <router-link v-else-if="lastRes.name.local_id" class="btn small primary" :to="`/person/${lastRes.name.local_id}`">查看她的照片與寫真集</router-link>
      </div>
      <div v-if="showExpand && expansion" class="panel expand">
        <div class="muted" style="font-size:13px">送往外部來源的搜尋詞：</div>
        <div class="chips wrap"><span v-for="x in expansion.queries" :key="x" class="chip">{{ x }}</span></div>
      </div>

      <div class="tabs">
        <button :class="{ on: tab === 'local' }" @click="tab = 'local'">本機資料庫 <small>{{ total ?? '' }}</small></button>
        <button :class="{ on: tab === 'live' }" @click="tab = 'live'">已知來源搜尋</button>
        <button :class="{ on: tab === 'global' }" @click="tab = 'global'; if (!disc) discover()">全球新來源探索</button>
      </div>

      <div v-show="tab === 'local'">
        <div v-if="people.length" class="people">
          <router-link v-for="p in people" :key="p.id" :to="`/person/${p.id}`" class="person">
            <div class="avatar"><img v-if="p.latest_cover || p.cover_url" :src="p.latest_cover || p.cover_url" referrerpolicy="no-referrer" loading="lazy" alt="" /><span v-else class="serif">{{ (p.name_zh || p.name_en || '?').charAt(0) }}</span></div>
            <div><b>{{ p.name_zh || p.name_original }}</b><div class="muted small">{{ p.name_original !== p.name_zh ? p.name_original : p.name_en }} · {{ p.album_count }} 套</div></div>
          </router-link>
        </div>
        <div v-if="books.length" class="booksec">
          <div class="eyebrow">寫真集書目（可用書名搜尋）</div>
          <div class="booklist">
            <router-link v-for="b in books" :key="b.id" :to="`/person/${b.person_id}?tab=books`" class="book">
              <div class="bcover"><img v-if="b.cover_url" :src="b.cover_url" referrerpolicy="no-referrer" loading="lazy" alt="" /><span v-else class="serif">寫真集</span></div>
              <div class="bt">{{ b.title }}</div>
              <div class="muted small">{{ b.person_name }}<template v-if="b.published_at"> · {{ b.published_at.slice(0, 7) }}</template></div>
              <span v-if="b.preview_url" class="badge free">可免費試閱</span>
            </router-link>
          </div>
        </div>
        <AlbumGrid :items="items" :loading="loading" :done="done" :total="total" empty-title="本機資料庫找不到結果" @more="more">
          <template #empty>
            可改用「已知來源搜尋」即時向已啟用來源查詢，或使用「全球新來源探索」。
            <div class="row" style="justify-content:center;margin-top:14px">
              <button class="btn primary" @click="tab = 'live'; live()">即時搜尋已知來源</button>
              <button class="btn" @click="tab = 'global'; discover()">全球新來源探索</button>
            </div>
          </template>
        </AlbumGrid>
      </div>

      <div v-show="tab === 'live'" class="pane">
        <p class="muted">對已啟用、支援搜尋的合法來源（官方 API）以多語言關鍵字即時查詢，結果會收錄到本機資料庫。</p>
        <button class="btn primary" :disabled="liveBusy" @click="live">{{ liveBusy ? '搜尋中（最多約 30 秒）…' : '開始即時搜尋' }}</button>
        <div v-if="liveRes" class="panel" style="margin-top:14px">
          <div v-for="s in liveRes.live.sources" :key="s.source_id" class="row">
            <b>{{ s.name || '來源 #' + s.source_id }}</b>
            <span v-if="s.error" class="badge bad">{{ s.error }}</span>
            <span v-else-if="s.skipped" class="badge warn">{{ s.skipped }}</span>
            <span v-else class="badge ok">收錄 {{ s.added }} 筆</span>
          </div>
          <div v-if="!liveRes.live.sources.length" class="muted">沒有可即時搜尋的已啟用來源，請至來源管理測試並啟用 API 來源。</div>
        </div>
        <AlbumGrid v-if="liveRes" style="margin-top:18px" :items="liveRes.items" :show-modes="false" />
      </div>

      <ImmersiveViewer v-if="viewer" :photos="viewer.photos" :start="viewer.start" :title="viewer.title" @close="viewer = null" />
      <div v-show="tab === 'global'" class="pane">
        <div v-if="discBusy" class="muted">探索中…</div>
        <template v-if="disc">
          <div v-if="disc.limitation" class="panel notice"><Icon name="shield" :size="18" /><span>{{ disc.limitation }}</span></div>
          <div v-if="disc.errors.length" class="panel notice bad">{{ disc.errors.join('；') }}</div>
          <div v-if="disc.results.length" class="results">
            <div v-if="picLoading" class="muted small">正在讀取各網頁的公開圖片（{{ picDone }}／{{ disc.results.length }}）…</div>
            <div v-for="r in withPics" :key="r.url" class="result">
              <a class="rt" :href="r.url" target="_blank" rel="noopener noreferrer">{{ clean(r.title) }}</a>
              <div class="pics">
                <button v-for="(im, i) in pics[r.url].slice(0, 9)" :key="im.url" class="pic" @click="openPics(r, i)">
                  <img :src="im.url" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" @error="dropPic(r.url, im.url)" />
                  <span v-if="i === 8 && pics[r.url].length > 9" class="more">+{{ pics[r.url].length - 9 }}</span>
                </button>
              </div>
            </div>
            <details v-if="!picLoading && noPics.length" class="nopics">
              <summary class="muted small">另有 {{ noPics.length }} 個網頁讀不到圖片（多半由 JavaScript 載入、robots.txt 不允許或已排除）</summary>
              <a v-for="r in noPics" :key="r.url" class="small" :href="r.url" target="_blank" rel="noopener noreferrer">{{ clean(r.title) }}</a>
            </details>
          </div>
          <h3 class="serif" style="margin-top:24px">外部搜尋連結</h3>
          <p class="muted small">以下連結在瀏覽器新分頁開啟，系統不會自動讀取搜尋結果頁。找到公開相簿後可貼上網址匯入。</p>
          <div class="ext">
            <div v-for="grp in groupedExt" :key="grp.query" class="extrow">
              <span class="chip on">{{ grp.query }}</span>
              <a v-for="l in grp.links" :key="l.engine" class="chip" :href="l.url" target="_blank" rel="noopener noreferrer">{{ l.engine }}</a>
            </div>
          </div>
        </template>
        <div class="panel" style="margin-top:20px">
          <h3 class="serif" style="margin-top:0">手動匯入公開相簿網址</h3>
          <div class="row"><input v-model="importUrl" class="input" style="flex:1" placeholder="https://…" /><button class="btn primary" @click="openImport(importUrl)">匯入</button></div>
        </div>
      </div>
    </template>
    <ImportDialog :url="dialogUrl" @close="dialogUrl = ''" @done="onImported" />
  </div>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AlbumGrid from '../components/AlbumGrid.vue'
import Icon from '../components/Icon.vue'
import ImportDialog from '../components/ImportDialog.vue'
import ImmersiveViewer from '../components/ImmersiveViewer.vue'
import { agentCall, get, post } from '../api'
import { usePaged } from '../paged'
import { useApp } from '../stores/app'
defineOptions({ name: 'Search' })
const app = useApp()
const route = useRoute()
const router = useRouter()
const q = ref('')
const active = ref('')
const tab = ref<'local' | 'live' | 'global'>('local')
const people = ref<any[]>([])
const expansion = ref<any>(null)
const showExpand = ref(false)
const liveBusy = ref(false)
const liveRes = ref<any>(null)
const disc = ref<any>(null)
const discBusy = ref(false)
const importUrl = ref('')
const dialogUrl = ref('')
const examples = ['石原さとみ', 'Irina Shayk 泳裝', '日本成年女星最新比基尼寫真', '韓國成年模特兒公開泳裝相簿', '歐美內衣品牌官方攝影相簿', '台灣啦啦隊寫真', '完整免費且不需要註冊的泳裝相簿', '泰國海灘寫真']
const modName: Record<string, string> = { newest: '最新', free_only: '完整免費', no_register: '免註冊', adult: '成年', official: '官方', history: '歷年' }
const books = ref<any[]>([])
const adding = ref(false)
const { items, total, loading, done, last: lastRes, reset, more } = usePaged(async page => {
  const r = await get('/search', { q: active.value, page, page_size: 30 })
  if (page === 1) { people.value = r.people || []; books.value = r.books || [] }
  return r
})
const aiBusy = ref(false)
async function aiSearch() {
  const { hasChosenModel, aiExpandQuery } = await import('../ai')
  if (!hasChosenModel()) { app.toast('請先下載本機 AI 模型', 'error'); router.push('/ai'); return }
  aiBusy.value = true
  try {
    const qs = await aiExpandQuery(active.value)
    if (!qs.length) { app.toast('AI 沒有產生可用的搜尋詞', 'error'); return }
    app.toast('以 ' + qs.join('／') + ' 搜尋已知來源…')
    tab.value = 'live'; liveBusy.value = true
    liveRes.value = await post('/search/live', { q: active.value, queries: qs }); reset()
  } catch (e: any) { app.toast(e.message, 'error') } finally { aiBusy.value = false; liveBusy.value = false }
}
async function addPerson(qid: string) {
  adding.value = true
  try {
    const r = await post('/people/add', { qid })
    app.toast(`已收錄，新增 ${r.photos || 0} 張公開照片${r.profile?.books ? `、${r.profile.books} 本寫真集書目` : ''}`)
    router.push(`/person/${r.person_id}`)
  } catch (e: any) { app.toast(e.message, 'error') } finally { adding.value = false }
}
// 搜尋到資料庫裡還沒有的明星：符合收錄條件（Wikidata 女性、公開出生日期確認成年）就自動收錄並蒐集公開照片，不必再按按鈕
const autoTried = new Set<string>()
watch(() => lastRes.value?.name, (nm: any) => {
  if (!nm || nm.in_db || !nm.qid || !nm.female || !nm.adult || autoTried.has(nm.qid) || adding.value) return
  autoTried.add(nm.qid)
  addPerson(nm.qid)
})
const parsed = computed(() => lastRes.value?.parsed)
const groupedExt = computed(() => {
  const m: Record<string, any[]> = {}
  for (const l of disc.value?.external_links || []) (m[l.query] ||= []).push(l)
  return Object.entries(m).map(([query, links]) => ({ query, links }))
})
function submit() { router.replace({ query: q.value.trim() ? { q: q.value.trim() } : {} }) }
const pics = ref<Record<string, { url: string; w: number | null }[]>>({})
watch(() => route.query.q, v => {
  if (route.name !== 'search') return
  q.value = String(v || '')
  active.value = q.value
  liveRes.value = null; disc.value = null; tab.value = 'local'
  // 同一個搜尋字：還原上次的分頁與結果（網站重新整理後也保留），不用重新搜尋
  try {
    const st0 = JSON.parse(sessionStorage.getItem('wp-search-state') || 'null')
    if (st0 && st0.q === active.value && active.value) {
      tab.value = st0.tab || 'local'; disc.value = st0.disc || null; liveRes.value = st0.liveRes || null; pics.value = st0.pics || {}
      setTimeout(() => window.scrollTo(0, st0.y || 0), 150)
    }
  } catch { /* 略過 */ }
  if (active.value) {
    reset()
    get('/dictionary/expand', { q: active.value }).then(r => (expansion.value = r)).catch(() => {})
  }
}, { immediate: true })
async function live() {
  liveBusy.value = true
  try { liveRes.value = await post('/search/live', { q: active.value }); app.toast('即時搜尋完成'); reset() }
  catch (e: any) { app.toast(e.message, 'error') } finally { liveBusy.value = false }
}
async function discover() {
  discBusy.value = true
  try { disc.value = await get('/discover', { q: active.value }); loadPics() } catch (e: any) { app.toast(e.message, 'error') } finally { discBusy.value = false }
}
// 每個搜尋結果實際開啟公開網頁（遵守 robots.txt、不登入不繞過）取出頁面上的照片；圖片直接從原站載入，不經過我們的伺服器
const picDone = ref(0)
const picLoading = ref(false)
const withPics = computed(() => (disc.value?.results || []).filter((r: any) => pics.value[r.url]?.length))
const noPics = computed(() => (disc.value?.results || []).filter((r: any) => pics.value[r.url] && !pics.value[r.url].length))
const clean = (t: string) => String(t || '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
async function loadPics() {
  const list = [...(disc.value?.results || [])]
  const token = disc.value
  pics.value = {}; picDone.value = 0; picLoading.value = true
  const work = async () => {
    while (list.length && disc.value === token) {
      const r = list.shift()
      try {
        const d = await agentCall('tool', { name: 'inspect_album', args: { url: r.url } })
        const ok = d?.ok && !d.data?.excluded
        pics.value = { ...pics.value, [r.url]: ok ? (d.data.sample || []).filter((x: any) => !x.w || x.w >= 300) : [] }
      } catch { pics.value = { ...pics.value, [r.url]: [] } }
      picDone.value++
    }
  }
  await Promise.all([work(), work(), work()])
  if (disc.value === token) picLoading.value = false
}
function dropPic(page: string, url: string) { pics.value = { ...pics.value, [page]: (pics.value[page] || []).filter((x) => x.url !== url) } }
const viewer = ref<{ photos: any[]; start: number; title: string } | null>(null)
function openPics(r: any, i: number) {
  viewer.value = { start: i, title: clean(r.title), photos: pics.value[r.url].map((x) => ({ image_url: x.url, thumb_url: x.url, page_url: r.url, title: clean(r.title), width: x.w, height: null, display: true })) }
}
function saveSearchState() {
  if (route.name !== 'search' || !active.value) return
  try { sessionStorage.setItem('wp-search-state', JSON.stringify({ q: active.value, tab: tab.value, disc: disc.value, liveRes: liveRes.value, pics: pics.value, y: window.scrollY })) } catch { /* 略過 */ }
}
watch([tab, disc, liveRes, pics], saveSearchState)
let scT = 0
const onSc = () => { clearTimeout(scT); scT = window.setTimeout(saveSearchState, 300) }
addEventListener('scroll', onSc, { passive: true })
onBeforeUnmount(() => removeEventListener('scroll', onSc))
function openImport(u: string) { if (u?.startsWith('http')) dialogUrl.value = u; else app.toast('請輸入完整網址', 'error') }
function onImported(r: any) { dialogUrl.value = ''; if (r?.album?.id) router.push(`/album/${r.album.id}`) }
</script>
<style scoped>
.big-search { display: flex; align-items: center; gap: 12px; padding: 8px 8px 8px 20px; border: 1px solid var(--line-strong); border-radius: 999px;
  background: var(--bg2); color: var(--muted); margin: 10px 0 18px; }
.big-search input { flex: 1; border: 0; outline: 0; background: transparent; font-size: 17px; min-width: 0; color: var(--text); }
.examples { margin-top: 30px; display: grid; gap: 12px; }
.wrap { flex-wrap: wrap; }
.parsed { margin-bottom: 12px; font-size: 13px; }
.expand { margin-bottom: 12px; padding: 14px; display: grid; gap: 8px; }
.namehit { margin-bottom: 12px; padding: 14px; display: grid; gap: 10px; font-size: 14px; }
.booksec { margin-bottom: 20px; display: grid; gap: 10px; }
.booklist { display: flex; gap: 14px; overflow-x: auto; padding-bottom: 6px; }
.book { width: 120px; flex-shrink: 0; display: grid; gap: 4px; align-content: start; }
.bcover { width: 120px; height: 168px; border-radius: 8px; overflow: hidden; background: var(--bg3); border: 1px solid var(--line); display: grid; place-items: center; color: var(--muted); }
.bcover img { width: 100%; height: 100%; object-fit: cover; }
.bt { font-size: 13.5px; line-height: 1.35; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--line); margin: 8px 0 18px; overflow-x: auto; }
.tabs button { background: none; border: 0; padding: 12px 16px; color: var(--muted); cursor: pointer; border-bottom: 2px solid transparent; white-space: nowrap; }
.tabs button.on { color: var(--gold); border-bottom-color: var(--gold); }
.tabs small { color: var(--muted); margin-left: 4px; }
.pane { display: grid; gap: 10px; align-content: start; }
.people { display: flex; gap: 12px; overflow-x: auto; margin-bottom: 18px; padding-bottom: 4px; }
.person { display: flex; gap: 10px; align-items: center; padding: 8px 14px 8px 8px; border: 1px solid var(--line); border-radius: 999px; flex-shrink: 0; }
.person:hover { border-color: var(--gold); }
.avatar { width: 44px; height: 44px; border-radius: 50%; overflow: hidden; background: var(--bg3); display: grid; place-items: center; color: var(--gold); }
.avatar img { width: 100%; height: 100%; object-fit: cover; }
.small { font-size: 12.5px; }
.notice { display: flex; gap: 10px; align-items: flex-start; font-size: 14px; padding: 14px 16px; }
.notice.bad { color: #f0a399; }
.results { display: grid; gap: 10px; }
.result { border: 1px solid var(--line); border-radius: 14px; padding: 14px; display: grid; gap: 6px; }
.rt { font-weight: 500; color: var(--text); line-height: 1.4; }
.pics { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; border-radius: 10px; overflow: hidden; }
.pic { position: relative; padding: 0; border: 0; background: var(--bg3); aspect-ratio: 3 / 4; cursor: zoom-in; overflow: hidden; }
.pic img { width: 100%; height: 100%; object-fit: cover; display: block; }
.more { position: absolute; inset: 0; display: grid; place-items: center; background: rgba(0,0,0,.55); color: var(--gold); font-size: 20px; }
.nopics { display: grid; gap: 6px; padding: 4px 2px; }
.nopics a { display: block; padding: 4px 0; color: var(--muted); }
.url { word-break: break-all; }
.ext { display: grid; gap: 8px; }
.extrow { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
</style>
