<template>
  <div v-if="visible && !panel && !more" class="photo-tools ui" @pointerdown.stop @pointerup.stop>
    <button class="chip person-button" @click="panel=true">{{ sourceDetails ? '網頁標題' : '人物資訊' }}</button>
    <button class="photo-heart" :class="{on:favorited, pulse}" :aria-label="favorited ? '取消收藏照片' : '收藏照片'" :aria-pressed="favorited"
      :disabled="busy || !picture" @pointerdown="startHold" @pointermove="moveHold" @pointerup="endHold" @pointercancel="endHold"
      @contextmenu.prevent="showMore" @click="toggle">
      <Icon name="heart" :filled="favorited" :size="26" />
    </button>
    <button class="photo-options" aria-label="照片收藏選項" @click="showMore">⋯</button>
  </div>
  <p v-if="visible && status && !panel && !more" class="photo-status" role="status" @pointerdown.stop>{{ status }}</p>
  <aside v-if="visible && panel && sourceDetails" class="database-panel source-panel" aria-label="網頁標題"
    @pointerdown.stop @pointermove.stop @pointerup.stop @wheel.stop>
    <header class="row">
      <h2>網頁標題</h2>
      <button class="chip" @click="panel=false">收合</button>
    </header>
    <p class="source-title">{{ sourceDetails.title || '來源未提供標題' }}</p>
    <a v-if="sourceDetails.url" :href="sourceDetails.url" class="gold" target="_blank" rel="noopener noreferrer">開啟原始網頁 ↗</a>
  </aside>
  <aside v-else-if="visible && panel" class="database-panel" aria-label="人物資料庫" @pointerdown.stop @pointermove.stop @pointerup.stop @wheel.stop>
    <header class="row">
      <h2>{{ subject?.name || '人物資訊' }}</h2>
      <button class="chip" @click="panel=false">收合</button>
    </header>
    <p v-if="subject" aria-label="人物別名">{{ [...new Set([subject.original,subject.english,...subject.aliases])].filter(name=>name && name!==subject?.name).join('、') }}</p>
    <p role="status" class="gold">{{ relation }}</p>
    <template v-if="subject">
      <div class="person-fields">
        <div><small>出生日期</small><div>{{ subject.birth || '尚無資料' }}</div></div>
        <div><small>年齡</small><div>{{ age===null ? '尚無資料' : age+' 歲' }}</div></div>
        <div><small>身高</small><div>{{ subject.height ? subject.height+' cm' : '尚無資料' }}</div></div>
        <div><small>地區／職業</small><div>{{ region }} · {{ subject.categories.join('、') || '尚無資料' }}</div></div>
        <div><small>三圍原文</small><div>{{ subject.reference.三圍 || '尚無資料' }}</div></div>
        <div><small>罩杯／尺碼原文</small><div>{{ subject.reference.罩杯 || '尚無資料' }}</div></div>
      </div>
      <p class="muted small">尺寸資料保留原刊格式及查證狀態。</p>
      <details><summary>寫真作品（{{ subject.works.length }}）</summary>
        <p v-if="!subject.works.length">尚無資料</p>
        <p v-for="book in subject.works" :key="book.id">{{ book.title }} · {{ book.year || '年份尚無資料' }} · {{ book.publisher || '出版社尚無資料' }}</p>
      </details>
      <details><summary>資料來源與查證狀態</summary>
        <p>{{ subject.verification }}</p>
        <p>{{ subject.reference.來源 || '尚無資料' }}</p>
        <p v-if="subject.reference.資料性質">{{ subject.reference.資料性質 }}</p>
      </details>
    </template>
    <details>
      <summary>{{ confirmed.length ? '新增另一位已確認人物' : '手動選擇人物' }}</summary>
      <label class="field">人物姓名或別名<input v-model="query" type="search" class="input" /></label>
      <button v-for="match in matches" :key="match.id" class="chip" :disabled="busy || !picture" @click="confirmPerson(match)">{{ match.name }} · 確認關聯</button>
    </details>
    <details>
      <summary>AI 圖片內容分析</summary>
      <button class="chip" :disabled="describing" @click="describePhoto">{{ describing ? '正在描述…' : '用本機模型描述照片' }}</button>
      <p v-if="description" class="muted">{{ description }}</p>
    </details>
    <details><summary>既有進階人物工具</summary>
      <button class="chip" @click="panel=false;$emit('advanced')">開啟進階工具</button>
    </details>
    <p v-if="status" role="status">{{ status }}</p>
  </aside>
  <aside v-if="visible && more" class="database-panel" aria-label="照片收藏位置" @pointerdown.stop @pointermove.stop @pointerup.stop @wheel.stop>
    <header class="row"><h2>照片收藏位置</h2><button class="chip" @click="more=false">完成</button></header>
    <p class="muted">{{ favorited ? '已加入預設收藏' : '尚未加入預設收藏' }}</p>
    <label class="field">指定相簿<select class="select" v-model="albumId"><option value="">選擇相簿</option><option v-for="album in albums" :key="album.id" :value="album.id">{{ album.name }}</option></select></label>
    <button class="btn small" :disabled="!albumId || busy" @click="albumAction(false)">加入指定相簿</button>
    <label class="field">新相簿名稱<input class="input" v-model.trim="albumName" maxlength="60" /></label>
    <button class="btn small" :disabled="!albumName || busy" @click="albumAction(true)">建立新相簿並加入</button>
    <div v-for="album in memberships" :key="album.id" class="row">{{ album.name }}
      <button class="chip" :disabled="busy" @click="removeFromAlbum(album.id)">移出</button>
    </div>
    <div v-for="person in confirmed" :key="person.id" class="row">
      <span>{{ person.name }}</span>
      <button class="chip" :disabled="busy || !permitted" @click="addToPerson(person)">加入人物相簿</button>
      <button class="chip" :disabled="busy || !permitted || person.coverLocked" @click="setCover(person)">設為人物封面並鎖定</button>
    </div>
    <p v-if="status" role="status">{{ status }}</p>
  </aside>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import Icon from '../components/Icon.vue'
