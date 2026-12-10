<template>
  <section class="panel collection" data-photo-controls>
    <header class="row collection-head">
      <h2 class="serif">蒐集照片</h2>
      <button class="btn small" :disabled="active" @click="$emit('close')">收合</button>
    </header>
    <p class="gold">{{ restored?.snapshot?.name || person.name }}<span v-if="person.original && person.original!==person.name"> · {{ person.original }}</span></p>
    <fieldset :disabled="active || current?.status==='paused'">
      <div class="row">
        <label class="field">搜尋模式<select class="select" v-model="mode">
          <option value="batch">分批搜尋</option><option value="quick">聯合搜尋</option><option value="custom">自訂搜尋</option><option value="work">寫真作品搜尋</option>
        </select></label>
        <label v-if="mode==='work'" class="field">寫真作品<select class="select" v-model="work">
          <option value="">選擇作品</option><option v-for="book in person.works" :value="book.id" :key="book.id">{{ book.title }}</option>
        </select></label>
      </div>
      <div v-if="mode!=='custom'" class="chips" aria-label="搜尋提示詞">
        <button v-for="preset in sortedPresets" :key="preset.id" type="button" class="chip" :class="{on:selected.includes(preset.id)}"
          :aria-pressed="selected.includes(preset.id)" @click="togglePreset(preset.id)">{{ preset.zh }}</button>
      </div>
      <label class="field">{{ mode==='custom' ? '完整搜尋文字' : '自訂提示詞' }}<input class="input" v-model="custom" maxlength="200" placeholder="輸入搜尋文字"/></label>
      <p v-if="appliedTemplate" class="muted">搜尋模板 · {{ appliedTemplate.name }}</p>
      <button v-if="exactJobs" class="btn small" @click="regenerate">依目前選項重新組詞</button>
      <details>
        <summary>別名與搜尋引擎</summary>
        <p v-if="aliasChoices.length" class="muted">勾選你已確認可用來搜尋的姓名</p>
        <div class="row">
          <label v-for="alias in aliasChoices" :key="alias"><input type="checkbox" v-model="aliases" :value="alias"/> {{ alias }}</label>
        </div>
        <div v-if="mode==='batch'" class="row">
          <label v-for="engine in engines" :key="engine.key"><input type="checkbox" v-model="providers" :value="engine.key"/> {{ engine.label }}</label>
        </div>
        <select v-else class="select" v-model="engine" aria-label="搜尋引擎">
          <option v-for="item in engines" :key="item.key" :value="item.key">{{ item.label }}</option>
        </select>
      </details>
      <details>
        <summary>我的提示詞</summary>
        <div class="row">
          <label class="field">提示詞<input class="input" v-model.trim="shortcutZh" maxlength="45" /></label>
          <label class="field">日文提示詞<input class="input" v-model.trim="shortcutJa" maxlength="45" /></label>
        </div>
        <button class="btn small" :disabled="!shortcutZh" @click="saveShortcut">{{ shortcutEdit ? '儲存提示詞' : '新增提示詞' }}</button>
        <div v-for="(item,i) in shortcuts" :key="item.id" class="row template-row">
          <button class="chip" :aria-pressed="selected.includes(item.id)" @click="togglePreset(item.id)">{{ item.favorite ? '★ ' : '' }}{{ item.zh }}</button>
          <button class="chip" @click="shortcutEdit=item.id;shortcutZh=item.zh;shortcutJa=item.ja">編輯</button>
          <button class="chip" @click="item.favorite=!item.favorite">{{ item.favorite ? '取消收藏' : '收藏' }}</button>
          <button class="chip" :disabled="i===0" @click="moveShortcut(i,-1)" :aria-label="'上移 '+item.zh">↑</button>
          <button class="chip" :disabled="i===shortcuts.length-1" @click="moveShortcut(i,1)" :aria-label="'下移 '+item.zh">↓</button>
          <button class="chip" @click="deleteShortcut(item.id)">刪除</button>
        </div>
      </details>
      <details>
        <summary>我的常用搜尋模板</summary>
        <label class="field">模板名稱<input class="input" v-model.trim="templateName" maxlength="45"/></label>
        <button class="btn small" :disabled="!templateName" @click="saveTemplate()">{{ editing ? '儲存修改' : '新增目前設定為模板' }}</button>
        <button v-if="editing" class="btn small" @click="editing='';templateName=''">取消編輯</button>
        <div v-for="(item,i) in templates" :key="item.id" class="row template-row">
          <button class="chip" @click="useTemplate(item)">{{ item.favorite ? '★ ' : '' }}{{ item.name }}</button>
          <button class="chip" @click="useTemplate(item);editing=item.id;templateName=item.name">編輯</button>
          <button class="chip" @click="setTemplate(i,{favorite:!item.favorite})">{{ item.favorite ? '取消收藏' : '收藏模板' }}</button>
          <button class="chip" :disabled="i===0" @click="moveTemplate(i,-1)" :aria-label="'上移 '+item.name">↑</button>
          <button class="chip" :disabled="i===templates.length-1" @click="moveTemplate(i,1)" :aria-label="'下移 '+item.name">↓</button>
          <button class="chip" @click="removeTemplate(item.id)">刪除</button>
        </div>
      </details>
      <details open>
        <summary>搜尋詞預覽（{{ previewJobs.length }} 批）</summary>
        <label v-for="(job,i) in previewJobs.slice(0,maxJobs)" :key="i" class="field query-row">
          {{ engines.find(item=>item.key===job.provider)?.label }} · {{ job.lang==='ja' ? '日文' : '繁體中文' }}
          <input class="input" :aria-label="'第 '+(i+1)+' 批搜尋詞'" :value="active ? job.q : queryEdits[i] ?? job.q" maxlength="200" @input="setQuery(i,$event)"/>
        </label>
        <p v-if="jobs.length>maxJobs" class="muted">每次最多 {{ maxJobs }} 批，請減少提示詞或搜尋引擎。</p>
      </details>
    </fieldset>
    <div class="row collection-controls">
      <button class="btn primary" :disabled="!canRun || active || current?.status==='paused' || !jobs.length || jobs.length>maxJobs || !allowedAge" @click="start">{{ restored ? '重新蒐集' : '開始蒐集' }}</button>
      <button v-if="active" class="btn small" :disabled="pausing" @click="pausing=true">{{ pausing ? '本批完成後暫停' : '暫停' }}</button>
      <button v-if="!active && current?.status==='paused'" class="btn small" :disabled="!canRun" @click="execute(current)">繼續蒐集</button>
      <button v-if="active || current?.status==='paused'" class="btn small" @click="stop">停止</button>
      <router-link v-if="!authState.isOwner" class="btn small" :to="{path:'/',query:{login:'1'}}">登入使用搜尋服務</router-link>
    </div>
    <p v-if="!online" class="muted">離線時仍可編輯提示詞及瀏覽紀錄。</p>
    <p v-if="!allowedAge" class="muted">請先確認人物的成人出生日期。</p>
    <p v-if="current" role="status" class="muted">{{ statusLabels[current.status] }} · {{ current.next }}／{{ current.jobs.length }} 批 · {{ current.apiCalls }} 次 API · {{ collectionStats(current).images }} 張有效圖片</p>
    <p v-if="notice" class="muted" role="alert">{{ notice }}</p>
  </section>
