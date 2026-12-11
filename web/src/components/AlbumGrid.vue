<template>
  <div>
    <div v-if="showModes" class="modes row">
      <slot name="toolbar" />
      <span class="spacer" />
      <button v-for="m in modes" :key="m.key" class="icon-btn small" :class="{ on: app.viewMode === m.key }" :title="m.label" @click="app.setView(m.key)">
        <Icon :name="m.icon" :size="18" />
      </button>
    </div>
    <div :class="['grid', app.viewMode]" data-photo-wall>
      <AlbumCard v-for="a in ordered" :key="a.id" :album="a" :mode="app.viewMode" />
      <template v-if="loading && !ordered.length">
        <div v-for="i in 8" :key="'s' + i" class="sk skeleton" />
      </template>
    </div>
    <div v-if="!loading && !ordered.length" class="empty">
      <div class="serif">{{ emptyTitle }}</div>
      <div><slot name="empty">目前沒有符合的寫真。可至「來源管理」更新來源，或使用全球搜尋探索新來源。</slot></div>
    </div>
    <div ref="sentinel" class="sentinel">
      <span v-if="loading && items.length" class="muted">載入中…</span>
      <span v-else-if="done && items.length > 12" class="muted">已顯示全部 {{ total ?? items.length }} 筆</span>
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import AlbumCard from './AlbumCard.vue'
import Icon from './Icon.vue'
import { useApp } from '../stores/app'
import { authState, type AlbumCard as A } from '../api'
const props = withDefaults(defineProps<{ items: A[]; loading?: boolean; done?: boolean; total?: number | null; showModes?: boolean; emptyTitle?: string }>(),
  { loading: false, done: true, total: null, showModes: true, emptyTitle: '尚無寫真' })
const emit = defineEmits<{ more: [] }>()
const app = useApp()
const ordered = computed(() => {
  const top: A[] = [], others: A[] = []
  for (const album of props.items) {
    if (app.deletedAlbumIds[album.id] && !album.missing) continue
    const favorite = authState.isOwner && (app.albumFavoriteChanges[album.id] ?? album.fav)
    if (favorite) top.push(album)
    else others.push(album)
  }
  return [...top, ...others]
})
const modes = [
  { key: 'masonry' as const, icon: 'masonry', label: '瀑布流' },
  { key: 'grid' as const, icon: 'grid', label: '固定網格' },
  { key: 'large' as const, icon: 'large', label: '大型封面' },
]
const sentinel = ref<HTMLElement>()
let io: IntersectionObserver | null = null
onMounted(() => {
  io = new IntersectionObserver(es => { if (es[0].isIntersecting && !props.loading && !props.done) emit('more') }, { rootMargin: '900px' })
  if (sentinel.value) io.observe(sentinel.value)
})
onBeforeUnmount(() => io?.disconnect())
</script>
<style scoped>
.modes { margin-bottom: 14px; }
.icon-btn.small { width: 36px; height: 36px; }
.icon-btn.on { color: var(--gold); border-color: var(--gold); }
.grid.masonry { column-count: 5; column-gap: 18px; }
.grid.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 0 18px; }
.grid.large { display: grid; grid-template-columns: repeat(auto-fill, minmax(420px, 1fr)); gap: 0 22px; }
.sk { height: 320px; border-radius: 14px; margin-bottom: 18px; break-inside: avoid; }
.sentinel { min-height: 60px; display: grid; place-items: center; font-size: 13px; }
@media (max-width: 1400px) { .grid.masonry { column-count: 4; } }
@media (max-width: 1050px) { .grid.masonry { column-count: 3; } }
@media (max-width: 760px) {
  .grid.masonry { column-count: 2; column-gap: 10px; }
  .grid.grid { grid-template-columns: repeat(2, 1fr); gap: 0 10px; }
  .grid.large { grid-template-columns: 1fr; }
}
@media (max-width: 760px) and (orientation: landscape) { .grid.masonry { column-count: 4; } .grid.grid { grid-template-columns: repeat(4, 1fr); } }
</style>
