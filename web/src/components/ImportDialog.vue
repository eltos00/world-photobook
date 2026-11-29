<template>
  <Modal :open="!!url" title="匯入公開相簿" @close="$emit('close')">
    <div class="muted small" style="word-break:break-all">{{ url }}</div>
    <label class="field">人物名稱（選填）<input v-model="f.person_name" class="input" placeholder="公開藝名" /></label>
    <label class="field">國家／地區
      <select v-model="f.country" class="select"><option value="">自動判斷</option><option v-for="c in app.meta?.countries || []" :key="c.key" :value="c.key">{{ c.zh }}</option></select>
    </label>
    <div class="field">寫真類型（選填，未選則自動判斷）
      <div class="chips wrap"><button v-for="c in app.meta?.categories || []" :key="c.key" type="button" class="chip" :class="{ on: f.categories.includes(c.key) }" @click="toggle(c.key)">{{ c.zh }}</button></div>
    </div>
    <label class="field">免費狀態
      <select v-model="f.free_status" class="select"><option value="">自動偵測</option><option v-for="(v, k) in app.meta?.free_status || {}" :key="k" :value="k">{{ v }}</option></select>
    </label>
    <label class="check"><input v-model="f.adult_confirmed" type="checkbox" />我已由公開資料確認人物為成年人（泳裝、比基尼、內衣類必須確認才會公開顯示）</label>
    <p class="muted small">匯入只讀取頁面公開的標題、封面、日期與照片數量，相簿本體一律導向原站瀏覽。</p>
    <template #footer>
      <button class="btn" @click="$emit('close')">取消</button>
      <button class="btn primary" :disabled="busy" @click="go">{{ busy ? '讀取中…' : '匯入' }}</button>
    </template>
  </Modal>
</template>
<script setup lang="ts">
import { reactive, ref } from 'vue'
import Modal from './Modal.vue'
import { post } from '../api'
import { useApp } from '../stores/app'
const props = defineProps<{ url: string }>()
const emit = defineEmits<{ close: []; done: [any] }>()
const app = useApp()
const busy = ref(false)
const f = reactive({ person_name: '', country: '', categories: [] as string[], free_status: '', adult_confirmed: false })
function toggle(k: string) { const i = f.categories.indexOf(k); i >= 0 ? f.categories.splice(i, 1) : f.categories.push(k) }
async function go() {
  busy.value = true
  try {
    const r = await post('/import-url', { url: props.url, ...f })
    app.toast(r.result === 'added' ? '已匯入' : r.result === 'merged' ? '已合併至既有相簿' : '已更新')
    if (r.album?.review_status === 'pending_review') app.toast('此相簿列入待審核（年齡尚未確認）')
    emit('done', r)
  } catch (e: any) { app.toast(e.message, 'error') } finally { busy.value = false }
}
</script>
<style scoped>.small{font-size:12.5px}.wrap{flex-wrap:wrap}</style>