</template>
<script setup lang="ts">
import { braveImageBatch } from '../photo-browsing/image-search-service'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { authState, freeCall } from '../api'
import { ageFromBirth } from '../image-analysis/profile-fields'
import { buildJobs, collectionStats, engines, indexedMatch, loadPresets, maxJobs, resultLink, type BatchDiagnostic, type CollectionJob, type CollectionMode, type CollectionRun, type Preset } from './collection'
import { catalogOwner, eligiblePhoto, listPeople, saveCollection, savePending } from './store'
import { personNames, type Person } from './import'

const props=defineProps<{person:Person;online:boolean;selectedWork?:string;resume?:CollectionRun;restored?:CollectionRun}>()
const emit=defineEmits<{close:[]; started:[]; saved:[run:CollectionRun]}>()
const mode=ref<CollectionMode>(props.selectedWork ? 'work' : 'batch')
const work=ref(props.selectedWork || '')
const scopedKey=(key:string)=>'wp-collection-'+catalogOwner.value+'-'+key
function stored<T>(key:string,fallback:T):T {
  try {return JSON.parse(localStorage.getItem(scopedKey(key)) || 'null') ?? fallback} catch {return fallback}
}
const selected=ref<string[]>(stored('recent',[]))
const aliases=ref<string[]>(props.person.locked ? [...props.person.aliases] : [])
const custom=ref('')
const providers=ref<string[]>(['union'])
const engine=ref('union')
const presets=shallowRef<Preset[]>([])
const queryEdits=ref<Record<number,string>>({})
const active=ref(false),pausing=ref(false),notice=ref('')
const current=shallowRef<CollectionRun|undefined>(props.resume ? {...props.resume,status:'paused'} : undefined)
const statusLabels={running:'正在蒐集',paused:'已暫停',stopped:'已停止',done:'已完成',error:'本批發生錯誤'}
const canRun=computed(()=>authState.isOwner && props.online)
const allowedAge=computed(()=>(ageFromBirth(props.person.birth || '') || 0)>=18)
const aliasChoices=computed(()=>[...new Set(personNames(props.person))].filter(name=>name!==((props.person.region==='JP' && props.person.original) || props.person.name)))
type Shortcut=Preset & {favorite:boolean}
const shortcuts=ref<Shortcut[]>(stored('shortcuts',[]))
const shortcutEdit=ref(''),shortcutZh=ref(''),shortcutJa=ref('')
watch(shortcuts,list=>localStorage.setItem(scopedKey('shortcuts'),JSON.stringify(list)),{deep:true})
function saveShortcut(){
  const old=shortcuts.value.find(item=>item.id===shortcutEdit.value)
  const item:Shortcut={id:old?.id || crypto.randomUUID(),zh:shortcutZh.value,ja:shortcutJa.value || shortcutZh.value,favorite:old?.favorite || false}
  shortcuts.value=old ? shortcuts.value.map(value=>value.id===item.id ? item : value) : [...shortcuts.value,item]
  shortcutEdit.value='';shortcutZh.value='';shortcutJa.value=''
}
function moveShortcut(index:number,delta:number){const [item]=shortcuts.value.splice(index,1);shortcuts.value.splice(index+delta,0,item)}
function deleteShortcut(id:string){
  shortcuts.value=shortcuts.value.filter(item=>item.id!==id)
  selected.value=selected.value.filter(item=>item!==id)
}
const restoredPresets=shallowRef<Preset[]>([])
const exactJobs=shallowRef<CollectionJob[]>()
const appliedTemplate=shallowRef<{id:string;name:string}>()
const allPresets=computed(()=>[...new Map([...presets.value,...shortcuts.value,...restoredPresets.value].map(item=>[item.id,item])).values()])
const sortedPresets=computed(()=>[...allPresets.value].sort((a,b)=>
  Number(shortcuts.value.some(item=>item.id===b.id && item.favorite))-Number(shortcuts.value.some(item=>item.id===a.id && item.favorite))))
