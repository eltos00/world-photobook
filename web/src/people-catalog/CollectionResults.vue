<template>
  <section aria-label="人物搜尋結果">
    <div class="panel summary" data-photo-controls>
      <p>{{ run.next }}／{{ run.jobs.length }} 批 · API {{ run.apiCalls }} 次</p>
      <p>回傳 {{ stats.raw }} 筆 · 有效圖片 {{ stats.images }} 張 · 重複 {{ stats.duplicates }} 張 · 載入失敗 {{ failures }} 張</p>
      <p>待確認 {{ stats.pending }} 張 · 已加入人物相簿 {{ added }} 張</p>
      <p v-if="run.error" role="alert" class="warn">{{ run.error }}</p>
      <p v-else-if="!stats.images && run.status==='done'" class="muted">{{ emptyReason }}</p>
      <p v-else-if="!stats.images && run.status==='running'" role="status" class="muted">等待第一批圖片…</p>
    </div>
    <div v-if="pictures.length" class="results-wall" data-photo-wall>
      <div v-for="{hit,image} in pictures" :key="hit.id" class="result">
        <SearchPhotoTile :image="image" :badge="image.display ? '可站內檢視' : '來源縮圖'" @open="$emit('open',pictures.map(viewerPicture),image.resultId)"
          @failed="record(hit.id,{failure:$event})" @loaded="clearFailure(hit.id)" />
        <button class="tile-heart gallery-chrome" type="button" data-photo-controls
          :aria-label="favoriteIds.has(image.assetId) ? '取消收藏結果' : '收藏結果'" :aria-pressed="favoriteIds.has(image.assetId)" @click="toggleFavorite(hit,image)">
          <Icon name="heart" :size="19" :filled="favoriteIds.has(image.assetId)" />
        </button>
        <div class="row actions gallery-chrome" data-photo-controls>
          <a :href="image.sourcePageUrl" class="tile-icon" aria-label="前往原始來源" target="_blank" rel="noopener noreferrer"><Icon name="external" :size="16" /></a>
          <details>
            <summary class="tile-icon" aria-label="更多照片操作">⋯</summary>
            <p class="muted tiny">{{ hit.matchStatus==='matched' ? '來源文字與人物相符' : '來源人物待確認' }}</p>
            <button v-if="hit.photo" class="chip" :disabled="linked(hit)" @click="$emit('link',hit)">{{ linked(hit) ? '已加入' : hit.workId ? '加入指定作品' : '加入人物相簿' }}</button>
            <button class="chip" @click="record(hit.id,{excluded:true})">排除</button>
          </details>
        </div>
      </div>
    </div>
    <details v-if="excluded.length" class="summary"><summary>已排除 {{ excluded.length }} 張</summary>
      <div v-for="hit in excluded" :key="hit.id" class="row">{{ hit.title }}
        <button class="chip" @click="record(hit.id,{excluded:false})">還原</button>
      </div>
    </details>
    <details v-if="sourceLinks.length" class="summary"><summary>只有來源連結（{{ sourceLinks.length }} 筆）</summary>
      <p v-for="hit in sourceLinks" :key="hit.id"><a :href="hit.url" target="_blank" rel="noopener noreferrer" class="gold">{{ hit.title || '來源頁面' }} ↗</a></p>
    </details>
    <details class="summary">
      <summary>搜尋診斷</summary>
      <p v-for="(job,i) in run.jobs" :key="i">{{ job.q }} · {{ job.provider }} · 圖片搜尋 · {{ run.diagnostics?.find(item=>item.index===i)?.status || (i<run.next ? '歷史批次' : '等待') }}</p>
      <div v-for="batch in run.diagnostics" :key="batch.index" class="muted small">
        <p>第 {{ batch.index+1 }} 批 · 回傳 {{ batch.raw }} 筆 · 解析 {{ batch.images }} 張 · 來源連結 {{ batch.links }} 筆 · 無法解析 {{ batch.restricted }} 筆</p>
        <p v-if="batch.reason">{{ batch.reason }}</p>
        <p v-for="service in batch.engines" :key="service.engine">{{ service.engine }} · {{ service.status }} · 回傳 {{ service.raw }} 筆</p>
      </div>
      <p v-for="[id,item] in failedRows" :key="id">{{ run.hits.find(hit=>hit.id===id)?.title }} · {{ item.failure }}</p>
      <p>人物關聯相符 {{ run.hits.filter(hit=>hit.matchStatus==='matched').length }} 筆。歷史{{ run.diagnostics ? '已寫入本機' : '來自舊版紀錄' }}。</p>
      <button class="btn small" @click="copy">複製診斷</button>
      <button class="btn small" @click="download">匯出 JSON</button>
      <span class="muted" role="status">{{ notice }}</span>
    </details>
  </section>
</template>
<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import Icon from '../components/Icon.vue'
import SearchPhotoTile from '../components/SearchPhotoTile.vue'
import { searchViewerPhoto, type SearchImage } from '../photo-browsing/search-result'
import { collectionImage, collectionStats, type CollectionRun, type CollectionHit } from './collection'
import { catalogChanged, collectionDisposition, photoFavorites, saveCollectionDisposition, setPictureFavorite, type ResultDisposition } from './store'

