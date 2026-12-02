import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch, type Ref } from 'vue'
import type { RouteLocationNormalizedLoaded } from 'vue-router'
import { activePhotoViewers } from './fullscreen'
import { photoSettings } from './preferences'

const galleries = new Set(['home', 'photos', 'browse', 'search', 'brave', 'discovery', 'favorites', 'history', 'person', 'photobooks', 'album', 'ai-album'])
const interactive = 'button, a, img, input, textarea, select, label, summary, [contenteditable], [role="dialog"], [role="button"]'

export function useGalleryChrome(route: RouteLocationNormalizedLoaded, main: Ref<HTMLElement | undefined>, top: Ref<HTMLElement | undefined>) {
  const mobile = ref(false)
  const modes = reactive(new Map<string, boolean>())
  const canHide = computed(() => mobile.value && galleries.has(String(route.name)) && route.query.view !== 'diagnostics' && photoSettings.gallery)
  const hidden = computed(() => canHide.value && modes.get(route.fullPath) === true)
  const topHeight = ref(0)
  let sizeObserver: ResizeObserver | undefined
  watch(top, (element) => {
    sizeObserver?.disconnect()
    if (!element) return
    const measure = () => { topHeight.value = element.offsetHeight }
    measure()
    if (typeof ResizeObserver !== 'undefined') {
      sizeObserver = new ResizeObserver(measure)
      sizeObserver.observe(element)
    }
  }, { flush: 'post' })

  let gesture: { x: number; y: number } | undefined
  const available = () => canHide.value && !activePhotoViewers.value &&
    !document.querySelector('[role="dialog"][aria-modal="true"], [role="alertdialog"]')
  async function change(value: boolean) {
    if (hidden.value === value || !available()) return
    const path = route.fullPath
    const anchor = innerHeight / 2
    // 以畫面附近的照片保留捲動位置，讓工具列騰出高度時照片不跳動。
    const images = main.value?.querySelectorAll('img')
    let image: HTMLImageElement | undefined
    let nearest = Infinity
    if (images) for (const candidate of images) {
      const box = candidate.getBoundingClientRect()
      if (box.bottom <= 0 || box.top >= innerHeight || box.width < 60 || box.height < 60) continue
      const distance = Math.abs((box.top + box.bottom) / 2 - anchor)
      if (distance < nearest) { image = candidate; nearest = distance }
    }
    const before = image?.getBoundingClientRect().top
    if (modes.size >= 80 && !modes.has(path)) modes.delete(modes.keys().next().value!)
    modes.set(path, value)
    await nextTick()
    if (image?.isConnected && before !== undefined && route.fullPath === path) {
      const delta = image.getBoundingClientRect().top - before
      if (delta) window.scrollBy({ top: delta, behavior: 'instant' })
    }
  }

  function begin(e: TouchEvent) {
    const touch = e.touches[0]
    gesture = e.touches.length === 1 && touch && available() && !blocked(e.target) ? { x: touch.clientX, y: touch.clientY } : undefined
  }
  function blocked(target: EventTarget | null) {
    return target instanceof Element && !!target.closest('input, textarea, select, [contenteditable], .gallery-top, .site-bottom, .gallery-wake, [role="dialog"]')
  }
  function move(e: TouchEvent) {
    const t = e.touches[0]
    if (!gesture || e.touches.length !== 1 || !t || hidden.value) return
    if (Math.abs(t.clientY - gesture.y) > Math.max(22, Math.abs(t.clientX - gesture.x) * 1.25)) {
      gesture = undefined
      if (document.documentElement.scrollHeight > innerHeight + 16) void change(true)
    }
  }
  function wheel(e: WheelEvent) {
    if (!blocked(e.target) && Math.abs(e.deltaY) > 8 && Math.abs(e.deltaY) > Math.abs(e.deltaX) &&
        document.documentElement.scrollHeight > innerHeight + 16) void change(true)
  }
  function wake(e: MouseEvent) {
    if (hidden.value && e.target instanceof Element && !e.target.closest(interactive)) void change(false)
  }
  const media = matchMedia('(max-width: 760px)')
  const resize = () => { mobile.value = media.matches }
  onMounted(() => {
    resize()
    media.addEventListener('change', resize)
    window.addEventListener('touchstart', begin, { passive: true })
    window.addEventListener('touchmove', move, { passive: true })
    window.addEventListener('wheel', wheel, { passive: true })
  })
  onBeforeUnmount(() => {
    sizeObserver?.disconnect()
    media.removeEventListener('change', resize)
    window.removeEventListener('touchstart', begin)
    window.removeEventListener('touchmove', move)
    window.removeEventListener('wheel', wheel)
  })
  return { canHide, hidden, topHeight, wake, show: () => change(false) }
}
