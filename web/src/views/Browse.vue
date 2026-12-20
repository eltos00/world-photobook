<template>
  <div class="page">
    <div class="eyebrow">BROWSE</div>
    <h1 class="page-title">{{ heading }}</h1>
    <p class="page-sub">共 {{ total ?? '…' }} 套寫真 · 預設優先顯示完整免費且不需要註冊的相簿</p>
    <div class="row">
      <router-link v-if="f.source || f.country || f.free || f.category.length" class="btn small primary" to="/browse">全部相簿</router-link>
      <router-link class="btn small" to="/sources?import=album">手動匯入網址</router-link>
      <router-link v-if="manual" class="btn small" :to="{path:'/browse',query:{source:manual.id,sort:'collected'}}">手動相簿</router-link>
      <router-link class="btn small" to="/favorites?tab=album">♥ 寫真集</router-link>
      <router-link class="btn small" to="/favorites?tab=photo">♥ 照片</router-link>
      <router-link class="btn small" to="/favorites?tab=source">♥ 來源</router-link>
      <router-link v-for="a in custom" :key="a.id" class="chip" :to="{path:'/favorites',query:{tab:'photo',photoAlbum:a.id}}">{{ a.name }} · {{ a.pictures.length }}</router-link>
    </div>
    <div v-if="source && siteUrl(source.site_url || source.base_url)" class="row origin">
      <button class="btn primary small" @click="readSource">閱讀 {{ source.name }} 網頁</button>
      <span class="muted">原站圖片與正式相簿分開顯示</span>
    </div>
    <PhotoSites />
    <Shelf v-if="showPinned && pinned.length" title="已收藏寫真" :items="pinned" to="/favorites?tab=album" />
    <DeviceAlbums embedded />
    <div class="filters gallery-chrome">
      <div class="chips">
        <button class="chip" :class="{ on: !f.category.length }" @click="setCat('')">全部類型</button>
        <button v-for="c in app.meta?.categories || []" :key="c.key" class="chip" :class="{ on: f.category.includes(c.key) }" @click="setCat(c.key)">{{ c.zh }}</button>
      </div>
      <div class="chips">
        <button class="chip" :class="{ on: !f.country }" @click="setQ({ country: '' })">全球</button>
        <button v-for="g in app.meta?.groups || []" :key="g.key" class="chip" :class="{ on: f.country === g.key }" @click="setQ({ country: g.key })">{{ g.zh }}</button>
        <button v-for="c in app.meta?.countries || []" :key="c.key" class="chip" :class="{ on: f.country === c.key }" @click="setQ({ country: c.key })">{{ c.zh }}</button>
      </div>
      <div class="row">
        <select class="select sm" :value="f.free" @change="setQ({ free: ($event.target as HTMLSelectElement).value })">
          <option value="">所有免費狀態</option>
          <option v-for="(v, k) in app.meta?.free_status || {}" :key="k" :value="k">{{ v }}</option>
        </select>
        <select class="select sm" :value="f.sort" @change="setQ({ sort: ($event.target as HTMLSelectElement).value })">
          <option value="relevance">推薦排序（免費優先）</option>
          <option value="newest">發布日期（新→舊）</option>
          <option value="collected">收錄日期（新→舊）</option>
          <option value="photos">照片數量</option>
          <option value="random">隨機</option>
        </select>
      </div>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-else-if="f.source && total===0" class="muted">此來源尚無正式相簿。可切回全部相簿，或查看<router-link to="/review">待審核</router-link>。</p>
    <AlbumGrid v-else-if="!done || !showPinned || !pinned.length || unpinned.length" :items="showPinned ? unpinned : items" :loading="loading" :done="done" :total="total" @more="more" />
  </div>
