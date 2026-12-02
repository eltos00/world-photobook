import { ref } from 'vue'
import type { Router } from 'vue-router'
import { photoSettings } from './preferences'

export const activePhotoViewers = ref(0)
let requested = false
let blocked = false

export function requestPhotoFullscreen() {
  if (!photoSettings.fullscreen || requested || blocked || document.fullscreenElement || !document.fullscreenEnabled ||
      navigator.userActivation?.isActive === false) return
  requested = true
  try {
    void document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(() => {
      if (!requested && document.fullscreenElement === document.documentElement) void document.exitFullscreen().catch(() => {})
    }).catch(() => { requested = false; blocked = true })
  } catch { requested = false; blocked = true }
}

export function releasePhotoFullscreen() {
  if (!requested) return
  requested = false
  if (document.fullscreenElement === document.documentElement) void document.exitFullscreen().catch(() => {})
}

export function openAlbumCover(event: MouseEvent, router: Router, album: { id: number; display_allowed?: boolean | number; last_index?: number | null }) {
  if ((album.display_allowed !== true && album.display_allowed !== 1) || event.defaultPrevented ||
      event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  requestPhotoFullscreen()
  void router.push({ name: 'viewer', params: { id: album.id }, query: { i: String(album.last_index || 0) }, state: { wpAlbumViewerReturn: true } })
    .then(failure => { if (failure) releasePhotoFullscreen() }).catch(releasePhotoFullscreen)
}
