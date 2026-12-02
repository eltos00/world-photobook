<template>
  <div class="page">
    <div class="eyebrow">HISTORY</div>
    <h1 class="page-title">最近瀏覽</h1>
    <div class="row bar">
      <span class="muted">瀏覽紀錄只儲存在本機。</span><span class="spacer" />
      <button class="btn small" @click="app.setPrivate(!app.privateMode)">{{ app.privateMode ? '關閉私人瀏覽' : '開啟私人瀏覽' }}</button>
      <button class="btn small danger" @click="clear">清除瀏覽紀錄</button>
    </div>
    <AlbumGrid :items="items" :loading="loading" empty-title="尚無瀏覽紀錄" />
  </div>
</template>
<script setup lang="ts">
import { onMounted, ref } from 'vue'
defineOptions({ name: 'History' })
import AlbumGrid from '../components/AlbumGrid.vue'
import { del, get } from '../api'
import { useApp } from '../stores/app'
const app = useApp()
const items = ref<any[]>([]); const loading = ref(true)
async function load() { loading.value = true; try { items.value = (await get('/history', { limit: 200 })).items } finally { loading.value = false } }
async function clear() { if (confirm('確定清除所有瀏覽紀錄？')) { await del('/history'); items.value = []; app.toast('已清除') } }
onMounted(load)
</script>
<style scoped>.bar{margin-bottom:18px}</style>
