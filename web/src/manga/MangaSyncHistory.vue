<template>
  <Modal :open="open" title="漫畫同步紀錄" @close="emit('close')">
    <small class="muted">{{ androidNative?'Android 漫畫診斷':'目前 PWA V'+appVersion }}</small>
    <div class="row">
      <label>結果篩選
        <select v-model="filter" class="select">
          <option value="">全部結果</option><option value="success">成功</option><option value="partial">部分成功</option>
          <option value="failed">失敗及中斷</option><option value="running">執行中</option>
        </select>
      </label>
      <button class="btn small" :disabled="!items.length" @click="download(items)">匯出全部 JSON</button>
      <button class="btn small" :disabled="!items.length||running" @click="confirmClear=!confirmClear">清除同步紀錄</button>
    </div>
    <div v-if="confirmClear" class="row">
      <span>清除{{ workId?'這部作品':'所有作品' }}的同步紀錄？</span>
      <button class="btn danger small" :disabled="running" @click="erase">確認清除</button>
      <button class="btn small" @click="confirmClear=false">取消</button>
    </div>
    <p v-if="info" role="status">{{ info }}</p>
    <p v-if="!filtered.length" class="muted">沒有符合條件的同步紀錄。</p>
    <div v-else class="logs">
      <button v-for="entry in filtered" :key="entry.sessionId" class="log" :class="{chosen:selected?.sessionId===entry.sessionId}"
        :aria-pressed="selected?.sessionId===entry.sessionId" @click="chosen=entry.sessionId">
        <strong>{{ entry.imageCollection?'圖片收錄 · ':'' }}{{ entry.source.title }}</strong>
        <small>{{ date(entry.startedAt) }} · {{ finalLabels[entry.finalStatus] }}</small>
      </button>
    </div>
    <section v-if="selected" class="report">
      <h4>{{ finalLabels[selected.finalStatus] }} · V{{ selected.appVersion }}</h4>
      <p class="muted">{{ selected.source.domain }} · {{ selected.source.methods.join('、') || '尚未送出請求' }}</p>
      <p>耗時 {{ selected.ms===undefined?'執行中':millis(selected.ms) }} · Brave API {{ apiCount(selected) }}</p>
      <template v-if="selected.imageCollection">
        <p>已保存 {{ selected.statistics.savedPages }} 頁 · 完整 {{ selected.statistics.complete }} 章 · 部分 {{ selected.statistics.partial }} 章</p>
        <p class="muted">手機保留本次最近 8 章的首頁及末次讀取資料。HTTP 未知表示沒有取得狀態碼。</p>
        <div v-for="item in selected.imageCollection.slice().reverse()" :key="item.index">
          <strong>{{ item.chapter }} · 第 {{ item.native.page||item.storage.page||'？' }} 頁</strong>
          <p>{{ imageSummary(item) }}</p>
          <small>主頁 HTTP {{ item.native.mainHttp??'未知' }} · 圖片 HTTP {{ item.last?.http??item.last?.webViewHttp??'未知' }} · 圖片讀取 {{ item.native.imageReads??'未知' }} 次</small>
          <p v-if="item.last">原圖 {{ item.last.fetchError||item.last.fetch||'未執行' }} · 畫布 {{ item.last.canvasError||item.last.canvas||'未執行' }} · 已保存 {{ item.storage.saved }} 頁</p>
        </div>
      </template>
      <p v-if="!selected.imageCollection">有效章節 {{ selected.statistics.validChapters??0 }} · 新增 {{ selected.statistics.newChapters??0 }} · 已保存 {{ selected.statistics.savedChapters??'未知' }}</p>
      <p v-if="!selected.imageCollection">封面載入 {{ selected.statistics.coverLoaded??0 }} 張 · {{ selected.statistics.coverUpdated?'已更新封面':'封面未變更' }}<template v-if="selected.statistics.metadataUpdated"> · 已更新作品資料</template></p>
      <p v-if="selected.statistics.nativeWebView">連結 {{ selected.statistics.scannedLinks||0 }} · 候選 {{ selected.statistics.candidateLinks||0 }} · 實際新增 {{ selected.statistics.added||0 }} · 重複 {{ selected.statistics.duplicateChapters||0 }}</p>
      <p v-if="selected.errors.length" class="muted">錯誤階段 {{ [...new Set(selected.errors.map(error=>syncStages[error.stage]))].join('、') }}</p>
      <p v-for="task in selected.tasks" :key="task.task">{{ taskNames[task.task] }} · {{ stageLabels[task.status] }}<template v-if="task.saved"> · 已保存</template></p>
      <details v-if="selected.webResults?.length||selected.coverResults?.length">
        <summary>逐筆搜尋診斷</summary>
        <ul><li v-for="(result,index) in [...(selected.webResults||[]),...(selected.coverResults||[])]" :key="index">
          {{ result.title||'無標題' }} · {{ result.reason }}
          <span>{{ result.url }}</span><span v-if="result.summary">{{ result.summary }}</span>
        </li></ul>
      </details>
      <details>
        <summary>版本、來源和 API 請求</summary>
        <dl>
          <dt>Git Commit</dt><dd>{{ selected.buildCommit||'未知' }}</dd>
          <dt>建置時間</dt><dd>{{ selected.builtAt }}</dd>
          <dt>Service Worker</dt><dd>{{ selected.environment.workerVersion||'未知' }}</dd>
          <dt>快取版本</dt><dd>{{ selected.environment.cacheVersions.join('、')||'未偵測到' }}</dd>
          <dt>等待啟用的更新</dt><dd>{{ selected.environment.waitingUpdate===null?'未知':selected.environment.waitingUpdate?'有':'無' }}</dd>
          <dt>瀏覽器／作業系統</dt><dd>{{ selected.environment.browser }} · {{ selected.environment.platform }}</dd>
          <dt>原始網址</dt><dd>{{ selected.source.originalUrl||'未提供' }}</dd>
          <dt>查詢網址</dt><dd>{{ selected.source.canonicalUrl||'未產生' }}</dd>
          <dt>相容模組</dt><dd>{{ selected.source.adapter||'未識別' }}</dd>
        </dl>
        <ul>
          <li v-for="request in selected.requests" :key="request.stage+request.startedAt">
            {{ request.engine }} · {{ date(request.startedAt) }} · {{ millis(request.ms) }}
            <span>{{ request.endpoint }}<template v-if="request.query"> · {{ request.query }}</template></span>
            <span>HTTP {{ request.http??'未知' }}<template v-if="request.gatewayHttp"> · 閘道 HTTP {{ request.gatewayHttp }}</template>
              · 回傳 {{ request.results??'未知' }}<template v-if="request.redirect"> · 重新導向 {{ redirects[request.redirect]||request.redirect }}</template></span>
            <span v-if="request.gatewayCount!==undefined">閘道轉換後 {{ request.gatewayCount??'未知' }} · 已解析 {{ request.parsedCount }} · 採用 {{ request.adoptedCount }}</span>
            <span v-if="request.code">{{ request.code }} · {{ request.message }}</span>
          </li>
        </ul>
      </details>
      <details>
        <summary>展開階段及錯誤</summary>
        <ol>
          <li v-for="stage in selected.stages" :key="stage.id">
            {{ syncStages[stage.id] }} · {{ stageLabels[stage.status] }}<template v-if="stage.ms!==undefined"> · {{ millis(stage.ms) }}</template>
            <span v-if="stage.startedAt">{{ date(stage.startedAt) }}<template v-if="stage.endedAt"> 至 {{ date(stage.endedAt) }}</template></span>
            <span v-if="stage.details?.reason">{{ stage.details.reason }}</span>
            <div v-for="error in selected.errors.filter(item=>item.stage===stage.id)" :key="error.code+error.message">
              <code>{{ error.code }}</code> {{ error.message }}
              <pre v-if="error.stack">{{ error.stack }}</pre>
            </div>
          </li>
        </ol>
      </details>
      <div class="row report-actions">
        <button class="btn small" @click="copy(selected)">複製完整診斷</button>
        <button class="btn small" @click="download(selected)">匯出本次 JSON</button>
        <button class="btn small" @click="share(selected)">分享診斷</button>
        <button v-if="!selected.imageCollection" class="btn small" :disabled="running||busy||!available" @click="emit('retry',selected.workId)">重新執行同步</button>
      </div>
      <label v-if="copyText">請選取並複製診斷文字
        <textarea ref="manualCopy" class="input" :value="copyText" readonly rows="5"></textarea>
      </label>
    </section>
  </Modal>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { imageSummary } from './page-diagnostics'
