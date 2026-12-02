<template>
  <div class="page sralbum">
    <div class="eyebrow">AI SUPER RESOLUTION</div>
    <h1 class="page-title">AI 超高清相簿</h1>
    <p class="muted small">所有用「AI 超高清」修復過的照片都會自動收錄在這裡，只存在這支手機的瀏覽器中，不會上傳。之後在任何搜尋結果打開同一張照片，都會直接顯示超高清版本，不用重新修復。</p>
    <div class="row bar">
      <span class="small">共 <b class="gold">{{ items.length }}</b> 張 · 已使用約 {{ usage.used }} MB<template v-if="usage.quota"> / 可用 {{ Math.round(usage.quota / 1024) }} GB</template></span>
      <span class="spacer" />
      <button v-if="items.length" class="btn small" @click="open(0)">全螢幕瀏覽</button>
      <button v-if="items.length" class="btn small danger" @click="clearAll">全部刪除</button>
    </div>
    <div v-if="loading" class="muted">讀取中…</div>
    <div v-else-if="!items.length" class="panel muted">還沒有超高清照片。打開任一張照片，點一下畫面，再按右上角「AI 超高清」。</div>
    <div class="grid" data-photo-wall>
      <div v-for="(it, i) in items" :key="it.key" class="cell">
        <button class="tile" @click="open(i)"><img :src="urls[i]" loading="lazy" decoding="async" :alt="it.title" /></button>
        <div class="meta">
          <span class="tiny muted">{{ it.w }}×{{ it.h }}</span>
          <a v-if="it.page_url" class="tiny gold" :href="it.page_url" target="_blank" rel="noopener noreferrer">原始來源</a>
          <button class="tiny link" @click="remove(it)">刪除</button>
        </div>
      </div>
    </div>
    <ImmersiveViewer v-if="viewerOpen" :photos="photos" :start="start" title="AI 超高清相簿" @close="viewerOpen = false" />
  </div>
</template>

<script setup lang="ts">
import { requestPhotoFullscreen } from '../photo-browsing/fullscreen'
import { computed, onActivated, onBeforeUnmount, onMounted, ref } from 'vue'
import ImmersiveViewer from '../components/ImmersiveViewer.vue'
import { clearSr, deleteSr, listSr, usageMB, type SrItem } from '../srstore'
import { useApp } from '../stores/app'

const app = useApp()
const items = ref<SrItem[]>([])
const urls = ref<string[]>([])
const loading = ref(true)
const usage = ref({ used: 0, quota: 0 })
const viewerOpen = ref(false)
const start = ref(0)
// 檢視器用原始照片資料打開，會自動找到並顯示保存的超高清版本
const photos = computed(() => items.value.map((it) => ({ image_url: it.image_url || it.thumb_url, thumb_url: it.thumb_url, page_url: it.page_url, title: it.title, width: null, height: null, display: false })))

function revoke() { for (const u of urls.value) URL.revokeObjectURL(u); urls.value = [] }
async function load() {
  loading.value = true
  revoke()
  items.value = await listSr()
  urls.value = items.value.map((it) => URL.createObjectURL(it.blob))
  usage.value = await usageMB()
  loading.value = false
}
function open(i: number) { requestPhotoFullscreen(); start.value = i; viewerOpen.value = true }
async function remove(it: SrItem) { if (!confirm('刪除這張超高清照片？')) return; await deleteSr(it.key); await load() }
async function clearAll() { if (!confirm(`刪除全部 ${items.value.length} 張超高清照片？`)) return; await clearSr(); await load(); app.toast('已全部刪除') }
onMounted(load)
onActivated(load)
onBeforeUnmount(revoke)
</script>

<style scoped>
.small { font-size: 13px; } .tiny { font-size: 11px; }
.bar { gap: 8px; align-items: center; flex-wrap: wrap; margin: 12px 0; }
.spacer { flex: 1; }
.grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
@media (min-width: 760px) { .grid { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
.cell { display: grid; gap: 4px; }
.tile { padding: 0; border: 0; background: #1a1a1d; border-radius: 10px; overflow: hidden; aspect-ratio: 3 / 4; cursor: zoom-in; }
.tile img { width: 100%; height: 100%; object-fit: cover; display: block; }
.meta { display: flex; gap: 8px; align-items: center; justify-content: space-between; }
.link { background: none; border: 0; color: #e5a59b; padding: 0; }
</style>
