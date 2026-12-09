<template>
  <div class="cover-queue">
    <Modal :open="open" title="批次更新人物封面" no-selection @close="$emit('close')">
      <template v-if="queue">
        <p>處理進度 {{ percent }}% · 成功更新 {{ totals.completed }}／{{ queue.tasks.length }} 名（{{ successPercent }}%）</p>
        <button class="btn small" @click="showProgress">查看目前任務</button>
      </template>
      <fieldset :disabled="coverBusy || queue?.state==='running' && !!queue.lease && queue.lease.until>Date.now()">
        <label class="field">更新範圍<select v-model="scope" class="select">
          <option v-if="initialIds?.length" value="selected">已選取的 {{ initialIds.length }} 名人物</option>
          <option value="filtered">目前篩選條件下的全部人物</option><option value="TW">全部台灣人物</option>
          <option value="JP">全部日本人物</option><option value="all">全部人物資料庫</option>
        </select></label>
        <label class="field">更新速度<select v-model.number="concurrency" class="select">
          <option :value="5">標準 · 最多 5 位</option><option :value="10">高速 · 最多 10 位</option><option :value="20">極速 · 最多 20 位</option>
        </select></label>
        <label><input v-model="missingOnly" type="checkbox" /> 只更新缺少封面的人物</label>
        <details>
          <summary>進階設定</summary>
          <label><input v-model="skipHidden" type="checkbox" /> 略過已隱藏人物</label>
          <label class="field">封面搜尋來源<select v-model="provider" class="select">
            <option v-if="authState.isOwner" value="union">Brave 圖片優先，公開人物頁備援</option>
            <option value="commons">Wikipedia／Wikimedia Commons（免登入）</option>
          </select></label>
        </details>
        <button class="btn primary" :disabled="!selection.length || (provider!=='commons' && !authState.isOwner)" @click="start">開始更新 {{ selection.length }} 名人物封面</button>
      </fieldset>
      <p v-if="!authState.isOwner" class="muted">登入後可使用已設定的 Brave 圖片搜尋。Wikimedia Commons 和上傳自訂封面可免登入使用。</p>
      <p v-if="notice" role="alert">{{ notice }}</p>
    </Modal>
    <details v-if="queue" ref="progressPanel" :open="expanded" class="panel progress-panel" @toggle="expanded=($event.target as HTMLDetailsElement).open">
      <summary>處理進度 {{ percent }}% · 成功更新 {{ totals.completed }}／{{ queue.tasks.length }} · {{ stage }}</summary>
      <p v-if="!waiting && !totals.completed" role="status">本批沒有成功更新的封面，請查看下方原因。</p>
      <p>成功率 {{ successPercent }}% · 等待 {{ totals.pending }} · 搜尋 {{ totals.searching }} · 驗證 {{ totals.evaluating }} · 寫入 {{ totals.writing }}</p>
      <p>已有／鎖定 {{ failureCount('existing')+failureCount('locked') }} · 已隱藏 {{ failureCount('hidden') }} · 其他略過 {{ totals.skipped-failureCount('existing')-failureCount('locked')-failureCount('hidden') }}</p>
      <p>無合適照片 {{ totals.no_result }} · 待確認 {{ totals.pending_confirmation }} · 搜尋失敗或逾時 {{ failureCount('search')+failureCount('timeout') }} · 圖片失敗 {{ failureCount('image') }} · 寫入失敗 {{ failureCount('storage') }}</p>
      <progress :value="processed" :max="queue.tasks.length" aria-label="封面更新進度" />
      <p v-if="coverBusy && queue.state==='paused'" class="muted">等待已送出的搜尋保存結果…</p>
      <p v-if="queue.reason" role="status">{{ queue.reason }}</p>
      <p v-if="notice" role="alert">{{ notice }}</p>
      <div class="row">
        <button class="btn small" @click="exportDiagnostics">匯出診斷 JSON</button>
        <button v-if="coverBusy && queue.state==='running'" class="btn small" @click="guard(()=>setCoverQueueState('paused'))">暫停</button>
        <button v-if="!coverBusy && waiting" class="btn small" :disabled="queue.provider!=='commons' && !authState.isOwner" @click="guard(runCoverQueue)">繼續</button>
        <button v-if="waiting && queue.state!=='stopped'" class="btn small" @click="guard(()=>setCoverQueueState('stopped'))">停止</button>
        <button v-if="!coverBusy && (totals.failed || totals.no_result)" class="btn small" @click="guard(async()=>{await retryCoverFailures();await runCoverQueue()})">重試失敗或找不到的人物</button>
      </div>
      <p v-for="task in working" :key="task.personId" class="row">{{ task.name }} · {{ labels[task.status] }}
        <button v-if="task.status!=='writing'" class="chip" @click="guard(()=>skipCoverTask(task.personId))">略過 {{ task.name }}</button>
      </p>
      <details v-if="finished.length">
        <summary>查看結果及失敗原因（{{ finished.length }}）</summary>
        <ul class="results">
          <li v-for="task in finished" :key="task.personId">
            <span>{{ task.name }} · {{ labels[task.status] }}<small v-if="task.reason"> · {{ task.reason }}</small></span>
            <small v-if="task.diagnostics?.length" class="muted"> · {{ task.diagnostics.map(step=>step.provider+' '+step.status+' '+step.ms+'ms').join('｜') }}</small>
            <div v-if="task.status==='pending_confirmation'" class="candidates">
              <div v-for="cover in task.candidates" :key="cover.coverPhotoId" class="candidate">
                <img :src="cover.coverThumbnail" loading="lazy" :alt="cover.coverSourceTitle" referrerpolicy="no-referrer" />
                <a :href="cover.coverSourceUrl" target="_blank" rel="noopener noreferrer" class="gold">{{ cover.coverSourceTitle || '查看來源' }} ↗</a>
                <button class="btn small" @click="accept(cover)">確認並鎖定封面</button>
              </div>
            </div>
          </li>
        </ul>
      </details>
    </details>
  </div>
