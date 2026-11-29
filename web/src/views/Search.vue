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

      <div v-show="tab === 'global'" class="pane">
        <div v-if="discBusy" class="muted">探索中…</div>
        <template v-if="disc">
          <div v-if="disc.limitation" class="panel notice"><Icon name="shield" :size="18" /><span>{{ disc.limitation }}</span></div>
          <div v-if="disc.errors.length" class="panel notice bad">{{ disc.errors.join('；') }}</div>
          <div v-if="disc.results.length" class="results">
            <div v-for="r in disc.results" :key="r.url" class="result">
              <div class="rt">{{ r.title }}</div>
              <div class="muted small url">{{ r.url }}</div>
              <div class="small">{{ r.snippet }}</div>
              <div class="row">
                <span class="badge warn">未驗證</span>
                <span class="badge">{{ r.provider }}</span>
                <span v-for="c in r.categories" :key="c" class="badge free">{{ app.catName(c) }}</span>
                <span class="spacer" />
                <a class="btn small" :href="r.url" target="_blank" rel="noopener noreferrer">開啟</a>
                <button class="btn small primary" :disabled="r.already_indexed" @click="openImport(r.url)">{{ r.already_indexed ? '已收錄' : '匯入' }}</button>
              </div>
            </div>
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
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AlbumGrid from '../components/AlbumGrid.vue'
import Icon from '../components/Icon.vue'
import ImportDialog from '../components/ImportDialog.vue'
import { get, post } from '../api'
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
const examples = ['日本成年女星最新比基尼寫真', '韓國成年模特兒公開泳裝相簿', '歐美內衣品牌官方攝影相簿', '台灣啦啦隊寫真', '完整免費且不需要註冊的泳裝相簿', '泰國海灘寫真']
const modName: Record<string, string> = { newest: '最新', free_only: '完整免費', no_register: '免註冊', adult: '成年', official: '官方', history: '歷年' }
const { items, total, loading, done, last: lastRes, reset, more } = usePaged(async page => {
  const r = await get('/search', { q: active.value, page, page_size: 30 })
  if (page === 1) people.value = r.people || []
  return r
})
const parsed = computed(() => lastRes.value?.parsed)
const groupedExt = computed(() => {
  const m: Record<string, any[]> = {}
  for (const l of disc.value?.external_links || []) (m[l.query] ||= []).push(l)
  return Object.entries(m).map(([query, links]) => ({ query, links }))
})
function submit() { router.replace({ query: q.value.trim() ? { q: q.value.trim() } : {} }) }
watch(() => route.query.q, v => {
  if (route.name !== 'search') return
  q.value = String(v || '')
  active.value = q.value
  liveRes.value = null; disc.value = null; tab.value = 'local'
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
  try { disc.value = await get('/discover', { q: active.value }) } catch (e: any) { app.toast(e.message, 'error') } finally { discBusy.value = false }
}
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
.rt { font-weight: 500; }
.url { word-break: break-all; }
.ext { display: grid; gap: 8px; }
.extrow { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
</style>
