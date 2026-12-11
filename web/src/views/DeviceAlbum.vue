<template>
  <div class="page">
    <router-link :to="authState.isOwner ? '/browse' : '/device-albums'" class="gold">← 相簿</router-link>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="loading" role="status">正在讀取相簿…</p>
    <template v-else-if="album">
      <div class="header">
        <img v-if="cover" :src="cover" :alt="`${album.title} 封面`" />
        <div>
          <h1 class="page-title">{{ album.title }}</h1>
          <p class="muted">{{ album.count }} 張 · 本機相簿</p>
          <div class="row">
            <label class="btn small cover-button">上傳自訂封面<input type="file" :accept="acceptedPhotoFiles" aria-label="上傳自訂封面" :disabled="busy" @change="pickCover" /></label>
            <button class="btn small" :disabled="busy" @click="choosing=!choosing">{{ choosing ? '取消選擇' : '從相簿選封面' }}</button>
            <button class="btn small danger" :disabled="busy" @click="remove">刪除相簿</button>
          </div>
          <p v-if="notice" role="status">{{ notice }}</p>
        </div>
      </div>
      <details v-if="documents.length" class="documents">
        <summary>PDF 原檔（{{ documents.length }}）</summary>
        <a v-for="{name, url} in documents" :key="url" class="gold" :href="url" :download="name">下載 {{ name }}</a>
      </details>
      <div class="grid" data-photo-wall>
        <button v-for="(photo,i) in photos" :key="photo.index" type="button"
                :aria-label="(choosing ? '設為封面 ' : '瀏覽 ') + photo.name" :disabled="busy" @click="select(i)">
          <img :src="thumbs[i]" :alt="photo.name" loading="lazy" decoding="async" />
        </button>
      </div>
      <ImmersiveViewer v-if="viewing" :photos="viewing.images" :start="viewing.start" :title="album.title" local-only @close="closeViewer" />
    </template>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { authState } from '../api'
import { catalogOwner } from '../people-catalog/store'
import ImmersiveViewer from '../components/ImmersiveViewer.vue'
import { acceptedPhotoFiles, changeDeviceCover, loadDeviceAlbum, removeDeviceAlbum, type DeviceAlbum, type DevicePhoto } from '../photo-browsing/device-albums'
const props = defineProps<{ id: string }>()
const router = useRouter()
const album = shallowRef<DeviceAlbum>()
const photos = shallowRef<DevicePhoto[]>([])
const thumbs = shallowRef<string[]>([])
const documents = shallowRef<{ name: string; url: string }[]>([])
const cover = ref(''), error = ref(''), notice = ref('')
const loading = ref(true), busy = ref(false), choosing = ref(false)
const viewing = shallowRef<{ images: { original_url: string; thumb_url: string; title: string; width: number; height: number; display: boolean }[]; start: number }>()

function closeViewer() {
  const old = viewing.value
  viewing.value = undefined
  old?.images.forEach(image => URL.revokeObjectURL(image.original_url))
}
function updateCover(blob: Blob) {
  if (cover.value) URL.revokeObjectURL(cover.value)
  cover.value = URL.createObjectURL(blob)
}
function clear() {
  closeViewer()
  thumbs.value.forEach(url => URL.revokeObjectURL(url))
  thumbs.value = []
  photos.value = []
  documents.value.forEach(document => URL.revokeObjectURL(document.url))
  documents.value = []
  if (cover.value) URL.revokeObjectURL(cover.value)
  cover.value = ''
  album.value = undefined
  choosing.value = false
}
watch([catalogOwner, () => props.id], async ([owner,id], _, cleanup) => {
  let current = true
  cleanup(() => { current = false })
  clear()
  loading.value = true
  error.value = notice.value = ''
  try {
    const data = await loadDeviceAlbum(owner,id)
    if (!current) return
    if (!data) { error.value = '找不到此裝置上的相簿。'; return }
    album.value = data.album
    photos.value = data.photos
    thumbs.value = data.photos.map(photo => URL.createObjectURL(photo.thumbnail))
    documents.value = data.documents.map(({ file }) => ({ name: file.name, url: URL.createObjectURL(file) }))
    updateCover(data.album.cover)
  } catch { if (current) error.value = '無法讀取本機相簿。' }
  finally { if (current) loading.value = false }
}, { immediate: true })
onBeforeUnmount(clear)

async function saveCover(image: Blob | File) {
  if (!album.value || busy.value) return
  const current = album.value
  busy.value = true
  notice.value = ''
  try {
    const saved = await changeDeviceCover(current,image)
    if (album.value !== current) return
    updateCover(saved)
    choosing.value = false
    notice.value = '已更新封面'
  } catch { notice.value = '無法將這張照片設為封面。' }
  finally { busy.value = false }
}
function pickCover(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file) void saveCover(file)
}
function select(index: number) {
  if (choosing.value) { void saveCover(photos.value[index].thumbnail); return }
  viewing.value = { start:index, images: photos.value.map((photo,i) => ({
    original_url: URL.createObjectURL(photo.original), thumb_url: thumbs.value[i], title: photo.name,
    width: photo.width, height: photo.height, display: true,
  })) }
}
async function remove() {
  if (!album.value || busy.value || !window.confirm(`刪除本機相簿「${album.value.title}」？裝置照片庫中的原始檔將保留。`)) return
  busy.value = true
  try {
    await removeDeviceAlbum(album.value)
    await router.replace(authState.isOwner ? '/browse' : '/device-albums')
  } catch { notice.value = '無法刪除本機相簿。' }
  finally { busy.value = false }
}
</script>

<style scoped>
.header { display:flex; gap:16px; margin:16px 0; align-items:center; }
.header > img { width:clamp(85px,20vw,145px); aspect-ratio:3/4; object-fit:cover; border-radius:10px; }
.page-title { overflow-wrap:anywhere; margin:0; }
.cover-button { position:relative; }
.cover-button input { position:absolute; inset:0; opacity:0; width:100%; cursor:pointer; }
.cover-button:focus-within { outline:2px solid var(--gold); }
.documents { margin:0 0 12px; }
.documents a { display:block; overflow-wrap:anywhere; padding:6px 0; }
.grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(140px,1fr)); gap:8px; }
.grid button { padding:0; border:0; background:var(--bg2); border-radius:10px; overflow:hidden; aspect-ratio:3/4; cursor:pointer; }
.grid img { width:100%; height:100%; object-fit:cover; }
</style>
