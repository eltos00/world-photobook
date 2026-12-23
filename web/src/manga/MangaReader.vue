<template>
  <div ref="reader" class="reader" :class="{ light: settings.light && !settings.night, toolsOn:ui }" role="region" aria-label="漫畫閱讀器">
    <div v-if="book && chapter && total" ref="stage" class="stage" :class="{ vertical, zoomed:zoom>1, animated:settings.animate&&!points.size }"
         :style="{ '--gap': settings.gap+'px', '--filter': imageFilter }"
         @scroll.passive="scrolled" @pointerdown="pointerDown" @pointermove="pointerMove" @pointerup="pointerUp" @pointercancel="resetPointers">
      <div v-if="vertical" class="strip" :style="{ transform }">
        <div v-for="n in total" :key="n" class="long-page" :data-page="n-1" :style="{aspectRatio:ratio(n-1)}">
          <img v-if="urls[n-1]" :src="urls[n-1]" referrerpolicy="no-referrer" @error="failedImage(n-1)" :alt="'第 '+n+' 頁'" :class="settings.fit" draggable="false" @load="noteSize(n-1,$event)" />
          <small v-else-if="failures.has(n-1)">第 {{ n }} 頁未能載入</small>
        </div>
      </div>
      <div v-else class="spread" :class="[settings.fit,{rtl}]" :style="{transform}">
        <div v-for="n in visiblePages" :key="n" class="page-slot">
          <img v-if="urls[n]" :src="urls[n]" referrerpolicy="no-referrer" @error="failedImage(n)" :alt="'第 '+(n+1)+' 頁'" draggable="false" @load="placeCounter" />
          <small v-else>{{ failures.has(n) ? '此頁圖片未能載入' : '讀取中…' }}
            <a v-if="failures.has(n) && (chapter.url||book.url)" class="gold" :href="chapter.url||book.url" target="_blank" rel="noopener noreferrer" @click="openOriginal">{{ androidNative ? '程式內閱讀' : '開啟原站 ↗' }}</a>
          </small>
        </div>
      </div>
    </div>
    <p v-else class="unavailable">
      {{ error || (chapter ? '此章在原站閱讀 · 頁數未知' : '讀取中…') }}
      <a v-if="chapter?.url || book?.url" :href="chapter?.url || book?.url" class="gold" target="_blank" rel="noopener noreferrer" @click="openOriginal">{{ androidNative ? '程式內閱讀' : '開啟原站 ↗' }}</a>
    </p>
    <header v-show="ui" class="toolbar top">
      <button class="icon-btn" aria-label="返回作品" @click="close"><Icon name="close" /></button>
      <strong>{{ book?.title }} <small>{{ chapter?.title }}</small></strong>
      <button class="btn small" @click="directory=true">章節目錄</button>
      <button class="icon-btn" aria-label="閱讀設定" @click="options=true"><Icon name="settings" /></button>
      <button class="icon-btn" aria-label="全螢幕" @click="fullscreen"><Icon name="expand" /></button>
    </header>
    <span v-if="chapter" class="counter" :style="counterStyle" aria-label="目前頁碼">{{ total ? page+1 : '–' }} / {{ total || '?' }}</span>
    <footer v-show="ui && chapter" class="toolbar bottom" :class="settings.hand">
      <div class="row"><button class="btn small" :disabled="!previous" @click="goChapter(previous)">上一章</button>
        <button class="btn small" :disabled="!next" @click="goChapter(next)">下一章</button>
        <button class="btn small" :aria-pressed="book?.bookmarks[chapter!.id]===page" @click="bookmark">書籤</button>
        <label class="brightness">亮度 <input v-model.number="settings.brightness" aria-label="閱讀亮度" type="range" min="30" max="100"></label>
      </div>
      <div v-if="total" class="row position">
        <button class="icon-btn" aria-label="上一頁" :disabled="!page" @click="turn(-1)"><Icon name="chevronLeft" /></button>
        <input :value="page" aria-label="閱讀進度" type="range" min="0" :max="total-1" @input="go(Number(($event.target as HTMLInputElement).value))">
        <button class="icon-btn" aria-label="下一頁" :disabled="page>=total-1" @click="turn(1)"><Icon name="chevronRight" /></button>
        <small v-if="partial">部分收錄 · 原站 {{ activeCache(chapter)?.expected||'未知' }} 頁</small>
        <small v-else-if="page===total-1 && next">此章已到最後一頁</small>
      </div>
    </footer>
    <Modal :open="directory" title="章節目錄" @close="directory=false">
      <button v-for="item in book?.chapters" :key="item.id" class="btn" :aria-current="item.id===chapter?.id" @click="goChapter(item)">{{ item.title }}</button>
    </Modal>
    <Modal :open="options" title="閱讀設定" @close="options=false">
      <ReaderOptions v-model="settings" />
      <button v-if="book && chapter && book.bookmarks[chapter.id]!==undefined" class="btn" @click="go(book!.bookmarks[chapter!.id]);options=false">跳到書籤</button>
    </Modal>
  </div>
