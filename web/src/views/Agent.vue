<template>
  <div class="page exploration-page" :class="{ 'has-composer': expanded }">
    <header class="explore-head gallery-chrome">
      <h1 class="page-title">AI 探索</h1>
      <div class="row tabs" aria-label="探索結果" data-photo-controls>
        <button class="chip" :class="{ on: tab==='recommend' }" :aria-pressed="tab==='recommend'" @click="changeTab('recommend')">推薦相簿</button>
        <button class="chip" :class="{ on: tab==='history' }" :aria-pressed="tab==='history'" @click="changeTab('history')">歷史探索</button>
        <button class="chip" :class="{ on: tab==='current' }" :aria-pressed="tab==='current'" @click="changeTab('current')">本次結果 <span v-if="results.length">{{ results.length }}</span></button>
      </div>
    </header>

    <template v-if="tab==='recommend'">
      <div v-if="recommendations.length" class="albums" data-photo-wall>
        <AlbumCard v-for="album in recommendations" :key="album.id" :album="album" @click="learnExploreAlbum(album)" />
      </div>
      <p v-else class="muted small">目前沒有可顯示的相簿。</p>
    </template>
    <section v-else-if="tab==='history'" class="history" data-photo-controls>
      <p v-if="!history.length" class="muted small">還沒有探索紀錄。</p>
      <div v-for="entry in history" :key="entry.id" class="panel history-row">
        <button class="history-open" @click="openHistory(entry)">
          <b>{{ entry.intent.query || entry.intent.pageTitle || entry.intent.person || entry.intent.brand }}</b>
          <small class="muted">{{ new Date(entry.at).toLocaleString('zh-TW') }} · {{ engines[entry.engine] }}<template v-if="entry.intent.scope && entry.intent.scope!=='web'"> · {{ scopes[entry.intent.scope] }}</template> · {{ entry.intent.aim==='web' ? entry.results.length+' 筆來源' : '曾找到 '+historyPhotoCount(entry)+' 張照片' }}</small>
        </button>
        <button class="btn small" :disabled="exploration.running" :aria-label="'刪除探索 ' + entry.intent.query" @click="deleteEntry(entry)">刪除</button>
      </div>
    </section>
    <template v-else-if="run">
      <header class="result-head gallery-chrome" data-photo-controls>
        <strong>{{ run.intent.query || run.intent.pageTitle || run.intent.person || run.intent.brand }}<template v-if="run.intent.scope && run.intent.scope!=='web'"> · {{ scopes[run.intent.scope] }}</template></strong>
        <div class="muted small" role="status">{{ run.message }}<span v-if="run.omitted"> · {{ run.omitted }} 筆只供當次瀏覽的來源未保存在歷史。</span></div>

        <div class="row tabs">
          <button class="chip" :aria-pressed="resultKind==='images'" @click="resultKind='images'">照片 {{ photos.length }}</button>
          <button class="chip" :aria-pressed="resultKind==='sources'" @click="resultKind='sources'">來源 {{ sourceResults.length }}</button>
          <label class="row small">排序 <select class="select" aria-label="結果排序" :value="run.sort" @change="sortExploration(run,($event.target as HTMLSelectElement).value as Sort)">
            <option value="rank">品質與喜好</option><option value="relevant">相關性</option><option value="quality">影像解析度</option><option value="new">發布時間</option>
          </select></label>
          <label v-if="resultKind==='images' && series.length" class="row small">攝影系列
            <select class="select series-select" :value="run.group || ''" @change="groupExploration(run,($event.target as HTMLSelectElement).value)">
              <option value="">全部照片</option><option v-for="set in series" :key="set.url" :value="set.url">{{ set.title }}（{{ set.count }}）</option>
            </select>
          </label>
        </div>
        <small v-if="run.storageError" role="alert" class="muted">{{ run.storageError }}</small>
        <p v-if="lostPreviews" class="muted small">這筆舊紀錄保存了搜尋次數與張數。{{ recoveryCount ? '可補查當時有圖片的 Google 批次，補回同一筆紀錄，結果可能與當時不同。' : '這筆紀錄沒有可還原的縮圖。' }}</p>
        <div class="row tabs">
          <button v-if="lostPreviews && recoveryCount" class="btn primary small" @click="recoverExplorationPhotos(run)">補回照片（最多 {{ recoveryCount }} 次 Google）</button>
          <button v-if="!lostPreviews" class="btn small" :disabled="exploration.running" @click="runAgain(run,true)">繼續搜尋</button>
          <button v-if="photos.some(item=>item.analysis_allowed)" class="btn small" :disabled="exploration.running" @click="analyzeExploration(run)">重新分析</button>
          <button class="btn small" :disabled="exploration.running" @click="runAgain(run,false)">重新搜尋</button>
        </div>
        <details v-if="run.log.length" class="small">
          <summary>搜尋診斷 · {{ run.calls }} 次 API</summary>
          <p>原始圖片 {{ diagnostics?.rawImages }} · 網頁 {{ diagnostics?.rawWeb }} · 解析 {{ diagnostics?.parsedImages }} · 縮圖載入 {{ diagnostics?.loadedThumbnails }} · 圖片載入失敗 {{ diagnostics?.failedThumbnails }}</p>
          <div class="row tabs"><button class="btn small" @click="exportReport(false)">複製診斷</button><button class="btn small" @click="exportReport(true)">匯出 JSON</button></div>
          <small v-if="copyState" role="status">{{ copyState }}</small>
          <ul>
            <li v-for="(entry,index) in run.log" :key="index">{{ providerLabels[entry.provider] }} · {{ entry.kind==='web'?'網頁':'圖片' }} · {{ entry.query }}<template v-if="entry.page"> · 第 {{ entry.page }} 頁</template>
              · {{ entry.error || entry.received + ' 筆回應' }} · {{ entry.calls }} 次<template v-if="entry.http"> · HTTP {{ entry.http }}</template>
              <small v-if="entry.endpoint" class="muted"> · {{ entry.endpoint }}</small>
            </li>
          </ul>
        </details>
      </header>
      <p v-if="favoriteError && resultKind==='images'" class="small" role="alert">{{ favoriteError }}</p>
      <section v-if="resultKind==='images'" class="photo-wall" data-photo-wall aria-label="探索照片">
        <article v-for="item in groupedPhotos" :key="item.key" class="tile" :class="{ 'can-preview':canView(item) }">
          <button v-if="canView(item)" class="photo" @click="openPhoto(item)" :aria-label="photoTitle(item)">
            <img :src="item.thumb_url" :width="item.width || undefined" :height="item.height || undefined" :class="{'unsized':!item.width || !item.height}" loading="lazy" referrerpolicy="no-referrer" :alt="photoTitle(item)" @load="markThumbnail(item.key,true)" @error="markThumbnail(item.key,false)" />
          </button>
          <div v-else class="photo row muted" role="status">
            縮圖無法載入
            <button class="btn small" @click="retryThumbnail(item.key)">重試縮圖</button>
            <button v-if="item.access==='licensed' && item.image_url" class="btn small" @click="openPhoto(item)">在檢視器載入原圖</button>
          </div>
          <div class="tile-controls gallery-chrome" data-photo-controls>
            <small v-if="canView(item)" class="tile-quality">{{ item.access==='licensed' ? '預覽' : '搜尋縮圖' }}</small>
            <button v-if="favoritePicture(tilePhoto(item))" type="button" class="tile-heart tile-icon"
              :aria-label="isFavorite(item) ? '取消收藏結果' : '收藏結果'" :aria-pressed="isFavorite(item)" @click="toggleTileFavorite(item)">
              <Icon name="heart" :size="19" :filled="isFavorite(item)" />
            </button>
            <a :href="item.page_url" target="_blank" rel="noopener noreferrer" class="tile-icon" :aria-label="'開啟原始來源 '+photoTitle(item)">
              <Icon name="external" :size="16" />
            </a>
            <details v-if="exploration.pref.enabled" class="tile-more">
              <summary class="tile-icon" aria-label="更多照片操作">⋯</summary>
              <div>
                <button class="chip" @click="exploreFeedback(item,'like')">{{ (exploration.pref.favorites[item.key] || sessionFavorites.has(item.key)) ? '已喜歡' : '喜歡' }}</button>
                <button class="chip" @click="exploreFeedback(item,'less')">減少此類</button>
                <button class="chip" @click="exploreFeedback(item,'ignore')">不感興趣</button>
              </div>
            </details>
          </div>
        </article>
        <p v-if="!photos.length && !lostPreviews && !exploration.running" class="muted small">{{ run.message }}</p>
      </section>
      <section v-else class="source-wall" aria-label="公開來源">
        <article v-for="item in sourceResults" :key="item.key" class="panel source-result">
          <router-link v-if="item.albumId" class="gold" :to="'/album/'+item.albumId">{{ item.title }}</router-link>
          <a v-else class="gold" :href="item.page_url" target="_blank" rel="noopener noreferrer">{{ item.title }} ↗</a>
          <span class="muted small">{{ item.host }} · {{ item.albumId ? '站內相簿' : providerLabels[item.provider] }}</span>
          <p v-if="item.description" class="small">{{ item.description }}</p>
          <div class="row tabs" data-photo-controls v-if="exploration.pref.enabled && !item.albumId">
            <button class="chip" @click="exploreFeedback(item,'like')">喜歡</button>
            <button class="chip" @click="exploreFeedback(item,'less')">減少此類</button>
          </div>
        </article>
        <p v-if="!sourceResults.length && !exploration.running" class="muted small">沒有符合條件的公開來源。</p>
      </section>
    </template>

    <form v-if="expanded" class="panel composer" data-photo-controls @submit.prevent="submit">
      <div class="row compose-head">
        <strong>探索設定</strong>
        <button v-if="run || recommendations.length" type="button" class="btn small" @click="expanded=false">收合</button>
      </div>
      <label class="field">搜尋關鍵字
        <textarea v-model="form.q" class="input" rows="2" maxlength="150" enterkeyhint="search" placeholder="例如：台灣啦啦隊寫真" @input="newKeyword" />
      </label>
      <div class="compose-selects">
        <label>搜尋範圍<select v-model="form.scope" class="select"><option v-for="(label,key) in scopes" :key="key" :value="key">{{ label }}</option></select></label>
        <label>搜尋引擎<select v-model="form.engine" class="select"><option v-for="(label,key) in engines" :key="key" :value="key">{{ label }}</option></select></label>
        <label>探索深度<select v-model="form.depth" class="select"><option v-for="(label,key) in depths" :key="key" :value="key">{{ label }}</option></select></label>
        <label v-if="form.aim!=='web'">每次圖片數<select v-model.number="form.imageCount" class="select"><option v-for="count in imageCounts" :key="count" :value="count">{{ count }}</option></select></label>
        <label>結果類型<select v-model="form.aim" class="select"><option v-for="(label,key) in aims" :key="key" :value="key">{{ label }}</option></select></label>
        <label v-if="form.depth==='custom'">API 次數上限<input v-model.number="form.custom" class="input" type="number" min="1" max="50" /></label>
      </div>
      <details>
        <summary>來源與進階設定</summary>
        <div class="compose-selects">
          <label>圖片網頁名稱<input v-model.trim="form.pageTitle" class="input" maxlength="70" /></label>
          <label>指定品牌<input v-model.trim="form.brand" class="input" maxlength="70" /></label>
          <label>地區<select v-model="form.country" class="select"><option value="">自動</option><option v-for="(label,key) in countries" :key="key" :value="key">{{ label }}</option></select></label>
          <label>語言<select v-model="form.language" class="select"><option value="">自動</option><option v-for="(label,key) in languages" :key="key" :value="key">{{ label }}</option></select></label>
        </div>
        <label class="row small"><input v-model="form.visual" type="checkbox" />使用已下載的 SmolVLM2 輔助排序</label>
        <div class="row tabs"><router-link to="/api-center" class="gold">API 設定</router-link><router-link to="/agent-tools" class="gold">原有管理工具</router-link></div>
      </details>
      <details>
        <summary>快捷探索</summary>
        <div class="row tabs">
          <button v-for="term in shortcuts" :key="term" type="button" class="chip" @click="form.q=term; newKeyword()">{{ term }}</button>
        </div>
      </details>
      <details>
        <summary>個人化</summary>
        <label class="row small"><input type="checkbox" :checked="exploration.pref.enabled" @change="changePersonalization(($event.target as HTMLInputElement).checked)" />使用探索偏好</label>
        <div class="row tabs">
          <input v-model="blockedHost" class="input" aria-label="排除來源網域" placeholder="example.com" />
          <button type="button" class="btn small" @click="addBlocked">排除網域</button>
          <button type="button" class="btn small" @click="resetPreferences">清除偏好</button>
        </div>
        <div class="row tabs"><button v-for="host in exploration.pref.blocked" :key="host" type="button" class="chip" @click="removeExploreHost(host)">{{ host }} ×</button></div>
      </details>
      <div class="row compose-submit">
        <button class="btn primary" :disabled="exploration.running || !exploration.ready || !(form.q.trim() || form.pageTitle || form.brand)">開始探索</button>
        <router-link to="/api-center" class="muted small">{{ quota || '額度設定' }}</router-link>
      </div>
      <small v-if="exploration.status" class="muted" role="status">{{ exploration.status }}</small>
    </form>
    <div v-else-if="exploration.running" class="panel explore-toolbar" data-photo-controls>
      <span role="status">{{ run?.message }} · {{ run?.calls || 0 }} 次 API</span>
      <button class="btn small" @click="stopExploration">停止</button>
    </div>
    <div v-else class="panel explore-toolbar gallery-chrome" data-photo-controls>
      <button class="btn primary small" @click="expanded=true">探索設定</button>
      <span class="muted small">{{ run?.intent.query || quota || '搜尋相簿與照片' }}</span>
    </div>

    <ImmersiveViewer v-if="viewer" :photos="viewer.items" :start="viewer.index" source-mode
      @index="viewPhotoAt" @close="viewer=null" />
  </div>
