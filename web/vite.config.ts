import { defineConfig } from 'vite'
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'
import { version } from './package.json'

const pdfPackage = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'))

const buildCommit = (() => {
  try { return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() }
  catch { return null }
})()
export default defineConfig(({mode})=>{
const android=mode==='android'
const release = {version:android?'9.0.0':version, buildCommit, builtAt:new Date().toISOString()}
return {
  define: { __WP_BUILD__: JSON.stringify(release) },
  worker: { format: 'es' },
  base: './',
  plugins: [
    vue(),
    {
      name: 'publish-version',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify(release) })
        this.emitFile({ type: 'asset', fileName: 'sw-release.js', source:
          `self.addEventListener('message',event=>{if(event.data?.type==='WP_RELEASE_INFO')event.ports[0]?.postMessage(${JSON.stringify(release)})})` })

      },
    },
    {
      name: 'publish-pdf-support',
      configureServer(server) {
        server.middlewares.use('/pdf-support', (request, response, next) => {
          const match = request.url?.split('?')[0].match(/^\/(cmaps|standard_fonts|wasm|iccs)\/([a-z0-9_][a-z0-9_.-]*)$/i)
          if (!match) return next()
          try {
            const bytes = readFileSync(join(pdfPackage, match[1], match[2]))
            const mime = match[2].endsWith('.wasm') ? 'application/wasm' :
              match[2].endsWith('.js') ? 'text/javascript' : 'application/octet-stream'
            response.setHeader('Content-Type', mime)
            response.end(bytes)
          } catch { next() }
        })
      },
      generateBundle() {
        // 隨版本部署 PDF.js 的字型、CMap 與圖片解碼器，使用時由同站載入。
        for (const group of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
          const directory = join(pdfPackage, group)
          for (const entry of readdirSync(directory, { withFileTypes: true })) {
            if (entry.isFile()) this.emitFile({ type: 'asset', fileName: `pdf-support/${group}/${entry.name}`, source: readFileSync(join(directory, entry.name)) })
          }
        }
        this.emitFile({ type: 'asset', fileName: 'pdf-support/LICENSE', source: readFileSync(join(pdfPackage, 'LICENSE')) })
      },
    },
    ...(!android?[VitePWA({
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
        importScripts: ['./sw-release.js'],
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
    })]:[])
  ],
  build: { chunkSizeWarningLimit: 800 }
}
})
