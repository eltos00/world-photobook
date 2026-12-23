<template>
  <div class="page manga-home">
    <header class="row head">
      <h1 class="page-title">漫畫</h1>
      <span class="spacer" />
      <button class="icon-btn" aria-label="漫畫搜尋" title="漫畫搜尋" @click="searchOpen=true"><Icon name="search" /></button>
      <button class="icon-btn" v-if="!androidNative" aria-label="檢查漫畫更新" title="檢查漫畫更新" :disabled="checking" @click="checkUpdates()"><Icon name="refresh" /></button>
      <button class="icon-btn" aria-label="全部漫畫同步紀錄" title="全部漫畫同步紀錄" @click="historyOpen=true"><Icon name="history" /></button>
      <button class="icon-btn" aria-label="漫畫設定" title="漫畫設定" @click="settingsOpen=true"><Icon name="settings" /></button>
    </header>
    <nav class="chips sections" aria-label="漫畫分頁">
      <button v-for="item in tabs" :key="item" class="chip" :class="{on:tab===item}" @click="tab=item;selecting=false;picked=[]">{{ item }}</button>
    </nav>
    <p v-if="notice" role="status" class="muted">{{ notice }}</p>

    <template v-if="tab==='我的書架'">
      <div class="row controls">
        <button class="btn primary small" @click="importOpen=true">匯入本機漫畫</button>
        <button class="btn small" @click="newUrl='';bookmarkOpen=true">從網址加入漫畫</button>
        <select v-model="filter" aria-label="書架篩選" class="select">
          <option value="">全部作品</option><option value="favorite">我的最愛</option><option value="reading">閱讀中</option><option value="new">尚未閱讀</option>
          <option value="finished">已讀完</option><option value="paused">暫停閱讀</option><option value="hidden">隱藏作品</option>
        </select>
        <select v-if="categories.length" v-model="category" aria-label="書架分類" class="select"><option value="">全部分類</option><option v-for="c in categories" :key="c">{{ c }}</option></select>
      </div>
      <div v-if="selecting" class="row controls" aria-label="漫畫批次管理">
        <b>已選 {{ picked.length }} 部</b>
        <button class="btn small" :disabled="!picked.length" @click="batch('favorite')">加到最愛</button>
        <button class="btn small" :disabled="!picked.length" @click="batch('hide')">{{ filter==='hidden'?'取消隱藏':'隱藏' }}</button>
        <button class="btn small" :disabled="!picked.length" @click="batch('remove')">移出書架</button>
        <button class="btn small" @click="selecting=false;picked=[]">取消選取</button>
      </div>
      <p v-if="!visible.length" class="muted">書架沒有符合的漫畫。</p>
      <div class="shelf" :class="'layout-'+prefs.layout">
        <article v-for="work in visible" :key="work.id" class="book" :class="{selected:picked.includes(work.id)}"
          @contextmenu.prevent="openManage(work)" @pointerdown="hold($event,work)" @pointermove="move" @pointerup="cancelHold" @pointerleave="cancelHold" @pointercancel="cancelHold">
          <button class="book-cover" :aria-label="work.title" @click="openBook(work)">
            <img v-if="coverUrls[work.id]||work.coverUrl" :src="coverUrls[work.id]||work.coverUrl" alt="" loading="lazy" referrerpolicy="no-referrer" />
            <Icon v-else name="book" :size="37" />
            <span v-if="work.added" class="update">新增 {{ work.added }} 章</span>
            <span v-if="selecting" class="checkbox">{{ picked.includes(work.id)?'✓':'○' }}</span>
          </button>
          <div class="caption">
            <button class="title" @click="openBook(work)">{{ work.title }}</button>
            <small>{{ currentChapter(work)?.title || '尚未閱讀' }}<template v-if="work.progress?.percent!=null"> · {{ work.progress.percent }}%</template><template v-else-if="work.progress&&work.progress.page>=0"> · 第 {{ work.progress.page+1 }} 頁</template></small>
            <progress v-if="work.progress?.percent!=null" max="100" :value="work.progress.percent" aria-label="作品閱讀進度" />
          </div>
          <button v-if="!selecting" class="menu-icon" :aria-label="'管理 '+work.title" @click="openManage(work)">⋯</button>
        </article>
      </div>
    </template>

    <section v-else-if="tab==='繼續閱讀'" aria-label="閱讀紀錄">
      <p v-if="!history.length" class="muted">尚無閱讀紀錄。</p>
      <article v-for="work in history" :key="work.id" class="panel row entry">
        <div><strong>{{ work.title }}</strong><p class="muted">{{ currentChapter(work)?.title }} · {{ work.progress&&work.progress.page>=0 ? '第 '+(work.progress.page+1)+' 頁' : '原站頁數未知' }}</p></div>
        <button v-if="androidNative&&(work.url||work.progress?.externalUrl)" class="btn small" @click="nativeContinue(work)">繼續原站閱讀</button>
        <a v-else-if="sourceUrl(work.progress?.externalUrl)" class="btn small" :href="sourceUrl(work.progress?.externalUrl)" target="_blank" rel="noopener noreferrer">繼續原站閱讀 ↗</a>
        <router-link v-else class="btn small" :to="continueTo(work)">繼續閱讀</router-link>
      </article>
    </section>

    <section v-else-if="tab==='漫畫來源'">
      <button class="btn primary small" @click="editSource()">新增來源</button>
      <p v-if="!sources.length" class="muted">尚無漫畫來源。你可以加入網站、作品或章節網址。</p>
      <article v-for="(s,i) in sources" :key="s.id" class="panel entry">
        <div class="row">
          <img v-if="s.icon" class="source-icon" :src="s.icon" alt="" referrerpolicy="no-referrer"><strong>{{ s.name }}</strong>
          <span class="badge">{{ s.enabled ? '模式 '+s.mode : '已停用' }}</span>
        </div>
        <p class="muted address">{{ s.url }}</p>
        <small v-if="s.checked">{{ new Date(s.checked).toLocaleString() }} · {{ s.capabilities?.join('、') || s.note }}</small>
        <div class="row source-actions">
          <a class="btn small" :href="s.url" target="_blank" rel="noopener noreferrer">開啟原站 ↗</a>
          <button class="btn small" @click="bookmarkFrom(s)">加作品到書架</button>
          <button class="btn small" @click="editSource(s)">編輯</button>
          <button class="btn small" :disabled="!s.enabled || checking" @click="checkSource(s)">重新檢查</button>
          <button class="btn small" @click="putSource({...s,enabled:!s.enabled})">{{ s.enabled?'停用':'啟用' }}</button>
          <button class="btn small" aria-label="來源上移" :disabled="!i" @click="moveSource(i,-1)">↑</button>
          <button class="btn small" aria-label="來源下移" :disabled="i===sources.length-1" @click="moveSource(i,1)">↓</button>
          <button class="btn small danger" @click="removeTarget=s">刪除</button>
        </div>
      </article>
    </section>
    <section v-else>
      <p v-if="!updates.length" class="muted">目前沒有新章節。</p>
      <article v-for="work in updates" :key="work.id" class="panel row entry">
        <strong>{{ work.title }} · 新增 {{ work.added }} 章</strong>
        <router-link class="btn small" :to="bookTo(work)">查看章節</router-link>
      </article>
      <p v-if="lastCheck" class="muted small">上次檢查 {{ new Date(lastCheck).toLocaleString() }}</p>
    </section>

    <Modal :open="settingsOpen" title="漫畫設定" @close="settingsOpen=false">
      <label>書架排列<select v-model="prefs.layout" class="select"><option value="2">兩欄</option><option value="3">三欄</option><option value="4">四欄</option><option value="list">清單</option></select></label>
      <label>排序<select v-model="prefs.sort" class="select"><option value="recent">最近閱讀</option><option value="updated">最近更新</option><option value="title">名稱</option><option value="manual">自訂排序</option></select></label>
      <label v-if="!androidNative"><input type="checkbox" v-model="prefs.autoCheck"> 開啟漫畫分頁時檢查更新</label>
      <label>漫畫快取容量<select v-model.number="prefs.cacheMB" class="select"><option value="128">128 MB</option><option value="256">256 MB</option><option value="512">512 MB</option><option value="1024">1 GB</option><option value="2048">2 GB</option></select></label>
      <button class="btn" @click="clearCache">清除漫畫快取</button>
    </Modal>
    <Modal :open="searchOpen" title="漫畫搜尋" @close="searchOpen=false">
      <form class="field" @submit.prevent="search">
        <label>搜尋漫畫<input v-model.trim="query" class="input" type="search"></label>
        <label>搜尋來源<select v-model="sourceFilter" class="select"><option value="">全部已啟用來源</option><option v-for="s in sources.filter(x=>x.enabled)" :key="s.id" :value="s.id">{{ s.name }}</option></select></label>
        <button class="btn primary" :disabled="searching || !query">搜尋</button>
      </form>
      <p v-if="searched && !matches.length" class="muted">找不到結果。來源若只支援原站閱讀，可直接在原站搜尋。</p>
      <div v-for="match in matches" :key="match.book.id" class="row entry">
        <img v-if="match.book.coverUrl" class="result-cover" :src="match.book.coverUrl" loading="lazy" referrerpolicy="no-referrer" alt="">
        <b>{{ match.book.title }}</b><small>{{ match.source.name }}</small>
        <button class="btn small" @click="addResult(match.book)">加入書架</button>
      </div>
    </Modal>
    <Modal :open="sourceOpen" title="漫畫來源設定" @close="sourceOpen=false">
      <form class="field" @submit.prevent="saveSource">
        <label>來源網址<input v-model.trim="sourceDraft.url" class="input" type="url" required></label>
        <label>自訂網站名稱<input v-model.trim="sourceDraft.name" class="input" maxlength="100"></label>
        <label>自訂網站圖示網址<input v-model.trim="sourceDraft.icon" class="input" type="url"></label>
        <button class="btn primary">保存來源</button>
      </form>
      <p v-if="formError" role="alert">{{ formError }}</p>
    </Modal>
    <Modal :open="!!removeTarget" title="刪除來源" @close="removeTarget=undefined">
      <p>是否保留「{{ removeTarget?.name }}」已建立的書架作品及閱讀紀錄？</p>
      <button class="btn" @click="deleteSource(true)">保留作品與紀錄</button>
      <button class="btn danger" @click="deleteSource(false)">一併移除作品與紀錄</button>
    </Modal>
    <MangaSyncHistory :open="historyOpen" :busy="checking" :book-ids="books.map(book=>book.id)" @close="historyOpen=false" @retry="retrySync" />
    <MangaUrlImport :open="bookmarkOpen" :initial-url="newUrl" @close="bookmarkOpen=false" @saved="openImported" />
    <Modal :open="importOpen" title="匯入本機漫畫" @close="resetImport">
      <label>作品名稱<input v-model.trim="newTitle" class="input" maxlength="150" :disabled="busy"></label>
      <label>章節名稱<input v-model.trim="newChapter" class="input" maxlength="150" :disabled="busy"></label>
      <label>漫畫檔案<input type="file" multiple :accept="mangaFileAccept" :disabled="busy" @change="choose"></label>
      <small class="muted">CBZ、ZIP、PDF、JPEG、PNG 或 WebP</small>
      <p v-if="importStatus" role="status">{{ importStatus }}</p>
      <button class="btn primary" :disabled="busy || !newTitle || !files.length" @click="saveImport">建立漫畫</button>
    </Modal>
    <Modal :open="!!managed" title="書架管理" no-selection :close-on-backdrop="false" @close="managed=undefined">
      <template v-if="managed">
        <strong>{{ managed.title }}</strong>
        <label>閱讀狀態<select :value="managed.state" class="select" @change="patch({state:($event.target as HTMLSelectElement).value as Book['state']})">
          <option value="new">尚未閱讀</option><option value="reading">閱讀中</option><option value="finished">已讀完</option><option value="paused">暫停閱讀</option>
        </select></label>
        <label>自訂分類<input :value="managed.category" class="input" @change="patch({category:($event.target as HTMLInputElement).value.trim()})"></label>
        <div class="row">
          <button class="btn small" @click="patch({favorite:!managed.favorite})">{{ managed.favorite?'移除最愛':'加入最愛' }}</button>
          <button class="btn small" @click="patch({hidden:!managed.hidden});managed=undefined">{{ managed.hidden?'取消隱藏':'隱藏作品' }}</button>
          <button class="btn small" @click="pickWork(managed)">批次選取</button>
          <button class="btn small" aria-label="作品上移" @click="moveBook(-1)">↑</button><button class="btn small" aria-label="作品下移" @click="moveBook(1)">↓</button>
          <button class="btn small" @click="patch({shelf:false});managed=undefined">移出書架</button>
        </div>
        <label v-if="books.some(x=>x.id!==managed?.id&&x.shelf)">合併到此作品
          <select v-model="mergeId" class="select"><option value="">選擇另一部作品</option><option v-for="work in books.filter(x=>x.id!==managed?.id&&x.shelf)" :key="work.id" :value="work.id">{{ work.title }}</option></select>
        </label>
        <button v-if="mergeId" class="btn" @click="combine">確認合併作品</button>
        <button class="btn danger" @click="eraseWork">刪除漫畫及紀錄</button>
      </template>
    </Modal>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import Icon from '../components/Icon.vue'
