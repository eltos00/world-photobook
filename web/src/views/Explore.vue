<template>
  <div class="page">
    <div class="eyebrow">DISCOVER</div>
    <h1 class="page-title">隨機探索</h1>
    <div class="modes chips">
      <button v-for="m in modes" :key="m.key" class="chip" :class="{ on: mode === m.key }" @click="setMode(m.key)">{{ m.label }}</button>
    </div>
    <div v-if="mode === 'country'" class="chips sub">
      <button v-for="c in [...(app.meta?.groups || []), ...(app.meta?.countries || [])]" :key="c.key" class="chip" :class="{ on: country === c.key }" @click="country = c.key; load()">{{ c.zh }}</button>
    </div>
    <div v-if="mode === 'category'" class="chips sub">
      <button v-for="c in app.meta?.categories || []" :key="c.key" class="chip" :class="{ on: category === c.key }" @click="category = c.key; load()">{{ c.zh }}</button>
    </div>
    <div class="row bar">
      <span class="muted">{{ desc }}</span>
      <span class="spacer" />
      <button class="btn" @click="load"><Icon name="shuffle" :size="16" />換一批</button>
    </div>
    <AlbumGrid :items="items" :loading="loading" :done="true" :empty-title="mode === 'followed' ? '尚未追蹤或收藏任何女星' : '沒有符合條件的寫真'" />
  </div>
</template>
<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import AlbumGrid from '../components/AlbumGrid.vue'
import Icon from '../components/Icon.vue'
import { get } from '../api'
import { useApp } from '../stores/app'
defineOptions({ name: 'Explore' })
const app = useApp()
const route = useRoute()
const modes = [
  { key: 'recommend', label: '為你推薦' }, { key: 'global', label: '全球隨機' }, { key: 'country', label: '指定國家' },
  { key: 'category', label: '指定類型' }, { key: 'unviewed', label: '尚未瀏覽' }, { key: 'followed', label: '收藏女星的其他寫真' },
  { key: 'recent', label: '近期新增' },
]
const mode = ref(String(route.query.mode || 'recommend'))
const country = ref('jp')
const category = ref('bikini')
const items = ref<any[]>([])
const loading = ref(false)
const desc = computed(() => ({ recommend: '依本機收藏、追蹤與瀏覽紀錄計算，不使用外部 AI。', global: '從全部收錄寫真中隨機挑選。',
  unviewed: '只顯示從未開啟過的寫真。', followed: '已追蹤或收藏人物的寫真。', recent: '最近 14 天新增的寫真。' } as any)[mode.value] || '')
function setMode(m: string) { mode.value = m; load() }
async function load() {
  loading.value = true
  try {
    const r = mode.value === 'recommend' ? await get('/recommend', { limit: 36 })
      : await get('/explore/random', { mode: mode.value, country: country.value, category: category.value, limit: 36 })
    items.value = r.items
  } finally { loading.value = false }
}
watch(() => route.query.mode, v => { if (v && route.name === 'explore') { mode.value = String(v); load() } })
onMounted(load)
</script>
<style scoped>.sub{margin-top:10px}.bar{margin:16px 0}</style>