import { capState, describe } from '../caption'
import { cleanImageDescription } from '../image-analysis/style-prompt'
import { ageFromBirth } from '../image-analysis/profile-fields'
import { normalizeName, personNames, type Person } from './import'
import { addPictureToAlbum, catalogChanged, catalogOwner, confirmedPhotoPeople, confirmPhotoPerson, eligiblePhoto, favoriteAlbums,
  favoritePicture, getPerson, listPeople, personPhotos, photoFavorites, removePictureFromAlbum, setPictureFavorite, updatePerson,
  type FavoriteAlbum } from './store'

const props=defineProps<{photo:Record<string,unknown>;visible:boolean;src:string;sourceDetails?:{title:string;url:string}}>()
defineEmits<{advanced:[]}>()
const panel=ref(false),more=ref(false),busy=ref(false),status=ref(''),pulse=ref(false)
const picture=computed(()=>favoritePicture(props.photo))
const permitted=computed(()=>props.photo.temp_display ? undefined : eligiblePhoto(props.photo))
const favorited=ref(false)
const confirmed=shallowRef<Person[]>([])
const target=shallowRef<Person>()
const people=shallowRef<Person[]>([])
const query=ref('')
const albumId=ref(''),albumName=ref('')
const albums=shallowRef<FavoriteAlbum[]>([])
const memberships=computed(()=>albums.value.filter(album=>album.pictures.some(item=>item.id===picture.value?.id)))
const subject=computed(()=>confirmed.value[0] || target.value)
const region=computed(()=>subject.value ? new Intl.DisplayNames(['zh-Hant'],{type:'region'}).of(subject.value.region) || subject.value.region : '')
const age=computed(()=>ageFromBirth(subject.value?.birth || ''))
const relation=computed(()=>confirmed.value.length ? '已確認人物關聯 · '+confirmed.value.map(person=>person.name).join('、') :
  target.value ? '指定搜尋人物資料 · 照片人物關聯尚未確認' : '尚未關聯人物')
