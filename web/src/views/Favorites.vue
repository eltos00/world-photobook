<template>
  <div class="page">
    <div class="eyebrow">COLLECTION</div>
    <h1 class="page-title">我的收藏</h1>
    <div class="tabs gallery-chrome">
      <button v-for="t in types" :key="t.key" :class="{ on: type === t.key }" @click="type = t.key; load()">{{ t.label }}</button>
      <router-link to="/history" class="tablink">最近瀏覽</router-link>
      <router-link to="/ai-album" class="tablink">AI 超高清相簿<template v-if="srIndex.count"> {{ srIndex.count }}</template></router-link>
    </div>

    <div class="layout" :class="{ albums: type === 'album' }">
      <aside v-if="type === 'album'" class="folders gallery-chrome">
        <button class="folder" :class="{ on: folder === null }" @click="folder = null; load()"><Icon name="heart" :size="16" />全部收藏</button>
        <button class="folder" :class="{ on: folder === 0 }" @click="folder = 0; load()"><Icon name="star" :size="16" />未分類 <small>{{ unfiled }}</small></button>
        <div v-for="(f, i) in folders" :key="f.id" class="folder-row" :class="{ on: folder === f.id }">
          <button class="folder" @click="folder = f.id; load()">
            <span class="fcover"><img v-if="f.cover_url" :src="f.cover_url" referrerpolicy="no-referrer" alt="" /></span>{{ f.name }} <small>{{ f.count }}</small>
          </button>
          <div class="fops">
            <button title="上移" :disabled="i === 0" @click="move(i, -1)">↑</button>
            <button title="下移" :disabled="i === folders.length - 1" @click="move(i, 1)">↓</button>
            <button title="重新命名" @click="rename(f)">✎</button>
            <button title="刪除" @click="removeFolder(f)">✕</button>
          </div>
        </div>
        <div class="row newf"><input v-model="newFolder" class="input" placeholder="新資料夾" @keyup.enter="createFolder" /><button class="btn small" @click="createFolder"><Icon name="plus" :size="14" /></button></div>
      </aside>

      <section>
        <div v-if="type!=='photo'" class="row bar gallery-chrome">
          <input v-model="q" class="input" style="max-width:260px" placeholder="搜尋收藏" @keyup.enter="load" />
          <div class="chips">
            <button v-if="tags.length" class="chip" :class="{ on: !tag }" @click="tag = ''; load()">全部標籤</button>
            <button v-for="t in tags" :key="t" class="chip" :class="{ on: tag === t }" @click="tag = t; load()">#{{ t }}</button>
          </div>
          <span class="spacer" />
          <template v-if="type === 'album'">
            <button class="btn small" :class="{ primary: selecting }" @click="selecting = !selecting; picked = []">{{ selecting ? '取消選取' : '批次選取' }}</button>
          </template>
          <button class="btn small" @click="exportFavs"><Icon name="download" :size="14" />匯出</button>
          <label class="btn small"><Icon name="upload" :size="14" />匯入<input type="file" accept="application/json" hidden @change="importFavs" /></label>
        </div>

        <div v-if="selecting" class="panel batch row gallery-chrome">
          <span>已選 {{ picked.length }} 項</span>
          <select v-model="moveTo" class="select" style="max-width:200px"><option :value="null">移到：未分類</option><option v-for="f in folders" :key="f.id" :value="f.id">移到：{{ f.name }}</option></select>
          <button class="btn small primary" :disabled="!picked.length" @click="batchMove">移動</button>
          <input v-model="batchTag" class="input" style="max-width:160px" placeholder="加標籤" />
          <button class="btn small" :disabled="!picked.length || !batchTag" @click="addTag">加入標籤</button>
          <button v-if="folder" class="btn small" :disabled="picked.length !== 1" @click="setCover">設為資料夾封面</button>
        </div>

        <div v-if="type==='photo'">
          <div class="row gallery-chrome">
            <label class="field">照片相簿<select class="select" v-model="photoAlbum"><option value="">預設收藏</option><option v-for="album in localAlbums" :key="album.id" :value="album.id">{{ album.name }}</option></select></label>
            <span>{{ shownPhotos.length }} 張</span>
          </div>
          <div v-if="!shownPhotos.length" class="empty">尚未收藏照片。</div>
          <div v-else class="photo-wall" data-photo-wall>
            <SearchPhotoTile v-for="(item,i) in shownPhotos" :key="item.id" :image="item.photo"
              @open="photoViewer={items:shownPhotos.map(item=>item.photo),start:i}" />
          </div>
        </div>
        <div v-else-if="type === 'album'">
          <div v-if="selecting" class="sel-grid">
            <label v-for="it in items" :key="it.favorite.id" class="sel" :class="{ on: picked.includes(it.favorite.id) }">
              <input v-model="picked" type="checkbox" :value="it.favorite.id" hidden />
              <Cover web-album :album="it.album" ratio="3 / 4" :width="300" /><span>{{ it.album.title }}</span>
            </label>
          </div>
          <AlbumGrid v-else :items="items.map((i: any) => ({ ...i.album, fav: true }))" :loading="loading" empty-title="尚未收藏任何寫真" />
        </div>
        <div v-else-if="type === 'person'" class="people">
          <router-link v-for="it in items" :key="it.favorite.id" :to="`/person/${it.person.id}`" class="pc">
            <div class="ph"><img v-if="it.person.latest_cover" :src="it.person.latest_cover" referrerpolicy="no-referrer" alt="" /><span v-else class="serif">{{ (it.person.name_zh || it.person.title || '?').charAt(0) }}</span></div>
            <b>{{ it.person.name_zh || it.person.title }}</b><span class="muted small">{{ it.person.album_count }} 套</span>
          </router-link>
          <div v-if="!items.length" class="empty"><div class="serif">尚未收藏任何女星</div></div>
        </div>
        <div v-else class="srcs">
          <div v-for="it in items" :key="it.favorite.id" class="panel row">
            <b>{{ it.source.name || it.source.title }}</b><span class="muted small">{{ it.source.item_count }} 套</span><span class="spacer" />
            <router-link to="/sources" class="btn small">來源管理</router-link>
            <button class="btn small" @click="unfavSource(it.source.id)">取消收藏</button>
          </div>
          <div v-if="!items.length" class="empty"><div class="serif">尚未收藏任何來源網站</div>可於來源管理中心收藏常用來源。</div>
        </div>
      </section>
    </div>
    <ImmersiveViewer v-if="photoViewer" :photos="photoViewer.items" :start="photoViewer.start" title="收藏照片" @close="photoViewer=undefined" />
  </div>
