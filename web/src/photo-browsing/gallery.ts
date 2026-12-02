import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch, type Ref } from 'vue'
import type { RouteLocationNormalizedLoaded } from 'vue-router'
import { activePhotoViewers } from './fullscreen'
import { photoSettings } from './preferences'
import { pageMode } from './modes'

const interactive = 'button, a, img, input, textarea, select, label, summary, [contenteditable], [role="dialog"], [role="button"]'

export function useGalleryChrome(route: RouteLocationNormalizedLoaded, main: Ref<HTMLElement | undefined>, top: Ref<HTMLElement | undefined>) {
  const mobile = ref(false)
  const modes = reactive(new Map<string, boolean>())
  const mode = computed(() => pageMode(String(route.name), route.query.view, activePhotoViewers.value > 0))
  const browsable = computed(() => mode.value === 'GALLERY' || mode.value === 'SEARCH_RESULTS')
  const canHide = computed(() => mobile.value && browsable.value && photoSettings.gallery)
  watch([mode, () => route.fullPath], ([next, path]) => {
    gesture = undefined
    if (next !== 'GALLERY' && next !== 'SEARCH_RESULTS' && next !== 'PHOTO_VIEWER') modes.delete(path)
  })
  const hidden = computed(() => mobile.value && photoSettings.gallery && (browsable.value || activePhotoViewers.value > 0) && modes.get(route.fullPath) === true)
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
    const images = main.value?.querySelectorAll<HTMLImageElement>('[data-photo-wall] img')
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
    if (hidden.value && e.target instanceof Element && e.target.closest('[data-photo-controls], form')) void change(false)
    gesture = e.touches.length === 1 && touch && available() && onPhotoWall(e.target) ? { x: touch.clientX, y: touch.clientY } : undefined
  }
  function onPhotoWall(target: EventTarget | null) {
    if (!(target instanceof Element) || target.closest('form, input, textarea, select, [contenteditable], [data-photo-controls], .gallery-chrome, [role="dialog"]')) return false
    return !!target.closest('[data-photo-wall]')?.querySelector('img')
  }
  function move(e: TouchEvent) {
    const t = e.touches[0]
    if (!gesture || !available() || e.touches.length !== 1 || !t) return
    if (hidden.value && route.name !== 'agent') return
    if (Math.abs(t.clientY - gesture.y) > Math.max(22, Math.abs(t.clientX - gesture.x) * 1.25)) {
      const scrollDown = t.clientY < gesture.y
      gesture = undefined
      if (route.name === 'agent' && scrollDown === hidden.value) return
      if (document.documentElement.scrollHeight > innerHeight + 16) void change(route.name !== 'agent' || scrollDown)
    }
  }
  function wheel(e: WheelEvent) {
    if (hidden.value && e.target instanceof Element && e.target.closest('[data-photo-controls], form')) void change(false)
    if (onPhotoWall(e.target) && Math.abs(e.deltaY) > 8 && Math.abs(e.deltaY) > Math.abs(e.deltaX) &&
        document.documentElement.scrollHeight > innerHeight + 16) void change(route.name !== 'agent' || e.deltaY > 0)
  }
  function wake(e: MouseEvent) {
    if (hidden.value && e.target instanceof Element && !e.target.closest(interactive)) void change(false)
  }
  const media = matchMedia('(max-width: 760px)')
  const resize = () => { mobile.value = media.matches }
  onMounted(() => {
    resize()
    media.addEventListener('change', resize)
  })
  onBeforeUnmount(() => {
    sizeObserver?.disconnect()
    media.removeEventListener('change', resize)
  })
  return { canHide, hidden, topHeight, begin, move, wheel, wake, show: () => change(false) }
}
