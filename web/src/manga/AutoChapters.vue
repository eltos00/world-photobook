<template>
  <Modal :open="true" :title="chapter?chapter.title+' · 自動收錄':'一鍵更新所有章節圖片'" @close="close">
    <p class="gold" role="status">{{ status || '待收錄 '+pending.length+' 章' }}</p>
    <p v-if="!chapter" class="muted">全書 {{ book.chapters.length }} 章，預設略過本機章節、無來源及仍有效的私人暫存。再次更新會接續未完成的章節。</p>
    <label v-if="!chapter&&!busy"><input v-model="replace" type="checkbox"> 同時重新收錄仍有效的章節（成功後取代原暫存）</label>
    <p v-if="started">完整 {{ saved }} 章 · 部分 {{ partialCount }} 章 · 已保存 {{ count }} 頁 · 異常 {{ errors.length }} 章</p>
    <div v-for="(error,i) in errors" :key="i">{{ error }}</div>
    <div v-if="!busy&&report" class="row">
      <button class="btn small" @click="history=true">查看本次診斷</button>
      <button class="btn small" @click="copy">複製 JSON</button>
      <button class="btn small" @click="share">分享 JSON</button>
    </div>
    <small v-if="report" class="muted">{{ report.errors.some(e=>e.code==='DIAGNOSTIC_STORAGE_FAILED')?'診斷未能寫入手機，請先複製':'收錄診斷僅保存在手機，分享前不會傳送。' }} {{ feedback }}</small>
    <textarea v-if="manual" readonly class="input" rows="5" :value="manual" @focus="($event.target as HTMLTextAreaElement).select()"/>
    <p v-if="!busy" class="muted">請保持前景。自動翻頁並逐章上傳至你的私人空間，保存 7 天。每章最多 500 頁、128 MB，每頁最多 8 MB WebP。全書可能超過剩餘容量或行動數據額度。{{ chapter?.cloud?'成功後會取代本章舊暫存。':'' }}</p>
    <template #footer>
      <button v-if="busy" class="btn" @click="controller.abort()">停止更新</button>
      <template v-else>
        <button class="btn" @click="close">關閉</button>
        <button class="btn primary" v-if="pending.length&&!(chapter&&saved)" @click="start">確認有權暫存，{{ started&&!replace?'接續更新':'開始自動收錄' }}</button>
      </template>
    </template>
  </Modal>
  <MangaSyncHistory v-if="history" :open="history" :work-id="book.id" :initial-id="report?.sessionId" :busy="true" @close="history=false"/>
</template>
<script setup lang="ts">
import { computed,onBeforeUnmount,ref,shallowRef } from 'vue'
import Modal from '../components/Modal.vue'
import { authState } from '../api'
import { nativePhotobook,shareNativePhoto } from '../android/platform'
import { launchManga } from '../android/manga'
import { completeCache,uploadPages,readPage } from './chapter-cache'
import { getBook,type Book,type Chapter } from './library'
import { publicLookupUrl } from './sources'

