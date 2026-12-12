<template>
  <div class="page">
    <router-link to="/manga" class="gold">← 漫畫書架</router-link>
    <p v-if="notice" class="muted" role="status">{{ notice }}</p>
    <section v-if="book">
      <header class="profile">
        <div class="cover"><img v-if="cover||book.coverUrl" :src="cover||book.coverUrl" :alt="book.title+' 封面'" referrerpolicy="no-referrer"><Icon v-else name="book" :size="42" /></div>
        <div>
          <h1 class="page-title">{{ book.title }}</h1>
          <p v-if="book.author">{{ book.author }}</p>
          <p v-if="book.genres?.length" class="muted">{{ book.genres.join('、') }}</p>
          <p v-if="book.publication" class="muted">{{ book.publication }}</p>
          <p v-if="source" class="muted">來源 {{ source.name }}</p>
          <p v-if="book.chapters.length">最新章節 {{ book.chapters[book.chapters.length-1]?.title }} · 已讀 {{ book.read.length }} 章</p>
          <p v-if="book.progress">上次閱讀 {{ current?.title }}<template v-if="book.progress.total"> · 第 {{ book.progress.page+1 }} 頁 · {{ book.progress.percent }}%</template><template v-else> · 原站頁數未知</template></p>
          <div class="row">
            <button v-if="current || book.chapters.length" class="btn primary" @click="continueReading">{{ book.progress ? '繼續閱讀' : '開始閱讀' }}</button>
            <a v-if="book.url" :href="book.url" class="btn" target="_blank" rel="noopener noreferrer">開啟原站 ↗</a>
            <button class="btn" @click="toggleShelf">{{ book.shelf?'移出書架':'加入書架' }}</button>
          </div>
        </div>
      </header>
      <p v-if="book.description" class="description">{{ book.description }}</p>
      <div class="row tools">
        <button class="btn small" @click="optionsOpen=true">閱讀設定</button>
        <button class="btn small" @click="addOpen=true">匯入本機章節</button>
        <label class="btn small picker">自訂封面<input type="file" :accept="acceptedPhotoFiles" aria-label="自訂漫畫封面" @change="customCover"></label>
        <button v-if="sources.some(s=>s.enabled&&bookSources(book!).some(r=>r.sourceId===s.id))" class="btn small" :disabled="checking" @click="check">檢查更新</button>
        <small v-if="book.checked" class="muted">檢查時間 {{ new Date(book.checked).toLocaleString() }}</small>
      </div>
      <div class="row tools">
        <h2 class="serif">章節目錄</h2>
        <span class="spacer" />
        <select class="select order" aria-label="章節排序" :value="book.chapterOrder||'asc'" @change="setOrder">
          <option value="asc">舊至新</option><option value="desc">新至舊</option>
        </select>
        <button class="btn small" @click="selecting=!selecting;selected=[]">{{ selecting?'取消批次':'批次標記' }}</button>
      </div>
      <div v-if="selecting" class="row tools">
        <button class="btn small" @click="selected=chapters.map(c=>c.id)">全選章節</button>
        <button class="btn small" :disabled="!selected.length" @click="mark(selected,true)">標記已讀</button>
        <button class="btn small" :disabled="!selected.length" @click="mark(selected,false)">標記未讀</button>
      </div>
      <p v-if="!chapters.length" class="muted">尚未收錄章節。</p>
      <article v-for="chapter in chapters" :key="chapter.id" class="panel chapter">
        <label v-if="selecting"><input type="checkbox" :value="chapter.id" v-model="selected"> {{ chapter.title }}</label>
        <template v-else>
          <router-link v-if="canRead(chapter)" :to="readerTo(chapter)" class="gold">{{ chapter.title }}</router-link>
          <a v-else-if="chapter.url||book.url" class="gold" :href="chapter.url||book.url" target="_blank" rel="noopener noreferrer" @click="external(chapter)">{{ chapter.title }} ↗</a>
          <span v-else>{{ chapter.title }}</span>
          <button class="chip" @click="mark([chapter.id],!book.read.includes(chapter.id))">{{ book.read.includes(chapter.id)?'標記未讀':'標記已讀' }}</button>
        </template>
        <small class="muted">{{ chapter.local?.length||chapter.remotes?.length ? (chapter.local?.length||chapter.remotes?.length)+' 頁' : '原站閱讀 · 頁數未知' }}<template v-if="chapter.date"> · {{ chapter.date.slice(0,10) }}</template><template v-if="book.bookmarks[chapter.id]!==undefined"> · 書籤 {{ book.bookmarks[chapter.id]+1 }}</template></small>
      </article>
    </section>
    <Modal :open="addOpen" title="匯入本機章節" @close="closeImport">
      <label>章節名稱<input v-model.trim="title" class="input" maxlength="120"></label>
      <label>漫畫檔案<input type="file" multiple :accept="mangaFileAccept" :disabled="busy" @change="pick"></label>
      <label>漫畫資料夾<input type="file" webkitdirectory multiple :disabled="busy" @change="pick"></label>
      <p v-if="importStatus" role="status">{{ importStatus }}</p>
      <button class="btn primary" :disabled="!files.length||!title||busy" @click="save">匯入章節</button>
    </Modal>
    <Modal :open="optionsOpen" title="漫畫閱讀設定" @close="optionsOpen=false">
      <ReaderOptions v-model="settings" />
      <button class="btn primary" @click="saveOptions">保存閱讀設定</button>
    </Modal>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import Icon from '../components/Icon.vue'