</template>
<script setup lang="ts">
import { srIndex } from '../srstore'
import { computed, onActivated, ref, shallowRef, watch } from 'vue'
import AlbumGrid from '../components/AlbumGrid.vue'
import Cover from '../components/Cover.vue'
import Icon from '../components/Icon.vue'
import SearchPhotoTile from '../components/SearchPhotoTile.vue'
import ImmersiveViewer from '../components/ImmersiveViewer.vue'
import { catalogChanged, favoriteAlbums, photoFavorites, type FavoriteAlbum, type FavoritePicture, type PhotoFavorite } from '../people-catalog/store'
import { authState, api, del, get, patch, post } from '../api'
import { useApp } from '../stores/app'
import { useRoute } from 'vue-router'
defineOptions({ name: 'Favorites' })
const app = useApp()
const route = useRoute()
const types = computed(()=>[{key:'photo',label:'照片'},...(authState.isOwner ? [{ key: 'album', label: '寫真集' }, { key: 'person', label: '女星' }, { key: 'source', label: '來源網站' }] : [])])
const type = ref(types.value.find(t=>t.key===route.query.tab)?.key || 'photo')
watch([() => route.fullPath, () => authState.isOwner], () => {
  const tab = route.query.tab
  if (route.name === 'favorites' && typeof tab==='string' && types.value.some(t=>t.key===tab)) {
    type.value = tab
    photoAlbum.value = String(route.query.photoAlbum || '')
    folder.value=null; tag.value=''; q.value=''
    void load()
  }
})
const photoAlbum=ref(String(route.query.photoAlbum || ''))
const localPhotos=shallowRef<PhotoFavorite[]>([])
const localAlbums=shallowRef<FavoriteAlbum[]>([])
const photoViewer=shallowRef<{items:FavoritePicture[];start:number}>()
const shownPhotos=computed(()=>photoAlbum.value ? localAlbums.value.find(album=>album.id===photoAlbum.value)?.pictures || [] : localPhotos.value)
async function loadPhotos(){
  try {const [photos,albums]=await Promise.all([photoFavorites(),favoriteAlbums()]);localPhotos.value=photos;localAlbums.value=albums}
  catch(error){app.toast((error as Error).message,'error')}
}
watch(catalogChanged,loadPhotos)
const items = ref<any[]>([]); const tags = ref<string[]>([]); const folders = ref<any[]>([]); const unfiled = ref(0)
const folder = ref<number | null>(null); const tag = ref(''); const q = ref(''); const loading = ref(false)
const selecting = ref(false); const picked = ref<number[]>([]); const moveTo = ref<number | null>(null); const batchTag = ref(''); const newFolder = ref('')
async function load() {
  if (type.value==='photo') {await loadPhotos();return}
  loading.value = true
  try {
    const r = await get('/favorites', { type: type.value, folder_id: folder.value ?? undefined, tag: tag.value, q: q.value })
    items.value = r.items; tags.value = r.tags
    const f = await get('/folders'); folders.value = f.items; unfiled.value = f.unfiled
  } finally { loading.value = false }
}
async function createFolder() { if (!newFolder.value.trim()) return; await post('/folders', { name: newFolder.value.trim() }); newFolder.value = ''; load() }
async function rename(f: any) { const n = prompt('資料夾名稱', f.name); if (n) { await patch(`/folders/${f.id}`, { name: n }); load() } }
async function removeFolder(f: any) { if (confirm(`刪除資料夾「${f.name}」？其中的收藏會移到未分類。`)) { await del(`/folders/${f.id}`); if (folder.value === f.id) folder.value = null; load() } }
async function move(i: number, d: number) {
  const ids = folders.value.map(f => f.id); const [x] = ids.splice(i, 1); ids.splice(i + d, 0, x)
  await post('/folders/reorder', { ids }); load()
}
async function batchMove() { await post('/favorites/batch-move', { ids: picked.value, folder_id: moveTo.value }); app.toast(`已移動 ${picked.value.length} 項`); picked.value = []; load() }
async function addTag() { await post('/favorites/batch-tag', { ids: picked.value, add: [batchTag.value] }); app.toast('已加入標籤'); batchTag.value = ''; load() }
async function setCover() {
  const it = items.value.find(i => i.favorite.id === picked.value[0])
  if (it && folder.value) { await patch(`/folders/${folder.value}`, { cover_album_id: it.album.id }); app.toast('已設為封面'); load() }
}
async function exportFavs() {
  const data = await get('/favorites/export')
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `worldphotobook-favorites-${new Date().toISOString().slice(0, 10)}.json`; a.click()
  URL.revokeObjectURL(a.href)
}
async function importFavs(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]; if (!file) return
  try { const r = await api('/favorites/import', { method: 'POST', body: JSON.parse(await file.text()) }); app.toast(`已匯入 ${r.imported} 筆收藏`); load() }
  catch (err: any) { app.toast(err.message, 'error') }
}
async function unfavSource(id: number) { await del(`/favorites/source/${id}`); load() }
watch(() => app.albumRevision, () => {
  if (route.name === 'favorites' && type.value === 'album') void load()
})
onActivated(load)
</script>
<style scoped>
.tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--line); margin: 8px 0 18px; overflow-x: auto; }
.tabs button, .tablink { background: none; border: 0; padding: 12px 16px; color: var(--muted); cursor: pointer; border-bottom: 2px solid transparent; white-space: nowrap; }
.tabs button.on { color: var(--gold); border-bottom-color: var(--gold); }
.layout.albums { display: grid; grid-template-columns: 230px 1fr; gap: 28px; }
.folders { display: grid; gap: 4px; align-content: start; position: sticky; top: 130px; }
.folder { display: flex; align-items: center; gap: 10px; width: 100%; padding: 9px 10px; border: 0; background: transparent; border-radius: 10px; cursor: pointer; text-align: left; color: var(--text); }
.folder small { margin-left: auto; color: var(--muted); }
.folder.on, .folder-row.on .folder { background: var(--bg2); color: var(--gold); }
.folder:hover { background: var(--bg2); }
.folder-row { position: relative; }
.fops { display: none; position: absolute; right: 4px; top: 50%; transform: translateY(-50%); gap: 2px; background: var(--bg2); border-radius: 8px; }
.folder-row:hover .fops { display: flex; }
.fops button { border: 0; background: transparent; cursor: pointer; color: var(--muted); padding: 4px 6px; }
.fops button:hover { color: var(--gold); }
.fcover { width: 26px; height: 26px; border-radius: 6px; overflow: hidden; background: var(--bg3); flex-shrink: 0; }
.fcover img { width: 100%; height: 100%; object-fit: cover; }
.newf { margin-top: 8px; flex-wrap: nowrap; }
.bar { margin-bottom: 16px; }
.batch { margin-bottom: 16px; padding: 12px 16px; }
.sel-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 14px; }
.sel { display: grid; gap: 6px; cursor: pointer; border: 2px solid transparent; border-radius: 12px; overflow: hidden; padding-bottom: 6px; font-size: 13px; }
.sel.on { border-color: var(--gold); }
.sel span { padding: 0 6px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.people { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 16px; }
.pc { display: grid; gap: 4px; }
.ph { aspect-ratio: 3/4; border-radius: 14px; overflow: hidden; background: var(--bg3); display: grid; place-items: center; font-size: 40px; color: var(--gold); }
.ph img { width: 100%; height: 100%; object-fit: cover; }
.srcs { display: grid; gap: 10px; }
.small { font-size: 12.5px; }
@media (max-width: 860px) {
  .layout.albums { grid-template-columns: 1fr; }
  .folders { position: static; display: flex; overflow-x: auto; gap: 6px; }
  .folder, .folder-row { flex-shrink: 0; width: auto; }
  .fops { display: none !important; }
  .newf { min-width: 220px; }
}
.photo-wall{columns:2 150px;column-gap:8px}@media(min-width:900px){.photo-wall{columns:4 160px}}
</style>
