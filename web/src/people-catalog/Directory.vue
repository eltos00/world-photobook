<template>
  <div class="page" :class="{'selecting-people': selecting}">
    <header class="row catalog-head">
      <h1 class="page-title">人物圖鑑</h1>
      <div class="row tools">
        <button type="button" class="icon-btn refresh-covers" aria-label="批次更新人物封面" @click="openCoverQueue()"><Icon name="refresh" :size="24" /></button>
        <router-link to="/people/manage" class="icon-btn" aria-label="人物資料庫管理"><Icon name="settings" /></router-link>
      </div>
    </header>
    <CoverQueuePanel :open="showCoverQueue" :people="people" :filtered="filtered.map(item=>item.person)" :initial-ids="coverIds" :refresh-selected="refreshSelected" @started="exitSelection" @close="showCoverQueue=false" />
    <CustomCover :person="customPerson" @close="customPerson=undefined" />
    <div v-if="hiddenPeople.length" class="undo-hidden panel row" role="status">
      已隱藏 {{ hiddenPeople.length===1 ? hiddenPeople[0].name : hiddenPeople.length+' 名人物' }} <button class="chip" @click="undoHide">復原</button>
    </div>
    <input v-model.trim="query" class="input name-search" aria-label="搜尋姓名或別名" placeholder="搜尋姓名、藝名、原文姓名" />
    <div class="region-tabs" aria-label="人物分類">
      <button v-for="entry in regions" :key="entry.id" class="chip" :class="{on:!favoriteOnly && region===entry.id}" :aria-pressed="!favoriteOnly && region===entry.id"
        @click="selectScope(entry.id,false)">{{ entry.name }}</button>
      <button class="chip" :class="{on:favoriteOnly}" :aria-pressed="favoriteOnly" @click="selectScope(region,!favoriteOnly)">我的收藏</button>
    </div>
    <details class="advanced" :open="expanded" @toggle="updateExpanded">
      <summary><span><span>共 {{ filtered.length }} 名</span> <span class="muted">· {{ sortLabels[sort] }}</span></span><span class="gold">進階篩選</span></summary>
      <div class="filters">
        <select v-model="occupation" class="select" aria-label="職業"><option value="">全部職業</option><option v-for="job in occupations" :key="job">{{ job }}</option></select>
        <select v-model="sort" class="select" aria-label="排序"><option v-for="(label,key) in sortLabels" :key="key" :value="key">{{ label }}</option></select>
        <select v-model="direction" class="select" aria-label="排序方向"><option value="asc">預設方向</option><option value="desc">反向排序</option></select>
        <select v-model="photoFilter" class="select" aria-label="照片篩選"><option value="">全部人物</option><option value="has">已有照片</option><option value="empty">尚無照片</option></select>
        <select v-model.number="columns" class="select only-mobile" aria-label="手機欄數"><option :value="2">2 欄</option><option :value="3">3 欄</option><option :value="4">4 欄</option></select>
        <router-link v-if="authState.isOwner" to="/cloud-people" class="btn small">雲端人物</router-link>
      </div>
    </details>
    <div v-if="error" class="empty" role="alert">{{ error }} <button class="btn small" @click="load">重試</button></div>
    <div v-else-if="!filtered.length" class="empty">{{ loading ? '載入內建人物資料…' : '沒有符合條件的人物。' }}</div>
    <div v-else ref="grid" class="catalog-grid" :style="{ '--columns': gridColumns, '--row-height': rowHeight+'px', '--grid-gap': gap+'px' }">
      <div v-if="windowRows.start" class="space" :style="{ height: spacer(windowRows.start)+'px' }" aria-hidden="true"></div>
      <article v-for="{person, count} in displayed" :key="person.id" class="person-card" :data-person-id="person.id"
        @dragstart.prevent @selectstart.prevent @contextmenu.prevent="cardMenu($event,person)">
        <router-link custom :to="{name:'catalog-person',params:{id:person.id}}" v-slot="{href,navigate}">
          <a class="card-link" :href="selecting ? undefined : href" :role="selecting ? 'button' : undefined"
            :tabindex="selecting ? 0 : undefined" :aria-pressed="selecting ? selectedIds.has(person.id) : undefined"
            @click="activateCard($event,person.id,navigate)" @keydown="cardKey($event,person)">
            <div class="cover" :class="{picked:selectedIds.has(person.id)}" @pointerdown="beginHold($event,person.id)"
              @pointerup="finishHold" @pointercancel="finishHold" @pointerleave="finishHold" @pointermove="moveHold">
              <img v-if="person.catalogCover && !person.catalogCover.needsRepair" :src="person.catalogCover.coverThumbnail" :srcset="coverSet(person)" sizes="(min-width: 760px) 180px, 33vw"
                :alt="person.name+'封面'" loading="lazy" decoding="async" referrerpolicy="no-referrer" draggable="false"
                @load="coverCard(person,true)" @error="coverCard(person,false)" />
              <img v-else-if="covers[person.id]" :src="covers[person.id]" :alt="person.name+'封面'" loading="lazy" referrerpolicy="no-referrer" draggable="false" />
              <span v-else class="placeholder"><Icon name="user" :size="30" /><small>尚無照片</small></span>
              <span v-if="person.catalogCover?.coverMatchStatus==='probable' && !person.catalogCover.needsRepair"
                class="cover-reference">參考封面</span>
              <span v-if="selecting" class="pick-mark" aria-hidden="true">{{ selectedIds.has(person.id) ? '✓' : '' }}</span>
            </div>
            <b>{{ person.name }} <small v-if="person.favorite" class="gold" aria-label="已收藏">♥</small></b>
            <small class="muted" :title="person.categories.join('、')">{{ person.categories.join('、') }}</small>
          </a>
        </router-link>
        <div class="card-actions"><small class="muted">{{ count }} 張</small>
          <router-link v-if="!selecting" class="icon-btn" :aria-label="'蒐集 '+person.name+' 的照片'" @click="rememberPosition(person.id)" :to="{name:'catalog-person',params:{id:person.id},query:{collect:'1'}}">
            <Icon name="search" :size="16" />
          </router-link>
        </div>
      </article>
      <div v-if="windowRows.after" class="space" :style="{ height: spacer(windowRows.after)+'px' }" aria-hidden="true"></div>
    </div>
    <section v-if="selecting" class="panel selection-bar" aria-label="批次人物操作" @selectstart.prevent @contextmenu.prevent @keydown.esc="exitSelection">
      <div class="row selection-heading">
        <strong aria-live="polite">已選 {{ selectedPeople.length }} 名</strong>
        <button class="chip" :disabled="busy || !filtered.length" @click="toggleAllVisible">{{ allVisibleSelected ? '取消全選' : '全選目前篩選' }}</button>
        <button class="icon-btn" aria-label="結束人物選取" :disabled="busy" @click="exitSelection"><Icon name="close" /></button>
      </div>
      <div class="row selection-actions">
        <button class="chip" :disabled="busy || !selectedPeople.length" @click="openCoverQueue(selectedPeople.map(person=>person.id))">更新封面</button>
        <button v-if="selectedPeople.length===1" class="chip" :disabled="busy" @click="customPerson=selectedPeople[0]">自訂封面</button>
        <button v-if="!selectedPeople.length || selectedPeople.some(person=>!person.favorite)" class="chip" :disabled="busy || !selectedPeople.length" @click="saveFavorites(selectedPeople,true)">收藏</button>
        <button v-if="selectedPeople.some(person=>person.favorite)" class="chip" :disabled="busy" @click="saveFavorites(selectedPeople,false)">取消收藏</button>
        <button class="chip" :disabled="busy || !selectedPeople.length" @click="hidePeople(selectedPeople)">隱藏</button>
      </div>
    </section>
    <Modal :open="!!menuPerson" :title="menuPerson?.name || '人物操作'" no-selection @close="menuPerson=undefined">
      <div v-if="menuPerson" class="row">
        <button class="btn" @click="startSelection(menuPerson.id)">批次選取</button>
        <button class="btn" @click="openCoverQueue([menuPerson.id],true)">更新人物封面</button>
        <button class="btn" @click="customPerson=menuPerson;menuPerson=undefined">自訂人物封面</button>
        <button class="btn" :disabled="busy" @click="saveFavorites([menuPerson],!menuPerson.favorite)">{{ menuPerson.favorite ? '取消收藏人物' : '收藏此人物' }}</button>
        <button class="btn" :disabled="busy" @click="hidePeople([menuPerson])">隱藏此人物</button>
      </div>
    </Modal>
  </div>
