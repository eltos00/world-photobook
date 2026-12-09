<template>
  <div class="page">
    <header class="row catalog-head">
      <h1 class="page-title">人物圖鑑</h1>
      <div class="row tools">
        <button type="button" class="icon-btn refresh-covers" aria-label="批次更新人物封面" @click="openCoverQueue()"><Icon name="refresh" :size="24" /></button>
        <router-link to="/people/manage" class="icon-btn" aria-label="人物資料庫管理"><Icon name="settings" /></router-link>
      </div>
    </header>
    <CoverQueuePanel :open="showCoverQueue" :people="people" :filtered="filtered.map(item=>item.person)" :single="searchPerson" @close="showCoverQueue=false" />
    <CustomCover :person="customPerson" @close="customPerson=undefined" />
    <div v-if="hiddenPerson" class="undo-hidden panel row" role="status">
      已隱藏 {{ hiddenPerson.name }} <button class="chip" @click="undoHide">復原</button>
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
      <article v-for="{person, count} in displayed" :key="person.id" class="person-card" :data-person-id="person.id">
        <router-link class="card-link" :to="{name:'catalog-person',params:{id:person.id}}" @click="guardClick($event,person.id)">
          <div class="cover" @pointerdown="beginHold($event,person)" @pointerup="clearHold" @pointercancel="clearHold" @pointerleave="clearHold" @pointermove="moveHold"
            @contextmenu.prevent="openMenu(person)">
            <img v-if="person.catalogCover" :src="person.catalogCover.coverThumbnail" :srcset="coverSet(person)" sizes="(min-width: 760px) 180px, 33vw"
              :alt="person.name+'封面'" loading="lazy" decoding="async" referrerpolicy="no-referrer" />

            <img v-else-if="covers[person.id]" :src="covers[person.id]" :alt="person.name+'封面'" loading="lazy" referrerpolicy="no-referrer" />
            <span v-else class="placeholder"><Icon name="user" :size="30" /><small>尚無照片</small></span>
          </div>
          <b>{{ person.name }} <small v-if="person.favorite" class="gold" aria-label="已收藏">♥</small></b>
          <small class="muted" :title="person.categories.join('、')">{{ person.categories.join('、') }}</small>
        </router-link>
        <div class="card-actions"><small class="muted">{{ count }} 張</small>
          <router-link class="icon-btn" :aria-label="'蒐集 '+person.name+' 的照片'" @click="rememberPosition(person.id)" :to="{name:'catalog-person',params:{id:person.id},query:{collect:'1'}}">
            <Icon name="search" :size="16" />
          </router-link>
        </div>
      </article>
      <div v-if="windowRows.after" class="space" :style="{ height: spacer(windowRows.after)+'px' }" aria-hidden="true"></div>
    </div>
    <Modal :open="!!menuPerson" :title="menuPerson?.name || '人物操作'" @close="dismissMenu">
      <div v-if="menuPerson" class="row">
        <button class="btn" @click="openCoverQueue(menuPerson)">更新人物封面</button>
        <button class="btn" @click="customPerson=menuPerson;menuPerson=undefined">自訂人物封面</button>
        <button class="btn" @click="toggleFavorite">{{ menuPerson.favorite ? '取消收藏人物' : '收藏此人物' }}</button>
        <button class="btn" @click="hidePerson(menuPerson)">隱藏此人物</button>
      </div>
    </Modal>
  </div>
</template>
<script setup lang="ts">
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, ref, shallowRef, watch } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import Icon from '../components/Icon.vue'
import Modal from '../components/Modal.vue'
import CoverQueuePanel from './CoverQueuePanel.vue'
import CustomCover from './CustomCover.vue'
import { authState } from '../api'
import { ageFromBirth } from '../image-analysis/profile-fields'
import { normalizeName, occupations, personNames, type Person } from './import'
import { galleryPreferences, galleryScope, saveGalleryPreferences, type GallerySort } from './preferences'
import { catalogChanged, listPeople, personCounts, getPhoto, personPhotos, setPeopleHidden, updatePerson } from './store'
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
const searchPerson=shallowRef<Person>()
const customPerson=shallowRef<Person>()
const hiddenPerson=shallowRef<Person>()
let hideTimer=0
let hold=0, x=0, y=0, suppressClick=0
function clearHold(){window.clearTimeout(hold)}
function openMenu(person:Person){clearHold();menuPerson.value=person;suppressClick=Date.now()+850}
function dismissMenu(){if(Date.now()>=suppressClick) menuPerson.value=undefined}
function beginHold(event:PointerEvent,person:Person){
  clearHold()
  if (!event.isPrimary || event.button!==0) return
  suppressClick=0
  x=event.clientX;y=event.clientY
  hold=window.setTimeout(()=>openMenu(person),475)
}
function moveHold(event:PointerEvent){if(Math.hypot(event.clientX-x,event.clientY-y)>10) clearHold()}
function guardClick(event:MouseEvent,id:string){if(Date.now()<suppressClick) event.preventDefault();else rememberPosition(id)}
function openCoverQueue(person?:Person){menuPerson.value=undefined;searchPerson.value=person;showCoverQueue.value=true}
function coverSet(person:Person){return person.catalogCover?.thumbnails?.map(item=>item.url+' '+item.width+'w').join(', ')}
async function hidePerson(person:Person){
  rememberPosition()
  menuPerson.value=undefined
  try {
    await setPeopleHidden([person.id],true)
    people.value=people.value.map(item=>item.id===person.id ? {...item,isHidden:true} : item)
    await restorePosition(false)
    hiddenPerson.value=person
    window.clearTimeout(hideTimer)
    hideTimer=window.setTimeout(()=>{hiddenPerson.value=undefined},7000)
  } catch(error){errorMessage(error)}
}
async function undoHide(){
  const person=hiddenPerson.value
  if(!person) return
  try {await setPeopleHidden([person.id],false);hiddenPerson.value=undefined;await load()}
  catch(error){errorMessage(error)}
}
function errorMessage(reason:unknown){error.value=(reason as Error).message}
async function toggleFavorite(){
  const person=menuPerson.value
  if (!person) return
  try {await updatePerson(person.id,{favorite:!person.favorite});menuPerson.value=undefined} catch(e){error.value=(e as Error).message}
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
  const entries=await Promise.all(items.filter(({person,count})=>count>0 && !person.catalogCover).map(async({person})=>{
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
.cover {aspect-ratio:3/4;display:grid;place-items:center;overflow:hidden;background:linear-gradient(140deg,var(--bg3),var(--bg));border:1px solid var(--line);border-radius:12px;color:var(--gold);font-size:32px}
.cover img {width:100%;height:100%;object-fit:cover;object-position:center 25%}
@media(max-width:760px){.person-card{font-size:14px}}
.tools{gap:6px}.refresh-covers{width:44px;height:44px}.undo-hidden{position:fixed;z-index:80;right:12px;bottom:calc(64px + env(safe-area-inset-bottom));gap:8px;padding:8px 12px}
</style>
