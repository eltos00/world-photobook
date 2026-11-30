// 新版本不自動重新載入（避免輸入到一半被清空），改為顯示「有新版本」讓使用者自行更新
import { reactive } from 'vue'
import { registerSW } from 'virtual:pwa-register'

export const pwaState = reactive({ needRefresh: false })
let updater: ((reload?: boolean) => Promise<void>) | null = null

updater = registerSW({
  immediate: true,
  onNeedRefresh() { pwaState.needRefresh = true },
})

export function applyUpdate() {
  pwaState.needRefresh = false
  if (updater) updater(true)
  else location.reload()
}
