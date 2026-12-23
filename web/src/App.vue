<template>
  <SharedImages v-if="androidNative" />
  <div class="shell" :style="{ '--top-height': gallery.topHeight.value + 'px' }" :class="{ immersive: route.meta.immersive, 'gallery-mode': gallery.canHide.value || gallery.hidden.value, 'gallery-hidden': gallery.hidden.value }">
    <div v-if="!route.meta.immersive && authState.isOwner" class="top-space">
      <div ref="top" class="gallery-top" :inert="gallery.hidden.value || activePhotoViewers > 0"><TopNav /></div>
    </div>
    <header v-else-if="localAccess && !route.meta.immersive" class="guest-header">
      <router-link to="/people" class="gold serif">世界寫真館</router-link>
      <router-link to="/device-albums" class="btn small">本機相簿</router-link>
      <router-link to="/manga" class="btn small">漫畫</router-link>
      <router-link to="/favorites" class="btn small">收藏</router-link>
      <router-link v-if="androidNative" to="/backup" class="btn small">備份</router-link>
      <router-link :to="{path:'/',query:{login:'1'}}" class="btn small">登入</router-link>
    </header>
    <main v-if="authState.isOwner || localAccess" ref="main" class="main" @click="gallery.wake" @touchstart.passive="gallery.begin" @touchmove.passive="gallery.move" @wheel.passive="gallery.wheel">
      <router-view v-slot="{ Component }">
        <keep-alive :key="catalogOwner" :include="['Home', 'Browse', 'Search', 'Explore', 'Favorites', 'People', 'Photos', 'Brave', 'Agent', 'Discovery', 'Person', 'History', 'Photobooks', 'CatalogDirectory']" :max="16">
          <component :is="Component" :key="keyFor(route)" />
        </keep-alive>
      </router-view>
    </main>
    <nav v-if="!route.meta.immersive && (authState.isOwner || androidNative)" class="bottom site-bottom only-mobile" :inert="gallery.hidden.value || activePhotoViewers > 0">
      <router-link v-for="t in tabs" :key="t.to" :to="(t.to === '/browse' || t.to === '/people' && isOn(t.to) ? t.to : lastPath[t.to]) || t.to" class="tab" :class="{ on: isOn(t.to) }">
        <Icon :name="t.icon" :size="22" :filled="t.icon === 'heart' && isOn(t.to)" />
        <span>{{ t.label }}</span>
      </router-link>
    </nav>
    <button v-if="gallery.hidden.value && !activePhotoViewers" class="gallery-wake" aria-label="顯示照片集操作介面" @click="gallery.show"><span /></button>
    <div v-show="!gallery.hidden.value && !activePhotoViewers && !route.meta.immersive"><InstallPrompt /><GlobalSearchStatus /></div>
    <div v-if="pwaState.needRefresh && !pwaState.dismissed && !gallery.hidden.value && !activePhotoViewers && !route.meta.immersive" class="update-bar"><span>有新版本可用</span><button class="btn primary small" @click="applyUpdate" :disabled="pwaState.checking || pwaState.updating">{{ pwaState.updating ? '更新中…' : '更新' }}</button><button class="btn ghost small" @click="pwaState.dismissed = true">稍後</button></div>
    <transition-group v-show="!gallery.hidden.value && !activePhotoViewers && !route.meta.immersive" name="fade" tag="div" class="toasts">
      <div v-for="t in app.toasts" :key="t.id" class="toast" :class="t.kind">{{ t.text }}</div>
    </transition-group>
    <div v-if="(authState.needLogin && authState.ready && !localAccess) || recovering" class="login">
      <form class="login-card panel" @submit.prevent="recovering ? setNewPassword() : submit()">
        <img :src="'icons/logo.svg'" width="64" height="64" alt="" />
        <h1 class="serif">世界寫真館</h1>
        <router-link v-if="!recovering" to="/people" class="btn small">瀏覽人物圖鑑</router-link>
        <template v-if="recovering">
          <p class="muted">請設定新密碼{{ authState.email ? `（${authState.email}）` : '' }}</p>
          <input v-model="pw" class="input" type="password" autocomplete="new-password" placeholder="新密碼（至少 8 字元）" required minlength="8" />
          <input v-model="pw2" class="input" type="password" autocomplete="new-password" placeholder="再輸入一次新密碼" required minlength="8" />
          <p v-if="loginErr" class="err">{{ loginErr }}</p>
          <button class="btn primary" style="width:100%" :disabled="busy">{{ busy ? '處理中…' : '儲存新密碼並登入' }}</button>
        </template>
        <template v-else-if="!authState.email && mode === 'forgot'">
          <p class="muted">輸入註冊時的電子郵件，我們會寄出重設密碼的驗證碼。</p>
          <input v-model="email" class="input" type="email" autocomplete="email" placeholder="電子郵件" required />
          <p v-if="loginErr" class="err">{{ loginErr }}</p>
          <p v-if="info" class="ok">{{ info }}</p>
          <button class="btn primary" style="width:100%" :disabled="busy || cooldown > 0">{{ busy ? '寄送中…' : cooldown > 0 ? `請稍候 ${cooldown} 秒再寄` : '寄送重設密碼信' }}</button>
          <button type="button" class="btn ghost small" @click="toVerify">我已經收到驗證碼</button>
          <button type="button" class="btn ghost small" @click="switchMode('login')">返回登入</button>
        </template>
        <template v-else-if="!authState.email && mode === 'verify'">
          <p class="muted">請輸入信中的 6 位數驗證碼，並設定新密碼。</p>
          <input v-model="email" class="input" type="email" autocomplete="email" placeholder="電子郵件" required />
          <input v-model="otp" class="input otp" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="10" placeholder="6 位數驗證碼" required />
          <input v-model="pw" class="input" type="password" autocomplete="new-password" placeholder="新密碼（至少 8 字元）" required minlength="8" />
          <input v-model="pw2" class="input" type="password" autocomplete="new-password" placeholder="再輸入一次新密碼" required minlength="8" />
          <p v-if="loginErr" class="err">{{ loginErr }}</p>
          <p v-if="info" class="ok">{{ info }}</p>
          <button class="btn primary" style="width:100%" :disabled="busy">{{ busy ? '處理中…' : '重設密碼並登入' }}</button>
          <button type="button" class="btn ghost small" :disabled="busy || cooldown > 0" @click="resend">{{ cooldown > 0 ? `${cooldown} 秒後可重新寄送` : '重新寄送驗證碼' }}</button>
          <button type="button" class="btn ghost small" @click="switchMode('login')">返回登入</button>
        </template>
        <template v-else-if="!authState.email">
          <p class="muted">{{ mode === 'login' ? '請登入你的私人帳號' : '建立帳號（第一個帳號會成為唯一擁有者）' }}</p>
          <input v-model="email" class="input" type="email" autocomplete="email" placeholder="電子郵件" required />
          <input v-model="pw" class="input" type="password" :autocomplete="mode === 'login' ? 'current-password' : 'new-password'"
            :placeholder="mode === 'login' ? '密碼' : '密碼（至少 8 字元）'" required :minlength="mode === 'login' ? 6 : 8" />
          <p v-if="loginErr" class="err">{{ loginErr }}</p>
          <p v-if="info" class="ok">{{ info }}</p>
          <button class="btn primary" style="width:100%" :disabled="busy">{{ busy ? '處理中…' : mode === 'login' ? '登入' : '建立帳號' }}</button>
          <button v-if="mode === 'login'" type="button" class="btn ghost small" @click="switchMode('forgot')">忘記密碼？</button>
          <button type="button" class="btn ghost small" @click="switchMode(mode === 'login' ? 'signup' : 'login')">{{ mode === 'login' ? '第一次使用？建立帳號' : '已有帳號？登入' }}</button>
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
      <div v-if="dupEmail" class="dup-mask" @click.self="dupEmail = ''">
        <div class="dup-card panel" role="alertdialog" aria-modal="true">
          <h2 class="serif">此信箱已經註冊過</h2>
          <p><b>{{ dupEmail }}</b> 已經有帳號了，不需要再註冊一次。</p>
          <p class="muted">請直接用原本的密碼登入；忘記密碼的話可以寄送重設信。</p>
          <button type="button" class="btn primary" style="width:100%" @click="dupGo('login')">前往登入</button>
          <button type="button" class="btn small" style="width:100%" @click="dupGo('forgot')">忘記密碼</button>
          <button type="button" class="btn ghost small" @click="dupEmail = ''">改用其他信箱</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { androidNative, listenAndroidBack, nativePhotobook } from './android/platform'
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter, type RouteLocationNormalizedLoaded } from 'vue-router'
import SharedImages from './manga/SharedImages.vue'
import TopNav from './components/TopNav.vue'
import Icon from './components/Icon.vue'
import InstallPrompt from './components/InstallPrompt.vue'
import GlobalSearchStatus from './components/GlobalSearchStatus.vue'
import { applyUpdate, pwaState } from './pwa'
import { useApp } from './stores/app'
import { authState, get, refreshAuth } from './api'
import { sb } from './sb'
import { authHash } from './authhash'
import { activePhotoViewers } from './photo-browsing/fullscreen'
import { useGalleryChrome } from './photo-browsing/gallery'
import { allowLocalCatalog, catalogOwner } from './people-catalog/store'

