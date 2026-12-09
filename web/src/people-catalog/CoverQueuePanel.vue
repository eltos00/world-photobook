<template>
  <div class="cover-queue">
    <Modal :open="open" title="批次更新人物封面" no-selection @close="$emit('close')">
      <template v-if="queue && (queue.state!=='done' || queue.tasks.some(task=>task.status==='pending_confirmation' || task.status==='failed'))">
        <p>{{ percent }}% · 已處理 {{ processed }}／{{ queue.tasks.length }} 名</p>
        <button class="btn small" @click="expanded=true;$emit('close')">查看目前任務</button>
      </template>
      <fieldset :disabled="coverBusy || queue?.state==='running' && !!queue.lease && queue.lease.until>Date.now()">
        <label class="field">更新範圍<select v-model="scope" class="select">
          <option value="filtered">目前篩選條件下的全部人物</option><option value="TW">全部台灣人物</option>
          <option value="JP">全部日本人物</option><option value="all">全部人物資料庫</option>
          <option value="manual">手動選擇人物</option>
        </select></label>
        <div v-if="scope==='manual'">
          <label class="field">選擇姓名<input v-model.trim="nameQuery" class="input" type="search" /></label>
          <div class="choices">
            <label v-for="person in matches" :key="person.id"><input v-model="selected" type="checkbox" :value="person.id" /> {{ person.name }} · {{ person.region }}</label>
          </div>
        </div>
        <label><input v-model="refreshAuto" type="checkbox" /> 重新更新既有自動封面</label>
        <label><input v-model="skipHidden" type="checkbox" /> 略過已隱藏人物</label>
        <label class="field">封面搜尋來源<select v-model="provider" class="select">
          <option value="union">既有圖片搜尋引擎</option><option value="commons">Wikimedia Commons（免登入）</option>
        </select></label>
        <label class="field">同時處理<select v-model.number="concurrency" class="select"><option :value="1">1 位</option><option :value="2">2 位</option></select></label>
        <button class="btn primary" :disabled="!selection.length || (provider!=='commons' && !authState.isOwner)" @click="start">開始更新 {{ selection.length }} 名人物封面</button>
      </fieldset>
      <p v-if="!authState.isOwner" class="muted">登入可使用已設定的圖片引擎。Wikimedia Commons 和上傳自訂封面可免登入使用。</p>
      <p v-if="notice" role="alert">{{ notice }}</p>
    </Modal>
    <details v-if="queue" :open="expanded" class="panel progress-panel" @toggle="expanded=($event.target as HTMLDetailsElement).open">
      <summary>封面更新 {{ percent }}% · {{ processed }}／{{ queue.tasks.length }} 名 · {{ stage }}</summary>
      <p>成功 {{ totals.completed }} · 略過 {{ totals.skipped }} · 待確認 {{ totals.pending_confirmation }} · 無結果 {{ totals.no_result }} · 失敗 {{ totals.failed }}</p>
      <progress :value="processed" :max="queue.tasks.length" aria-label="封面更新進度" />
      <p v-if="coverBusy && queue.state==='paused'" class="muted">等待已送出的搜尋保存結果…</p>
      <p v-if="queue.reason" role="status">{{ queue.reason }}</p>
      <p v-if="notice" role="alert">{{ notice }}</p>
      <div class="row">
        <button v-if="coverBusy && queue.state==='running'" class="btn small" @click="guard(()=>setCoverQueueState('paused'))">暫停</button>
        <button v-if="!coverBusy && waiting" class="btn small" :disabled="queue.provider!=='commons' && !authState.isOwner" @click="guard(runCoverQueue)">繼續</button>
        <button v-if="waiting && queue.state!=='stopped'" class="btn small" @click="guard(()=>setCoverQueueState('stopped'))">停止</button>
        <button v-if="!coverBusy && (totals.failed || totals.no_result)" class="btn small" @click="guard(retryCoverFailures)">重試失敗或找不到的人物</button>
      </div>
      <p v-for="task in working" :key="task.personId" class="row">{{ task.name }} · {{ labels[task.status] }}
        <button class="chip" @click="guard(()=>skipCoverTask(task.personId))">略過 {{ task.name }}</button>
      </p>
      <details v-if="finished.length">
        <summary>查看結果及失敗原因（{{ finished.length }}）</summary>
        <ul class="results">
          <li v-for="task in finished" :key="task.personId">
            <span>{{ task.name }} · {{ labels[task.status] }}<small v-if="task.reason"> · {{ task.reason }}</small></span>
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
import { computed, ref, watch } from 'vue'
import Modal from '../components/Modal.vue'
import { authState } from '../api'
import { normalizeName, personNames, type Person } from './import'
import type { CatalogCover, CoverStatus } from './cover-types'
import { catalogOwner } from './store'
import { acceptCoverCandidate, coverBusy, coverQueue, createCoverQueue, loadCoverQueue, retryCoverFailures, runCoverQueue, setCoverQueueState, skipCoverTask } from './cover-queue'