import { androidNative, nativePhotobook, saveFile, shareNativePhoto } from '../android/platform'
import Modal from '../components/Modal.vue'
import { appVersion } from '../version'
import { clearMangaDiagnostics } from './library'
import { clearUnsavedDiagnostics, diagnosticJson, diagnosticsChanged, readSyncReports, syncStages, type SyncReport } from './sync-diagnostics'

const props=defineProps<{open:boolean;workId?:string;initialId?:string;busy?:boolean;bookIds?:string[]}>()
const emit=defineEmits<{close:[];retry:[workId:string]}>()
const items=shallowRef<SyncReport[]>([])
const chosen=ref(props.initialId||''),filter=ref(''),info=ref(''),copyText=ref(''),confirmClear=ref(false)
const manualCopy=ref<HTMLTextAreaElement>()
const finalLabels={running:'執行中',success:'成功',partial:'部分成功',failed:'失敗',interrupted:'中斷',cancelled:'已取消'}
const taskNames={metadata:'作品資訊',cover:'漫畫封面',chapters:'章節目錄'}
const stageLabels={pending:'等待執行',running:'執行中',success:'成功',partial:'部分成功',failed:'失敗',not_run:'未執行',skipped:'略過',cancelled:'已取消'}
const redirects:Record<string,string>={unknown:'未知',none:'無',blocked:'原站要求重新導向',not_applicable:'不適用'}
const date=(when:number)=>new Date(when).toLocaleString()
const millis=(ms:number)=>ms>=1000?`${(ms/1000).toFixed(2)} 秒`:`${ms} 毫秒`
const running=computed(()=>items.value.some(entry=>entry.finalStatus==='running'))
const filtered=computed(()=>items.value.filter(entry=>!filter.value||entry.finalStatus===filter.value||
  filter.value==='failed'&&['interrupted','cancelled'].includes(entry.finalStatus)))
