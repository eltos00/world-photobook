import { defineStore } from 'pinia'
import { get, put, post, del } from '../api'

interface Meta {
  categories: { key: string; zh: string; sensitive: boolean; home: boolean }[]
  countries: { key: string; zh: string; group: string }[]
  groups: { key: string; zh: string }[]
  free_status: Record<string, string>
  source_status: Record<string, string>
  counts: Record<string, number>
}

export const useApp = defineStore('app', {
  state: () => ({
    meta: null as Meta | null,
    settings: {} as Record<string, any>,
    theme: (localStorage.getItem('wp-theme') || 'blackgold') as string,
    viewMode: (localStorage.getItem('wp-view') || 'masonry') as 'masonry' | 'grid' | 'large',
    privateMode: sessionStorage.getItem('wp-private') === '1',
    albumFavoriteChanges: {} as Record<number, boolean>,
    deletedAlbumIds: {} as Record<number, boolean>,
    albumRevision: 0,
    toasts: [] as { id: number; text: string; kind: string }[],
  }),
  getters: {
    catName: (s) => (k: string) => s.meta?.categories.find(c => c.key === k)?.zh || k,
    countryName: (s) => (k: string) => s.meta?.countries.find(c => c.key === k)?.zh || s.meta?.groups.find(g => g.key === k)?.zh || k,
    freeName: (s) => (k: string) => s.meta?.free_status[k] || k,
  },
  actions: {
    async loadMeta() { this.meta = await get('/meta') },
    async loadSettings() {
      this.settings = await get('/settings')
      if (this.settings.theme && !localStorage.getItem('wp-theme')) this.setTheme(this.settings.theme, false)
    },
    async saveSettings(patch: Record<string, any>) {
      const r = await put('/settings', patch)
      this.settings = r
      return r
    },
    setTheme(t: string, persist = true) {
      this.theme = t
      document.documentElement.dataset.theme = t
      localStorage.setItem('wp-theme', t)
      const meta = document.querySelector('meta[name=theme-color]')
      meta?.setAttribute('content', t === 'ivory' ? '#f6f1e7' : t === 'black' ? '#000000' : '#0b0b0d')
      if (persist) put('/settings', { theme: t }).catch(() => {})
    },
    setView(v: 'masonry' | 'grid' | 'large') { this.viewMode = v; localStorage.setItem('wp-view', v) },
    setPrivate(on: boolean) {
      this.privateMode = on
      sessionStorage.setItem('wp-private', on ? '1' : '0')
      this.toast(on ? '已開啟私人瀏覽：本次不記錄瀏覽紀錄' : '已關閉私人瀏覽')
    },
    toast(text: string, kind = 'info') {
      const id = Date.now() + Math.random()
      this.toasts.push({ id, text, kind })
      setTimeout(() => { this.toasts = this.toasts.filter(t => t.id !== id) }, 3200)
    },
    async deleteAlbumIndex(id: number) {
      await del(`/albums/${id}`)
      this.deletedAlbumIds[id] = true
      this.albumRevision++
      this.toast('已刪除相簿索引')
    },
    async toggleFav(type: 'album' | 'person' | 'source' | 'photobook', id: number, on: boolean) {
      if (on) await post('/favorites', { type, id })
      else await del(`/favorites/${type}/${id}`)
      if (type === 'album') {
        this.albumFavoriteChanges[id] = on
        this.albumRevision++
      }
      if (on && !this.privateMode && this.settings.personalization !== false) {
        void import('../global-search/engine').then(({ recordSearchPreference })=>
          recordSearchPreference(type==='person'?'person':'favorite',type+':'+id,String(id))).catch(()=>undefined)
      }
      this.toast(on ? '已加入收藏' : '已取消收藏')
      return on
    },
  },
})
