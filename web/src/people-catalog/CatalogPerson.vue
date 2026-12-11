<template>
  <div class="page">
    <router-link class="gold" to="/people">← 人物圖鑑</router-link>
    <p v-if="status" role="status" class="muted">{{ status }}</p>
    <template v-if="person">
      <header class="head gallery-chrome">
        <div class="cover">
          <img v-if="person.catalogCover && !person.catalogCover.needsRepair" :src="person.catalogCover.coverThumbnail" :alt="person.name+'封面'" referrerpolicy="no-referrer" />
          <img v-else-if="cover" :src="cover.thumb_url" :alt="person.name+'封面'" referrerpolicy="no-referrer" />
          <span v-else class="serif">{{ person.name.charAt(0) }}</span>
        </div>
        <div>
          <h1 class="serif">{{ person.name }}</h1>
          <p class="muted">{{ names.filter(name=>name!==person!.name).join(' · ') }}</p>
          <p>{{ person.categories.join('、') }}</p>
          <p>{{ person.birth || '出生日期待確認' }} <span v-if="age !== null"> · {{ age }} 歲</span><span v-if="person.height"> · {{ person.height }} cm</span></p>
          <div class="row">
            <button class="btn" :aria-pressed="!!person.favorite" @click="save({favorite:!person.favorite})">{{ person.favorite ? '取消收藏人物' : '收藏人物' }}</button>
            <button class="btn" @click="edit">編輯資料</button>
            <button v-if="person.catalogCover?.image && !person.catalogCover.needsRepair" class="btn small" @click="viewCatalogCover">檢視封面</button>
            <router-link v-if="person.cloudId" class="btn" :to="'/person/'+person.cloudId">雲端人物檔案</router-link>
          </div>
          <p v-if="person.catalogCover?.coverSourceUrl" class="muted small">
            <a class="gold" :href="person.catalogCover.coverSourceUrl" target="_blank" rel="noopener noreferrer">封面來源 ↗</a>
            <span v-if="person.catalogCover.coverMatchStatus==='probable'"> · Brave 參考封面，人物尚未確認</span>
            {{ [person.catalogCover.author,person.catalogCover.license].filter(Boolean).join(' · ') }}
          </p>
        </div>
      </header>
      <div class="row actions gallery-chrome">
        <button class="btn primary" @click="openCollection()">蒐集照片</button>
        <button v-if="person.cover" class="btn small" :aria-pressed="!!person.coverLocked" @click="save({coverLocked:!person.coverLocked})">{{ person.coverLocked ? '解除封面鎖定' : '鎖定封面' }}</button>
        <span v-if="!online" class="muted">離線</span>
      </div>
      <PersonCollection v-if="collectionOpen" :person="person" :online="online" :selected-work="selectedWork" :resume="resumeRun" :restored="restoredRun"
        @close="collectionOpen=false" @started="startResults" @saved="collectionSaved" />
        <button v-if="restoredRun" class="btn small" @click="resultsArea?.scrollIntoView({block:'start'})">跳到歷史圖片</button>
      <div class="row actions gallery-chrome" aria-label="人物圖鑑分頁">
        <button v-for="label in tabs" :key="label" class="chip" :class="{on:tab===label}" :aria-pressed="tab===label" @click="chooseTab(label)">{{ label }}</button>
      </div>
      <template v-if="tab==='全部照片' || tab==='收藏照片'">
        <div class="row actions gallery-chrome" v-if="photos.length && tab==='全部照片'">
          <button class="btn small" @click="pickMode=!pickMode">{{ pickMode ? '取消選取' : '批次管理' }}</button>
          <template v-if="pickMode && picked.length">
            <input class="input" v-model.trim="albumName" placeholder="新相簿名稱" aria-label="新相簿名稱" />
            <button class="btn small" :disabled="!albumName" @click="createAlbum">建立相簿</button>
            <button class="btn small" @click="removePicked">移除關聯</button>
            <select v-if="person.works.length" class="select" aria-label="寫真作品" v-model="workId"><option value="">選擇寫真作品</option><option v-for="work in person.works" :key="work.id" :value="work.id">{{ work.title }}</option></select>
            <button v-if="workId" class="btn small" @click="addToWork">關聯至作品</button>
          </template>
        </div>
        <p v-if="!shownPhotos.length" class="empty">{{ tab==='收藏照片' ? '尚未收藏照片。' : '尚未收錄照片。' }}</p>
        <div v-else class="photogrid" data-photo-wall>
          <div v-for="photo in shownPhotos.slice(0,visibleCount)" :key="photo.id" class="tile">
            <label v-if="pickMode" class="pick"><input v-model="picked" type="checkbox" :value="photo.id" /> 選取</label>
            <button type="button" class="photo" :aria-label="'檢視照片 '+(photo.title || '')" @click="openPhoto(shownPhotos,photo.id)">
              <img :src="photo.thumb_url" loading="lazy" referrerpolicy="no-referrer" :alt="photo.title" />
            </button>
            <button class="btn small" :aria-label="(isFavorite(photo.id) ? '取消收藏 ' : '收藏 ')+photo.title" :aria-pressed="isFavorite(photo.id)" @click="toggleFavoritePhoto(photo)">{{ isFavorite(photo.id) ? '♥' : '♡' }}</button>
            <button v-if="pickMode" class="btn small" :disabled="person.coverLocked" @click="save({cover:photo.id,coverLocked:true})">設為人物封面</button>
          </div>
        </div>
        <button v-if="shownPhotos.length>visibleCount" class="btn" @click="visibleCount+=48">載入更多照片</button>
      </template>
      <section v-else-if="tab==='搜尋結果'" ref="resultsArea" class="collection-results">
        <h2 class="serif gallery-chrome">{{ restoredRun && searchRun?.id===restoredRun.id ? '已保存搜尋結果' : '本次搜尋結果' }}</h2>
        <CollectionResults v-if="searchRun" :key="searchRun.id" :run="searchRun" :linked="linkedHit" @open="openPhoto" @link="confirmHit" />
        <p v-else class="muted">正在建立圖片搜尋…</p>
      </section>
      <template v-else-if="tab==='個人相簿'">
        <p v-if="!albums.length" class="empty">尚無相簿。可在全部照片批次選取後建立。</p>
        <div v-for="album in albums" :key="album.id" class="panel item">
          <b>{{ album.title }}</b> · {{ fromIds(album.photoIds).length }} 張
          <button class="btn small" @click="openPhoto(fromIds(album.photoIds))" :disabled="!fromIds(album.photoIds).length">瀏覽相簿</button>
        </div>
      </template>
      <template v-else-if="tab==='寫真作品'">
        <p v-if="!person.works.length" class="empty">尚無收錄書目。</p>
        <section v-for="[year,group] in worksByYear" :key="year">
          <h2 class="serif">{{ year }}</h2>
          <div v-for="work in group" :key="work.id" class="panel item">
            <b>{{ work.title }}</b>
            <p class="muted">{{ [work.original!==work.title ? work.original : '',work.publisher,work.type,work.isbn,work.verification].filter(Boolean).join(' · ') }}</p>
            <button class="btn small" @click="openCollection(work.id)">蒐集作品照片</button>
            <button class="btn small" @click="openPhoto(workPhotos(work.id))" :disabled="!workPhotos(work.id).length">{{ workPhotos(work.id).length }} 張</button>
          </div>
        </section>
      </template>
      <template v-else-if="tab==='搜尋歷史'">
        <p v-if="!history.length" class="empty">尚未執行搜尋。</p>
        <article v-for="entry in history" :key="entry.id" class="panel item">
          <b>{{ entry.jobs[0]?.q }}</b>
          <p class="muted">{{ new Date(entry.updated).toLocaleString() }} · {{ entry.next }}／{{ entry.jobs.length }} 批 · {{ collectionStats(entry).images }} 張圖片 · {{ collectionStats(entry).links }} 筆來源連結</p>
          <p v-if="entry.error" class="muted">{{ entry.error }}</p>
          <button class="btn small" @click="openHistory(entry)" :disabled="searchRun?.status==='running'">查看已保存結果</button>
          <button v-if="entry.next<entry.jobs.length && entry.status!=='stopped'" class="btn small" @click="openCollection(undefined,entry)" :disabled="searchRun?.status==='running'">繼續未完成批次</button>
        </article>
      </template>
      <template v-else>
        <section class="panel item">
          <h2 class="serif">個人資料</h2>
          <p>{{ person.verification }}</p>
          <p v-for="(value,key) in person.reference" v-show="value" :key="key"><b>{{ key }}</b> {{ value }}</p>
          <details v-if="person.raw"><summary>附件原始資料</summary><p>{{ person.raw }}</p></details>
          <details><summary>附件 ID 與版本</summary><p v-for="external in person.externalIds" :key="external.version+external.id">{{ external.id }} · {{ external.version }}</p></details>
        </section>
        <section class="panel item" v-if="online && authState.isOwner">
          <h2 class="serif">關聯既有雲端人物</h2>
          <button class="btn small" @click="findCloud">找站內雲端人物</button>
          <div v-for="p in cloudMatches" :key="p.id" class="row item">
            <router-link class="gold" :to="'/person/'+p.id">{{ p.name_zh || p.name_original }}</router-link>
            <button class="btn small" @click="connectCloud(p.id)">確認是同一人</button>
          </div>
          <button v-if="person.cloudId" class="btn small" @click="syncCloudPhotos">匯入已確認的雲端照片</button>
        </section>
      </template>
      <ImmersiveViewer v-if="viewer" :photos="viewer.photos" :start="viewer.start" :source-mode="viewer.sourceMode" :title="person.name" @close="viewer=undefined" />
    </template>
    <Modal :open="editOpen" title="編輯本機人物資料" @close="editOpen=false">
      <label class="field">姓名<input v-model.trim="draft.name" class="input"/></label>
      <label class="field">原文姓名<input v-model.trim="draft.original" class="input"/></label>
      <label class="field">英文姓名<input v-model.trim="draft.english" class="input"/></label>
      <label class="field">別名（、分隔）<input v-model.trim="draft.aliases" class="input"/></label>
      <label class="field">出生日期<input v-model="draft.birth" class="input" type="date"/></label>
      <label class="field">身高（公分）<input v-model="draft.height" class="input" type="number" min="100" max="240"/></label>
      <label><input v-model="draft.locked" type="checkbox"/> 鎖定修正資料</label>
      <button type="button" class="btn primary" @click="commitEdit">儲存</button>
    </Modal>
  </div>
