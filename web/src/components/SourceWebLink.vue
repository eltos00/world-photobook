<template>
  <div v-if="source" class="source-link">
    <button v-if="androidNative" class="btn" :class="{ primary }" @click="read">程式內閱讀</button>
    <a v-else class="btn" :class="{ primary }" :href="source" target="_blank" rel="noopener noreferrer" @click="emit('open')">
      <Icon name="external" :size="16" />前往原始網站
    </a>
    <button type="button" class="zoom-help" @click="show=true">原站縮放</button>
    <Modal :open="show" title="原站縮放" @close="show=false">
      <p v-if="androidNative">在程式內閱讀時可用雙指縮放。網站限制縮放時，保留原站顯示方式。</p>
      <p v-else-if="android">在完整瀏覽器中開啟，試著用雙指放大。若原站限制縮放，可在瀏覽器「設定 → 無障礙」開啟「強制啟用縮放」或使用頁面縮放設定。</p>
      <p v-else>在瀏覽器中開啟原站後可用瀏覽器的縮放功能。手機可試著用雙指放大，電腦可用瀏覽器選單調整縮放比例。</p>
      <div class="row">
        <a v-if="android && !androidNative" class="btn" :href="browserIntent('com.brave.browser')" @click="opened">用 Brave 開啟</a>
        <a v-if="android && !androidNative" class="btn" :href="browserIntent('com.android.chrome')" @click="opened">用 Chrome 開啟</a>
        <button v-if="androidNative" class="btn" :class="{ primary }" @click="read">程式內閱讀</button>
        <a v-else class="btn" :href="source" target="_blank" rel="noopener noreferrer" @click="opened">在瀏覽器開啟原站</a>
      </div>
    </Modal>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import Icon from './Icon.vue'
import Modal from './Modal.vue'
import { androidNative } from '../android/platform'
import { openSite } from '../photo-browsing/sites'
import { useApp } from '../stores/app'
import { sourceUrl } from '../image-analysis/sizes'

const props = defineProps<{ url: string; primary?: boolean }>()
const emit = defineEmits<{ open: [] }>()
const show = ref(false)
const android = /Android/i.test(navigator.userAgent)
const source = computed(() => {
  if (!sourceUrl(props.url)) return ''
  // 原站連結的片段可能指定文章或樓層，交給瀏覽器原樣開啟。
  return new URL(props.url).href
})
const app = useApp()
async function read() {
  try { await openSite(source.value); show.value=false; emit('open') }
  catch { app.toast('無法在程式內開啟，請確認是公開 HTTPS 網址','error') }
}
function browserIntent(packageName: 'com.brave.browser' | 'com.android.chrome') {
  const url = new URL(source.value)
  return `intent://${url.host}${url.pathname}${url.search}${url.hash}#Intent;scheme=${url.protocol.slice(0, -1)};package=${packageName};S.browser_fallback_url=${encodeURIComponent(url.href)};end`
}
function opened() {
  show.value = false
  emit('open')
}
</script>

<style scoped>
.source-link { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
.zoom-help { min-height:44px; padding:0 8px; border:0; background:none; color:var(--gold); cursor:pointer; font:inherit; font-size:13px; }
p { margin:0; }
</style>