const app = useApp()
const route = useRoute()
const offline = ref(!navigator.onLine)
const router = useRouter()
const localAccess = computed(() => ['people', 'catalog-person', 'catalog-manage', 'favorites', 'device-albums', 'device-album', 'manga', 'manga-book', 'manga-reader', 'backup'].includes(String(route.name)))
function syncCatalogScope() {
  catalogOwner.value = (authState.isOwner || offline.value ? allowLocalCatalog(authState.isOwner,androidNative?authState.userId:'') : '') || 'guest'
}
watch(() => authState.isOwner,syncCatalogScope,{immediate:true,flush:'sync'})
function syncNetwork() {
  offline.value = !navigator.onLine
  syncCatalogScope()
}
const main = ref<HTMLElement>()
const top = ref<HTMLElement>()
const gallery = useGalleryChrome(route, main, top)
const tabs = [
  { to: '/', icon: 'home', label: '首頁' },
  { to: '/agent', icon: 'sparkle', label: '探索' },
  { to: '/people', icon: 'user', label: '人物' },
  { to: '/browse', icon: 'masonry', label: '相簿' },
  { to: '/manga', icon: 'book', label: '漫畫' },
  { to: '/favorites', icon: 'heart', label: '收藏' },
]
const isOn = (to: string) => (to === '/' ? route.path === '/' : route.path.startsWith(to))
// 列表頁以路徑區分快取；同頁不同查詢參數由頁面自行監聽，不會重新整頁載入
const keyFor = (r: RouteLocationNormalizedLoaded) => {
  // 相簿以 id 區分檢視器。翻到下一張只更新網址的 i，須保留目前的檢視器與返回紀錄。
  if (r.name === 'viewer' || r.name === 'manga-book') return r.path
  const name = String(r.name)
  return ['browse', 'search', 'brave', 'agent', 'discovery', 'photos'].includes(name) ? name : r.fullPath
}
// 每個分頁記住最後停留的網址（含搜尋字），切到別頁再按回來時回到原本的搜尋結果
const lastPath = reactive<Record<string, string>>(JSON.parse(sessionStorage.getItem('wp-last-path') || '{}'))
watch(() => route.fullPath, (p) => {
  const t = tabs.find((x) => (x.to === '/' ? route.path === '/' : (route.path === x.to || route.path.startsWith(x.to + '/'))))
  if (t && t.to !== '/' && !route.meta.immersive) { lastPath[t.to] = p; sessionStorage.setItem('wp-last-path', JSON.stringify(lastPath)) }
}, { immediate: true })

