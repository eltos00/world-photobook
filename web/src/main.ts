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
