<template>
  <div class="search-photo">
    <button v-if="!failed" class="picture" type="button" :aria-label="'檢視照片 '+image.sourceTitle" @click="$emit('open')">
      <img :key="retry" :src="thumbnail" :width="image.width || undefined" :height="image.height || undefined" loading="lazy" decoding="async" referrerpolicy="no-referrer" :alt="image.sourceTitle"
        @load="loaded" @error="failure" />
      <span v-if="badge" class="badge">{{ badge }}</span>
      <span v-if="resolution" class="resolution">{{ resolution }}</span>
      <span v-if="source" class="source">{{ source }}</span>
    </button>
    <div v-else class="failure">
      <p class="muted small">圖片載入失敗</p>
      <button v-if="image.display && (image.originalUrl || image.highResolutionUrl)" type="button" class="btn small" @click="$emit('open')">在檢視器載入原圖</button>
      <button type="button" class="btn small" @click="retry++;failed=false">重新載入圖片</button>
      <a class="gold small" :href="image.sourcePageUrl" target="_blank" rel="noopener noreferrer">查看來源 ↗</a>
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue'
import { resolutionLabel } from '../photo-browsing/photo-source'
import type { SearchImage } from '../photo-browsing/search-result'
const props=defineProps<{image:SearchImage;badge?:string;source?:string}>()
const emit=defineEmits<{open:[];failed:[reason:string];loaded:[event:Event]}>()
const failed=ref(false),retry=ref(0),resolution=ref('')
const thumbnail=computed(()=>{
  if (!retry.value) return props.image.thumbnailUrl
  const url=new URL(props.image.thumbnailUrl)
  // 有簽章的網址必須保持原樣。
  if (!url.search) url.searchParams.set('_wp_retry',String(retry.value))
  return url.href
})
function failure(){failed.value=true;emit('failed','瀏覽器無法載入縮圖（來源限制、網址失效或網路錯誤）')}
function loaded(event:Event){
  const image=event.target as HTMLImageElement
  resolution.value=resolutionLabel(image.naturalWidth,image.naturalHeight)
  emit('loaded',event)
}
</script>
<style scoped>
.search-photo{break-inside:avoid;margin:0 0 8px}.picture{display:block;width:100%;position:relative;padding:0;border:0;background:#1a1a1d;border-radius:10px;overflow:hidden;cursor:zoom-in}
.picture img{display:block;width:100%;height:auto}.badge,.resolution,.source{position:absolute;font-size:11px;padding:2px 6px;border-radius:6px;background:#000a;color:#eee}
.badge{top:6px;left:6px;color:#e5c99b}.resolution{bottom:6px;right:6px}.source{bottom:6px;left:6px;max-width:60%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.failure{border:1px solid var(--line);padding:10px;display:grid;gap:6px}
</style>
