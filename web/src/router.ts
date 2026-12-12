import { createRouter, createWebHashHistory } from 'vue-router'

const scrollMemo = new Map<string, { left: number; top: number }>()

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'home', component: () => import('./views/Home.vue') },
    { path: '/explore', name: 'explore', component: () => import('./views/Explore.vue') },
    { path: '/brave', name: 'brave', component: () => import('./views/Brave.vue') },
    { path: '/check', name: 'check', component: () => import('./views/ReviewQueue.vue') },
    { path: '/photos', name: 'photos', component: () => import('./views/Photos.vue') },
    { path: '/search', name: 'search', component: () => import('./views/Search.vue') },
    { path: '/browse', name: 'browse', component: () => import('./views/Browse.vue') },
    { path: '/device-albums', name: 'device-albums', component: () => import('./views/DeviceAlbums.vue') },
    { path: '/device-albums/:id', name: 'device-album', component: () => import('./views/DeviceAlbum.vue'), props: true },
    { path: '/album/:id', name: 'album', component: () => import('./views/Album.vue'), props: true },
    { path: '/album/:id/view', name: 'viewer', component: () => import('./views/Viewer.vue'), props: true, meta: { immersive: true } },
    { path: '/person/:id', name: 'person', component: () => import('./views/Person.vue'), props: true },
    { path: '/people', name: 'people', component: () => import('./people-catalog/Directory.vue') },
    { path: '/people/manage', name: 'catalog-manage', component: () => import('./people-catalog/Manage.vue') },
    { path: '/people/:id', name: 'catalog-person', component: () => import('./people-catalog/CatalogPerson.vue'), props: true },
    { path: '/cloud-people', name: 'cloud-people', component: () => import('./views/People.vue') },
    { path: '/manga', name: 'manga', component: () => import('./manga/MangaHome.vue') },
    { path: '/manga/work/:id', name: 'manga-book', component: () => import('./manga/MangaBook.vue'), props: true },
    { path: '/manga/work/:id/read/:chapterId', name: 'manga-reader', component: () => import('./manga/MangaReader.vue'), props: true, meta: { immersive: true } },
    { path: '/favorites', name: 'favorites', component: () => import('./views/Favorites.vue') },
    { path: '/history', name: 'history', component: () => import('./views/History.vue') },
    { path: '/sources', name: 'sources', component: () => import('./views/Sources.vue') },
    { path: '/review', name: 'review', component: () => import('./views/Review.vue') },
    { path: '/backup', name: 'backup', component: () => import('./views/Backup.vue') },
    { path: '/settings', name: 'settings', component: () => import('./views/Settings.vue') },
    { path: '/install', name: 'install', component: () => import('./views/Install.vue') },
    { path: '/ai', redirect: { name:'settings', hash:'#model-center' } },
    { path: '/api-center', name: 'api-center', component: () => import('./views/ApiCenter.vue') },
    { path: '/ai-album', name: 'ai-album', component: () => import('./views/SrAlbum.vue') },
    { path: '/agent', name: 'agent', component: () => import('./views/Agent.vue') },
    { path: '/agent-tools', name: 'agent-tools', component: () => import('./views/AgentTools.vue') },
    { path: '/search-diagnostics', redirect: { name:'discovery', query:{ view:'diagnostics' } } },
    { path: '/search-gallery', redirect: { name:'discovery', query:{ view:'history' } } },
    { path: '/discovery', name: 'discovery', component: () => import('./views/Discovery.vue') },
    { path: '/photobooks', name: 'photobooks', component: () => import('./views/Photobooks.vue') },
    { path: '/photobook/:id', name: 'photobook', component: () => import('./views/Photobook.vue'), props: true, meta: { immersive: true } },
    { path: '/photo-review', name: 'photo-review', component: () => import('./views/PhotoReview.vue') },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
  // 回到保留畫面的頁面時（例如搜尋結果），恢復到上次離開的捲動位置
  scrollBehavior(to, from, saved) {
    if (to.fullPath === from.fullPath) return false // 同一頁（例如關閉照片檢視的返回），不要捲動
    const pos = saved || scrollMemo.get(to.fullPath)
    if (pos) return new Promise(r => setTimeout(() => r(pos), 60))
    return { top: 0 }
  },
})

router.beforeEach((_to, from) => { if (from.fullPath) scrollMemo.set(from.fullPath, { left: 0, top: window.scrollY }) })
