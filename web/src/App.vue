<template>
  <div class="shell" :class="{ immersive: route.meta.immersive }">
    <TopNav v-if="!route.meta.immersive && authState.isOwner" />
    <main v-if="authState.isOwner" class="main">
      <router-view v-slot="{ Component }">
        <keep-alive :include="['Home', 'Browse', 'Search', 'Explore', 'Favorites', 'People']" :max="8">
          <component :is="Component" :key="keyFor(route)" />
        </keep-alive>
      </router-view>
    </main>
    <nav v-if="!route.meta.immersive && authState.isOwner" class="bottom only-mobile">
      <router-link v-for="t in tabs" :key="t.to" :to="t.to" class="tab" :class="{ on: isOn(t.to) }">
        <Icon :name="t.icon" :size="22" :filled="t.icon === 'heart' && isOn(t.to)" />
        <span>{{ t.label }}</span>
      </router-link>
    </nav>
    <transition-group name="fade" tag="div" class="toasts">
      <div v-for="t in app.toasts" :key="t.id" class="toast" :class="t.kind">{{ t.text }}</div>
    </transition-group>
    <div v-if="authState.needLogin && authState.ready" class="login">
      <form class="login-card panel" @submit.prevent="submit">
        <img :src="'icons/logo.svg'" width="64" height="64" alt="" />
        <h1 class="serif">世界寫真館</h1>
        <template v-if="!authState.email">
          <p class="muted">{{ mode === 'login' ? '請登入你的私人帳號' : '建立帳號（第一個帳號會成為唯一擁有者）' }}</p>
          <input v-model="email" class="input" type="email" autocomplete="email" placeholder="電子郵件" required />
          <input v-model="pw" class="input" type="password" :autocomplete="mode === 'login' ? 'current-password' : 'new-password'" placeholder="密碼（至少 8 字元）" required minlength="8" />
          <p v-if="loginErr" class="err">{{ loginErr }}</p>
          <p v-if="info" class="ok">{{ info }}</p>
          <button class="btn primary" style="width:100%" :disabled="busy">{{ busy ? '處理中…' : mode === 'login' ? '登入' : '建立帳號' }}</button>
          <button type="button" class="btn ghost small" @click="mode = mode === 'login' ? 'signup' : 'login'; loginErr = ''">{{ mode === 'login' ? '第一次使用？建立帳號' : '已有帳號？登入' }}</button>
        </template>
        <template v-else-if="!authState.hasOwner">
          <p>目前登入：<b>{{ authState.email }}</b></p>
          <p class="muted">世界寫真館尚未設定擁有者。設定後，只有這個帳號能讀取與管理所有資料。</p>
          <p v-if="loginErr" class="err">{{ loginErr }}</p>
          <button class="btn primary" style="width:100%" type="button" @click="claim">設定此帳號為擁有者並開始使用</button>
          <button type="button" class="btn ghost small" @click="logout">改用其他帳號</button>
        </template>
        <template v-else>
          <p>目前登入：<b>{{ authState.email }}</b></p>
          <p class="err">此帳號不是世界寫真館的擁有者，無法存取。</p>
          <button type="button" class="btn small" @click="logout">登出</button>
        </template>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute, type RouteLocationNormalizedLoaded } from 'vue-router'
import TopNav from './components/TopNav.vue'
import Icon from './components/Icon.vue'
import { useApp } from './stores/app'
import { authState, get, refreshAuth } from './api'
import { sb } from './sb'

const app = useApp()
const route = useRoute()
const tabs = [
  { to: '/', icon: 'home', label: '首頁' },
  { to: '/explore', icon: 'compass', label: '探索' },
  { to: '/search', icon: 'search', label: '搜尋' },
  { to: '/favorites', icon: 'heart', label: '收藏' },
  { to: '/settings', icon: 'settings', label: '設定' },
]
const isOn = (to: string) => (to === '/' ? route.path === '/' : route.path.startsWith(to))
// 列表頁以路徑區分快取；同頁不同查詢參數由頁面自行監聽，不會重新整頁載入
const keyFor = (r: RouteLocationNormalizedLoaded) => (r.name === 'browse' || r.name === 'search' ? String(r.name) : r.fullPath)

const pw = ref('')
const email = ref('')
const mode = ref<'login' | 'signup'>('login')
const loginErr = ref('')
const info = ref('')
const busy = ref(false)
async function submit() {
  loginErr.value = ''; info.value = ''; busy.value = true
  try {
    if (mode.value === 'login') {
      const { error } = await sb.auth.signInWithPassword({ email: email.value, password: pw.value })
      if (error) throw error
    } else {
      const { data, error } = await sb.auth.signUp({ email: email.value, password: pw.value })
      if (error) throw error
      if (!data.session) { info.value = '已寄出確認信，請到信箱點選連結後再回來登入。'; mode.value = 'login'; return }
    }
    if (await refreshAuth()) await boot()
  } catch (e: any) {
    loginErr.value = /Invalid login/.test(e.message) ? '電子郵件或密碼錯誤' : /not confirmed/i.test(e.message) ? '電子郵件尚未確認，請先到信箱點選確認連結' : e.message
  } finally { busy.value = false }
}
async function claim() {
  const { data, error } = await sb.rpc('wp_claim_owner')
  if (error || !data) { loginErr.value = error?.message || '已有其他擁有者'; await refreshAuth(); return }
  if (await refreshAuth()) await boot()
}
async function logout() { await sb.auth.signOut(); authState.email = ''; authState.needLogin = true }
async function boot() {
  await get('/dictionary').catch(() => {})
  await Promise.all([app.loadMeta(), app.loadSettings()])
}
onMounted(async () => {
  if (await refreshAuth()) await boot()
  sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') { authState.needLogin = true; authState.email = '' } })
})
</script>

<style scoped>
.shell { min-height: 100vh; min-height: 100dvh; }
.main { padding-top: 0; }
.bottom {
  position: fixed; left: 0; right: 0; bottom: 0; z-index: 40; display: grid; grid-template-columns: repeat(5, 1fr);
  padding: 6px 6px calc(6px + env(safe-area-inset-bottom)); background: var(--glass-strong); backdrop-filter: blur(20px);
  border-top: 1px solid var(--line);
}
.tab { display: grid; justify-items: center; gap: 2px; padding: 6px 0; color: var(--muted); font-size: 11px; min-height: 52px; }
.tab.on { color: var(--gold); }
.toasts { position: fixed; z-index: 100; left: 50%; transform: translateX(-50%); bottom: calc(90px + env(safe-area-inset-bottom)); display: grid; gap: 8px; }
.toast { background: var(--glass-strong); border: 1px solid var(--line-strong); padding: 10px 18px; border-radius: 999px; backdrop-filter: blur(14px);
  box-shadow: var(--shadow); font-size: 14px; white-space: nowrap; }
.toast.error { border-color: rgba(212, 87, 74, .7); color: #f3b0a7; }
@media (min-width: 761px) { .toasts { bottom: 30px; } }
.login { position: fixed; inset: 0; z-index: 200; display: grid; place-items: center; background: radial-gradient(ellipse at top, #1d1913, var(--bg) 60%); padding: 20px; }
.login-card { width: min(380px, 100%); display: grid; gap: 14px; justify-items: center; text-align: center; padding: 34px 28px; }
.login-card h1 { margin: 0; letter-spacing: .2em; font-weight: 500; }
.login-card p { margin: 0; }
.err { color: #f0a399; font-size: 13px; }
.ok { color: #a8dbb4; font-size: 13px; }
</style>