</template>
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { authState, get } from '../api'
import ImmersiveViewer from '../components/ImmersiveViewer.vue'
import Modal from '../components/Modal.vue'
import { ageFromBirth } from '../image-analysis/profile-fields'
import PersonCollection from './PersonCollection.vue'
import { personTab, savePersonTab } from './preferences'
import CollectionResults from './CollectionResults.vue'
import { collectionStats, type CollectionHit, type CollectionRun } from './collection'
import { searchViewerPhoto } from '../photo-browsing/search-result'
import { personNames, type Person, type Work } from './import'
import { addBookPhotos, byPerson, catalogChanged, eligiblePhoto, favoritePhotoIds, getPerson, linkPhotos, personPhotos, personPreviewFavorites, removePending, saveAlbum, setPictureFavorite, unlinkPhoto, updatePerson, type Album, type FavoritePicture, type Photo } from './store'
const props=defineProps<{id:string}>()
const router=useRouter()
const route=useRoute()
const person=shallowRef<Person>()
const photos=shallowRef<Photo[]>([])
const albums=shallowRef<Album[]>([])
const bookLinks=shallowRef<{bookId:string;photoId:string}[]>([])
const status=ref('')
const tabs=['全部照片','搜尋結果','個人相簿','寫真作品','收藏照片','搜尋歷史','個人資料'] as const
const tab=ref<typeof tabs[number]>('全部照片')
const collectionOpen=ref(route.query.collect==='1')
const selectedWork=ref<string>()
const resumeRun=shallowRef<CollectionRun>()
const history=shallowRef<CollectionRun[]>([])
const favorites=shallowRef<string[]>([])
const previewFavorites=shallowRef<FavoritePicture[]>([])
const shownPhotos=computed(()=>tab.value==='收藏照片' ? [...photos.value.filter(photo=>favorites.value.includes(photo.id)),...previewFavorites.value] : photos.value)
function isFavorite(id:string){return favorites.value.includes(id) || previewFavorites.value.some(photo=>photo.id===id)}
const online=ref(navigator.onLine)
const syncOnline=()=>{online.value=navigator.onLine}
const pickMode=ref(false)
const picked=ref<string[]>([])
const visibleCount=ref(48)
const albumName=ref('')
const workId=ref('')
const editOpen=ref(false)
const draft=reactive({name:'',original:'',english:'',aliases:'',birth:'',height:'',locked:true})
const searchRun=shallowRef<CollectionRun>()
const restoredRun=shallowRef<CollectionRun>()
const resultsArea=ref<HTMLElement>()
type ViewerItem=(Photo|ReturnType<typeof searchViewerPhoto>) & {matchedPersonId?:string;matchStatus?:string}
const viewer=shallowRef<{photos:ViewerItem[];start:number;sourceMode:boolean}>()
const cloudMatches=shallowRef<{id:number;name_zh?:string;name_original?:string}[]>([])
const cover=computed(()=>photos.value.find(p=>p.id===person.value?.cover) || photos.value[0])
const names=computed(()=>person.value ? [...new Set(personNames(person.value))] : [])
const age=computed(()=>person.value?.birth ? ageFromBirth(person.value.birth) : null)
const fromIds=(ids:string[])=>ids.flatMap(id=>{const photo=photos.value.find(p=>p.id===id);return photo ? [photo] : []})
const workPhotos=(id:string)=>fromIds(bookLinks.value.filter(link=>link.bookId===id).map(link=>link.photoId))
const worksByYear=computed(()=>{
  const groups=new Map<string,Work[]>()
  for (const work of [...(person.value?.works || [])].sort((a,b)=>(b.year || 0)-(a.year || 0))) {
    const year=work.year ? String(work.year) : '年份待查'
    groups.set(year,[...(groups.get(year) || []),work])
  }
  return [...groups]
})
async function run(job:()=>Promise<void>) {
  try {await job()} catch(e) {status.value=(e as Error).message}
}
async function load() {
  const id=props.id
  const record=await getPerson(id)
  if (id!==props.id) return
  if (record?.mergedInto) {await router.replace({name:'catalog-person',params:{id:record.mergedInto}});return}
  if (record && record.id!==id) {await router.replace({name:'catalog-person',params:{id:record.id},query:route.query});return}
  person.value=record
  if (!record) {status.value='本機沒有此人物'; return}
  const result=await Promise.all([personPhotos(id),byPerson<Album>('person_albums',id),byPerson<{bookId:string;photoId:string}>('photobook_photos',id),favoritePhotoIds(id),byPerson<CollectionRun>('collection_runs',id),personPreviewFavorites(id)])
  if (id!==props.id) return
  photos.value=result[0]
  albums.value=result[1]
  bookLinks.value=result[2]
  favorites.value=result[3]
  previewFavorites.value=result[5]
  history.value=result[4].sort((a,b)=>b.updated.localeCompare(a.updated))
  if (tab.value==='搜尋結果' && !searchRun.value && history.value[0]) searchRun.value=history.value[0]
}
onMounted(()=>{window.addEventListener('online',syncOnline);window.addEventListener('offline',syncOnline)})
onBeforeUnmount(()=>{window.removeEventListener('online',syncOnline);window.removeEventListener('offline',syncOnline)})
watch(()=>props.id,()=>{status.value='';searchRun.value=undefined;restoredRun.value=undefined;viewer.value=undefined;picked.value=[];const recent=personTab(props.id);tab.value=tabs.find(value=>value===recent) || '全部照片';visibleCount.value=48; void run(async()=>{await load(); if (person.value) await updatePerson(person.value.id,{visited:new Date().toISOString()})})},{immediate:true})
watch(catalogChanged,()=>{void run(load)})
function chooseTab(label:typeof tabs[number]){tab.value=label;savePersonTab(props.id,label);picked.value=[];pickMode.value=false}
function viewCatalogCover(){
  const cover=person.value?.catalogCover
  if (cover?.image) openPhoto([{...searchViewerPhoto(cover.image),author:cover.author,license:cover.license} as ViewerItem])
}
function openPhoto(items:ViewerItem[],id?:string){if(items.length) viewer.value={photos:items.map(photo=>'assetId' in photo ? photo : {...photo,matchedPersonId:props.id,matchStatus:'confirmed'}),start:id ? Math.max(0,items.findIndex(p=>p.id===id)) : 0,sourceMode:!!id && items.every(photo=>'assetId' in photo)}}
function openCollection(bookId?:string,entry?:CollectionRun) {
  selectedWork.value=bookId
  resumeRun.value=entry
  restoredRun.value=undefined
  collectionOpen.value=true
  if (entry) {searchRun.value=entry;void showResults(false)}
}
watch(()=>route.query.collect,value=>{if(value==='1') openCollection()})
async function collectionSaved(entry:CollectionRun) {
  searchRun.value=entry
  await run(load)
}
function startResults(){searchRun.value=undefined;void showResults(true)}
async function showResults(scroll:boolean) {
  chooseTab('搜尋結果')
  await nextTick()
  if (scroll) resultsArea.value?.scrollIntoView({block:'start'})
  else document.querySelector('.collection')?.scrollIntoView({block:'start'})
}
function openHistory(entry:CollectionRun) {
  resumeRun.value=undefined
  restoredRun.value={...entry}
  searchRun.value=entry
  collectionOpen.value=true
  void showResults(false)
}
function linkedHit(hit:CollectionHit) {
  const photo=hit.photo
  if (!photo) return false
  const inAlbum=hit.workId ? workPhotos(hit.workId) : photos.value
  return inAlbum.some(item=>item.id===photo.id || !!photo.hash && item.hash===photo.hash || !!photo.source_id && item.source_id===photo.source_id)
}
async function toggleFavoritePhoto(photo:ViewerItem) {
  await run(async()=>{await setPictureFavorite(photo,!isFavorite(photo.id));await load()})
}
async function confirmHit(hit:CollectionHit){
  const photo=hit.photo
  if (!photo || !confirm(hit.workId ? '確認照片屬於此人物及指定作品，且來源允許展示？' : '確認這張照片屬於此人物且來源允許展示？')) return
  await run(async()=>{
    await linkPhotos(props.id,[photo])
    await removePending(photo.id)
    await load()
    const saved=photos.value.find(item=>item.id===photo.id || photo.hash && item.hash===photo.hash || photo.source_id && item.source_id===photo.source_id)
    if (hit.workId && saved) { await addBookPhotos(props.id,hit.workId,[saved.id]);await load() }
  })
}
async function save(patch:Parameters<typeof updatePerson>[1]){await run(async()=>{person.value=await updatePerson(props.id,patch)})}
async function createAlbum(){await run(async()=>{await saveAlbum(props.id,albumName.value,[...picked.value]);albumName.value='';chooseTab('個人相簿');await load()})}
async function removePicked(){if (!confirm('移除這些照片與本人物的關聯？')) return;await run(async()=>{for (const id of picked.value) await unlinkPhoto(props.id,id);picked.value=[];await load()})}
async function addToWork(){if (!confirm('確認選中的照片有來源依據，且屬於這本作品？')) return;await run(async()=>{await addBookPhotos(props.id,workId.value,[...picked.value]);chooseTab('寫真作品');await load()})}
function edit(){
  if (!person.value) return
  Object.assign(draft,{name:person.value.name,original:person.value.original || '',english:person.value.english || '',
    aliases:person.value.aliases.join('、'),birth:person.value.birth || '',height:person.value.height?.toString() || '',locked:true})
  editOpen.value=true
}
async function commitEdit(){
  const birth=draft.birth || null
  const height=draft.height ? Number(draft.height) : null
  if (!draft.name || (birth && (ageFromBirth(birth) ?? -1)<18) || (height!==null && (!Number.isFinite(height) || height<100 || height>240))) {
    status.value='請檢查姓名、成人出生日期與身高格式。';return
  }
  await save({name:draft.name,original:draft.original||null,english:draft.english||null,aliases:draft.aliases.split('、').map(x=>x.trim()).filter(Boolean),
    birth,height,locked:draft.locked})
  editOpen.value=false
}
async function findCloud(){
  await run(async()=>{const found=await get('/people',{q:person.value?.name||''});cloudMatches.value=found.items||[]; if (!cloudMatches.value.length) status.value='沒有同名雲端人物。'})
}
async function connectCloud(id:number){if (confirm('確認雲端檔案與本機檔案是同一人？')) await save({cloudId:id})}
async function syncCloudPhotos(){
  if (!person.value?.cloudId) return
  await run(async()=>{
    const id=person.value!.cloudId
    const result=await get('/people/'+id+'/photos',{page:1,sort:'newest'})
    // This RPC selects only active, display-allowed photos with confirmed membership.
    const items=(result.items || []).map((raw:Record<string,unknown>)=>eligiblePhoto({...raw,display:true})).filter(Boolean) as Photo[]
    await linkPhotos(props.id,items)
    status.value='已核對並處理 '+items.length+' 張雲端照片。'
    await load()
  })
}
</script>
<style scoped>
.head {display:grid;grid-template-columns:minmax(95px,170px) minmax(0,1fr);gap:16px;align-items:center;margin:16px 0}
.head h1 {margin:0}.head p {margin:5px 0}.cover {aspect-ratio:3/4;display:grid;place-items:center;background:var(--bg3);border:1px solid var(--line);border-radius:12px;overflow:hidden;color:var(--gold);font-size:36px}
.cover img,.photo img {width:100%;height:100%;object-fit:cover}
.actions,.item {margin:12px 0}.item {padding:12px}.item button {margin-left:6px}
.photogrid {display:grid;grid-template-columns:repeat(auto-fill,minmax(145px,1fr));gap:10px}
.tile {display:grid;gap:5px;align-content:start}
.photo {width:100%;aspect-ratio:3/4;overflow:hidden;background:var(--bg3);padding:0;border:1px solid var(--line);border-radius:8px}
@media(max-width:580px){.photogrid{grid-template-columns:repeat(2,minmax(0,1fr))}.head{grid-template-columns:105px 1fr}}
.collection-results {scroll-margin-top:calc(var(--top-height, 0px) + 12px)}
</style>