</template>

<script setup lang="ts">
import { activeCache,privatePage } from './chapter-cache'
import { launchManga } from '../android/manga'
import { androidNative, nativePhotobook } from '../android/platform'
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Icon from '../components/Icon.vue'
import Modal from '../components/Modal.vue'
import ReaderOptions from './ReaderOptions.vue'
import { chapterImage, editBook, getBook, listSources, readProgress, readerDefaults, remotePage, type Book, type Chapter, type ReaderSettings } from './library'
import { chapterSourceEnabled } from './sources'
import { trimWhite } from './trim-white'

const props=defineProps<{ id:string; chapterId:string }>()
const router=useRouter(), route=useRoute()
const reader=ref<HTMLElement>(),stage=ref<HTMLElement>()
async function openOriginal(event: MouseEvent) {
  if (!androidNative) return
  event.preventDefault()
  if (!book.value) return
  try {
    const result=await launchManga(book.value,chapter.value?.url || book.value.url,true)
    if (result?.shelf) await router.push('/manga')
  } catch { error.value='無法開啟原站，請確認章節網址' }
}
const book=shallowRef<Book>(), chapter=shallowRef<Chapter>()
const settings=ref<ReaderSettings>({...readerDefaults})
const page=ref(0), ui=ref(true), directory=ref(false), options=ref(false), error=ref('')
const vertical=computed(()=>settings.value.mode==='vertical'||settings.value.mode==='webtoon')
const rtl=computed(()=>settings.value.mode==='rtl'||settings.value.mode==='double'&&settings.value.doubleDirection==='rtl')
const partial=computed(()=>activeCache(chapter.value)?.partial)
const total=computed(()=>activeCache(chapter.value)?.count||chapter.value?.linkPages?.length||chapter.value?.local?.length||chapter.value?.remotes?.length||0)
const chapterIndex=computed(()=>book.value?.chapters.findIndex(x=>x.id===chapter.value?.id)??-1)
const previous=computed(()=>book.value?.chapters[chapterIndex.value-1])
const next=computed(()=>book.value?.chapters[chapterIndex.value+1])
const visiblePages=computed(()=>settings.value.mode==='double'&&page.value+1<total.value?[page.value,page.value+1]:[page.value])
const urls=reactive<Record<number,string>>({})
const sizes=reactive<Record<number,number>>({})
const failures=reactive(new Set<number>())
const loads=new Map<number,AbortController>()
const photoFilter=computed(()=>settings.value.night?Math.min(settings.value.brightness,65):settings.value.brightness)
const imageFilter=computed(()=>`brightness(${photoFilter.value}%) sepia(${settings.value.night?Math.max(20,settings.value.warm):settings.value.warm}%)`)
const zoom=ref(1), x=ref(0), y=ref(0)
const transform=computed(()=>`translate3d(${x.value}px,${y.value}px,0) scale(${zoom.value})`)
let revision=0, scrollTimer=0, tapTimer=0, loaded=false, preventScroll=false
let pendingSave=Promise.resolve()
function clamp(n:number,min:number,max:number) {return Math.min(max,Math.max(min,n))}
function ratio(n:number){const size=chapter.value?.local?.[n];return sizes[n]||(size?size.width/size.height:2/3)}
function noteSize(index:number,event:Event){
  const img=event.target as HTMLImageElement
  if(img.naturalWidth&&img.naturalHeight) sizes[index]=img.naturalWidth/img.naturalHeight
  placeCounter()
}
function resetView(){zoom.value=1;x.value=y.value=0}
function save(){
  const work=book.value,item=chapter.value
  if(!work||!item||!loaded||!total.value) return
  const current=page.value, section=stage.value?.querySelector<HTMLElement>(`[data-page="${current}"]`)
  const offset=vertical.value&&section?Math.max(0,(stage.value?.scrollTop||0)-section.offsetTop):0
  const prefs={...settings.value}, count=partial.value?(activeCache(item)?.expected||null):total.value
  pendingSave=pendingSave.catch(()=>{}).then(()=>readProgress(work,item,current,offset,prefs,count))
  void pendingSave.catch(()=>{error.value='無法保存閱讀進度'})
}
function position(offset=0){
  if(!vertical.value||!stage.value) return
  preventScroll=true
  const target=stage.value.querySelector<HTMLElement>(`[data-page="${page.value}"]`)
  stage.value.scrollTop=(target?.offsetTop||0)+offset
  requestAnimationFrame(()=>{preventScroll=false})
}
function cancelPages(){
  for(const c of loads.values()) c.abort()
  loads.clear()
  for(const n of Object.keys(urls)){URL.revokeObjectURL(urls[Number(n)]);delete urls[Number(n)]}
  failures.clear()
  for(const n of Object.keys(sizes)) delete sizes[Number(n)]
}
async function load(){
  const token=++revision
  const wanted=props.chapterId
  cancelPages();loaded=false;book.value=undefined;chapter.value=undefined;error.value='';page.value=0;resetView()
  try {
    const item=await getBook(props.id)
    if(token!==revision) return
    if(!item){error.value='找不到這本漫畫';return}
    const selected=item.chapters.find(x=>x.id===wanted)
    if(!selected){error.value='找不到此章節';return}
    const sourceId=selected.sourceId||item.sourceId
    if (sourceId&&!selected.local?.length&&!chapterSourceEnabled(sourceId,await listSources())) {
      if(token!==revision) return
      chapter.value={...selected,remotes:undefined}
    } else chapter.value=selected
    book.value=item
    settings.value={...readerDefaults,...item.reader}
    const saved=item.positions[wanted]
    page.value=clamp(saved?.page||0,0,Math.max(0,total.value-1))
    await nextTick()
    if(token!==revision) return
    position(saved?.offset||0)
    loaded=true
    syncPages()
    if (!saved || item.progress?.chapterId!==wanted) save()
  } catch { if(token===revision) error.value='無法讀取漫畫資料' }
}
function failedImage(i:number){
  failures.add(i)
  if(urls[i])URL.revokeObjectURL(urls[i])
  delete urls[i]
}
function syncPages(){
  const work=book.value,item=chapter.value
  if(!work||!item||!total.value) return
  const range=new Set<number>()
  const ahead=settings.value.preload+(settings.value.mode==='double'?1:0)
  for(let i=Math.max(0,page.value-(vertical.value?3:1));i<Math.min(total.value,page.value+ahead+1);i++) range.add(i)
  for(const [i,controller] of loads) if(!range.has(i)){controller.abort();loads.delete(i)}
  for(const key of Object.keys(urls)) if(!range.has(Number(key))){URL.revokeObjectURL(urls[Number(key)]);delete urls[Number(key)]}
  for(const i of range){
    if(urls[i]||loads.has(i)||failures.has(i)) continue
    const controller=new AbortController()
    loads.set(i,controller)
    void (async()=>{
      const cache=activeCache(item)
      if(!cache&&item.linkPages?.[i]){
        urls[i]=item.linkPages[i]
        return
      }
      const raw=cache?await privatePage(cache,i):await chapterImage(work,item,i)
      const signal=controller.signal
      if(signal.aborted) return
      const blob=typeof raw==='string'?await remotePage(raw,signal):raw
      if(!blob) throw new Error('缺少圖片')
      const image=settings.value.trim?(await trimWhite(blob)):blob
      if(signal.aborted) return
      urls[i]=URL.createObjectURL(image)
      if(!vertical.value&&i!==page.value && !visiblePages.value.includes(i)){
        const preview=new Image()
        preview.src=urls[i]
      }
    })().catch(()=>{if(!controller.signal.aborted) failures.add(i)}).finally(()=>{if(loads.get(i)===controller)loads.delete(i)})
  }
}
function panBounds(){
  const container=stage.value
  if(!container) return {maxX:0,maxY:0}
  const photo=container.querySelector<HTMLElement>('.page-slot img')
  const width=photo?.offsetWidth||container.clientWidth,height=photo?.offsetHeight||container.clientHeight
  return {maxX:Math.max(0,(width*zoom.value-container.clientWidth)/2),maxY:Math.max(0,(height*zoom.value-container.clientHeight)/2)}
}
function go(index:number){
  page.value=clamp(index,0,Math.max(0,total.value-1));resetView()
  position();syncPages();save()
}
function turn(direction:number){
  const step=settings.value.mode==='double'?2:1
  if(direction>0&&page.value+step>=total.value){
    if(partial.value)return
    if (chapter.value && book.value) {
      const id=chapter.value.id
      void editBook(book.value.id,work=>({...work,read:[...new Set([...work.read,id])]})).catch(()=>{})
    }
    if(next.value&&settings.value.autoNext) goChapter(next.value)
    else if(page.value!==total.value-1) go(total.value-1)
    return
  }
  go(page.value+step*direction)
}
function scrolled(){
  if(!vertical.value||preventScroll||!stage.value||!loaded) return
  clearTimeout(scrollTimer)
  scrollTimer=window.setTimeout(()=>{
    if(!stage.value) return
    const edge=stage.value.scrollTop+stage.value.clientHeight*.25
    const pages=[...stage.value.querySelectorAll<HTMLElement>('[data-page]')]
    const nearest=pages.reverse().find(node=>node.offsetTop<=edge)
    if(nearest){page.value=Number(nearest.dataset.page);syncPages();save()}
  },90)
}
function goChapter(item?:Chapter){
  if(!item) return
  save();directory.value=false
  if (!partial.value && chapter.value && total.value && visiblePages.value.includes(total.value-1)) {
    const id=chapter.value.id
    void editBook(props.id,work=>({...work,read:[...new Set([...work.read,id])]})).catch(()=>{})
  }
  void router.replace({name:'manga-reader',params:{id:props.id,chapterId:item.id}})
}
function close(){
  save()
  const back=router.options.history.state.back
  if(typeof back==='string'&&back.startsWith('/manga/work/')) router.back()
  else void router.replace({name:'manga-book',params:{id:props.id}})
}
async function bookmark(){
  const item=chapter.value, work=book.value
  if(!work||!item) return
  const stored={...work.bookmarks}
  if(stored[item.id]===page.value) delete stored[item.id]
  else stored[item.id]=page.value
  await editBook(work.id,current=>({...current,bookmarks:stored}))
  book.value={...work,bookmarks:stored}
}

