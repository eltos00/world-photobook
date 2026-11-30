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
    <div v-if="showLogin" class="login">
      <form class="login-card panel" @submit.prevent="onSubmit">
        <img :src="'icons/logo.svg'" width="64" height="64" alt="" />
        <h1 class="serif">世界寫真館</h1>
        <p v-if="view === 'loading'" class="muted">載入中…</p>
        <template v-else-if="view === 'setup'">
          <p class="muted">第一次使用：請設定存取密碼。<br />之後這台裝置會自動記住登入，不需要電子郵件。</p>
          <input v-model="pw" class="input" type="password" autocomplete="new-password" placeholder="存取密碼（至少 8 字元）" required minlength="8" />
          <input v-model="pw2" class="input" type="password" autocomplete="new-password" placeholder="再輸入一次" required minlength="8" />
          <p v-if="loginErr" class="err">{{ loginErr }}</p>
          <button class="btn primary" style="width:100%" :disabled="busy">{{ busy ? '設定中…' : '設定並開始使用' }}</button>
        </template>
        <template v-else-if="view === 'code'">
          <p>請抄下或截圖保存<b>救援碼</b>，忘記存取密碼時用它重設。<br /><span class="muted">救援碼只會顯示這一次。</span></p>
          <div class="code serif">{{ recoveryCode }}</div>
          <button type="button" class="btn small" @click="copyCode">複製救援碼</button>
          <label class="ack"><input v-model="saved" type="checkbox" /> 我已保存救援碼</label>
          <p v-if="loginErr" class="err">{{ loginErr }}</p>
          <button class="btn primary" style="width:100%" :disabled="!saved || busy">{{ busy ? '登入中…' : '進入世界寫真館' }}</button>
        </template>
        <template v-else-if="view === 'login'">
          <p class="muted">請輸入存取密碼</p>
          <input v-model="pw" class="input" type="password" autocomplete="current-password" placeholder="存取密碼" required />
          <p v-if="loginErr" class="err">{{ loginErr }}</p>
          <p v-if="info" class="ok">{{ info }}</p>
          <button class="btn primary" style="width:100%" :disabled="busy">{{ busy ? '登入中…' : '登入' }}</button>
          <button type="button" class="btn ghost small" @click="go('reset')">忘記密碼？用救援碼重設</button>
        </template>
        <template v-else-if="view === 'reset'">
          <p class="muted">輸入設定時保存的救援碼，並設定新的存取密碼。</p>
          <input v-model="code" class="input" type="text" autocapitalize="characters" autocomplete="off" placeholder="救援碼（XXXX-XXXX-XXXX-XXXX）" required />
          <input v-model="pw" class="input" type="password" autocomplete="new-password" placeholder="新存取密碼（至少 8 字元）" required minlength="8" />
          <input v-model="pw2" class="input" type="password" autocomplete="new-password" placeholder="再輸入一次" required minlength="8" />
          <p v-if="loginErr" class="err">{{ loginErr }}</p>
          <button class="btn primary" style="width:100%" :disabled="busy">{{ busy ? '處理中…' : '重設並登入' }}</button>
          <button type="button" class="btn ghost small" @click="go('login')">返回登入</button>
        </template>
        <template v-else>
          <p>目前登入的帳號（{{ authState.email }}）不是世界寫真館的擁有者。</p>
          <button type="button" class="btn primary small" @click="logout">登出並改用存取密碼</button>
        </template>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, type RouteLocationNormalizedLoaded } from 'vue-router'
import TopNav from './components/TopNav.vue'
import Icon from './components/Icon.vue'
import { useApp } from './stores/app'
import { authState, get, refreshAuth } from './api'
import { sb, SUPABASE_URL, SUPABASE_KEY } from './sb'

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
const pw2 = ref('')
const code = ref('')
const recoveryCode = ref('')
const saved = ref(false)
const loginErr = ref('')
const info = ref('')
const busy = ref(false)
const ownerEmail = ref('')
type View = 'loading' | 'setup' | 'code' | 'login' | 'reset' | 'other'
const view = ref<View>('loading')
const showLogin = computed(() => view.value === 'code' || (authState.ready && authState.needLogin) || (!authState.ready && view.value !== 'loading'))
function go(v: View) { view.value = v; loginErr.value = ''; info.value = ''; pw.value = ''; pw2.value = '' }