const selected=computed(()=>filtered.value.find(entry=>entry.sessionId===chosen.value)||filtered.value[0])
const available=computed(()=>!props.bookIds||!!selected.value&&props.bookIds.includes(selected.value.workId))

let revision=0
async function load(){
  const request=++revision
  if(!props.open)return
  const loaded=await readSyncReports(props.workId)
  if(request===revision)items.value=loaded
}
watch([()=>props.open,()=>props.workId,diagnosticsChanged],load,{immediate:true})
watch(()=>props.open,open=>{if(open){chosen.value=props.initialId||'';filter.value=info.value=copyText.value='';confirmClear.value=false}})
watch(chosen,()=>{copyText.value='';info.value=''})
async function erase(){
  try {
    await clearMangaDiagnostics(props.workId)
    clearUnsavedDiagnostics(props.workId)
    confirmClear.value=false;chosen.value='';copyText.value=''
    await load()
    info.value='已清除同步紀錄'
  } catch {info.value='無法清除同步紀錄'}
}
function apiCount(report:SyncReport){
  const calls=Number(report.statistics.apiCalls||0)
  const unknown=report.requests.some(request=>request.engine==='Brave'&&request.calls===null)
  return unknown?(calls?`至少 ${calls} 次`:'未知'):`${calls} 次`
}
function fileFor(report:SyncReport|SyncReport[]){
  const now=new Date()
  const stamp=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}-${now.toTimeString().slice(0,8).replace(/:/g,'')}`
  return new File([diagnosticJson(report)],`manga-sync-diagnostics-${stamp}.json`,{type:'application/json'})
}
async function download(report:SyncReport|SyncReport[]){
  const file=fileFor(report)
  try {await saveFile(file,file.name)}
  catch {info.value='無法匯出診斷檔案'}
}
async function copy(report:SyncReport){
  const serialized=diagnosticJson(report)
  try {
    await navigator.clipboard.writeText(serialized)
    info.value='已複製完整診斷'
  } catch {
    copyText.value=serialized
    await nextTick()
    manualCopy.value?.focus()
    manualCopy.value?.select()
  }
}
async function share(report:SyncReport){
  const file=fileFor(report)
  try {
    if(androidNative) {
      if(report.imageCollection){await shareNativePhoto(file);return}
      await nativePhotobook.shareText({text:await file.text(),title:'漫畫擷取診斷'})
      return
    }
    if(navigator.canShare?.({files:[file]})&&navigator.share) {
      await navigator.share({files:[file],title:'漫畫同步診斷'})
      return
    }
  } catch(error) {if(error instanceof DOMException&&error.name==='AbortError')return}
  download(report)
}
</script>

<style scoped>
.logs{display:grid;gap:5px;max-height:11rem;overflow:auto}
.log{font:inherit;text-align:left;color:var(--text);background:var(--bg2);border:1px solid var(--line);border-radius:8px;padding:8px;cursor:pointer}
.log.chosen{border-color:var(--gold)}.log small,.report li span{display:block;color:var(--muted)}
.report{overflow-wrap:anywhere}.report h4,.report p{margin:5px 0}.report details{margin:9px 0}.report summary{color:var(--gold);cursor:pointer}
.report ol,.report ul{padding-left:1.25rem}.report li{margin:6px 0}.report pre{white-space:pre-wrap;font-size:11px}
.report dl{display:grid;grid-template-columns:7rem 1fr;gap:4px}.report dd{margin:0;min-width:0}.report-actions{margin:12px 0}
</style>