import Modal from '../components/Modal.vue'
import MangaUrlImport from './MangaUrlImport.vue'
import MangaSyncHistory from './MangaSyncHistory.vue'
import { bookSources, changes, clearMangaCache, deleteBook, editBook, importChapter, listBooks, listSources, makeBook, mangaFileAccept, mergeBooks, putBook, putSource,
  removeSource, setShelfSettings, shelfSettings, trimMangaCache, type Book, type Source } from './library'
import { activeCache } from './chapter-cache'
import { androidNative } from '../android/platform'
import { androidMangaHistory, launchManga } from '../android/manga'
import { MangaSourceService, sourceUrl } from './sources'
const router=useRouter(), tabs=['我的書架','繼續閱讀','漫畫來源','最近更新'] as const
const tab=ref<(typeof tabs)[number]>('我的書架'), notice=ref(''), filter=ref(''), category=ref('')
const books=shallowRef<Book[]>([]),sources=shallowRef<Source[]>([]),prefs=ref(shelfSettings())
const nativeReadIds=shallowRef(new Set<string>())
const coverUrls=shallowRef<Record<string,string>>({})
const settingsOpen=ref(false),sourceOpen=ref(false),searchOpen=ref(false),importOpen=ref(false),bookmarkOpen=ref(false)
const historyOpen=ref(false),checking=ref(false), lastCheck=ref(0), searching=ref(false), searched=ref(false), query=ref(''),sourceFilter=ref('')
const matches=shallowRef<{book:Book;source:Source}[]>([])
const sourceDraft=ref<Source>(blankSource()),formError=ref(''),removeTarget=shallowRef<Source>()
const newTitle=ref(''),newChapter=ref('第 1 章'),newUrl=ref(''),files=shallowRef<File[]>([]),busy=ref(false),importStatus=ref('')
const managed=shallowRef<Book>(),mergeId=ref(''),selecting=ref(false),picked=ref<string[]>([])
function blankSource():Source{return {id:crypto.randomUUID(),name:'',icon:'',url:'',mode:'C',enabled:true,order:Date.now()}}
function bookTo(book:Book){return {name:'manga-book',params:{id:book.id}}}
async function nativeContinue(book:Book){
  try {
    const {latest}=await androidMangaHistory(book.id)
    const chapter=currentChapter(book)
    if(chapter&&(activeCache(chapter)||chapter.linkPages?.length)&&(book.progress?.at||0)>=(latest?.at||0)){
      await router.push(continueTo(book));return
    }
    await launchManga(book,latest?.url||book.progress?.externalUrl,true)
    await load()
  }catch(error){notice.value=error instanceof Error?error.message:'無法開啟原站閱讀器'}
}
function currentChapter(book:Book){return book.chapters.find(chapter=>chapter.id===book.progress?.chapterId)}
function continueTo(book:Book){
  const chapter=currentChapter(book)
  return chapter&&(activeCache(chapter)||chapter.linkPages?.length||chapter.local||chapter.remotes)?{name:'manga-reader',params:{id:book.id,chapterId:chapter.id}}:bookTo(book)
}
const categories=computed(()=>[...new Set(books.value.filter(x=>x.shelf&&x.category).map(x=>x.category))])
const history=computed(()=>books.value.filter(x=>(x.progress||androidNative&&nativeReadIds.value.has(x.id))&&!x.hidden).sort((a,b)=>(b.progress?.at||0)-(a.progress?.at||0)))
const updates=computed(()=>books.value.filter(x=>x.shelf&&x.added&&!x.hidden).sort((a,b)=>b.updated-a.updated))
const visible=computed(()=>books.value.filter(x=>x.shelf && x.hidden===(filter.value==='hidden')&&(!category.value||category.value===x.category)&&
  (filter.value==='favorite'?x.favorite:filter.value==='hidden'||!filter.value||x.state===filter.value)).sort((a,b)=>{
   switch(prefs.value.sort){
     case 'manual':return a.order-b.order
     case 'title':return a.title.localeCompare(b.title,undefined,{numeric:true})
     case 'updated':return b.updated-a.updated
     default:return (b.progress?.at||0)-(a.progress?.at||0)||b.created-a.created
   }
}))
let revision=0
function clearCovers(){for(const url of Object.values(coverUrls.value))URL.revokeObjectURL(url)}
async function load(){
  const token=++revision
  try{
    const [works,catalog]=await Promise.all([listBooks(),listSources()])
    if(token!==revision) return
    const retained:Record<string,string>={}
    for(const work of works) if(work.cover) retained[work.id]=URL.createObjectURL(work.cover)
    clearCovers()
    books.value=works;coverUrls.value=retained;sources.value=catalog.sort((a,b)=>a.order-b.order)
    if(androidNative){
      const candidates=books.value.filter(item=>item.url&&!item.hidden)
      const rows=await Promise.all(candidates.map(async item=>[item.id,await androidMangaHistory(item.id).catch(()=>undefined)] as const))
      if(token===revision)nativeReadIds.value=new Set(rows.filter(([,entry])=>entry?.latest).map(([id])=>id))
    }
    lastCheck.value=Math.max(0,...works.map(x=>x.checked||0))
    if(managed.value) managed.value=works.find(x=>x.id===managed.value?.id)
  }catch{notice.value='無法讀取漫畫書架'}
}
watch(changes,load)
watch(prefs, value=>setShelfSettings(value),{deep:true})
watch(()=>prefs.value.cacheMB,value=>{void trimMangaCache(value).catch(()=>{notice.value='無法調整漫畫快取'})})
onMounted(async()=>{await load();if(!androidNative&&prefs.value.autoCheck&&Date.now()-lastCheck.value>=15*60_000) await checkUpdates(true)})
onBeforeUnmount(()=>{revision++;clearCovers();cancelHold()})

