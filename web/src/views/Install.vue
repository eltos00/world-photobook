<template>
  <div class="page">
    <div class="eyebrow">INSTALL</div>
    <h1 class="page-title">安裝到手機或電腦</h1>
    <p class="page-sub">世界寫真館在雲端執行，電腦關機也能使用，背景探索與更新會持續進行。把網站加入主畫面，就能像 App 一樣用獨立視窗開啟。</p>
    <div class="grid2">
      <section class="panel"><h2 class="serif">iPhone／iPad（Safari）</h2><ol><li>用 Safari 開啟本網站並登入。</li><li>點下方的「分享」按鈕。</li><li>選「加入主畫面」，再點「新增」。</li></ol></section>
      <section class="panel"><h2 class="serif">Android（Chrome）</h2><ol><li>用 Chrome 開啟本網站並登入。</li><li>點右上角「⋮」選單。</li><li>選「安裝應用程式」或「加到主畫面」。</li></ol></section>
      <section class="panel"><h2 class="serif">電腦（Chrome／Edge）</h2><ol><li>開啟本網站。</li><li>網址列右側出現安裝圖示時點選，或從選單選「安裝世界寫真館」。</li></ol></section>
      <section class="panel"><h2 class="serif">網址</h2><p class="url serif">{{ url }}</p><button class="btn small" @click="copy">複製網址</button></section>
    </div>
  </div>
</template>
<script setup lang="ts">
import { useApp } from '../stores/app'
const app = useApp()
const url = location.origin + location.pathname
async function copy() { try { await navigator.clipboard.writeText(url); app.toast('已複製') } catch { app.toast('無法複製，請手動選取', 'error') } }
</script>
<style scoped>
section.panel { display: grid; gap: 10px; align-content: start; }
h2 { margin: 0; font-weight: 500; font-size: 19px; }
ol { margin: 0; padding-left: 20px; display: grid; gap: 6px; }
.url { word-break: break-all; color: var(--gold); }
</style>
