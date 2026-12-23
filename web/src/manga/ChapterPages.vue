<template>
  <Modal :open="true" :title="chapter.title+' · 收錄圖片'" @close="close">
    <p v-if="cloud">私人 WebP 暫存 · {{ cloud.count }} 頁<template v-if="cloud.partial">（部分收錄，原站共 {{ cloud.expected||'未知' }} 頁）</template> · {{ (cloud.bytes/1048576).toFixed(1) }} MB<br>到期 {{ new Date(cloud.expires).toLocaleString() }}</p>
    <p v-else-if="chapter.cloud">私人暫存已到期或目前帳號無法存取。</p>
    <button v-if="androidNative&&chapter.url" class="btn primary" :disabled="busy" @click="emit('auto')">自動收錄整章圖片</button>
    <div class="row">
      <button v-if="androidNative&&chapter.url" class="btn primary" :disabled="busy" @click="scan">手動收錄分頁</button>
      <label class="btn">選擇檔案<input type="file" hidden multiple :accept="mangaFileAccept" :disabled="busy" @change="files"></label>
    </div>
    <p class="muted">有同章下一頁連結時自動前進，否則請正常翻頁。等待頁碼提示，漏頁按「收」，最後按「完」。可分次補頁。也可選用自有圖片、PDF、ZIP 或 CBZ。</p>
    <p v-if="rows.length&&!local.length">已取得 {{ rows.length }} 頁 · 第 {{ rows[0].number }} 至 {{ rows[rows.length-1].number }} 頁</p>
    <p v-if="missing.length" role="alert">缺少第 {{ missing.slice(0,15).join('、') }} 頁{{ missing.length>15?'…':'' }}，請補齊。</p>
    <p v-if="pages.length">可用 {{ pages.length }} 張 · {{ local.length?'依檔名順序':'依原站順序' }}</p>
    <label v-if="rows.length&&!local.length" class="field">核對原站本章總頁數<input class="input" type="number" min="1" max="500" v-model.number="expected" :disabled="busy" placeholder="請依原站填寫"></label>
    <button v-if="rows.length&&!local.length" class="btn small" :disabled="busy||!complete" @click="attach">儲存本章圖片連結</button>
    <p class="muted">只把本章圖片存入目前登入帳號的私人空間，保留 7 天。每張 WebP 上限 8 MB，單章上限 128 MB。上傳前請確認有保存權限。</p>
    <label><input type="checkbox" v-model="consent" :disabled="busy"> 我確認有權私人暫存這些圖片</label>
    <p role="status">{{ status }}</p>
    <template #footer>
      <button v-if="cloud" :disabled="busy" class="btn small" @click="remove">刪除暫存</button>
      <button v-if="busy" class="btn" @click="abort?.abort()">取消</button>
      <button v-else class="btn primary" :disabled="!complete||!consent" @click="upload">私人暫存 {{ pages.length }} 頁</button>
    </template>
  </Modal>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue'
import Modal from '../components/Modal.vue'
import { androidNative } from '../android/platform'
import { launchManga } from '../android/manga'
import { decodeAlbumFiles } from '../photo-browsing/device-albums'
import { editBook,mangaFileAccept,type Book,type Chapter } from './library'
import { activeCache,discard,pageLinks,uploadPages } from './chapter-cache'
const props=defineProps<{book:Book;chapter:Chapter}>()
const emit=defineEmits<{auto:[];close:[];saved:[string]}>()
const rows=shallowRef(props.chapter.collectedPages||[])
const cloud=computed(()=>activeCache(props.chapter))
const busy=ref(false),consent=ref(false),status=ref(''),expected=ref<number|string>(props.chapter.linkCount||'')
const local=shallowRef<Blob[]>([])
const pages=computed(() => local.value.length?local.value:rows.value.length?rows.value.map(r=>r.image):props.chapter.remotes||[])
const missing=computed(()=>{
  if(local.value.length||!rows.value.length)return []
  const numbers=new Set(rows.value.map(r=>r.number))
  const last=Math.min(500,Math.max(Number(expected.value)||0,...numbers))
  return Array.from({length:last},(_,i)=>i+1).filter(i=>!numbers.has(i))
})
const complete=computed(()=>pages.value.length>0&&pages.value.length<=500&&!missing.value.length&&
  (local.value.length>0||!rows.value.length||expected.value===rows.value.length))
let abort:AbortController|undefined
function close(){if(!busy.value)emit('close')}
onBeforeUnmount(()=>abort?.abort())
async function run(action:()=>Promise<void>){
  if(busy.value)return
  busy.value=true
  abort=new AbortController()
  try{await action()}catch(e){status.value=abort.signal.aborted?'已取消':e instanceof TypeError?'無法直接讀取來源圖片，請改用檔案。':(e as Error).message}
  finally{busy.value=false}
}
function scan(){void run(async()=>{
  const start=props.chapter.url!.replace(/#p=[1-9]\d{0,4}$/,'')
  const result=await launchManga(props.book,start,false,true)
  const found=result?.capture?.pages||[]
  if(!found.length)throw new Error('未辨識到可收錄圖片，請確認已載入正文或選擇檔案。')
  rows.value=pageLinks(start,[...rows.value,...found])
  local.value=[];consent.value=false
  await editBook(props.book.id,book=>{
    const c=book.chapters.find(item=>item.id===props.chapter.id)
    if(c)c.collectedPages=rows.value
    return book
  })
  status.value='已保存分頁草稿，請核對頁數。'
})}
function files(event:Event){
  const input=event.target as HTMLInputElement
  const selected=Array.from(input.files||[]).sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}))
  input.value=''
  if(!selected.length)return
  void run(async()=>{
    status.value='整理檔案中…';consent.value=false;local.value=[]
    const result=await decodeAlbumFiles(props.chapter.id,selected,()=>{})
    if(result.skipped.length||!result.photos.length)throw new Error('檔案不完整，請重新選擇')
    local.value=result.photos.map(photo=>photo.original)
    status.value='已準備好本章檔案'
  })
}
function attach(){void run(async()=>{
  await editBook(props.book.id,book=>{
    const c=book.chapters.find(item=>item.id===props.chapter.id)
    if(c){c.linkCount=rows.value.length;c.linkPages=rows.value.map(r=>r.image)}
    return book
  })
  emit('saved','已將 '+rows.value.length+' 張圖片連結整理至同一章')
})}
function upload(){void run(async()=>{
  await uploadPages(props.book.id,props.chapter,pages.value,n=>status.value='轉檔及上傳 '+n+' / '+pages.value.length,abort!.signal)
  emit('saved','已暫存 '+pages.value.length+' 頁 WebP，點章名即可連續閱讀')
})}
function remove(){void run(async()=>{
  const cache=cloud.value
  if(!cache||!confirm('刪除此章私人暫存？章節與閱讀紀錄會保留。'))return
  await discard(cache)
  await editBook(props.book.id,b=>{
    const c=b.chapters.find(item=>item.id===props.chapter.id)
    if(c?.cloud?.batch===cache.batch)delete c.cloud
    return b
  })
  emit('saved','已刪除私人暫存')
})}
</script>
