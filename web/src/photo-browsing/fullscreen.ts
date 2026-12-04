import { ref } from 'vue'
import type { Router } from 'vue-router'

export const activePhotoViewers = ref(0)

export function openAlbumCover(event: MouseEvent, router: Router, album: { id: number; display_allowed?: boolean | number; last_index?: number | null }) {
  if ((album.display_allowed !== true && album.display_allowed !== 1) || event.defaultPrevented ||
      event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  void router.push({ name: 'viewer', params: { id: album.id }, query: { i: String(album.last_index || 0) }, state: { wpAlbumViewerReturn: true } })
    .catch(() => {})
}
