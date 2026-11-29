<template>
  <div class="page">
    <div class="eyebrow">PHOTO REVIEW</div>
    <h1 class="page-title">待確認人物身分的照片 <span class="muted">{{ items.length }}</span></h1>
    <p class="page-sub">系統不使用臉部辨識。來源署名或公開資料無法確認是誰的照片，會先放在這裡，不會混入人物寫真集。請依原始來源頁面的說明確認。</p>
    <div class="grid">
      <div v-for="q in items" :key="q.id" class="item panel">
        <a :href="q.photo.page_url || q.photo.image_url" target="_blank" rel="noopener noreferrer" class="img"><img :src="q.photo.thumb_url || q.photo.image_url" loading="lazy" referrerpolicy="no-referrer" alt="" /></a>
        <div class="small muted">{{ q.reason }}</div>
        <div class="small">{{ q.photo.title }}</div>
        <div class="small muted">攝影：{{ q.photo.photographer || '未知' }} · {{ q.photo.license_name }}</div>
        <div v-if="q.suggested" class="small">建議人物：<b class="gold">{{ q.suggested.name_zh || q.suggested.name_original }}</b></div>
        <div class="row">
          <button v-if="q.suggested" class="btn small primary" @click="act(q, 'confirm', q.suggested.id)">確認是此人物</button>
          <button class="btn small" @click="act(q, 'reject')">不是／無法確認</button>
          <button class="btn small danger" @click="act(q, 'hide')">隱藏</button>
        </div>
      </div>
    </div>
    <div v-if="!items.length && !loading" class="empty"><div class="serif">沒有待確認的照片</div></div>
  </div>
</template>
<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { get, post } from '../api'
import { useApp } from '../stores/app'
const app = useApp()
const items = ref<any[]>([]); const loading = ref(true)
async function load() { loading.value = true; try { items.value = (await get('/photo-review')).items } finally { loading.value = false } }
async function act(q: any, action: string, pid?: number) {
  await post(`/photo-review/${q.id}`, { action, person_id: pid ?? null })
  items.value = items.value.filter((x) => x.id !== q.id)
  app.toast('已處理')
}
onMounted(load)
</script>
<style scoped>
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 14px; }
.item { display: grid; gap: 6px; padding: 12px; }
.img { aspect-ratio: 4/5; border-radius: 10px; overflow: hidden; background: var(--bg3); }
.img img { width: 100%; height: 100%; object-fit: contain; }
.small { font-size: 12.5px; }
</style>
