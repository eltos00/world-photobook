// 新版本不自動重新載入（避免輸入到一半被清空），改為顯示「有新版本」讓使用者自行更新
import { reactive } from 'vue'
import { registerSW } from 'virtual:pwa-register'

export const pwaState = reactive({ needRefresh: false })
let updater: ((reload?: boolean) => Promise<void>) | null = null

updater = registerSW({
  immediate: true,
  // 剛打開網站（15 秒內、還沒開始輸入）發現新版就直接套用，避免手機一直停在舊版；之後才發現的新版改顯示提示條
  onNeedRefresh() {
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')
    if (performance.now() < 15000 && !typing) applyUpdate()
    else pwaState.needRefresh = true
  },
})

export function applyUpdate() {
  pwaState.needRefresh = false
  if (updater) updater(true)
  else location.reload()
}