const counterStyle=ref<Record<string,string>>({})
function placeCounter(){
  const photo=stage.value?.querySelector<HTMLImageElement>(vertical.value?'[data-page="'+page.value+'"] img':'.page-slot img')
  const view=reader.value?.getBoundingClientRect()
  const box=photo?.getBoundingClientRect()
  if(!photo||!view||!box||!photo.naturalWidth||!photo.naturalHeight){counterStyle.value={};return}
  const contain=settings.value.fit==='contain'&&!vertical.value
  const height=contain?Math.min(box.height,box.width*photo.naturalHeight/photo.naturalWidth):box.height
  const width=contain?Math.min(box.width,box.height*photo.naturalWidth/photo.naturalHeight):box.width
  const right=box.left+(box.width+width)/2
  const bottom=box.top+(box.height+height)/2
  const low=ui.value ? 116 : 10
  counterStyle.value={right:'max('+Math.max(10,view.right-right+10)+'px,env(safe-area-inset-right))',
    bottom:'max('+Math.max(low,view.bottom-bottom+10)+'px,calc(env(safe-area-inset-bottom) + '+low+'px))'}
}
const points=reactive(new Map<number,{x:number;y:number}>())
let down={x:0,y:0,panX:0,panY:0}, distance=0,startZoom=1, moved=false,pinching=false
function gap(){const [a,b]=points.values();return a&&b?Math.hypot(a.x-b.x,a.y-b.y):0}
function pointerDown(e:PointerEvent){
  if(e.button!==0||(e.target as Element).closest('a')) return
  stage.value?.setPointerCapture(e.pointerId);points.set(e.pointerId,{x:e.clientX,y:e.clientY})
  if(points.size===1){down={x:e.clientX,y:e.clientY,panX:x.value,panY:y.value};moved=false;pinching=false}
  if(points.size===2){distance=gap();startZoom=zoom.value;pinching=true;clearTimeout(tapTimer);tapTimer=0}
}
function pointerMove(e:PointerEvent){
  if(!points.has(e.pointerId)) return
  points.set(e.pointerId,{x:e.clientX,y:e.clientY})
  if(points.size===2&&distance>0){
    zoom.value=clamp(startZoom*gap()/distance,1,10)
    if(zoom.value===1) resetView()
    return
  }
  if(pinching) return
  const dx=e.clientX-down.x,dy=e.clientY-down.y
  moved ||= Math.hypot(dx,dy)>10
  const {maxX,maxY}=panBounds()
  if(zoom.value>1||!vertical.value&&(maxX>0||maxY>0)){
    x.value=clamp(down.panX+dx,-maxX,maxX);y.value=clamp(down.panY+dy,-maxY,maxY)}
}
function resetPointers(){points.clear();pinching=false}
function pointerUp(e:PointerEvent){
  if(!points.delete(e.pointerId)||points.size||pinching) return
  const dx=e.clientX-down.x,dy=e.clientY-down.y
  if(moved){
    if(!vertical.value&&zoom.value===1&&Math.abs(x.value)<1&&Math.abs(y.value)<1&&Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)) turn((dx<0?1:-1)*(rtl.value?-1:1))
    return
  }
  if(tapTimer){clearTimeout(tapTimer);tapTimer=0;if(zoom.value>1)resetView();else zoom.value=2.5;return}
  tapTimer=window.setTimeout(()=>{
    tapTimer=0
    const part=e.clientX/(stage.value?.clientWidth||1)
    if(vertical.value||zoom.value>1||part>=.32&&part<=.68) ui.value=!ui.value
    else turn((part<.32?-1:1)*(rtl.value?-1:1))
  },260)
}
async function fullscreen(){
  try {if(document.fullscreenElement) await document.exitFullscreen();else await reader.value?.requestFullscreen?.()} catch { /* 瀏覽器可維持原本顯示 */ }
}
let wake:WakeLockSentinel|undefined
async function wakeLock(){
  if(!settings.value.wake||document.hidden||!navigator.wakeLock){await wake?.release().catch(()=>{});return}
  try{if(!wake||wake.released) wake=await navigator.wakeLock.request('screen')}catch{/* 裝置不支援 */}
}
function keys(e:KeyboardEvent){
  if((e.target as Element)?.closest('button,input,select,[role=dialog]')&&e.key!=='Escape') return
  if(e.key==='Escape'){if(options.value||directory.value) options.value=directory.value=false;else close();return}
  const direction=e.key==='ArrowLeft'?(rtl.value?1:-1):e.key==='ArrowRight'?(rtl.value?-1:1):
    ['AudioVolumeDown','PageDown'].includes(e.key)?1:['AudioVolumeUp','PageUp'].includes(e.key)?-1:0
  if(direction){e.preventDefault(); turn(direction)}
  if(e.key==='h'){ui.value=!ui.value}
}
watch([()=>props.id,()=>props.chapterId],load,{immediate:true})
watch(()=>[settings.value.mode,settings.value.fit],async()=>{if(!loaded)return;resetView();await nextTick();position();save()})
watch(()=>settings.value.trim,()=>{if(loaded){cancelPages();syncPages()}})
watch(()=>settings.value.preload,syncPages)
watch([ui,page,zoom,vertical],()=>{void nextTick(placeCounter)})
watch(settings,()=>{if(loaded){save();void wakeLock()}},{deep:true})
function volumeTurn(event:Event) {
  const detail=(event as CustomEvent<{direction:number}>).detail
  if(detail?.direction===1||detail?.direction===-1)turn(detail.direction)
}
if(androidNative)watch(()=>({volumeKeys:!!settings.value.volumeKeys&&!options.value&&!directory.value,wake:settings.value.wake}),flags=>{
  void nativePhotobook.mangaControls(flags).catch(()=>undefined)
},{immediate:true})
onMounted(()=>{window.addEventListener('wp-manga-volume',volumeTurn);document.addEventListener('keydown',keys);document.addEventListener('visibilitychange',wakeLock);window.addEventListener('pagehide',save);window.addEventListener('resize',placeCounter)})
onBeforeUnmount(()=>{window.removeEventListener('wp-manga-volume',volumeTurn);if(androidNative)void nativePhotobook.mangaControls({volumeKeys:false,wake:false}).catch(()=>undefined);revision++;save();cancelPages();clearTimeout(scrollTimer);clearTimeout(tapTimer);document.removeEventListener('keydown',keys)
  document.removeEventListener('visibilitychange',wakeLock);window.removeEventListener('pagehide',save);window.removeEventListener('resize',placeCounter);void wake?.release().catch(()=>{})})