const matches=computed(()=>{
  const name=normalizeName(query.value)
  return name ? people.value.filter(person=>!person.mergedInto && personNames(person).some(alias=>normalizeName(alias).includes(name))).slice(0,8) : []
})
const describing=ref(false),description=ref('')
let captionController:AbortController|undefined
async function describePhoto(){
  if (!capState.model) {description.value='請先在設定選擇本機圖片理解模型。';return}
  if (describing.value) return
  const controller=new AbortController()
  captionController=controller
  describing.value=true
  description.value=''
  try {
    const caption=await describe(props.photo,props.src,controller.signal)
    if (!controller.signal.aborted) description.value=cleanImageDescription(caption.text)
  } catch(error){if(!controller.signal.aborted) description.value=(error as Error).message}
  finally {if(captionController===controller) describing.value=false}
}
function stopCaption(){captionController?.abort();describing.value=false}
let revision=0
async function refresh(){
  const id=++revision
  const item=props.photo
  const selected=typeof item.targetPersonId==='string' ? item.targetPersonId : ''
  try {
    const [links,person,favorites]=await Promise.all([confirmedPhotoPeople(item),selected ? getPerson(selected) : Promise.resolve(undefined),photoFavorites()])
    if (id!==revision) return
    confirmed.value=links;target.value=person;favorited.value=favorites.some(entry=>entry.id===picture.value?.id)
  } catch(error){if(id===revision) status.value=(error as Error).message}
}
watch(()=>props.photo,()=>{
  stopCaption();description.value='';confirmed.value=[];target.value=undefined;favorited.value=false;status.value='';query.value='';more.value=false
  void refresh()
},{immediate:true,flush:'sync'})
watch([catalogChanged,catalogOwner],refresh)
watch(panel,async open=>{if(open && !props.sourceDetails && !people.value.length) {try {people.value=await listPeople()} catch(error){status.value=(error as Error).message}}})
watch(()=>props.visible,visible=>{if(!visible){panel.value=false;more.value=false;stopCaption()}})
async function write(operation:()=>Promise<void>,message:string) {
  if (busy.value) return
  busy.value=true;status.value=''
  const item=props.photo
  try {await operation();if(item===props.photo) status.value=message}
  catch(error){if(item===props.photo) status.value=(error as Error).message}
  finally {busy.value=false}
}
let timer=0,animation=0,x=0,y=0,suppress=false
function endHold(){window.clearTimeout(timer)}
function startHold(event:PointerEvent){
  endHold();suppress=false;x=event.clientX;y=event.clientY
  timer=window.setTimeout(()=>{suppress=true;showMore()},520)
}
function moveHold(event:PointerEvent){if(Math.hypot(event.clientX-x,event.clientY-y)>9) endHold()}
onBeforeUnmount(()=>{stopCaption();endHold();window.clearTimeout(animation);revision++})
async function toggle(){
  if(suppress){suppress=false;return}
  if(!picture.value) return
  const on=!favorited.value
  await write(async()=>{
    await setPictureFavorite(props.photo,on)
    pulse.value=true
    window.clearTimeout(animation)
    animation=window.setTimeout(()=>{pulse.value=false},220)
    await refresh()
  },on ? '已加入收藏' : '已取消收藏')
}
async function showMore(){
  more.value=true;status.value=''
  try {albums.value=await favoriteAlbums()} catch(error){status.value=(error as Error).message}
}
function confirmPerson(person:Person){
  if (!confirm('確認照片中的人物是 '+person.name+'？')) return
  const photo=props.photo
  void write(async()=>{await confirmPhotoPerson(photo,person.id);await refresh()},'已保存人物關聯')
}
function addToPerson(person:Person){
  const photo=props.photo
  void write(()=>confirmPhotoPerson(photo,person.id),'已加入人物相簿')
}
function setCover(person:Person){
  const photo=props.photo
  const allowed=permitted.value
  if(!allowed) return
  void write(async()=>{
    await confirmPhotoPerson(photo,person.id)
    const saved=(await personPhotos(person.id)).find(item=>item.id===allowed.id || !!allowed.hash && item.hash===allowed.hash || !!allowed.source_id && item.source_id===allowed.source_id)
    if(!saved) throw new Error('這張照片尚未加入人物相簿')
    await updatePerson(person.id,{cover:saved.id,coverLocked:true})
    await refresh()
  },'已設定封面並鎖定')
}
function albumAction(create:boolean){
  const photo=props.photo
  void write(async()=>{
    await addPictureToAlbum(photo,create ? '' : albumId.value,albumName.value)
    albums.value=await favoriteAlbums()
    if(create) albumName.value=''
  },'已加入指定相簿')
}
function removeFromAlbum(id:string){
  if(!picture.value) return
  const photoId=picture.value.id
  void write(async()=>{await removePictureFromAlbum(id,photoId);albums.value=await favoriteAlbums()},'已移出此相簿')
}
</script>
<style scoped>
.photo-tools{position:absolute;left:12px;bottom:calc(96px + env(safe-area-inset-bottom));z-index:6;display:flex;align-items:center;gap:4px}
.person-button{background:#100e0be8;border-color:#b19147;color:#e9c46a}
.photo-heart,.photo-options{display:grid;place-items:center;border:0;background:transparent;color:#eee;width:44px;height:44px;padding:0;touch-action:manipulation}
.photo-heart.on{color:var(--gold)}.photo-heart.pulse svg{animation:pop .22s ease-out}.photo-options{font-size:19px}
.photo-status{position:absolute;left:12px;bottom:calc(148px + env(safe-area-inset-bottom));z-index:6;margin:0;padding:4px 8px;background:#100e0be8;color:var(--gold);border-radius:8px;font-size:12px}
@keyframes pop{50%{transform:scale(1.18)}}
@media(prefers-reduced-motion:reduce){.photo-heart.pulse svg{animation:none}}
.database-panel{position:absolute;z-index:9;inset:auto 0 0;background:rgba(12,11,9,.97);border-top:1px solid #8f753c;border-radius:16px 16px 0 0;max-height:72dvh;overflow:auto;touch-action:pan-y;padding:14px 14px calc(16px + env(safe-area-inset-bottom));font-size:14px}
.database-panel header{justify-content:space-between}.database-panel h2{margin:0;font-size:1.3rem;color:var(--gold)}
.source-title{overflow-wrap:anywhere;line-height:1.55;margin:10px 0}
.database-panel details{padding:8px 0;border-top:1px solid var(--line)}.database-panel summary{cursor:pointer}
.person-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;border-top:1px solid var(--line);padding:12px 0}
.person-fields small{color:var(--muted)}
</style>
