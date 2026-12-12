<template>
  <div class="page">
    <h1 class="page-title">備份與移轉</h1>
    <section class="panel backup">
      <h2 class="serif">本機資料</h2>
      <p>在原本的瀏覽器匯出備份，再到 Android App 選取檔案。備份包含書架、照片、人物本機資料與搜尋紀錄。登入憑證、API 金鑰和模型快取各自管理。</p>
      <button class="btn primary" :disabled="busy" @click="backup">匯出備份 ZIP</button>
      <label>選取備份 ZIP <input type="file" accept=".zip,application/zip" :disabled="busy" @change="select"></label>
      <div v-if="preview">
        <p>版本 {{ preview.version }} · {{ preview.databases }} 個資料庫 · {{ preview.count }} 筆資料 · {{ preview.settings }} 項設定</p>
        <p class="muted">合併遇到相同記錄時會保留此裝置上的資料。</p>
        <button class="btn primary" :disabled="busy" @click="merge">確認合併還原</button>
      </div>
      <p v-if="status" role="status">{{ status }}</p>
      <button v-if="restored" class="btn small" @click="reload">重新載入已還原的資料</button>
    </section>
  </div>
</template>
<script setup lang="ts">
import {ref,shallowRef,onBeforeUnmount} from 'vue'
import { catalogOwner } from '../people-catalog/store'
import {exportLocalData,previewLocalBackup} from '../android/backup'

const preview=shallowRef<Awaited<ReturnType<typeof previewLocalBackup>>>()
const status=ref(''),busy=ref(false),restored=ref(false)
function reload(){location.reload()}
onBeforeUnmount(()=>{if(!busy.value)void preview.value?.cancel()})
async function backup(){
  busy.value=true;status.value='正在整理備份…'
  try {await exportLocalData(catalogOwner.value);status.value='已匯出備份'}catch(error){status.value=error instanceof Error?error.message:'備份匯出失敗'}
  finally{busy.value=false}
}
async function select(event:Event){
  const input=event.target as HTMLInputElement,file=input.files?.[0]
  input.value=''
  if(!file)return
  busy.value=true
  try {
    await preview.value?.cancel()
    preview.value=undefined
    preview.value=await previewLocalBackup(file);status.value=''
  }catch(error){status.value=error instanceof Error?error.message:'無法讀取備份'}
  finally{busy.value=false}
}
async function merge(){
  if(!preview.value)return
  busy.value=true;status.value='正在合併本機資料…'
  try {
    const result=await preview.value.merge()
    status.value=`已還原 ${result.added} 筆 · 保留 ${result.conflicts} 筆既有資料`;restored.value=true
  }catch(error){status.value=error instanceof Error?error.message:'備份還原失敗'}
  finally{preview.value=undefined;busy.value=false}
}
</script>
<style scoped>.backup{display:grid;gap:14px}.backup p{margin:0}</style>