</script>

<style scoped>
.reader{position:fixed;inset:0;background:#000;color:#e8e1d0;overflow:hidden}.reader.light{background:#f6f1e6}
.stage{position:absolute;inset:0;touch-action:none;overflow:hidden;user-select:none;--gap:8px}.toolsOn .stage{top:calc(58px + env(safe-area-inset-top));bottom:calc(112px + env(safe-area-inset-bottom))}.stage.vertical{overflow:auto;touch-action:pan-y;overscroll-behavior:contain}.stage.zoomed{touch-action:none}
.strip{position:relative;margin:auto;width:min(100%,920px);transform-origin:50% 0;display:grid;gap:var(--gap)}.long-page{position:relative;display:grid;place-items:center;background:#171717}.long-page img{width:100%;height:100%;position:absolute;object-fit:contain;filter:var(--filter)}.long-page img.native{object-fit:scale-down}
.spread{display:flex;width:100%;height:100%;gap:var(--gap);align-items:center;justify-content:center;transform-origin:50% 50%;overflow:auto}.spread.rtl{flex-direction:row-reverse}
.page-slot{display:grid;place-items:center;min-width:0;height:100%;flex:1;position:relative}.page-slot img{width:100%;height:100%;max-width:100%;max-height:100%;object-fit:contain;filter:var(--filter);pointer-events:none}
.spread.width img{width:100%;height:auto;max-height:none}.spread.height img{height:100%;width:auto;max-width:none}.spread.native img{width:auto;height:auto;max-width:none;max-height:none}
.animated .page-slot img{animation:show .16s ease-out}@keyframes show{from{opacity:.7}to{opacity:1}}
.toolbar{z-index:3;position:absolute;left:0;right:0;background:#111e;display:flex;gap:8px;align-items:center;padding:8px max(10px,env(safe-area-inset-right)) 8px max(10px,env(safe-area-inset-left));color:#eee}
.top{top:0;padding-top:max(8px,env(safe-area-inset-top))}.top strong{flex:1;min-width:0;text-overflow:ellipsis;overflow:hidden;white-space:nowrap}.top small{display:block;color:#d9bf8b}
.bottom{bottom:0;align-items:stretch;flex-direction:column;padding-bottom:max(8px,env(safe-area-inset-bottom))}.bottom .row{justify-content:flex-end}.bottom.left .row{justify-content:flex-start}
.position input{flex:1;min-width:50px}.reader input[type=range]{accent-color:var(--gold)}.brightness input{width:68px}.counter{z-index:2;position:absolute;right:max(10px,env(safe-area-inset-right));bottom:max(12px,env(safe-area-inset-bottom));padding:3px 7px;background:#000b;color:#fff;border-radius:9px;pointer-events:none;font-size:12px}
.toolbar.bottom~.counter,.reader:has(.bottom:not([style*="display: none"])) .counter{bottom:calc(122px + env(safe-area-inset-bottom))}
.unavailable{position:absolute;inset:0;display:grid;align-content:center;justify-items:center;gap:12px;margin:0}
@media(prefers-reduced-motion:reduce){.animated .page-slot img{animation:none}}
</style>