</template>

<script setup lang="ts">
import { computed, onActivated, onDeactivated, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { imageCounts } from '../photo-browsing/image-search-service'
import Icon from '../components/Icon.vue'
import { catalogChanged, catalogOwner, favoritePicture, photoFavorites, setPictureFavorite } from '../people-catalog/store'
import AlbumCard from '../components/AlbumCard.vue'
import ImmersiveViewer from '../components/ImmersiveViewer.vue'
import { agentExplorationMode } from '../photo-browsing/modes'
import { aims, depths, engines, parseIntent, scopes } from '../exploration/intent'
import { analyzeExploration, blockExploreHost, changePersonalization, exploration, restoreExplorationPhotos, recoverExplorationPhotos, explorationPhotoRecoveryJobs, explorationRanker, exploreFeedback, openExploration, recommendedAlbums, learnExploreAlbum,
  removeExploration, removeExploreHost, resetExplorePreferences, saveExploreForm, selectExploration, sessionExcluded, sessionFavorites,
  sortExploration, groupExploration, startExploration, stopExploration, recordExploreThumbnail, explorationDiagnostics } from '../exploration/engine'
import type { Result, Sort } from '../exploration/quality'

defineOptions({name:'Agent'})
const route=useRoute()
type Tab = 'recommend'|'history'|'current'
const tab=ref<Tab>('recommend')
const expanded=ref(true)
const blockedHost=ref('')
const resultKind=ref<'images'|'sources'>('images')
const broken=ref(new Set<string>())
const copyState=ref('')
const favoriteIds=ref(new Set<string>())
const favoriteError=ref('')
let favoriteRefresh=0
async function refreshFavorites() {
  const revision=++favoriteRefresh
  try {
    const entries=await photoFavorites()
    if (revision===favoriteRefresh) favoriteIds.value=new Set(entries.map(item=>item.id))
  } catch (error) { if (revision===favoriteRefresh) favoriteError.value=(error as Error).message }
}
watch([catalogChanged,catalogOwner],refreshFavorites,{immediate:true})
function tilePhoto(photo:Result) { return {...photo,temp_display:photo.provider==='brave' && photo.access==='thumbnail'} }
function isFavorite(photo:Result) {
  const id=favoritePicture(tilePhoto(photo))?.id
  return !!id && favoriteIds.value.has(id)
}
async function toggleTileFavorite(photo:Result) {
  favoriteError.value=''
  try { await setPictureFavorite(tilePhoto(photo),!isFavorite(photo)) }
  catch (error) { favoriteError.value=(error as Error).message }
}
const viewer=ref<{items:Result[];index:number}|null>(null)
const form=computed(()=>exploration.form)
const run=computed(()=>exploration.runs[exploration.active])
const historyPhotoCount=(entry:NonNullable<typeof run.value>)=>Math.max(
  entry.results.filter(item=>item.kind==='image').length,
  entry.log.filter(item=>item.kind==='images').reduce((count,item)=>count+item.accepted,0),
)
const history=computed(()=>Object.values(exploration.runs).sort((a,b)=>b.at-a.at))
const recommendations=computed(()=>recommendedAlbums().slice(0,12))
const results=computed(()=>run.value ? explorationRanker(run.value).rank(run.value.results,run.value.sort).map(row=>row.item).filter(item=>!sessionExcluded.has(item.key)) : [])
const photos=computed(()=>results.value.filter(item=>item.kind==='image' && item.access!=='source'))
const lostPreviews=computed(()=>!!run.value && run.value.omitted>0 && !photos.value.length && run.value.log.some(entry=>entry.kind==='images' && entry.accepted>0) && !exploration.running)
const recoveryCount=computed(()=>run.value ? explorationPhotoRecoveryJobs(run.value).length : 0)
const series=computed(()=>{
  const groups=new Map<string,{url:string;title:string;count:number}>()
  for (const item of photos.value) {
    const group=groups.get(item.page_url)
    if (group) group.count++
    else groups.set(item.page_url,{url:item.page_url,title:(item.album_title || item.title).slice(0,30),count:1})
  }
  return [...groups.values()].filter(group=>group.count>=2)
})
const groupedPhotos=computed(()=>run.value?.group ? photos.value.filter(item=>item.page_url===run.value.group) : photos.value)
const sourceResults=computed(()=>{
  const rows=results.value.filter(item=>item.kind==='source')
  return [...new Map(rows.map(item=>[item.page_url,item])).values()]
})
const providerLabels={serper:'Google Serper',brave:'Brave',commons:'Wikimedia Commons'}
const accessLabels={licensed:'可站內瀏覽',thumbnail:'搜尋縮圖',source:'原站'}
const countries={TW:'台灣',JP:'日本',KR:'韓國',HK:'香港',VN:'越南',US:'美國',FR:'法國',BR:'巴西',ALL:'不限地區'}
const languages={'zh-hant':'繁體中文','zh-hans':'簡體中文',en:'英文',jp:'日文',ko:'韓文',th:'泰文',vi:'越南文',fr:'法文','pt-br':'葡萄牙文'}
const shortcuts=['台灣啦啦隊寫真','時尚攝影 雜誌封面','攝影師個人作品集']
const quota=computed(()=>{
  const key=form.value.engine==='brave'?'brave':'serper'
  const entry=exploration.usage.find(item=> item.key===key && item.enabled && item.has_key)
  const limits=Object.values(entry?.remaining || {}).filter((n):n is number=>typeof n==='number')
  return limits.length? `${providerLabels[key]} 剩 ${Math.min(...limits)} 次` : ''
})
let lastSearch=''
function newKeyword() {
  if (!lastSearch || form.value.q.trim()===lastSearch) return
  lastSearch=''
  form.value.country=''
  form.value.language=''
}
function changeTab(next:Tab) {
  if (tab.value===next) return
  tab.value=next
  if (next==='current' && run.value) void restoreExplorationPhotos(run.value)
}
function showResults() { changeTab('current'); expanded.value=false }
function submit() {
  const input=form.value
  if (input.engine==='dual' && input.depth==='custom' && Number(input.custom)<2) {
    exploration.status='雙引擎探索最少需要 2 次查詢。'
    return
  }
  lastSearch=input.q.trim()
  const intent={...parseIntent(input.q,{...input,person:''},input.aim),person:'',pageTitle:input.pageTitle,scope:input.scope}
  resultKind.value=intent.aim==='web'?'sources':'images'
  showResults()
  void startExploration(intent,input)
}
async function openHistory(entry:NonNullable<typeof run.value>) {
  selectExploration(entry.id)
  await restoreExplorationPhotos(entry)
  if (exploration.active!==entry.id || tab.value!=='history') return
  resultKind.value=entry.intent.aim==='web' ? 'sources' : 'images'
  showResults()
}
function runAgain(entry:NonNullable<typeof run.value>,more:boolean) {
  showResults()
  void startExploration(entry.intent,{engine:entry.engine,depth:entry.depth,custom:entry.limit,visual:form.value.visual,imageCount:entry.imageCount || form.value.imageCount},more?entry:undefined,true)
}
function deleteEntry(entry:NonNullable<typeof run.value>) {
  if (window.confirm(`刪除「${entry.intent.query}」的探索紀錄？`)) void removeExploration(entry.id)
}
const photoTitle=(item:Result)=>item.article_title || item.title || item.host
function canView(item:Result) { return item.access!=='source' && item.thumb_url && !broken.value.has(item.key) }
function openPhoto(photo:Result) {
  const items=groupedPhotos.value.filter(item=>canView(item) || (item.access==='licensed' && !!item.image_url))
  viewer.value={items:items.map(item=>({...tilePhoto(item),title:photoTitle(item)})),index:items.findIndex(item=>item.key===photo.key)}
  exploreFeedback(photo,'view')
}
function viewPhotoAt(index:number) {
  const photo=viewer.value?.items[index]
  if (photo) exploreFeedback(photo,'view')
}
function addBlocked() { if (blockExploreHost(blockedHost.value)) blockedHost.value='' }
function resetPreferences() { if (window.confirm('清除探索的喜好及排除紀錄？')) resetExplorePreferences() }
watch(form,()=>{ if (exploration.ready) void saveExploreForm() },{deep:true})
watch([expanded,tab,()=>route.name,()=>exploration.running,()=>photos.value.length],()=>{
  if (route.name!=='agent') return
  agentExplorationMode.value=expanded.value || tab.value==='history' ? 'SEARCH_FORM' :
    tab.value==='recommend' || photos.value.length ? 'SEARCH_RESULTS' : exploration.running ? 'SEARCH_RUNNING' : 'SEARCH_RESULTS'
},{immediate:true})
watch(()=>run.value?.id,()=>{broken.value=new Set();copyState.value=''})
const diagnostics=computed(()=>run.value ? explorationDiagnostics(run.value,groupedPhotos.value.filter(item=>canView(item) && run.value?.thumbnails?.[item.key]==='loaded').length,photos.value.length) : undefined)
function markThumbnail(key:string,loaded:boolean) {
  if (!run.value) return
  if (loaded) broken.value.delete(key)
  else broken.value.add(key)
  recordExploreThumbnail(run.value,key,loaded)
}
function retryThumbnail(key:string) { broken.value.delete(key) }
async function exportReport(download:boolean) {
  if (!diagnostics.value) return
  const report=JSON.stringify(diagnostics.value,null,2)
  if (!download) {
    try {await navigator.clipboard.writeText(report);copyState.value='已複製診斷'}
    catch {copyState.value='無法複製，請使用匯出 JSON'}
    return
  }
  const url=URL.createObjectURL(new Blob([report],{type:'application/json'}))
  const link=document.createElement('a')
  link.href=url
  link.download='world-photobook-image-diagnostics.json'
  link.click()
  window.setTimeout(()=>URL.revokeObjectURL(url),1000)
}
onMounted(()=>void openExploration().then(()=>{lastSearch=run.value?.intent.query || ''}))
onActivated(()=>void openExploration())
onDeactivated(()=>{ void saveExploreForm(true); stopExploration() })
</script>

<style scoped>
.exploration-page { padding-bottom: calc(144px + env(safe-area-inset-bottom)); }
.exploration-page.has-composer { padding-bottom: min(62dvh, 510px); }
.explore-head,.result-head { display:grid; gap:10px; margin-bottom:14px; }
.tabs { gap:6px; flex-wrap:wrap; align-items:center; }
.albums,.source-wall { display:grid; grid-template-columns:repeat(auto-fill,minmax(min(100%,155px),1fr)); gap:10px; }
.source-wall { grid-template-columns:repeat(auto-fit,minmax(min(100%,270px),1fr)); }
.photo-wall { columns:2; column-gap:8px; }
@media (min-width:800px) { .photo-wall { columns:4; } }
.tile { margin:0 0 8px; break-inside:avoid; overflow:hidden; border-radius:12px; background:var(--panel); }
.photo { width:100%; border:0; padding:0; background:#090909; color:inherit; cursor:zoom-in; display:block; }
.photo img { display:block; width:100%; height:auto; }
.photo img.unsized { aspect-ratio:auto 3 / 4; }
.tile { position:relative; }
.tile-controls { padding:2px 6px; display:flex; justify-content:flex-end; align-items:center; }
.tile-icon { display:grid; place-items:center; min-width:40px; min-height:36px; color:#ead4a7; border:0; background:none; cursor:pointer; }
.tile-heart[aria-pressed=true] { color:#e9c46a; }
.can-preview .tile-heart,.tile-quality { position:absolute; top:5px; background:#0009; border-radius:10px; }
.can-preview .tile-heart { right:5px; color:#fff; }
.can-preview .tile-heart[aria-pressed=true] { color:#e9c46a; }
.tile-quality { left:5px; padding:3px 5px; font-size:10px; color:#eee2c8; pointer-events:none; }
.tile-more summary { list-style:none; }
.tile-more summary::-webkit-details-marker { display:none; }
.tile-more[open] div { display:flex; flex-wrap:wrap; gap:4px; justify-content:flex-end; }
.tile-more .chip { font-size:.72rem; padding:3px 6px; }
.series-select { max-width:min(64vw,260px); }
.source-result,.history-row { margin:0 0 8px; }
.source-result { display:grid; align-content:start; gap:6px; }
.source-result p { margin:0; }
.history-row { display:flex; align-items:center; gap:10px; }
.history-open { display:grid; flex:1; gap:5px; text-align:left; background:transparent; color:inherit; border:0; }
.composer,.explore-toolbar { position:fixed; inset:auto max(8px,calc((100% - 720px)/2)) calc(64px + env(safe-area-inset-bottom)); z-index:36;
  background:var(--panel); border:1px solid var(--line-strong); margin:0; box-shadow:0 -8px 22px #0005; }
.composer { display:grid; gap:9px; max-height:min(73dvh,600px); overflow:auto; overscroll-behavior:contain; padding:10px 12px; }
.composer textarea { width:100%; resize:vertical; min-height:45px; font-size:16px; }
.compose-selects { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:6px; }
.compose-selects label { display:grid; min-width:0; gap:3px; font-size:.8rem; }
.compose-selects :is(.select,.input) { width:100%; min-width:0; }
.compose-head,.compose-submit { justify-content:space-between; gap:8px; align-items:center; flex-wrap:wrap; }
.explore-toolbar { display:flex; justify-content:space-between; align-items:center; gap:8px; padding:8px 12px; }
.explore-toolbar span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:.8rem; }
:global(.gallery-hidden) .explore-toolbar { bottom:calc(28px + env(safe-area-inset-bottom)); }
.explore-toolbar .btn { flex:none; }
summary { cursor:pointer; }
@media (min-width:761px) { .composer,.explore-toolbar { bottom:12px; } }
</style>
