<template>
  <div class="page">
    <Hero :items="data?.hero || []" />
    <div v-if="data && !data.hero.length && empty" class="welcome panel">
      <div class="eyebrow">WELCOME</div>
      <h1 class="serif">歡迎來到世界寫真館</h1>
      <p class="muted">不需要認識任何女星，也不用輸入人名。按下「開始全球探索」，系統會在雲端從合法公開來源自動發現各國成年公眾人物與公開授權相簿，結果會陸續出現在首頁。</p>
      <div class="row"><router-link to="/discovery" class="btn primary"><Icon name="globe" :size="16" />開始全球探索</router-link></div>
    </div>
    <router-link v-if="job" to="/discovery" class="jobbar panel">
      <span class="dot" :class="job.status" />
      <span><b>{{ job.status === 'running' ? '全球探索進行中' : job.status === 'paused' ? '全球探索已暫停' : '探索排隊中' }}</b>
        <span class="muted"> · {{ app.countryName(job.current_country) || '準備中' }} · 新增相簿 {{ job.stats?.albums_new || 0 }} · 新人物 {{ job.stats?.people_new || 0 }} · 新照片 {{ job.stats?.photos_new || 0 }}</span></span>
      <span class="spacer" /><span class="gold small">查看進度 ›</span>
    </router-link>
    <router-link v-if="queued" to="/check" class="jobbar panel">
      <span class="dot paused" />
      <span><b>{{ queued }} 張新照片等你審核</b><span class="muted"> · 找到的照片中，不確定的都放在待審核區，由你判定後才會顯示</span></span>
      <span class="spacer" /><span class="gold small">前往審核 ›</span>
    </router-link>
    <router-link v-if="!job && data && !empty" to="/discovery" class="explore-cta"><Icon name="globe" :size="18" /> 開始全球探索 <span class="muted">· 自動發現新人物與公開相簿</span></router-link>
    <section v-if="data?.photobooks?.length" class="shelf">
      <div class="head"><div><div class="eyebrow">VIRTUAL PHOTOBOOKS</div><h2 class="serif">系統虛擬寫真集</h2></div><router-link to="/photobooks" class="more gold">查看全部 ›</router-link></div>
      <div class="track"><PhotobookCard v-for="b in data.photobooks" :key="b.id" :b="b" /></div>
    </section>
    <div class="cats chips">
      <router-link v-for="c in mainCats" :key="c.key" :to="`/browse?category=${c.key}`" class="chip">{{ c.zh }}</router-link>
      <router-link to="/browse" class="chip">全部類型</router-link>
    </div>
    <template v-for="s in data?.sections || []" :key="s.key">
      <Shelf :title="s.title" :items="s.items" :to="linkFor(s)" :show-empty="['bikini','lingerie','followed'].includes(s.key) && !!data?.hero.length"
             :empty-text="s.key === 'followed' ? '尚未追蹤任何女星，可在人物頁按「追蹤」。' : '此專區尚無寫真'" />
    </template>
    <div v-if="loading" class="muted" style="padding:40px;text-align:center">載入中…</div>
  </div>
</template>
<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onMounted, ref } from 'vue'
import Hero from '../components/Hero.vue'
import Shelf from '../components/Shelf.vue'
import Icon from '../components/Icon.vue'
import PhotobookCard from '../components/PhotobookCard.vue'
import { get } from '../api'
import { useApp } from '../stores/app'
defineOptions({ name: 'Home' })
const app = useApp()
const data = ref<any>(null)
const loading = ref(true)
const empty = computed(() => (data.value?.sections || []).every((s: any) => !s.items.length))
const mainCats = computed(() => (app.meta?.categories || []).filter(c => ['bikini', 'swimsuit', 'lingerie', 'gravure', 'beach', 'fashion', 'cheerleader', 'race_queen', 'magazine'].includes(c.key)))
function linkFor(s: any) {
  const l = s.link || {}
  if (l.history) return '/history'
  if (l.explore) return `/explore?mode=${l.explore}`
  return { path: '/browse', query: l }
}
let lastLoad = 0
async function load() {
  loading.value = true
  try { data.value = await get('/home'); lastLoad = Date.now() } finally { loading.value = false }
}
const job = ref<any>(null)
const queued = ref(0)
get('/check/count').then((r: any) => { queued.value = r.count || 0 }).catch(() => {})
async function loadJob() {
  try {
    const d = await get('/discovery')
    const prev = job.value?.stats?.albums_new
    job.value = d.jobs.find((j: any) => ['running', 'paused', 'queued'].includes(j.status)) || null
    if (job.value && prev !== undefined && job.value.stats?.albums_new !== prev) load()
  } catch { /* 略過 */ }
}
let jt = 0
onMounted(() => { load(); loadJob(); jt = window.setInterval(loadJob, 15000) })
onBeforeUnmount(() => clearInterval(jt))
onActivated(() => { if (Date.now() - lastLoad > 60000) load() })
</script>
<style scoped>
.welcome { margin: 18px 0; padding: 30px; display: grid; gap: 12px; }
.welcome h1 { margin: 0; font-weight: 500; }
.welcome p { margin: 0; max-width: 680px; }
.cats { margin-top: 22px; }
.jobbar { display: flex; align-items: center; gap: 10px; margin-top: 16px; padding: 12px 16px; font-size: 14px; flex-wrap: wrap; }
.dot { width: 9px; height: 9px; border-radius: 50%; background: var(--muted); }
.dot.running { background: var(--gold); animation: blink 1.4s infinite; }
@keyframes blink { 50% { opacity: .3 } }
.explore-cta { display: flex; align-items: center; gap: 8px; margin-top: 16px; padding: 12px 16px; border: 1px dashed var(--line-strong); border-radius: 14px; color: var(--gold); flex-wrap: wrap; }
.shelf { margin: 30px 0 8px; }
.head { display: flex; align-items: flex-end; justify-content: space-between; margin-bottom: 14px; }
.head h2 { margin: 2px 0 0; font-weight: 500; font-size: clamp(19px, 2vw, 24px); }
.more { font-size: 13px; }
.track { display: grid; grid-auto-flow: column; grid-auto-columns: clamp(140px, 13vw, 190px); gap: 18px; overflow-x: auto; padding: 0 0 6px 10px; }
.small { font-size: 13px; }
</style>
