<template>
  <main class="page">
    <h1 class="page-title">{{ diagnostics ? '搜尋診斷' : '全球智慧搜尋' }}</h1>
    <div class="row opts gallery-chrome"><RouterLink to="/discovery" class="chip">搜尋控制</RouterLink><RouterLink to="/search-diagnostics" class="chip">搜尋診斷</RouterLink><RouterLink to="/search-gallery" class="chip">歷史圖庫</RouterLink></div>
    <section v-if="!diagnostics" class="panel control" data-photo-controls>
      <form class="control" @submit.prevent="startRound" @change="savePreferences">
        <label>搜尋方向或公開人物 <input v-model.trim="searchState.settings.q" class="input" placeholder="例如：時尚雜誌的自然光人像" maxlength="120" /></label>
        <div class="row opts">
          <button type="button" class="chip" :disabled="!searchState.settings.q.trim()" @click="applyDirection">套用主題與語言建議</button>
          <span v-if="direction" class="muted small">{{ direction }}</span>
        </div>
        <div class="row opts">
          <label>模式 <select v-model="searchState.settings.mode" class="select"><option v-for="(label,key) in modes" :key="key" :value="key">{{ label }}</option></select></label>
          <label>目標 <input v-model.number="searchState.settings.target" class="input" type="number" min="1" max="5000" list="targets" /><datalist id="targets"><option v-for="n in [50,100,200,500]" :key="n" :value="n" /></datalist></label>
          <label>Brave 每次回傳 <select v-model.number="searchState.settings.imageCount" class="select"><option v-for="count in imageCounts" :key="count" :value="count">{{ count }}</option></select></label>
          <label>單次操作請求上限 <input v-model.number="searchState.settings.maxCalls" class="input" type="number" min="1" max="100" /></label>
        </div>
        <details><summary>主題、語言、地區與來源</summary>
          <div class="row opts">
            <label v-for="(topic,i) in themes" :key="topic"><input v-model="searchState.settings.topics" type="checkbox" :value="i" /> {{ topic }}</label>
          </div>
          <div class="row opts">
            <label v-for="(locale,key) in locales" :key="key"><input v-model="searchState.settings.languages" type="checkbox" :value="key" /> {{ locale[0] }}</label>
          </div>
          <div class="row opts">
            <label v-for="(label,key) in sourceNames" :key="key"><input v-model="searchState.settings.providers" type="checkbox" :value="key" /> {{ label }}</label>
          </div>
          <div class="row opts">
            <label>來源地區 <select v-model="searchState.settings.region" class="select"><option value="">依語言輪替</option><option v-for="code in regions" :key="code">{{ code }}</option></select></label>
            <label>最低已知長邊 <select v-model.number="searchState.settings.minEdge" class="select"><option :value="0">不限</option><option v-for="n in [640,1024,2048,3840]" :key="n">{{ n }}</option></select></label>
          </div>
        </details>
        <div class="row opts">
          <button class="btn primary" :disabled="!searchState.ready || searchState.running">開始搜尋</button>
          <button v-if="round?.status==='running'" type="button" class="btn" @click="stopRound('paused')">暫停</button>
          <button v-else-if="round && round.status!=='done'" type="button" class="btn" @click="resumeRound">繼續</button>
          <button v-if="searchState.running" type="button" class="btn danger" @click="stopRound()">停止</button>
        </div>
        <p v-if="searchState.error || searchState.sync" class="muted small" role="status">{{ searchState.error || searchState.sync }}</p>
      </form>
      <details>
        <summary>搜尋偏好</summary>
        <div class="row opts"><label><input v-model="searchState.pref.paused" type="checkbox" @change="savePreferences" /> 暫停學習</label>
          <button class="btn small" @click="reset">重設偏好</button></div>
        <div v-for="(weight,i) in searchState.pref.ratios" :key="i" class="row opts">
          <label>{{ ['已知喜好','相近主題','新主題'][i] }} <input class="input" type="number" min="0" max="100" :value="weight" @change="ratio(i,$event)" /></label>
        </div>
        <div v-for="(score,key) in searchState.pref.scores" :key="key" class="row opts">
          <span>{{ preferenceLabel(key) }}</span>
          <input class="input" type="number" :aria-label="preferenceLabel(key)" min="-100" max="100" :value="score" @change="weight(key,$event)" />
          <label><input type="checkbox" :checked="searchState.pref.locked.includes(key)" @change="lock(key)" /> 鎖定</label>
          <button class="chip" @click="delete searchState.pref.scores[key]; savePreferences()">取消</button>
        </div>
        <form class="row opts" @submit.prevent="blockHost">
          <input v-model.trim="host" class="input" aria-label="封鎖來源網域" placeholder="example.com" /><button class="btn small">封鎖網域</button>
        </form>
        <button v-for="value in searchState.pref.blocked" :key="value" class="chip" @click="unblock(value)">解除 {{ value }}</button>
      </details>
    </section>
    <section v-if="!diagnostics" class="panel control">
      <div class="row opts gallery-chrome">
        <button class="chip" :aria-pressed="!history" @click="history=false">本輪結果</button>
        <button class="chip" :aria-pressed="history" @click="history=true">歷史搜尋圖庫</button>
        <select :value="currentSort" class="select" aria-label="結果排序" @change="changeSort">
          <option value="personal">個人化</option><option value="relevant">相關性</option><option value="new">最新</option><option value="quality">最高畫質</option><option value="random">隨機</option>
        </select>
        <input :value="currentFilter" class="input" placeholder="篩選標題、來源或主題" aria-label="篩選結果" @change="changeFilter" />
        <label v-if="history">狀態 <select v-model="historyFilter" class="select" aria-label="歷史瀏覽狀態"><option value="">全部</option><option value="favorites">收藏</option><option value="seen">已瀏覽</option><option value="unseen">尚未瀏覽</option></select></label>
      </div>
      <div v-if="runs.length" class="row opts gallery-chrome">
        <label>搜尋紀錄 <select :value="searchState.current" class="select" :disabled="searchState.running" @change="select($event)">
          <option v-for="r in runs" :key="r.id" :value="r.id">{{ new Date(r.at).toLocaleString('zh-TW') }} · {{ r.settings.q || modes[r.settings.mode] }} · {{ r.keys.length }} 張</option>
        </select></label>
        <button v-if="round" class="chip" :disabled="searchState.running" @click="remove([round.id])">刪除此輪</button>
        <button v-if="history" class="chip" :disabled="searchState.running" @click="remove(runs.map(r=>r.id))">清除搜尋紀錄</button>
      </div>
      <p v-if="round" class="muted small">本輪 {{ round.keys.length }} / {{ round.settings.target }} 張 · {{ statuses[round.status] }}。來源未授權索引的搜尋結果僅供當次瀏覽。</p>
      <div class="grid photos" data-photo-wall>
        <article v-for="(item,i) in visible" :key="item.key">
          <button class="photo" @click="open(i)">
            <img :src="item.thumb_url" loading="lazy" referrerpolicy="no-referrer" :alt="item.title" @error="broken.add(item.key)" />
          </button>
          <a :href="item.page_url" target="_blank" rel="noopener noreferrer" class="gold">{{ item.title || item.host }}</a>
          <span class="muted small">{{ broken.has(item.key) ? '來源縮圖無法載入' : sourceNames[item.source] }} · {{ item.license || '來源頁授權待核對' }}<template v-if="item.author"> · {{ item.author }}</template></span>
          <div class="row opts gallery-chrome"><button v-if="canKeepPhoto(item)" class="chip" @click="changePhoto(item,'favorite')">{{ item.favorite ? '取消收藏' : '收藏' }}</button>
            <button class="chip" @click="changePhoto(item,'dislike')">不感興趣</button>
            <button class="chip" @click="similar(item)">相近主題</button>
            <button v-if="history && !searchState.running && !item.favorite" class="chip" @click="removeItem(item.key)">刪除</button></div>
        </article>
      </div>
      <button v-if="limit<shown.length" class="btn" @click="limit+=60">顯示更多</button>
    </section>
    <section v-if="round" class="panel control" id="search-diagnostics" :class="{ 'gallery-chrome': !diagnostics }">
      <h2 class="serif">搜尋診斷</h2>
      <p>任務 {{ round.records.length }} · 原始 {{ totals.raw }} · 有效 {{ totals.accepted }} · 重複 {{ totals.duplicate }} · 低相關 {{ low }} · 請求 {{ totals.calls }}</p>
      <p v-if="broken.size">縮圖載入失敗 {{ broken.size }} 張</p>
      <div v-for="(stat,source) in perSource" :key="source" class="small">{{ sourceNames[source] }} · 成功 {{ stat?.ok }}/{{ stat?.total }} · 請求 {{ stat?.calls }}<template v-if="stat?.remaining!=null"> · 本月餘額 {{ stat?.remaining }}</template></div>
      <details v-for="(entry,i) in round.records" :key="i">
        <summary>{{ entry.query }} · {{ entry.locale }} / {{ entry.country }} · {{ sourceNames[entry.source] }} 第 {{ entry.page }} 頁 · {{ entry.raw }} → {{ entry.accepted }}</summary>
        <p class="muted small">{{ entry.error || entry.ms + ' ms' }} · API {{ entry.calls }} 次</p>
        <ul v-if="Object.keys(entry.excluded).length"><li v-for="(count,reason) in entry.excluded" :key="reason">{{ reason }} {{ count }}</li></ul>
      </details>
    </section>
    <p v-if="diagnostics && !round" class="muted">目前沒有可檢視的搜尋紀錄。</p>
    <ImmersiveViewer v-if="viewer" :photos="viewer.photos" :start="viewer.start" @index="viewNext" @close="viewer=null" />
  </main>