const derivedJobs=computed(()=>mode.value==='work' && !work.value ? [] : buildJobs(props.person,mode.value,
  allPresets.value.filter(p=>selected.value.includes(p.id)),custom.value,mode.value==='batch' ? providers.value : [engine.value],
  props.person.works.find(book=>book.id===work.value)?.title,aliases.value))
const jobs=computed(()=>exactJobs.value || derivedJobs.value)
const previewJobs=computed(()=>active.value || current.value?.status==='paused' ? current.value?.jobs || jobs.value : jobs.value)
function regenerate(){exactJobs.value=undefined;queryEdits.value={}}
watch(jobs,()=>{queryEdits.value={}}, {flush:'sync'})
watch([mode,work,selected,custom,providers,engine,aliases],regenerate,{deep:true,flush:'sync'})
function restore(run:CollectionRun,resume=false) {
  const snapshot=run.snapshot
  mode.value=run.mode
  work.value=snapshot?.workId || run.workId || ''
  restoredPresets.value=snapshot?.presets || []
  selected.value=restoredPresets.value.map(item=>item.id)
  custom.value=snapshot?.custom || ''
  aliases.value=snapshot?.aliases || []
  providers.value=snapshot?.providers || [...new Set(run.jobs.map(job=>job.provider))]
  engine.value=snapshot?.engine || run.jobs[0]?.provider || 'union'
  appliedTemplate.value=snapshot?.template
  exactJobs.value=run.jobs.map(job=>({...job}))
  current.value=resume ? {...run,status:'paused'} : undefined
}
watch(()=>props.selectedWork,id=>{if(id){work.value=id;mode.value='work'}})
watch(()=>[props.restored,props.resume] as const,([saved,unfinished])=>{
  if (active.value) return
  if (unfinished || saved) restore((unfinished || saved)!,!!unfinished)
},{immediate:true})
const templateName=ref(''),editing=ref('')
type Template={id:string;name:string;mode:CollectionMode;presets:string[];custom:string;providers:string[];engine:string;favorite:boolean}
const templates=ref<Template[]>(stored('templates',[]))
watch(templates,list=>localStorage.setItem(scopedKey('templates'),JSON.stringify(list)),{deep:true})
function togglePreset(id:string){selected.value=selected.value.includes(id) ? selected.value.filter(value=>value!==id) : [...selected.value,id]}
function setQuery(i:number,event:Event){queryEdits.value[i]=(event.target as HTMLInputElement).value}
function useTemplate(template:Template) {
  mode.value=template.mode;selected.value=[...template.presets];custom.value=template.custom
  providers.value=[...template.providers];engine.value=template.engine
  appliedTemplate.value={id:template.id,name:template.name}
}
function saveTemplate(){
  const old=templates.value.find(item=>item.id===editing.value)
  const item:Template={id:old?.id || crypto.randomUUID(),name:templateName.value,mode:mode.value,
    presets:[...selected.value],custom:custom.value,providers:[...providers.value],engine:engine.value,favorite:old?.favorite || false}
  templates.value=old ? templates.value.map(value=>value.id===old.id ? item : value) : [...templates.value,item]
  templateName.value='';editing.value=''
}
function setTemplate(index:number,patch:Partial<Template>){templates.value[index]={...templates.value[index],...patch}}
function moveTemplate(index:number,delta:number){const [item]=templates.value.splice(index,1);templates.value.splice(index+delta,0,item)}
function removeTemplate(id:string){templates.value=templates.value.filter(item=>item.id!==id)}
onMounted(async()=>{try {presets.value=await loadPresets()} catch(e){notice.value=(e as Error).message}})
let generation=0
let flight:Promise<void>|undefined
onBeforeUnmount(()=>{generation++})
async function persist(run:CollectionRun){
  run.updated=new Date().toISOString()
  const snapshot=JSON.parse(JSON.stringify(run)) as CollectionRun
  await saveCollection({...snapshot,hits:snapshot.hits.map(hit=>hit.temporary ? {...hit,image:undefined} : hit)})
  current.value=snapshot
  emit('saved',snapshot)
}
const noticeSafe=(text:string)=>text.replace(/(?:https?:\/\/|Bearer\s+)\S+/gi,'[已隱藏]').slice(0,250)
function start() {
  if (!allowedAge.value) return
  const planned=jobs.value.map((job,i)=>({...job,q:queryEdits.value[i] ?? job.q}))
  if (!planned.length || planned.length>maxJobs || planned.some(job=>!job.q.trim() || job.q.length>200)) {notice.value='每批搜尋詞需為 1 至 200 字。';return}
  localStorage.setItem(scopedKey('recent'),JSON.stringify(selected.value))
  const time=new Date().toISOString()
  emit('started')
  const snapshot={name:props.person.name,aliases:[...aliases.value],presets:allPresets.value.filter(item=>selected.value.includes(item.id)),
    custom:custom.value,template:appliedTemplate.value,mode:mode.value,providers:[...providers.value],engine:engine.value,workId:work.value || undefined}
  void execute({snapshot,id:crypto.randomUUID(),personId:props.person.id,created:time,updated:time,mode:mode.value,workId:mode.value==='work' ? work.value : undefined,
    jobs:planned,next:0,apiCalls:0,hits:[],diagnostics:[],status:'running'})
}
async function stop() {
  generation++
  pausing.value=false
  const record=current.value
  if (record) await persist({...record,status:'stopped'}).catch(error=>{notice.value=(error as Error).message})
  await flight
}
async function execute(initial:CollectionRun) {
  if (active.value || !canRun.value || !allowedAge.value || initial.personId!==props.person.id || initial.next>=initial.jobs.length || initial.jobs.length>maxJobs) return
  const token=++generation
  const account=catalogOwner.value
  const run:CollectionRun & {diagnostics:BatchDiagnostic[]}={...initial,hits:initial.hits.map(hit=>({...hit,queries:[...(hit.queries || [])]})),diagnostics:[...(initial.diagnostics || [])],status:'running' as CollectionRun['status'],error:undefined as string|undefined}
  const authorized=()=>token===generation && account===catalogOwner.value
  active.value=true;pausing.value=false;notice.value=''
  flight=(async()=>{
    try {
      await persist(run)
      const people=await listPeople()
      const found=new Map(run.hits.map(hit=>[hit.image?.assetId || hit.id,hit]))
      while (authorized() && canRun.value && run.next<run.jobs.length && !pausing.value) {
        const job=run.jobs[run.next]
        const diag:BatchDiagnostic={index:run.next,status:'ok',raw:0,images:0,links:0,duplicates:0,restricted:0,engines:[]}
        run.diagnostics=run.diagnostics.filter(item=>item.index!==run.next)
        run.diagnostics.push(diag)
        const payload={q:job.q,region:props.person.region.toLowerCase(),lang:job.lang}
        const brave=job.provider==='google_images' ? undefined : await braveImageBatch({...payload,count:50})
        if (!authorized()) return
        const needsGoogle=job.provider==='google_images' || job.provider==='union' && !brave?.items.length
          && brave?.switched?.every((entry:{reason:string})=>!['quota','daily_cap','monthly_cap','total_cap'].includes(entry.reason))
        const google=needsGoogle ? await freeCall('union',{...payload,mode:'union',theme:'custom',target:36,brave_calls:0,
          exclude_seen:false,engines:['google_images']}) : undefined
        const response={items:[...(brave?.items || []),...(google?.items || [])],
          totals:{api_calls:Number(brave?.totals.api_calls || 0)+Number(google?.totals?.api_calls || 0)},
          per_engine:{...(google?.per_engine || {}),...(brave?.per_engine || {})}}
        if (!authorized()) return
        run.apiCalls+=Number(response?.totals?.api_calls || 0)
        const items=Array.isArray(response?.items) ? response.items : []
        diag.raw=items.length
        diag.engines=Object.entries(response?.per_engine || {}).map(([engine,value])=>{
          const stat=value as {status?:string;raw?:number}
          return {engine,status:stat.status || 'ok',raw:Number(stat.raw || 0)}
        })
        const reports=Object.values(response?.per_engine || {}) as {status?:string;note?:string}[]
        if (!items.length && reports.length && reports.every(item=>['failed','unavailable','disabled','not_configured','daily_cap','quota','not_used'].includes(item.status || ''))) {
          throw new Error(reports.map(item=>item.note).filter(Boolean).join('、') || '搜尋引擎暫無法使用')
        }
        for (const raw of items) {
          if (!authorized()) return
          if (!raw || typeof raw!=='object') {diag.restricted++;continue}
          // 正式相簿資格只控制使用者可否加入相簿，搜尋縮圖由共用解析器獨立決定。
          const photo=raw.temp_display ? undefined : eligiblePhoto(raw)
          const hit=resultLink(raw,photo,run,job)
          if (!hit) {diag.restricted++;continue}
          if (hit.image) diag.images++
          else diag.links++
          const key=hit.image?.assetId || hit.id
          const prior=found.get(key)
          if (prior) {
            if (hit.image) diag.duplicates++
            const queries=[...new Set([...(prior.queries || []),job.q])]
            const sources=[...new Map([...(prior.sources || []),...(hit.sources || [])].map(source=>[JSON.stringify(source),source])).values()]
            if (!prior.photo && photo) Object.assign(prior,hit,{id:prior.id})
            Object.assign(prior,{queries,sources})
            continue
          }
          found.set(key,hit)
          run.hits.push(hit)
          if (hit.image && indexedMatch(raw,props.person,people)) {
            hit.matchStatus='matched';hit.matchedPersonId=run.personId
          } else if (photo) {
            await savePending(photo,[run.personId],'指定人物搜尋結果，照片主角待確認')
          }
        }
        if (!authorized()) return
        run.next++
        await persist(run)
      }
      if (!authorized()) return
      run.status=run.next===run.jobs.length ? 'done' : 'paused'
      await persist(run)
    } catch (error) {
      if (!authorized()) return
      run.status='error'
      run.error=(error as Error).message
      const failed=run.diagnostics.find(item=>item.index===run.next)
      if (failed) {failed.status='error';failed.reason=noticeSafe(run.error)}
      notice.value=run.error
      await persist(run).catch(()=>{})
    } finally {
      active.value=false
      pausing.value=false
    }
  })()
  await flight
}
</script>
<style scoped>
.collection {padding:14px;margin:12px 0}.collection-head {justify-content:space-between}.collection-head h2{margin:0}
fieldset{border:0;padding:0;min-width:0}.collection details{padding:7px 0}.collection summary{cursor:pointer;color:var(--gold)}
.collection-controls,.template-row{gap:5px;margin:8px 0}.query-row{margin-top:7px}.collection .chips{flex-wrap:wrap}
</style>