</template>
<script setup lang="ts">
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, ref, shallowRef, watch } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import Icon from '../components/Icon.vue'
import Modal from '../components/Modal.vue'
import { updateCoverCard } from './cover-queue'
import CoverQueuePanel from './CoverQueuePanel.vue'
import CustomCover from './CustomCover.vue'
import { authState } from '../api'
import { ageFromBirth } from '../image-analysis/profile-fields'
import { normalizeName, occupations, personNames, type Person } from './import'
import { galleryPreferences, galleryScope, saveGalleryPreferences, type GallerySort } from './preferences'
import { catalogChanged, listPeople, personCounts, getPhoto, personPhotos, setPeopleHidden, setPeopleFavorite } from './store'
defineOptions({name:'CatalogDirectory'})
const people=shallowRef<Person[]>([])
const counts=shallowRef(new Map<string,number>())
const error=ref('')
const loading=ref(true)
const regionNames=new Intl.DisplayNames(['zh-Hant'],{type:'region'})
const regions=computed(()=>[
  {id:'',name:'全部'},{id:'TW',name:'台灣'},{id:'JP',name:'日本'},
  ...[...new Set(people.value.map(person=>person.region))].filter(id=>/^[A-Z]{2}$/.test(id) && id!=='TW' && id!=='JP')
    .map(id=>({id,name:regionNames.of(id) || id})),
])
const menuPerson=shallowRef<Person>()
const showCoverQueue=ref(false)
const coverIds=shallowRef<string[]>()
const refreshSelected=ref(false)
const customPerson=shallowRef<Person>()
const hiddenPeople=shallowRef<Person[]>([])
const selecting=ref(false)
const busy=ref(false)
const selectedIds=shallowRef(new Set<string>())
const selectedPeople=computed(()=>people.value.filter(person=>!person.isHidden && selectedIds.value.has(person.id)))
let hideTimer=0
let press:{pointerId:number;id:string;x:number;y:number;timer:number}|undefined
let suppressClick:{id:string;until:number}|undefined
function clearHold(){
  if (!press) return
  window.clearTimeout(press.timer)
  press=undefined
}
function startSelection(id:string){
  window.getSelection()?.removeAllRanges()
  menuPerson.value=undefined
  if (!selecting.value) selecting.value=true
  if (!selectedIds.value.has(id)) selectedIds.value=new Set([...selectedIds.value,id])
}
function exitSelection(){
  selecting.value=false
  selectedIds.value=new Set()
}
function openMenu(person:Person){
  clearHold()
  window.getSelection()?.removeAllRanges()
  menuPerson.value=person
}
function cardMenu(event:MouseEvent,person:Person){
  const fromHold=press?.id===person.id || (suppressClick?.id===person.id && Date.now()<suppressClick.until)
  if (!fromHold && event.button===2 && (event as PointerEvent).pointerType!=='touch') openMenu(person)
}
function beginHold(event:PointerEvent,id:string){
  clearHold()
  if (!event.isPrimary || event.button!==0 || busy.value) return
  suppressClick=undefined
  if (event.pointerType==='mouse' || selecting.value) return
  const timer=window.setTimeout(()=>{
    suppressClick={id,until:Number.POSITIVE_INFINITY}
    startSelection(id)
  },475)
  press={pointerId:event.pointerId,id,x:event.clientX,y:event.clientY,timer}
}
function finishHold(event:PointerEvent){
  if (press?.pointerId!==event.pointerId) return
  if (suppressClick?.id===press.id) suppressClick.until=Date.now()+800
  clearHold()
}
function moveHold(event:PointerEvent){
  if (press?.pointerId===event.pointerId && Math.hypot(event.clientX-press.x,event.clientY-press.y)>10) finishHold(event)
}
function activateCard(event:MouseEvent,id:string,navigate:(event:MouseEvent)=>unknown){
  if (event.detail!==0 && suppressClick?.id===id && Date.now()<suppressClick.until) {
    suppressClick=undefined
    event.preventDefault()
    return
  }
  if (selecting.value) {
    event.preventDefault()
    toggleCard(id)
    return
  }
  rememberPosition(id)
  navigate(event)
}
function cardKey(event:KeyboardEvent,person:Person){
  if (event.shiftKey && event.key==='F10') {
    event.preventDefault()
    openMenu(person)
  } else if (selecting.value && (event.key==='Enter' || event.key===' ')) {
    event.preventDefault()
    if (!event.repeat) toggleCard(person.id)
  } else if (selecting.value && event.key==='Escape') {
    event.preventDefault()
    exitSelection()
  }
}
function toggleCard(id:string){
  if (busy.value) return
  const ids=new Set(selectedIds.value)
  if (!ids.delete(id)) ids.add(id)
  selectedIds.value=ids
}
function openCoverQueue(ids?:string[],refresh=false){
  menuPerson.value=undefined
  coverIds.value=ids
  refreshSelected.value=refresh
  showCoverQueue.value=true
}
function coverCard(person:Person,displayed:boolean){
  if (person.catalogCover) void updateCoverCard(person.catalogCover,displayed).catch(errorMessage)
}
function coverSet(person:Person){return person.catalogCover?.thumbnails?.map(item=>item.url+' '+item.width+'w').join(', ')}
async function hidePeople(records:Person[]){
  if (!records.length || busy.value) return
  busy.value=true
  const ids=new Set(records.map(person=>person.id))
  rememberPosition()
  try {
    await setPeopleHidden([...ids],true)
    people.value=people.value.map(person=>ids.has(person.id) ? {...person,isHidden:true} : person)
    menuPerson.value=undefined
    exitSelection()
    await restorePosition(false)
    hiddenPeople.value=records
    window.clearTimeout(hideTimer)
    hideTimer=window.setTimeout(()=>{hiddenPeople.value=[]},7000)
  } catch(error){errorMessage(error)}
  finally {busy.value=false}
}
async function undoHide(){
  const records=hiddenPeople.value
  if(!records.length || busy.value) return
  busy.value=true
  try {
    await setPeopleHidden(records.map(person=>person.id),false)
    if (hiddenPeople.value===records) hiddenPeople.value=[]
    await load()
  } catch(error){errorMessage(error)}
  finally {busy.value=false}
}
function errorMessage(reason:unknown){error.value=(reason as Error).message}
async function saveFavorites(records:Person[],favorite:boolean){
  if (!records.length || busy.value) return
  busy.value=true
  try {
    const ids=records.map(person=>person.id)
    await setPeopleFavorite(ids,favorite)
    menuPerson.value=undefined
    await load()
    exitSelection()
  } catch(error){errorMessage(error)}
  finally {busy.value=false}
}
const scope=galleryScope()
let current=galleryPreferences(scope.region,scope.favorites)
const query=ref(current.searchText),region=ref(scope.region),occupation=ref(current.selectedCategory),photoFilter=ref(current.photoFilter)
const sortLabels={name:'姓名排序',young:'年齡由小至大',old:'年齡由大至小',visited:'最近瀏覽',updated:'最近更新',photos:'照片數量',works:'寫真作品數量',favorite:'收藏優先'}
const sort=ref<GallerySort>(current.sortBy)
const direction=ref(current.sortDirection)
const favoriteOnly=ref(scope.favorites)
const columns=ref(current.columnCount)
const expanded=ref(current.advancedFilterExpanded)
let restoring=false
let active=false
let restoreToken=0
function updateExpanded(event:Event){
  const open=(event.target as HTMLDetailsElement).open
  if (open!==expanded.value) expanded.value=open
}
function rememberPosition(personId?:string,force=false) {
  if (!active || restoring && !force) return
  const node=grid.value
  const top=grid.value?.getBoundingClientRect().top || 0
  const row=Math.max(0,Math.floor(-top/rowPitch.value))
  const anchor=filtered.value[row*gridColumns.value]?.person.id
  current={...current,selectedRegion:region.value,selectedCategory:occupation.value,sortBy:sort.value,sortDirection:direction.value,
    photoFilter:photoFilter.value,favoritesOnly:favoriteOnly.value,columnCount:columns.value,searchText:query.value,
    advancedFilterExpanded:expanded.value,scrollPosition:window.scrollY,anchorId:anchor,anchorOffset:-top-row*rowPitch.value,
    lastPersonId:personId || current.lastPersonId}
  if (node || !loading.value) saveGalleryPreferences(current)
}
function selectScope(id:string,favorites:boolean) {
  if (id===region.value && favorites===favoriteOnly.value) return
  rememberPosition()
  restoring=true
  current={...galleryPreferences(id,favorites),selectedRegion:id,favoritesOnly:favorites}
  region.value=id;favoriteOnly.value=favorites;query.value=current.searchText;occupation.value=current.selectedCategory
  sort.value=current.sortBy;direction.value=current.sortDirection;photoFilter.value=current.photoFilter
  columns.value=current.columnCount;expanded.value=current.advancedFilterExpanded
  saveGalleryPreferences(current)
  void restorePosition(false)
}
async function restorePosition(routeChange=true){
  const token=++restoreToken
  const saved=current
  restoring=true
  await nextTick()
  // 先讓路由本身完成返回捲動，再依人物錨點校正虛擬列表位置。
  if (routeChange) await new Promise(resolve=>window.setTimeout(resolve,100))
  if (token!==restoreToken || !active) return
  const node=grid.value
  const index=saved.anchorId ? filtered.value.findIndex(item=>item.person.id===saved.anchorId) : -1
  const top=index>=0 && node ? node.getBoundingClientRect().top+window.scrollY+Math.floor(index/gridColumns.value)*rowPitch.value+(saved.anchorOffset || 0) : saved.scrollPosition
  window.scrollTo({top,behavior:'instant'})
  restoring=false
  measure()
}
const grid=ref<HTMLElement>()
const screenWidth=ref(window.innerWidth)
const width=ref(Math.max(260,window.innerWidth-32))
const viewport=shallowRef({top:0,height:window.innerHeight})
const mobile=computed(()=>screenWidth.value<=760)
const gridColumns=computed(()=>mobile.value ? columns.value : Math.max(1,Math.floor((width.value+gap.value)/(155+gap.value))))
const gap=computed(()=>mobile.value ? 10 : 18)
const rowHeight=computed(()=>Math.ceil((width.value-gap.value*(gridColumns.value-1))/gridColumns.value*4/3)+87)
const rowPitch=computed(()=>rowHeight.value+gap.value)
const covers=shallowRef<Record<string,string>>({})
const indexed=computed(()=>people.value.map(person=>({person,names:personNames(person).map(normalizeName),
 count:counts.value.get(person.id) || 0,age:person.birth ? ageFromBirth(person.birth) : null})))
