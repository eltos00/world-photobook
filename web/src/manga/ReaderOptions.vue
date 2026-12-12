<template>
  <div class="options">
    <label>閱讀方式<select v-model="value.mode" class="select"><option value="rtl">右至左</option><option value="ltr">左至右</option><option value="vertical">垂直連續</option><option value="double">雙頁</option><option value="webtoon">長條漫畫</option></select></label>
    <label v-if="value.mode==='double'">雙頁方向<select v-model="value.doubleDirection" class="select"><option value="rtl">右至左</option><option value="ltr">左至右</option></select></label>
    <label>圖片顯示<select v-model="value.fit" class="select"><option value="contain">完整顯示</option><option value="width">適應寬度</option><option value="height">適應高度</option><option value="native">原始尺寸</option></select></label>
    <label>預載頁數<select v-model.number="value.preload" class="select"><option v-for="n in [1,3,5,10]" :key="n">{{ n }}</option></select></label>
    <label>常用手<select v-model="value.hand" class="select"><option value="left">左手</option><option value="right">右手</option></select></label>
    <label>亮度 <input v-model.number="value.brightness" aria-label="亮度" type="range" min="30" max="100"></label>
    <label>暖色 <input v-model.number="value.warm" type="range" min="0" max="80"></label>
    <label>頁面間距 <input v-model.number="value.gap" type="range" min="0" max="36"></label>
    <label><input v-model="value.light" type="checkbox"> 淺色背景</label>
    <label><input v-model="value.night" type="checkbox"> 夜間閱讀</label>
    <label><input v-model="value.trim" type="checkbox"> 裁切純白邊緣</label>
    <label><input v-model="value.animate" type="checkbox"> 翻頁動畫</label>
    <label v-if="androidNative"><input v-model="value.volumeKeys" type="checkbox"> 音量鍵翻頁</label>
    <label><input v-model="value.wake" type="checkbox"> 螢幕常亮</label>
    <label><input v-model="value.autoNext" type="checkbox"> 自動接續下一章</label>
  </div>
</template>
<script setup lang="ts">
import { androidNative } from '../android/platform'
import type { ReaderSettings } from './library'
const value=defineModel<ReaderSettings>({required:true})
</script>
<style scoped>
.options{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.options label{display:block}.options :is(select,input[type=range]){display:block;width:100%;margin-top:4px}
</style>
