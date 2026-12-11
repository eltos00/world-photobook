<template>
  <article class="card" :class="[mode, { manageable }]"
           @pointerdown="beginHold" @pointermove="moveHold" @pointerup="endHold"
           @pointercancel="endHold" @pointerleave="endHold" @contextmenu="onContextMenu" @click.capture="guardClick">
    <router-link :to="`/album/${album.id}`" class="album-link" @keydown="onKey">
      <div class="media" @click="openAlbumCover($event, router, album)">
        <Cover web-album :album="album" :ratio="ratio" :width="mode === 'large' ? 900 : 480" />
        <div class="over gallery-chrome">
          <div class="tl">
            <FreeBadge :status="album.free_status" />
            <span v-if="album.display_allowed" class="badge ok" title="具站內展示授權">站內</span>
            <span v-if="album.link_status === 'broken'" class="badge bad">連結失效</span>
          </div>
          <div class="bl">
            <span v-if="album.photo_count" class="badge"><Icon name="image" :size="12" />{{ album.photo_count }}</span>
            <span v-if="album.last_index" class="badge">看到第 {{ (album.last_index || 0) + 1 }} 張</span>
          </div>
        </div>
      </div>
      <div class="info">
        <div class="t">{{ album.title_zh || album.title }}</div>
        <div class="m">
          <span v-if="album.person_name" class="gold">{{ album.person_name }}</span>
          <span v-if="album.country">{{ app.countryName(album.country) }}</span>
          <span v-if="album.published_at">{{ String(album.published_at).slice(0, 10) }}</span>
        </div>
        <div v-if="mode !== 'grid'" class="src muted">{{ album.source_name }}</div>
      </div>
    </router-link>
    <FavButton class="tr gallery-chrome" :id="album.id" :on="favorited" />
    <Modal :open="menuOpen" :title="album.title_zh || album.title" no-selection :close-on-backdrop="false" @close="closeMenu">
      <template v-if="confirmDelete">
        <p>要刪除此寫真集的索引嗎？已加入收藏的快照會保留。</p>
        <div class="row">
          <button class="btn" :disabled="busy" @click="confirmDelete=false">取消</button>
          <button class="btn danger" :disabled="busy" @click="removeIndex">確認刪除</button>
        </div>
      </template>
      <div v-else class="row">
        <button v-if="favorited" class="btn" :disabled="busy" @click="removeFavorite">從收藏移除</button>
        <button v-if="!album.missing" class="btn danger" :disabled="busy" @click="confirmDelete=true">刪除相簿索引</button>
      </div>
    </Modal>
  </article>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { useRouter } from 'vue-router'
import Cover from './Cover.vue'
import FreeBadge from './FreeBadge.vue'
import FavButton from './FavButton.vue'
import Icon from './Icon.vue'
import Modal from './Modal.vue'
import { useApp } from '../stores/app'
import { authState, type AlbumCard } from '../api'
import { openAlbumCover } from '../photo-browsing/fullscreen'
const props = withDefaults(defineProps<{ album: AlbumCard; mode?: string }>(), { mode: 'grid' })
const app = useApp()
const router = useRouter()
const favorited = computed(() => app.albumFavoriteChanges[props.album.id] ?? !!props.album.fav)
const manageable = computed(() => authState.isOwner && (!props.album.missing || favorited.value))
const menuOpen = ref(false), confirmDelete = ref(false), busy = ref(false)
let hold: { id: number; x: number; y: number; timer: number } | undefined
let suppressClickUntil = 0

function endHold(event?: PointerEvent) {
  if (!hold || (event && event.pointerId !== hold.id)) return
  window.clearTimeout(hold.timer)
  hold = undefined
}
function beginHold(event: PointerEvent) {
  if (!event.isPrimary) { endHold(); return }
  suppressClickUntil = 0
  if (!manageable.value || event.button !== 0 || (event.target as Element).closest('button')) return
  endHold()
  hold = { id: event.pointerId, x: event.clientX, y: event.clientY, timer: window.setTimeout(showMenu, 480) }
}
function moveHold(event: PointerEvent) {
  if (hold?.id === event.pointerId && Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > 9) endHold(event)
}
function showMenu() {
  endHold()
  if (!manageable.value) return
  window.getSelection()?.removeAllRanges()
  confirmDelete.value = false
  menuOpen.value = true
  suppressClickUntil = performance.now() + 1000
}
function onContextMenu(event: MouseEvent) {
  if (!manageable.value || (event.target as Element).closest('button, [role=dialog]')) return
  event.preventDefault()
  showMenu()
}
function onKey(event: KeyboardEvent) {
  if (!manageable.value || (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10'))) return
  event.preventDefault()
  showMenu()
}
function guardClick(event: MouseEvent) {
  if (!(event.target as Element).closest('.album-link') || (!menuOpen.value && performance.now() >= suppressClickUntil)) return
  event.preventDefault()
  event.stopPropagation()
}
function closeMenu() {
  if (!busy.value) menuOpen.value = false
}
async function remove(action: () => Promise<unknown>) {
  if (busy.value) return
  busy.value = true
  try { await action(); menuOpen.value = false }
  catch (error) { app.toast((error as Error).message, 'error') }
  finally { busy.value = false }
}
function removeIndex() { return remove(() => app.deleteAlbumIndex(props.album.id)) }
function removeFavorite() { return remove(() => app.toggleFav('album', props.album.id, false)) }
onBeforeUnmount(() => endHold())
// 瀑布流：依 id 產生穩定的不同高度
const ratio = computed(() => props.mode === 'large' ? '16 / 10' : props.mode === 'masonry' ? ['3 / 4', '2 / 3', '4 / 5', '3 / 4.4'][props.album.id % 4] : '3 / 4')
</script>
<style scoped>
.card { position:relative; display: block; break-inside: avoid; margin-bottom: 18px; content-visibility: auto; contain-intrinsic-size: 300px 460px; }
.album-link { display:block; }
.manageable .album-link { touch-action:pan-y pan-x pinch-zoom; user-select:none; -webkit-user-select:none; -webkit-touch-callout:none; }
.manageable :deep(img) { -webkit-touch-callout:none; }
.media { position: relative; border-radius: 14px; overflow: hidden; border: 1px solid var(--line); box-shadow: 0 6px 22px rgba(0,0,0,.25);
  transition: border-color .3s, box-shadow .3s; }
.card:hover .media { border-color: var(--line-strong); box-shadow: var(--shadow); }
.card:hover :deep(img.loaded) { transform: scale(1.045); }
.over { position: absolute; inset: 0; pointer-events: none; background: linear-gradient(180deg, rgba(0,0,0,.35), transparent 26%, transparent 70%, rgba(0,0,0,.5)); }
.over > * { pointer-events: auto; }
.tl { position: absolute; top: 10px; left: 10px; display: flex; gap: 6px; flex-wrap: wrap; max-width: calc(100% - 60px); }
.tr { position: absolute; top: 8px; right: 8px; }
.bl { position: absolute; bottom: 10px; left: 10px; display: flex; gap: 6px; }
.info { padding: 10px 4px 0; }
.t { font-size: 14.5px; line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.m { display: flex; gap: 10px; flex-wrap: wrap; font-size: 12px; color: var(--muted); margin-top: 4px; }
.src { font-size: 11.5px; margin-top: 2px; }
.large .t { font-size: 18px; }
@media (max-width: 760px) { .card { margin-bottom: 12px; } .t { font-size: 13px; } .tl .badge:nth-child(n+2) { display: none; } }
</style>