const filtered=computed(()=>{
  const needle=normalizeName(query.value)
  return indexed.value.filter(({person,names,count})=>
    !person.isHidden && (!needle||names.some(name=>name.includes(needle))) && (!region.value||person.region===region.value) &&
    (!occupation.value||person.categories.includes(occupation.value)) && (!favoriteOnly.value||person.favorite) &&
    (!photoFilter.value || (photoFilter.value==='has' ? count>0 : count===0)))
    .sort((a,b)=>{
      let delta=0
      if (sort.value==='young' || sort.value==='old') {
        delta=a.age===null ? Number(b.age!==null) : b.age===null ? -1 : (a.age-b.age)*(sort.value==='young'?1:-1)
      }
      if (sort.value==='photos') delta=b.count-a.count
      if (sort.value==='works') delta=b.person.works.length-a.person.works.length
      if (sort.value==='favorite') delta=Number(!!b.person.favorite)-Number(!!a.person.favorite)
      if (sort.value==='visited') delta=(b.person.visited || '').localeCompare(a.person.visited || '')
      if (sort.value==='updated') delta=b.person.updated.localeCompare(a.person.updated)
      if ((sort.value==='young' || sort.value==='old') && (a.age===null || b.age===null) && a.age!==b.age) return a.age===null ? 1 : -1
      return (direction.value==='desc' ? -1 : 1)*(delta || a.person.name.localeCompare(b.person.name,'zh-Hant'))
    })
})
const allVisibleSelected=computed(()=>filtered.value.length>0 && filtered.value.every(({person})=>selectedIds.value.has(person.id)))
function toggleAllVisible(){
  const ids=new Set(selectedIds.value)
  const remove=allVisibleSelected.value
  for (const {person} of filtered.value) {
    if (remove) ids.delete(person.id)
    else ids.add(person.id)
  }
  selectedIds.value=ids
}
const windowRows=computed(()=>{
  const total=Math.ceil(filtered.value.length/gridColumns.value)
  const start=Math.max(0,Math.min(total-1,Math.floor(viewport.value.top/rowPitch.value)-2))
  const end=Math.max(start,Math.min(total,Math.ceil((viewport.value.top+viewport.value.height)/rowPitch.value)+3))
  return {start,end,after:total-end}
})
const displayed=computed(()=>filtered.value.slice(windowRows.value.start*gridColumns.value,windowRows.value.end*gridColumns.value))
const spacer=(rows:number)=>rows*rowPitch.value-gap.value
let frame=0
function measure() {
  cancelAnimationFrame(frame)
  frame=requestAnimationFrame(()=>{
    screenWidth.value=window.innerWidth
    const rect=grid.value?.getBoundingClientRect()
    if (!rect?.width) return
    width.value=rect.width
    viewport.value={top:Math.max(0,-rect.top),height:window.innerHeight}
    rememberPosition()
  })
}
function flushPosition(){rememberPosition(undefined,true)}
function attach() {
  active=true
  window.addEventListener('pagehide',flushPosition)
  window.addEventListener('scroll',measure,{passive:true})
  window.addEventListener('resize',measure,{passive:true})
  measure()
}
function detach() {
  active=false
  restoreToken++
  window.removeEventListener('pagehide',flushPosition)
  window.removeEventListener('scroll',measure)
  window.removeEventListener('resize',measure)
  cancelAnimationFrame(frame)
  clearHold()
  suppressClick=undefined
  exitSelection()
}
async function load() {
  try {
    const [records,photoCounts]=await Promise.all([listPeople(),personCounts()])
    people.value=records.filter(p=>!p.mergedInto)
    counts.value=photoCounts
    error.value=''
  } catch (e) {error.value=(e as Error).message} finally {loading.value=false}
}
onActivated(async()=>{restoring=true;attach();await load();await restorePosition()})
onBeforeRouteLeave(()=>rememberPosition())
onDeactivated(detach)
onBeforeUnmount(()=>{detach();window.clearTimeout(hideTimer)})
watch(catalogChanged,load)
watch(grid,measure,{flush:'post'})
watch([query,occupation,photoFilter,sort,direction],async()=>{
  if (restoring) return
  window.scrollTo({top:0,behavior:'instant'})
  viewport.value={top:0,height:window.innerHeight}
  await nextTick()
  measure()
})
watch([columns,expanded],()=>rememberPosition(),{flush:'post'})
watch(displayed,async(items,_,cleanup)=>{
  let live=true
  cleanup(()=>{live=false})
  covers.value={}
  const entries=await Promise.all(items.filter(({person,count})=>count>0 && (!person.catalogCover || person.catalogCover.needsRepair)).map(async({person})=>{
    const cover=await (person.cover ? getPhoto(person.cover) : personPhotos(person.id).then(photos=>photos[0])).catch(()=>undefined)
    return [person.id,cover?.thumb_url || ''] as const
  }))
  if (live) covers.value=Object.fromEntries(entries)
})
</script>
<style scoped>
.catalog-head {justify-content:space-between;align-items:center}.catalog-head h1{margin-bottom:12px}
.name-search {width:100%}.region-tabs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px;margin:12px 0}
.region-tabs .chip{min-width:0;padding-inline:4px;justify-content:center}.advanced{margin:8px 0}.advanced summary{display:flex;justify-content:space-between;gap:6px;cursor:pointer;font-size:.9rem}
.advanced .filters{margin-top:7px}.card-link{display:grid;gap:4px;min-width:0}
.card-actions{display:flex;justify-content:space-between;align-items:center;padding:0 4px}.card-actions .icon-btn{width:32px;height:32px;min-height:32px}
.placeholder{display:grid;place-items:center;gap:5px}.placeholder small{font-size:11px;color:var(--muted)}
.filters {display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:8px;align-items:center}
.catalog-grid {display:grid; grid-template-columns:repeat(var(--columns),minmax(0,1fr));gap:var(--grid-gap); margin-top:12px}
.space {grid-column:1/-1}
.person-card {display:grid;gap:4px;min-width:0;height:var(--row-height);align-content:start;overflow:hidden}
.person-card :is(b,small) {overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cover {position:relative;aspect-ratio:3/4;display:grid;place-items:center;overflow:hidden;background:linear-gradient(140deg,var(--bg3),var(--bg));border:1px solid var(--line);border-radius:12px;color:var(--gold);font-size:32px}
.cover img {width:100%;height:100%;object-fit:cover;object-position:center 25%}
@media(max-width:760px){.person-card{font-size:14px}}
.tools{gap:6px}.refresh-covers{width:44px;height:44px}.undo-hidden{position:fixed;z-index:80;right:12px;bottom:calc(64px + env(safe-area-inset-bottom));gap:8px;padding:8px 12px}
.person-card,.selection-bar,.undo-hidden {user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
.person-card {touch-action:pan-y pinch-zoom}
.card-link {text-align:start}
.card-link[role="button"] {cursor:pointer}
.cover-reference {position:absolute;bottom:5px;left:5px;color:var(--gold);background:var(--bg);border-radius:5px;padding:2px 5px;font-size:.68rem}
.cover.picked {border-color:var(--gold)}
.pick-mark {position:absolute;top:7px;right:7px;width:24px;height:24px;border:1px solid var(--gold);border-radius:50%;background:var(--bg);display:grid;place-items:center;font-size:16px}
.picked .pick-mark {background:var(--gold);color:var(--bg)}
.selecting-people {padding-bottom:150px}
.selection-bar {position:fixed;z-index:60;bottom:calc(62px + env(safe-area-inset-bottom));left:50%;transform:translateX(-50%);width:min(580px,calc(100% - 24px));padding:8px 10px;background:var(--bg);box-shadow:var(--shadow)}
.selection-heading {gap:8px;margin-bottom:4px}
.selection-heading strong {margin-inline-end:auto}
.selection-actions {gap:6px;flex-wrap:wrap}
.icon-btn[disabled],.chip[disabled] {opacity:.5;cursor:default}
</style>
