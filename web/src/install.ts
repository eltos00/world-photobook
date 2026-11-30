// 安裝到桌面／主畫面：盡早攔截瀏覽器的安裝事件，讓首次開啟時可以一鍵安裝
import { reactive } from 'vue'

export const installState = reactive({
  canPrompt: false,
  installed: false,
  platform: detectPlatform(),
})
let deferred: any = null

function detectPlatform(): 'ios' | 'android' | 'desktop' {
  const ua = navigator.userAgent
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios'
  if (/Android/i.test(ua)) return 'android'
  return 'desktop'
}

export function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true
}

window.addEventListener('beforeinstallprompt', (e: Event) => {
  e.preventDefault()
  deferred = e
  installState.canPrompt = true
})
window.addEventListener('appinstalled', () => {
  installState.installed = true
  installState.canPrompt = false
  deferred = null
  try { localStorage.setItem('wp-install-done', '1') } catch { /* 忽略 */ }
})

export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferred) return 'unavailable'
  deferred.prompt()
  const { outcome } = await deferred.userChoice
  deferred = null
  installState.canPrompt = false
  return outcome
}
