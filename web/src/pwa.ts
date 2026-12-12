import { reactive } from 'vue'
import { androidNative } from './android/platform'
import { appVersion } from './version'

export const pwaState = reactive({
  needRefresh: false,
  dismissed: false,
  latestVersion: '',
  checking: false,
  updating: false,
  message: '',
})

const workers = !androidNative && typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined
const initialController = workers?.controller
const registration = !import.meta.env.DEV && workers
  ? workers.register('./sw.js', { updateViaCache: 'none' }).catch(() => undefined)
  : Promise.resolve(undefined)

async function currentRegistration() {
  return (await registration) || await workers?.getRegistration()
}

function showWaiting(reg: ServiceWorkerRegistration) {
  if (!reg.waiting || !reg.active || pwaState.needRefresh) return
  pwaState.needRefresh = true
  pwaState.dismissed = false
  const typing = document.activeElement?.matches('input, textarea, select, [contenteditable]') === true
  if (performance.now() < 15_000 && !typing && !pwaState.checking && !pwaState.updating) void applyUpdate()
}

void registration.then(reg => {
  if (!reg) return
  function observeInstall() {
    reg?.installing?.addEventListener('statechange', () => showWaiting(reg))
  }
  reg.addEventListener('updatefound', observeInstall)
  observeInstall()
  showWaiting(reg)
})

function waitForInstall(worker: ServiceWorker) {
  return new Promise<void>(resolve => {
    const timer = window.setTimeout(finish, 20_000)
    function finish() {
      clearTimeout(timer)
      worker.removeEventListener('statechange', check)
      resolve()
    }
    function check() {
      if (!['parsed', 'installing'].includes(worker.state)) finish()
    }
    worker.addEventListener('statechange', check)
    check()
  })
}

async function checkWorker(reg: ServiceWorkerRegistration | undefined) {
  if (!reg || reg.waiting) return
  if (!reg.installing) await reg.update()
  if (reg.installing) await waitForInstall(reg.installing)
}

async function fetchVersion() {
  const url = new URL('./version.json', location.href)
  url.searchParams.set('check', String(Date.now()))
  const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(9000) })
  if (!response.ok) throw new Error('無法讀取版本資訊')
  const { version } = await response.json()
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) throw new Error('版本資訊無效')
  return version
}

function newer(version: string) {
  if (!version) return false
  const current = appVersion.split('.').map(Number)
  const latest = version.split('.').map(Number)
  const position = latest.findIndex((part, index) => part !== current[index])
  return position !== -1 && latest[position] > current[position]
}

export async function checkForUpdate() {
  if (pwaState.checking || pwaState.updating) return
  pwaState.checking = true
  pwaState.message = '正在檢查最新版本…'
  try {
    const workerCheck = currentRegistration().then(async reg => { await checkWorker(reg); return reg })
    const [online, local] = await Promise.allSettled([fetchVersion(), workerCheck])
    const latest = online.status === 'fulfilled' ? online.value : ''
    if (latest) pwaState.latestVersion = latest
    const reg = local.status === 'fulfilled' ? local.value : await currentRegistration().catch(() => undefined)
    const waiting = !!(reg?.waiting && reg.active)
    pwaState.needRefresh = waiting || newer(latest)
    pwaState.dismissed = false
    if (waiting) pwaState.message = '新版已下載，可以立即更新。'
    else if (newer(latest)) pwaState.message = '已有新版發布。點「立即更新」即可套用。'
    else if (!latest || local.status === 'rejected') pwaState.message = '目前無法完成版本檢查，請確認網路後再試。'
    else pwaState.message = '目前已是最新版本。'
  } finally {
    pwaState.checking = false
  }
}

function reloadAfterActivation(worker: ServiceWorker) {
  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => finish(false), 15_000)
    function finish(activated: boolean) {
      clearTimeout(timer)
      worker.removeEventListener('statechange', changed)
      workers?.removeEventListener('controllerchange', changed)
      if (activated) resolve()
      else reject(new Error('新版尚未啟用'))
    }
    function changed() {
      if (workers?.controller === worker || worker.state === 'activated') finish(true)
      else if (worker.state === 'redundant') finish(false)
    }
    worker.addEventListener('statechange', changed)
    workers?.addEventListener('controllerchange', changed)
    worker.postMessage({ type: 'SKIP_WAITING' })
    changed()
  })
}

export async function applyUpdate() {
  if (pwaState.checking || pwaState.updating) return
  pwaState.updating = true
  pwaState.message = '正在套用新版，完成後會重新載入…'
  try {
    const reg = await currentRegistration()
    await checkWorker(reg)
    if (reg?.waiting && reg.active) {
      await reloadAfterActivation(reg.waiting)
      location.reload()
    } else if (newer(pwaState.latestVersion) && !workers?.controller) {
      // 網頁未受離線快取控制時，以新網址重新請求正式入口。
      const url = new URL(location.href)
      url.searchParams.set('wp-release', pwaState.latestVersion)
      location.replace(url)
    } else if (workers?.controller && workers.controller !== initialController && newer(pwaState.latestVersion)) {
      location.reload()
    } else {
      throw new Error('新版尚未就緒')
    }
  } catch {
    pwaState.message = '新版尚未就緒或連線中斷，請稍後重試。'
    pwaState.updating = false
  }
}
