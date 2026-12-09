<template>
  <div class="page">
    <router-link class="gold" to="/people">← 人物圖鑑</router-link>
    <h1 class="page-title">人物資料庫管理</h1>
    <HiddenPeople />
    <p v-if="seed" class="muted">內建資料版本 {{ seed.version }} · {{ people.length }} 名人物</p>
    <details v-if="seed?.conflicts.length"><summary>內建更新待確認（{{ seed.conflicts.length }}）</summary>
      <p v-for="id in seed.conflicts" :key="id">{{ id }} · 與本機人物姓名或來源不一致</p>
    </details>
    <section class="panel">
      <h2 class="serif">匯入或還原</h2>
      <label class="field">匯入 TXT 或 JSON<input type="file" accept=".txt,.json" multiple @change="selectFiles" /></label>
      <label class="field">版本識別（留白時使用檔案雜湊）<input v-model.trim="version" class="input" /></label>
      <button class="btn" :disabled="!files.length || busy" @click="inspect">預覽差異</button>
      <div v-for="item in changes" :key="item.plan.region" class="summary">
        <b>{{ item.plan.name }}</b>
        <p>{{ item.plan.rows }} 筆 · 新增 {{ item.additions.length }} · 更新 {{ item.updates.length }} · 待確認 {{ item.issues.length }} · 重複書目 {{ item.plan.duplicateWorks }}</p>
        <details v-if="item.issues.length"><summary>待確認清單</summary>
          <p v-for="(issue,i) in item.issues" :key="i">{{ issue.row ? '第 '+issue.row+' 列 · ' : '' }}{{ issue.externalId }} · {{ issue.name }} · {{ issue.reasons.join('、') }}</p>
        </details>
      </div>
      <p v-if="backup">備份包含 {{ backup.stores.persons.length }} 名人物、{{ backup.stores.person_photos.length }} 筆照片關聯。會保留本機已存在的紀錄。</p>
      <button v-if="changes.length || backup" class="btn primary" :disabled="busy" @click="apply">{{ backup ? '還原缺少的資料' : '匯入這個版本' }}</button>
      <p role="status">{{ status }}</p>
    </section>
    <section class="panel">
      <h2 class="serif">備份與匯出</h2>
      <div class="row">
        <button class="btn" @click="download(false)">匯出人物資料庫與關聯</button>
        <button class="btn" @click="download(true)">匯出人物與照片關聯清單</button>
      </div>
    </section>
    <section class="panel">
      <h2 class="serif">重複人物與合併</h2>
      <div class="row">
        <select class="select" aria-label="保留人物" v-model="keep"><option value="">保留人物</option><option v-for="p in people" :key="p.id" :value="p.id">{{ p.name }} · {{ p.region }} · {{ p.birth }}</option></select>
        <select class="select" aria-label="併入人物" v-model="old"><option value="">併入人物</option><option v-for="p in people" :key="p.id" :value="p.id">{{ p.name }} · {{ p.region }} · {{ p.birth }}</option></select>
        <button class="btn" :disabled="!keep || !old || keep===old || busy" @click="merge">合併選定人物</button>
      </div>
    </section>
    <section class="panel">
      <h2 class="serif">待確認照片</h2>
      <div v-for="item in pending" :key="item.id" class="pending">
        <a :href="item.photo.page_url" target="_blank" rel="noopener noreferrer" class="gold">{{ item.photo.title || '原始照片來源' }} ↗</a>
        <p>{{ item.reason }}</p>
        <div class="row">
          <button v-for="id in item.personIds.filter(id=>people.some(person=>person.id===id))" :key="id" class="btn small" :disabled="busy" @click="resolve(item,id)">{{ people.find(p=>p.id===id)?.name }} · 確認加入</button>
          <select class="select" aria-label="為待確認照片指定其他人物" v-model="pickedPeople[item.id]">
            <option :value="undefined">指定其他人物</option>
            <option v-for="person in people" :key="person.id" :value="person.id">{{ person.name }} · {{ person.region }}</option>
          </select>
          <button class="btn small" :disabled="!pickedPeople[item.id] || busy" @click="resolve(item,pickedPeople[item.id]!)">確認指定人物</button>
          <button class="btn small" :disabled="busy" @click="remove(item.id)">略過</button>
        </div>
      </div>
      <p v-if="!pending.length" class="muted">目前沒有待確認照片。</p>
    </section>
    <section class="panel">
      <h2 class="serif">匯入歷史</h2>
      <details v-for="batch in batches" :key="batch.id">
        <summary>{{ batch.imported.slice(0,10) }} · {{ batch.name }} · 待確認 {{ batch.issues.length }}</summary>
        <p>版本 {{ batch.version }} · 新增 {{ batch.added }} · 更新 {{ batch.updated }}</p>
        <p v-for="(issue,i) in batch.issues" :key="i">{{ issue.externalId }} · {{ issue.name }} · {{ issue.reasons.join('、') }}</p>
      </details>
    </section>
  </div>