</template>

<script setup lang="ts">
import { computed, nextTick, onActivated, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { imageCounts } from '../photo-browsing/image-search-service'
import ImmersiveViewer from '../components/ImmersiveViewer.vue'
import { searchState,startRound,resumeRound,stopRound,selectRound,rememberView,deleteRounds,deletePhoto,changePhoto,savePreferences } from '../global-search/engine'
import { locales,themes,sourceNames,modes,defaultPreference,suggestDirection,type Source } from '../global-search/plan'
import { canKeepPhoto,rank,type Photo,type Sort } from '../global-search/results'
defineOptions({name:'Discovery'})
const statuses={paused:'已暫停',running:'搜尋中',stopped:'已停止',done:'已完成'}
const regions=[...new Set(Object.values(locales).map(l=>l[1]))]
const round=computed(()=>searchState.rounds[searchState.current])
const runs=computed(()=>Object.values(searchState.rounds).sort((a,b)=>b.at-a.at))
const route=useRoute()
const diagnostics=computed(()=>route.query.view==='diagnostics')
const history=ref(false)
watch(()=>route.query.view,view=>{if(route.name==='discovery') history.value=view==='history'},{immediate:true})
const historySort=ref<Sort>('new'), historyQuery=ref(''), historyFilter=ref(''), host=ref(''), limit=ref(60)
const direction=ref('')
function applyDirection() {
  const choice=suggestDirection(searchState.settings.q)
  Object.assign(searchState.settings,choice)
  direction.value=[...(choice.topics||[]).map(topic=>themes[topic]),...(choice.languages||[]).map(locale=>locales[locale][0])].join(' · ') || '保留目前搜尋條件'
  void savePreferences()
}
const broken=reactive(new Set<string>())
const currentSort=computed(()=>history.value?historySort.value:round.value?.sort||'personal')
const currentFilter=computed(()=>history.value?historyQuery.value:round.value?.filter||'')
const shown=computed(()=>{
  const items=history.value?Object.values(searchState.photos).filter(canKeepPhoto):(round.value?.keys||[]).map(key=>searchState.photos[key]).filter(Boolean)
  const filter=currentFilter.value.toLowerCase()
  return rank(items.filter(item=>(!history.value || !historyFilter.value ||
    (historyFilter.value==='favorites'?item.favorite:historyFilter.value==='seen'?item.viewedAt:!item.viewedAt)) &&
    (!filter || [item.title,item.description,item.host,themes[item.topic],sourceNames[item.source]]
      .join(' ').toLowerCase().includes(filter))),currentSort.value,searchState.pref,round.value?.at)
})
const low=computed(()=>shown.value.filter(p=>p.relevance<.25).length)
const visible=computed(()=>shown.value.slice(0,limit.value))
const viewer=ref<{photos:Photo[];start:number}|null>(null)
const totals=computed(()=>(round.value?.records||[]).reduce((acc,r)=>({
  raw:acc.raw+r.raw,accepted:acc.accepted+r.accepted,calls:acc.calls+r.calls,duplicate:acc.duplicate+(r.excluded['重複圖片']||0),
}),{raw:0,accepted:0,calls:0,duplicate:0}))
const perSource=computed(()=>{
  const out:Partial<Record<Source,{ok:number;total:number;calls:number;remaining?:number}>>={}
  for (const r of round.value?.records||[]) {
    const s=out[r.source] ||= {ok:0,total:0,calls:0}
    s.ok+=r.error?0:1; s.total++; s.calls+=r.calls
    if (r.remaining!=null) s.remaining=r.remaining
  }
  return out
})
function open(i:number) { changePhoto(visible.value[i],'view'); viewer.value={photos:visible.value,start:i} }
function viewNext(i:number) {
  const photo=viewer.value?.photos[i]
  if (photo) changePhoto(photo,'view')
}
function similar(photo:Photo) {
  searchState.settings.topics=[photo.topic]
  searchState.settings.q=photo.title.split(/\s[|–—]\s/)[0].slice(0,120)
  void savePreferences()
  window.scrollTo({top:0,behavior:'smooth'})
}
function changeSort(event:Event) {
  const value=(event.target as HTMLSelectElement).value as Sort
  if (history.value) historySort.value=value
  else if (round.value) { round.value.sort=value; void rememberView(round.value) }
}
function changeFilter(event:Event) {
  const value=(event.target as HTMLInputElement).value
  if (history.value) historyQuery.value=value
  else if (round.value) { round.value.filter=value; void rememberView(round.value) }
}
function select(event:Event) { selectRound((event.target as HTMLSelectElement).value) }
function remove(ids:string[]) { if (confirm(`刪除 ${ids.length} 筆搜尋紀錄？共用或已收藏的圖片會保留。`)) void deleteRounds(ids) }
function removeItem(key:string) { if (confirm('從歷史搜尋移除此圖片索引？')) void deletePhoto(key) }
function reset() { if (confirm('清除搜尋偏好及封鎖設定？搜尋紀錄會保留。')) { searchState.pref=defaultPreference(); void savePreferences() } }
function ratio(index:number,e:Event) { searchState.pref.ratios[index]=Math.max(0,Math.min(100,Number((e.target as HTMLInputElement).value)||0)); void savePreferences() }
function weight(key:string,e:Event) { searchState.pref.scores[key]=Math.max(-100,Math.min(100,Number((e.target as HTMLInputElement).value)||0)); void savePreferences() }
function lock(key:string) { const p=searchState.pref; p.locked=p.locked.includes(key)?p.locked.filter(k=>k!==key):[...p.locked,key]; void savePreferences() }
function preferenceLabel(key:string) { return key.startsWith('topic:')?themes[Number(key.slice(6))]:key.replace(/^(host|lang):/,'') }
function blockHost() {
  let value=host.value.toLowerCase()
  try { value=new URL(value.includes('://')?value:'https://'+value).hostname } catch { return }
  if (!searchState.pref.blocked.includes(value)) searchState.pref.blocked.push(value)
  host.value=''; void savePreferences()
}
function unblock(value:string) { searchState.pref.blocked=searchState.pref.blocked.filter(v=>v!==value); void savePreferences() }
let scrollTimer:number
function rememberScroll() {
  window.clearTimeout(scrollTimer)
  scrollTimer=window.setTimeout(()=>{ if (round.value && location.hash.startsWith('#/discovery') && !history.value) {
    round.value.scroll=window.scrollY; void rememberView(round.value)
  }},200)
}
async function restoreScroll() { await nextTick(); if (round.value?.scroll && !history.value) window.scrollTo(0,round.value.scroll) }
watch(()=>searchState.current,()=>{ limit.value=60; void restoreScroll() })
onMounted(()=>window.addEventListener('scroll',rememberScroll,{passive:true}))
onActivated(restoreScroll)
onBeforeUnmount(()=>{window.removeEventListener('scroll',rememberScroll);window.clearTimeout(scrollTimer)})
</script>
<style scoped>
.control { display:grid; gap:.8rem; margin-bottom:1rem }
.opts { flex-wrap:wrap; align-items:center; gap:.45rem }
.opts .input[type=number] { width:6rem }
.photos { display:grid; gap:.8rem; grid-template-columns:repeat(auto-fill,minmax(140px,1fr)) }
.photos article { min-width:0; display:grid; gap:.25rem; align-content:start; overflow-wrap:anywhere }
.photo { width:100%; padding:0; background:var(--bg3); border:0; aspect-ratio:3/4 }
.photo img { width:100%; height:100%; object-fit:cover }
</style>
