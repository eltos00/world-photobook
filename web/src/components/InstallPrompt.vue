<template>
  <div v-if="show" class="ip-mask" @click.self="close(false)">
    <div class="ip-card panel">
      <img :src="'icons/icon-192.png'" width="64" height="64" alt="" class="ip-icon" />
      <h2 class="serif">加到桌面</h2>
      <p class="muted">把世界寫真館加到手機桌面，之後點圖示就能像 App 一樣直接開啟。</p>

      <template v-if="installState.canPrompt">
        <button class="btn primary" style="width:100%" @click="install">一鍵加到桌面</button>
      </template>
      <template v-else-if="installState.platform === 'ios'">
        <ol>
          <li>點 Safari 下方的「分享」按鈕 <span class="key">⬆</span></li>
          <li>選「加入主畫面」</li>
          <li>點右上角「新增」</li>
        </ol>
      </template>
      <template v-else-if="installState.platform === 'android'">
        <ol>
          <li>點瀏覽器右上或右下的「⋮」選單</li>
          <li>選「加到主畫面」或「安裝應用程式」</li>
          <li>按「新增」／「安裝」</li>
        </ol>
      </template>
      <template v-else>
        <ol>
          <li>點網址列右側的安裝圖示 <span class="key">⊕</span></li>
          <li>或從瀏覽器選單選「安裝世界寫真館」</li>
        </ol>
      </template>

      <button class="btn ghost small" @click="close(true)">{{ installState.canPrompt ? '以後再說' : '我已加入／不用了' }}</button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { installState, isStandalone, promptInstall } from '../install'
import { useApp } from '../stores/app'

const app = useApp()
const open = ref(false)
const show = computed(() => open.value && !installState.installed)

function seen() { try { return localStorage.getItem('wp-install-done') === '1' } catch { return false } }
function close(remember: boolean) {
  open.value = false
  if (remember) try { localStorage.setItem('wp-install-done', '1') } catch { /* 忽略 */ }
}
async function install() {
  const r = await promptInstall()
  if (r === 'accepted') { close(true); app.toast('已加到桌面') }
}

onMounted(() => {
  // 第一次開啟（且不是從桌面圖示開啟）時自動顯示
  if (isStandalone() || seen()) return
  setTimeout(() => { open.value = true }, 800)
})
watch(() => installState.installed, (v) => { if (v) open.value = false })
</script>

<style scoped>
.ip-mask { position: fixed; inset: 0; z-index: 300; background: rgba(0, 0, 0, .6); display: grid; place-items: center; padding: 20px; }
.ip-card { width: min(360px, 100%); display: grid; gap: 14px; justify-items: center; text-align: center; padding: 28px 24px; }
.ip-icon { border-radius: 16px; }
h2 { margin: 0; font-weight: 500; letter-spacing: .1em; }
p { margin: 0; }
ol { margin: 0; padding-left: 20px; text-align: left; display: grid; gap: 8px; justify-self: stretch; }
.key { display: inline-block; padding: 0 6px; border: 1px solid var(--line, #444); border-radius: 6px; font-size: 13px; }
</style>
