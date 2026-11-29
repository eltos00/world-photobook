<template>
  <div class="page">
    <div class="eyebrow">PEOPLE</div>
    <h1 class="page-title">女星與模特兒</h1>
    <div class="row bar">
      <input v-model="q" class="input" style="max-width:320px" placeholder="搜尋姓名、別名、羅馬拼音" @keyup.enter="load" />
      <select v-model="country" class="select" style="max-width:180px" @change="load"><option value="">全部國家</option><option v-for="c in app.meta?.countries || []" :key="c.key" :value="c.key">{{ c.zh }}</option></select>
      <label class="check"><input v-model="review" type="checkbox" @change="load" />只看需確認的同名人物</label>
    </div>
    <div class="grid">
      <router-link v-for="p in items" :key="p.id" :to="`/person/${p.id}`" class="pc">
        <div class="ph"><img v-if="p.latest_cover || p.cover_url" :src="p.latest_cover || p.cover_url" loading="lazy" referrerpolicy="no-referrer" alt="" /><span v-else class="serif">{{ (p.name_zh || p.name_en || '?').charAt(0) }}</span></div>
        <b>{{ p.name_zh || p.name_original }}</b>
        <span class="muted small">{{ app.countryName(p.nationality) }} · {{ p.album_count }} 套 <span v-if="p.following" class="gold">· 追蹤中</span></span>
      </router-link>
    </div>
    <div v-if="!items.length && !loading" class="empty"><div class="serif">尚無人物資料</div>人物會在收錄相簿時，依官方公開資料自動建立。</div>
  </div>
</template>
<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { get } from '../api'
import { useApp } from '../stores/app'
defineOptions({ name: 'People' })
const app = useApp()
const items = ref<any[]>([])
const q = ref(''); const country = ref(''); const review = ref(false); const loading = ref(false)
async function load() { loading.value = true; try { items.value = (await get('/people', { q: q.value, country: country.value, review: review.value })).items } finally { loading.value = false } }
onMounted(load)
</script>
<style scoped>
.bar { margin-bottom: 20px; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 18px; }
.pc { display: grid; gap: 4px; }
.ph { aspect-ratio: 3/4; border-radius: 14px; overflow: hidden; background: var(--bg3); display: grid; place-items: center; font-size: 42px; color: var(--gold); border: 1px solid var(--line); }
.ph img { width: 100%; height: 100%; object-fit: cover; transition: transform .6s; }
.pc:hover img { transform: scale(1.04); }
.small { font-size: 12px; }
@media (max-width: 760px) { .grid { grid-template-columns: repeat(2, 1fr); gap: 12px; } }
</style>
