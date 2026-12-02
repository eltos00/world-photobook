<template>
  <div class="page">
    <div class="eyebrow">VIRTUAL PHOTOBOOKS</div>
    <h1 class="page-title">系統虛擬寫真集</h1>
    <p class="page-sub">由系統依公開授權攝影作品自動整理，非官方出版品。人物沒有正式寫真集時，也能整理成可連續翻閱的寫真集。</p>
    <div class="row bar gallery-chrome">
      <button class="btn primary" @click="open = true"><Icon name="plus" :size="16" />建立寫真集</button>
      <router-link to="/photo-review" class="btn small">待確認照片</router-link>
    </div>
    <div class="grid" data-photo-wall>
      <PhotobookCard v-for="b in items" :key="b.id" :b="b" />
    </div>
    <div v-if="!items.length && !loading" class="empty"><div class="serif">尚無虛擬寫真集</div>當人物累積 10 張以上合格照片時，系統會自動建立動態寫真集；你也可以手動建立。</div>
    <PhotobookBuilder :open="open" @close="open = false" @built="(r) => { open = false; load(); if (r.ids?.[0]) $router.push(`/photobook/${r.ids[0]}`) }" />
  </div>
</template>
<script setup lang="ts">
import { onMounted, ref } from 'vue'
import Icon from '../components/Icon.vue'
import PhotobookBuilder from '../components/PhotobookBuilder.vue'
import PhotobookCard from '../components/PhotobookCard.vue'
import { get } from '../api'
defineOptions({ name: 'Photobooks' })
const items = ref<any[]>([]); const loading = ref(true); const open = ref(false)
async function load() { loading.value = true; try { items.value = (await get('/photobooks')).items } finally { loading.value = false } }
onMounted(load)
</script>
<style scoped>
.bar { margin-bottom: 20px; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 22px 18px; }
@media (max-width: 760px) { .grid { grid-template-columns: repeat(2, 1fr); gap: 16px 12px; } }
</style>
