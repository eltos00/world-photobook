import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'
import { version } from './package.json'

export default defineConfig({
  worker: { format: 'es' },
  base: './',
  plugins: [
    vue(),
    {
      name: 'publish-version',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version }) })
      },
    },
    VitePWA({
      registerType: 'prompt',
      injectRegister: null,
      includeAssets: ['icons/*.png', 'icons/*.svg'],
      manifest: {
        name: '世界寫真館 World Photobook',
        short_name: '世界寫真館',
        description: '私人全球寫真搜尋與瀏覽平台',
        lang: 'zh-Hant-TW',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'any',
        background_color: '#0b0b0d',
        theme_color: '#0b0b0d',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      workbox: {
        navigateFallback: 'index.html',
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}', 'data/persons/*.json'],
        // 本機 AI 的大型執行檔不預先快取（只有使用 AI 時才下載）
        globIgnores: ['**/ai.worker*.js', '**/sr.worker*.js', '**/vision.worker*.js', '**/caption.worker*.js', '**/body-outline.worker*.js', '**/*.wasm', '**/ort*.mjs', 'mp/**', 'models/**'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        runtimeCaching: [
          { urlPattern: ({ url, sameOrigin }) => sameOrigin && /\/(?:models|mp)\/[^/]+$/.test(url.pathname),
            handler: 'CacheFirst', options: { cacheName: 'wp-local-model-assets-v8', cacheableResponse: { statuses: [200] } } },
          { urlPattern: ({ url, request }) => request.mode === 'cors' && url.origin === 'https://upload.wikimedia.org' && /\/\d+px-/.test(url.pathname),
            handler: 'StaleWhileRevalidate', options: { cacheName: 'wp-thumbs-cors-v2', expiration: { maxEntries: 1500, maxAgeSeconds: 60 * 60 * 24 * 30 }, cacheableResponse: { statuses: [200] } } }
        ]
      }
    })
  ],
  build: { chunkSizeWarningLimit: 800 }
})