async function retrySync(id:string){
  const book=books.value.find(item=>item.id===id)
  if(!book||checking.value)return
  if(androidNative){
    if(book.originalUrl||book.url)openImported(book.id,true)
    return
  }
  checking.value=true
  try {
    const result=await MangaSourceService.syncWork(book,sources.value,status=>{notice.value=status})
    notice.value=result.note||`同步完成 · 新增 ${result.count} 章`
  } catch {notice.value='同步失敗，請查看診斷紀錄'}
  finally {checking.value=false}
}
async function checkUpdates(automatic=false){
  checking.value=true;notice.value='正在檢查更新…'
  try {
    const {count,synced,partial,failed}=await MangaSourceService.updates(sources.value,undefined,status=>{notice.value=status},!automatic)
    notice.value=`同步完成 ${synced} 部 · 新增 ${count} 章${partial?` · ${partial} 部部分成功`:''}${failed?` · ${failed} 部無法讀取，可在作品頁查看原因`:''}`
  }
  catch {notice.value='無法完成更新檢查'}
  finally {checking.value=false}
}
async function checkSource(source:Source){
  checking.value=true
  try {const result=await MangaSourceService.inspect(source);notice.value=`${source.name} · 模式 ${result.mode}`}
  catch{notice.value='無法儲存來源檢查結果'}
  finally{checking.value=false}
}
function editSource(source?:Source){sourceDraft.value=source?{...source}:blankSource();formError.value='';sourceOpen.value=true}
async function saveSource(){
  const draft=sourceDraft.value,url=sourceUrl(draft.url), icon=sourceUrl(draft.icon)
  if(!url||(draft.icon&&!icon)){formError.value='請輸入有效的 HTTP 或 HTTPS 網址';return}
  const prior=sources.value.find(x=>x.id===draft.id)
  await putSource({...draft,url,icon,name:draft.name||new URL(url).hostname,...(prior?.url!==url?{mode:'C',capabilities:[],checked:undefined,note:undefined}:{})})
  sourceOpen.value=false
}
async function deleteSource(keep:boolean){
  const source=removeTarget.value
  if(!source)return
  for(const work of books.value.filter(x=>x.sourceId===source.id||bookSources(x).some(ref=>ref.sourceId===source.id))){
    const related=bookSources(work).filter(ref=>ref.sourceId!==source.id)
    const remaining=work.chapters.filter(chapter=>chapter.sourceId!==source.id)
    if(!keep&&!related.length&&!remaining.length) {await deleteBook(work.id);continue}
    await editBook(work.id,current=>({...current,sourceRefs:related,
      sourceId:current.sourceId===source.id?related[0]?.sourceId:current.sourceId,
      externalId:current.sourceId===source.id?related[0]?.externalId:current.externalId,
      chapters:keep?current.chapters.map(c=>c.sourceId===source.id?{...c,sourceId:undefined,remotes:undefined}:c):remaining,
      read:keep?current.read:current.read.filter(id=>remaining.some(chapter=>chapter.id===id)),
      progress:keep||remaining.some(chapter=>chapter.id===current.progress?.chapterId)?current.progress:undefined,
      positions:keep?current.positions:Object.fromEntries(Object.entries(current.positions).filter(([id])=>remaining.some(chapter=>chapter.id===id))),
    }))
  }
  await removeSource(source.id);removeTarget.value=undefined
}
async function moveSource(index:number,step:number){
  const a=sources.value[index],b=sources.value[index+step]
  if(a&&b){await putSource({...a,order:b.order});await putSource({...b,order:a.order})}
}
async function search(){
  searching.value=true;searched.value=false;matches.value=[]
  try{matches.value=await MangaSourceService.search(sources.value.filter(s=>!sourceFilter.value||s.id===sourceFilter.value),query.value)}
  catch{notice.value='搜尋無法完成'}
  finally{searching.value=false;searched.value=true}
}
async function addResult(work:Book){
  const existing=books.value.find(b=>b.sourceId===work.sourceId&&b.externalId===work.externalId)
  if(existing) await editBook(existing.id,current=>({...current,shelf:true}))
  else await putBook({...work,shelf:true})
  searchOpen.value=false;tab.value='我的書架';notice.value='已加入書架'
}
function openImported(id:string,collect=false){bookmarkOpen.value=false;tab.value='我的書架';void router.push({name:'manga-book',params:{id},query:collect?{collect:'1'}:undefined})}
function bookmarkFrom(s:Source){newTitle.value='';newUrl.value=s.url;bookmarkOpen.value=true}
function choose(event:Event){
  const input=event.target as HTMLInputElement
  files.value=[...(input.files||[])]
  if(!newTitle.value&&files.value.length===1)newTitle.value=files.value[0].name.replace(/\.[^.]+$/,'')
}
function resetImport(){
  if(busy.value)return
  importOpen.value=false;newTitle.value=importStatus.value='';newChapter.value='第 1 章';files.value=[]
}
async function saveImport(){
  if(!newTitle.value)return
  const work=makeBook(newTitle.value)
  busy.value=true
  try {
    const skipped=await importChapter(work,newChapter.value||'第 1 章',files.value,(done,detail)=>{importStatus.value=`${done}／${files.value.length} ${detail||''}`})
    const saved=(await listBooks()).find(x=>x.id===work.id)
    if(!saved){importStatus.value=skipped.join('、');return}
    notice.value=skipped.length?`已匯入漫畫 · 略過 ${skipped.length} 個檔案`:'已匯入漫畫'
    busy.value=false;resetImport();await router.push(bookTo(work))
  }catch{importStatus.value='無法匯入，請確認本機儲存空間'}
  finally{busy.value=false}
}
function clearCache(){void clearMangaCache().then(()=>{notice.value='已清除漫畫快取';settingsOpen.value=false})}
let holdTimer=0,origin={x:0,y:0},ignoredUntil=0
function cancelHold(){clearTimeout(holdTimer)}
function hold(event:PointerEvent,work:Book){
  if(event.pointerType==='mouse'||event.button!==0||selecting.value||!event.isPrimary)return
  cancelHold();origin={x:event.clientX,y:event.clientY};holdTimer=window.setTimeout(()=>{ignoredUntil=Date.now()+800;openManage(work)},470)
}
function move(event:PointerEvent){if(Math.hypot(event.clientX-origin.x,event.clientY-origin.y)>10)cancelHold()}
function openManage(work:Book){managed.value=work;mergeId.value=''}
function openBook(work:Book){
  if(Date.now()<ignoredUntil)return
  if(selecting.value){picked.value=picked.value.includes(work.id)?picked.value.filter(x=>x!==work.id):[...picked.value,work.id];return}
  void router.push(bookTo(work))
}
function pickWork(work:Book){selecting.value=true;picked.value=[work.id];managed.value=undefined}
async function patch(fields:Partial<Book>){if(managed.value)await editBook(managed.value.id,item=>({...item,...fields}))}
async function batch(action:'favorite'|'hide'|'remove'){
  for(const id of picked.value) await editBook(id,item=>action==='favorite'?{...item,favorite:true}:action==='hide'?{...item,hidden:filter.value!=='hidden'}:{...item,shelf:false})
  selecting.value=false;picked.value=[]
}
async function moveBook(step:number){
  if(!managed.value)return
  const list=books.value.filter(x=>x.shelf).slice().sort((a,b)=>a.order-b.order)
  const at=list.findIndex(x=>x.id===managed.value?.id), other=list[at+step],work=managed.value
  if(!other)return
  list[at]=other
  list[at+step]=work
  for(const [order,item] of list.entries()) if(item.order!==order) await editBook(item.id,current=>({...current,order}))
  prefs.value.sort='manual';managed.value=books.value.find(x=>x.id===work.id)
}
async function combine(){if(managed.value&&mergeId.value){await mergeBooks(managed.value.id,mergeId.value);managed.value=undefined;mergeId.value=''}}
async function eraseWork(){if(managed.value&&confirm('刪除這部漫畫及其閱讀紀錄？')){await deleteBook(managed.value.id);managed.value=undefined}}
</script>