const props=defineProps<{run:CollectionRun;linked:(hit:CollectionHit)=>boolean}>()
defineEmits<{open:[items:ReturnType<typeof searchViewerPhoto>[],id:string];link:[hit:CollectionHit]}>()
const state=shallowRef<Record<string,ResultDisposition>>({})
const notice=ref('')
const favoriteIds=shallowRef(new Set<string>())
async function syncFavorites(){
  try {favoriteIds.value=new Set((await photoFavorites()).map(item=>item.id))}
  catch(error){notice.value=(error as Error).message}
}
watch(catalogChanged,syncFavorites,{immediate:true})
function viewerPicture({hit,image}:{hit:CollectionHit;image:SearchImage}){
  return {...searchViewerPhoto(image),targetPersonId:hit.targetPersonId || props.run.personId,
    searchSessionId:hit.searchSessionId || props.run.id,photoId:hit.photo?.id || image.resultId,
    matchedPersonId:hit.matchedPersonId,matchStatus:hit.matchStatus || 'pending',
    temp_display:hit.temporary,license:hit.photo?.license}
}
async function toggleFavorite(hit:CollectionHit,image:SearchImage){
  try {await setPictureFavorite(viewerPicture({hit,image}),!favoriteIds.value.has(image.assetId));await syncFavorites()}
  catch(error){notice.value=(error as Error).message}
}
watch(()=>props.run.id,async(id,_,cleanup)=>{
  let current=true
  cleanup(()=>{current=false})
  state.value={}
  try {const loaded=await collectionDisposition(id);if (current) state.value=loaded}
  catch(error){if(current) notice.value=(error as Error).message}
},{immediate:true,flush:'sync'})
const stats=computed(()=>collectionStats(props.run))
const pictures=computed(()=>props.run.hits.flatMap(hit=>{
  const image=collectionImage(hit)
  return image && !state.value[hit.id]?.excluded ? [{hit,image}] : []
}))
const added=computed(()=>props.run.hits.filter(hit=>hit.photo && props.linked(hit)).length)
const excluded=computed(()=>props.run.hits.filter(hit=>state.value[hit.id]?.excluded))
const failedRows=computed(()=>Object.entries(state.value).filter(([,item])=>item.failure))
const failures=computed(()=>failedRows.value.length)
const sourceLinks=computed(()=>props.run.hits.filter(hit=>!collectionImage(hit) && hit.url))
const emptyReason=computed(()=>!props.run.snapshot ? '舊版紀錄未保存可用圖片。可從原搜尋詞重新蒐集。' :
  stats.value.raw ? '這批回傳的資料沒有合規且可解析的圖片網址，請查看來源連結或診斷。' : '圖片服務這次未回傳圖片。請查看各引擎狀態，或調整搜尋詞。')
async function record(id:string,patch:ResultDisposition) {
  const runId=props.run.id
  const item={...state.value[id],...patch}
  state.value={...state.value,[id]:item}
  try { await saveCollectionDisposition(runId,id,patch) }
  catch (error) {notice.value=(error as Error).message}
}
function clearFailure(id:string){if(state.value[id]?.failure) void record(id,{failure:''})}
function report(){
  const redact=(value:string)=>value.replace(/(?:https?:\/\/|Bearer\s+)\S+|(?:api[_ -]?key|token|password)\s*[:=]\s*\S+/gi,'[已隱藏]')
  return JSON.stringify({id:props.run.id,type:'images',status:props.run.status,history:'IndexedDB',
    jobs:props.run.jobs.map(({q,...job})=>({...job,q:redact(q)})),stats:stats.value,
    batches:props.run.diagnostics || [],failed:failedRows.value.map(([,item])=>item.failure),albumLinks:added.value},null,2)
}
async function copy(){try {await navigator.clipboard.writeText(report());notice.value='已複製診斷'} catch {notice.value='複製失敗，可匯出 JSON'}}
function download(){
  const href=URL.createObjectURL(new Blob([report()],{type:'application/json'}))
  const a=document.createElement('a')
  a.href=href;a.download='人物圖片搜尋診斷.json';a.click()
  setTimeout(()=>URL.revokeObjectURL(href),1000)
}
</script>
<style scoped>
.summary{padding:10px;margin:10px 0}.summary p{margin:5px 0}.results-wall{columns:2 145px;column-gap:8px}
@media(min-width:900px){.results-wall{columns:4 180px}}
.result{position:relative;break-inside:avoid;margin-bottom:10px;padding:4px;border:1px solid var(--line);border-radius:8px}.actions{gap:4px;justify-content:flex-end;align-items:flex-start}
.tile-heart,.tile-icon{display:grid;place-items:center;min-width:38px;min-height:36px;background:none;border:0;color:#ead4a7;cursor:pointer;list-style:none}
.tile-icon::-webkit-details-marker{display:none}
.tile-heart{position:absolute;top:9px;right:9px;border-radius:10px;background:#0009;color:#fff}
.tile-heart[aria-pressed=true]{color:#e9c46a}
</style>
