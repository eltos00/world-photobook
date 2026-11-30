<template>
  <div class="page">
    <div class="eyebrow">ON-DEVICE AI</div>
    <h1 class="page-title">本機 AI 助手</h1>
    <p class="page-sub">免費開源模型，直接在你的手機或電腦瀏覽器內執行：不需要 API 金鑰、不收費，文字也不會送到任何 AI 伺服器。第一次使用需下載模型（建議連 Wi-Fi），之後從裝置快取載入。</p>

    <router-link to="/agent" class="btn primary" style="margin-bottom:14px">開啟 AI 全球寫真探索助手 →</router-link>
    <section class="panel st">
      <div class="row">
        <span class="badge" :class="aiState.webgpu ? 'ok' : 'warn'">{{ aiState.webgpu === null ? '偵測中…' : aiState.webgpu ? '支援 WebGPU（較快）' : '不支援 WebGPU，改用 CPU（較慢）' }}</span>
        <span class="badge" :class="{ ok: aiState.status === 'ready', warn: aiState.status === 'loading', bad: aiState.status === 'error' }">{{ statusText }}</span>
        <span v-if="cached" class="badge">已下載約 {{ cached }} MB</span>
      </div>
      <p v-if="aiState.webgpu === false" class="muted small">若想更快，可改用最新版 Chrome 開啟本網站（Android 12 以上多數手機支援 WebGPU）。</p>
      <div v-if="aiState.status === 'loading'" class="bar"><div :style="{ width: totalProgress() + '%' }" /></div>
      <p v-if="aiState.status === 'loading'" class="muted small">{{ totalProgress() }}%　下載中請保持此頁開啟；完成後會存在裝置裡。</p>
      <p v-if="aiState.error" class="err small">{{ aiState.error }}</p>
    </section>

    <div class="models">
      <section v-for="m in MODELS" :key="m.id" class="panel model" :class="{ on: aiState.model === m.id }">
        <h2 class="serif">{{ m.name }}</h2>
        <div class="muted small">{{ m.size }}　·　授權：Apache-2.0（可免費使用）</div>
        <p class="small">{{ m.note }}</p>
        <button class="btn" :class="{ primary: aiState.model !== m.id || aiState.status !== 'ready' }" :disabled="aiState.status === 'loading'" @click="use(m.id)">
          {{ aiState.model === m.id && aiState.status === 'ready' ? '使用中' : aiState.model === m.id ? '載入' : '下載並使用' }}
        </button>
      </section>
    </div>

    <section class="panel try">
      <h2 class="serif">試試看</h2>
      <p class="muted small">本機 AI 會用在：人物介紹翻成中文、搜尋詞翻成日／韓／英文。人名的跨語言轉換由 Wikidata 公開資料自動處理，不需要 AI 也能用。</p>
      <textarea v-model="input" class="textarea" placeholder="輸入一段日文、韓文或英文，翻譯成繁體中文" />
      <div class="row">
        <button class="btn primary" :disabled="!input.trim() || aiState.busy || aiState.status === 'loading'" @click="run">{{ aiState.busy ? '處理中…' : '翻譯成中文' }}</button>
        <button class="btn" :disabled="!input.trim() || aiState.busy || aiState.status === 'loading'" @click="expand">翻成日／韓／英搜尋詞</button>
      </div>
      <div v-if="output" class="out">{{ output }}</div>
    </section>

    <section class="panel">
      <h2 class="serif">管理</h2>
      <div class="row">
        <button class="btn" :disabled="aiState.status !== 'ready'" @click="unload">釋放記憶體</button>
        <button class="btn" @click="remove">刪除已下載的模型</button>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { MODELS, aiExpandQuery, aiState, aiTranslate, cachedSizeMB, deleteModels, detectWebGPU, loadModel, totalProgress, unloadModel } from '../ai'
import { useApp } from '../stores/app'

const app = useApp()
const input = ref('')
const output = ref('')
const cached = ref(0)
const statusText = computed(() => ({ idle: aiState.model ? '已選擇，尚未載入' : '尚未下載模型', loading: '下載／載入中', ready: '已就緒', error: '發生錯誤' } as any)[aiState.status])

onMounted(async () => { await detectWebGPU(); cached.value = await cachedSizeMB() })
async function use(id: string) {
  try { await loadModel(id); app.toast('模型已就緒'); cached.value = await cachedSizeMB() } catch (e: any) { app.toast(e.message, 'error') }
}
async function run() {
  output.value = ''
  try { output.value = await aiTranslate(input.value) } catch (e: any) { app.toast(e.message, 'error') }
}
async function expand() {
  output.value = ''
  try { output.value = (await aiExpandQuery(input.value)).join('　／　') || '（沒有產生結果）' } catch (e: any) { app.toast(e.message, 'error') }
}
async function unload() { await unloadModel(); app.toast('已釋放') }
async function remove() {
  if (!confirm('確定刪除已下載的模型？之後使用需重新下載。')) return
  await deleteModels(); cached.value = await cachedSizeMB(); app.toast('已刪除')
}
</script>

<style scoped>
.st, .try { display: grid; gap: 10px; margin-bottom: 16px; padding: 18px; }
.models { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 14px; margin-bottom: 16px; }
.model { display: grid; gap: 8px; padding: 18px; align-content: start; }
.model.on { border-color: var(--gold); }
h2 { margin: 0; font-weight: 500; font-size: 18px; }
p { margin: 0; }
.small { font-size: 13px; }
.bar { height: 8px; border-radius: 99px; background: var(--bg3); overflow: hidden; }
.bar div { height: 100%; background: var(--gold); transition: width .3s; }
.out { white-space: pre-wrap; line-height: 1.7; border: 1px solid var(--line); border-radius: 12px; padding: 12px; }
.err { color: #f0a399; }
section.panel:last-child { padding: 18px; display: grid; gap: 10px; }
</style>
