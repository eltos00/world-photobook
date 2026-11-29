<template>
  <div class="page">
    <div class="eyebrow">REVIEW</div>
    <h1 class="page-title">待審核寫真 <span class="muted">{{ total }}</span></h1>
    <p class="page-sub">泳裝、比基尼、內衣等敏感服裝類別，若人物年齡無法由官方或公開資料確認，會先放在這裡，不會出現在一般列表與搜尋結果。請確認人物已成年後再公開，無法確認者請隱藏。</p>
    <div class="list">
      <div v-for="a in items" :key="a.id" class="item panel">
        <router-link :to="`/album/${a.id}`" class="thumb"><Cover :album="a" ratio="3 / 4" :width="240" /></router-link>
        <div class="body">
          <router-link :to="`/album/${a.id}`" class="t">{{ a.title }}</router-link>
          <div class="muted small">{{ a.person_name || '人物未知' }} · {{ a.source_name }} · {{ a.categories.map(app.catName).join('、') }}</div>
          <div class="row">
            <button class="btn small primary" @click="act(a, 'visible')">確認成年並公開</button>
            <button class="btn small" @click="act(a, 'hidden')">隱藏</button>
          </div>
        </div>
      </div>
    </div>
    <div v-if="!items.length && !loading" class="empty"><div class="serif">沒有待審核的寫真</div></div>
  </div>
</template>
<script setup lang="ts">
import { onMounted, ref } from 'vue'
import Cover from '../components/Cover.vue'
import { get, patch } from '../api'
import { useApp } from '../stores/app'
const app = useApp()
const items = ref<any[]>([]); const total = ref(0); const loading = ref(true)
async function load() { loading.value = true; try { const r = await get('/review'); items.value = r.items; total.value = r.total } finally { loading.value = false } }
async function act(a: any, rv: string) {
  try { await patch(`/albums/${a.id}`, { review_status: rv, confirm_adult: rv === 'visible' }); items.value = items.value.filter(x => x.id !== a.id); total.value--; app.toast(rv === 'visible' ? '已公開' : '已隱藏') }
  catch (e: any) { app.toast(e.message, 'error') }
}
onMounted(load)
</script>
<style scoped>
.list { display: grid; gap: 12px; }
.item { display: grid; grid-template-columns: 90px 1fr; gap: 16px; padding: 12px; }
.thumb { border-radius: 10px; overflow: hidden; }
.body { display: grid; gap: 6px; align-content: center; }
.t { font-weight: 500; }
.small { font-size: 12.5px; }
</style>