</template>
<script setup lang="ts">
import { computed, onActivated, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import PhotoSites from '../components/PhotoSites.vue'
import { siteUrl, openSite } from '../photo-browsing/sites'
import { favoriteAlbums, catalogChanged, type FavoriteAlbum } from '../people-catalog/store'
import AlbumGrid from '../components/AlbumGrid.vue'
import DeviceAlbums from './DeviceAlbums.vue'
import { authState, get, type AlbumCard } from '../api'
import Shelf from '../components/Shelf.vue'
import { usePaged } from '../paged'
import { useApp } from '../stores/app'
defineOptions({ name: 'Browse' })
const app = useApp()
const route = useRoute()
const router = useRouter()
const f = reactive({ category: [] as string[], country: '', free: '', sort: 'relevance', source: '' })
type Source = { id:number; name:string; adapter:string; site_url?:string; base_url:string }
const sources=ref<Source[]>([])
const custom=ref<FavoriteAlbum[]>([])
const manual=computed(()=>sources.value.find(s=>s.adapter==='manual'))
const source=computed(()=>sources.value.find(s=>String(s.id)===f.source))
function readSource(){
  const s=source.value
  if(s)openSite(s.site_url || s.base_url).catch(e=>app.toast(e.message,'error'))
}
async function loadCustom(){
  try { custom.value=await favoriteAlbums() }
  catch { app.toast('無法讀取自訂相簿','error') }
}
watch(catalogChanged,loadCustom)
onActivated(async ()=>{
  void loadCustom()
  try { sources.value=(await get('/sources')).items }
  catch { app.toast('無法讀取來源清單','error') }
})
const seed = Math.floor(Math.random() * 1e6)
const { items, total, error, loading, done, reset, more } = usePaged(page =>
  get('/albums', { category: f.category, country: f.country, free: f.free, sort: f.sort, source_id: f.source || undefined, page, page_size: 30, seed }))
const showPinned = computed(() => authState.isOwner && !f.category.length && !f.country && !f.source && !f.free)
const pinnedAlbums = ref<AlbumCard[]>([])
const pinned = computed(() => pinnedAlbums.value.filter(album =>
  !app.deletedAlbumIds[album.id] && app.albumFavoriteChanges[album.id] !== false))
const pinnedIds = computed(() => new Set(pinned.value.map(album => album.id)))
const unpinned = computed(() => items.value.filter(album => !pinnedIds.value.has(album.id)))
let favoriteRequest = 0
async function loadPinned() {
  const request = ++favoriteRequest
  if (!showPinned.value || route.name !== 'browse') return
  try {
    const favorites = await get('/favorites', { type: 'album' })
    if (request !== favoriteRequest || route.name !== 'browse' || !showPinned.value) return
    pinnedAlbums.value = (favorites.items as { album: AlbumCard }[]).flatMap(({ album }) =>
      album && !album.missing ? [{ ...album, fav: true }] : [])
  } catch { /* 一般相簿可繼續使用 */ }
}
watch([showPinned, () => app.albumRevision], loadPinned, { immediate: true })
onActivated(loadPinned)
const heading = computed(() => {
  const parts = [f.country ? app.countryName(f.country) : '', ...f.category.map(c => app.catName(c))].filter(Boolean)
  if (f.source) parts.push(source.value?.name || '指定來源')
  return parts.length ? parts.join(' · ') : '全部寫真'
})
function setQ(p: Record<string, string>) { router.replace({ query: { ...route.query, ...p } }) }
function setCat(c: string) {
  if (!c) return setQ({ category: '' } as any)
  const cur = new Set(f.category)
  cur.has(c) ? cur.delete(c) : cur.add(c)
  router.replace({ query: { ...route.query, category: [...cur] as any } })
}
watch(() => route.query, q => {
  if (route.name !== 'browse') return
  const cat = q.category
  f.category = (Array.isArray(cat) ? cat : cat ? [cat] : []).map(String).filter(Boolean)
  f.country = String(q.country || '')
  f.free = String(q.free || '')
  f.sort = String(q.sort || 'relevance')
  f.source = String(q.source || '')
  reset()
}, { immediate: true, deep: true })
</script>
<style scoped>
.origin {margin-top:12px;font-size:13px}
.filters { display: grid; gap: 10px; margin: 18px 0 20px; }
.select.sm { width: auto; min-height: 38px; padding: 6px 12px; border-radius: 999px; }
</style>