import Modal from '../components/Modal.vue'
import ReaderOptions from './ReaderOptions.vue'
import { acceptedPhotoFiles, previewDevicePhoto } from '../photo-browsing/device-albums'
import { bookSources, changes, editBook, getBook, importChapter, listSources, mangaFileAccept, readerDefaults, readProgress, type Book, type Chapter, type Source } from './library'
import { MangaSourceService } from './sources'
const props=defineProps<{id:string}>()
const router=useRouter(), book=shallowRef<Book>(),source=shallowRef<Source>(),sources=shallowRef<Source[]>([]),cover=ref('')
const notice=ref(''),checking=ref(false), addOpen=ref(false),optionsOpen=ref(false),busy=ref(false),title=ref(''),importStatus=ref('')
const files=shallowRef<File[]>([]),settings=ref({...readerDefaults}),selecting=ref(false),selected=ref<string[]>([])
const chapters=computed(()=>book.value?.chapterOrder==='desc'?[...book.value.chapters].reverse():book.value?.chapters||[])
const current=computed(()=>book.value?.chapters.find(chapter=>chapter.id===book.value?.progress?.chapterId))
let revision=0
function release(){if(cover.value)URL.revokeObjectURL(cover.value);cover.value=''}
async function load(){
  const n=++revision
  try{
    const [work,available]=await Promise.all([getBook(props.id),listSources()])
    if(n!==revision)return
    if(!work){notice.value='找不到漫畫作品';return}
    release()
    book.value=work;sources.value=available;source.value=available.find(s=>s.id===work.sourceId)
    if(work.cover) cover.value=URL.createObjectURL(work.cover)
    if(!optionsOpen.value) settings.value={...readerDefaults,...work.reader}
  }catch{notice.value='無法讀取漫畫'}
}
watch([changes,()=>props.id],load,{immediate:true})
onBeforeUnmount(()=>{revision++;release()})
function canRead(chapter:Chapter) {return !!(chapter.local?.length || sources.value.some(s=>s.id===(chapter.sourceId||book.value?.sourceId)&&s.enabled)&&chapter.remotes?.length)}
function readerTo(chapter:Chapter){return {name:'manga-reader',params:{id:props.id,chapterId:chapter.id}}}
function continueReading(){
  const chapter=current.value||book.value?.chapters[0]
  if(!chapter)return
  if(canRead(chapter))void router.push(readerTo(chapter))
  else {
    const url=chapter.url||book.value?.url
    if(url){external(chapter);window.open(url,'_blank','noopener,noreferrer')}
  }
}
function external(chapter:Chapter){if(book.value)void readProgress(book.value,{...chapter,remotes:undefined,local:undefined},-1,0,book.value.reader)}
async function toggleShelf(){if(book.value)await editBook(props.id,current=>({...current,shelf:!current.shelf}))}
function setOrder(event:Event){const chapterOrder=(event.target as HTMLSelectElement).value as 'asc'|'desc';void editBook(props.id,current=>({...current,chapterOrder}))}
async function mark(ids:string[],read:boolean){
  await editBook(props.id,current=>({...current,read:read?[...new Set([...current.read,...ids])]:current.read.filter(id=>!ids.includes(id))}))
}
function pick(event:Event){
  const input=event.target as HTMLInputElement
  files.value=[...(input.files||[])];input.value=''
  if(!title.value) title.value=`第 ${(book.value?.chapters.length||0)+1} 章`
}
function closeImport(){if(!busy.value){addOpen.value=false;files.value=[];title.value=importStatus.value=''}}
async function save(){
  if(!book.value)return
  const work=book.value
  busy.value=true
  try{
    const skipped=await importChapter(work,title.value,files.value,(count,detail)=>{importStatus.value=`${count}／${files.value.length} ${detail||''}`})
    const latest=await getBook(work.id)
    if(latest?.chapters.length===work.chapters.length){importStatus.value=skipped.join('、');return}
    notice.value=skipped.length?`已匯入章節 · 略過 ${skipped.length} 個檔案`:'已匯入章節'
    busy.value=false;closeImport()
  }catch{importStatus.value='無法儲存章節'}
  finally{busy.value=false}
}
async function customCover(event:Event){
  const input=event.target as HTMLInputElement,file=input.files?.[0]
  input.value=''
  if(!file)return
  try{
    const {thumbnail}=await previewDevicePhoto(file)
    await editBook(props.id,current=>({...current,cover:thumbnail}))
    notice.value='已更新漫畫封面'
  }catch{notice.value='封面檔案無法開啟'}
}
async function check(){
  if(!book.value)return
  checking.value=true
  try{const n=await MangaSourceService.updates(sources.value,props.id);notice.value=`檢查完成 · 新增 ${n} 章`}
  catch{notice.value='檢查失敗'}
  finally{checking.value=false}
}
async function saveOptions(){const reader={...settings.value};await editBook(props.id,current=>({...current,reader}));optionsOpen.value=false}
</script>

<style scoped>
.profile{display:grid;grid-template-columns:minmax(96px,155px) 1fr;align-items:start;gap:16px;margin:16px 0}.cover{aspect-ratio:2/3;background:var(--bg2);border-radius:12px;overflow:hidden;display:grid;place-items:center;color:var(--gold)}.cover img{width:100%;height:100%;object-fit:cover}
.profile .page-title{margin:0;overflow-wrap:anywhere}.profile p{margin:6px 0}.description{white-space:pre-wrap;line-height:1.55}.spacer{flex:1}.order{width:auto}.tools{margin:12px 0}.tools h2{margin:0}.chapter{margin:8px 0;display:grid;grid-template-columns:1fr auto;gap:6px;align-items:center}.chapter small{grid-column:1/-1}.picker{position:relative}.picker input{position:absolute;inset:0;opacity:0;width:100%}
</style>