import { withSyncReport,diagnosticJson,type SyncReport } from './sync-diagnostics'
import { PageDiagnostics,imageSummary } from './page-diagnostics'
import MangaSyncHistory from './MangaSyncHistory.vue'
const report=shallowRef<SyncReport>(),history=ref(false),manual=ref(''),feedback=ref('')
async function copy(){
  const text=diagnosticJson(report.value!)
  try{await navigator.clipboard.writeText(text);feedback.value='已複製'}
  catch{manual.value=text;feedback.value='請選取下方文字複製'}
}
async function share(){
  try{await shareNativePhoto(new Blob([diagnosticJson(report.value!)],{type:'application/json'}))}
  catch{feedback.value='無法開啟分享，可改用複製或匯出'}
}
const props=defineProps<{book:Book;chapter?:Chapter}>()
const emit=defineEmits<{close:[]}>()
const replace=ref(false)
const pending=computed(()=>props.chapter?[props.chapter]:props.book.chapters.filter(c=>!c.local?.length&&(c.url||c.remotes?.length)&&(replace.value||!completeCache(c))))
const partialCount=ref(0)
const busy=ref(false),started=ref(false),status=ref(''),saved=ref(0),count=ref(0),errors=ref<string[]>([])
let controller=new AbortController()
onBeforeUnmount(()=>controller.abort())
function close(){if(!busy.value)emit('close')}
const reasons:Record<string,string>={
  'image-timeout':'圖片請求超過 20 秒',changed:'正文圖片載入中或已切換',decode:'圖片解碼失敗',encode:'WebP 轉檔失敗',
  restricted:'來源限制存取或保存',network:'圖片讀取受跨來源限制或網路異常',navigation:'原站未切到指定分頁',
  counter:'未能確認原站總頁數，可改用手動收錄',stale:'圖片未更新',ambiguous:'畫面有多張候選圖',uncertain:'未找到已載入的正文圖片',
  next:'找不到同章下一頁',limit:'原站超過 500 頁',size:'圖片或章節過大',disk:'本機暫存不足',format:'不支援的圖片格式',
  unavailable:'未取得公開 HTTPS 圖片',timeout:'原站載入逾時',waiting:'頁碼與網址不一致'
}
async function start(){
  if(busy.value)return
  busy.value=true
  feedback.value=manual.value=''
  report.value=undefined
  status.value='準備收錄…'
  started.value=false
  errors.value=[]
  controller=new AbortController()
  try{
    await withSyncReport({id:props.book.id,title:props.book.title},async journal=>{
      const trace=new PageDiagnostics(journal)
      report.value=journal.data
      await journal.start('validate')
      if(!authState.isOwner||!authState.userId){
        status.value='請先登入擁有者帳號'
        journal.error('validate','OWNER_REQUIRED',status.value,undefined,{module:'manga/AutoChapters',function:'start'})
        await journal.end('validate','failed')
        await journal.finish('failed',status.value)
        return
      }
      await journal.end('validate','success',{queue:pending.value.length})
      await journal.start('source')
      try{await collect(trace)}catch{
        if(!controller.signal.aborted){
          status.value='讀取書架失敗'
          journal.error('source','LIBRARY_READ_FAILED',status.value,undefined,{module:'manga/AutoChapters',function:'collect'})
        }
      }
      const cancelled=controller.signal.aborted
      const savedPages=Number(journal.data.statistics.savedPages)
      const failed=journal.data.errors.some(e=>e.stage==='source'||e.stage==='write')||errors.value.length>0
      const final=cancelled?'cancelled':!savedPages?'failed':failed?'partial':'success'
      await journal.end('source',final,{reason:status.value})
      const writeFailed=journal.data.errors.some(e=>e.stage==='write')
      await journal.end('write',writeFailed?(savedPages?'partial':'failed'):savedPages?'success':cancelled?'cancelled':'not_run',{pages:savedPages})
      await journal.finish(final,status.value)
    })
  }catch{status.value='無法啟動診斷或收錄'}
  finally{busy.value=false}
}
async function collect(trace:PageDiagnostics){
  const owner=authState.userId
  const queue=pending.value.slice()
  const signal=controller.signal
  busy.value=true;started.value=true;errors.value=[];partialCount.value=0;saved.value=0;count.value=0
  let failures=0
  try{
    for(const [index,row] of queue.entries()){
      signal.throwIfAborted()
      if(index)await new Promise(resolve=>setTimeout(resolve,3000))
      signal.throwIfAborted()
      const book=await getBook(props.book.id)
      const item=book?.chapters.find(c=>c.id===row.id)
      if(!book||!item||item.url!==row.url||(!props.chapter&&!replace.value&&completeCache(item)))continue
      const label=(index+1)+' / '+queue.length+' · '+item.title
      status.value=label+' · 開啟中'
      await trace.begin(item,index+1)
      let batch:string|undefined
      try{
        let pages:(string|(()=>Promise<Blob>))[]=item.remotes||[]
        if(owner!==authState.userId||!authState.isOwner)throw Error('登入已變更')
        if(!pages.length){
          const url=item.url?.replace(/#p=[1-9]\d{0,4}$/,'')
          if(!url||!url.startsWith('https://')||!publicLookupUrl(url))throw Error('需要公開 HTTPS 章節')
          const result=await launchManga(book,url,false,true,true)
          await trace.received(result)
          const capture=result?.capture
          batch=capture?.batch
          if(!capture)throw Error('原生閱讀器未傳回收錄結果')
          if(capture.state==='cancelled'){controller.abort();break}
          if(capture.state!=='complete'||!batch||!capture.total||capture.total>500||capture.total!==capture.number){
            const reason=capture.state
            const message=reason==='pixel-denied'?imageSummary(trace.current!):reasons[reason]||(/^http-\d+$/.test(reason)?reason:'原站未提供可辨識的完整圖片')
            const note=item.title+' · 第 '+(capture.number||1)+' 頁 · '+message
            const kept=capture.captured||0
            if(batch&&kept>0&&kept<=500&&Number.isInteger(kept)){
              if(owner!==authState.userId)throw Error('登入已變更')
              const partial=Array.from({length:kept},(_,i)=>()=>readPage(batch!,i+1,signal))
              try{
                if(trace.log.data.stages.find(s=>s.id==='write')?.status==='pending')await trace.log.start('write')
                await uploadPages(book.id,item,partial,n=>status.value=label+' · 暫存已取得的圖片 '+n+' / '+kept,signal,
                  {expected:capture.total&&capture.total>kept?capture.total:undefined},trace.step)
                partialCount.value++
                count.value+=kept
              }catch(e){
                if(!signal.aborted)errors.value.push(note+' · '+(e as Error).message)
                break
              }
            }
            errors.value.push(note)
            if(!['counter','uncertain','ambiguous','next','stale','http-404','navigation','waiting'].includes(reason)||++failures>=2)break
            continue
          }
          pages=Array.from({length:capture.total},(_,i)=>()=>readPage(batch!,i+1,signal))
        }
        signal.throwIfAborted()
        if(owner!==authState.userId)throw Error('登入已變更')
        if(trace.log.data.stages.find(s=>s.id==='write')?.status==='pending')await trace.log.start('write')
        await uploadPages(book.id,item,pages,n=>status.value=label+' · WebP '+n+' / '+pages.length,signal,undefined,trace.step)
        count.value+=pages.length;saved.value++;failures=0
      }catch(e){
        if(!signal.aborted)errors.value.push(status.value+' · '+(e instanceof TypeError?'來源或網路錯誤':(e as Error).message))
        break
      }finally{
        await trace.end(signal.aborted)
        if(batch)await nativePhotobook.chapterPart({batch,clear:true}).catch(()=>{})
      }
    }
    status.value=signal.aborted?'已停止':errors.value.length?(count.value?'已保留成功頁面，尚未全部完成':'本次未收錄圖片，請查看下方原因'):'已完成本次更新'
  }catch(e){if(signal.aborted)status.value='已停止';else throw e}
}
</script>
