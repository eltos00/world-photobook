<template>
  <section :class="{ page: !embedded }">
    <div class="row actions">
      <h2 class="serif">本機相簿</h2>
      <button class="btn primary small" @click="show=true"><Icon name="upload" :size="16" />從裝置匯入相簿</button>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
    <div v-if="cards.length" class="albums">
      <router-link v-for="{ album, cover } in cards" :key="album.id" :to="`/device-albums/${album.id}`" class="card">
        <img :src="cover" loading="lazy" alt="" />
        <strong>{{ album.title }}</strong>
        <small class="muted">{{ album.count }} 張</small>
      </router-link>
    </div>
    <Modal :open="show" title="從裝置匯入相簿" @close="close">
      <p class="muted small">支援照片、PDF、ZIP／CBZ、RAR／CBR。原始照片、PDF 與相簿保存在此裝置的瀏覽器。</p>
      <div class="row">
        <label class="btn"><Icon name="image" :size="16" />選取檔案<input type="file" :accept="acceptedAlbumFiles" multiple :disabled="busy" aria-label="選取檔案" @change="select(false, $event)" /></label>
        <label class="btn"><Icon name="folder" :size="16" />選取資料夾<input type="file" webkitdirectory multiple :disabled="busy" aria-label="選取資料夾" @change="select(true, $event)" /></label>
      </div>
      <p v-if="files.length" class="muted">{{ files.length }} 個檔案</p>
      <label class="field">相簿名稱<input v-model.trim="title" class="input" maxlength="100" :disabled="busy" /></label>
      <p v-if="busy" role="status">正在處理 {{ progress }}／{{ files.length }} 個檔案… <span v-if="progressDetail">{{ progressDetail }}</span></p>
      <p v-if="notice" role="alert">{{ notice }}</p>
      <details v-if="skipped.length"><summary>略過 {{ skipped.length }} 個無法開啟的檔案</summary><p v-for="(name,i) in skipped" :key="i">{{ name }}</p></details>
      <template #footer>
        <router-link v-if="created" :to="`/device-albums/${created}`" class="btn primary" @click="close">開啟相簿</router-link>
        <button v-else class="btn primary" :disabled="busy || !title || !files.length" @click="save">建立相簿</button>
      </template>
    </Modal>
  </section>
</template>

<script setup lang="ts">
import { ref, shallowRef, onBeforeUnmount, watch } from 'vue'
import { useRouter } from 'vue-router'
import Modal from '../components/Modal.vue'
import Icon from '../components/Icon.vue'
import { catalogOwner } from '../people-catalog/store'
import { deviceAlbumsChanged, deviceAlbums, importDeviceAlbum, acceptedAlbumFiles, type DeviceAlbum } from '../photo-browsing/device-albums'
defineProps<{ embedded?: boolean }>()
const router = useRouter()
const cards = shallowRef<{ album: DeviceAlbum; cover: string }[]>([])
const show = ref(false), busy = ref(false), title = ref(''), error = ref(''), notice = ref(''), progress = ref(0), created = ref('')
const files = shallowRef<File[]>([])
const progressDetail = ref('')
const skipped = ref<string[]>([])
function clearCovers() { cards.value.forEach(card => URL.revokeObjectURL(card.cover)); cards.value = [] }
watch([catalogOwner, deviceAlbumsChanged], async ([owner], _, cleanup) => {
  let current = true
  cleanup(() => { current = false })
  clearCovers()
  try {
    const albums = await deviceAlbums(owner)
    if (current) cards.value = albums.map(album => ({ album, cover: URL.createObjectURL(album.cover) }))
  } catch { if (current) error.value = '無法讀取本機相簿' }
}, { immediate: true })
onBeforeUnmount(clearCovers)

function select(folder: boolean, event: Event) {
  const input = event.target as HTMLInputElement
  const selected = Array.from(input.files || [])
  input.value = ''
  if (!selected.length) return
  files.value = folder ? selected.sort((a, b) => a.webkitRelativePath.localeCompare(b.webkitRelativePath, undefined, { numeric: true })) : selected
  if (!title.value) {
    const source = folder ? selected[0].webkitRelativePath.split('/')[0] :
      selected.length === 1 && /\.(pdf|zip|cbz|rar|cbr)$/i.test(selected[0].name) ? selected[0].name.replace(/\.[^.]+$/, '') : ''
    title.value = (source || '我的相簿').slice(0, 100)
  }
  created.value = ''
  notice.value = ''
  skipped.value = []
}
function close() {
  if (busy.value) return
  show.value = false
  files.value = []
  skipped.value = []
  title.value = notice.value = created.value = ''
}
async function save() {
  busy.value = true
  progress.value = 0
  progressDetail.value = ''
  notice.value = ''
  try {
    const result = await importDeviceAlbum(catalogOwner.value, title.value, files.value, (value, detail) => { progress.value = value; progressDetail.value = detail || '' })
    skipped.value = result.skipped
    if (!result.album) { notice.value = '所選檔案沒有可開啟的照片或 PDF 頁面。'; return }
    files.value = []
    if (result.skipped.length) created.value = result.album.id
    else {
      busy.value = false
      close()
      await router.push(`/device-albums/${result.album.id}`)
    }
  } catch (err) {
    notice.value = (err as Error).name === 'QuotaExceededError' ? '裝置空間不足，未建立相簿。' : '無法儲存相簿，請再試一次。'
  } finally { busy.value = false }
}
</script>

<style scoped>
.actions { justify-content:space-between; margin:18px 0 10px; }
h2 { margin:0; font-size:20px; }
.albums { display:grid; grid-template-columns:repeat(auto-fill,minmax(128px,1fr)); gap:12px; }
.card { display:grid; gap:4px; min-width:0; }
.card img { width:100%; aspect-ratio:3/4; border-radius:10px; object-fit:cover; background:var(--bg2); }
.card strong { overflow-wrap:anywhere; }
label.btn { position:relative; }
label.btn input { position:absolute; inset:0; opacity:0; width:100%; cursor:pointer; }
label.btn:focus-within { outline:2px solid var(--gold); }
</style>
