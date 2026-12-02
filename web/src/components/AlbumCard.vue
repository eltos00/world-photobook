<template>
  <router-link :to="`/album/${album.id}`" class="card" :class="[mode]">
    <div class="media" @click="openAlbumCover($event, router, album)">
      <Cover :album="album" :ratio="ratio" :width="mode === 'large' ? 900 : 480" />
      <div class="over gallery-chrome">
        <div class="tl">
          <FreeBadge :status="album.free_status" />
          <span v-if="album.display_allowed" class="badge ok" title="具站內展示授權">站內</span>
          <span v-if="album.link_status === 'broken'" class="badge bad">連結失效</span>
        </div>
        <FavButton class="tr" :id="album.id" :on="!!album.fav" />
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
</template>
<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import Cover from './Cover.vue'
import FreeBadge from './FreeBadge.vue'
import FavButton from './FavButton.vue'
import Icon from './Icon.vue'
import { useApp } from '../stores/app'
import type { AlbumCard } from '../api'
import { openAlbumCover } from '../photo-browsing/fullscreen'
const props = withDefaults(defineProps<{ album: AlbumCard; mode?: string }>(), { mode: 'grid' })
const app = useApp()
const router = useRouter()
// 瀑布流：依 id 產生穩定的不同高度
const ratio = computed(() => props.mode === 'large' ? '16 / 10' : props.mode === 'masonry' ? ['3 / 4', '2 / 3', '4 / 5', '3 / 4.4'][props.album.id % 4] : '3 / 4')
</script>
<style scoped>
.card { display: block; break-inside: avoid; margin-bottom: 18px; content-visibility: auto; contain-intrinsic-size: 300px 460px; }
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
