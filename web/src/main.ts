import './pwa'
import './install'
import './authhash'
import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import { router } from './router'
import './styles.css'

document.documentElement.dataset.theme = localStorage.getItem('wp-theme') || 'blackgold'
createApp(App).use(createPinia()).use(router).mount('#app')

// 瀑布流圖片載入完成後淡入（含快取圖片與載入失敗，避免永遠透明）
const reveal = (e: Event) => { const t = e.target as HTMLElement; if (t?.tagName === 'IMG') t.classList.add('in') }
document.addEventListener('load', reveal, true)
document.addEventListener('error', reveal, true)