</template>
<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import Modal from '../components/Modal.vue'
import { authState } from '../api'
import type { Person } from './import'
import { isActiveCover, type CatalogCover, type CoverFailure, type CoverStatus } from './cover-types'
import { catalogOwner } from './store'
import { acceptCoverCandidate, coverBusy, coverQueue, createCoverQueue, loadCoverQueue, retryCoverFailures, runCoverQueue, setCoverQueueState, skipCoverTask } from './cover-queue'

const props=defineProps<{open:boolean;people:Person[];filtered:Person[];initialIds?:string[];refreshSelected?:boolean}>()
const emit=defineEmits<{close:[];started:[]}>()
const queue=coverQueue
const scope=ref('filtered'),missingOnly=ref(true),skipHidden=ref(true),concurrency=ref(10),expanded=ref(false)
const notice=ref('')
const progressPanel=ref<HTMLDetailsElement>()
const provider=ref<'union'|'commons'>('union')
const selectedSet=computed(()=>new Set(props.initialIds))
const selection=computed(()=>scope.value==='filtered' ? props.filtered : props.people.filter(person=>
  scope.value==='all' || (scope.value==='selected' ? selectedSet.value.has(person.id) : person.region===scope.value)))
const labels:Record<CoverStatus,string>={pending:'等待',searching:'搜尋中',evaluating:'驗證圖片',writing:'寫入封面',completed:'已更新',skipped:'已略過',no_result:'找不到合適照片',failed:'失敗',pending_confirmation:'待確認'}
const working=computed(()=>queue.value?.tasks.filter(task=>isActiveCover(task.status)) || [])
const finished=computed(()=>queue.value?.tasks.filter(task=>task.status!=='pending' && !isActiveCover(task.status)) || [])
const totals=computed(()=>(queue.value?.tasks || []).reduce((counts,task)=>{counts[task.status]++;return counts},
  {pending:0,searching:0,evaluating:0,writing:0,completed:0,skipped:0,no_result:0,failed:0,pending_confirmation:0}))
