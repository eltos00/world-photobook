<template>
  <Modal :open="!!id" title="分享圖片到漫畫章節" @close="close">
    <p>{{ names.length }} 張圖片 · 私人 WebP 暫存 7 天</p>
    <label class="field">作品<select class="input" v-model="work" :disabled="busy" @change="chapter=''">
      <option value="">選擇作品</option>
      <option v-for="b in books" :key="b.id" :value="b.id">{{ b.title }}</option>
    </select></label>
    <label class="field">章節<select class="input" v-model="chapter" :disabled="busy">
      <option value="">選擇已有的原站章節</option>
      <option v-for="c in chapters" :key="c.id" :value="c.id">{{ c.title }}</option>
    </select></label>
    <label v-if="names.length>1"><input type="checkbox" v-model="natural" :disabled="busy"> 按檔名數字排序（取消則使用分享順序）</label>
    <details><summary>核對圖片順序</summary><ol><li v-for="f in ordered" :key="f.i">{{ f.name }}</li></ol></details>
    <p v-if="existing">保留既有 {{ existing.count }} 頁，新圖片接在最後。</p>
    <p v-if="!books.length">請先到漫畫書架新增作品與章節。</p>
    <p v-if="!authState.isOwner">請先登入擁有者帳號再分享。</p>
    <p class="gold" role="status">{{ status }}</p>
    <template #footer>
      <button class="btn" @click="busy?controller.abort():close()">{{ busy?'停止':'取消' }}</button>
      <button class="btn primary" :disabled="busy||!authState.isOwner||!target||!names.length" @click="save">確認有權暫存並匯入</button>
    </template>
  </Modal>
</template>
<script setup lang="ts">
import { computed,onMounted,onBeforeUnmount,ref,shallowRef } from 'vue'
import { useRoute,useRouter } from 'vue-router'
import Modal from '../components/Modal.vue'
import { authState } from '../api'
import { nativePhotobook } from '../android/platform'
import { activeCache,privatePage,readPage,uploadPages } from './chapter-cache'
import { listBooks,type Book } from './library'
const route=useRoute(),router=useRouter()
const books=shallowRef<Book[]>([]),names=ref<string[]>([]),id=ref(''),work=ref(''),chapter=ref('')
const natural=ref(true),busy=ref(false),status=ref('')
let controller=new AbortController()
const chapters=computed(()=>books.value.find(b=>b.id===work.value)?.chapters.filter(c=>c.url&&!c.local?.length)||[])
const target=computed(()=>chapters.value.find(c=>c.id===chapter.value))
const existing=computed(()=>activeCache(target.value))
const ordered=computed(()=>{
  const rows=names.value.map((name,i)=>({name,i}))
  return natural.value?rows.sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true})):rows
})
async function receive(){
  if(id.value)return
  try{
    const data=await nativePhotobook.incomingImages({action:'list'})
    if(!data.id||!data.names?.length)return
    books.value=(await listBooks()).filter(b=>!b.hidden&&b.chapters.some(c=>c.url&&!c.local?.length))
    work.value=books.value.find(b=>b.id===route.params.id)?.id||''
    chapter.value=''
    names.value=data.names
    status.value=''
    id.value=data.id
  }catch{ /* 舊版原生模組可能尚未支援分享 */ }
}
onMounted(()=>{window.addEventListener('wp-shared-images',receive);void receive()})
onBeforeUnmount(()=>{window.removeEventListener('wp-shared-images',receive);controller.abort()})
async function close(){
  if(busy.value)return
  await nativePhotobook.incomingImages({action:'clear',id:id.value}).catch(()=>{})
  id.value='';names.value=[];books.value=[]
}
async function save(){
  const item=target.value, prior=existing.value, owner=authState.userId
  if(!item||busy.value||!owner)return
  if((prior?.count||0)+names.value.length>500){status.value='合計超過 500 頁';return}
  busy.value=true
  controller=new AbortController()
  const signal=controller.signal
  let batch:string|undefined
  try{
    status.value='正在檢查分享檔案…'
    batch=(await nativePhotobook.incomingImages({action:'stage',id:id.value})).batch
    if(!batch||owner!==authState.userId)throw Error('分享已失效，請重新分享圖片')
    const pages=ordered.value.map(({i})=>()=>readPage(batch!,i+1,signal))
    if(prior)pages.unshift(...Array.from({length:prior.count},(_,i)=>()=>privatePage(prior,i)))
    await uploadPages(work.value,item,pages,n=>status.value='私人暫存 '+n+' / '+pages.length,signal,
      prior?.partial&&(!prior.expected||pages.length<prior.expected)?{expected:prior.expected}:undefined)
    busy.value=false
    await close()
    await router.push({name:'manga-book',params:{id:work.value}})
  }catch(e){status.value=signal.aborted?'已停止，原有頁面保留':(e as Error).message}
  finally{
    if(batch)await nativePhotobook.chapterPart({batch,clear:true}).catch(()=>{})
    busy.value=false
  }
}
</script>