const pw = ref('')
const pw2 = ref('')
const email = ref('')
const mode = ref<'login' | 'signup' | 'forgot' | 'verify'>('login')
const otp = ref('')
const loginErr = ref('')
const info = ref('')
const busy = ref(false)
const recovering = ref(false)
const cooldown = ref(0)
const dupEmail = ref('')
function dupGo(m: 'login' | 'forgot') { dupEmail.value = ''; switchMode(m); pw.value = '' }
function switchMode(m: 'login' | 'signup' | 'forgot' | 'verify') { mode.value = m; loginErr.value = ''; info.value = '' }
function authMessage(m: string) {
  if (/Invalid login/i.test(m)) return '電子郵件或密碼錯誤'
  if (/not confirmed/i.test(m)) return '電子郵件尚未確認，請先到信箱點選確認連結'
  if (/rate limit|too many|security purposes/i.test(m)) return '寄信次數太頻繁，請過一段時間再試'
  if (/should be different/i.test(m)) return '新密碼不能與舊密碼相同'
  if (/weak|at least/i.test(m)) return '密碼強度不足，請改用更長或更複雜的密碼'
  if (/expired|invalid/i.test(m)) return '驗證碼或連結錯誤或已過期，請重新寄送'
  return m
}
async function sendReset() {
  const { error } = await sb.auth.resetPasswordForEmail(email.value.trim(), { redirectTo: window.location.origin + window.location.pathname })
  if (error) throw error
  cooldown.value = 60
  const t = setInterval(() => { if (--cooldown.value <= 0) clearInterval(t) }, 1000)
  mode.value = 'verify'; pw.value = ''; pw2.value = ''; otp.value = ''
  info.value = '已寄出重設密碼信（可能在垃圾郵件）。請輸入信中的 6 位數驗證碼；信中若是連結，直接點連結也可以。'
}
function toVerify() { loginErr.value = ''; info.value = ''; pw.value = ''; pw2.value = ''; mode.value = 'verify' }
async function resend() {
  loginErr.value = ''; info.value = ''; busy.value = true
  try { await sendReset() } catch (e: any) { loginErr.value = authMessage(e.message) } finally { busy.value = false }
}
async function verifyAndReset() {
  if (pw.value !== pw2.value) { loginErr.value = '兩次輸入的密碼不一致'; return }
  const token = otp.value.replace(/\D/g, '')
  if (token.length < 6) { loginErr.value = '請輸入完整的驗證碼'; return }
  const { error } = await sb.auth.verifyOtp({ email: email.value.trim(), token, type: 'recovery' })
  if (error) throw error
  const { error: e2 } = await sb.auth.updateUser({ password: pw.value })
  if (e2) throw e2
  pw.value = ''; pw2.value = ''; otp.value = ''; info.value = ''
  app.toast('已重設密碼並登入')
  if (await refreshAuth()) await boot()
}
async function setNewPassword() {
  loginErr.value = ''
  if (pw.value !== pw2.value) { loginErr.value = '兩次輸入的密碼不一致'; return }
  busy.value = true
  try {
    const { error } = await sb.auth.updateUser({ password: pw.value })
    if (error) throw error
    recovering.value = false; pw.value = ''; pw2.value = ''
    app.toast('已更新密碼，已登入')
    if (await refreshAuth()) await boot()
  } catch (e: any) { loginErr.value = authMessage(e.message) } finally { busy.value = false }
}
// 從信件連結回來：建立登入狀態；若為重設密碼連結則顯示設定新密碼畫面
async function handleAuthLink() {
  if (!authHash) return
  const err = authHash.get('error_description')
  if (err) { loginErr.value = authMessage(err); mode.value = 'forgot'; return }
  const access_token = authHash.get('access_token'), refresh_token = authHash.get('refresh_token')
  if (!access_token || !refresh_token) return
  const { data, error } = await sb.auth.setSession({ access_token, refresh_token })
  if (error) { loginErr.value = authMessage(error.message); mode.value = 'forgot'; return }
  authState.email = data.user?.email || ''
  if (authHash.get('type') === 'recovery') recovering.value = true
}
async function submit() {
  loginErr.value = ''; info.value = ''; busy.value = true
  try {
    if (mode.value === 'forgot') { await sendReset(); return }
    if (mode.value === 'verify') { await verifyAndReset(); return }
    if (mode.value === 'login') {
      const { error } = await sb.auth.signInWithPassword({ email: email.value, password: pw.value })
      if (error) throw error
    } else {
      const { data, error } = await sb.auth.signUp({ email: email.value.trim(), password: pw.value })
      if (error) {
        if (/already registered|already exists/i.test(error.message)) { dupEmail.value = email.value.trim(); return }
        throw error
      }
      // 為防止帳號探測，Supabase 對已註冊信箱不回傳錯誤，而是回傳沒有任何登入身分的使用者
      if (data.user && (data.user.identities?.length ?? 0) === 0) { dupEmail.value = email.value.trim(); return }
      if (!data.session) { info.value = '已寄出確認信，請到信箱點選連結後再回來登入。'; mode.value = 'login'; return }
    }
    if (await refreshAuth()) await boot()
  } catch (e: any) {
    loginErr.value = authMessage(e.message)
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
const nativeBack = listenAndroidBack(canGoBack=>{
  const dialogs=Array.from(document.querySelectorAll<HTMLElement>('[aria-modal="true"]'))
  const dismiss=dialogs.filter(dialog=>dialog.getClientRects().length).slice(-1)[0]?.querySelector<HTMLButtonElement>('button[aria-label="關閉"]')
  if(dismiss){dismiss.click();return}
  if(document.fullscreenElement){void document.exitFullscreen();return}
  if(activePhotoViewers.value){window.history.back();return}
  if(canGoBack){router.back();return}
  if(route.name!=='people')void router.replace('/people')
})
if(androidNative)watch(()=>!!route.meta.immersive||activePhotoViewers.value>0,enabled=>{
  void nativePhotobook.immersive({enabled}).catch(()=>undefined)
},{immediate:true})
onMounted(async () => {
  window.addEventListener('online', syncNetwork)
  window.addEventListener('offline', syncNetwork)
  await handleAuthLink()
  if (await refreshAuth()) await boot()
  else {
    await router.isReady()
    if (route.name==='home' && !route.query.login && !authState.email && !recovering.value) await router.replace('/people')
  }
  sb.auth.onAuthStateChange((ev) => {
    if (ev === 'SIGNED_OUT') { authState.isOwner = false; catalogOwner.value = 'guest'; authState.needLogin = true; authState.email = ''; authState.userId=''; recovering.value = false }
    if (ev === 'PASSWORD_RECOVERY') recovering.value = true
  })
})
onBeforeUnmount(() => {
  void nativeBack?.then(listener=>listener.remove())
  window.removeEventListener('online', syncNetwork)
  window.removeEventListener('offline', syncNetwork)
})
</script>

<style scoped>
.shell { min-height: 100vh; min-height: 100dvh; }
.main { padding-top: 0; }
.guest-header {display:flex; align-items:center;justify-content:space-between;padding:10px max(16px,env(safe-area-inset-left));border-bottom:1px solid var(--line)}
.top-space { position: sticky; top: 0; z-index: 30; }
.bottom {
  position: fixed; left: 0; right: 0; bottom: 0; z-index: 40; display: grid; grid-template-columns: repeat(6, minmax(0, 1fr));
  padding: 4px max(4px, env(safe-area-inset-right)) calc(4px + env(safe-area-inset-bottom)) max(4px, env(safe-area-inset-left)); background: var(--glass-strong); backdrop-filter: blur(20px);
  border-top: 1px solid var(--line);
}
.tab { display: grid; justify-items: center; align-content: center; gap: 2px; white-space: nowrap; min-width: 0; padding: 4px 0; color: var(--muted); font-size: clamp(10px, 2.8vw, 11px); min-height: 44px; }
.tab.on { color: var(--gold); }
.gallery-wake { display: none; }
@media (max-width: 760px) {
  .gallery-mode .top-space { height: var(--top-height); }
  .gallery-mode .gallery-top { position: fixed; inset: 0 0 auto; }
  .gallery-top, .site-bottom { transition: transform 180ms ease, opacity 180ms ease, visibility 0s; }
  .gallery-hidden .top-space { height: 0; }
  .gallery-hidden .gallery-top, .gallery-hidden .site-bottom { opacity: 0; pointer-events: none; visibility: hidden; transition-delay: 0s, 0s, 180ms; }
  .gallery-hidden .gallery-top { transform: translateY(-100%); }
  .gallery-hidden .site-bottom { transform: translateY(100%); }
  .gallery-hidden .main :deep(.gallery-chrome) { display: none !important; }
  .gallery-hidden .main :deep(.page) { padding-bottom: env(safe-area-inset-bottom); }
  .gallery-wake { display: grid; place-items: center; position: fixed; bottom: env(safe-area-inset-bottom); right: max(5px, env(safe-area-inset-right)); width: 44px; height: 30px; padding: 0; border: 0; background: transparent; z-index: 41; }
  .gallery-wake span { width: 22px; height: 3px; border-radius: 4px; background: var(--gold); box-shadow: 0 1px 4px #000; opacity: .75; }
}
@media (prefers-reduced-motion: reduce) { .gallery-top, .site-bottom { transition: none !important; } }
.toasts { position: fixed; z-index: 100; left: 50%; transform: translateX(-50%); bottom: calc(90px + env(safe-area-inset-bottom)); display: grid; gap: 8px; }
.toast { background: var(--glass-strong); border: 1px solid var(--line-strong); padding: 10px 18px; border-radius: 999px; backdrop-filter: blur(14px);
  box-shadow: var(--shadow); font-size: 14px; white-space: nowrap; }
.toast.error { border-color: rgba(212, 87, 74, .7); color: #f3b0a7; }
@media (min-width: 761px) { .toasts { bottom: 30px; } }
.login { position: fixed; inset: 0; z-index: 200; display: grid; place-items: center; background: radial-gradient(ellipse at top, #1d1913, var(--bg) 60%); padding: 20px; }
.login-card { width: min(380px, 100%); display: grid; gap: 14px; justify-items: center; text-align: center; padding: 34px 28px; }
.login-card h1 { margin: 0; letter-spacing: .2em; font-weight: 500; }
.login-card p { margin: 0; }
.login-card .otp { text-align: center; letter-spacing: .4em; font-size: 20px; }
.update-bar { position: fixed; left: 50%; transform: translateX(-50%); bottom: calc(76px + env(safe-area-inset-bottom)); z-index: 320; display: flex; gap: 8px; align-items: center; padding: 8px 10px 8px 16px; border-radius: 999px; background: var(--panel, #17161a); border: 1px solid var(--line, #333); box-shadow: 0 8px 24px rgba(0,0,0,.4); white-space: nowrap; }
.dup-mask { position: fixed; inset: 0; z-index: 260; background: rgba(0,0,0,.65); display: grid; place-items: center; padding: 20px; }
.dup-card { width: min(340px, 100%); display: grid; gap: 12px; justify-items: center; text-align: center; padding: 26px 22px; }
.dup-card h2 { margin: 0; font-weight: 500; font-size: 20px; }
.dup-card p { margin: 0; word-break: break-all; }
.err { color: #f0a399; font-size: 13px; }
.ok { color: #a8dbb4; font-size: 13px; }
</style>