const failures=computed(()=>finished.value.reduce((counts,task)=>{
  if (task.failure) counts.set(task.failure,(counts.get(task.failure) || 0)+1)
  return counts
},new Map<CoverFailure,number>()))
const failureCount=(reason:CoverFailure)=>failures.value.get(reason) || 0
const successPercent=computed(()=>queue.value?.tasks.length ? Math.round(totals.value.completed/queue.value.tasks.length*100) : 0)
const processed=computed(()=>finished.value.length)
const waiting=computed(()=>Boolean(queue.value && processed.value<queue.value.tasks.length))
const percent=computed(()=>queue.value?.tasks.length ? Math.floor(processed.value/queue.value.tasks.length*100) : 0)
const stage=computed(()=>queue.value?.state==='running' ? coverBusy.value ? '進行中' : '可接續上次任務' :
  queue.value?.state==='done' ? '已處理' : queue.value?.state==='stopped' ? '已停止' : '已暫停')
watch(catalogOwner,()=>{void guard(loadCoverQueue)},{immediate:true})
watch(()=>props.open,open=>{
  if (!open) return
  scope.value=props.initialIds?.length ? 'selected' : 'filtered'
  missingOnly.value=!props.refreshSelected
  provider.value=authState.isOwner ? 'union' : 'commons'
  void guard(loadCoverQueue)
})
async function guard(action:()=>Promise<unknown>){notice.value='';try{await action()}catch(error){notice.value=(error as Error).message}}
function start(){
  const people=selection.value
  if (waiting.value && !confirm('以這次選擇取代尚未完成的封面任務？')) return
  void guard(async()=>{
    await createCoverQueue(people,!missingOnly.value,skipHidden.value,concurrency.value,provider.value)
    emit('started')
    await showProgress()
    await runCoverQueue()
  })
}
async function showProgress(){
  expanded.value=true
  emit('close')
  await nextTick()
  progressPanel.value?.scrollIntoView({block:'center',behavior:'smooth'})
}
function exportDiagnostics(){
  if (!queue.value) return
  const tasks=queue.value.tasks.map(({personId,name,status,attempts,failure,diagnostics,source,decoded,stored,card})=>{
    let sourcePage:string|undefined
    if (source) try {const url=new URL(source);sourcePage=url.origin+url.pathname} catch { /* 省略無效網址 */ }
    return {personId,name,status,attempts,failure,diagnostics,source:sourcePage,decoded,stored,card}
  })
  const url=URL.createObjectURL(new Blob([JSON.stringify({state:queue.value.state,tasks},null,2)],{type:'application/json'}))
  const link=document.createElement('a')
  link.href=url
  link.download='world-photobook-cover-diagnostics.json'
  link.click()
  window.setTimeout(()=>URL.revokeObjectURL(url),1000)
}
function accept(cover:CatalogCover){if(confirm('確認照片中的人物與來源，並設為手動鎖定封面？')) void guard(()=>acceptCoverCandidate(cover))}
</script>
<style scoped>
fieldset{border:0;padding:0;display:grid;gap:10px}fieldset details{display:grid;gap:8px}fieldset details summary{cursor:pointer}
.progress-panel{margin:8px 0;padding:12px}.progress-panel summary{cursor:pointer}.progress-panel progress{width:100%;accent-color:var(--gold)}
.results{max-height:420px;overflow:auto;padding-inline-start:18px}.results li{margin:6px 0}
.candidates{display:grid;grid-template-columns:repeat(auto-fit,minmax(112px,1fr));gap:8px}
.candidate{display:grid;gap:5px;align-content:start}.candidate img{width:100%;aspect-ratio:3/4;object-fit:cover;object-position:center 25%}
</style>
