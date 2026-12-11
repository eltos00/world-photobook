<template>
  <div class="cover" :style="{ aspectRatio: ratio }">
    <img v-if="src && !failed" :src="src" :alt="title" loading="lazy" decoding="async" referrerpolicy="no-referrer"
         :class="{ loaded }" @load="loaded = true" @error="onError" />
    <div v-if="!src || failed || !loaded" class="ph" :class="{ shimmer: src && !failed && !loaded }">
      <template v-if="!src || failed">
        <span class="mono serif">{{ initial }}</span>
        <span class="ph-title">{{ title }}</span>
      </template>
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { catalogOwner } from '../people-catalog/store'
import { webAlbumCover, webAlbumCoversChanged } from '../photo-browsing/device-albums'
const props = withDefaults(defineProps<{ album: any; width?: number; ratio?: string; webAlbum?: boolean }>(), { width: 480, ratio: '3 / 4' })
const failed = ref(false)
const loaded = ref(false)
const local = ref('')
watch([catalogOwner, () => props.webAlbum ? props.album?.id : undefined, webAlbumCoversChanged], async ([owner,id], _, cleanup) => {
  let current = true
  let url = ''
  local.value = ''
  cleanup(() => { current = false; if (url) URL.revokeObjectURL(url) })
  if (!id) return
  try {
    const cover = await webAlbumCover(owner,id)
    if (current && cover) local.value = url = URL.createObjectURL(cover)
  } catch { /* 一般相簿封面仍可顯示 */ }
}, { immediate: true })
const src = computed(() => {
  if (local.value) return local.value
  const a = props.album
  if (!a) return ''
  const u = a.cover_url || ''
  // Commons 縮圖可依顯示寬度請求較小尺寸，節省流量
  if (/upload\.wikimedia\.org\/.+\/\d+px-/.test(u)) return u.replace(/\/\d+px-/, `/${props.width > 600 ? 960 : 500}px-`)
  return u
})
watch(src, () => { failed.value = false; loaded.value = false })
function onError() {
  if (local.value) local.value = ''
  else failed.value = true
}
const title = computed(() => props.album?.title_zh || props.album?.title || '')
const initial = computed(() => (props.album?.person_name || title.value || '寫').trim().charAt(0).toUpperCase())
</script>
<style scoped>
.cover { position: relative; overflow: hidden; background: var(--bg2); width: 100%; }
img { width: 100%; height: 100%; object-fit: cover; opacity: 0; transition: opacity .5s ease, transform .7s cubic-bezier(.2, .7, .2, 1); }
img.loaded { opacity: 1; }
.ph { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 10px; padding: 18px; text-align: center;
  background: radial-gradient(ellipse at 30% 20%, rgba(201, 169, 110, .16), transparent 60%), linear-gradient(160deg, var(--bg3), var(--bg2)); }
.ph.shimmer { background: linear-gradient(100deg, var(--bg2) 30%, var(--bg3) 50%, var(--bg2) 70%); background-size: 300% 100%; animation: sh 1.6s infinite; }
@keyframes sh { from { background-position: 100% 0 } to { background-position: 0 0 } }
.mono { font-size: 44px; color: var(--gold); line-height: 1; border: 1px solid var(--line-strong); width: 74px; height: 74px; display: grid; place-items: center; border-radius: 50%; }
.ph-title { font-size: 12px; color: var(--muted); display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; max-width: 90%; }
</style>
