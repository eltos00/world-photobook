<template>
  <Modal :open="open" title="從網址加入漫畫" @close="!busy && emit('close')">
    <form class="work-import" @submit.prevent="inspect()">
      <label>漫畫作品網址<input v-model.trim="url" class="input" type="url" maxlength="2048" :disabled="busy" @input="resetPreview"></label>
      <button class="btn" :disabled="!url||busy">{{ androidNative?'開啟原站並匯入':'取得作品預覽' }}</button>
    </form>
    <p v-if="status" role="status">{{ status }}</p>
    <template v-if="result?.url">
      <section v-if="result.entry" class="preview" aria-label="作品預覽">
        <img v-if="result.entry.coverUrl&&!coverFailed" :src="result.entry.coverUrl" alt="作品封面" referrerpolicy="no-referrer" @error="coverFailed=true">
        <div>
          <strong>{{ result.entry.title }}</strong>
          <p v-if="result.entry.author">{{ result.entry.author }}</p>
          <p v-if="result.entry.genres?.length" class="gold">{{ result.entry.genres.join(' · ') }}</p>
          <p v-if="result.entry.publication||result.entry.latestTitle">{{ [result.entry.publication,result.entry.latestTitle].filter(Boolean).join(' · ') }}</p>
          <p v-if="result.entry.sourceUpdated" class="muted">{{ result.entry.sourceUpdated }}</p>
          <p class="muted">已取得 {{ result.entry.chapters.length }} 章</p>
          <p v-if="result.entry.coverUnavailable" class="muted">來源封面尚未確認展示授權，可自訂封面。</p>
          <p v-if="result.entry.coverCredit&&result.entry.coverUrl&&!coverFailed" class="muted"><small>{{ result.entry.coverCredit }} · <a :href="result.entry.coverLicense" target="_blank" rel="noopener noreferrer">封面授權 ↗</a></small></p>
          <p v-if="coverFailed" class="muted">來源封面無法載入，可自訂封面。</p>
          <p v-if="result.entry.description" class="synopsis">{{ result.entry.description }}</p>
        </div>
      </section>
      <template v-else>
        <small class="muted">可先儲存原站書籤，再從作品頁同步資料或手動加入章節。</small>
        <details>
          <summary>從已儲存的 HTML 補充（選用）</summary>
          <label class="fallback">選取已儲存的網頁（HTML）
            <input type="file" accept=".html,.htm,text/html" :disabled="busy" @change="savedPage">
          </label>
        </details>
      </template>
      <a :href="result.originalUrl" target="_blank" rel="noopener noreferrer" class="gold">開啟原站 ↗</a>
      <label>{{ result.entry?'自訂書架名稱':'作品名稱（選填）' }}<input v-model.trim="title" maxlength="150" class="input" :placeholder="result.entry?.title||siteName" :disabled="busy"></label>
      <button class="btn primary" :disabled="busy" @click="save">{{ result.entry?'加入書架':'儲存原站書籤' }}</button>
    </template>
  </Modal>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { androidNative, readableHttps } from '../android/platform'
import Modal from '../components/Modal.vue'
import { MangaSourceService } from './sources'

const props=defineProps<{open:boolean; initialUrl:string}>()
const emit=defineEmits<{close:[]; saved:[id:string,collect?:boolean]}>()
const url=ref(''),title=ref(''),status=ref(''),busy=ref(false),coverFailed=ref(false)
const result=shallowRef<Awaited<ReturnType<typeof MangaSourceService.preview>>>()
const siteName=computed(()=>result.value?.url?new URL(result.value.url).hostname:'')
function resetPreview(){result.value=undefined;status.value='';title.value='';coverFailed.value=false}
watch(()=>props.open,open=>{if(open){url.value=props.initialUrl;resetPreview()}})
async function inspect(file?:File) {
  busy.value=true;status.value='正在取得作品資料…'
  try {
    if(androidNative&&!file){
      const address=readableHttps(url.value)
      if(!address){status.value='請輸入公開 HTTPS 作品網址。';return}
      emit('saved',await MangaSourceService.saveWork(address,new URL(address).hostname),true)
      return
    }
    const next=await MangaSourceService.preview(url.value,file)
    result.value=next
    status.value=next.note||''
    coverFailed.value=false
  } catch {status.value='無法建立作品或讀取來源。'}
  finally {busy.value=false}
}
function savedPage(event:Event) {
  const input=event.target as HTMLInputElement
  const file=input.files?.[0]
  input.value=''
  if(file) void inspect(file)
}
async function save() {
  const preview=result.value
  if(!preview?.url)return
  busy.value=true
  try {emit('saved',await MangaSourceService.saveWork(preview.originalUrl,title.value||preview.entry?.title||siteName.value,preview.entry))}
  catch {status.value='無法將漫畫儲存到書架。'}
  finally {busy.value=false}
}
</script>

<style scoped>
.work-import,.fallback{display:grid;gap:8px}.preview{display:flex;align-items:flex-start;gap:14px}.preview img{width:96px;aspect-ratio:2/3;object-fit:contain;background:var(--bg2);border-radius:8px}.preview div{min-width:0;overflow-wrap:anywhere}.preview p{margin:5px 0}.synopsis{white-space:pre-wrap;max-height:9em;overflow:auto}
</style>
