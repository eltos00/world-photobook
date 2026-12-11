import { ref } from 'vue'

export type PageMode = 'SEARCH_FORM' | 'SEARCH_RUNNING' | 'SEARCH_RESULTS' | 'GALLERY' | 'PHOTO_VIEWER' | 'SETTINGS' | 'EDITOR'

export const agentExplorationMode = ref<PageMode>('SEARCH_FORM')
export const imageSearchMode = ref<PageMode>('SEARCH_FORM')

const galleries = new Set(['home', 'photos', 'browse', 'search', 'discovery', 'favorites', 'history', 'person', 'catalog-person', 'photobooks', 'album', 'ai-album', 'device-album', 'device-albums'])
const editors = new Set(['agent-tools', 'check', 'review', 'photo-review', 'sources', 'catalog-manage'])

export function pageMode(name: string, view: unknown, viewerOpen: boolean): PageMode {
  if (viewerOpen || name === 'viewer' || name === 'photobook') return 'PHOTO_VIEWER'
  if (name === 'agent') return agentExplorationMode.value
  if (name === 'brave') return imageSearchMode.value
  if (view === 'diagnostics') return 'SETTINGS'
  if (galleries.has(name)) return 'GALLERY'
  return editors.has(name) ? 'EDITOR' : 'SETTINGS'
}