<style scoped>
.head{gap:6px}.head h1{margin-block:0}.spacer{flex:1}.sections,.controls{margin:14px 0}.controls .select{width:auto;max-width:100%}.shelf{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}
.layout-2{grid-template-columns:repeat(2,minmax(0,1fr))}.layout-4{grid-template-columns:repeat(4,minmax(0,1fr))}.layout-list{grid-template-columns:1fr}.layout-list .book{display:grid;grid-template-columns:72px 1fr;gap:12px;align-items:center}.layout-list .menu-icon{top:auto;bottom:0}
.book{position:relative;min-width:0;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}.book-cover{position:relative;width:100%;aspect-ratio:2/3;overflow:hidden;border-radius:10px;background:var(--bg2);border:1px solid var(--line);color:var(--gold);display:grid;place-items:center;padding:0}.book-cover img{width:100%;height:100%;object-fit:contain;pointer-events:none}
.selected .book-cover{border-color:var(--gold)}.checkbox,.update{position:absolute;top:6px;background:#16120de5;color:#edcb86;padding:2px 5px;font-size:11px;border-radius:5px}.checkbox{right:6px}.update{left:6px}
.caption{display:grid;gap:4px;padding:5px 0}.title{border:0;background:none;color:var(--text);text-align:left;padding:0;overflow-wrap:anywhere;font-weight:650}.caption small{font-size:11px;color:var(--muted)}.caption progress{width:100%;height:4px;accent-color:var(--gold)}.menu-icon{position:absolute;top:4px;right:4px;border:0;border-radius:8px;background:#111c;color:#e9cb90;padding:2px 7px}
.entry{margin:10px 0;overflow-wrap:anywhere;justify-content:space-between}.entry p{margin:4px 0}.source-icon{width:24px;height:24px;object-fit:contain}.source-actions{margin-top:10px}.result-cover{width:40px;aspect-ratio:2/3;object-fit:cover}.address{font-size:12px}
@media(max-width:700px){.layout-3{grid-template-columns:repeat(3,minmax(0,1fr))}.shelf{gap:8px}.controls .select{min-height:34px}}
</style>
