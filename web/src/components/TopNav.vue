<template>
  <header class="top">
    <div class="inner">
      <router-link to="/" class="logo" aria-label="世界寫真館首頁">
        <img :src="'icons/logo.svg'" width="34" height="34" alt="" />
        <span class="brand">
          <b>世界寫真館</b>
          <small>WORLD PHOTOBOOK</small>
        </span>
      </router-link>
      <form class="search" @submit.prevent="go">
        <Icon name="search" :size="18" />
        <input v-model="q" type="search" placeholder="搜尋女星、相簿、類型或自然語言…" enterkeyhint="search" />
      </form>
      <div class="selects hide-mobile">
        <select class="sel" :value="''" @change="pickCountry(($event.target as HTMLSelectElement).value)" aria-label="國家選擇">
          <option value="">國家／地區</option>
          <optgroup label="區域">
            <option v-for="g in app.meta?.groups || []" :key="g.key" :value="g.key">{{ g.zh }}</option>
          </optgroup>
          <optgroup label="國家">
            <option v-for="c in app.meta?.countries || []" :key="c.key" :value="c.key">{{ c.zh }}</option>
          </optgroup>
        </select>
        <select class="sel" :value="''" @change="pickCategory(($event.target as HTMLSelectElement).value)" aria-label="寫真類型">
          <option value="">寫真類型</option>
          <option v-for="c in app.meta?.categories || []" :key="c.key" :value="c.key">{{ c.zh }}</option>
        </select>
      </div>
      <nav class="links hide-mobile">
        <router-link to="/people" class="btn small">人物</router-link>
        <router-link to="/agent" class="btn small primary" title="AI 探索助手"><Icon name="sparkle" :size="16" />AI 探索</router-link>
        <router-link to="/discovery" class="btn small" title="全球探索"><Icon name="globe" :size="16" />全球探索</router-link>
        <router-link to="/photos" class="icon-btn" title="攝影作品瀑布流"><Icon name="masonry" /></router-link>
        <router-link to="/explore" class="icon-btn" title="隨機探索"><Icon name="compass" /></router-link>
        <router-link to="/manga" class="icon-btn" aria-label="漫畫" title="漫畫"><Icon name="book" /></router-link>
        <router-link to="/favorites" class="icon-btn" title="收藏"><Icon name="heart" /></router-link>
        <router-link to="/ai-album" class="icon-btn" title="AI 超高清相簿"><Icon name="sparkle" /></router-link>
        <router-link to="/sources" class="icon-btn" title="來源管理"><Icon name="database" /></router-link>
        <router-link to="/settings" class="icon-btn" title="設定"><Icon name="settings" /></router-link>
      </nav>
      <router-link to="/settings" class="icon-btn only-mobile" aria-label="設定"><Icon name="settings" /></router-link>
      <button v-if="app.privateMode" class="badge warn priv" title="私人瀏覽中" @click="app.setPrivate(false)"><Icon name="eyeOff" :size="13" />私人</button>
    </div>
    <div class="quick chips">
      <router-link to="/search" class="chip">搜尋</router-link>
      <router-link to="/photos" class="chip">照片牆</router-link>
      <router-link v-for="c in quick" :key="c.label" :to="c.to" class="chip" :class="{ on: isActive(c.to) }">{{ c.label }}</router-link>
    </div>
  </header>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Icon from './Icon.vue'
import { useApp } from '../stores/app'

const app = useApp()
const router = useRouter()
const route = useRoute()
const q = ref('')
watch(() => route.query.q, v => { if (route.name === 'search') q.value = String(v || '') }, { immediate: true })

const quick = [
  { label: '比基尼', to: '/browse?category=bikini' },
  { label: '泳裝', to: '/browse?category=swimsuit' },
  { label: '內衣品牌', to: '/browse?category=lingerie' },
  { label: '日本', to: '/browse?country=jp' },
  { label: '韓國', to: '/browse?country=kr' },
  { label: '台灣', to: '/browse?country=tw' },
  { label: '歐美', to: '/browse?country=western' },
  { label: '東南亞', to: '/browse?country=sea' },
  { label: '日系偶像', to: '/browse?category=gravure' },
  { label: '啦啦隊', to: '/browse?category=cheerleader' },
  { label: '賽車模特兒', to: '/browse?category=race_queen' },
  { label: '時尚攝影', to: '/browse?category=fashion' },
  { label: '虛擬寫真集', to: '/photobooks' },
  { label: '人物', to: '/people' },
]
const isActive = (to: string) => route.fullPath === to

function go() {
  const v = q.value.trim()
  router.push({ name: 'search', query: v ? { q: v } : {} })
}
function pickCountry(v: string) { if (v) router.push({ name: 'browse', query: { country: v } }) }
function pickCategory(v: string) { if (v) router.push({ name: 'browse', query: { category: v } }) }
</script>

<style scoped>
.top { position: sticky; top: 0; z-index: 30; background: var(--glass-strong); backdrop-filter: blur(22px) saturate(1.2);
  border-bottom: 1px solid var(--line); padding-top: env(safe-area-inset-top); }
.inner { display: flex; align-items: center; gap: 14px; padding: 10px clamp(12px, 3vw, 40px); max-width: 1680px; margin: 0 auto; }
.logo { display: flex; align-items: center; gap: 10px; flex-shrink: 0; }
.brand { display: grid; line-height: 1.1; }
.brand b { font-size: 18px; letter-spacing: .18em; font-weight: 600; }
.brand small { font-size: 9px; letter-spacing: .38em; color: var(--gold); font-family: system-ui, sans-serif; }
.search { flex: 1; display: flex; align-items: center; gap: 8px; min-height: 42px; padding: 0 16px; border-radius: 999px;
  border: 1px solid var(--line); background: var(--bg2); color: var(--muted); max-width: 640px; transition: border-color .2s; }
.search:focus-within { border-color: var(--gold); }
.search input { flex: 1; border: 0; outline: 0; background: transparent; min-width: 0; color: var(--text); }
.selects { display: flex; gap: 8px; }
.sel { min-height: 40px; border-radius: 999px; border: 1px solid var(--line); background: var(--bg2); padding: 0 12px; color: var(--text); cursor: pointer; }
.links { display: flex; gap: 8px; margin-left: auto; }
.priv { cursor: pointer; }
.quick { padding: 0 clamp(12px, 3vw, 40px) 10px; max-width: 1680px; margin: 0 auto; }
.quick .chip { padding: 4px 12px; font-size: 12.5px; }
@media (max-width: 760px) {
  .brand small { display: none; }
  .brand b { font-size: 15px; letter-spacing: .1em; }
  .inner { gap: 10px; padding: 8px 12px; }
  .logo img { width: 30px; height: 30px; }
}
@media (max-width: 420px) { .brand { display: none; } }
</style>
