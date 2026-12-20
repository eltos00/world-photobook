import './pwa'
import './install'
import './authhash'
import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import { router } from './router'
import './styles.css'
import { androidNative } from './android/platform'

// APK 的一般原站連結交給原生導覽政策，避免 target=_blank 建立外部視窗。
// 作品頁的專用閱讀按鈕仍由各模組處理，保留閱讀進度。
if (androidNative) document.addEventListener('click', event => {
  const link = event.target instanceof Element ? event.target.closest('a') : null
  if (link && /^https?:$/.test(link.protocol) && link.origin !== location.origin) link.target = '_self'
}, true)

document.documentElement.dataset.theme = localStorage.getItem('wp-theme') || 'blackgold'
createApp(App).use(createPinia()).use(router).mount('#app')

// 瀑布流圖片載入完成後淡入（含快取圖片與載入失敗，避免永遠透明）
const reveal = (e: Event) => { const t = e.target as HTMLElement; if (t?.tagName === 'IMG') t.classList.add('in') }
document.addEventListener('load', reveal, true)
document.addEventListener('error', reveal, true)