// 免電子郵件的擁有者登入服務（不需要登入即可呼叫，只回傳是否已設定與擁有者帳號）
async function authApi(action: string, body: any = {}) {
  const r = await fetch(`${SUPABASE_URL}/functions/v1/wp-auth`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY }, body: JSON.stringify({ action, ...body }) })
  const j = await r.json().catch(() => ({ error: `連線失敗（${r.status}）` }))
  if (j.error) throw new Error(j.error)
  return j
}
async function signIn(password: string) {
  const { error } = await sb.auth.signInWithPassword({ email: ownerEmail.value, password })
  if (error) throw new Error(/Invalid login/i.test(error.message) ? '存取密碼錯誤' : error.message)
  if (await refreshAuth()) await boot()
  else view.value = 'other'
}
async function onSubmit() {
  loginErr.value = ''; info.value = ''
  if ((view.value === 'setup' || view.value === 'reset') && pw.value !== pw2.value) { loginErr.value = '兩次輸入的密碼不一致'; return }
  busy.value = true
  try {
    if (view.value === 'setup') {
      const r = await authApi('setup', { password: pw.value })
      ownerEmail.value = r.email; recoveryCode.value = r.recovery_code; saved.value = false
      view.value = 'code'
    } else if (view.value === 'code') {
      await signIn(pw.value); recoveryCode.value = ''; pw.value = ''; pw2.value = ''
    } else if (view.value === 'login') {
      await signIn(pw.value); pw.value = ''
    } else if (view.value === 'reset') {
      const r = await authApi('reset', { recovery_code: code.value, password: pw.value })
      ownerEmail.value = r.email || ownerEmail.value
      await signIn(pw.value); pw.value = ''; pw2.value = ''; code.value = ''
      app.toast('已重設存取密碼並登入')
    }
  } catch (e: any) { loginErr.value = e.message } finally { busy.value = false }
}
async function copyCode() {
  try { await navigator.clipboard.writeText(recoveryCode.value); app.toast('已複製救援碼') } catch { app.toast('請長按救援碼手動複製') }
}
async function logout() { await sb.auth.signOut(); authState.email = ''; authState.needLogin = true; authState.isOwner = false; await decideView() }
async function decideView() {
  try {
    const st = await authApi('info')
    ownerEmail.value = st.email || ''
    if (authState.email && !authState.isOwner && st.has_owner) view.value = 'other'
    else view.value = st.has_owner ? 'login' : 'setup'
  } catch (e: any) { view.value = 'login'; loginErr.value = e.message }
}
async function boot() {
  await get('/dictionary').catch(() => {})
  await Promise.all([app.loadMeta(), app.loadSettings()])
}
onMounted(async () => {
  // 已登入的裝置直接進入（Supabase 會自動保存並更新登入狀態）
  if (await refreshAuth()) { await boot(); return }
  if (authState.email) await sb.auth.signOut().catch(() => {}) // 其他應用程式的帳號不保留在本站
  authState.email = ''
  await decideView()
  sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') { authState.needLogin = true; authState.isOwner = false; authState.email = '' } })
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
.login-card .code { font-size: 22px; letter-spacing: .12em; padding: 12px 16px; border: 1px dashed var(--gold, #c9a96a); border-radius: 12px; user-select: all; word-break: break-all; }
.login-card .ack { display: flex; gap: 8px; align-items: center; font-size: 14px; }
.err { color: #f0a399; font-size: 13px; }
.ok { color: #a8dbb4; font-size: 13px; }
</style>
