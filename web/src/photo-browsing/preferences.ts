import { reactive, watch } from 'vue'

export const photoFits = { contain: '完整顯示', cover: '填滿螢幕', original: '原始比例', pixel: '1:1 像素' } as const
export type PhotoFit = keyof typeof photoFits

export const photoToggles = {
  gallery: '照片集滑動時自動隱藏介面',
  fullscreen: '開啟照片時自動全螢幕',
  hideOnChange: '切換照片時隱藏所有介面',
  tap: '單擊照片切換介面',
  doubleTap: '雙擊照片放大',
  autoPersona: '自動展開人物資訊',
} as const

const defaults = { gallery: true, fullscreen: true, hideOnChange: true, tap: true, doubleTap: true, autoPersona: false, fit: 'contain' as PhotoFit }
const key = 'wp-photo-browsing'
function read() {
  const settings = { ...defaults }
  try {
    const stored = JSON.parse(localStorage.getItem(key) || '{}') || {}
    for (const option of Object.keys(photoToggles) as (keyof typeof photoToggles)[]) {
      if (typeof stored[option] === 'boolean') settings[option] = stored[option]
    }
    if (Object.prototype.hasOwnProperty.call(photoFits, stored.fit)) settings.fit = stored.fit
  } catch { /* 延用預設值 */ }
  return settings
}
export const photoSettings = reactive(read())
watch(photoSettings, () => {
  try { localStorage.setItem(key, JSON.stringify(photoSettings)) } catch { /* 仍可在本次工作階段使用 */ }
}, { flush: 'sync' })