const props=defineProps<{open:boolean;people:Person[];filtered:Person[];initialIds?:string[];refreshSelected?:boolean}>()
const emit=defineEmits<{close:[]}>()
const queue=coverQueue
const scope=ref('filtered'),refreshAuto=ref(false),skipHidden=ref(true),concurrency=ref(2),expanded=ref(false)
const nameQuery=ref(''),notice=ref('')
const provider=ref<'union'|'commons'>('union')
const selected=ref<string[]>([])
const selectedSet=computed(()=>new Set(selected.value))
const matches=computed(()=>{
  const query=normalizeName(nameQuery.value)
  return props.people.filter(person=>!query || personNames(person).some(name=>normalizeName(name).includes(query)))
    .sort((a,b)=>Number(selectedSet.value.has(b.id))-Number(selectedSet.value.has(a.id))).slice(0,80)
})
const selection=computed(()=>scope.value==='filtered' ? props.filtered : props.people.filter(person=>
  scope.value==='all' || (scope.value==='manual' ? selectedSet.value.has(person.id) : person.region===scope.value)))
const labels:Record<CoverStatus,string>={pending:'等待',searching:'搜尋中',evaluating:'檢查來源與圖片',completed:'已更新',skipped:'已略過',no_result:'找不到合適照片',failed:'失敗',pending_confirmation:'待確認'}
const working=computed(()=>queue.value?.tasks.filter(task=>['searching','evaluating'].includes(task.status)) || [])
const finished=computed(()=>queue.value?.tasks.filter(task=>!['pending','searching','evaluating'].includes(task.status)) || [])
const totals=computed(()=>finished.value.reduce((counts,task)=>{counts[task.status]++;return counts},
  {pending:0,searching:0,evaluating:0,completed:0,skipped:0,no_result:0,failed:0,pending_confirmation:0}))
const processed=computed(()=>finished.value.length)
const waiting=computed(()=>Boolean(queue.value && processed.value<queue.value.tasks.length))
const percent=computed(()=>queue.value?.tasks.length ? Math.floor(processed.value/queue.value.tasks.length*100) : 0)
const stage=computed(()=>queue.value?.state==='running' ? coverBusy.value ? '進行中' : '可接續上次任務' :
  queue.value?.state==='done' ? '已處理' : queue.value?.state==='stopped' ? '已停止' : '已暫停')
watch(catalogOwner,()=>{void guard(loadCoverQueue)},{immediate:true})
watch(()=>props.open,open=>{
  if (!open) return
  scope.value=props.initialIds?.length ? 'manual' : 'filtered'
  selected.value=props.initialIds ? [...props.initialIds] : []
  nameQuery.value=''
  refreshAuto.value=!!props.refreshSelected
  provider.value=authState.isOwner ? 'union' : 'commons'
  void guard(loadCoverQueue)
})
async function guard(action:()=>Promise<unknown>){notice.value='';try{await action()}catch(error){notice.value=(error as Error).message}}
function start(){
  const people=selection.value
  if (waiting.value && !confirm('以這次選擇取代尚未完成的封面任務？')) return
  void guard(async()=>{
    await createCoverQueue(people,refreshAuto.value,skipHidden.value,concurrency.value,provider.value)
    expanded.value=true
    emit('close')
    await runCoverQueue()
  })
}
function accept(cover:CatalogCover){if(confirm('確認照片中的人物與來源，並設為手動鎖定封面？')) void guard(()=>acceptCoverCandidate(cover))}
</script>
<style scoped>
fieldset{border:0;padding:0;display:grid;gap:8px}.choices{display:grid;gap:4px;max-height:170px;overflow:auto}
.progress-panel{margin:8px 0;padding:12px}.progress-panel summary{cursor:pointer}.progress-panel progress{width:100%;accent-color:var(--gold)}
.results{max-height:420px;overflow:auto;padding-inline-start:18px}.results li{margin:6px 0}
.candidates{display:grid;grid-template-columns:repeat(auto-fit,minmax(112px,1fr));gap:8px}
.candidate{display:grid;gap:5px;align-content:start}.candidate img{width:100%;aspect-ratio:3/4;object-fit:cover;object-position:center 25%}
</style>
