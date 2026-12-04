<template>
  <div class="viewer">
    <div v-if="state === 'loading'" class="center muted">載入相簿照片中…</div>
    <div v-else-if="state === 'denied'" class="center">
      <div class="serif" style="font-size:20px">{{ message }}</div>
      <div class="row" style="justify-content:center;margin-top:16px">
        <a class="btn primary" :href="origUrl" target="_blank" rel="noopener noreferrer">前往原始網站</a>
        <button class="btn" @click="close">返回</button>
      </div>
    </div>
    <ImmersiveViewer v-else-if="photos.length" :photos="vp" same-album route-managed :start="idx" :title="albumTitle" @index="idx = $event" @close="close" />
    <div v-else class="center muted">此相簿目前沒有可站內瀏覽的照片。<a class="gold" :href="origUrl" target="_blank" rel="noopener noreferrer">前往原始網站</a></div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import ImmersiveViewer from '../components/ImmersiveViewer.vue'
import { get, post } from '../api'

const props = defineProps<{ id: string }>()
const route = useRoute()
const router = useRouter()
const photos = ref<any[]>([])
const albumTitle = ref('')
const vp = computed(() => photos.value.map((p: any) => ({ ...p, album_title:p.album_title || albumTitle.value, display: p.display !== false && p.display_allowed !== false })))
const state = ref<'loading' | 'ok' | 'denied'>('loading')
const message = ref('')
const origUrl = ref('')
const idx = ref(Math.max(0, parseInt(String(route.query.i || '0')) || 0))
async function load() {
  try {
    const r = await get(`/albums/${props.id}/photos`)
    if (!r.display_allowed) { state.value = 'denied'; message.value = r.message; origUrl.value = r.url; return }
    photos.value = r.photos
    const a = await get(`/albums/${props.id}`)
    origUrl.value = a.url
    albumTitle.value = a.title_zh || a.title || ''
    if (idx.value >= photos.value.length) idx.value = 0
    state.value = 'ok'
    saveHistory(idx.value, true)
  } catch (e: any) { state.value = 'denied'; message.value = e.message }
}

let saveT = 0
let historyWrite: Promise<unknown> = Promise.resolve()
function saveHistory(index: number, open = false) {
  const path = `/albums/${props.id}/history`
  historyWrite = historyWrite.then(() => post(path, { index, open })).catch(() => {})
}
watch(idx, i => {
  router.replace({ query: { ...route.query, i: String(i) } })
  clearTimeout(saveT)
  saveT = window.setTimeout(() => {
    saveT = 0
    saveHistory(i)
  }, 600)
})
async function close() {
  const albumPath = `/album/${props.id}`
  if (saveT) {
    clearTimeout(saveT)
    saveT = 0
    saveHistory(idx.value)
  }
  await historyWrite
  if (route.path !== `${albumPath}/view`) return
  const { back, wpAlbumViewerReturn } = router.options.history.state
  if (back === albumPath || (wpAlbumViewerReturn && typeof back === 'string')) router.back()
  else await router.replace(albumPath)
}
onMounted(load)
onBeforeUnmount(() => { clearTimeout(saveT) })
</script>

<style scoped>
.viewer { position: fixed; inset: 0; z-index: 60; background: #050506; color: #efe6d2; outline: none; overflow: hidden; touch-action: none; user-select: none; }
.center { position:absolute; inset:0; display:grid; place-content:center; text-align:center; padding:20px; gap:6px; }
</style>