</template>
<script setup lang="ts">
import HiddenPeople from './HiddenPeople.vue'
import { onMounted, reactive, ref, shallowRef } from 'vue'
import { parseCatalog, type ImportPlan, type Person } from './import'
import { catalogInitialization, commitImport, exportCatalog, linkPhotos, list, listPeople, mergePeople, preview, removePending, restoreCatalog, validateBackup, type Batch, type Pending } from './store'
const files=shallowRef<File[]>([])
const version=ref('')
const changes=shallowRef<Awaited<ReturnType<typeof preview>>>([])
const plans=shallowRef<ImportPlan[]>([])
const backup=shallowRef<ReturnType<typeof validateBackup>>()
const status=ref('')
const busy=ref(false)
const people=shallowRef<Person[]>([])
const seed=shallowRef<Awaited<ReturnType<typeof catalogInitialization>>>()
const pending=shallowRef<Pending[]>([])
const pickedPeople=reactive<Record<string,string|undefined>>({})
const batches=shallowRef<Batch[]>([])
const keep=ref('')
const old=ref('')
async function run(action:()=>Promise<void>) {
  busy.value=true
  try {await action()} catch(error) {status.value=(error as Error).message} finally {busy.value=false}
}
async function load() {
  const [persons,queued,imports,initialized]=await Promise.all([listPeople(),list<Pending>('pending_matches'),list<Batch>('import_batches'),catalogInitialization()])
  seed.value=initialized
  people.value=persons.filter(p=>!p.mergedInto).sort((a,b)=>a.name.localeCompare(b.name,'zh-Hant'))
  pending.value=queued
  batches.value=imports.sort((a,b)=>b.imported.localeCompare(a.imported))
}
onMounted(()=>run(load))
function selectFiles(event:Event) {
  files.value=[...(event.target as HTMLInputElement).files || []]
  changes.value=[]; plans.value=[]; backup.value=undefined; status.value=''
}
async function inspect() {
  await run(async()=>{
    changes.value=[]; plans.value=[]; backup.value=undefined; status.value=''
    if (files.value.length===1 && /\.json$/i.test(files.value[0].name)) {
      backup.value=validateBackup(JSON.parse(await files.value[0].text()))
      return
    }
    const input=await Promise.all(files.value.map(async file=>{
      const bytes=await file.arrayBuffer()
      const hash=await crypto.subtle.digest('SHA-256',bytes)
      const signature=[...new Uint8Array(hash).slice(0,8)].map(n=>n.toString(16).padStart(2,'0')).join('')
      return parseCatalog(new TextDecoder('utf-8',{fatal:true}).decode(bytes),file.name,version.value || signature)
    }))
    if (new Set(input.map(plan=>plan.region)).size!==input.length) throw new Error('每個地區請選擇一份目前版本')
    plans.value=input
    changes.value=await preview(input)
  })
}
async function apply() {
  await run(async()=>{
    if (backup.value) {
      const collisions=await restoreCatalog(backup.value)
      status.value='備份已還原。外部 ID 衝突 '+collisions+' 筆已略過。'
    } else {
      const results=await commitImport(plans.value)
      status.value=results.map(item=>item.plan.region+' 新增 '+item.additions.length+' · 更新 '+item.updates.length+' · 待確認 '+item.issues.length).join('；')
    }
    changes.value=[]; plans.value=[]; backup.value=undefined
    await load()
  })
}
async function download(links:boolean) {
  await run(async()=>{
    const all=await exportCatalog()
    const url=URL.createObjectURL(new Blob([JSON.stringify(links ? {photos:all.stores.photos,person_photos:all.stores.person_photos} : all,null,2)],{type:'application/json'}))
    const link=document.createElement('a'); link.href=url; link.download=links ? '人物照片關聯.json' : '人物資料庫備份.json'; link.click()
    setTimeout(()=>URL.revokeObjectURL(url),1000)
  })
}
async function merge() {
  if (!confirm('確認把選定的兩筆人物合併？')) return
  await run(async()=>{await mergePeople(keep.value,old.value); keep.value=''; old.value=''; await load(); status.value='合併完成。'})
}
async function resolve(item:Pending,id:string) {
  await run(async()=>{await linkPhotos(id,[item.photo]); await removePending(item.id); await load()})
}
async function remove(id:string) {await run(async()=>{await removePending(id); await load()})}
</script>
<style scoped>
.panel {margin:16px 0;padding:16px}
.summary,.pending {margin:12px 0;padding:10px 0;border-top:1px solid var(--line)}
</style>
